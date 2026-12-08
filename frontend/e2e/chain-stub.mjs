/**
 * Minimal EVM JSON-RPC stub for the browser E2E in CI: a testnet where the test wallet is empty.
 *
 *   node e2e/chain-stub.mjs [--port 8545]
 *   RPC_URLS_ETHEREUM_SEPOLIA=http://127.0.0.1:8545/11155111   (the chain id is the path)
 *
 * It answers only the read calls the E2E flow makes: every balance is zero, every log query is empty,
 * and it refuses eth_sendRawTransaction, so nothing can look broadcast or confirmed. Methods it
 * doesn't know return a JSON-RPC error, so a new dependency on the chain fails loudly instead of
 * reading a made-up value. Local runs can point the backend at real public testnet RPCs instead.
 */
import http from "node:http";

const i = process.argv.indexOf("--port");
const PORT = i > -1 ? Number(process.argv[i + 1]) : 8545;
const hex = (n) => `0x${BigInt(n).toString(16)}`;
const ZERO32 = `0x${"0".repeat(64)}`;
const started = Date.now();

function result(chainId, method, params) {
  const block = 7_000_000 + Math.floor((Date.now() - started) / 12_000);
  switch (method) {
    case "eth_chainId":
      return hex(chainId);
    case "net_version":
      return String(chainId);
    case "eth_blockNumber":
      return hex(block);
    case "eth_getBlockByNumber": {
      const n = /^0x/.test(params?.[0]) ? BigInt(params[0]) : BigInt(block);
      return { number: hex(n), hash: `0x${n.toString(16).padStart(64, "0")}`, parentHash: ZERO32, timestamp: hex(Math.floor(Date.now() / 1000)), baseFeePerGas: hex(1_000_000_000), gasLimit: hex(30_000_000), gasUsed: "0x0", transactions: [] };
    }
    case "eth_getBalance":
    case "eth_getTransactionCount":
      return "0x0";
    case "eth_call":
      return ZERO32;
    case "eth_getCode":
      return "0x";
    case "eth_getLogs":
      return [];
    case "eth_gasPrice":
      return hex(1_500_000_000);
    case "eth_maxPriorityFeePerGas":
      return hex(500_000_000);
    case "eth_estimateGas":
      return hex(21_000);
    case "eth_feeHistory": {
      const count = Number(params?.[0] ?? 1);
      return { oldestBlock: hex(block - count + 1), baseFeePerGas: Array(count + 1).fill(hex(1_000_000_000)), gasUsedRatio: Array(count).fill(0.5), reward: (params?.[2] ?? []).length ? Array(count).fill(params[2].map(() => hex(500_000_000))) : undefined };
    }
    case "eth_getTransactionReceipt":
    case "eth_getTransactionByHash":
      return null;
    default:
      throw Object.assign(new Error(`chain-stub: ${method} is not supported`), { code: -32601 });
  }
}

function answer(chainId, msg) {
  try {
    return { jsonrpc: "2.0", id: msg.id, result: result(chainId, msg.method, msg.params) };
  } catch (e) {
    return { jsonrpc: "2.0", id: msg.id, error: { code: e.code ?? -32603, message: e.message } };
  }
}

http
  .createServer((req, res) => {
    const chainId = Number(req.url.split("/")[1]);
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      if (!Number.isInteger(chainId) || chainId <= 0) {
        res.writeHead(404).end();
        return;
      }
      let out;
      try {
        const msg = JSON.parse(body);
        out = Array.isArray(msg) ? msg.map((m) => answer(chainId, m)) : answer(chainId, msg);
      } catch {
        out = { jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } };
      }
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(out));
    });
  })
  .listen(PORT, "127.0.0.1", () => console.log(`chain-stub listening on http://127.0.0.1:${PORT}/<chainId>`));
