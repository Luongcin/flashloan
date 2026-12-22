// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
import "../src/adapters/BalancerV2ProviderAdapter.sol";

contract BalancerTestToken {
 mapping(address=>uint256) public balanceOf;
 mapping(address=>mapping(address=>uint256)) public allowance;
 function mint(address to,uint256 n) external { balanceOf[to]+=n; }
 function transfer(address to,uint256 n) external returns(bool) { require(balanceOf[msg.sender]>=n,"balance"); balanceOf[msg.sender]-=n; balanceOf[to]+=n; return true; }
 function approve(address spender,uint256 n) external returns(bool) { allowance[msg.sender][spender]=n; return true; }
 function transferFrom(address from,address to,uint256 n) external returns(bool) { require(allowance[from][msg.sender]>=n&&balanceOf[from]>=n,"transferFrom"); allowance[from][msg.sender]-=n; balanceOf[from]-=n; balanceOf[to]+=n; return true; }
}
contract BalancerTestVault {
 uint256 public fee;
 constructor(uint256 fee_) { fee=fee_; }
 function flashLoan(address recipient,address[] calldata tokens,uint256[] calldata amounts,bytes calldata data) external {
  require(tokens.length==1&&amounts.length==1,"one asset");
  BalancerTestToken(tokens[0]).mint(recipient,amounts[0]);
  uint256[] memory fees=new uint256[](1); fees[0]=fee;
  BalancerV2ProviderAdapter(recipient).receiveFlashLoan(tokens,amounts,fees,data);
  require(BalancerTestToken(tokens[0]).allowance(recipient,address(this))==amounts[0]+fee,"approval");
  require(BalancerTestToken(tokens[0]).transferFrom(recipient,address(this),amounts[0]+fee),"repay");
 }
}
contract BalancerTestReceiver is IFlashloanReceiverCallback {
 address public immutable adapter; uint256 public feeCap; bool public accept=true;
 constructor(address a) { adapter=a; }
 function requestLoan(address asset,uint256 amount,bytes calldata data) external { IFlashloanProviderAdapter(adapter).flashLoan(address(this),asset,amount,data); }
 function setFeeCap(uint256 n) external { feeCap=n; }
 function setAccept(bool b) external { accept=b; }
 function onFlashloan(address initiator,address asset,uint256 amount,uint256 fee,bytes calldata) external returns(bool) {
  require(msg.sender==adapter&&initiator==address(this),"auth");
  require(fee<=feeCap,"fee cap");
  require(BalancerTestToken(asset).balanceOf(address(this))>=amount,"principal");
  BalancerTestToken(asset).mint(address(this),fee);
  require(BalancerTestToken(asset).approve(adapter,amount+fee),"approve");
  return accept;
 }
}
contract BalancerV2ProviderAdapterTest {
 function setup(uint256 fee) internal returns(BalancerTestToken t,BalancerTestVault v,BalancerV2ProviderAdapter a,BalancerTestReceiver r) {
  t=new BalancerTestToken(); v=new BalancerTestVault(fee); a=new BalancerV2ProviderAdapter(address(v),address(this)); r=new BalancerTestReceiver(address(a)); a.setReceiver(address(r)); r.setFeeCap(10);
 }
 function testCallbackAndRepayment() external {
  (BalancerTestToken t,BalancerTestVault v,BalancerV2ProviderAdapter a,BalancerTestReceiver r)=setup(4);
  r.requestLoan(address(t),100,hex"abcd");
  require(t.balanceOf(address(v))==104,"vault repayment");
  require(t.balanceOf(address(a))==0,"adapter balance");
  require(t.allowance(address(a),address(v))==0,"vault allowance");
  require(t.allowance(address(r),address(a))==0,"receiver allowance");
 }
 function testRejectsUnauthorizedCaller() external {
  (BalancerTestToken t,,BalancerV2ProviderAdapter a,)=setup(1);
  (bool ok,)=address(a).call(abi.encodeWithSelector(a.flashLoan.selector,address(0xBEEF),address(t),10,bytes("")));
  require(!ok,"unauthorized");
 }
 function testRejectsReceiverRebinding() external {
  (,,BalancerV2ProviderAdapter a,)=setup(1);
  (bool ok,)=address(a).call(abi.encodeWithSelector(a.setReceiver.selector,address(0xBEEF)));
  require(!ok,"rebound");
 }
 function testRejectsFeeAboveCap() external {
  (BalancerTestToken t,,BalancerV2ProviderAdapter a,)=setup(11);
  (bool ok,)=address(r).call(abi.encodeWithSelector(r.requestLoan.selector,address(t),100,bytes("")));
  require(!ok,"fee cap bypass");
 }
 function testRejectsFalseCallback() external {
  (BalancerTestToken t,,BalancerV2ProviderAdapter a,BalancerTestReceiver r)=setup(1);
  r.setAccept(false);
  (bool ok,)=address(r).call(abi.encodeWithSelector(r.requestLoan.selector,address(t),100,bytes("")));
  require(!ok,"false callback");
 }
 function testRejectsUnexpectedMultiAssetCallback() external {
  (BalancerTestToken t,,BalancerV2ProviderAdapter a,)=setup(1);
  address[] memory tokens=new address[](2); uint256[] memory amounts=new uint256[](2); uint256[] memory fees=new uint256[](2);
  tokens[0]=address(t); tokens[1]=address(t); amounts[0]=1; amounts[1]=1;
  (bool ok,)=address(a).call(abi.encodeWithSelector(a.receiveFlashLoan.selector,tokens,amounts,fees,bytes("")));
  require(!ok,"multi asset callback");
 }
}