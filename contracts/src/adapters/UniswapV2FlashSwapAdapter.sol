// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IFlashloanProviderAdapter, IFlashloanReceiverCallback, IERC20Flashloan} from "../interfaces/IFlashloanProviderAdapter.sol";

interface IUniswapV2Pair {
    function token0() external view returns (address);
    function token1() external view returns (address);
    function swap(uint amount0Out, uint amount1Out, address to, bytes calldata data) external;
}
interface IUniswapV2Token {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

/// @notice Pair-specific same-token Uniswap V2 flash swap adapter (0.30% invariant).
/// @dev Not a generic lender. Only supports repayment in the borrowed token; verify pair/factory.
contract UniswapV2FlashSwapAdapter is IFlashloanProviderAdapter {
    IUniswapV2Pair public immutable pair;
    address private receiver;
    address private asset;
    uint256 private amount;
    uint256 private repayment;
    bool private entered;
    bool private callbackSeen;
    error InvalidRequest();
    error InvalidCallback();
    error TokenOperationFailed();
    error RepaymentNotCompleted();

    constructor(address pair_) {
        if (pair_ == address(0) || pair_.code.length == 0) revert InvalidRequest();
        pair = IUniswapV2Pair(pair_);
    }

    function flashLoan(address receiver_, address asset_, uint256 amount_, bytes calldata data) external override {
        if (entered || msg.sender != receiver_ || receiver_ == address(0) || amount_ == 0) revert InvalidRequest();
        address token0 = pair.token0(); address token1 = pair.token1();
        if (asset_ != token0 && asset_ != token1) revert InvalidRequest();
        entered = true; receiver = receiver_; asset = asset_; amount = amount_;
        // Exact minimum same-token repayment for the canonical 997/1000 V2 fee.
        repayment = (amount_ * 1000 + 996) / 997;
        callbackSeen = false;
        uint256 beforeBalance = IERC20Flashloan(asset_).balanceOf(address(this));
        pair.swap(asset_ == token0 ? amount_ : 0, asset_ == token1 ? amount_ : 0, address(this), abi.encode(receiver_, asset_, amount_, data));
        if (!callbackSeen || IERC20Flashloan(asset_).balanceOf(address(this)) < beforeBalance ||
            IERC20Flashloan(asset_).balanceOf(address(pair)) < repayment) revert RepaymentNotCompleted();
        receiver = address(0); asset = address(0); amount = 0; repayment = 0; callbackSeen = false; entered = false;
    }

    function uniswapV2Call(address sender, uint amount0, uint amount1, bytes calldata data) external {
        if (!entered || callbackSeen || msg.sender != address(pair) || sender != address(this)) revert InvalidCallback();
        uint256 received = asset == pair.token0() ? amount0 : amount1;
        if (received != amount) revert InvalidCallback();
        (address expectedReceiver, address expectedAsset, uint256 expectedAmount, bytes memory receiverData) =
            abi.decode(data, (address, address, uint256, bytes));
        if (expectedReceiver != receiver || expectedAsset != asset || expectedAmount != amount) revert InvalidCallback();
        callbackSeen = true;
        _transfer(asset, receiver, amount);
        uint256 fee = repayment - amount;
        if (!IFlashloanReceiverCallback(receiver).onFlashloan(receiver, asset, amount, fee, receiverData)) revert InvalidCallback();
        _transferFrom(asset, receiver, address(this), repayment);
        _transfer(asset, address(pair), repayment);
    }

    function _transfer(address token, address to, uint256 value) private {
        (bool ok, bytes memory ret) = token.call(abi.encodeWithSelector(IUniswapV2Token.transfer.selector, to, value));
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TokenOperationFailed();
    }
    function _transferFrom(address token, address from, address to, uint256 value) private {
        (bool ok, bytes memory ret) = token.call(abi.encodeWithSelector(IUniswapV2Token.transferFrom.selector, from, to, value));
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TokenOperationFailed();
    }
}
