// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "../src/adapters/SparkLendProviderAdapter.sol";

contract SparkTestToken {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    function mint(address to, uint256 n) external { balanceOf[to] += n; }
    function transfer(address to, uint256 n) external returns (bool) {
        require(balanceOf[msg.sender] >= n, "balance"); balanceOf[msg.sender] -= n; balanceOf[to] += n; return true;
    }
    function approve(address spender, uint256 n) external returns (bool) { allowance[msg.sender][spender] = n; return true; }
    function transferFrom(address from, address to, uint256 n) external returns (bool) {
        require(allowance[from][msg.sender] >= n && balanceOf[from] >= n, "transferFrom");
        allowance[from][msg.sender] -= n; balanceOf[from] -= n; balanceOf[to] += n; return true;
    }
}
contract SparkTestPool {
    address public immutable token;
    uint256 public premium;
    constructor(address t, uint256 p) { token=t; premium=p; }
    function flashLoanSimple(address receiver,address asset,uint256 amount,bytes calldata params,uint16) external {
        require(asset==token,"asset"); SparkTestToken(asset).mint(receiver,amount);
        require(SparkLendProviderAdapter(receiver).executeOperation(asset,amount,premium,msg.sender,params),"callback");
        require(SparkTestToken(asset).allowance(receiver,address(this))==amount+premium,"approval");
        require(SparkTestToken(asset).transferFrom(receiver,address(this),amount+premium),"repayment");
    }
}
contract SparkTestReceiver is IFlashloanReceiverCallback {
    address public immutable adapter; uint256 public premiumCap; bool public accept=true;
    constructor(address a) { adapter=a; }
    function requestLoan(address asset,uint256 amount,bytes calldata data) external {
        IFlashloanProviderAdapter(adapter).flashLoan(address(this),asset,amount,data);
    }
    function setPremiumCap(uint256 n) external { premiumCap=n; }
    function setAccept(bool b) external { accept=b; }
    function onFlashloan(address initiator,address asset,uint256 amount,uint256 premium,bytes calldata) external returns(bool) {
        require(msg.sender==adapter && initiator==address(this),"auth");
        require(premium<=premiumCap,"premium cap");
        require(SparkTestToken(asset).balanceOf(address(this))>=amount,"principal");
        SparkTestToken(asset).mint(address(this),premium);
        require(SparkTestToken(asset).approve(adapter,amount+premium),"approve");
        return accept;
    }
}
contract SparkLendProviderAdapterTest {
    function _setup(uint256 premium) internal returns(SparkTestToken t,SparkTestPool p,SparkLendProviderAdapter a,SparkTestReceiver r) {
        t=new SparkTestToken(); p=new SparkTestPool(address(t),premium);
        a=new SparkLendProviderAdapter(address(p),address(this));
        r=new SparkTestReceiver(address(a)); a.setReceiver(address(r)); r.setPremiumCap(10);
    }
    function testBridgesCallbackAndRepaysPool() external {
        (SparkTestToken t,SparkTestPool p,SparkLendProviderAdapter a,SparkTestReceiver r)=_setup(5);
        r.requestLoan(address(t),100,hex"1234");
        require(t.balanceOf(address(p))==105,"repayment");
        require(t.balanceOf(address(a))==0,"adapter residue");
        require(t.allowance(address(a),address(p))==0,"pool allowance");
        require(t.allowance(address(r),address(a))==0,"receiver allowance");
    }
    function testRejectsUnauthorizedRequester() external {
        (SparkTestToken t,,SparkLendProviderAdapter a,)=_setup(1);
        (bool ok,)=address(a).call(abi.encodeWithSelector(a.flashLoan.selector,address(0xBEEF),address(t),1,bytes("")));
        require(!ok,"unauthorized");
    }
    function testRejectsReceiverRebinding() external {
        (,,SparkLendProviderAdapter a,)=_setup(1);
        (bool ok,)=address(a).call(abi.encodeWithSelector(a.setReceiver.selector,address(0xBEEF)));
        require(!ok,"rebound");
    }
    function testRejectsPremiumAboveCap() external {
        (SparkTestToken t,,,SparkTestReceiver r)=_setup(11);
        (bool ok,)=address(r).call(abi.encodeWithSelector(r.requestLoan.selector,address(t),100,bytes("")));
        require(!ok,"premium cap");
    }
    function testRejectsFalseCallback() external {
        (SparkTestToken t,,SparkLendProviderAdapter a,SparkTestReceiver r)=_setup(1);
        r.setAccept(false);
        (bool ok,)=address(r).call(abi.encodeWithSelector(r.requestLoan.selector,address(t),100,bytes("")));
        require(!ok,"false callback");
    }
}
