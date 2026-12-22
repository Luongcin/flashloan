// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IFlashloanProviderAdapter, IFlashloanReceiverCallback, IERC20Flashloan} from "../interfaces/IFlashloanProviderAdapter.sol";

interface IBalancerV2Vault {
    function flashLoan(address recipient, address[] calldata tokens, uint256[] calldata amounts, bytes calldata userData) external;
}
interface IBalancerV2Recipient {
    function receiveFlashLoan(address[] calldata tokens, uint256[] calldata amounts, uint256[] calldata feeAmounts, bytes calldata userData) external;
}
interface IBalancerV2Token {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

/// @notice Single-token Balancer V2 Vault adapter. Fee is taken from the live callback.
/// @dev Not audited. Configure only with a verified Vault deployment and fork-test first.
contract BalancerV2FlashloanAdapter is IFlashloanProviderAdapter, IBalancerV2Recipient {
    IBalancerV2Vault public immutable vault;
    address private receiver;
    address private asset;
    uint256 private amount;
    bool private entered;
    bool private callbackSeen;
    error InvalidRequest();
    error InvalidCallback();
    error TokenOperationFailed();
    error RepaymentNotCompleted();

    constructor(address vault_) {
        if (vault_ == address(0) || vault_.code.length == 0) revert InvalidRequest();
        vault = IBalancerV2Vault(vault_);
    }

    function flashLoan(address receiver_, address asset_, uint256 amount_, bytes calldata data) external override {
        if (entered || msg.sender != receiver_ || receiver_ == address(0) || asset_ == address(0) || amount_ == 0) revert InvalidRequest();
        entered = true; receiver = receiver_; asset = asset_; amount = amount_; callbackSeen = false;
        uint256 beforeBalance = IERC20Flashloan(asset_).balanceOf(address(this));
        address[] memory tokens = new address[](1); tokens[0] = asset_;
        uint256[] memory amounts = new uint256[](1); amounts[0] = amount_;
        vault.flashLoan(address(this), tokens, amounts, abi.encode(receiver_, data));
        if (!callbackSeen || IERC20Flashloan(asset_).balanceOf(address(this)) < beforeBalance ||
            IERC20Flashloan(asset_).allowance(address(this), address(vault)) != 0) revert RepaymentNotCompleted();
        receiver = address(0); asset = address(0); amount = 0; callbackSeen = false; entered = false;
    }

    function receiveFlashLoan(address[] calldata tokens, uint256[] calldata amounts, uint256[] calldata feeAmounts, bytes calldata userData) external override {
        if (!entered || callbackSeen || msg.sender != address(vault) || tokens.length != 1 || amounts.length != 1 || feeAmounts.length != 1 ||
            tokens[0] != asset || amounts[0] != amount) revert InvalidCallback();
        callbackSeen = true;
        (address expectedReceiver, bytes memory data) = abi.decode(userData, (address, bytes));
        if (expectedReceiver != receiver) revert InvalidCallback();
        _transfer(asset, receiver, amount);
        if (!IFlashloanReceiverCallback(receiver).onFlashloan(receiver, asset, amount, feeAmounts[0], data)) revert InvalidCallback();
        uint256 repayment = amount + feeAmounts[0];
        _transferFrom(asset, receiver, address(this), repayment);
        _approve(asset, address(vault), repayment);
    }

    function _transfer(address token, address to, uint256 value) private {
        (bool ok, bytes memory ret) = token.call(abi.encodeWithSelector(IBalancerV2Token.transfer.selector, to, value));
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TokenOperationFailed();
    }
    function _transferFrom(address token, address from, address to, uint256 value) private {
        (bool ok, bytes memory ret) = token.call(abi.encodeWithSelector(IBalancerV2Token.transferFrom.selector, from, to, value));
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TokenOperationFailed();
    }
    function _approve(address token, address spender, uint256 value) private {
        (bool ok, bytes memory ret) = token.call(abi.encodeWithSelector(IERC20Flashloan.approve.selector, spender, 0));
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TokenOperationFailed();
        (ok, ret) = token.call(abi.encodeWithSelector(IERC20Flashloan.approve.selector, spender, value));
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TokenOperationFailed();
    }
}
