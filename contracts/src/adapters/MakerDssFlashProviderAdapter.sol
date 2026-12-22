// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "../interfaces/IFlashloanProviderAdapter.sol";

interface IDssFlashERC3156 {
    function flashLoan(address receiver, address token, uint256 amount, bytes calldata data)
        external returns (bool);
}

interface IDssFlashToken {
    function balanceOf(address account) external view returns (uint256);
    function allowance(address owner, address spender) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function approve(address spender, uint256 amount) external returns (bool);
}

/// @notice Bridges Maker/Sky DssFlash ERC-3156 loans to the normalized receiver callback.
/// @dev Single asset, single receiver. Experimental, unaudited, and not execution-enabled.
contract MakerDssFlashProviderAdapter is IFlashloanProviderAdapter {
    bytes32 public constant CALLBACK_SUCCESS = keccak256("ERC3156FlashBorrower.onFlashLoan");

    address public immutable lender;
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
    error LenderRejectedLoan();
    error ZeroAddress();
    error ReceiverAlreadySet();

    constructor(address lender_, address owner_) {
        if (lender_ == address(0) || owner_ == address(0) || lender_.code.length == 0) revert ZeroAddress();
        lender = lender_;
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

        IDssFlashToken token = IDssFlashToken(asset);
        uint256 balanceBefore = token.balanceOf(address(this));
        loanActive = true;
        callbackSeen = false;
        expectedAsset = asset;
        expectedAmount = amount;

        if (!IDssFlashERC3156(lender).flashLoan(address(this), asset, amount, data)) {
            revert LenderRejectedLoan();
        }

        if (!callbackSeen || token.balanceOf(address(this)) < balanceBefore ||
            token.allowance(address(this), lender) != 0) revert RepaymentNotObserved();

        loanActive = false;
        expectedAsset = address(0);
        expectedAmount = 0;
    }

    /// @notice Exact ERC-3156 callback used by Maker/Sky DssFlash.
    function onFlashLoan(
        address initiator,
        address tokenAddress,
        uint256 amount,
        uint256 fee,
        bytes calldata data
    ) external returns (bytes32) {
        if (msg.sender != lender || initiator != address(this)) revert InvalidCallback();
        if (!loanActive || callbackSeen || tokenAddress != expectedAsset || amount != expectedAmount) {
            revert InvalidLoanState();
        }

        callbackSeen = true;
        IDssFlashToken token = IDssFlashToken(tokenAddress);
        _safeTransfer(token, receiver, amount);

        if (!IFlashloanReceiverCallback(receiver).onFlashloan(
            receiver, tokenAddress, amount, fee, data
        )) revert InvalidCallback();

        uint256 repayment = amount + fee;
        _safeTransferFrom(token, receiver, address(this), repayment);
        _safeApprove(token, lender, 0);
        _safeApprove(token, lender, repayment);

        return CALLBACK_SUCCESS;
    }

    function _safeTransfer(IDssFlashToken token, address to, uint256 amount) private {
        if (!token.transfer(to, amount)) revert TokenOperationFailed();
    }

    function _safeTransferFrom(IDssFlashToken token, address from, address to, uint256 amount) private {
        if (!token.transferFrom(from, to, amount)) revert TokenOperationFailed();
    }

    function _safeApprove(IDssFlashToken token, address spender, uint256 amount) private {
        if (!token.approve(spender, amount)) revert TokenOperationFailed();
    }
}
