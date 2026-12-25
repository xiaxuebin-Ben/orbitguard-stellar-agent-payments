import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { evaluatePolicy, DEFAULT_POLICY } from "../src/policy.js";
import { Ledger } from "../src/ledger.js";
import { xlmToStroops, stroopsToXlm } from "../src/money.js";
import { SERVICES } from "../src/services.js";
import { createSellerServer } from "../src/server.js";

const SELLER = "GSELLERTESTXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX".slice(0, 56);

test("money: stroop conversion is exact", () => {
  assert.equal(xlmToStroops("0.5"), 5_000_000n);
  assert.equal(xlmToStroops("1.0000001"), 10_000_001n);
  assert.equal(stroopsToXlm(5_000_000n), "0.5");
  assert.throws(() => xlmToStroops("0.00000001")); // 8 decimals: below 1 stroop
});

test("policy: in-policy purchase allowed with reason", () => {
  const v = evaluatePolicy(DEFAULT_POLICY, { serviceId: "risk-scan", amountXlm: "0.5", seller: SELLER }, []);
  assert.equal(v.decision, "allow");
});

test("policy: per-call cap denies premium service", () => {
  const v = evaluatePolicy(DEFAULT_POLICY, { serviceId: "deep-research", amountXlm: "50", seller: SELLER }, []);
  assert.equal(v.decision, "deny");
  assert.ok(v.reasons.some((r) => r.code === "per_call_cap"));
});

test("policy: daily cap accounts for history", () => {
  const history = [{ decision: "allow", amountXlm: "4.8", at: Date.now() - 1000 }];
  const v = evaluatePolicy(DEFAULT_POLICY, { serviceId: "risk-scan", amountXlm: "0.5", seller: SELLER }, history);
  assert.equal(v.decision, "deny");
  assert.ok(v.reasons.some((r) => r.code === "daily_cap"));
});

test("policy: approval threshold routes to human", () => {
  const policy = { ...DEFAULT_POLICY, allowedServices: ["x"] };
  const v = evaluatePolicy(policy, { serviceId: "x", amountXlm: "1.8", seller: SELLER }, []);
  assert.equal(v.decision, "needs-approval");
});

test("policy: seller allowlist and velocity limit", () => {
  const pinned = { ...DEFAULT_POLICY, allowedSellers: ["GOTHER"] };
  assert.equal(evaluatePolicy(pinned, { serviceId: "risk-scan", amountXlm: "0.5", seller: SELLER }, []).decision, "deny");
  const history = Array.from({ length: 10 }, () => ({ decision: "allow", amountXlm: "0.1", at: Date.now() - 500 }));
  const v = evaluatePolicy(DEFAULT_POLICY, { serviceId: "risk-scan", amountXlm: "0.5", seller: SELLER }, history);
  assert.ok(v.reasons.some((r) => r.code === "velocity_limit"));
});

test("ledger: hash chain verifies and detects edits", () => {
  const path = join(mkdtempSync(join(tmpdir(), "og-")), "ledger.jsonl");
  const ledger = new Ledger(path);
  ledger.append({ type: "receipt", txHash: "aaa", amountXlm: "0.5" });
  ledger.append({ type: "receipt", txHash: "bbb", amountXlm: "0.3" });
  assert.equal(ledger.verify().ok, true);
  assert.equal(ledger.hasTx("aaa"), true);
  ledger.entries[0].amountXlm = "999"; // simulate tampering
  assert.equal(ledger.verify().ok, false);
});

test("services: deterministic outputs", () => {
  const a = SERVICES["risk-scan"].run({ text: "URGENT act now, guaranteed risk-free, send your password" });
  assert.equal(a.verdict, "high");
  assert.ok(a.flags.includes("credential_request"));
  const s = SERVICES["summarize"].run({ text: "Agents pay per call. Stellar settles fast. Agents need guardrails. Guardrails protect budgets.", maxSentences: 1 });
  assert.equal(s.sentencesOut, 1);
  const l = SERVICES["lead-score"].run({ company: "Acme", employees: 500, budgetUsd: 100000, timelineDays: 10, hasDecisionMaker: true });
  assert.equal(l.grade, "A");
});

async function withServer(verify, fn) {
  const path = join(mkdtempSync(join(tmpdir(), "og-")), "receipts.jsonl");
  const { server } = createSellerServer({ sellerPublicKey: SELLER, ledgerPath: path, verify });
  await new Promise((r) => server.listen(0, r));
  try { await fn(`http://localhost:${server.address().port}`); }
  finally { server.close(); }
}

test("server: 402 challenge issues invoice bound by memo", async () => {
  await withServer(async () => ({ ok: true }), async (base) => {
    const res = await fetch(`${base}/call/risk-scan`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ input: { text: "hi" } }),
    });
    assert.equal(res.status, 402);
    const { invoice } = await res.json();
    assert.equal(invoice.amountXlm, "0.5");
    assert.equal(invoice.memo, `og:${invoice.invoiceId}`);
    assert.ok(invoice.memo.length <= 28); // Stellar memo text limit
  });
});

test("server: verified payment delivers result + receipt; replay rejected", async () => {
  const verify = async () => ({ ok: true, payer: "GBUYER", amountXlm: "0.5", ledger: 123 });
  await withServer(verify, async (base) => {
    const challenge = await fetch(`${base}/call/risk-scan`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ input: { text: "hello world" } }),
    });
    const { invoice } = await challenge.json();
    const deliver = (inv) => fetch(`${base}/call/risk-scan`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Payment-Tx": "deadbeef", "X-Invoice-Id": inv },
      body: JSON.stringify({ input: { text: "hello world" } }),
    });
    const ok = await deliver(invoice.invoiceId);
    assert.equal(ok.status, 200);
    const body = await ok.json();
    assert.equal(body.receipt.txHash, "deadbeef");
    assert.ok(body.receipt.hash);
    // Fresh invoice, same tx hash -> replay.
    const c2 = await fetch(`${base}/call/risk-scan`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ input: { text: "again" } }),
    });
    const { invoice: inv2 } = await c2.json();
    const replay = await deliver(inv2.invoiceId);
    assert.equal(replay.status, 409);
  });
});

test("server: failed verification does not deliver", async () => {
  const verify = async () => ({ ok: false, error: "underpaid (0.01 < 0.5 XLM)" });
  await withServer(verify, async (base) => {
    const challenge = await fetch(`${base}/call/risk-scan`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ input: { text: "hi" } }),
    });
    const { invoice } = await challenge.json();
    const res = await fetch(`${base}/call/risk-scan`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Payment-Tx": "cafe", "X-Invoice-Id": invoice.invoiceId },
      body: JSON.stringify({ input: { text: "hi" } }),
    });
    assert.equal(res.status, 402);
  });
});

// ---- V4: self-negation fixes ----

import { GuardedAgent } from "../src/agent.js";

async function withServerOpts(opts, fn) {
  const path = join(mkdtempSync(join(tmpdir(), "og-")), "receipts.jsonl");
  const { server, ledger } = createSellerServer({ sellerPublicKey: SELLER, ledgerPath: path, ...opts });
  await new Promise((r) => server.listen(0, r));
  try { await fn(`http://localhost:${server.address().port}`, ledger); }
  finally { server.close(); }
}

test("v4 approval: human approver unlocks above-threshold purchase, counts to cap", async () => {
  const verify = async () => ({ ok: true, payer: "GBUYER", amountXlm: "1.8", ledger: 124 });
  await withServerOpts({ verify }, async (base) => {
    let asked = null;
    const agent = new GuardedAgent({
      secret: "SFAKE", sellerUrl: base,
      requestApproval: async (req) => { asked = req; return true; },
      pay: async () => ({ hash: "approvedtx", settleMs: 42 }),
    });
    const r = await agent.buy("market-brief", { topic: "x402", signals: ["a", "b", "c"] });
    assert.equal(r.status, "settled");
    assert.equal(asked.amountXlm, "1.8");
    assert.equal(agent.history[0].decision, "approved");
    // Approved spend counts toward the daily cap (5 XLM): 1.8 + 1.8 + 1.8 > 5.
    agent.history.push(
      { decision: "approved", amountXlm: "1.8", at: Date.now() },
      { decision: "approved", amountXlm: "1.8", at: Date.now() },
    );
    const v = evaluatePolicy(DEFAULT_POLICY, { serviceId: "risk-scan", amountXlm: "0.5", seller: SELLER }, agent.history);
    assert.ok(v.reasons.some((x) => x.code === "daily_cap"));
  });
});

test("v4 approval: no approver or human denies -> no payment attempted", async () => {
  await withServerOpts({ verify: async () => ({ ok: true }) }, async (base) => {
    let payCalls = 0;
    const pay = async () => { payCalls++; return { hash: "x", settleMs: 1 }; };
    const noApprover = new GuardedAgent({ secret: "SFAKE", sellerUrl: base, pay });
    assert.equal((await noApprover.buy("market-brief", { topic: "t", signals: [] })).status, "needs-approval");
    const denying = new GuardedAgent({ secret: "SFAKE", sellerUrl: base, pay, requestApproval: async () => false });
    assert.equal((await denying.buy("market-brief", { topic: "t", signals: [] })).status, "needs-approval");
    assert.equal(payCalls, 0);
  });
});

test("v4 persistence: daily cap survives agent restart via history file", async () => {
  const dir = mkdtempSync(join(tmpdir(), "og-"));
  const historyPath = join(dir, "agent-history.jsonl");
  const verify = async () => ({ ok: true, payer: "GBUYER", amountXlm: "0.5", ledger: 125 });
  await withServerOpts({ verify }, async (base) => {
    const pay = async () => ({ hash: "persisttx", settleMs: 10 });
    const a1 = new GuardedAgent({ secret: "SFAKE", sellerUrl: base, historyPath, pay });
    assert.equal((await a1.buy("risk-scan", { text: "hi" })).status, "settled");
    // Simulate restart: new instance, same history file.
    const a2 = new GuardedAgent({ secret: "SFAKE", sellerUrl: base, historyPath, pay });
    assert.equal(a2.history.length, 1);
    assert.equal(a2.history[0].decision, "allow");
    const spent = a2.history.reduce((s, h) => s + Number(h.amountXlm), 0);
    assert.equal(spent, 0.5);
  });
});

test("v4 replay race: concurrent deliveries of same tx, exactly one wins", async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const verify = async () => { await gate; return { ok: true, payer: "GBUYER", amountXlm: "0.5", ledger: 126 }; };
  await withServerOpts({ verify }, async (base) => {
    const mkInvoice = async () => {
      const c = await fetch(`${base}/call/risk-scan`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ input: { text: "hi" } }),
      });
      return (await c.json()).invoice;
    };
    const [i1, i2] = [await mkInvoice(), await mkInvoice()];
    const deliver = (inv) => fetch(`${base}/call/risk-scan`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Payment-Tx": "racetx", "X-Invoice-Id": inv },
      body: JSON.stringify({ input: { text: "hi" } }),
    });
    const p1 = deliver(i1.invoiceId);
    const p2 = deliver(i2.invoiceId);
    await new Promise((r) => setTimeout(r, 100));
    release();
    const statuses = [(await p1).status, (await p2).status].sort();
    assert.deepEqual(statuses, [200, 409]);
  });
});

test("v4 exact payment: overpayment rejected and auto-refunded", async () => {
  const verify = async () => ({
    ok: false, error: "overpaid (1 != 0.5 XLM)", payer: "GBUYER", amountXlm: "1", refundable: true,
  });
  let refundArgs = null;
  const refund = async (args) => { refundArgs = args; return { hash: "refundtx", settleMs: 5 }; };
  await withServerOpts({ verify, sellerSecret: "SSELLERFAKE", refund }, async (base, ledger) => {
    const c = await fetch(`${base}/call/risk-scan`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ input: { text: "hi" } }),
    });
    const { invoice } = await c.json();
    const res = await fetch(`${base}/call/risk-scan`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Payment-Tx": "overtx", "X-Invoice-Id": invoice.invoiceId },
      body: JSON.stringify({ input: { text: "hi" } }),
    });
    assert.equal(res.status, 402);
    const body = await res.json();
    assert.equal(body.refundTx, "refundtx");
    assert.equal(refundArgs.destination, "GBUYER");
    assert.equal(refundArgs.amountXlm, "1");
    assert.equal(ledger.entries.filter((e) => e.type === "refund").length, 1);
    assert.equal(ledger.verify().ok, true);
  });
});

test("v4 decisions endpoint: forged reports rejected when token set", async () => {
  await withServerOpts({ verify: async () => ({ ok: true }), reportToken: "sekrit" }, async (base) => {
    const forged = await fetch(`${base}/api/decisions`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ serviceId: "risk-scan", amountXlm: "999", decision: "allow", reasons: [] }),
    });
    assert.equal(forged.status, 401);
    const legit = await fetch(`${base}/api/decisions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Report-Token": "sekrit" },
      body: JSON.stringify({ serviceId: "risk-scan", amountXlm: "0.5", decision: "allow", reasons: [] }),
    });
    assert.equal(legit.status, 201);
  });
});

test("v4 invoice expiry: expired invoice rejected with 410", async () => {
  await withServerOpts({ verify: async () => ({ ok: true }), invoiceTtlMs: -1 }, async (base) => {
    const c = await fetch(`${base}/call/risk-scan`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ input: { text: "hi" } }),
    });
    const { invoice } = await c.json();
    const res = await fetch(`${base}/call/risk-scan`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Payment-Tx": "sometx", "X-Invoice-Id": invoice.invoiceId },
      body: JSON.stringify({ input: { text: "hi" } }),
    });
    assert.equal(res.status, 410);
  });
});

// ---- V5: USDC path-payment settlement option ----

import { matchPaymentOp, USDC_ISSUER } from "../src/stellar.js";

const ACCEPTS = [
  { asset: "XLM", amount: "0.5" },
  { asset: "USDC", amount: "0.05", issuer: USDC_ISSUER },
];

test("v5 match: native XLM exact payment settles", () => {
  const m = matchPaymentOp(
    [{ type: "payment", asset_type: "native", to: SELLER, from: "GBUYER", amount: "0.5000000" }],
    { expectedDestination: SELLER, accepts: ACCEPTS });
  assert.equal(m.ok, true);
  assert.equal(m.asset, "XLM");
});

test("v5 match: USDC path payment exact amount settles", () => {
  const m = matchPaymentOp(
    [{ type: "path_payment_strict_receive", asset_code: "USDC", asset_issuer: USDC_ISSUER, to: SELLER, from: "GBUYER", amount: "0.0500000" }],
    { expectedDestination: SELLER, accepts: ACCEPTS });
  assert.equal(m.ok, true);
  assert.equal(m.asset, "USDC");
});

test("v5 match: fake USDC from wrong issuer does not settle", () => {
  const m = matchPaymentOp(
    [{ type: "path_payment_strict_receive", asset_code: "USDC", asset_issuer: "GFAKEISSUER", to: SELLER, from: "GBUYER", amount: "0.0500000" }],
    { expectedDestination: SELLER, accepts: ACCEPTS });
  assert.equal(m.ok, false);
});

test("v5 match: USDC under/overpayment is refundable, exact only", () => {
  for (const amount of ["0.0400000", "0.0600000"]) {
    const m = matchPaymentOp(
      [{ type: "payment", asset_code: "USDC", asset_issuer: USDC_ISSUER, to: SELLER, from: "GBUYER", amount }],
      { expectedDestination: SELLER, accepts: ACCEPTS });
    assert.equal(m.ok, false);
    assert.equal(m.refundable, true);
    assert.equal(m.asset, "USDC");
  }
});

test("v5 invoice: advertises XLM + USDC accepts options", async () => {
  await withServerOpts({ verify: async () => ({ ok: true }) }, async (base) => {
    const c = await fetch(`${base}/call/risk-scan`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ input: { text: "hi" } }),
    });
    const { invoice } = await c.json();
    assert.deepEqual(invoice.accepts.map((a) => a.asset), ["XLM", "USDC"]);
    assert.equal(invoice.accepts[1].amount, "0.05");
    assert.equal(invoice.accepts[1].issuer, USDC_ISSUER);
    assert.equal(invoice.accepts[1].via, "path_payment_strict_receive");
  });
});

test("v5 agent: usdc-path pays exact USDC capped at XLM budget", async () => {
  const verify = async () => ({ ok: true, payer: "GBUYER", amountXlm: "0.0500000", asset: "USDC", ledger: 200 });
  await withServerOpts({ verify }, async (base) => {
    let payArgs = null;
    const agent = new GuardedAgent({
      secret: "SFAKE", publicKey: "GBUYER", sellerUrl: base, payWith: "usdc-path",
      quotePath: async () => ({ sendAmountXlm: "0.0213526", path: [] }),
      payUsdcPath: async (args) => { payArgs = args; return { hash: "usdctx", settleMs: 9 }; },
      pay: async () => { throw new Error("XLM pay must not be used"); },
    });
    const r = await agent.buy("risk-scan", { text: "hello world" });
    assert.equal(r.status, "settled");
    assert.equal(payArgs.amountUsdc, "0.05");
    assert.equal(payArgs.sendMaxXlm, "0.5"); // policy-approved XLM budget is the cap
    assert.equal(r.receipt.asset, "USDC");
  });
});

test("v5 agent: USDC route over budget -> refuses before paying", async () => {
  await withServerOpts({ verify: async () => ({ ok: true }) }, async (base) => {
    let payCalls = 0;
    const agent = new GuardedAgent({
      secret: "SFAKE", publicKey: "GBUYER", sellerUrl: base, payWith: "usdc-path",
      quotePath: async () => ({ sendAmountXlm: "0.9", path: [] }),
      payUsdcPath: async () => { payCalls++; return { hash: "x", settleMs: 1 }; },
    });
    const r = await agent.buy("risk-scan", { text: "hello world" });
    assert.equal(r.status, "failed");
    assert.match(r.detail, /usdc_path_over_budget/);
    assert.equal(payCalls, 0);
  });
});
