// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "../interfaces/IFlashloanProviderAdapter.sol";

interface ISparkLendPoolFlashloanSimple {
    function flashLoanSimple(address receiver, address asset, uint256 amount, bytes calldata params, uint16 referralCode) external;
}

interface ISparkLendToken {
    function balanceOf(address account) external view returns (uint256);
    function allowance(address owner, address spender) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function approve(address spender, uint256 amount) external returns (bool);
}

/// @notice SparkLend single-asset flashLoanSimple bridge to the normalized callback.
/// @dev SparkLend's Aave-V3-derived Pool ABI is assumed; verify each deployment on a fork. Experimental, unaudited.
contract SparkLendProviderAdapter is IFlashloanProviderAdapter {
    address public immutable pool;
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

    constructor(address pool_, address owner_) {
        if (pool_ == address(0) || owner_ == address(0) || pool_.code.length == 0) revert ZeroAddress();
        pool = pool_;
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

        ISparkLendToken token = ISparkLendToken(asset);
        uint256 balanceBefore = token.balanceOf(address(this));
        loanActive = true;
        callbackSeen = false;
        expectedAsset = asset;
        expectedAmount = amount;

        ISparkLendPoolFlashloanSimple(pool).flashLoanSimple(address(this), asset, amount, data, 0);

        if (!callbackSeen || token.balanceOf(address(this)) < balanceBefore ||
            token.allowance(address(this), pool) != 0) revert RepaymentNotObserved();

        loanActive = false;
        expectedAsset = address(0);
        expectedAmount = 0;
    }

    /// @notice SparkLend Pool's Aave-V3-compatible simple flashloan callback.
    function executeOperation(
        address asset, uint256 amount, uint256 premium, address initiator, bytes calldata params
    ) external returns (bool) {
        if (msg.sender != pool || initiator != address(this)) revert InvalidCallback();
        if (!loanActive || callbackSeen || asset != expectedAsset || amount != expectedAmount) {
            revert InvalidLoanState();
        }
        callbackSeen = true;
        ISparkLendToken token = ISparkLendToken(asset);
        _safeTransfer(token, receiver, amount);

        if (!IFlashloanReceiverCallback(receiver).onFlashloan(receiver, asset, amount, premium, params)) {
            revert InvalidCallback();
        }

        uint256 repayment = amount + premium;
        _safeTransferFrom(token, receiver, address(this), repayment);
        _safeApprove(token, pool, 0);
        _safeApprove(token, pool, repayment);
        return true;
    }

    function _safeTransfer(ISparkLendToken token, address to, uint256 amount) private {
        if (!token.transfer(to, amount)) revert TokenOperationFailed();
    }
    function _safeTransferFrom(ISparkLendToken token, address from, address to, uint256 amount) private {
        if (!token.transferFrom(from, to, amount)) revert TokenOperationFailed();
    }
    function _safeApprove(ISparkLendToken token, address spender, uint256 amount) private {
        if (!token.approve(spender, amount)) revert TokenOperationFailed();
    }
}
