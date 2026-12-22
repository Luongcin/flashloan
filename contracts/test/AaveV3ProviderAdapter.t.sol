// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "../src/adapters/AaveV3ProviderAdapter.sol";

contract AaveAdapterTestToken {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    function mint(address to,uint256 amount) external { balanceOf[to] += amount; }
    function transfer(address to,uint256 amount) external returns(bool) {
        require(balanceOf[msg.sender] >= amount,"balance");
        balanceOf[msg.sender] -= amount; balanceOf[to] += amount; return true;
    }
    function approve(address spender,uint256 amount) external returns(bool) {
        allowance[msg.sender][spender] = amount; return true;
    }
    function transferFrom(address from,address to,uint256 amount) external returns(bool) {
        require(allowance[from][msg.sender] >= amount && balanceOf[from] >= amount,"transferFrom");
        allowance[from][msg.sender] -= amount;
        balanceOf[from] -= amount; balanceOf[to] += amount; return true;
    }
}

contract AaveAdapterTestPool {
    address public immutable token;
    uint256 public premium;
    constructor(address token_,uint256 premium_) { token=token_; premium=premium_; }
    function flashLoanSimple(address receiver,address asset,uint256 amount,bytes calldata params,uint16) external {
        require(asset == token,"asset");
        AaveAdapterTestToken(asset).mint(receiver,amount);
        require(AaveV3ProviderAdapter(receiver).executeOperation(asset,amount,premium,msg.sender,params),"callback");
        require(AaveAdapterTestToken(asset).allowance(receiver,address(this)) == amount+premium,"pool approval");
        require(AaveAdapterTestToken(asset).transferFrom(receiver,address(this),amount+premium),"repayment");
    }
}

contract AaveAdapterTestReceiver is IFlashloanReceiverCallback {
    address public immutable adapter;
    uint256 public premiumCap;
    bool public acceptCallback = true;
    constructor(address adapter_) { adapter=adapter_; }
    function requestLoan(address asset,uint256 amount,bytes calldata data) external { IFlashloanProviderAdapter(adapter).flashLoan(address(this),asset,amount,data); }
    function setPremiumCap(uint256 cap) external { premiumCap=cap; }
    function setAcceptCallback(bool value) external { acceptCallback=value; }
    function onFlashloan(address initiator,address asset,uint256 amount,uint256 premium,bytes calldata)
        external returns(bool)
    {
        require(msg.sender==adapter && initiator==address(this),"callback auth");
        require(premium<=premiumCap,"premium cap");
        require(AaveAdapterTestToken(asset).balanceOf(address(this))>=amount,"principal missing");
        // Mock strategy profit funds the premium; production receiver must earn this through its strategy.
        AaveAdapterTestToken(asset).mint(address(this),premium);
        require(AaveAdapterTestToken(asset).approve(adapter,amount+premium),"approve");
        return acceptCallback;
    }
}

contract AaveV3ProviderAdapterTest {
    function _setup(uint256 premium) internal returns(
        AaveAdapterTestToken token,AaveAdapterTestPool pool,
        AaveV3ProviderAdapter adapter,AaveAdapterTestReceiver receiver
    ) {
        token=new AaveAdapterTestToken();
        pool=new AaveAdapterTestPool(address(token),premium);
        adapter=new AaveV3ProviderAdapter(address(pool),address(this));
        receiver=new AaveAdapterTestReceiver(address(adapter));
        adapter.setReceiver(address(receiver));
        receiver.setPremiumCap(10);
    }

    function testBridgesAaveCallbackAndRepaysPool() external {
        (AaveAdapterTestToken token,AaveAdapterTestPool pool,
         AaveV3ProviderAdapter adapter,AaveAdapterTestReceiver receiver)=_setup(5);
        receiver.requestLoan(address(token),100,hex"1234");
        require(token.balanceOf(address(pool))==105,"pool repayment");
        require(token.balanceOf(address(adapter))==0,"adapter residual");
        require(token.allowance(address(adapter),address(pool))==0,"pool allowance");
        require(token.allowance(address(receiver),address(adapter))==0,"adapter allowance");
    }

    function testRejectsCallerOtherThanBoundReceiver() external {
        (AaveAdapterTestToken token,,AaveV3ProviderAdapter adapter,)=_setup(1);
        (bool ok,)=address(adapter).call(abi.encodeWithSelector(adapter.flashLoan.selector,address(0xBEEF),address(token),10,bytes("")));
        require(!ok,"unauthorized caller accepted");
    }

    function testRejectsSecondReceiverBinding() external {
        (,,AaveV3ProviderAdapter adapter,)=_setup(1);
        (bool ok,)=address(adapter).call(abi.encodeWithSelector(adapter.setReceiver.selector,address(0xBEEF)));
        require(!ok,"receiver rebound");
    }

    function testRejectsPremiumAboveReceiverCap() external {
        (AaveAdapterTestToken token,, ,AaveAdapterTestReceiver receiver)=_setup(11);
        (bool ok,)=address(receiver).call(abi.encodeWithSelector(receiver.requestLoan.selector,address(token),100,bytes("")));
        require(!ok,"premium above cap accepted");
    }

    function testRejectsReceiverCallbackFalse() external {
        (AaveAdapterTestToken token,,AaveV3ProviderAdapter adapter,AaveAdapterTestReceiver receiver)=_setup(1);
        receiver.setAcceptCallback(false);
        (bool ok,)=address(receiver).call(abi.encodeWithSelector(receiver.requestLoan.selector,address(token),100,bytes("")));
        require(!ok,"false callback accepted");
    }
}
