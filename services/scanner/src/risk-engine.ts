import type { ChainId, DataProvenance } from "../../../packages/domain/src/index.js";
import type { ArbitrageQuote } from "./profit-engine.js";

export interface RiskPolicy {
  version:string;
  allowedChainIds:readonly ChainId[];
  minimumNetProfit:bigint;
  maximumInputAmount:bigint;
  maximumGasCost:bigint;
  maximumSlippageBps:number;
  maximumDataAgeMs:number;
  maximumHops:number;
}
export interface RiskAssessment {
  approved:boolean;
  reasonCodes:readonly string[];
  policyVersion:string;
  evaluatedAt:number;
}
/** Fail-closed policy gate. It does not submit transactions or replace simulation. */
export function assessArbitrageRisk(args:{
 quote:ArbitrageQuote; provenance:readonly DataProvenance[]; policy:RiskPolicy; now?:number;
}):RiskAssessment{
 const now=args.now??Date.now(),p=args.policy,q=args.quote,reasons:string[]=[];
 if(!p.version.trim())reasons.push("POLICY_VERSION_MISSING");
 if(p.minimumNetProfit<0n||p.maximumInputAmount<=0n||p.maximumGasCost<0n)reasons.push("INVALID_FINANCIAL_POLICY");
 if(!Number.isInteger(p.maximumHops)||p.maximumHops<2||p.maximumHops>6)reasons.push("INVALID_HOP_POLICY");
 if(!Number.isSafeInteger(now)||now<=0)reasons.push("INVALID_EVALUATION_TIME");
 if(!p.allowedChainIds.includes(q.chainId))reasons.push("CHAIN_NOT_ALLOWED");
 if(q.netProfit<p.minimumNetProfit)reasons.push("NET_PROFIT_BELOW_MINIMUM");
 if(q.amountIn>p.maximumInputAmount)reasons.push("INPUT_AMOUNT_LIMIT_EXCEEDED");
 if(q.gasCost>p.maximumGasCost)reasons.push("GAS_COST_LIMIT_EXCEEDED");
 if(q.hops.length>p.maximumHops)reasons.push("HOP_LIMIT_EXCEEDED");
 if(!Number.isInteger(p.maximumSlippageBps)||p.maximumSlippageBps<0||p.maximumSlippageBps>10_000)reasons.push("INVALID_SLIPPAGE_POLICY");
 else if(q.amountOut>0n&&q.slippageAllowance*10_000n>q.amountOut*BigInt(p.maximumSlippageBps))reasons.push("SLIPPAGE_LIMIT_EXCEEDED");
 if(!Number.isSafeInteger(p.maximumDataAgeMs)||p.maximumDataAgeMs<0)reasons.push("INVALID_FRESHNESS_POLICY");
 if(!Number.isSafeInteger(q.calculatedAt)||q.calculatedAt<=0||q.calculatedAt>now)reasons.push("INVALID_QUOTE_TIME");
 if(args.provenance.length===0)reasons.push("PROVENANCE_MISSING");
 for(const item of args.provenance){
  if(item.mode!=="live")reasons.push("NON_LIVE_DATA");
  const validHash=typeof item.blockHash==="string"&&/^0x[0-9a-fA-F]{64}$/.test(item.blockHash);
  if(item.chainId!==q.chainId||item.blockNumber!==q.blockNumber||!validHash||item.blockHash.toLowerCase()!==q.blockHash.toLowerCase())reasons.push("PROVENANCE_BLOCK_MISMATCH");
  if(!item.source||!validHash||!Number.isSafeInteger(item.retrievedAt)||!Number.isSafeInteger(item.observedAt)||item.observedAt>item.retrievedAt||item.retrievedAt>now)reasons.push("INVALID_PROVENANCE");
  else if(Number.isSafeInteger(p.maximumDataAgeMs)&&p.maximumDataAgeMs>=0&&now-item.retrievedAt>p.maximumDataAgeMs)reasons.push("STALE_DATA");
 }
 return {approved:reasons.length===0,reasonCodes:[...new Set(reasons)],policyVersion:p.version,evaluatedAt:now};
}
