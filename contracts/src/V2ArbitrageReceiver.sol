// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "./FlashloanReceiverBase.sol";

interface IV2ExactInputRouter {
    function swapExactTokensForTokens(
        uint256 amountIn,
        uint256 amountOutMin,
        address[] calldata path,
        address to,
        uint256 deadline
    ) external returns (uint256[] memory amounts);
}

/// @notice Fixed-allowlist, multi-router V2 arbitrage strategy for the normalized receiver.
/// @dev Experimental security scaffold. Not audited; do not deploy with funds.
contract V2ArbitrageReceiver is FlashloanReceiverBase {
    uint256 public constant MAX_DEADLINE_WINDOW = 300;
    uint256 public constant MAX_SWAP_STEPS = 4;
    uint256 public constant MAX_PATH_LENGTH = 5;

    struct SwapStep {
        address router;
        address[] path;
        uint256 minAmountOut;
    }

    struct StrategyData {
        uint256 deadline;
        SwapStep[] steps;
    }

    mapping(address => bool) public routerAllowed;
    mapping(address => bool) public strategyTokenAllowed;

    error RouterNotAllowed();
    error StrategyTokenNotAllowed();
    error InvalidStrategy();
    error StrategyDeadlineInvalid();
    error SwapFailed();
    error SlippageExceeded();
    error RouteNotClosed();
    error AllowanceNotCleared();

    event RouterPolicyUpdated(address indexed router, bool allowed);
    event StrategyTokenPolicyUpdated(address indexed token, bool allowed);

    constructor(address provider_, address owner_) FlashloanReceiverBase(provider_, owner_) {}

    function setRouterPolicy(address router, bool allowed) external onlyOwner {
        if (router == address(0) || (allowed && router.code.length == 0)) revert ZeroAddress();
        routerAllowed[router] = allowed;
        emit RouterPolicyUpdated(router, allowed);
    }

    function setStrategyTokenPolicy(address token, bool allowed) external onlyOwner {
        if (token == address(0)) revert ZeroAddress();
        strategyTokenAllowed[token] = allowed;
        emit StrategyTokenPolicyUpdated(token, allowed);
    }

    function _safeApproveRouter(address token, address spender, uint256 value) private {
        (bool ok, bytes memory result) = token.call(
            abi.encodeWithSelector(IERC20Flashloan.approve.selector, spender, value)
        );
        if (!ok || (result.length != 0 && !abi.decode(result, (bool)))) {
            revert TokenOperationFailed();
        }
    }

    function _executeStrategy(address asset, uint256 amount, uint256 premium, bytes calldata data)
        internal
        override
    {
        StrategyData memory strategy = abi.decode(data, (StrategyData));
        if (
            strategy.deadline < block.timestamp ||
            strategy.deadline > block.timestamp + MAX_DEADLINE_WINDOW
        ) revert StrategyDeadlineInvalid();
        if (strategy.steps.length < 2 || strategy.steps.length > MAX_SWAP_STEPS) {
            revert InvalidStrategy();
        }
        if (!strategyTokenAllowed[asset]) revert StrategyTokenNotAllowed();

        address currentToken = asset;
        uint256 currentAmount = amount;

        for (uint256 i = 0; i < strategy.steps.length; i++) {
            SwapStep memory step = strategy.steps[i];
            if (!routerAllowed[step.router]) revert RouterNotAllowed();
            if (step.path.length < 2 || step.path.length > MAX_PATH_LENGTH || step.minAmountOut == 0) {
                revert InvalidStrategy();
            }
            if (step.path[0] != currentToken) revert InvalidStrategy();

            for (uint256 j = 0; j < step.path.length; j++) {
                address pathToken = step.path[j];
                if (pathToken == address(0) || !strategyTokenAllowed[pathToken]) {
                    revert StrategyTokenNotAllowed();
                }
                for (uint256 k = 0; k < j; k++) {
                    if (step.path[k] == pathToken) revert InvalidStrategy();
                }
            }

            address outputToken = step.path[step.path.length - 1];
            uint256 outputBalanceBefore = IERC20Flashloan(outputToken).balanceOf(address(this));
            _safeApproveRouter(currentToken, step.router, 0);
            _safeApproveRouter(currentToken, step.router, currentAmount);

            uint256[] memory amounts = IV2ExactInputRouter(step.router).swapExactTokensForTokens(
                currentAmount,
                step.minAmountOut,
                step.path,
                address(this),
                strategy.deadline
            );

            _safeApproveRouter(currentToken, step.router, 0);
            if (IERC20Flashloan(currentToken).allowance(address(this), step.router) != 0) {
                revert AllowanceNotCleared();
            }
            if (amounts.length != step.path.length || amounts[0] != currentAmount) revert SwapFailed();

            uint256 actualOutput = IERC20Flashloan(outputToken).balanceOf(address(this)) - outputBalanceBefore;
            if (actualOutput < step.minAmountOut || amounts[amounts.length - 1] < step.minAmountOut) {
                revert SlippageExceeded();
            }
            currentToken = outputToken;
            currentAmount = actualOutput;
        }

        if (currentToken != asset) revert RouteNotClosed();
        if (IERC20Flashloan(asset).balanceOf(address(this)) < amount + premium) {
            revert InsufficientRepaymentBalance();
        }
    }
}
