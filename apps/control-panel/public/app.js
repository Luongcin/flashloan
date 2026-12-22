const $=s=>document.querySelector(s);const chains=[["ethereum","Ethereum Mainnet",1],["arbitrum","Arbitrum One",42161],["base","Base",8453],["bnb","BNB Chain",56],["polygon","Polygon",137],["optimism","Optimism",10],["avalanche","Avalanche C-Chain",43114]];let state=null;
async function api(path,data){const r=await fetch(path,{method:data?"POST":"GET",headers:data?{"content-type":"application/json"}:{},body:data?JSON.stringify(data):undefined,cache:"no-store"});const j=await r.json();if(!r.ok)throw new Error(j.error||"Request failed");return j}
function showApp(){ $("#login").classList.add("hidden");$("#app").classList.remove("hidden");refresh()}
function message(el,text,error=false){el.textContent=text;el.classList.toggle("error",error)}
$("#login-form").addEventListener("submit",async e=>{e.preventDefault();try{await api("/api/login",{password:$("#password").value});$("#password").value="";showApp()}catch(err){message($("#login-error"),err.message,true)}});
$("#logout").addEventListener("click",async()=>{await api("/api/logout",{});$("#app").classList.add("hidden");$("#login").classList.remove("hidden")});
async function refresh(){try{state=await api("/api/status");$("#metric-networks").innerHTML=chains.filter(c=>state.networks.find(n=>n.id===c[0])?.configured).length+' <small>/ 7</small>';renderNetworks();renderChains();renderProviders()}catch(e){if(e.message.includes("Phiên")){$("#app").classList.add("hidden");$("#login").classList.remove("hidden")}}}
function renderNetworks(){const root=$("#network-list");root.innerHTML="";for(const c of chains){const n=state.networks.find(x=>x.id===c[0]);const row=document.createElement("div");row.className="network-row";const left=document.createElement("div");const b=document.createElement("b");b.textContent=c[1];const sm=document.createElement("small");sm.textContent="Chain ID "+c[2];left.append(b,sm);const right=document.createElement("div");const st=document.createElement("span");st.className="network-state "+(n.configured?"ready":"");st.textContent=n.configured?"● ĐÃ LƯU":"○ CHƯA CẤU HÌNH";right.append(st);if(n.configured){const btn=document.createElement("button");btn.className="remove";btn.textContent="Gỡ";btn.addEventListener("click",async()=>{if(confirm("Gỡ RPC đã lưu cho "+c[1]+"?")){await api("/api/rpc/remove",{network:c[0]});refresh()}});right.append(btn)}row.append(left,right);root.append(row)}}
function renderChains(){const root=$("#chain-cards");root.innerHTML="";for(const c of chains){const n=state.networks.find(x=>x.id===c[0]);const card=document.createElement("article");card.className="chain-card";const b=document.createElement("b");b.textContent=c[1];const sm=document.createElement("small");sm.textContent="CHAIN ID · "+c[2];const st=document.createElement("span");st.textContent=n.configured?"● RPC CONFIGURED":"○ RPC NOT CONFIGURED";card.append(b,sm,st);root.append(card)}}
async function testRpc(){const result=$("#rpc-result");const url=$("#rpc-url").value.trim();if(!url){message(result,"Hãy nhập RPC URL trước.",true);return}message(result,"Đang kiểm tra chain ID và block mới nhất…");try{const r=await api("/api/rpc/test",{network:$("#network").value,url});message(result,"Kết nối thành công · Chain ID "+r.chainId+" · Block "+r.blockNumber)}catch(e){message(result,e.message,true)}}
$("#test-rpc").addEventListener("click",testRpc);
$("#rpc-form").addEventListener("submit",async e=>{e.preventDefault();const result=$("#rpc-result");const url=$("#rpc-url").value.trim();if(!url){message(result,"Hãy nhập RPC URL trước.",true);return}message(result,"Đang xác minh và mã hóa cấu hình…");try{const r=await api("/api/rpc/save",{network:$("#network").value,url});$("#rpc-url").value="";message(result,r.message);await refresh()}catch(err){message(result,err.message,true)}});
$("#refresh").addEventListener("click",refresh);
document.querySelectorAll("[data-view]").forEach(a=>a.addEventListener("click",()=>{const id=a.dataset.view;document.querySelectorAll(".view").forEach(v=>v.classList.toggle("hidden",v.id!==id));document.querySelectorAll(".nav").forEach(n=>n.classList.toggle("active",n===a));$("#page-name").textContent=a.textContent.trim();}));
(async()=>{try{await api("/api/status");showApp()}catch{}})();

const providerCatalog=[
{id:"aave_v3",name:"Aave V3",kind:"Lending Pool",fee:"Phí premium đọc trực tiếp từ Pool",liquidity:"Reserve balance + reserve flags",callback:"executeOperation",adapter:"Adapter có trong repo · cần fork test",ready:"code"},
{id:"balancer_v2",name:"Balancer V2",kind:"Vault flash loan",fee:"Đọc flash-loan fee của Vault",liquidity:"Vault token balance",callback:"receiveFlashLoan",adapter:"Adapter Balancer V2 đã thêm · mock CI đạt; chờ fork test",ready:"pending"},
{id:"balancer_v3",name:"Balancer V3",kind:"Vault unlock / settle",fee:"Miễn phí theo thiết kế; vẫn phải đọc deployment",liquidity:"Vault token balance + settlement",callback:"unlock callback / sendTo / settle",adapter:"Adapter Balancer V3 unlock/settle đã thêm · mock CI đạt; chờ fork test",ready:"pending"},
{id:"morpho_blue",name:"Morpho Blue",kind:"Flash loan",fee:"0 theo thiết kế giao thức",liquidity:"Số dư token thực của Morpho",callback:"onMorphoFlashLoan",adapter:"Adapter Morpho đã thêm · mock CI; chờ fork test",ready:"pending"},
{id:"spark_lend",name:"SparkLend",kind:"Lending Pool",fee:"Phí premium governance đọc on-chain",liquidity:"Reserve balance + flashLoanEnabled",callback:"executeOperation",adapter:"Adapter SparkLend riêng đã thêm · mock CI đạt; chờ fork test",ready:"pending"},
{id:"uniswap_v2_flash_swap",name:"Uniswap V2 Flash Swap",kind:"AMM pair flash swap",fee:"Công thức invariant; same-token ~0,3009%",liquidity:"Pair reserves và token pair",callback:"uniswapV2Call",adapter:"Adapter Pair callback đã thêm · mock CI đạt; same-token only; chờ fork test",ready:"pending"},
{id:"maker_dss_flash",name:"Maker DssFlash",kind:"DAI flash mint",fee:"Gọi flashFee(token, amount) từ DssFlash",liquidity:"DAI-only; gọi maxFlashLoan(DAI) và kiểm tra trạng thái module",callback:"ERC-3156 onFlashLoan",adapter:"Địa chỉ MCD_FLASH Ethereum đã có; ERC-3156 adapter kiểm tra DAI + Vat.live + phí/capacity; chờ fork test",ready:"pending"},
{id:"erc3156_generic",name:"ERC-3156 lenders",kind:"Chuẩn interface · lender cụ thể",fee:"Gọi flashFee(token, amount)",liquidity:"Gọi maxFlashLoan(token)",callback:"onFlashLoan + magic value",adapter:"Adapter ERC-3156 đã thêm · mock CI đạt; từng lender cần địa chỉ/fork test riêng",ready:"pending"}
];
function renderProviders(){
 if(!state)return;
 const selection=state.providerSelection||{mode:"auto",selectedIds:providerCatalog.map(p=>p.id)};
 const selected=new Set(selection.selectedIds||providerCatalog.map(p=>p.id));
 const mode=selection.mode||"auto";
 document.querySelectorAll('input[name="provider-mode"]').forEach(r=>r.checked=r.value===mode);
 const chain=$("#provider-chain")?.value||"all";
 const root=$("#provider-cards");if(!root)return;root.innerHTML="";
 const visible=providerCatalog;
 for(const p of visible){
  const card=document.createElement("article");card.className="provider-card";
  const top=document.createElement("div");top.className="provider-card-top";
  const identity=document.createElement("div");const h=document.createElement("h2");h.textContent=p.name;
  const kind=document.createElement("span");kind.className="provider-kind";kind.textContent=p.kind;identity.append(h,kind);
  const label=document.createElement("label");label.className="provider-toggle";
  const input=document.createElement("input");input.type="checkbox";input.checked=selected.has(p.id);input.dataset.provider=p.id;input.setAttribute("aria-label","Cho phép "+p.name);
  input.addEventListener("change",()=>{const ids=new Set((state.providerSelection?.selectedIds)||providerCatalog.map(x=>x.id));if(input.checked)ids.add(p.id);else ids.delete(p.id);state.providerSelection={mode:document.querySelector('input[name="provider-mode"]:checked')?.value||mode,selectedIds:[...ids]};renderProviderSummary()});
  const txt=document.createElement("span");txt.textContent="Cho phép xét";label.append(input,txt);top.append(identity,label);
  const fee=document.createElement("p");fee.innerHTML="<b>Phí:</b> ";fee.append(document.createTextNode(p.fee));
  const liq=document.createElement("p");liq.innerHTML="<b>Thanh khoản:</b> ";liq.append(document.createTextNode(p.liquidity));
  const cb=document.createElement("p");cb.innerHTML="<b>Callback:</b> ";cb.append(document.createTextNode(p.callback));
  const status=document.createElement("div");status.className="provider-status "+(p.ready==="code"?"present":p.ready==="pending"?"pending":"missing");status.textContent=p.adapter;
  const chainNote=document.createElement("small");chainNote.className="provider-chain-note";chainNote.textContent=chain==="all"?"Deployment theo từng chain chưa được xác minh.":"Chain ID "+chain+": chưa xác minh địa chỉ và thanh khoản live.";
  card.append(top,fee,liq,cb,status,chainNote);root.append(card);
 }
 renderProviderSummary();
}
function renderProviderSummary(){
 const ids=[...document.querySelectorAll("[data-provider]")].filter(x=>x.checked).map(x=>x.dataset.provider);
 $("#provider-selected-count").textContent=String(ids.length);
}
document.querySelectorAll('input[name="provider-mode"]').forEach(r=>r.addEventListener("change",()=>{if(state){state.providerSelection={mode:r.value,selectedIds:[...document.querySelectorAll("[data-provider]")].filter(x=>x.checked).map(x=>x.dataset.provider)};}}));
$("#provider-chain")?.addEventListener("change",renderProviders);
$("#save-provider-selection")?.addEventListener("click",async()=>{
 const mode=document.querySelector('input[name="provider-mode"]:checked')?.value||"auto";
 const selectedIds=[...document.querySelectorAll("[data-provider]")].filter(x=>x.checked).map(x=>x.dataset.provider);
 const out=$("#provider-save-status");message(out,"Đang lưu lựa chọn…");
 try{const result=await api("/api/providers/selection",{mode,selectedIds});state.providerSelection=result.providerSelection;message(out,result.message)}catch(e){message(out,e.message,true)}
});
