// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "../interfaces/IFlashloanProviderAdapter.sol";

interface IBalancerV3Vault {
    function unlock(bytes calldata data) external returns (bytes memory result);
    function sendTo(address token, address to, uint256 amount) external;
    function settle(address token, uint256 amountHint) external returns (uint256 credit);
}

interface IBalancerV3Token {
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function approve(address spender, uint256 amount) external returns (bool);
}

/// @notice Bridges Balancer V3 Vault transient-accounting unlock/sendTo/settle to the normalized callback.
/// @dev Single asset. This is not Balancer V2's receiveFlashLoan ABI. Experimental and unaudited.
contract BalancerV3ProviderAdapter is IFlashloanProviderAdapter {
    address public immutable vault;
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
    error RepaymentNotSettled();
    error ZeroAddress();
    error ReceiverAlreadySet();

    constructor(address vault_, address owner_) {
        if (vault_ == address(0) || owner_ == address(0) || vault_.code.length == 0) revert ZeroAddress();
        vault = vault_;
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

        IBalancerV3Token token = IBalancerV3Token(asset);
        uint256 balanceBefore = token.balanceOf(address(this));
        loanActive = true;
        callbackSeen = false;
        expectedAsset = asset;
        expectedAmount = amount;

        IBalancerV3Vault(vault).unlock(
            abi.encodeWithSelector(this.unlockCallback.selector, asset, amount, data)
        );

        if (!callbackSeen || token.balanceOf(address(this)) < balanceBefore) revert RepaymentNotSettled();

        loanActive = false;
        expectedAsset = address(0);
        expectedAmount = 0;
    }

    /// @notice Balancer V3 Vault unlock callback; distinct from the V2 receiveFlashLoan callback.
    function unlockCallback(address asset, uint256 amount, bytes calldata userData)
        external returns (bytes memory)
    {
        if (msg.sender != vault) revert InvalidCallback();
        if (!loanActive || callbackSeen || asset != expectedAsset || amount != expectedAmount) {
            revert InvalidLoanState();
        }

        callbackSeen = true;
        IBalancerV3Token token = IBalancerV3Token(asset);

        // V3 flash borrowing is performed inside the Vault's transient unlocked accounting session.
        IBalancerV3Vault(vault).sendTo(asset, address(this), amount);
        _safeTransfer(token, receiver, amount);

        // The V3 unlock/sendTo/settle flow has no fee argument; this adapter passes zero premium.
        if (!IFlashloanReceiverCallback(receiver).onFlashloan(
            receiver, asset, amount, 0, userData
        )) revert InvalidCallback();

        _safeTransferFrom(token, receiver, address(this), amount);
        _safeTransfer(token, vault, amount);
        uint256 settled = IBalancerV3Vault(vault).settle(asset, amount);
        if (settled != amount) revert RepaymentNotSettled();

        return bytes("");
    }

    function _safeTransfer(IBalancerV3Token token, address to, uint256 amount) private {
        if (!token.transfer(to, amount)) revert TokenOperationFailed();
    }

    function _safeTransferFrom(IBalancerV3Token token, address from, address to, uint256 amount) private {
        if (!token.transferFrom(from, to, amount)) revert TokenOperationFailed();
    }
}
