// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "../src/adapters/MorphoBlueProviderAdapter.sol";

contract MorphoAdapterTestToken {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    function mint(address to, uint256 amount) external { balanceOf[to] += amount; }
    function transfer(address to, uint256 amount) external returns (bool) {
        require(balanceOf[msg.sender] >= amount, "balance");
        balanceOf[msg.sender] -= amount; balanceOf[to] += amount; return true;
    }
    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount; return true;
    }
    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        require(allowance[from][msg.sender] >= amount && balanceOf[from] >= amount, "transferFrom");
        allowance[from][msg.sender] -= amount;
        balanceOf[from] -= amount; balanceOf[to] += amount; return true;
    }
}

contract MorphoAdapterTestCore {
    function flashLoan(address token, uint256 assets, bytes calldata data) external {
        MorphoAdapterTestToken(token).mint(msg.sender, assets);
        MorphoBlueProviderAdapter(msg.sender).onMorphoFlashLoan(assets, data);
        require(MorphoAdapterTestToken(token).allowance(msg.sender, address(this)) == assets, "approval");
        require(MorphoAdapterTestToken(token).transferFrom(msg.sender, address(this), assets), "repayment");
    }
}

contract MorphoAdapterTestReceiver is IFlashloanReceiverCallback {
    address public immutable adapter;
    bool public accept = true;
    constructor(address adapter_) { adapter = adapter_; }
    function requestLoan(address asset, uint256 amount, bytes calldata data) external {
        IFlashloanProviderAdapter(adapter).flashLoan(address(this), asset, amount, data);
    }
    function setAccept(bool value) external { accept = value; }
    function onFlashloan(address initiator, address asset, uint256 amount, uint256 premium, bytes calldata)
        external returns (bool)
    {
        require(msg.sender == adapter && initiator == address(this), "callback auth");
        require(premium == 0, "unexpected premium");
        require(MorphoAdapterTestToken(asset).balanceOf(address(this)) >= amount, "principal missing");
        require(MorphoAdapterTestToken(asset).approve(adapter, amount), "approve");
        return accept;
    }
}

contract MorphoBlueProviderAdapterTest {
    function _setup() internal returns (
        MorphoAdapterTestToken token, MorphoAdapterTestCore core,
        MorphoBlueProviderAdapter adapter, MorphoAdapterTestReceiver receiver
    ) {
        token = new MorphoAdapterTestToken();
        core = new MorphoAdapterTestCore();
        adapter = new MorphoBlueProviderAdapter(address(core), address(this));
        receiver = new MorphoAdapterTestReceiver(address(adapter));
        adapter.setReceiver(address(receiver));
    }

    function testBridgesZeroFeeCallbackAndRepaysCore() external {
        (MorphoAdapterTestToken token, MorphoAdapterTestCore core,
         MorphoBlueProviderAdapter adapter, MorphoAdapterTestReceiver receiver) = _setup();
        receiver.requestLoan(address(token), 100, hex"1234");
        require(token.balanceOf(address(core)) == 100, "core repayment");
        require(token.balanceOf(address(adapter)) == 0, "adapter residual");
        require(token.allowance(address(adapter), address(core)) == 0, "core allowance");
        require(token.allowance(address(receiver), address(adapter)) == 0, "receiver allowance");
    }

    function testRejectsUnauthorizedCaller() external {
        (MorphoAdapterTestToken token,, MorphoBlueProviderAdapter adapter,) = _setup();
        (bool ok,) = address(adapter).call(
            abi.encodeWithSelector(adapter.flashLoan.selector, address(0xBEEF), address(token), 10, bytes(""))
        );
        require(!ok, "unauthorized caller accepted");
    }

    function testRejectsReceiverRebinding() external {
        (,, MorphoBlueProviderAdapter adapter,) = _setup();
        (bool ok,) = address(adapter).call(
            abi.encodeWithSelector(adapter.setReceiver.selector, address(0xBEEF))
        );
        require(!ok, "receiver rebound");
    }

    function testRejectsFalseReceiverCallback() external {
        (MorphoAdapterTestToken token,, MorphoBlueProviderAdapter adapter,
         MorphoAdapterTestReceiver receiver) = _setup();
        receiver.setAccept(false);
        (bool ok,) = address(receiver).call(
            abi.encodeWithSelector(receiver.requestLoan.selector, address(token), 10, bytes(""))
        );
        require(!ok, "false callback accepted");
    }

    function testRejectsSpoofedMorphoCallback() external {
        (,, MorphoBlueProviderAdapter adapter,) = _setup();
        (bool ok,) = address(adapter).call(
            abi.encodeWithSelector(adapter.onMorphoFlashLoan.selector, 10, bytes(""))
        );
        require(!ok, "spoofed callback accepted");
    }

    function testRejectsZeroAmount() external {
        (MorphoAdapterTestToken token,, , MorphoAdapterTestReceiver receiver) = _setup();
        (bool ok,) = address(receiver).call(
            abi.encodeWithSelector(receiver.requestLoan.selector, address(token), 0, bytes(""))
        );
        require(!ok, "zero amount accepted");
    }
}
