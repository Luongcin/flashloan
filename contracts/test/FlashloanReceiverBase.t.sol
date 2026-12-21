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
    uint8 public callbackMode;
    address public token;

    function configure(address token_, uint256 premium_, bool omitCallback_) external {
        token = token_;
        premium = premium_;
        omitCallback = omitCallback_;
        callbackMode = 0;
    }

    function setCallbackMode(uint8 mode) external {
        callbackMode = mode;
    }

    function flashLoan(address receiver, address asset, uint256 amount, bytes calldata data) external override {
        require(asset == token, "wrong token");
        if (omitCallback) return;

        IFlashloanReceiverCallback callback = IFlashloanReceiverCallback(receiver);
        if (callbackMode == 1) {
            callback.onFlashloan(address(0xBEEF), asset, amount, premium, data);
        } else if (callbackMode == 2) {
            callback.onFlashloan(receiver, asset, amount + 1, premium, data);
        } else if (callbackMode == 4) {
            callback.onFlashloan(receiver, address(0xBEEF), amount, premium, data);
        } else {
            callback.onFlashloan(receiver, asset, amount, premium, data);
            if (callbackMode == 3) {
                callback.onFlashloan(receiver, asset, amount, premium, data);
            }
        }

        require(IERC20Flashloan(asset).allowance(receiver, address(this)) == amount + premium, "approval");
        require(MockFlashloanToken(asset).transferFrom(receiver, address(this), amount + premium), "pull");
    }
}

contract TestReceiver is FlashloanReceiverBase {
    MockFlashloanToken public immutable token;

    constructor(address provider_, address token_, address owner_) FlashloanReceiverBase(provider_, owner_) {
        token = MockFlashloanToken(token_);
    }

    function _executeStrategy(address asset, uint256 amount, uint256 premium, bytes calldata)
        internal override
    {
        require(asset == address(token), "asset");
        token.mint(address(this), amount + premium);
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
        receiver = new TestReceiver(address(provider), address(token), address(this));
        provider.configure(address(token), premium, false);
        receiver.setAssetPolicy(address(token), true, 1_000_000);
        receiver.setPremiumCap(address(token), 10_000);
    }

    function _expectLoanFailure(TestReceiver receiver, MockFlashloanToken token) internal {
        (bool ok,) = address(receiver).call(
            abi.encodeCall(receiver.requestFlashloan, (address(token), 100, bytes("")))
        );
        require(!ok, "invalid callback accepted");
    }

    function testSuccessfulLoanRepaysAndConsumesAllowance() external {
        (MockFlashloanToken token, MockFlashloanProvider provider, TestReceiver receiver) = _setup(10);
        receiver.requestFlashloan(address(token), 100, "");
        require(token.balanceOf(address(provider)) == 110, "principal plus premium not repaid");
        require(token.allowance(address(receiver), address(provider)) == 0, "allowance remains");
    }

    function testRejectsPremiumAboveConfiguredCap() external {
        (MockFlashloanToken token,, TestReceiver receiver) = _setup(11);
        receiver.setPremiumCap(address(token), 10);
        _expectLoanFailure(receiver, token);
    }

    function testRejectsProviderThatSkipsCallback() external {
        (MockFlashloanToken token, MockFlashloanProvider provider, TestReceiver receiver) = _setup(10);
        provider.configure(address(token), 10, true);
        _expectLoanFailure(receiver, token);
    }

    function testRejectsSpoofedInitiator() external {
        (MockFlashloanToken token, MockFlashloanProvider provider, TestReceiver receiver) = _setup(10);
        provider.setCallbackMode(1);
        _expectLoanFailure(receiver, token);
    }

    function testRejectsMismatchedCallbackAmount() external {
        (MockFlashloanToken token, MockFlashloanProvider provider, TestReceiver receiver) = _setup(10);
        provider.setCallbackMode(2);
        _expectLoanFailure(receiver, token);
    }

    function testRejectsDuplicateCallback() external {
        (MockFlashloanToken token, MockFlashloanProvider provider, TestReceiver receiver) = _setup(10);
        provider.setCallbackMode(3);
        _expectLoanFailure(receiver, token);
    }

    function testRejectsMismatchedCallbackAsset() external {
        (MockFlashloanToken token, MockFlashloanProvider provider, TestReceiver receiver) = _setup(10);
        provider.setCallbackMode(4);
        _expectLoanFailure(receiver, token);
    }

    function testPauseBlocksLoan() external {
        (MockFlashloanToken token,, TestReceiver receiver) = _setup(10);
        receiver.setPaused(true);
        _expectLoanFailure(receiver, token);
    }
}
