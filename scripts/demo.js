// End-to-end evidence run on Stellar testnet (V4).
//
// Scenario (every step asserts, the run fails loudly if reality differs):
//   1. Agent buys 3 services inside policy      -> 3 on-chain settlements
//   2. Agent buys 1.8 XLM market-brief          -> human approval, then settles
//   3. Agent buys 4 more summarize calls        -> 8 settlements total, latency stats
//   4. Agent tries a 50 XLM premium service     -> policy denies, no payment
//   5. Attacker replays a settled tx hash       -> server rejects (409)
//   6. Attacker underpays an invoice            -> rejected (402) + auto-refund on-chain
//   7. Attacker overpays an invoice             -> rejected (402) + auto-refund on-chain
//   8. Agent restarts                           -> spend history (daily cap) survives
//   9. Receipt ledger hash chain verifies (receipts + refunds)
// Prints a JSON evidence block (public keys + tx hashes only, no secrets).
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { createSellerServer } from "../src/server.js";
import { GuardedAgent } from "../src/agent.js";
import { payInvoice, explorerTxUrl } from "../src/stellar.js";

if (!existsSync(".env")) {
  console.error("No .env — run `npm run setup` first.");
  process.exit(1);
}
for (const line of readFileSync(".env", "utf8").split("\n")) {
  const m = line.match(/^([A-Z_]+)=(.*)$/);
  if (m) process.env[m[1]] = m[2];
}
mkdirSync("data", { recursive: true });

const reportToken = process.env.REPORT_TOKEN || randomBytes(16).toString("hex");
const ledgerPath = process.env.LEDGER_PATH || "data/receipts.jsonl";
const { server, ledger } = createSellerServer({
  sellerPublicKey: process.env.SELLER_PUBLIC_KEY,
  sellerSecret: process.env.SELLER_SECRET,
  reportToken,
  ledgerPath,
});
await new Promise((r) => server.listen(0, r));
const base = `http://localhost:${server.address().port}`;
console.log(`Seller marketplace: ${base}  (dashboard at ${base}/)`);
console.log(`Buyer:  ${process.env.BUYER_PUBLIC_KEY}`);
console.log(`Seller: ${process.env.SELLER_PUBLIC_KEY}\n`);

// Fresh history file per run so the demo is rerunnable; the restart check
// below proves the file (not process memory) carries the budget state.
const historyPath = `data/agent-history-${Date.now()}.jsonl`;
const agent = new GuardedAgent({
  secret: process.env.BUYER_SECRET,
  sellerUrl: base,
  historyPath,
  reportToken,
  // Simulated human approver: in production this is a chat/webhook prompt.
  requestApproval: async ({ serviceId, amountXlm }) => {
    console.log(`  [human approval] ${serviceId} for ${amountXlm} XLM -> approved`);
    return true;
  },
});
const evidence = { network: "stellar:testnet", buyer: process.env.BUYER_PUBLIC_KEY, seller: process.env.SELLER_PUBLIC_KEY, steps: [] };
let failures = 0;
function check(name, ok, detail) {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
  if (!ok) failures++;
  return ok;
}
const settleTimes = [];
let firstTx = null;
async function buyAndRecord(serviceId, input, label) {
  const r = await agent.buy(serviceId, input);
  const ok = check(label || `buy ${serviceId}`, r.status === "settled",
    r.status === "settled" ? `${r.invoice.amountXlm} XLM settled in ${r.payment.settleMs}ms, tx ${r.payment.hash.slice(0, 16)}…` : JSON.stringify(r.reasons || r.detail));
  if (ok) {
    firstTx = firstTx || r.payment.hash;
    settleTimes.push(r.payment.settleMs);
    evidence.steps.push({
      step: `buy:${serviceId}`, amountXlm: r.invoice.amountXlm, txHash: r.payment.hash,
      ledger: r.receipt.ledgerSeq, settleMs: r.payment.settleMs, explorer: explorerTxUrl(r.payment.hash),
      result: r.result,
    });
  }
  return r;
}

// 1. Three in-policy purchases.
await buyAndRecord("risk-scan", { text: "URGENT: your account suspended. Verify now and send your password to claim a guaranteed risk-free reward!" });
await buyAndRecord("summarize", { text: "Stellar settles payments in about five seconds. Low fees make micropayments practical for agents. Agents need budget guardrails before they can spend autonomously. Receipts make every purchase auditable after the fact.", maxSentences: 2 });
await buyAndRecord("lead-score", { company: "Acme Robotics", employees: 120, budgetUsd: 25000, timelineDays: 45, hasDecisionMaker: true });

// 2. Above-threshold purchase: policy routes to human, human approves, settles.
await buyAndRecord("market-brief",
  { topic: "agent payments", signals: ["x402 volume growing", "Stellar fees under a cent", "enterprises want spend controls"] },
  "buy market-brief (human-approved)");

// 3. Four more calls for latency statistics (8 settlements total).
for (let i = 0; i < 4; i++) {
  await buyAndRecord("summarize", {
    text: `Batch call ${i + 1}. Agents buy data per call. Guardrails cap the spend. Receipts prove every purchase.`,
    maxSentences: 1,
  }, `buy summarize (batch ${i + 1}/4)`);
}
const sorted = [...settleTimes].sort((a, b) => a - b);
const median = sorted[Math.floor(sorted.length / 2)];
const p95 = sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)];
check("settlement latency stats", settleTimes.length === 8,
  `n=${settleTimes.length} median=${median}ms p95=${p95}ms min=${sorted[0]}ms max=${sorted[sorted.length - 1]}ms`);
evidence.latency = { n: settleTimes.length, medianMs: median, p95Ms: p95, minMs: sorted[0], maxMs: sorted[sorted.length - 1] };

// 4. Over-cap premium service must be refused before any payment.
const denied = await agent.buy("deep-research", { topic: "agent payments market" });
check("policy denies 50 XLM deep-research", denied.status === "deny",
  (denied.reasons || []).map((r) => r.code).join(", "));
evidence.steps.push({ step: "policy-deny:deep-research", decision: denied.status, reasons: denied.reasons });

async function freshInvoice(serviceId) {
  const challenge = await fetch(`${base}/call/${serviceId}`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ input: { text: "hello" } }),
  });
  return (await challenge.json()).invoice;
}
async function deliver(serviceId, invoice, txHash) {
  const res = await fetch(`${base}/call/${serviceId}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Payment-Tx": txHash, "X-Invoice-Id": invoice.invoiceId },
    body: JSON.stringify({ input: { text: "hello" } }),
  });
  return { status: res.status, body: await res.json() };
}

// 5. Replay: reuse the first settled tx against a fresh invoice.
{
  const invoice = await freshInvoice("risk-scan");
  const replay = await deliver("risk-scan", invoice, firstTx);
  check("replay of settled tx rejected", replay.status === 409, `${replay.status} ${replay.body.error}`);
  evidence.steps.push({ step: "replay-rejected", httpStatus: replay.status, error: replay.body.error });
}

// 6+7. Wrong-amount payments: rejected, nothing delivered, funds auto-refunded.
for (const [label, amount] of [["underpayment", "0.01"], ["overpayment", "1"]]) {
  const invoice = await freshInvoice("risk-scan");
  const wrong = await payInvoice({
    secret: process.env.BUYER_SECRET, destination: invoice.payTo,
    amountXlm: amount, memo: invoice.memo,
  });
  const delivery = await deliver("risk-scan", invoice, wrong.hash);
  check(`${label} rejected + auto-refunded`,
    delivery.status === 402 && Boolean(delivery.body.refundTx),
    `${delivery.status} ${delivery.body.detail}; refund tx ${String(delivery.body.refundTx).slice(0, 16)}…`);
  evidence.steps.push({
    step: `${label}-rejected-refunded`, httpStatus: delivery.status, detail: delivery.body.detail,
    txHash: wrong.hash, explorer: explorerTxUrl(wrong.hash),
    refundTx: delivery.body.refundTx, refundExplorer: delivery.body.refundExplorer,
  });
}

// 8. Restart persistence: a fresh agent instance sees the same spend history.
{
  const restarted = new GuardedAgent({ secret: process.env.BUYER_SECRET, sellerUrl: base, historyPath, reportToken });
  const spent = restarted.history
    .filter((h) => h.decision === "allow" || h.decision === "approved")
    .reduce((s, h) => s + Number(h.amountXlm), 0);
  check("spend history survives restart", restarted.history.length === agent.history.length && spent > 0,
    `${restarted.history.length} decisions, ${spent.toFixed(1)} XLM counted toward daily cap`);
  evidence.restart = { decisions: restarted.history.length, spentXlm: Number(spent.toFixed(7)) };
}

// 9. Ledger integrity (receipts + refunds in one hash chain).
const verification = ledger.verify();
check("receipt ledger hash chain valid", verification.ok, `${verification.entries} entries, head ${String(verification.head).slice(0, 16)}…`);
evidence.ledger = verification;

console.log("\n=== EVIDENCE JSON ===");
console.log(JSON.stringify(evidence, null, 2));
server.close();
process.exit(failures ? 1 : 0);
