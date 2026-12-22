// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "../src/V2ArbitrageReceiver.sol";

contract V2TestToken is IERC20Flashloan {
    mapping(address => uint256) public override balanceOf;
    mapping(address => mapping(address => uint256)) public override allowance;

    function mint(address to,uint256 amount) external { balanceOf[to]+=amount; }
    function approve(address spender,uint256 amount) external override returns(bool) {
        allowance[msg.sender][spender]=amount; return true;
    }
    function transfer(address to,uint256 amount) external returns(bool) {
        require(balanceOf[msg.sender]>=amount,"balance");
        balanceOf[msg.sender]-=amount; balanceOf[to]+=amount; return true;
    }
    function transferFrom(address from,address to,uint256 amount) external returns(bool) {
        uint256 allowed=allowance[from][msg.sender];
        require(allowed>=amount && balanceOf[from]>=amount,"transferFrom");
        allowance[from][msg.sender]=allowed-amount;
        balanceOf[from]-=amount; balanceOf[to]+=amount; return true;
    }
}

contract V2TestProvider is IFlashloanProviderAdapter {
    uint256 public premium;
    constructor(uint256 premium_) { premium=premium_; }
    function flashLoan(address receiver,address asset,uint256 amount,bytes calldata data) external override {
        require(msg.sender==receiver,"receiver only");
        V2TestToken(asset).mint(receiver,amount);
        require(IFlashloanReceiverCallback(receiver).onFlashloan(receiver,asset,amount,premium,data),"callback");
        require(V2TestToken(asset).allowance(receiver,address(this))==amount+premium,"repayment approval");
        require(V2TestToken(asset).transferFrom(receiver,address(this),amount+premium),"repayment");
    }
}

contract V2TestRouter is IV2ExactInputRouter {
    uint256 public immutable numerator;
    uint256 public immutable denominator;
    constructor(uint256 numerator_,uint256 denominator_) {
        numerator=numerator_; denominator=denominator_;
    }
    function swapExactTokensForTokens(
        uint256 amountIn,uint256 amountOutMin,address[] calldata path,address to,uint256
    ) external override returns(uint256[] memory amounts) {
        require(path.length>=2,"path");
        require(V2TestToken(path[0]).transferFrom(msg.sender,address(this),amountIn),"input");
        uint256 amountOut=amountIn*numerator/denominator;
        require(amountOut>=amountOutMin,"slippage");
        V2TestToken(path[path.length-1]).mint(to,amountOut);
        amounts=new uint256[](path.length);
        amounts[0]=amountIn;
        amounts[path.length-1]=amountOut;
    }
}

contract V2ArbitrageReceiverTest {
    function _setup() internal returns(
        V2TestToken tokenA,V2TestToken tokenB,V2TestProvider provider,
        V2TestRouter routerAB,V2TestRouter routerBA,V2ArbitrageReceiver receiver
    ) {
        tokenA=new V2TestToken();
        tokenB=new V2TestToken();
        provider=new V2TestProvider(5);
        routerAB=new V2TestRouter(110,100);
        routerBA=new V2TestRouter(110,100);
        receiver=new V2ArbitrageReceiver(address(provider),address(this));
        receiver.setAssetPolicy(address(tokenA),true,1_000);
        receiver.setPremiumCap(address(tokenA),10);
        receiver.setStrategyTokenPolicy(address(tokenA),true);
        receiver.setStrategyTokenPolicy(address(tokenB),true);
        receiver.setRouterPolicy(address(routerAB),true);
        receiver.setRouterPolicy(address(routerBA),true);
    }

    function _strategy(
        V2ArbitrageReceiver receiver,V2TestToken tokenA,V2TestToken tokenB,
        V2TestRouter routerAB,V2TestRouter routerBA,uint256 deadline,
        uint256 firstMin,uint256 secondMin
    ) internal view returns(bytes memory) {
        V2ArbitrageReceiver.SwapStep[] memory steps=new V2ArbitrageReceiver.SwapStep[](2);
        address[] memory pathAB=new address[](2);
        pathAB[0]=address(tokenA); pathAB[1]=address(tokenB);
        address[] memory pathBA=new address[](2);
        pathBA[0]=address(tokenB); pathBA[1]=address(tokenA);
        steps[0]=V2ArbitrageReceiver.SwapStep(address(routerAB),pathAB,firstMin);
        steps[1]=V2ArbitrageReceiver.SwapStep(address(routerBA),pathBA,secondMin);
        return abi.encode(V2ArbitrageReceiver.StrategyData(deadline,steps));
    }

    function testExecutesAllowlistedTwoRouterArbitrageAndRepays() external {
        (V2TestToken tokenA,V2TestToken tokenB,V2TestProvider provider,
         V2TestRouter routerAB,V2TestRouter routerBA,V2ArbitrageReceiver receiver)=_setup();
        bytes memory data=_strategy(receiver,tokenA,tokenB,routerAB,routerBA,block.timestamp+60,110,121);
        receiver.requestFlashloan(address(tokenA),100,data);
        require(tokenA.balanceOf(address(provider))==105,"provider not repaid");
        require(tokenA.balanceOf(address(receiver))==16,"profit mismatch");
        require(tokenA.allowance(address(receiver),address(routerAB))==0,"router A allowance");
        require(tokenB.allowance(address(receiver),address(routerBA))==0,"router B allowance");
        require(tokenA.allowance(address(receiver),address(provider))==0,"provider allowance");
    }

    function testRejectsRouterOutsideAllowlist() external {
        (V2TestToken tokenA,V2TestToken tokenB,V2TestProvider,
         V2TestRouter routerAB,V2TestRouter routerBA,V2ArbitrageReceiver receiver)=_setup();
        receiver.setRouterPolicy(address(routerBA),false);
        bytes memory data=_strategy(receiver,tokenA,tokenB,routerAB,routerBA,block.timestamp+60,110,121);
        (bool ok,)=address(receiver).call(abi.encodeCall(receiver.requestFlashloan,(address(tokenA),100,data)));
        require(!ok,"unapproved router accepted");
    }

    function testRejectsStaleDeadline() external {
        (V2TestToken tokenA,V2TestToken tokenB,V2TestProvider,
         V2TestRouter routerAB,V2TestRouter routerBA,V2ArbitrageReceiver receiver)=_setup();
        bytes memory data=_strategy(receiver,tokenA,tokenB,routerAB,routerBA,block.timestamp-1,110,121);
        (bool ok,)=address(receiver).call(abi.encodeCall(receiver.requestFlashloan,(address(tokenA),100,data)));
        require(!ok,"stale strategy accepted");
    }

    function testRejectsInsufficientSecondHopOutput() external {
        (V2TestToken tokenA,V2TestToken tokenB,V2TestProvider,
         V2TestRouter routerAB,V2TestRouter routerBA,V2ArbitrageReceiver receiver)=_setup();
        bytes memory data=_strategy(receiver,tokenA,tokenB,routerAB,routerBA,block.timestamp+60,110,122);
        (bool ok,)=address(receiver).call(abi.encodeCall(receiver.requestFlashloan,(address(tokenA),100,data)));
        require(!ok,"insufficient output accepted");
    }

    function testRejectsRouteThatDoesNotReturnBorrowedAsset() external {
        (V2TestToken tokenA,V2TestToken tokenB,V2TestProvider,
         V2TestRouter routerAB,,V2ArbitrageReceiver receiver)=_setup();
        V2ArbitrageReceiver.SwapStep[] memory steps=new V2ArbitrageReceiver.SwapStep[](2);
        address[] memory pathAB=new address[](2); pathAB[0]=address(tokenA); pathAB[1]=address(tokenB);
        steps[0]=V2ArbitrageReceiver.SwapStep(address(routerAB),pathAB,110);
        steps[1]=V2ArbitrageReceiver.SwapStep(address(routerAB),pathAB,121);
        bytes memory data=abi.encode(V2ArbitrageReceiver.StrategyData(block.timestamp+60,steps));
        (bool ok,)=address(receiver).call(abi.encodeCall(receiver.requestFlashloan,(address(tokenA),100,data)));
        require(!ok,"open route accepted");
    }
}
