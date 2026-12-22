// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "../interfaces/IFlashloanProviderAdapter.sol";

interface IAaveV3PoolFlashloanSimple {
    function flashLoanSimple(
        address receiver,
        address asset,
        uint256 amount,
        bytes calldata params,
        uint16 referralCode
    ) external;
}

interface IAaveV3FlashloanToken {
    function balanceOf(address account) external view returns (uint256);
    function allowance(address owner, address spender) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function approve(address spender, uint256 amount) external returns (bool);
}

/// @notice Bridges Aave V3 flashLoanSimple into the project's normalized callback.
/// @dev One adapter instance is bound to one receiver and one Pool. Experimental, unaudited.
contract AaveV3ProviderAdapter is IFlashloanProviderAdapter {
    address public immutable pool;
    address public receiver;
    address public immutable owner;

    bool private loanActive;
    bool private callbackSeen;
    address private expectedAsset;
    uint256 private expectedAmount;
    uint256 private expectedPremium;

    error Unauthorized();
    error InvalidLoanState();
    error InvalidCallback();
    error TokenOperationFailed();
    error RepaymentNotObserved();
    error ZeroAddress();
    error ReceiverAlreadySet();
    error ReceiverAlreadySet();

    constructor(address pool_, address owner_) {
        if (pool_ == address(0) || owner_ == address(0)) revert ZeroAddress();
        if (pool_.code.length == 0) revert ZeroAddress();
        pool = pool_;
        owner = owner_;
    }

    /// @notice Bind exactly one receiver after deploying the adapter to avoid circular deployment addresses.
    function setReceiver(address receiver_) external {
        if (msg.sender != owner) revert Unauthorized();
        if (receiver != address(0)) revert ReceiverAlreadySet();
        if (receiver_ == address(0) || receiver_.code.length == 0) revert ZeroAddress();
        receiver = receiver_;
    }

    /// @inheritdoc IFlashloanProviderAdapter
    function flashLoan(address receiver_, address asset, uint256 amount, bytes calldata data) external override {
        if (receiver == address(0) || msg.sender != receiver || receiver_ != receiver) revert Unauthorized();
        if (loanActive || amount == 0 || asset == address(0)) revert InvalidLoanState();

        IAaveV3FlashloanToken token = IAaveV3FlashloanToken(asset);
        uint256 balanceBefore = token.balanceOf(address(this));
        loanActive = true;
        callbackSeen = false;
        expectedAsset = asset;
        expectedAmount = amount;
        expectedPremium = 0;

        IAaveV3PoolFlashloanSimple(pool).flashLoanSimple(
            address(this), asset, amount, data, 0
        );

        if (!callbackSeen || token.balanceOf(address(this)) < balanceBefore ||
            token.allowance(address(this), pool) != 0) revert RepaymentNotObserved();

        loanActive = false;
        expectedAsset = address(0);
        expectedAmount = 0;
        expectedPremium = 0;
    }

    /// @notice Exact Aave V3 IFlashLoanSimpleReceiver callback.
    function executeOperation(
        address asset,
        uint256 amount,
        uint256 premium,
        address initiator,
        bytes calldata params
    ) external returns (bool) {
        if (msg.sender != pool || initiator != address(this)) revert InvalidCallback();
        if (!loanActive || callbackSeen || asset != expectedAsset || amount != expectedAmount) {
            revert InvalidLoanState();
        }

        callbackSeen = true;
        expectedPremium = premium;

        IAaveV3FlashloanToken token = IAaveV3FlashloanToken(asset);
        _safeTransfer(token, receiver, amount);

        bool accepted = IFlashloanReceiverCallback(receiver).onFlashloan(
            receiver, asset, amount, premium, params
        );
        if (!accepted) revert InvalidCallback();

        uint256 repayment = amount + premium;
        _safeTransferFrom(token, receiver, address(this), repayment);
        _safeApprove(token, pool, 0);
        _safeApprove(token, pool, repayment);
        return true;
    }

    function _safeTransfer(IAaveV3FlashloanToken token, address to, uint256 amount) private {
        if (!token.transfer(to, amount)) revert TokenOperationFailed();
    }

    function _safeTransferFrom(IAaveV3FlashloanToken token, address from, address to, uint256 amount) private {
        if (!token.transferFrom(from, to, amount)) revert TokenOperationFailed();
    }

    function _safeApprove(IAaveV3FlashloanToken token, address spender, uint256 amount) private {
        if (!token.approve(spender, amount)) revert TokenOperationFailed();
    }
}
