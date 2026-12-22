// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IFlashloanProviderAdapter, IFlashloanReceiverCallback, IERC20Flashloan} from "../interfaces/IFlashloanProviderAdapter.sol";

interface ISparkPoolAddressesProvider { function getPool() external view returns (address); }
interface ISparkPool { function flashLoanSimple(address receiverAddress, address asset, uint256 amount, bytes calldata params, uint16 referralCode) external; }
interface ISparkFlashReceiver { function executeOperation(address asset, uint256 amount, uint256 premium, address initiator, bytes calldata params) external returns (bool); }
interface ISparkToken {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

/// @notice SparkLend-specific single-asset adapter; live premium is supplied by Pool callback.
/// @dev Similar ABI family to Aave but separately configured and tested. Not audited.
contract SparkLendFlashloanAdapter is IFlashloanProviderAdapter, ISparkFlashReceiver {
    ISparkPoolAddressesProvider public immutable addressesProvider;
    address private activeReceiver;
    address private activePool;
    address private activeAsset;
    uint256 private activeAmount;
    bool private entered;
    bool private callbackSeen;
    error InvalidRequest();
    error InvalidPool();
    error InvalidCallback();
    error TokenOperationFailed();
    error RepaymentNotCompleted();

    constructor(address provider_) {
        if (provider_ == address(0) || provider_.code.length == 0) revert InvalidRequest();
        addressesProvider = ISparkPoolAddressesProvider(provider_);
    }

    function flashLoan(address receiver, address asset, uint256 amount, bytes calldata data) external override {
        if (entered || msg.sender != receiver || receiver == address(0) || asset == address(0) || amount == 0) revert InvalidRequest();
        address pool = addressesProvider.getPool();
        if (pool == address(0) || pool.code.length == 0) revert InvalidPool();
        entered = true; activeReceiver = receiver; activePool = pool; activeAsset = asset; activeAmount = amount; callbackSeen = false;
        uint256 beforeBalance = IERC20Flashloan(asset).balanceOf(address(this));
        ISparkPool(pool).flashLoanSimple(address(this), asset, amount, abi.encode(receiver, data), 0);
        if (!callbackSeen || IERC20Flashloan(asset).balanceOf(address(this)) < beforeBalance ||
            IERC20Flashloan(asset).allowance(address(this), pool) != 0) revert RepaymentNotCompleted();
        activeReceiver = address(0); activePool = address(0); activeAsset = address(0); activeAmount = 0; callbackSeen = false; entered = false;
    }

    function executeOperation(address asset, uint256 amount, uint256 premium, address initiator, bytes calldata params) external override returns (bool) {
        if (!entered || callbackSeen || msg.sender != activePool || initiator != address(this) || asset != activeAsset || amount != activeAmount) revert InvalidCallback();
        callbackSeen = true;
        (address receiver, bytes memory data) = abi.decode(params, (address, bytes));
        if (receiver != activeReceiver) revert InvalidCallback();
        _transfer(asset, receiver, amount);
        if (!IFlashloanReceiverCallback(receiver).onFlashloan(receiver, asset, amount, premium, data)) revert InvalidCallback();
        uint256 repayment = amount + premium;
        _transferFrom(asset, receiver, address(this), repayment);
        _approve(asset, activePool, repayment);
        return true;
    }

    function _transfer(address token, address to, uint256 value) private {
        (bool ok, bytes memory ret) = token.call(abi.encodeWithSelector(ISparkToken.transfer.selector, to, value));
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TokenOperationFailed();
    }
    function _transferFrom(address token, address from, address to, uint256 value) private {
        (bool ok, bytes memory ret) = token.call(abi.encodeWithSelector(ISparkToken.transferFrom.selector, from, to, value));
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TokenOperationFailed();
    }
    function _approve(address token, address spender, uint256 value) private {
        (bool ok, bytes memory ret) = token.call(abi.encodeWithSelector(IERC20Flashloan.approve.selector, spender, 0));
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TokenOperationFailed();
        (ok, ret) = token.call(abi.encodeWithSelector(IERC20Flashloan.approve.selector, spender, value));
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TokenOperationFailed();
    }
}
