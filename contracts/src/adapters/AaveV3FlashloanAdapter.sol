// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IFlashloanProviderAdapter, IFlashloanReceiverCallback, IERC20Flashloan} from "../interfaces/IFlashloanProviderAdapter.sol";

interface IAaveV3PoolAddressesProvider {
    function getPool() external view returns (address);
}

interface IAaveV3Pool {
    function flashLoanSimple(
        address receiverAddress,
        address asset,
        uint256 amount,
        bytes calldata params,
        uint16 referralCode
    ) external;
}

interface IAaveV3FlashLoanSimpleReceiver {
    function executeOperation(
        address asset,
        uint256 amount,
        uint256 premium,
        address initiator,
        bytes calldata params
    ) external returns (bool);
}

interface IAaveTransferToken {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

/// @notice Aave V3 single-asset adapter for one normalized receiver per active call.
/// @dev Configure with the verified PoolAddressesProvider for the intended chain.
///      The Pool proxy is resolved on each request and pinned for the callback.
///      Not audited; do not deploy with funds before fork tests and review.
contract AaveV3FlashloanAdapter is
    IFlashloanProviderAdapter,
    IAaveV3FlashLoanSimpleReceiver
{
    IAaveV3PoolAddressesProvider public immutable addressesProvider;
    address private activeReceiver;
    address private activePool;
    address private activeAsset;
    uint256 private activeAmount;
    bool private entered;
    bool private callbackSeen;

    error ZeroAddress();
    error ReentrantCall();
    error InvalidPool();
    error InvalidCallback();
    error TokenTransferFailed();
    error RepaymentNotCompleted();

    constructor(address addressesProvider_) {
        if (addressesProvider_ == address(0)) revert ZeroAddress();
        addressesProvider = IAaveV3PoolAddressesProvider(addressesProvider_);
    }

    function flashLoan(address receiver, address asset, uint256 amount, bytes calldata data)
        external
        override
    {
        if (entered) revert ReentrantCall();
        if (msg.sender != receiver || receiver == address(0) || asset == address(0) || amount == 0) {
            revert InvalidCallback();
        }

        address pool = addressesProvider.getPool();
        if (pool == address(0) || pool.code.length == 0) revert InvalidPool();

        entered = true;
        activeReceiver = receiver;
        activePool = pool;
        activeAsset = asset;
        activeAmount = amount;
        callbackSeen = false;

        uint256 balanceBefore = IERC20Flashloan(asset).balanceOf(address(this));
        IAaveV3Pool(pool).flashLoanSimple(
            address(this), asset, amount, abi.encode(receiver, data), 0
        );

        if (
            !callbackSeen ||
            IERC20Flashloan(asset).balanceOf(address(this)) < balanceBefore ||
            IERC20Flashloan(asset).allowance(address(this), pool) != 0
        ) revert RepaymentNotCompleted();

        activeReceiver = address(0);
        activePool = address(0);
        activeAsset = address(0);
        activeAmount = 0;
        callbackSeen = false;
        entered = false;
    }

    function executeOperation(
        address asset,
        uint256 amount,
        uint256 premium,
        address initiator,
        bytes calldata params
    ) external override returns (bool) {
        if (
            !entered ||
            callbackSeen ||
            msg.sender != activePool ||
            initiator != address(this) ||
            asset != activeAsset ||
            amount != activeAmount
        ) revert InvalidCallback();

        callbackSeen = true;
        (address receiver, bytes memory receiverData) = abi.decode(params, (address, bytes));
        if (receiver != activeReceiver) revert InvalidCallback();

        _safeTransfer(asset, receiver, amount);
        bool accepted = IFlashloanReceiverCallback(receiver).onFlashloan(
            receiver, asset, amount, premium, receiverData
        );
        if (!accepted) revert InvalidCallback();

        uint256 repayment = amount + premium;
        _safeTransferFrom(asset, receiver, address(this), repayment);
        _safeApprove(asset, activePool, 0);
        _safeApprove(asset, activePool, repayment);
        return true;
    }

    function _safeTransfer(address asset, address to, uint256 amount) private {
        (bool ok, bytes memory result) = asset.call(
            abi.encodeWithSelector(IAaveTransferToken.transfer.selector, to, amount)
        );
        if (!ok || (result.length != 0 && !abi.decode(result, (bool)))) {
            revert TokenTransferFailed();
        }
    }

    function _safeTransferFrom(address asset, address from, address to, uint256 amount) private {
        (bool ok, bytes memory result) = asset.call(
            abi.encodeWithSelector(IAaveTransferToken.transferFrom.selector, from, to, amount)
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
