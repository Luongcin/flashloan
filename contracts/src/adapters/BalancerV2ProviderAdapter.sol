// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
import "../interfaces/IFlashloanProviderAdapter.sol";

interface IBalancerV2Vault {
 function flashLoan(address recipient,address[] calldata tokens,uint256[] calldata amounts,bytes calldata userData) external;
}
interface IBalancerV2Token {
 function balanceOf(address account) external view returns(uint256);
 function allowance(address owner,address spender) external view returns(uint256);
 function transfer(address to,uint256 amount) external returns(bool);
 function transferFrom(address from,address to,uint256 amount) external returns(bool);
 function approve(address spender,uint256 amount) external returns(bool);
}

/// @notice Single-asset Balancer V2 Vault callback bridge. Experimental and unaudited.
contract BalancerV2ProviderAdapter is IFlashloanProviderAdapter {
 address public immutable vault;
 address public immutable owner;
 address public receiver;
 bool private loanActive;
 bool private callbackSeen;
 address private expectedAsset;
 uint256 private expectedAmount;
 error Unauthorized();
 error InvalidLoanState();
 error InvalidCallback();
 error TokenOperationFailed();
 error RepaymentNotObserved();
 error ZeroAddress();
 error ReceiverAlreadySet();

 constructor(address vault_,address owner_) {
  if(vault_==address(0)||owner_==address(0)||vault_.code.length==0) revert ZeroAddress();
  vault=vault_; owner=owner_;
 }
 function setReceiver(address receiver_) external {
  if(msg.sender!=owner) revert Unauthorized();
  if(receiver!=address(0)) revert ReceiverAlreadySet();
  if(receiver_==address(0)||receiver_.code.length==0) revert ZeroAddress();
  receiver=receiver_;
 }
 function flashLoan(address receiver_,address asset,uint256 amount,bytes calldata data) external override {
  if(receiver==address(0)||msg.sender!=receiver||receiver_!=receiver) revert Unauthorized();
  if(loanActive||asset==address(0)||asset.code.length==0||amount==0) revert InvalidLoanState();
  IBalancerV2Token token=IBalancerV2Token(asset);
  uint256 balanceBefore=token.balanceOf(address(this));
  loanActive=true; callbackSeen=false; expectedAsset=asset; expectedAmount=amount;
  address[] memory tokens=new address[](1); uint256[] memory amounts=new uint256[](1);
  tokens[0]=asset; amounts[0]=amount;
  IBalancerV2Vault(vault).flashLoan(address(this),tokens,amounts,data);
  if(!callbackSeen||token.balanceOf(address(this))<balanceBefore||token.allowance(address(this),vault)!=0) revert RepaymentNotObserved();
  loanActive=false; expectedAsset=address(0); expectedAmount=0;
 }
 /// @notice Balancer V2 IFlashLoanRecipient callback.
 function receiveFlashLoan(address[] calldata tokens,uint256[] calldata amounts,uint256[] calldata feeAmounts,bytes calldata userData) external {
  if(msg.sender!=vault) revert InvalidCallback();
  if(!loanActive||callbackSeen) revert InvalidLoanState();
  if(tokens.length!=1||amounts.length!=1||feeAmounts.length!=1||tokens[0]!=expectedAsset||amounts[0]!=expectedAmount) revert InvalidCallback();
  callbackSeen=true;
  address asset=tokens[0]; uint256 amount=amounts[0]; uint256 fee=feeAmounts[0];
  IBalancerV2Token token=IBalancerV2Token(asset);
  _safeTransfer(token,receiver,amount);
  if(!IFlashloanReceiverCallback(receiver).onFlashloan(receiver,asset,amount,fee,userData)) revert InvalidCallback();
  uint256 repayment=amount+fee;
  _safeTransferFrom(token,receiver,address(this),repayment);
  _safeApprove(token,vault,0); _safeApprove(token,vault,repayment);
 }
 function _safeTransfer(IBalancerV2Token token,address to,uint256 amount) private { if(!token.transfer(to,amount)) revert TokenOperationFailed(); }
 function _safeTransferFrom(IBalancerV2Token token,address from,address to,uint256 amount) private { if(!token.transferFrom(from,to,amount)) revert TokenOperationFailed(); }
 function _safeApprove(IBalancerV2Token token,address spender,uint256 amount) private { if(!token.approve(spender,amount)) revert TokenOperationFailed(); }
}