// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "./interfaces/IFlashloanProviderAdapter.sol";

/// @notice Abstract security scaffold. Not a deployable strategy or audited contract.
abstract contract FlashloanReceiverBase is IFlashloanReceiverCallback {
    address public owner;
    IFlashloanProviderAdapter public immutable provider;
    bool public paused;
    bool private entered;
    bool private loanActive;
    bool private callbackSeen;
    address private expectedAsset;
    uint256 private expectedAmount;

    mapping(address => bool) public assetAllowed;
    mapping(address => uint256) public maxLoanAmount;
    mapping(address => uint256) public maxPremiumAmount;

    error Unauthorized();
    error Paused();
    error ReentrantCall();
    error InvalidLoanState();
    error InvalidCallback();
    error AssetNotAllowed();
    error LoanAmountExceeded();
    error InsufficientRepaymentBalance();
    error ProviderRepaymentNotObserved();
    error TokenOperationFailed();
    error ZeroAddress();

    event AssetPolicyUpdated(address indexed asset, bool allowed, uint256 maxAmount);
    event PremiumCapUpdated(address indexed asset, uint256 maxPremium);
    event PauseUpdated(bool paused);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);

    modifier onlyOwner() {
        if (msg.sender != owner) revert Unauthorized();
        _;
    }

    modifier nonReentrant() {
        if (entered) revert ReentrantCall();
        entered = true;
        _;
        entered = false;
    }

    constructor(address provider_, address owner_) {
        if (provider_ == address(0) || owner_ == address(0)) revert ZeroAddress();
        provider = IFlashloanProviderAdapter(provider_);
        owner = owner_;
        emit OwnershipTransferred(address(0), owner_);
    }

    function setAssetPolicy(address asset, bool allowed, uint256 maxAmount) external onlyOwner {
        if (asset == address(0)) revert ZeroAddress();
        assetAllowed[asset] = allowed;
        maxLoanAmount[asset] = allowed ? maxAmount : 0;
        emit AssetPolicyUpdated(asset, allowed, allowed ? maxAmount : 0);
    }

    function setPremiumCap(address asset, uint256 maxPremium) external onlyOwner {
        if (!assetAllowed[asset]) revert AssetNotAllowed();
        maxPremiumAmount[asset] = maxPremium;
        emit PremiumCapUpdated(asset, maxPremium);
    }

    function setPaused(bool value) external onlyOwner {
        paused = value;
        emit PauseUpdated(value);
    }

    function transferOwnership(address nextOwner) external onlyOwner {
        if (nextOwner == address(0)) revert ZeroAddress();
        emit OwnershipTransferred(owner, nextOwner);
        owner = nextOwner;
    }

    function requestFlashloan(address asset, uint256 amount, bytes calldata data)
        external onlyOwner nonReentrant
    {
        if (paused) revert Paused();
        if (loanActive) revert InvalidLoanState();
        if (!assetAllowed[asset]) revert AssetNotAllowed();
        if (amount == 0 || amount > maxLoanAmount[asset]) revert LoanAmountExceeded();

        uint256 balanceBefore = IERC20Flashloan(asset).balanceOf(address(this));
        loanActive = true;
        callbackSeen = false;
        expectedAsset = asset;
        expectedAmount = amount;

        provider.flashLoan(address(this), asset, amount, data);

        if (!callbackSeen) revert InvalidCallback();
        if (IERC20Flashloan(asset).balanceOf(address(this)) < balanceBefore ||
            IERC20Flashloan(asset).allowance(address(this), address(provider)) != 0) {
            revert ProviderRepaymentNotObserved();
        }
        loanActive = false;
        expectedAsset = address(0);
        expectedAmount = 0;
    }

    function onFlashloan(
        address initiator,
        address asset,
        uint256 amount,
        uint256 premium,
        bytes calldata data
    ) external override returns (bool) {
        if (msg.sender != address(provider) || initiator != address(this)) revert InvalidCallback();
        if (!loanActive || callbackSeen || paused) revert InvalidLoanState();
        if (asset != expectedAsset || amount != expectedAmount) revert InvalidCallback();
        if (!assetAllowed[asset]) revert AssetNotAllowed();
        if (premium > maxPremiumAmount[asset]) revert LoanAmountExceeded();

        callbackSeen = true;
        _executeStrategy(asset, amount, premium, data);

        uint256 required = amount + premium;
        if (IERC20Flashloan(asset).balanceOf(address(this)) < required) {
            revert InsufficientRepaymentBalance();
        }
        _safeApprove(asset, address(provider), 0);
        _safeApprove(asset, address(provider), required);
        return true;
    }

    function _safeApprove(address asset, address spender, uint256 value) private {
        (bool ok, bytes memory result) = asset.call(
            abi.encodeWithSelector(IERC20Flashloan.approve.selector, spender, value)
        );
        if (!ok || (result.length != 0 && !abi.decode(result, (bool)))) {
            revert TokenOperationFailed();
        }
    }

    /// @dev Implement only fixed, audited router/selector/token allowlists and bounded
    /// slippage/deadline checks. Never add unrestricted arbitrary-call execution.
    function _executeStrategy(address asset, uint256 amount, uint256 premium, bytes calldata data)
        internal virtual;
}
