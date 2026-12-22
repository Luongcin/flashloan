// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "../src/adapters/BalancerV3ProviderAdapter.sol";

contract BalancerV3TestToken {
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

contract BalancerV3TestVault {
    mapping(address => uint256) public reserves;
    mapping(address => uint256) public debt;
    bool public unlocked;
    address private locker;
    address private loanToken;

    function seed(address token, uint256 amount) external {
        BalancerV3TestToken(token).mint(address(this), amount);
        reserves[token] += amount;
    }

    function unlock(bytes calldata data) external returns (bytes memory result) {
        require(!unlocked, "already unlocked");
        unlocked = true;
        locker = msg.sender;
        (bool ok, bytes memory returned) = msg.sender.call(data);
        if (!ok) assembly { revert(add(returned, 32), mload(returned)) }
        unlocked = false;
        locker = address(0);
        loanToken = address(0);
        return returned;
    }

    function sendTo(address token, address to, uint256 amount) external {
        require(unlocked && msg.sender == locker, "not locker");
        require(reserves[token] >= amount, "reserve");
        reserves[token] -= amount;
        debt[token] += amount;
        loanToken = token;
        require(BalancerV3TestToken(token).transfer(to, amount), "send");
    }

    function settle(address token, uint256 amountHint) external returns (uint256 credit) {
        require(unlocked && msg.sender == locker, "not locker");
        uint256 current = BalancerV3TestToken(token).balanceOf(address(this));
        require(current >= reserves[token], "negative credit");
        credit = current - reserves[token];
        if (credit > amountHint) credit = amountHint;
        require(credit <= debt[token], "over-settle");
        reserves[token] += credit;
        debt[token] -= credit;
    }
}

contract BalancerV3TestReceiver is IFlashloanReceiverCallback {
    address public immutable adapter;
    bool public accept = true;
    constructor(address adapter_) { adapter = adapter_; }
    function requestLoan(address asset, uint256 amount, bytes calldata data) external {
        IFlashloanProviderAdapter(adapter).flashLoan(address(this), asset, amount, data);
    }
    function setAccept(bool value) external { accept = value; }
    function onFlashloan(address initiator, address asset, uint256 amount, uint256 premium, bytes calldata)
        external returns (bool)
    {
        require(msg.sender == adapter && initiator == address(this), "auth");
        require(premium == 0, "v3 premium must be zero");
        require(BalancerV3TestToken(asset).balanceOf(address(this)) >= amount, "principal");
        require(BalancerV3TestToken(asset).approve(adapter, amount), "approve");
        return accept;
    }
}

contract BalancerV3ProviderAdapterTest {
    function _setup()
        internal returns (BalancerV3TestToken token, BalancerV3TestVault vault, BalancerV3ProviderAdapter adapter, BalancerV3TestReceiver receiver)
    {
        token = new BalancerV3TestToken();
        vault = new BalancerV3TestVault();
        vault.seed(address(token), 10_000);
        adapter = new BalancerV3ProviderAdapter(address(vault), address(this));
        receiver = new BalancerV3TestReceiver(address(adapter));
        adapter.setReceiver(address(receiver));
    }

    function testUnlockSendToCallbackAndSettleRepayment() external {
        (BalancerV3TestToken token, BalancerV3TestVault vault, BalancerV3ProviderAdapter adapter, BalancerV3TestReceiver receiver) = _setup();
        receiver.requestLoan(address(token), 100, hex"1234");
        require(token.balanceOf(address(vault)) == 10_000, "vault balance");
        require(vault.reserves(address(token)) == 10_000, "vault reserves");
        require(vault.debt(address(token)) == 0, "vault debt");
        require(token.balanceOf(address(adapter)) == 0, "adapter residue");
        require(!vault.unlocked(), "vault locked after call");
    }

    function testRejectsUnauthorizedRequester() external {
        (BalancerV3TestToken token,, BalancerV3ProviderAdapter adapter,) = _setup();
        (bool ok,) = address(adapter).call(abi.encodeWithSelector(
            adapter.flashLoan.selector, address(0xBEEF), address(token), 1, bytes("")
        ));
        require(!ok, "unauthorized");
    }

    function testRejectsReceiverRebinding() external {
        (,, BalancerV3ProviderAdapter adapter,) = _setup();
        (bool ok,) = address(adapter).call(abi.encodeWithSelector(adapter.setReceiver.selector, address(0xBEEF)));
        require(!ok, "rebound");
    }

    function testRejectsFalseNormalizedCallback() external {
        (BalancerV3TestToken token,, , BalancerV3TestReceiver receiver) = _setup();
        receiver.setAccept(false);
        (bool ok,) = address(receiver).call(abi.encodeWithSelector(
            receiver.requestLoan.selector, address(token), 100, bytes("")
        ));
        require(!ok, "false callback");
    }

    function testRejectsDirectSpoofedUnlockCallback() external {
        (,, BalancerV3ProviderAdapter adapter,) = _setup();
        (bool ok,) = address(adapter).call(abi.encodeWithSelector(
            adapter.unlockCallback.selector, address(0x1234), 1, bytes("")
        ));
        require(!ok, "spoofed callback");
    }
}
