// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "../src/FlashloanReceiverBase.sol";

contract MockFlashloanToken is IERC20Flashloan {
    mapping(address => uint256) public override balanceOf;
    mapping(address => mapping(address => uint256)) public override allowance;

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
    }

    function approve(address spender, uint256 value) external override returns (bool) {
        allowance[msg.sender][spender] = value;
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        uint256 allowed = allowance[from][msg.sender];
        require(allowed >= amount, "allowance");
        require(balanceOf[from] >= amount, "balance");
        allowance[from][msg.sender] = allowed - amount;
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        return true;
    }
}

contract MockFlashloanProvider is IFlashloanProviderAdapter {
    uint256 public premium;
    bool public omitCallback;
    address public token;

    function configure(address token_, uint256 premium_, bool omitCallback_) external {
        token = token_;
        premium = premium_;
        omitCallback = omitCallback_;
    }

    function flashLoan(address receiver, address asset, uint256 amount, bytes calldata data) external override {
        require(asset == token, "wrong token");
        if (!omitCallback) {
            IFlashloanReceiverCallback(receiver).onFlashloan(receiver, asset, amount, premium, data);
            require(IERC20Flashloan(asset).allowance(receiver, address(this)) == amount + premium, "approval");
            require(MockFlashloanToken(asset).transferFrom(receiver, address(this), amount + premium), "pull");
        }
    }
}

contract TestReceiver is FlashloanReceiverBase {
    MockFlashloanToken public immutable token;

    constructor(address provider_, address token_) FlashloanReceiverBase(provider_, address(this)) {
        token = MockFlashloanToken(token_);
    }

    function _executeStrategy(address asset, uint256 amount, uint256 premium, bytes calldata)
        internal override
    {
        require(asset == address(token), "asset");
        token.mint(address(this), amount + premium);
    }

    function setPolicy(uint256 maxAmount, uint256 maxPremium) external {
        setAssetPolicy(address(token), true, maxAmount);
        setPremiumCap(address(token), maxPremium);
    }

    function pauseReceiver(bool value) external {
        setPaused(value);
    }
}

contract FlashloanReceiverBaseTest {
    function _setup(uint256 premium) internal returns (
        MockFlashloanToken token,
        MockFlashloanProvider provider,
        TestReceiver receiver
    ) {
        token = new MockFlashloanToken();
        provider = new MockFlashloanProvider();
        receiver = new TestReceiver(address(provider), address(token));
        provider.configure(address(token), premium, false);
        receiver.setPolicy(1_000_000, 10_000);
    }

    function testSuccessfulLoanRepaysAndConsumesAllowance() external {
        (MockFlashloanToken token, MockFlashloanProvider provider, TestReceiver receiver) = _setup(10);
        receiver.requestFlashloan(address(token), 100, "");
        require(token.balanceOf(address(provider)) == 110, "principal plus premium not repaid");
        require(token.allowance(address(receiver), address(provider)) == 0, "allowance remains");
    }

    function testRejectsPremiumAboveConfiguredCap() external {
        (MockFlashloanToken token, MockFlashloanProvider provider, TestReceiver receiver) = _setup(11);
        receiver.setPolicy(1_000_000, 10);
        (bool ok,) = address(receiver).call(
            abi.encodeCall(receiver.requestFlashloan, (address(token), 100, bytes("")))
        );
        require(!ok, "premium cap bypassed");
        provider;
    }

    function testRejectsProviderThatSkipsCallback() external {
        (MockFlashloanToken token, MockFlashloanProvider provider, TestReceiver receiver) = _setup(10);
        provider.configure(address(token), 10, true);
        (bool ok,) = address(receiver).call(
            abi.encodeCall(receiver.requestFlashloan, (address(token), 100, bytes("")))
        );
        require(!ok, "missing callback accepted");
    }

    function testPauseBlocksLoan() external {
        (MockFlashloanToken token,, TestReceiver receiver) = _setup(10);
        receiver.pauseReceiver(true);
        (bool ok,) = address(receiver).call(
            abi.encodeCall(receiver.requestFlashloan, (address(token), 100, bytes("")))
        );
        require(!ok, "paused receiver accepted loan");
    }
}
