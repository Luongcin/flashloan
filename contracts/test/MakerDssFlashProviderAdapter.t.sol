// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "../src/adapters/MakerDssFlashProviderAdapter.sol";

contract MakerTestToken {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    function mint(address to, uint256 amount) external { balanceOf[to] += amount; }
    function transfer(address to, uint256 amount) external returns (bool) {
        require(balanceOf[msg.sender] >= amount, "balance");
        balanceOf[msg.sender] -= amount; balanceOf[to] += amount; return true;
    }
    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount; return true;
    }
    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        require(allowance[from][msg.sender] >= amount && balanceOf[from] >= amount, "transferFrom");
        allowance[from][msg.sender] -= amount; balanceOf[from] -= amount; balanceOf[to] += amount; return true;
    }
}

contract MakerTestDssFlash {
    MakerTestToken public immutable token;
    uint256 public immutable fee;
    bool public returnFalse;
    constructor(address token_, uint256 fee_) { token = MakerTestToken(token_); fee = fee_; }
    function setReturnFalse(bool value) external { returnFalse = value; }
    function flashLoan(address receiver, address tokenAddress, uint256 amount, bytes calldata data)
        external returns (bool)
    {
        require(tokenAddress == address(token), "unsupported token");
        token.mint(receiver, amount);
        bytes32 response = MakerDssFlashProviderAdapter(receiver).onFlashLoan(
            msg.sender, tokenAddress, amount, fee, data
        );
        require(response == keccak256("ERC3156FlashBorrower.onFlashLoan"), "bad callback");
        require(token.allowance(receiver, address(this)) >= amount + fee, "repay approval");
        require(token.transferFrom(receiver, address(this), amount + fee), "repay transfer");
        return !returnFalse;
    }
}

contract MakerTestReceiver is IFlashloanReceiverCallback {
    address public immutable adapter;
    uint256 public feeCap;
    bool public accept = true;
    constructor(address adapter_) { adapter = adapter_; }
    function requestLoan(address asset, uint256 amount, bytes calldata data) external {
        IFlashloanProviderAdapter(adapter).flashLoan(address(this), asset, amount, data);
    }
    function setFeeCap(uint256 value) external { feeCap = value; }
    function setAccept(bool value) external { accept = value; }
    function onFlashloan(address initiator, address asset, uint256 amount, uint256 premium, bytes calldata)
        external returns (bool)
    {
        require(msg.sender == adapter && initiator == address(this), "auth");
        require(premium <= feeCap, "fee cap");
        require(MakerTestToken(asset).balanceOf(address(this)) >= amount, "principal");
        MakerTestToken(asset).mint(address(this), premium);
        require(MakerTestToken(asset).approve(adapter, amount + premium), "approve");
        return accept;
    }
}

contract MakerDssFlashProviderAdapterTest {
    function _setup(uint256 fee)
        internal returns (MakerTestToken token, MakerTestDssFlash lender, MakerDssFlashProviderAdapter adapter, MakerTestReceiver receiver)
    {
        token = new MakerTestToken();
        lender = new MakerTestDssFlash(address(token), fee);
        adapter = new MakerDssFlashProviderAdapter(address(lender), address(this));
        receiver = new MakerTestReceiver(address(adapter));
        adapter.setReceiver(address(receiver));
        receiver.setFeeCap(10);
    }

    function testBridgesErc3156CallbackAndRepays() external {
        (MakerTestToken token, MakerTestDssFlash lender, MakerDssFlashProviderAdapter adapter, MakerTestReceiver receiver) = _setup(5);
        receiver.requestLoan(address(token), 100, hex"1234");
        require(token.balanceOf(address(lender)) == 105, "lender repayment");
        require(token.balanceOf(address(adapter)) == 0, "adapter residue");
        require(token.allowance(address(adapter), address(lender)) == 0, "lender allowance");
        require(token.allowance(address(receiver), address(adapter)) == 0, "receiver allowance");
    }

    function testRejectsUnauthorizedRequester() external {
        (MakerTestToken token,, MakerDssFlashProviderAdapter adapter,) = _setup(1);
        (bool ok,) = address(adapter).call(abi.encodeWithSelector(
            adapter.flashLoan.selector, address(0xBEEF), address(token), 1, bytes("")
        ));
        require(!ok, "unauthorized");
    }

    function testRejectsReceiverRebinding() external {
        (,, MakerDssFlashProviderAdapter adapter,) = _setup(1);
        (bool ok,) = address(adapter).call(abi.encodeWithSelector(adapter.setReceiver.selector, address(0xBEEF)));
        require(!ok, "rebound");
    }

    function testRejectsFeeAboveReceiverCap() external {
        (MakerTestToken token,,, MakerTestReceiver receiver) = _setup(11);
        (bool ok,) = address(receiver).call(abi.encodeWithSelector(
            receiver.requestLoan.selector, address(token), 100, bytes("")
        ));
        require(!ok, "fee cap");
    }

    function testRejectsFalseNormalizedCallback() external {
        (MakerTestToken token,,, MakerTestReceiver receiver) = _setup(1);
        receiver.setAccept(false);
        (bool ok,) = address(receiver).call(abi.encodeWithSelector(
            receiver.requestLoan.selector, address(token), 100, bytes("")
        ));
        require(!ok, "false callback");
    }

    function testRejectsLenderReturningFalseAfterCallback() external {
        (MakerTestToken token, MakerTestDssFlash lender,, MakerTestReceiver receiver) = _setup(1);
        lender.setReturnFalse(true);
        (bool ok,) = address(receiver).call(abi.encodeWithSelector(
            receiver.requestLoan.selector, address(token), 100, bytes("")
        ));
        require(!ok, "false lender result");
    }
}
