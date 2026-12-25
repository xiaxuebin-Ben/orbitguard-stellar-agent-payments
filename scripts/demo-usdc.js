// USDC settlement evidence run on Stellar testnet (V5).
//
// The buyer holds only XLM. The invoice advertises two settlement options;
// the agent chooses USDC: a DEX path payment (pathPaymentStrictReceive)
// delivers exactly 0.05 USDC to the seller while the buyer spends XLM,
// capped by sendMax at the policy-approved 0.5 XLM budget. No captcha
// faucet, no USDC balance needed on the buyer side — the seller only needs
// a USDC trustline (created here if missing).
//
// Asserts: trustlines exist, a DEX route is quoted within budget, the call
// settles, the receipt is denominated in USDC, and the seller's USDC
// balance increases by exactly the invoice amount.
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { createSellerServer } from "../src/server.js";
import { GuardedAgent } from "../src/agent.js";
import {
  ensureUsdcTrustline, usdcBalance, quoteUsdcPath, explorerTxUrl, USDC_ISSUER,
} from "../src/stellar.js";

if (!existsSync(".env")) {
  console.error("No .env — run `npm run setup` first.");
  process.exit(1);
}
for (const line of readFileSync(".env", "utf8").split("\n")) {
  const m = line.match(/^([A-Z_]+)=(.*)$/);
  if (m) process.env[m[1]] = m[2];
}
mkdirSync("data", { recursive: true });

let failures = 0;
function check(name, ok, detail) {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
  if (!ok) failures++;
  return ok;
}

console.log(`USDC issuer (testnet): ${USDC_ISSUER}`);
const sellerTrust = await ensureUsdcTrustline(process.env.SELLER_SECRET);
check("seller USDC trustline", true, sellerTrust.created ? `created, tx ${sellerTrust.hash.slice(0, 16)}…` : "already existed");
const buyerTrust = await ensureUsdcTrustline(process.env.BUYER_SECRET);
check("buyer USDC trustline (for refunds)", true, buyerTrust.created ? `created, tx ${buyerTrust.hash.slice(0, 16)}…` : "already existed");

const quote = await quoteUsdcPath({
  sourcePublicKey: process.env.BUYER_PUBLIC_KEY, amountUsdc: "0.05",
});
check("DEX route quoted for 0.05 USDC", Boolean(quote),
  quote ? `send ~${quote.sendAmountXlm} XLM (budget cap 0.5 XLM)` : "no route — testnet liquidity missing");
if (!quote) process.exit(1);
check("quote within policy budget", Number(quote.sendAmountXlm) <= 0.5, `${quote.sendAmountXlm} <= 0.5 XLM`);

const reportToken = process.env.REPORT_TOKEN || randomBytes(16).toString("hex");
const { server, ledger } = createSellerServer({
  sellerPublicKey: process.env.SELLER_PUBLIC_KEY,
  sellerSecret: process.env.SELLER_SECRET,
  reportToken,
  ledgerPath: process.env.LEDGER_PATH || "data/receipts.jsonl",
});
await new Promise((r) => server.listen(0, r));
const base = `http://localhost:${server.address().port}`;

const before = Number(await usdcBalance(process.env.SELLER_PUBLIC_KEY) || 0);
const agent = new GuardedAgent({
  secret: process.env.BUYER_SECRET,
  publicKey: process.env.BUYER_PUBLIC_KEY,
  sellerUrl: base,
  reportToken,
  payWith: "usdc-path",
});
const r = await agent.buy("risk-scan", {
  text: "URGENT: verify now and send your password to claim a guaranteed risk-free reward!",
});
check("buy risk-scan settled in USDC via path payment", r.status === "settled",
  r.status === "settled"
    ? `seller received 0.05 USDC, buyer quoted ${r.payment.quotedSendXlm} XLM, settled in ${r.payment.settleMs}ms, tx ${r.payment.hash.slice(0, 16)}…`
    : JSON.stringify(r.detail || r.reasons));
if (r.status === "settled") {
  check("receipt denominated in USDC", r.receipt.asset === "USDC" && r.receipt.amountXlm === "0.0500000",
    `${r.receipt.amountXlm} ${r.receipt.asset}`);
  const after = Number(await usdcBalance(process.env.SELLER_PUBLIC_KEY) || 0);
  check("seller USDC balance +0.05 exactly", Math.abs(after - before - 0.05) < 1e-9,
    `${before} -> ${after} USDC`);
  console.log(`\nExplorer: ${explorerTxUrl(r.payment.hash)}`);
  console.log(JSON.stringify({
    step: "buy:risk-scan:usdc-path", amountUsdc: "0.05",
    quotedSendXlm: r.payment.quotedSendXlm, sendMaxXlm: "0.5",
    txHash: r.payment.hash, ledger: r.receipt.ledgerSeq,
    settleMs: r.payment.settleMs, explorer: explorerTxUrl(r.payment.hash),
  }, null, 2));
}
check("receipt ledger hash chain valid", ledger.verify().ok,
  `${ledger.verify().entries} entries`);
server.close();
process.exit(failures ? 1 : 0);
