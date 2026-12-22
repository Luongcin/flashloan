// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "../src/FlashloanReceiverBase.sol";
import "../src/adapters/AaveV3FlashloanAdapter.sol";
import "../src/adapters/MorphoBlueFlashloanAdapter.sol";

contract MockFlashloanToken is IERC20Flashloan {
    mapping(address => uint256) public override balanceOf;
    mapping(address => mapping(address => uint256)) public override allowance;

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
    }

    function approve(address spender, uint256 value) external override returns (bool) {
        allowance[msg.sender][spender] = value;
        return true;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        require(balanceOf[msg.sender] >= amount, "balance");
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        uint256 allowed = allowance[from][msg.sender];
        require(allowed >= amount, "allowance");
        require(balanceOf[from] >= amount, "balance");
        allowance[from][msg.sender] = allowed - amount;
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        return true;
    }
}

contract MockFlashloanProvider is IFlashloanProviderAdapter {
    uint256 public premium;
    bool public omitCallback;
    uint8 public callbackMode;
    address public token;

    function configure(address token_, uint256 premium_, bool omitCallback_) external {
        token = token_;
        premium = premium_;
        omitCallback = omitCallback_;
        callbackMode = 0;
    }

    function setCallbackMode(uint8 mode) external {
        callbackMode = mode;
    }

    function flashLoan(address receiver, address asset, uint256 amount, bytes calldata data) external override {
        require(asset == token, "wrong token");
        if (omitCallback) return;

        IFlashloanReceiverCallback callback = IFlashloanReceiverCallback(receiver);
        if (callbackMode == 1) {
            callback.onFlashloan(address(0xBEEF), asset, amount, premium, data);
        } else if (callbackMode == 2) {
            callback.onFlashloan(receiver, asset, amount + 1, premium, data);
        } else if (callbackMode == 4) {
            callback.onFlashloan(receiver, address(0xBEEF), amount, premium, data);
        } else {
            callback.onFlashloan(receiver, asset, amount, premium, data);
            if (callbackMode == 3) {
                callback.onFlashloan(receiver, asset, amount, premium, data);
            }
        }

        require(IERC20Flashloan(asset).allowance(receiver, address(this)) == amount + premium, "approval");
        require(MockFlashloanToken(asset).transferFrom(receiver, address(this), amount + premium), "pull");
    }
}

contract TestReceiver is FlashloanReceiverBase {
    MockFlashloanToken public immutable token;

    constructor(address provider_, address token_, address owner_) FlashloanReceiverBase(provider_, owner_) {
        token = MockFlashloanToken(token_);
    }

    function _executeStrategy(address asset, uint256 amount, uint256 premium, bytes calldata)
        internal override
    {
        require(asset == address(token), "asset");
        token.mint(address(this), amount + premium);
    }
}

contract AaveTestReceiver is FlashloanReceiverBase {
    MockFlashloanToken public immutable token;

    constructor(address provider_, address token_, address owner_) FlashloanReceiverBase(provider_, owner_) {
        token = MockFlashloanToken(token_);
    }

    function _executeStrategy(address asset, uint256, uint256 premium, bytes calldata)
        internal override
    {
        require(asset == address(token), "asset");
        // The Aave adapter has already transferred the principal to this receiver.
        // The mock strategy therefore creates only the premium needed for repayment.
        token.mint(address(this), premium);
    }
}

contract FlashloanReceiverBaseTest {
    function _setup(uint256 premium) internal returns (
        MockFlashloanToken token,
        MockFlashloanProvider provider,
        TestReceiver receiver
    ) {
        token = new MockFlashloanToken();
        provider = new MockFlashloanProvider();
        receiver = new TestReceiver(address(provider), address(token), address(this));
        provider.configure(address(token), premium, false);
        receiver.setAssetPolicy(address(token), true, 1_000_000);
        receiver.setPremiumCap(address(token), 10_000);
    }

    function _expectLoanFailure(TestReceiver receiver, MockFlashloanToken token) internal {
        (bool ok,) = address(receiver).call(
            abi.encodeCall(receiver.requestFlashloan, (address(token), 100, bytes("")))
        );
        require(!ok, "invalid callback accepted");
    }

    function testSuccessfulLoanRepaysAndConsumesAllowance() external {
        (MockFlashloanToken token, MockFlashloanProvider provider, TestReceiver receiver) = _setup(10);
        receiver.requestFlashloan(address(token), 100, "");
        require(token.balanceOf(address(provider)) == 110, "principal plus premium not repaid");
        require(token.allowance(address(receiver), address(provider)) == 0, "allowance remains");
    }

    function testRejectsPremiumAboveConfiguredCap() external {
        (MockFlashloanToken token,, TestReceiver receiver) = _setup(11);
        receiver.setPremiumCap(address(token), 10);
        _expectLoanFailure(receiver, token);
    }

    function testRejectsProviderThatSkipsCallback() external {
        (MockFlashloanToken token, MockFlashloanProvider provider, TestReceiver receiver) = _setup(10);
        provider.configure(address(token), 10, true);
        _expectLoanFailure(receiver, token);
    }

    function testRejectsSpoofedInitiator() external {
        (MockFlashloanToken token, MockFlashloanProvider provider, TestReceiver receiver) = _setup(10);
        provider.setCallbackMode(1);
        _expectLoanFailure(receiver, token);
    }

    function testRejectsMismatchedCallbackAmount() external {
        (MockFlashloanToken token, MockFlashloanProvider provider, TestReceiver receiver) = _setup(10);
        provider.setCallbackMode(2);
        _expectLoanFailure(receiver, token);
    }

    function testRejectsDuplicateCallback() external {
        (MockFlashloanToken token, MockFlashloanProvider provider, TestReceiver receiver) = _setup(10);
        provider.setCallbackMode(3);
        _expectLoanFailure(receiver, token);
    }

    function testRejectsMismatchedCallbackAsset() external {
        (MockFlashloanToken token, MockFlashloanProvider provider, TestReceiver receiver) = _setup(10);
        provider.setCallbackMode(4);
        _expectLoanFailure(receiver, token);
    }

    function testPauseBlocksLoan() external {
        (MockFlashloanToken token,, TestReceiver receiver) = _setup(10);
        receiver.setPaused(true);
        _expectLoanFailure(receiver, token);
    }
}


contract MockAaveV3Pool is IAaveV3Pool {
    MockFlashloanToken public immutable token;
    uint256 public premium;
    bool public skipCallback;
    bool public duplicateCallback;

    constructor(address token_) {
        token = MockFlashloanToken(token_);
    }

    function setPremium(uint256 value) external {
        premium = value;
    }

    function setCallbackModes(bool skip_, bool duplicate_) external {
        skipCallback = skip_;
        duplicateCallback = duplicate_;
    }

    function flashLoanSimple(
        address receiverAddress,
        address asset,
        uint256 amount,
        bytes calldata params,
        uint16
    ) external override {
        require(asset == address(token), "asset");
        token.mint(receiverAddress, amount);
        if (skipCallback) return;
        bool accepted = IAaveV3FlashLoanSimpleReceiver(receiverAddress).executeOperation(
            asset, amount, premium, msg.sender, params
        );
        require(accepted, "callback rejected");
        if (duplicateCallback) {
            IAaveV3FlashLoanSimpleReceiver(receiverAddress).executeOperation(
                asset, amount, premium, msg.sender, params
            );
        }
        require(token.transferFrom(receiverAddress, address(this), amount + premium), "repayment");
    }
}

contract MockAaveV3AddressesProvider is IAaveV3PoolAddressesProvider {
    address private immutable pool;

    constructor(address pool_) {
        pool = pool_;
    }

    function getPool() external view override returns (address) {
        return pool;
    }
}

contract AaveV3AdapterTest {
    function testAaveAdapterCompletesSingleAssetFlashloan() external {
        MockFlashloanToken token = new MockFlashloanToken();
        MockAaveV3Pool pool = new MockAaveV3Pool(address(token));
        pool.setPremium(7);
        MockAaveV3AddressesProvider addressesProvider =
            new MockAaveV3AddressesProvider(address(pool));
        AaveV3FlashloanAdapter adapter =
            new AaveV3FlashloanAdapter(address(addressesProvider));
        AaveTestReceiver receiver = new AaveTestReceiver(address(adapter), address(token), address(this));
        receiver.setAssetPolicy(address(token), true, 1_000_000);
        receiver.setPremiumCap(address(token), 10);

        receiver.requestFlashloan(address(token), 100, "");

        require(token.balanceOf(address(pool)) == 107, "pool not repaid");
        require(token.balanceOf(address(receiver)) == 0, "receiver dust");
        require(token.allowance(address(receiver), address(adapter)) == 0, "adapter allowance remains");
        require(token.allowance(address(adapter), address(pool)) == 0, "pool allowance remains");
    }

    function testAaveAdapterRejectsPoolThatSkipsCallback() external {
        MockFlashloanToken token = new MockFlashloanToken();
        MockAaveV3Pool pool = new MockAaveV3Pool(address(token));
        pool.setCallbackModes(true, false);
        MockAaveV3AddressesProvider addressesProvider =
            new MockAaveV3AddressesProvider(address(pool));
        AaveV3FlashloanAdapter adapter =
            new AaveV3FlashloanAdapter(address(addressesProvider));
        AaveTestReceiver receiver = new AaveTestReceiver(address(adapter), address(token), address(this));
        receiver.setAssetPolicy(address(token), true, 1_000_000);
        receiver.setPremiumCap(address(token), 10);

        (bool ok,) = address(receiver).call(
            abi.encodeCall(receiver.requestFlashloan, (address(token), 100, bytes("")))
        );
        require(!ok, "missing Aave callback accepted");
    }

    function testAaveAdapterRejectsDuplicatePoolCallback() external {
        MockFlashloanToken token = new MockFlashloanToken();
        MockAaveV3Pool pool = new MockAaveV3Pool(address(token));
        pool.setCallbackModes(false, true);
        MockAaveV3AddressesProvider addressesProvider =
            new MockAaveV3AddressesProvider(address(pool));
        AaveV3FlashloanAdapter adapter =
            new AaveV3FlashloanAdapter(address(addressesProvider));
        AaveTestReceiver receiver = new AaveTestReceiver(address(adapter), address(token), address(this));
        receiver.setAssetPolicy(address(token), true, 1_000_000);
        receiver.setPremiumCap(address(token), 10);

        (bool ok,) = address(receiver).call(
            abi.encodeCall(receiver.requestFlashloan, (address(token), 100, bytes("")))
        );
        require(!ok, "duplicate Aave callback accepted");
    }

    function testAaveAdapterRejectsUnsolicitedCallback() external {
        MockFlashloanToken token = new MockFlashloanToken();
        MockAaveV3Pool pool = new MockAaveV3Pool(address(token));
        MockAaveV3AddressesProvider addressesProvider =
            new MockAaveV3AddressesProvider(address(pool));
        AaveV3FlashloanAdapter adapter =
            new AaveV3FlashloanAdapter(address(addressesProvider));

        (bool ok,) = address(adapter).call(
            abi.encodeCall(
                adapter.executeOperation,
                (address(token), 1, 0, address(adapter), bytes(""))
            )
        );
        require(!ok, "unsolicited callback accepted");
    }
}


contract MockMorphoBlue is IMorphoFlashLoan, IMorphoFlashLoanCallback {
    MockFlashloanToken public immutable token;
    bool public skipCallback;
    bool public duplicateCallback;

    constructor(address token_) {
        token = MockFlashloanToken(token_);
    }

    function setCallbackModes(bool skip_, bool duplicate_) external {
        skipCallback = skip_;
        duplicateCallback = duplicate_;
    }

    function flashLoan(address asset, uint256 assets, bytes calldata data) external override {
        require(asset == address(token), "asset");
        require(token.transfer(msg.sender, assets), "send");
        if (skipCallback) return;
        IMorphoFlashLoanCallback(msg.sender).onMorphoFlashLoan(assets, data);
        if (duplicateCallback) {
            IMorphoFlashLoanCallback(msg.sender).onMorphoFlashLoan(assets, data);
        }
        require(token.transferFrom(msg.sender, address(this), assets), "repayment");
    }

    function onMorphoFlashLoan(uint256, bytes calldata) external pure override {
        revert("not borrower");
    }
}

contract MorphoBlueAdapterTest {
    function _setup() internal returns (
        MockFlashloanToken token,
        MockMorphoBlue morpho,
        MorphoBlueFlashloanAdapter adapter,
        AaveTestReceiver receiver
    ) {
        token = new MockFlashloanToken();
        morpho = new MockMorphoBlue(address(token));
        token.mint(address(morpho), 1_000);
        adapter = new MorphoBlueFlashloanAdapter(address(morpho));
        receiver = new AaveTestReceiver(address(adapter), address(token), address(this));
        receiver.setAssetPolicy(address(token), true, 1_000_000);
        receiver.setPremiumCap(address(token), 0);
    }

    function testMorphoAdapterCompletesZeroFeeFlashloan() external {
        (MockFlashloanToken token, MockMorphoBlue morpho, MorphoBlueFlashloanAdapter adapter, AaveTestReceiver receiver) = _setup();
        receiver.requestFlashloan(address(token), 100, "");

        require(token.balanceOf(address(morpho)) == 1_000, "Morpho principal not repaid");
        require(token.balanceOf(address(receiver)) == 0, "receiver dust");
        require(token.allowance(address(receiver), address(adapter)) == 0, "receiver allowance remains");
        require(token.allowance(address(adapter), address(morpho)) == 0, "Morpho allowance remains");
    }

    function testMorphoAdapterRejectsPoolThatSkipsCallback() external {
        (MockFlashloanToken token, MockMorphoBlue morpho, MorphoBlueFlashloanAdapter adapter, AaveTestReceiver receiver) = _setup();
        morpho.setCallbackModes(true, false);
        (bool ok,) = address(receiver).call(
            abi.encodeCall(receiver.requestFlashloan, (address(token), 100, bytes("")))
        );
        require(!ok, "missing Morpho callback accepted");
    }

    function testMorphoAdapterRejectsDuplicateCallback() external {
        (MockFlashloanToken token, MockMorphoBlue morpho, MorphoBlueFlashloanAdapter adapter, AaveTestReceiver receiver) = _setup();
        morpho.setCallbackModes(false, true);
        (bool ok,) = address(receiver).call(
            abi.encodeCall(receiver.requestFlashloan, (address(token), 100, bytes("")))
        );
        require(!ok, "duplicate Morpho callback accepted");
    }

    function testMorphoAdapterRejectsUnsolicitedCallback() external {
        (MockFlashloanToken token, MockMorphoBlue morpho, MorphoBlueFlashloanAdapter adapter, AaveTestReceiver receiver) = _setup();
        (bool ok,) = address(adapter).call(
            abi.encodeCall(adapter.onMorphoFlashLoan, (uint256(1), bytes("")))
        );
        require(!ok, "unsolicited Morpho callback accepted");
    }
}
