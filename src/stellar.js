// Stellar testnet integration via @stellar/stellar-sdk v17.
//
// Settlement defaults to native XLM payments with the invoice id in the memo.
// Why XLM by default: testnet USDC is only available through a captcha
// faucet, which a judge cannot script; XLM from Friendbot makes the whole
// flow reproducible with one command. V5 adds the USDC option the x402 world
// expects, without the faucet: the buyer pays XLM and the seller receives
// exact USDC via a DEX path payment (pathPaymentStrictReceive), capped by
// sendMax at the policy-approved XLM budget. Invoices advertise both options
// in `accepts[]`; verification accepts either, exact amount only.
import * as StellarSdk from "@stellar/stellar-sdk";
import { xlmToStroops } from "./money.js";

export const HORIZON_URL = process.env.STELLAR_HORIZON_URL || "https://horizon-testnet.stellar.org";
export const NETWORK_PASSPHRASE = StellarSdk.Networks.TESTNET;
export const horizon = new StellarSdk.Horizon.Server(HORIZON_URL);

export function newKeypair() {
  return StellarSdk.Keypair.random();
}

export async function fundWithFriendbot(publicKey) {
  const res = await fetch(`https://friendbot.stellar.org?addr=${encodeURIComponent(publicKey)}`);
  if (!res.ok) throw new Error(`friendbot failed for ${publicKey}: HTTP ${res.status}`);
  return res.json();
}

async function withRetry(fn, attempts = 4) {
  let lastError;
  for (let i = 0; i < attempts; i++) {
    try { return await fn(); }
    catch (err) { lastError = err; await new Promise((r) => setTimeout(r, 1500 * (i + 1))); }
  }
  throw lastError;
}

export async function xlmBalance(publicKey) {
  const account = await withRetry(() => horizon.loadAccount(publicKey));
  const native = account.balances.find((b) => b.asset_type === "native");
  return native ? native.balance : "0";
}

async function buildAndSubmit(secret, operation, memo) {
  const keypair = StellarSdk.Keypair.fromSecret(secret);
  const account = await withRetry(() => horizon.loadAccount(keypair.publicKey()));
  const tx = new StellarSdk.TransactionBuilder(account, {
    fee: StellarSdk.BASE_FEE,
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(operation)
    .addMemo(StellarSdk.Memo.text(memo))
    .setTimeout(60)
    .build();
  tx.sign(keypair);
  const hash = tx.hash().toString("hex");
  const started = Date.now();
  // Resubmitting the same signed envelope is safe (same hash); on a network
  // error first check whether it already landed before retrying.
  let lastError;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const result = await horizon.submitTransaction(tx);
      return { hash: result.hash, ledger: result.ledger, settleMs: Date.now() - started };
    } catch (err) {
      lastError = err;
      await new Promise((r) => setTimeout(r, 2000));
      try {
        const landed = await horizon.transactions().transaction(hash).call();
        if (landed.successful) return { hash, ledger: landed.ledger, settleMs: Date.now() - started };
      } catch { /* not landed yet */ }
    }
  }
  throw lastError;
}

// Pay an invoice: native payment to the seller, invoice id bound in the memo.
export async function payInvoice({ secret, destination, amountXlm, memo }) {
  return buildAndSubmit(secret, StellarSdk.Operation.payment({
    destination, asset: StellarSdk.Asset.native(), amount: amountXlm,
  }), memo);
}

// ---- USDC settlement option (V5) ----
// Circle's testnet USDC issuer. Overridable for mainnet/other issuers.
export const USDC_ISSUER = process.env.USDC_ISSUER
  || "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
export const usdcAsset = (issuer = USDC_ISSUER) => new StellarSdk.Asset("USDC", issuer);

// Receiving USDC requires a trustline (seller, and buyer for refunds).
// Idempotent: returns {created:false} when the trustline already exists.
export async function ensureUsdcTrustline(secret, issuer = USDC_ISSUER) {
  const keypair = StellarSdk.Keypair.fromSecret(secret);
  const account = await withRetry(() => horizon.loadAccount(keypair.publicKey()));
  const has = account.balances.some(
    (b) => b.asset_code === "USDC" && b.asset_issuer === issuer);
  if (has) return { created: false };
  const r = await buildAndSubmit(secret, StellarSdk.Operation.changeTrust({
    asset: usdcAsset(issuer),
  }), "og:usdc-trustline");
  return { created: true, hash: r.hash };
}

export async function usdcBalance(publicKey, issuer = USDC_ISSUER) {
  const account = await withRetry(() => horizon.loadAccount(publicKey));
  const line = account.balances.find(
    (b) => b.asset_code === "USDC" && b.asset_issuer === issuer);
  return line ? line.balance : null; // null = no trustline
}

// Quote: how much XLM must the buyer send for the seller to receive exactly
// amountUsdc? Returns the cheapest strict-receive path, or null if the DEX
// has no route (liquidity is a testnet variable, never assume it).
export async function quoteUsdcPath({ sourcePublicKey, amountUsdc, issuer = USDC_ISSUER }) {
  const paths = await horizon.strictReceivePaths(
    sourcePublicKey, usdcAsset(issuer), amountUsdc).call();
  const native = paths.records.filter((r) => r.source_asset_type === "native");
  if (!native.length) return null;
  native.sort((a, b) => xlmToStroops(a.source_amount) < xlmToStroops(b.source_amount) ? -1 : 1);
  return { sendAmountXlm: native[0].source_amount, path: native[0].path || [] };
}

// Pay an invoice in USDC without holding USDC: send XLM (capped at
// sendMaxXlm, the policy-approved budget) and the seller receives exactly
// amountUsdc through the DEX. If the route would cost more than sendMax,
// the transaction fails on-chain and no funds move.
export async function payInvoiceUsdcPath({ secret, destination, amountUsdc, sendMaxXlm, memo, issuer = USDC_ISSUER, path = [] }) {
  return buildAndSubmit(secret, StellarSdk.Operation.pathPaymentStrictReceive({
    sendAsset: StellarSdk.Asset.native(),
    sendMax: sendMaxXlm,
    destination,
    destAsset: usdcAsset(issuer),
    destAmount: amountUsdc,
    path: path.map((p) => p.asset_type === "native"
      ? StellarSdk.Asset.native()
      : new StellarSdk.Asset(p.asset_code, p.asset_issuer)),
  }), memo);
}

// Plain USDC payment (seller auto-refund of a wrong-amount USDC payment).
export async function payUsdc({ secret, destination, amountUsdc, memo, issuer = USDC_ISSUER }) {
  return buildAndSubmit(secret, StellarSdk.Operation.payment({
    destination, asset: usdcAsset(issuer), amount: amountUsdc,
  }), memo);
}

// Pure matcher (unit-tested): find the operation that settles an invoice.
// `accepts` lists the invoice's settlement options, e.g.
//   [{asset:"XLM",amount:"0.5"},{asset:"USDC",amount:"0.05",issuer:"G..."}]
// A native payment matches the XLM option; a payment or
// path_payment_strict_receive in the right USDC (code AND issuer — anyone
// can issue a token called USDC) matches the USDC option. Exact amount only
// (x402 "exact" scheme): under- and overpayments return refundable:true so
// the seller can return the funds instead of keeping them.
export function matchPaymentOp(ops, { expectedDestination, accepts }) {
  for (const option of accepts) {
    const op = ops.find((o) => {
      if (o.to !== expectedDestination) return false;
      if (option.asset === "XLM") return o.type === "payment" && o.asset_type === "native";
      return (o.type === "payment" || o.type === "path_payment_strict_receive")
        && o.asset_code === "USDC" && o.asset_issuer === option.issuer;
    });
    if (!op) continue;
    const paid = xlmToStroops(op.amount);
    const expected = xlmToStroops(option.amount);
    if (paid !== expected) {
      const kind = paid < expected ? "underpaid" : "overpaid";
      return {
        ok: false,
        error: `${kind} (${op.amount} != ${option.amount} ${option.asset})`,
        payer: op.from, amountXlm: op.amount, asset: option.asset, refundable: true,
      };
    }
    return { ok: true, payer: op.from, amountXlm: op.amount, asset: option.asset };
  }
  return { ok: false, error: "no_payment_to_seller" };
}

// Verify a claimed payment against the chain. Returns {ok} or {ok:false,error}.
// Checks: tx exists and succeeded, memo matches the invoice, and an operation
// pays EXACTLY one of the invoice's accepted amounts to the seller.
export async function verifyPayment({ txHash, expectedMemo, expectedDestination, amountXlm, accepts }) {
  const options = accepts || [{ asset: "XLM", amount: amountXlm }];
  // Horizon ingestion can lag a few seconds behind ledger close; poll.
  let tx = null;
  for (let i = 0; i < 20 && !tx; i++) {
    try {
      tx = await horizon.transactions().transaction(txHash).call();
    } catch {
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  if (!tx) return { ok: false, error: "transaction_not_found" };
  if (!tx.successful) return { ok: false, error: "transaction_failed" };
  if (tx.memo !== expectedMemo) return { ok: false, error: `memo_mismatch (got "${tx.memo ?? ""}")` };

  const ops = await withRetry(() => horizon.operations().forTransaction(txHash).call());
  const match = matchPaymentOp(ops.records, { expectedDestination, accepts: options });
  if (!match.ok) return match;
  return {
    ...match,
    ledger: tx.ledger_attr, // SDK: tx.ledger is a link-following function
    createdAt: tx.created_at,
  };
}

export function explorerTxUrl(hash) {
  return `https://stellar.expert/explorer/testnet/tx/${hash}`;
}
