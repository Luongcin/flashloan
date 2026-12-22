// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FlashloanReceiverBase} from "../src/FlashloanReceiverBase.sol";
import {IERC20Flashloan, IFlashloanReceiverCallback} from "../src/interfaces/IFlashloanProviderAdapter.sol";
import {BalancerV2FlashloanAdapter, IBalancerV2Recipient} from "../src/adapters/BalancerV2FlashloanAdapter.sol";
import {BalancerV3FlashloanAdapter, IBalancerV3UnlockCallback} from "../src/adapters/BalancerV3FlashloanAdapter.sol";
import {SparkLendFlashloanAdapter, ISparkFlashReceiver} from "../src/adapters/SparkLendFlashloanAdapter.sol";
import {ERC3156FlashloanAdapter, IERC3156Borrower} from "../src/adapters/ERC3156FlashloanAdapter.sol";
import {UniswapV2FlashSwapAdapter} from "../src/adapters/UniswapV2FlashSwapAdapter.sol";

contract ProviderAdapterTestToken is IERC20Flashloan {
    mapping(address => uint256) public override balanceOf;
    mapping(address => mapping(address => uint256)) public override allowance;
    function mint(address to, uint256 amount) external { balanceOf[to] += amount; }
    function approve(address spender, uint256 value) external override returns (bool) { allowance[msg.sender][spender] = value; return true; }
    function transfer(address to, uint256 amount) external returns (bool) {
        require(balanceOf[msg.sender] >= amount, "balance");
        balanceOf[msg.sender] -= amount; balanceOf[to] += amount; return true;
    }
    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        require(allowance[from][msg.sender] >= amount && balanceOf[from] >= amount, "transferFrom");
        allowance[from][msg.sender] -= amount; balanceOf[from] -= amount; balanceOf[to] += amount; return true;
    }
}

contract ProviderAdapterTestReceiver is FlashloanReceiverBase {
    ProviderAdapterTestToken public immutable token;
    constructor(address adapter, address token_) FlashloanReceiverBase(adapter, msg.sender) { token = ProviderAdapterTestToken(token_); }
    function _executeStrategy(address asset, uint256, uint256 premium, bytes calldata) internal override {
        require(asset == address(token), "asset");
        if (premium != 0) token.mint(address(this), premium);
    }
}

contract MockBalancerV2Vault {
    ProviderAdapterTestToken public immutable token;
    uint256 public fee;
    constructor(address token_, uint256 fee_) { token = ProviderAdapterTestToken(token_); fee = fee_; }
    function flashLoan(address recipient, address[] calldata tokens, uint256[] calldata amounts, bytes calldata userData) external {
        require(tokens.length == 1 && tokens[0] == address(token) && amounts.length == 1, "shape");
        token.mint(recipient, amounts[0]);
        uint256[] memory fees = new uint256[](1); fees[0] = fee;
        IBalancerV2Recipient(recipient).receiveFlashLoan(tokens, amounts, fees, userData);
        require(token.transferFrom(recipient, address(this), amounts[0] + fee), "repay");
    }
}

contract MockSparkPool {
    ProviderAdapterTestToken public immutable token;
    uint256 public fee;
    constructor(address token_, uint256 fee_) { token = ProviderAdapterTestToken(token_); fee = fee_; }
    function flashLoanSimple(address receiver, address asset, uint256 amount, bytes calldata params, uint16) external {
        require(asset == address(token), "asset");
        token.mint(receiver, amount);
        require(ISparkFlashReceiver(receiver).executeOperation(asset, amount, fee, msg.sender, params), "callback");
        require(token.transferFrom(receiver, address(this), amount + fee), "repay");
    }
}
contract MockSparkAddressesProvider {
    address public immutable pool;
    constructor(address pool_) { pool = pool_; }
    function getPool() external view returns (address) { return pool; }
}

contract Mock3156Lender {
    ProviderAdapterTestToken public immutable token;
    uint256 public fee;
    constructor(address token_, uint256 fee_) { token = ProviderAdapterTestToken(token_); fee = fee_; }
    function maxFlashLoan(address asset) external view returns (uint256) { return asset == address(token) ? type(uint128).max : 0; }
    function flashFee(address asset, uint256 amount) external view returns (uint256) { require(asset == address(token), "asset"); return amount * fee / 10_000; }
    function flashLoan(IERC3156Borrower receiver, address asset, uint256 amount, bytes calldata data) external returns (bool) {
        require(asset == address(token), "asset");
        uint256 feeAmount = amount * fee / 10_000;
        token.mint(address(receiver), amount);
        require(receiver.onFlashLoan(msg.sender, asset, amount, feeAmount, data) == keccak256("ERC3156FlashBorrower.onFlashLoan"), "callback");
        require(token.transferFrom(address(receiver), address(this), amount + feeAmount), "repay");
        return true;
    }
}

contract MockBalancerV3Vault {
    ProviderAdapterTestToken public immutable token;
    constructor(address token_) { token = ProviderAdapterTestToken(token_); }
    function unlock(bytes calldata data) external returns (bytes memory result) {
        (bool ok, bytes memory ret) = msg.sender.call(data);
        require(ok, "unlock callback");
        return ret;
    }
    function sendTo(address asset, address to, uint256 amount) external {
        require(asset == address(token) && token.transfer(to, amount), "send");
    }
    function settle(address asset, uint256 amountHint) external returns (uint256 credit) {
        require(asset == address(token), "asset");
        return amountHint;
    }
}

contract MockUniswapV2Factory {
    mapping(address => mapping(address => address)) private pairs;
    function setPair(address tokenA, address tokenB, address pair) external {
        pairs[tokenA][tokenB] = pair;
        pairs[tokenB][tokenA] = pair;
    }
    function getPair(address tokenA, address tokenB) external view returns (address) {
        return pairs[tokenA][tokenB];
    }
}

contract MockUniswapV2Pair {
    ProviderAdapterTestToken public immutable asset;
    address public immutable other;
    constructor(address asset_, address other_) { asset = ProviderAdapterTestToken(asset_); other = other_; }
    function token0() external view returns (address) { return address(asset); }
    function token1() external view returns (address) { return other; }
    function swap(uint amount0Out, uint amount1Out, address to, bytes calldata data) external {
        require(amount1Out == 0 && amount0Out > 0, "output");
        uint256 beforeBalance = asset.balanceOf(address(this));
        require(asset.transfer(to, amount0Out), "send");
        (bool ok,) = to.call(abi.encodeWithSignature("uniswapV2Call(address,uint256,uint256,bytes)", msg.sender, amount0Out, amount1Out, data));
        require(ok, "callback");
        require(asset.balanceOf(address(this)) >= beforeBalance + ((amount0Out * 1000 + 996) / 997) - amount0Out, "invariant");
    }
}

contract ProviderAdaptersIntegrationTest {
    function _receiver(address adapter, ProviderAdapterTestToken token, uint256 premiumCap)
        internal returns (ProviderAdapterTestReceiver receiver)
    {
        receiver = new ProviderAdapterTestReceiver(adapter, address(token));
        receiver.setAssetPolicy(address(token), true, type(uint128).max);
        receiver.setPremiumCap(address(token), premiumCap);
    }

    function testBalancerV2AdapterUsesCallbackFeeAndRepaysVault() external {
        ProviderAdapterTestToken token = new ProviderAdapterTestToken();
        MockBalancerV2Vault vault = new MockBalancerV2Vault(address(token), 3);
        token.mint(address(vault), 10_000);
        BalancerV2FlashloanAdapter adapter = new BalancerV2FlashloanAdapter(address(vault));
        ProviderAdapterTestReceiver receiver = _receiver(address(adapter), token, 10);
        receiver.requestFlashloan(address(token), 100, "");
        require(token.balanceOf(address(vault)) == 10_103, "V2 repayment");
        require(token.allowance(address(receiver), address(adapter)) == 0, "V2 receiver allowance");
    }

    function testBalancerV3AdapterUsesUnlockAndSettle() external {
        ProviderAdapterTestToken token = new ProviderAdapterTestToken();
        MockBalancerV3Vault vault = new MockBalancerV3Vault(address(token));
        token.mint(address(vault), 10_000);
        BalancerV3FlashloanAdapter adapter = new BalancerV3FlashloanAdapter(address(vault));
        ProviderAdapterTestReceiver receiver = _receiver(address(adapter), token, 0);
        receiver.requestFlashloan(address(token), 100, "");
        require(token.balanceOf(address(vault)) == 10_000, "V3 repayment");
        require(token.allowance(address(receiver), address(adapter)) == 0, "V3 receiver allowance");
    }

    function testSparkLendAdapterUsesSparkPoolCallbackAndPremium() external {
        ProviderAdapterTestToken token = new ProviderAdapterTestToken();
        MockSparkPool pool = new MockSparkPool(address(token), 4);
        token.mint(address(pool), 10_000);
        MockSparkAddressesProvider addressesProvider = new MockSparkAddressesProvider(address(pool));
        SparkLendFlashloanAdapter adapter = new SparkLendFlashloanAdapter(address(addressesProvider));
        ProviderAdapterTestReceiver receiver = _receiver(address(adapter), token, 10);
        receiver.requestFlashloan(address(token), 100, "");
        require(token.balanceOf(address(pool)) == 10_104, "Spark repayment");
    }

    function testERC3156AdapterUsesLenderQuoteCallbackAndRepayment() external {
        ProviderAdapterTestToken token = new ProviderAdapterTestToken();
        Mock3156Lender lender = new Mock3156Lender(address(token), 100);
        token.mint(address(lender), 10_000);
        ERC3156FlashloanAdapter adapter = new ERC3156FlashloanAdapter(address(lender));
        ProviderAdapterTestReceiver receiver = _receiver(address(adapter), token, 10);
        receiver.requestFlashloan(address(token), 100, "");
        require(token.balanceOf(address(lender)) == 10_101, "ERC3156 repayment");
        require(token.allowance(address(receiver), address(adapter)) == 0, "ERC3156 receiver allowance");
    }

    function testUniswapV2AdapterUsesExactSameTokenInvariantRepayment() external {
        ProviderAdapterTestToken token = new ProviderAdapterTestToken();
        MockUniswapV2Pair pair = new MockUniswapV2Pair(address(token), address(0xBEEF));
        MockUniswapV2Factory factory = new MockUniswapV2Factory();
        factory.setPair(address(token), address(0xBEEF), address(pair));
        token.mint(address(pair), 10_000);
        UniswapV2FlashSwapAdapter adapter = new UniswapV2FlashSwapAdapter(address(factory), address(this));
        ProviderAdapterTestReceiver receiver = _receiver(address(adapter), token, 10);
        adapter.setReceiver(address(receiver));
        adapter.setPair(address(token), address(pair));
        receiver.requestFlashloan(address(token), 100, "");
        require(token.balanceOf(address(pair)) == 10_001, "Uniswap V2 invariant repayment");
        require(token.allowance(address(receiver), address(adapter)) == 0, "Uniswap receiver allowance");
    }
}
