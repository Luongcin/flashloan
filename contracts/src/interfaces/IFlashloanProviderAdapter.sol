// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Internal normalized adapter boundary. A protocol-specific adapter must
/// translate this interface to the provider's exact deployed ABI and callback rules.
interface IFlashloanProviderAdapter {
    function flashLoan(address receiver, address asset, uint256 amount, bytes calldata data) external;
}

interface IFlashloanReceiverCallback {
    function onFlashloan(address initiator, address asset, uint256 amount, uint256 premium, bytes calldata data)
        external returns (bool);
}

interface IERC20Flashloan {
    function balanceOf(address account) external view returns (uint256);
    function allowance(address owner, address spender) external view returns (uint256);
    function approve(address spender, uint256 value) external returns (bool);
}
