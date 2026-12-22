// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "../src/adapters/ERC3156ProviderAdapter.sol";

contract ERC3156TestToken {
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

contract ERC3156TestLender {
    ERC3156TestToken public immutable token;
    uint256 public immutable fee;
    bool public returnFalse;
    constructor(address token_, uint256 fee_) { token = ERC3156TestToken(token_); fee = fee_; }
    function maxFlashLoan(address token_) external view returns (uint256) {
        return token_ == address(token) ? type(uint256).max : 0;
    }
    function flashFee(address token_, uint256) external view returns (uint256) {
        require(token_ == address(token), "unsupported"); return fee;
    }
    function setReturnFalse(bool value) external { returnFalse = value; }
    function flashLoan(IERC3156GenericBorrower borrower, address token_, uint256 amount, bytes calldata data)
        external returns (bool)
    {
        require(token_ == address(token), "unsupported");
        token.mint(address(borrower), amount);
        bytes32 response = borrower.onFlashLoan(msg.sender, token_, amount, fee, data);
        require(response == keccak256("ERC3156FlashBorrower.onFlashLoan"), "magic");
        require(token.allowance(address(borrower), address(this)) >= amount + fee, "approval");
        require(token.transferFrom(address(borrower), address(this), amount + fee), "repayment");
        return !returnFalse;
    }
}

contract ERC3156TestReceiver is IFlashloanReceiverCallback {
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
        require(ERC3156TestToken(asset).balanceOf(address(this)) >= amount, "principal");
        ERC3156TestToken(asset).mint(address(this), premium);
        require(ERC3156TestToken(asset).approve(adapter, amount + premium), "approve");
        return accept;
    }
}

contract ERC3156ProviderAdapterTest {
    function _setup(uint256 fee) internal returns (
        ERC3156TestToken token, ERC3156TestLender lender,
        ERC3156ProviderAdapter adapter, ERC3156TestReceiver receiver
    ) {
        token = new ERC3156TestToken();
        lender = new ERC3156TestLender(address(token), fee);
        adapter = new ERC3156ProviderAdapter(address(lender), address(this));
        receiver = new ERC3156TestReceiver(address(adapter));
        adapter.setReceiver(address(receiver));
        receiver.setFeeCap(10);
    }

    function testBridgesCallbackAndRepaysExactAmount() external {
        (ERC3156TestToken token, ERC3156TestLender lender,, ERC3156TestReceiver receiver) = _setup(5);
        receiver.requestLoan(address(token), 100, hex"1234");
        require(token.balanceOf(address(lender)) == 105, "lender repayment");
        require(token.balanceOf(address(receiver)) == 0, "receiver balance");
        require(token.allowance(address(receiver), address(this)) == 0, "receiver allowance");
    }

    function testRejectsUnauthorizedRequester() external {
        (ERC3156TestToken token,, ERC3156ProviderAdapter adapter,) = _setup(1);
        (bool ok,) = address(adapter).call(abi.encodeWithSelector(
            adapter.flashLoan.selector, address(0xBEEF), address(token), 1, bytes("")
        ));
        require(!ok, "unauthorized");
    }

    function testRejectsReceiverRebinding() external {
        (,, ERC3156ProviderAdapter adapter,) = _setup(1);
        (bool ok,) = address(adapter).call(abi.encodeWithSelector(adapter.setReceiver.selector, address(0xBEEF)));
        require(!ok, "rebound");
    }

    function testRejectsFeeAboveReceiverCap() external {
        (ERC3156TestToken token,,, ERC3156TestReceiver receiver) = _setup(11);
        (bool ok,) = address(receiver).call(abi.encodeWithSelector(
            receiver.requestLoan.selector, address(token), 100, bytes("")
        ));
        require(!ok, "fee cap");
    }

    function testRejectsFalseReceiverCallback() external {
        (ERC3156TestToken token,,, ERC3156TestReceiver receiver) = _setup(1);
        receiver.setAccept(false);
        (bool ok,) = address(receiver).call(abi.encodeWithSelector(
            receiver.requestLoan.selector, address(token), 100, bytes("")
        ));
        require(!ok, "callback false");
    }

    function testRejectsSpoofedCallback() external {
        (,, ERC3156ProviderAdapter adapter,) = _setup(1);
        (bool ok,) = address(adapter).call(abi.encodeWithSelector(
            adapter.onFlashLoan.selector, address(adapter), address(0x1234), 1, 0, bytes("")
        ));
        require(!ok, "spoofed");
    }

    function testRejectsLenderReturningFalse() external {
        (ERC3156TestToken token, ERC3156TestLender lender,, ERC3156TestReceiver receiver) = _setup(1);
        lender.setReturnFalse(true);
        (bool ok,) = address(receiver).call(abi.encodeWithSelector(
            receiver.requestLoan.selector, address(token), 100, bytes("")
        ));
        require(!ok, "lender false");
    }
}
