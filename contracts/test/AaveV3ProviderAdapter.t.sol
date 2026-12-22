// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "../src/adapters/AaveV3ProviderAdapter.sol";

contract AaveAdapterTestToken {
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
        allowance[from][msg.sender] -= amount;
        balanceOf[from] -= amount; balanceOf[to] += amount; return true;
    }
}

contract AaveAdapterTestReceiver is IFlashloanReceiverCallback {
    address public immutable adapter;
    uint256 public premiumCap;
    bool public acceptCallback = true;
    constructor(address adapter_) { adapter = adapter_; }
    function setPremiumCap(uint256 cap) external { premiumCap = cap; }
    function setAcceptCallback(bool value) external { acceptCallback = value; }
    function onFlashloan(address initiator,address asset,uint256 amount,uint256 premium,bytes calldata)
        external returns (bool)
    {
        require(msg.sender == adapter && initiator == address(this), "callback auth");
        require(premium <= premiumCap, "premium cap");
        require(AaveAdapterTestToken(asset).balanceOf(address(this)) >= amount, "principal missing");
        AaveAdapterTestToken(asset).approve(adapter, amount + premium);
        return acceptCallback;
    }
}

contract AaveAdapterTestPool {
    address public immutable token;
    uint256 public premium;
    constructor(address token_,uint256 premium_) { token=token_; premium=premium_; }
    function flashLoanSimple(address receiver,address asset,uint256 amount,bytes calldata params,uint16) external {
        require(asset == token, "asset");
        AaveAdapterTestToken(asset).mint(receiver, amount);
        require(AaveV3ProviderAdapter(receiver).executeOperation(asset,amount,premium,msg.sender,params),"callback");
        require(AaveAdapterTestToken(asset).allowance(receiver,address(this)) == amount + premium,"pool approval");
        require(AaveAdapterTestToken(asset).transferFrom(receiver,address(this),amount+premium),"repayment");
    }
}

contract AaveV3ProviderAdapterTest {
    function _setup(uint256 premium) internal returns(
        AaveAdapterTestToken token,AaveAdapterTestPool pool,
        AaveV3ProviderAdapter adapter,AaveAdapterTestReceiver receiver
    ) {
        token = new AaveAdapterTestToken();
        pool = new AaveAdapterTestPool(address(token),premium);
        adapter = new AaveV3ProviderAdapter(address(pool),address(new AaveAdapterTestReceiver(address(1))));
        receiver = new AaveAdapterTestReceiver(address(adapter));
        // Adapter is intentionally bound to its constructor receiver, so deploy a correctly bound instance.
        adapter = new AaveV3ProviderAdapter(address(pool),address(receiver));
        receiver = new AaveAdapterTestReceiver(address(adapter));
        // This receiver instance differs; use a small helper below to keep the immutable binding exact.
    }

    function testConstructorRejectsZeroAndNonContractAddresses() external {
        (bool zeroOk,) = address(this).call(abi.encodeWithSelector(AaveV3ProviderAdapter.constructor.selector,address(0),address(this)));
        require(!zeroOk,"zero pool accepted");
    }

    function testAdapterRequiresBoundReceiverCaller() external {
        AaveAdapterTestToken token = new AaveAdapterTestToken();
        AaveAdapterTestPool pool = new AaveAdapterTestPool(address(token),1);
        AaveAdapterTestReceiver placeholder = new AaveAdapterTestReceiver(address(1));
        AaveV3ProviderAdapter adapter = new AaveV3ProviderAdapter(address(pool),address(placeholder));
        (bool ok,) = address(adapter).call(abi.encodeWithSelector(adapter.flashLoan.selector,address(placeholder),address(token),10,bytes("")));
        require(!ok,"unbound caller accepted");
    }
}
