// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "../interfaces/IFlashloanProviderAdapter.sol";

interface IUniswapV2FactoryAdapter {
    function getPair(address tokenA, address tokenB) external view returns (address pair);
}
interface IUniswapV2PairAdapter {
    function token0() external view returns (address);
    function token1() external view returns (address);
    function swap(uint256 amount0Out, uint256 amount1Out, address to, bytes calldata data) external;
}
interface IUniswapV2TokenAdapter {
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

/// @notice Single-token, same-token-repayment Uniswap V2 flash-swap bridge.
/// @dev This is a pair callback flow, not a generic lender flashLoan. Experimental and unaudited.
contract UniswapV2FlashSwapAdapter is IFlashloanProviderAdapter {
    address public immutable factory;
    address public immutable owner;
    address public receiver;
    mapping(address => address) public pairForAsset;

    bool private loanActive;
    bool private callbackSeen;
    address private expectedPair;
    address private expectedAsset;
    uint256 private expectedAmount;

    error Unauthorized();
    error InvalidPair();
    error InvalidLoanState();
    error InvalidCallback();
    error TokenOperationFailed();
    error RepaymentNotObserved();
    error ZeroAddress();
    error ReceiverAlreadySet();
    error PairAlreadyConfigured();

    constructor(address factory_, address owner_) {
        if (factory_ == address(0) || owner_ == address(0) || factory_.code.length == 0) revert ZeroAddress();
        factory = factory_;
        owner = owner_;
    }

    function setReceiver(address receiver_) external {
        if (msg.sender != owner) revert Unauthorized();
        if (receiver != address(0)) revert ReceiverAlreadySet();
        if (receiver_ == address(0) || receiver_.code.length == 0) revert ZeroAddress();
        receiver = receiver_;
    }

    function setPair(address asset, address pair) external {
        if (msg.sender != owner) revert Unauthorized();
        if (asset == address(0) || pair == address(0) || pair.code.length == 0) revert ZeroAddress();
        if (pairForAsset[asset] != address(0)) revert PairAlreadyConfigured();
        address token0 = IUniswapV2PairAdapter(pair).token0();
        address token1 = IUniswapV2PairAdapter(pair).token1();
        if ((token0 != asset && token1 != asset) ||
            IUniswapV2FactoryAdapter(factory).getPair(token0, token1) != pair) revert InvalidPair();
        pairForAsset[asset] = pair;
    }

    function flashLoan(address receiver_, address asset, uint256 amount, bytes calldata data) external override {
        if (receiver == address(0) || msg.sender != receiver || receiver_ != receiver) revert Unauthorized();
        address pair = pairForAsset[asset];
        if (loanActive || pair == address(0) || amount == 0) revert InvalidLoanState();

        address token0 = IUniswapV2PairAdapter(pair).token0();
        address token1 = IUniswapV2PairAdapter(pair).token1();
        bool borrowToken0 = token0 == asset;
        if (!borrowToken0 && token1 != asset) revert InvalidPair();

        uint256 balanceBefore = IUniswapV2TokenAdapter(asset).balanceOf(address(this));
        loanActive = true;
        callbackSeen = false;
        expectedPair = pair;
        expectedAsset = asset;
        expectedAmount = amount;

        IUniswapV2PairAdapter(pair).swap(
            borrowToken0 ? amount : 0,
            borrowToken0 ? 0 : amount,
            address(this),
            abi.encode(receiver, asset, amount, data)
        );

        if (!callbackSeen || IUniswapV2TokenAdapter(asset).balanceOf(address(this)) < balanceBefore) {
            revert RepaymentNotObserved();
        }
        loanActive = false;
        expectedPair = address(0);
        expectedAsset = address(0);
        expectedAmount = 0;
    }

    function uniswapV2Call(address sender, uint256 amount0, uint256 amount1, bytes calldata data) external {
        if (!loanActive || callbackSeen || msg.sender != expectedPair || sender != address(this)) {
            revert InvalidCallback();
        }
        (address callbackReceiver, address callbackAsset, uint256 callbackAmount, bytes memory userData) =
            abi.decode(data, (address, address, uint256, bytes));
        if (callbackReceiver != receiver || callbackAsset != expectedAsset || callbackAmount != expectedAmount) {
            revert InvalidCallback();
        }

        address token0 = IUniswapV2PairAdapter(msg.sender).token0();
        address token1 = IUniswapV2PairAdapter(msg.sender).token1();
        if ((token0 == expectedAsset && (amount0 != expectedAmount || amount1 != 0)) ||
            (token1 == expectedAsset && (amount1 != expectedAmount || amount0 != 0))) revert InvalidCallback();

        callbackSeen = true;
        // Canonical Uniswap V2 0.30% fee: repay ceil(amount * 1000 / 997) in the borrowed token.
        uint256 repayment = (expectedAmount * 1000 + 996) / 997;
        uint256 premium = repayment - expectedAmount;
        IUniswapV2TokenAdapter token = IUniswapV2TokenAdapter(expectedAsset);
        _safeTransfer(token, receiver, expectedAmount);

        if (!IFlashloanReceiverCallback(receiver).onFlashloan(
            receiver, expectedAsset, expectedAmount, premium, userData
        )) revert InvalidCallback();

        _safeTransferFrom(token, receiver, address(this), repayment);
        _safeTransfer(token, msg.sender, repayment);
    }

    function _safeTransfer(IUniswapV2TokenAdapter token, address to, uint256 amount) private {
        if (!token.transfer(to, amount)) revert TokenOperationFailed();
    }

    function _safeTransferFrom(IUniswapV2TokenAdapter token, address from, address to, uint256 amount) private {
        if (!token.transferFrom(from, to, amount)) revert TokenOperationFailed();
    }
}
