// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IFlashloanProviderAdapter, IFlashloanReceiverCallback, IERC20Flashloan} from "../interfaces/IFlashloanProviderAdapter.sol";

interface IERC3156GenericLender {
    function maxFlashLoan(address token) external view returns (uint256);
    function flashFee(address token, uint256 amount) external view returns (uint256);
    function flashLoan(IERC3156GenericBorrower receiver, address token, uint256 amount, bytes calldata data)
        external returns (bool);
}
interface IERC3156GenericBorrower {
    function onFlashLoan(address initiator, address token, uint256 amount, uint256 fee, bytes calldata data)
        external returns (bytes32);
}
interface IERC3156GenericToken {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

/// @notice Bridges one operator-supplied ERC-3156 lender to the normalized receiver.
/// @dev Single asset/receiver. Experimental, unaudited, and never execution-enabled by this contract.
contract ERC3156ProviderAdapter is IFlashloanProviderAdapter, IERC3156GenericBorrower {
    bytes32 public constant CALLBACK_SUCCESS = keccak256("ERC3156FlashBorrower.onFlashLoan");
    address public immutable lender;
    address public immutable owner;
    address public receiver;

    bool private loanActive;
    bool private callbackSeen;
    address private expectedAsset;
    uint256 private expectedAmount;
    uint256 private expectedFee;

    error Unauthorized();
    error InvalidConfiguration();
    error InvalidLoanState();
    error InvalidCallback();
    error InsufficientLiquidity();
    error TokenOperationFailed();
    error RepaymentNotObserved();
    error LenderRejectedLoan();

    constructor(address lender_, address owner_) {
        if (lender_ == address(0) || owner_ == address(0) || lender_.code.length == 0) {
            revert InvalidConfiguration();
        }
        lender = lender_;
        owner = owner_;
    }

    function setReceiver(address receiver_) external {
        if (msg.sender != owner) revert Unauthorized();
        if (receiver != address(0) || receiver_ == address(0) || receiver_.code.length == 0) {
            revert InvalidConfiguration();
        }
        receiver = receiver_;
    }

    function flashLoan(address receiver_, address asset, uint256 amount, bytes calldata data) external override {
        if (receiver == address(0) || msg.sender != receiver || receiver_ != receiver) revert Unauthorized();
        if (loanActive || asset == address(0) || asset.code.length == 0 || amount == 0) revert InvalidLoanState();

        IERC3156GenericLender provider = IERC3156GenericLender(lender);
        if (provider.maxFlashLoan(asset) < amount) revert InsufficientLiquidity();
        uint256 feeQuote = provider.flashFee(asset, amount);
        IERC20Flashloan token = IERC20Flashloan(asset);
        uint256 balanceBefore = token.balanceOf(address(this));

        loanActive = true;
        callbackSeen = false;
        expectedAsset = asset;
        expectedAmount = amount;
        expectedFee = feeQuote;

        if (!provider.flashLoan(this, asset, amount, data)) revert LenderRejectedLoan();
        if (!callbackSeen || token.balanceOf(address(this)) < balanceBefore ||
            token.allowance(address(this), lender) != 0) revert RepaymentNotObserved();

        loanActive = false;
        callbackSeen = false;
        expectedAsset = address(0);
        expectedAmount = 0;
        expectedFee = 0;
    }

    function onFlashLoan(address initiator, address tokenAddress, uint256 amount, uint256 fee, bytes calldata data)
        external override returns (bytes32)
    {
        if (msg.sender != lender || initiator != address(this)) revert InvalidCallback();
        if (!loanActive || callbackSeen || tokenAddress != expectedAsset ||
            amount != expectedAmount || fee != expectedFee) revert InvalidLoanState();

        callbackSeen = true;
        IERC3156GenericToken token = IERC3156GenericToken(tokenAddress);
        _safeTransfer(token, receiver, amount);
        if (!IFlashloanReceiverCallback(receiver).onFlashloan(receiver, tokenAddress, amount, fee, data)) {
            revert InvalidCallback();
        }
        uint256 repayment = amount + fee;
        _safeTransferFrom(token, receiver, address(this), repayment);
        _safeApprove(tokenAddress, lender, repayment);
        return CALLBACK_SUCCESS;
    }

    function _safeTransfer(IERC3156GenericToken token, address to, uint256 amount) private {
        (bool ok, bytes memory result) = address(token).call(
            abi.encodeWithSelector(IERC3156GenericToken.transfer.selector, to, amount)
        );
        if (!ok || (result.length != 0 && !abi.decode(result, (bool)))) revert TokenOperationFailed();
    }

    function _safeTransferFrom(IERC3156GenericToken token, address from, address to, uint256 amount) private {
        (bool ok, bytes memory result) = address(token).call(
            abi.encodeWithSelector(IERC3156GenericToken.transferFrom.selector, from, to, amount)
        );
        if (!ok || (result.length != 0 && !abi.decode(result, (bool)))) revert TokenOperationFailed();
    }

    function _safeApprove(address token, address spender, uint256 amount) private {
        (bool ok, bytes memory result) = token.call(
            abi.encodeWithSelector(IERC20Flashloan.approve.selector, spender, 0)
        );
        if (!ok || (result.length != 0 && !abi.decode(result, (bool)))) revert TokenOperationFailed();
        (ok, result) = token.call(abi.encodeWithSelector(IERC20Flashloan.approve.selector, spender, amount));
        if (!ok || (result.length != 0 && !abi.decode(result, (bool)))) revert TokenOperationFailed();
    }
}
