import test from "node:test";
import assert from "node:assert/strict";
import { assessProviderRouterCompatibility, PROVIDER_CALLBACK_FAMILIES } from "../dist/services/scanner/src/provider-router-compatibility.js";

const A="0x0000000000000000000000000000000000000001";
const P="0x0000000000000000000000000000000000000011";
const R="0x0000000000000000000000000000000000000022";
const H="0x"+"ab".repeat(32);
const quote={deploymentId:"aave-v3-1",chainId:1,protocol:"aave_v3",asset:A,amount:100n,blockNumber:100n,blockHash:H,liquidity:1000n,feeAmount:1n,feeModel:"pool_premium_bps",liquidityHolder:P,source:"pinned_block_eth_call",executionEligible:false};
const router={deploymentId:"router",chainId:1,router:R,factory:P,pool:P,token0:A,token1:R,blockNumber:100n,blockHash:H,routerHasCode:true,factoryHasCode:true,poolHasCode:true,routerFactoryMatches:true,factoryPairMatches:true,executionEligible:false};
const adapter={id:"aave-adapter-eth",protocol:"aave_v3",chainId:1,providerAddress:P,providerCallback:"aave_execute_operation",receiverCallback:"normalized_on_flashloan",implementationPath:"contracts/src/adapters/AaveV3ProviderAdapter.sol",status:"implemented_and_tested",executionEligible:false};
const request={protocol:"aave_v3",chainId:1,providerAddress:P,asset:A,amount:100n,quote,routerVerifications:[router],adapter};

test("does not claim compatibility when the repository has no concrete provider adapter",()=>{
 const result=assessProviderRouterCompatibility({...request,adapter:undefined});
 assert.equal(result.compatible,false);
 assert.ok(result.reasonCodes.includes("PROVIDER_ADAPTER_NOT_IMPLEMENTED"));
 assert.equal(result.providerCallback,"aave_execute_operation");
});
test("accepts only a matching tested callback adapter and same-block route evidence",()=>{
 const result=assessProviderRouterCompatibility(request);
 assert.equal(result.compatible,true);
 assert.deepEqual(result.reasonCodes,[]);
 assert.equal(result.executionEligible,false);
});
test("rejects provider/router block, chain, asset and amount mismatches",()=>{
 const cases=[
  {...request,routerVerifications:[{...router,blockHash:"0x"+"cd".repeat(32)}]},
  {...request,routerVerifications:[{...router,chainId:8453}]},
  {...request,asset:R},
  {...request,amount:101n},
 ];
 for(const item of cases) assert.equal(assessProviderRouterCompatibility(item).compatible,false);
});
test("rejects wrong adapter callback family, provider and untested status",()=>{
 assert.ok(assessProviderRouterCompatibility({...request,adapter:{...adapter,providerCallback:"erc3156_on_flash_loan"}}).reasonCodes.includes("ADAPTER_CALLBACK_FAMILY_MISMATCH"));
 assert.ok(assessProviderRouterCompatibility({...request,adapter:{...adapter,providerAddress:R}}).reasonCodes.includes("ADAPTER_PROVIDER_MISMATCH"));
 assert.ok(assessProviderRouterCompatibility({...request,adapter:{...adapter,status:"planned"}}).reasonCodes.includes("ADAPTER_NOT_IMPLEMENTED_AND_TESTED"));
});
test("records distinct real provider callback families rather than assuming one universal ABI",()=>{
 assert.equal(PROVIDER_CALLBACK_FAMILIES.aave_v3,"aave_execute_operation");
 assert.equal(PROVIDER_CALLBACK_FAMILIES.balancer_v2,"balancer_receive_flash_loan");
 assert.equal(PROVIDER_CALLBACK_FAMILIES.balancer_v3,"balancer_v3_unlock_callback");
 assert.equal(PROVIDER_CALLBACK_FAMILIES.morpho_blue,"morpho_on_flash_loan");
 assert.equal(PROVIDER_CALLBACK_FAMILIES.erc3156_generic,"erc3156_on_flash_loan");
 assert.equal(PROVIDER_CALLBACK_FAMILIES.uniswap_v2_flash_swap,"uniswap_v2_call");
});
