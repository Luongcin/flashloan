// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IFlashloanProviderAdapter, IFlashloanReceiverCallback, IERC20Flashloan} from "../interfaces/IFlashloanProviderAdapter.sol";

interface IBalancerV3Vault {
    function unlock(bytes calldata data) external returns (bytes memory result);
    function sendTo(address token, address to, uint256 amount) external;
    function settle(address token, uint256 amountHint) external returns (uint256 credit);
}
interface IBalancerV3UnlockCallback { function unlockCallback(bytes calldata data) external returns (bytes memory); }
interface IBalancerV3Token { function transfer(address to, uint256 amount) external returns (bool); function transferFrom(address from, address to, uint256 amount) external returns (bool); }
/// @notice Balancer V3 transient-accounting adapter. V3 settlement is not the V2 callback.
contract BalancerV3FlashloanAdapter is IFlashloanProviderAdapter, IBalancerV3UnlockCallback {
    IBalancerV3Vault public immutable vault;
    address private receiver;
    address private asset;
    uint256 private amount;
    bool private entered;
    bool private callbackSeen;
    error InvalidRequest();
    error InvalidCallback();
    error TokenOperationFailed();
    error SettlementFailed();

    constructor(address vault_) {
        if (vault_ == address(0) || vault_.code.length == 0) revert InvalidRequest();
        vault = IBalancerV3Vault(vault_);
    }

    function flashLoan(address receiver_, address asset_, uint256 amount_, bytes calldata data) external override {
        if (entered || msg.sender != receiver_ || receiver_ == address(0) || asset_ == address(0) || amount_ == 0) revert InvalidRequest();
        entered = true; receiver = receiver_; asset = asset_; amount = amount_; callbackSeen = false;
        uint256 beforeBalance = IERC20Flashloan(asset_).balanceOf(address(this));
        vault.unlock(abi.encodeCall(this.unlockCallback, (abi.encode(receiver_, asset_, amount_, data))));
        if (!callbackSeen || IERC20Flashloan(asset_).balanceOf(address(this)) < beforeBalance) revert SettlementFailed();
        receiver = address(0); asset = address(0); amount = 0; callbackSeen = false; entered = false;
    }

    function unlockCallback(bytes calldata data) external override returns (bytes memory) {
        if (!entered || callbackSeen || msg.sender != address(vault)) revert InvalidCallback();
        (address expectedReceiver, address expectedAsset, uint256 expectedAmount, bytes memory receiverData) =
            abi.decode(data, (address, address, uint256, bytes));
        if (expectedReceiver != receiver || expectedAsset != asset || expectedAmount != amount) revert InvalidCallback();
        callbackSeen = true;
        vault.sendTo(asset, address(this), amount);
        _transfer(asset, receiver, amount);
        if (!IFlashloanReceiverCallback(receiver).onFlashloan(receiver, asset, amount, 0, receiverData)) revert InvalidCallback();
        _transferFrom(asset, receiver, address(this), amount);
        _transfer(asset, address(vault), amount);
        uint256 credit = vault.settle(asset, amount);
        if (credit != amount) revert SettlementFailed();
        return bytes("");
    }

    function _transfer(address token, address to, uint256 value) private {
        (bool ok, bytes memory ret) = token.call(abi.encodeWithSelector(IBalancerV3Token.transfer.selector, to, value));
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TokenOperationFailed();
    }
    function _transferFrom(address token, address from, address to, uint256 value) private {
        (bool ok, bytes memory ret) = token.call(abi.encodeWithSelector(IBalancerV3Token.transferFrom.selector, from, to, value));
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TokenOperationFailed();
    }DX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IFlashloanProviderAdapter, IFlashloanReceiverCallback, IERC20Flashloan} from "../interfaces/IFlashloanProviderAdapter.sol";

interface IBalancerV3Vault {
    function unlock(bytes calldata data) external returns (bytes memory result);
    function sendTo(address token, address to, uint256 amount) external;
    function settle(address token, uint256 amountHint) external returns (uint256 credit);
}
interface IBalancerV3UnlockCallback { function unlockCallback(bytes calldata data) external returns (bytes memory); }
interface IBalancerV3Token { function transfer(address to, uint256 amount) external returns (bool); function transferFrom(address from, address to, uint256 amount) external returns (bool); }
/// @notice Balancer V3 transient-accounting adapter. V3 settlement is not the V2 callback.
contract BalancerV3FlashloanAdapter is IFlashloanProviderAdapter, IBalancerV3UnlockCallback {
    IBalancerV3Vault public immutable vault;
    address private receiver;
    address private asset;
    uint256 private amount;
    bool private entered;
    bool private callbackSeen;
    error InvalidRequest();
    error InvalidCallback();
    error TokenOperationFailed();
    error SettlementFailed();

    constructor(address vault_) {
        if (vault_ == address(0) || vault_.code.length == 0) revert InvalidRequest();
        vault = IBalancerV3Vault(vault_);
    }

    function flashLoan(address receiver_, address asset_, uint256 amount_, bytes calldata data) external override {
        if (entered || msg.sender != receiver_ || receiver_ == address(0) || asset_ == address(0) || amount_ == 0) revert InvalidRequest();
        entered = true; receiver = receiver_; asset = asset_; amount = amount_; callbackSeen = false;
        uint256 beforeBalance = IERC20Flashloan(asset_).balanceOf(address(this));
        vault.unlock(abi.encodeCall(this.unlockCallback, (abi.encode(receiver_, asset_, amount_, data))));
        if (!callbackSeen || IERC20Flashloan(asset_).balanceOf(address(this)) < beforeBalance) revert SettlementFailed();
        receiver = address(0); asset = address(0); amount = 0; callbackSeen = false; entered = false;
    }

    function unlockCallback(bytes calldata data) external override returns (bytes memory) {
        if (!entered || callbackSeen || msg.sender != address(vault)) revert InvalidCallback();
        (address expectedReceiver, address expectedAsset, uint256 expectedAmount, bytes memory receiverData) =
            abi.decode(data, (address, address, uint256, bytes));
        if (expectedReceiver != receiver || expectedAsset != asset || expectedAmount != amount) revert InvalidCallback();
        callbackSeen = true;
        vault.sendTo(asset, address(this), amount);
        _transfer(asset, receiver, amount);
        if (!IFlashloanReceiverCallback(receiver).onFlashloan(receiver, asset, amount, 0, receiverData)) revert InvalidCallback();
        _transferFrom(asset, receiver, address(this), amount);
        _transfer(asset, address(vault), amount);
        uint256 credit = vault.settle(asset, amount);
        if (credit != amount) revert SettlementFailed();
        return bytes("");
    }

    function _transfer(address token, address to, uint256 value) private {
        (bool ok, bytes memory ret) = token.call(abi.encodeWithSelector(IBalancerV3Token.transfer.selector, to, value));
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TokenOperationFailed();
    }
    function _transferFrom(address token, address from, address to, uint256 value) private {
        (bool ok, bytes memory ret) = token.call(abi.encodeWithSelector(IERC20Flashloan.approve.selector, address(this), 0));
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TokenOperationFailed();
        (ok, ret) = token.call(abi.encodeWithSelector(IERC20Flashloan.approve.selector, address(this), value));
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TokenOperationFailed();
        (ok, ret) = token.call(abi.encodeWithSignature("transferFrom(address,address,uint256)", from, to, value));
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TokenOperationFailed();
    }
}
