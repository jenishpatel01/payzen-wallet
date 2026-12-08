/**
 * Minimal EVM JSON-RPC stand-in for load tests, so they never send traffic to public testnet
 * providers. One server answers for every chain: the chain id is the first path segment
 * (http://fake-rpc:8545/11155111). Read-only methods only; it can't accept transactions.
 *
 *   node ops/load/fake-rpc.mjs            # PORT=8545, LATENCY_MS=120, JITTER_MS=60
 *
 * LATENCY_MS (+ uniform jitter) is added to every request to stand in for a hosted provider's
 * round trip. Balances are fixed at 1 native unit; token calls answer zero.
 */
import http from "node:http";

const PORT = Number(process.env.PORT ?? 8545);
const LATENCY = Number(process.env.LATENCY_MS ?? 120);
const JITTER = Number(process.env.JITTER_MS ?? 60);
const started = Date.now();
const hex = (n) => `0x${BigInt(n).toString(16)}`;
let served = 0;

function answer(chainId, { method, id }) {
  const block = 5_000_000 + Math.floor((Date.now() - started) / 2000);
  switch (method) {
    case "eth_chainId":
      return { jsonrpc: "2.0", id, result: hex(chainId) };
    case "net_version":
      return { jsonrpc: "2.0", id, result: String(chainId) };
    case "eth_blockNumber":
      return { jsonrpc: "2.0", id, result: hex(block) };
    case "eth_getBalance":
      return { jsonrpc: "2.0", id, result: hex(10n ** 18n) };
    case "eth_call":
      return { jsonrpc: "2.0", id, result: `0x${"0".repeat(64)}` };
    case "eth_gasPrice":
    case "eth_maxPriorityFeePerGas":
      return { jsonrpc: "2.0", id, result: hex(1_000_000_000) };
    default:
      return { jsonrpc: "2.0", id, error: { code: -32601, message: `fake-rpc: ${method} not supported` } };
  }
}

http
  .createServer((req, res) => {
    const chainId = Number(req.url.split("/")[1]);
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const delay = LATENCY + Math.random() * JITTER;
      setTimeout(() => {
        served++;
        let out;
        try {
          const msg = JSON.parse(body);
          out = Array.isArray(msg) ? msg.map((m) => answer(chainId, m)) : answer(chainId, msg);
        } catch {
          out = { jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } };
        }
        res.writeHead(Number.isFinite(chainId) && chainId > 0 ? 200 : 404, { "content-type": "application/json" });
        res.end(JSON.stringify(out));
      }, delay);
    });
  })
  .listen(PORT, () => console.log(`fake-rpc on :${PORT}, latency ${LATENCY}+${JITTER} ms`));

setInterval(() => console.log(`fake-rpc served ${served}`), 30_000).unref();
