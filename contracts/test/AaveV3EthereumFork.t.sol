// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "../src/FlashloanReceiverBase.sol";
import "../src/adapters/AaveV3FlashloanAdapter.sol";

interface VmFork {
    function createSelectFork(string calldata rpcUrl) external returns (uint256 forkId);
    function envString(string calldata name) external returns (string memory value);
    function envOr(string calldata name, string calldata defaultValue) external returns (string memory value);
    function envAddress(string calldata name) external returns (address value);
    function envUint(string calldata name) external returns (uint256 value);
    function deal(address token, address to, uint256 give) external;
    function chainId() external view returns (uint256);
}

interface IAaveForkPool is IAaveV3Pool {
    function FLASHLOAN_PREMIUM_TOTAL() external view returns (uint128);
    function getConfiguration(address asset) external view returns (uint256 data);
}

contract ForkReceiver is FlashloanReceiverBase {
    VmFork private constant vm = VmFork(address(uint160(uint256(keccak256("hevm cheat code")))));

    constructor(address adapter, address owner_) FlashloanReceiverBase(adapter, owner_) {}

    function _executeStrategy(address asset, uint256, uint256 premium, bytes calldata) internal override {
        // Test-only balance injection represents the premium earned by a placeholder strategy.
        // It does not model a DEX trade or prove profitability.
        uint256 current = IERC20Flashloan(asset).balanceOf(address(this));
        vm.deal(asset, address(this), current + premium);
    }
}

/// @notice Runs only against a local Foundry fork. It never broadcasts a transaction.
contract AaveV3EthereumForkTest {
    VmFork private constant vm = VmFork(address(uint160(uint256(keccak256("hevm cheat code")))));

    function testForkedAaveFlashloanCallbackAndRepayment() external {
        string memory rpcUrl = vm.envOr("ETHEREUM_RPC_URL", string(""));
        if (bytes(rpcUrl).length == 0) return; // CI without RPC runs mock tests only.
        vm.createSelectFork(rpcUrl);
        require(vm.chainId() == 1, "fork must be Ethereum mainnet");

        address provider = vm.envAddress("AAVE_V3_ETHEREUM_POOL_ADDRESSES_PROVIDER");
        address asset = vm.envAddress("AAVE_V3_FORK_ASSET");
        uint256 amount = vm.envUint("AAVE_V3_FORK_AMOUNT");
        require(provider.code.length > 0 && asset.code.length > 0, "provider/asset has no code");
        require(amount > 0, "amount must be positive");

        address poolAddress = IAaveV3PoolAddressesProvider(provider).getPool();
        require(poolAddress.code.length > 0, "Aave Pool has no code");
        IAaveForkPool pool = IAaveForkPool(poolAddress);
        uint256 configuration = pool.getConfiguration(asset);
        require(((configuration >> 56) & 1) == 1, "reserve inactive");
        require(((configuration >> 60) & 1) == 0, "reserve paused");
        require(((configuration >> 63) & 1) == 1, "flashloan disabled");

        uint256 premiumBps = pool.FLASHLOAN_PREMIUM_TOTAL();
        uint256 premium = (amount * premiumBps + 5_000) / 10_000;
        uint256 startingBalance = amount + premium;

        AaveV3FlashloanAdapter adapter = new AaveV3FlashloanAdapter(provider);
        ForkReceiver receiver = new ForkReceiver(address(adapter), address(this));
        receiver.setAssetPolicy(asset, true, amount);
        receiver.setPremiumCap(asset, premium);
        vm.deal(asset, address(receiver), startingBalance);

        uint256 poolBalanceBefore = IERC20Flashloan(asset).balanceOf(poolAddress);
        receiver.requestFlashloan(asset, amount, "");

        require(
            IERC20Flashloan(asset).balanceOf(address(receiver)) == startingBalance,
            "receiver balance not reconciled after simulated premium"
        );
        require(
            IERC20Flashloan(asset).balanceOf(poolAddress) >= poolBalanceBefore + premium,
            "Pool did not receive principal plus premium net of principal outflow"
        );
        require(
            IERC20Flashloan(asset).allowance(address(adapter), poolAddress) == 0,
            "adapter Pool allowance not cleared"
        );
        require(
            IERC20Flashloan(asset).allowance(address(receiver), address(adapter)) == 0,
            "receiver adapter allowance not cleared"
        );
    }
}
