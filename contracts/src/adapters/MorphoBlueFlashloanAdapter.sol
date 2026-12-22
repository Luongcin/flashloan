// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {
    IFlashloanProviderAdapter,
    IFlashloanReceiverCallback,
    IERC20Flashloan
} from "../interfaces/IFlashloanProviderAdapter.sol";

interface IMorphoFlashLoan {
    function flashLoan(address token, uint256 assets, bytes calldata data) external;
}

interface IMorphoFlashLoanCallback {
    function onMorphoFlashLoan(uint256 assets, bytes calldata data) external;
}

interface IERC20MorphoTransfer {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

/// @notice Normalizes Morpho Blue's zero-fee flashLoan callback to this repo's receiver interface.
/// @dev Morpho transfers assets to the caller (this adapter), then calls onMorphoFlashLoan.
///      The adapter forwards principal to the receiver and pulls principal back before Morpho settles.
///      Liquidity is bounded by the Morpho contract's live token balance.
///      Not audited; requires fork tests against a verified deployment before any use with funds.
contract MorphoBlueFlashloanAdapter is
    IFlashloanProviderAdapter,
    IMorphoFlashLoanCallback
{
    IMorphoFlashLoan public immutable morpho;
    address private activeReceiver;
    address private activeAsset;
    uint256 private activeAmount;
    bool private entered;
    bool private callbackSeen;

    error ZeroAddress();
    error InvalidMorpho();
    error ReentrantCall();
    error InvalidCallback();
    error TokenTransferFailed();
    error RepaymentNotCompleted();

    constructor(address morpho_) {
        if (morpho_ == address(0)) revert ZeroAddress();
        if (morpho_.code.length == 0) revert InvalidMorpho();
        morpho = IMorphoFlashLoan(morpho_);
    }

    function flashLoan(address receiver, address asset, uint256 amount, bytes calldata data)
        external
        override
    {
        if (entered) revert ReentrantCall();
        if (msg.sender != receiver || receiver == address(0) || asset == address(0) || amount == 0) {
            revert InvalidCallback();
        }

        entered = true;
        activeReceiver = receiver;
        activeAsset = asset;
        activeAmount = amount;
        callbackSeen = false;

        uint256 balanceBefore = IERC20Flashloan(asset).balanceOf(address(this));
        morpho.flashLoan(asset, amount, abi.encode(receiver, data));

        if (
            !callbackSeen ||
            IERC20Flashloan(asset).balanceOf(address(this)) < balanceBefore ||
            IERC20Flashloan(asset).allowance(address(this), address(morpho)) != 0
        ) revert RepaymentNotCompleted();

        activeReceiver = address(0);
        activeAsset = address(0);
        activeAmount = 0;
        callbackSeen = false;
        entered = false;
    }

    function onMorphoFlashLoan(uint256 assets, bytes calldata data) external override {
        if (
            !entered ||
            callbackSeen ||
            msg.sender != address(morpho) ||
            assets != activeAmount
        ) revert InvalidCallback();

        callbackSeen = true;
        (address receiver, bytes memory receiverData) = abi.decode(data, (address, bytes));
        if (receiver != activeReceiver) revert InvalidCallback();

        _safeTransfer(activeAsset, receiver, assets);
        bool accepted = IFlashloanReceiverCallback(receiver).onFlashloan(
            receiver, activeAsset, assets, 0, receiverData
        );
        if (!accepted) revert InvalidCallback();

        _safeTransferFrom(activeAsset, receiver, address(this), assets);
        _safeApprove(activeAsset, address(morpho), 0);
        _safeApprove(activeAsset, address(morpho), assets);
    }

    function _safeTransfer(address asset, address to, uint256 amount) private {
        (bool ok, bytes memory result) = asset.call(
            abi.encodeWithSelector(IERC20MorphoTransfer.transfer.selector, to, amount)
        );
        if (!ok || (result.length != 0 && !abi.decode(result, (bool)))) {
            revert TokenTransferFailed();
        }
    }

    function _safeTransferFrom(address asset, address from, address to, uint256 amount) private {
        (bool ok, bytes memory result) = asset.call(
            abi.encodeWithSelector(IERC20MorphoTransfer.transferFrom.selector, from, to, amount)
        );
        if (!ok || (result.length != 0 && !abi.decode(result, (bool)))) {
            revert TokenTransferFailed();
        }
    }

    function _safeApprove(address asset, address spender, uint256 amount) private {
        (bool ok, bytes memory result) = asset.call(
            abi.encodeWithSelector(IERC20Flashloan.approve.selector, spender, amount)
        );
        if (!ok || (result.length != 0 && !abi.decode(result, (bool)))) {
            revert TokenTransferFailed();
        }
    }
}
