// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IFlashloanProviderAdapter, IFlashloanReceiverCallback, IERC20Flashloan} from "../interfaces/IFlashloanProviderAdapter.sol";

interface IERC3156Lender {
    function maxFlashLoan(address token) external view returns (uint256);
    function flashFee(address token, uint256 amount) external view returns (uint256);
    function flashLoan(IERC3156Borrower receiver, address token, uint256 amount, bytes calldata data) external returns (bool);
}
interface IERC3156Borrower {
    function onFlashLoan(address initiator, address token, uint256 amount, uint256 fee, bytes calldata data) external returns (bytes32);
}
interface IERC3156Token {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

/// @notice Generic adapter for one explicitly verified ERC-3156 lender address.
/// @dev Maker DssFlash can use this adapter only on a deployment confirmed to implement ERC-3156.
contract ERC3156FlashloanAdapter is IFlashloanProviderAdapter, IERC3156Borrower {
    IERC3156Lender public immutable lender;
    address private activeReceiver;
    address private activeAsset;
    uint256 private activeAmount;
    uint256 private activeFeeQuote;
    bool private entered;
    bool private callbackSeen;
    bytes32 private constant CALLBACK_SUCCESS = keccak256("ERC3156FlashBorrower.onFlashLoan");

    error InvalidRequest();
    error InvalidCallback();
    error InsufficientLenderLiquidity();
    error TokenOperationFailed();
    error RepaymentNotCompleted();

    constructor(address lender_) {
        if (lender_ == address(0) || lender_.code.length == 0) revert InvalidRequest();
        lender = IERC3156Lender(lender_);
    }

    function flashLoan(address receiver, address asset, uint256 amount, bytes calldata data) external override {
        if (entered || msg.sender != receiver || receiver == address(0) || asset == address(0) || amount == 0) revert InvalidRequest();
        if (lender.maxFlashLoan(asset) < amount) revert InsufficientLenderLiquidity();
        uint256 quotedFee = lender.flashFee(asset, amount);

        entered = true;
        activeReceiver = receiver;
        activeAsset = asset;
        activeAmount = amount;
        activeFeeQuote = quotedFee;
        callbackSeen = false;

        uint256 beforeBalance = IERC20Flashloan(asset).balanceOf(address(this));
        bool ok = lender.flashLoan(this, asset, amount, abi.encode(receiver, data));
        if (!ok || !callbackSeen || IERC20Flashloan(asset).balanceOf(address(this)) < beforeBalance ||
            IERC20Flashloan(asset).allowance(address(this), address(lender)) != 0) revert RepaymentNotCompleted();

        activeReceiver = address(0);
        activeAsset = address(0);
        activeAmount = 0;
        activeFeeQuote = 0;
        callbackSeen = false;
        entered = false;
    }

    function onFlashLoan(address initiator, address token, uint256 amount, uint256 fee, bytes calldata data)
        external override returns (bytes32)
    {
        if (!entered || callbackSeen || msg.sender != address(lender) || initiator != address(this) ||
            token != activeAsset || amount != activeAmount || fee != activeFeeQuote) revert InvalidCallback();
        callbackSeen = true;
        (address receiver, bytes memory receiverData) = abi.decode(data, (address, bytes));
        if (receiver != activeReceiver) revert InvalidCallback();
        _transfer(token, receiver, amount);
        if (!IFlashloanReceiverCallback(receiver).onFlashloan(receiver, token, amount, fee, receiverData)) revert InvalidCallback();
        uint256 repayment = amount + fee;
        _transferFrom(token, receiver, address(this), repayment);
        _approve(token, address(lender), repayment);
        return CALLBACK_SUCCESS;
    }

    function _transfer(address token, address to, uint256 value) private {
        (bool ok, bytes memory ret) = token.call(abi.encodeWithSelector(IERC3156Token.transfer.selector, to, value));
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TokenOperationFailed();
    }

    function _transferFrom(address token, address from, address to, uint256 value) private {
        (bool ok, bytes memory ret) = token.call(abi.encodeWithSelector(IERC3156Token.transferFrom.selector, from, to, value));
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TokenOperationFailed();
    }

    function _approve(address token, address spender, uint256 value) private {
        (bool ok, bytes memory ret) = token.call(abi.encodeWithSelector(IERC20Flashloan.approve.selector, spender, 0));
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TokenOperationFailed();
        (ok, ret) = token.call(abi.encodeWithSelector(IERC20Flashloan.approve.selector, spender, value));
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TokenOperationFailed();
    }
}
