// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "../src/adapters/UniswapV2FlashSwapAdapter.sol";

contract UniV2TestToken {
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
        allowance[from][msg.sender] -= amount; balanceOf[from] -= amount; balanceOf[to] += amount; return true;
    }
}

contract UniV2TestPair {
    address public immutable token0;
    address public immutable token1;
    uint112 private reserve0;
    uint112 private reserve1;
    constructor(address t0, address t1) { token0=t0; token1=t1; }
    function seed(uint256 amount0, uint256 amount1) external {
        UniV2TestToken(token0).mint(address(this), amount0);
        UniV2TestToken(token1).mint(address(this), amount1);
        reserve0=uint112(amount0); reserve1=uint112(amount1);
    }
    function swap(uint256 amount0Out,uint256 amount1Out,address to,bytes calldata data) external {
        require(amount0Out>0 || amount1Out>0,"zero out");
        require(amount0Out<reserve0 && amount1Out<reserve1,"liquidity");
        if(amount0Out>0) require(UniV2TestToken(token0).transfer(to,amount0Out),"out0");
        if(amount1Out>0) require(UniV2TestToken(token1).transfer(to,amount1Out),"out1");
        if(data.length>0) UniswapV2FlashSwapAdapter(to).uniswapV2Call(msg.sender,amount0Out,amount1Out,data);
        uint256 balance0=UniV2TestToken(token0).balanceOf(address(this));
        uint256 balance1=UniV2TestToken(token1).balanceOf(address(this));
        uint256 amount0In=balance0>uint256(reserve0)-amount0Out?balance0-(uint256(reserve0)-amount0Out):0;
        uint256 amount1In=balance1>uint256(reserve1)-amount1Out?balance1-(uint256(reserve1)-amount1Out):0;
        require(amount0In>0 || amount1In>0,"no input");
        uint256 adjusted0=balance0*1000-amount0In*3;
        uint256 adjusted1=balance1*1000-amount1In*3;
        require(adjusted0*adjusted1>=uint256(reserve0)*reserve1*1_000_000,"K");
        reserve0=uint112(balance0); reserve1=uint112(balance1);
    }
    function reserves() external view returns(uint112,uint112) { return(reserve0,reserve1); }
}

contract UniV2TestFactory {
    mapping(address=>mapping(address=>address)) private pairs;
    function register(address a,address b,address pair) external { pairs[a][b]=pair; pairs[b][a]=pair; }
    function getPair(address a,address b) external view returns(address) { return pairs[a][b]; }
}

contract UniV2TestReceiver is IFlashloanReceiverCallback {
    address public immutable adapter;
    uint256 public feeCap;
    bool public accept=true;
    constructor(address a) { adapter=a; }
    function requestLoan(address asset,uint256 amount,bytes calldata data) external {
        IFlashloanProviderAdapter(adapter).flashLoan(address(this),asset,amount,data);
    }
    function setFeeCap(uint256 value) external { feeCap=value; }
    function setAccept(bool value) external { accept=value; }
    function onFlashloan(address initiator,address asset,uint256 amount,uint256 premium,bytes calldata)
        external returns(bool)
    {
        require(msg.sender==adapter && initiator==address(this),"auth");
        require(premium<=feeCap,"fee cap");
        require(UniV2TestToken(asset).balanceOf(address(this))>=amount,"principal");
        UniV2TestToken(asset).mint(address(this),premium);
        require(UniV2TestToken(asset).approve(adapter,amount+premium),"approve");
        return accept;
    }
}

contract UniswapV2FlashSwapAdapterTest {
    function _setup() internal returns(
        UniV2TestToken token0,UniV2TestToken token1,UniV2TestPair pair,
        UniswapV2FlashSwapAdapter adapter,UniV2TestReceiver receiver
    ) {
        token0=new UniV2TestToken(); token1=new UniV2TestToken();
        pair=new UniV2TestPair(address(token0),address(token1)); pair.seed(1_000_000,1_000_000);
        UniV2TestFactory factory=new UniV2TestFactory();
        factory.register(address(token0),address(token1),address(pair));
        adapter=new UniswapV2FlashSwapAdapter(address(factory),address(this));
        adapter.setPair(address(token0),address(pair));
        receiver=new UniV2TestReceiver(address(adapter));
        adapter.setReceiver(address(receiver));
        receiver.setFeeCap(10);
    }

    function testSameTokenFlashSwapAndInvariantRepayment() external {
        (UniV2TestToken token0,,UniV2TestPair pair,UniswapV2FlashSwapAdapter adapter,UniV2TestReceiver receiver)=_setup();
        receiver.requestLoan(address(token0),1000,hex"abcd");
        require(token0.balanceOf(address(pair))==1_000_004,"pair received ceil repayment");
        require(token0.balanceOf(address(adapter))==0,"adapter residue");
        require(token0.allowance(address(receiver),address(adapter))==0,"receiver allowance");
        (uint112 reserve0,)=pair.reserves();
        require(reserve0==1_000_004,"reserve updated");
    }

    function testRejectsUnauthorizedRequester() external {
        (UniV2TestToken token0,,,UniswapV2FlashSwapAdapter adapter,)=_setup();
        (bool ok,)=address(adapter).call(abi.encodeWithSelector(
            adapter.flashLoan.selector,address(this),address(token0),100,bytes("")
        ));
        require(!ok,"unauthorized requester");
    }

    function testRejectsUnregisteredAsset() external {
        (,,,UniswapV2FlashSwapAdapter adapter,)=_setup();
        UniV2TestToken other=new UniV2TestToken();
        (bool ok,)=address(adapter).call(abi.encodeWithSelector(
            adapter.flashLoan.selector,address(this),address(other),100,bytes("")
        ));
        require(!ok,"unregistered asset");
    }

    function testRejectsSpoofedCallback() external {
        (UniV2TestToken token0,,,UniswapV2FlashSwapAdapter adapter,)=_setup();
        (bool ok,)=address(adapter).call(abi.encodeWithSelector(
            adapter.uniswapV2Call.selector,address(adapter),100,0,
            abi.encode(address(this),address(token0),100,bytes(""))
        ));
        require(!ok,"spoof callback");
    }

    function testRejectsFalseReceiverCallback() external {
        (UniV2TestToken token0,,,,UniV2TestReceiver receiver)=_setup();
        receiver.setAccept(false);
        (bool ok,)=address(receiver).call(abi.encodeWithSelector(
            receiver.requestLoan.selector,address(token0),100,bytes("")
        ));
        require(!ok,"false callback");
    }

    function testRejectsReceiverRebindingAndPairRebinding() external {
        (UniV2TestToken token0,,UniV2TestPair pair,UniswapV2FlashSwapAdapter adapter,)=_setup();
        (bool receiverOk,)=address(adapter).call(abi.encodeWithSelector(adapter.setReceiver.selector,address(0xBEEF)));
        require(!receiverOk,"receiver rebinding");
        (bool pairOk,)=address(adapter).call(abi.encodeWithSelector(adapter.setPair.selector,address(token0),address(pair)));
        require(!pairOk,"pair rebinding");
    }
}
