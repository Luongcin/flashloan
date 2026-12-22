import http from "node:http";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } from "node:crypto";
import { dirname, resolve, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { lookup } from "node:dns/promises";

const root = dirname(fileURLToPath(import.meta.url));
const publicDir = resolve(root, "public");
const dataFile = resolve(root, "../../data/control-panel.enc.json");
const host = process.env.CONTROL_PANEL_HOST || "127.0.0.1";
const port = Number(process.env.CONTROL_PANEL_PORT || 4173);\nconst secureCookie = process.env.NODE_ENV === "production" ? "; Secure" : "";
const password = process.env.CONTROL_PANEL_PASSWORD || "";
const encryptionKey = process.env.CONTROL_PANEL_ENCRYPTION_KEY || "";\nconst scannerControlToken = process.env.SCANNER_CONTROL_TOKEN || "";
const sessions = new Map();\nconst loginAttempts = new Map();
const chains = { ethereum: 1, arbitrum: 42161, base: 8453, bnb: 56, polygon: 137, optimism: 10, avalanche: 43114 };
const providerIds = ["aave_v3", "balancer_v2", "balancer_v3", "morpho_blue", "spark_lend", "uniswap_v2_flash_swap", "maker_dss_flash", "erc3156_generic"];
const defaultProviderSelection = { mode: "auto", selectedIds: [...providerIds] };
const mime = { ".html":"text/html; charset=utf-8", ".css":"text/css; charset=utf-8", ".js":"text/javascript; charset=utf-8", ".svg":"image/svg+xml" };

if (password.length < 16) throw new Error("CONTROL_PANEL_PASSWORD must contain at least 16 characters.");
if (!/^[a-f0-9]{64}$/i.test(encryptionKey)) throw new Error("CONTROL_PANEL_ENCRYPTION_KEY must be 32 random bytes encoded as 64 hex characters.");

const key = Buffer.from(encryptionKey, "hex");
function encrypt(value) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return JSON.stringify({ v: 1, iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), data: data.toString("base64") });
}
function decrypt(raw) {
  const box = JSON.parse(raw);
  if (box.v !== 1) throw new Error("Unsupported encrypted configuration version.");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(box.iv, "base64"));
  decipher.setAuthTag(Buffer.from(box.tag, "base64"));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(box.data, "base64")), decipher.final()]).toString("utf8"));
}
async function loadConfig() {
  try { return decrypt(await readFile(dataFile, "utf8")); }
  catch (error) { if (error.code === "ENOENT") return { rpc: {}, providerSelection: { ...defaultProviderSelection } }; throw error; }
}
async function saveConfig(config) {
  await mkdir(dirname(dataFile), { recursive: true });
  await writeFile(dataFile, encrypt(config), { mode: 0o600 });
}
function send(res, status, body, headers = {}) {
  res.writeHead(status, { "content-type":"application/json; charset=utf-8", "cache-control":"no-store", "x-content-type-options":"nosniff", ...headers });
  res.end(JSON.stringify(body));
}
async function body(req) {
  let raw = "";
  for await (const chunk of req) { raw += chunk; if (raw.length > 12000) throw new Error("Request too large."); }
  return raw ? JSON.parse(raw) : {};
}
function session(req) {
  const cookie = (req.headers.cookie || "").split(";").map(x=>x.trim()).find(x=>x.startsWith("fl_session="));
  return cookie ? sessions.get(cookie.slice("fl_session=".length)) : null;
}
function secureEqual(a,b) {
  const x=Buffer.from(String(a)); const y=Buffer.from(String(b));
  return x.length===y.length && timingSafeEqual(x,y);
}
async function rpc(url, method, params=[]) {
  const parsed = new URL(url);
  if (!["https:", "http:"].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error("RPC URL must be HTTP(S) and must not contain embedded credentials.");
  const controller = new AbortController();
  const timeout = setTimeout(()=>controller.abort(), 10000);
  try {
    const response = await fetch(url, { method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify({jsonrpc:"2.0",id:1,method,params}), signal:controller.signal });
    if (!response.ok) throw new Error("RPC returned HTTP " + response.status);
    const result = await response.json();
    if (result.error) throw new Error(result.error.message || "RPC error");
    return result.result;
  } finally { clearTimeout(timeout); }
}
const server = http.createServer(async (req,res)=>{
  try {
    const url = new URL(req.url, "http://" + req.headers.host);
    if (req.method === "POST" && url.pathname === "/api/login") {
      const input = await body(req);
      if (!secureEqual(input.password || "", password)) return send(res,401,{error:"Mật khẩu không chính xác."});
      const token = randomBytes(32).toString("hex");
      sessions.set(token, Date.now()+8*60*60*1000);
      return send(res,200,{ok:true},{ "set-cookie":`fl_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800${secureCookie}` });
    }
    if (req.method === "POST" && url.pathname === "/api/logout") {
      const token=(req.headers.cookie||"").match(/(?:^|; )fl_session=([^;]+)/)?.[1];
      if(token) sessions.delete(token);
      return send(res,200,{ok:true},{ "set-cookie":"fl_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secureCookie}" });
    }
    if (req.method === "GET" && url.pathname === "/internal/providers/selection") {
      if (scannerControlToken.length < 32) return send(res,503,{error:"Scanner control token is not configured."});
      const authorization = req.headers.authorization || "";
      const supplied = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
      if (!secureEqual(supplied, scannerControlToken)) return send(res,401,{error:"Unauthorized scanner service."});
      const config = await loadConfig();
      const selection = config.providerSelection || defaultProviderSelection;
      return send(res,200,{mode:selection.mode,selectedIds:selection.selectedIds});
    }
    const expiry=session(req);
    if (!expiry || expiry < Date.now()) return send(res,401,{error:"Phiên đăng nhập hết hạn."});
    if (req.method === "GET" && url.pathname === "/api/status") {
      const config=await loadConfig();
      return send(res,200,{authenticated:true,networks:Object.entries(chains).map(([id,chainId])=>({id,chainId,configured:Boolean(config.rpc[id])})),providerSelection:config.providerSelection || defaultProviderSelection,providerCatalog:providerIds,executionEnabled:false,mode:"read-only"});
    }
    if (req.method === "POST" && url.pathname === "/api/providers/selection") {
      const input=await body(req);
      const mode=input.mode;
      const selectedIds=input.selectedIds;
      if (!["auto","manual"].includes(mode) || !Array.isArray(selectedIds) || selectedIds.length>providerIds.length) {
        return send(res,400,{error:"Cấu hình lựa chọn nhà cung cấp không hợp lệ."});
      }
      if (selectedIds.some(id=>typeof id!=="string" || !providerIds.includes(id)) || new Set(selectedIds).size!==selectedIds.length) {
        return send(res,400,{error:"Danh sách có giao thức không được hỗ trợ hoặc bị trùng."});
      }
      if (mode==="manual" && selectedIds.length===0) return send(res,400,{error:"Chế độ thủ công cần chọn ít nhất một nguồn."});
      const config=await loadConfig();
      config.providerSelection={mode,selectedIds};
      await saveConfig(config);
      return send(res,200,{ok:true,providerSelection:config.providerSelection,message:"Đã lưu lựa chọn nhà cung cấp an toàn."});
    }
    if (req.method === "POST" && url.pathname === "/api/rpc/test") {
      const input=await body(req); const chainId=chains[input.network]; if(!chainId) return send(res,400,{error:"Mạng không được hỗ trợ."});
      const endpoint=String(input.url||"").trim(); if(endpoint.length>2048) return send(res,400,{error:"RPC URL quá dài."});
      const actual=Number(BigInt(await rpc(endpoint,"eth_chainId")));
      if(actual!==chainId) return send(res,400,{error:`Sai chain ID: endpoint trả về ${actual}, cần ${chainId}.`});
      const block=BigInt(await rpc(endpoint,"eth_blockNumber"));
      return send(res,200,{ok:true,chainId,blockNumber:block.toString()});
    }
    if (req.method === "POST" && url.pathname === "/api/rpc/save") {
      const input=await body(req); const chainId=chains[input.network]; if(!chainId) return send(res,400,{error:"Mạng không được hỗ trợ."});
      const endpoint=String(input.url||"").trim(); if(endpoint.length>2048) return send(res,400,{error:"RPC URL không hợp lệ."});
      const actual=Number(BigInt(await rpc(endpoint,"eth_chainId")));
      if(actual!==chainId) return send(res,400,{error:`Không lưu: chain ID ${actual} không khớp ${chainId}.`});
      const config=await loadConfig(); config.rpc[input.network]=endpoint; await saveConfig(config);
      return send(res,200,{ok:true,message:"Đã mã hóa và lưu RPC ở phía máy chủ."});
    }
    if (req.method === "POST" && url.pathname === "/api/rpc/remove") {
      const input=await body(req); if(!chains[input.network]) return send(res,400,{error:"Mạng không được hỗ trợ."});
      const config=await loadConfig(); delete config.rpc[input.network]; await saveConfig(config);
      return send(res,200,{ok:true});
    }
    if (req.method === "GET" && url.pathname === "/") {
      const html=await readFile(resolve(publicDir,"index.html")); res.writeHead(200,{"content-type":"text/html; charset=utf-8","cache-control":"no-store","content-security-policy":"default-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"}); return res.end(html);
    }
    if (req.method === "GET" && ["/app.css","/app.js"].includes(url.pathname)) {
      const file=resolve(publicDir,url.pathname.slice(1)); const content=await readFile(file);
      res.writeHead(200,{"content-type":mime[extname(file)],"cache-control":"no-store","x-content-type-options":"nosniff"}); return res.end(content);
    }
    return send(res,404,{error:"Không tìm thấy."});
  } catch(error) { return send(res,400,{error:error.message||"Yêu cầu không hợp lệ."}); }
});
server.listen(port,host,()=>console.log(`Flashloan Control Panel listening on http://${host}:${port}`));
