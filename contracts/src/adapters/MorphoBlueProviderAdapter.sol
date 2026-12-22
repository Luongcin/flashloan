// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "../interfaces/IFlashloanProviderAdapter.sol";

interface IMorphoBlueFlashLoan {
    function flashLoan(address token, uint256 assets, bytes calldata data) external;
}

interface IMorphoFlashloanToken {
    function balanceOf(address account) external view returns (uint256);
    function allowance(address owner, address spender) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function approve(address spender, uint256 amount) external returns (bool);
}

/// @notice Bridges Morpho Blue's zero-fee flashLoan callback to the normalized receiver.
/// @dev Single asset, single receiver, experimental and unaudited. Not execution-enabled.
contract MorphoBlueProviderAdapter is IFlashloanProviderAdapter {
    address public immutable morpho;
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

    constructor(address morpho_, address owner_) {
        if (morpho_ == address(0) || owner_ == address(0) || morpho_.code.length == 0) revert ZeroAddress();
        morpho = morpho_;
        owner = owner_;
    }

    function setReceiver(address receiver_) external {
        if (msg.sender != owner) revert Unauthorized();
        if (receiver != address(0)) revert ReceiverAlreadySet();
        if (receiver_ == address(0) || receiver_.code.length == 0) revert ZeroAddress();
        receiver = receiver_;
    }

    function flashLoan(address receiver_, address asset, uint256 amount, bytes calldata data) external override {
        if (receiver == address(0) || msg.sender != receiver || receiver_ != receiver) revert Unauthorized();
        if (loanActive || asset == address(0) || asset.code.length == 0 || amount == 0) revert InvalidLoanState();

        IMorphoFlashloanToken token = IMorphoFlashloanToken(asset);
        uint256 balanceBefore = token.balanceOf(address(this));
        loanActive = true;
        callbackSeen = false;
        expectedAsset = asset;
        expectedAmount = amount;

        IMorphoBlueFlashLoan(morpho).flashLoan(asset, amount, data);

        if (!callbackSeen || token.balanceOf(address(this)) < balanceBefore ||
            token.allowance(address(this), morpho) != 0) revert RepaymentNotObserved();

        loanActive = false;
        expectedAsset = address(0);
        expectedAmount = 0;
    }

    /// @notice Exact Morpho Blue IMorphoFlashLoanCallback entry point.
    function onMorphoFlashLoan(uint256 assets, bytes calldata data) external {
        if (msg.sender != morpho) revert InvalidCallback();
        if (!loanActive || callbackSeen || assets != expectedAmount || expectedAsset == address(0)) {
            revert InvalidLoanState();
        }

        callbackSeen = true;
        IMorphoFlashloanToken token = IMorphoFlashloanToken(expectedAsset);
        _safeTransfer(token, receiver, assets);

        // Morpho Blue flashloans have no protocol fee; normalized premium is exactly zero.
        if (!IFlashloanReceiverCallback(receiver).onFlashloan(
            receiver, expectedAsset, assets, 0, data
        )) revert InvalidCallback();

        _safeTransferFrom(token, receiver, address(this), assets);
        _safeApprove(token, morpho, 0);
        _safeApprove(token, morpho, assets);
    }

    function _safeTransfer(IMorphoFlashloanToken token, address to, uint256 amount) private {
        if (!token.transfer(to, amount)) revert TokenOperationFailed();
    }

    function _safeTransferFrom(IMorphoFlashloanToken token, address from, address to, uint256 amount) private {
        if (!token.transferFrom(from, to, amount)) revert TokenOperationFailed();
    }

    function _safeApprove(IMorphoFlashloanToken token, address spender, uint256 amount) private {
        if (!token.approve(spender, amount)) revert TokenOperationFailed();
    }
}
