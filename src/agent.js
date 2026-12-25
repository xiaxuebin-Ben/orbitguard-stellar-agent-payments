// OrbitGuard buyer agent: discovers services, policy-checks every purchase,
// pays on Stellar only when the policy allows (or a human approves), and
// keeps an audit trail of every decision (including refusals).
//
// Spend history is persisted to a JSONL file when historyPath is given, so
// the rolling daily cap and velocity limit survive agent restarts —
// restarting the process must not reset the budget.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { evaluatePolicy, DEFAULT_POLICY } from "./policy.js";
import { payInvoice, payInvoiceUsdcPath, quoteUsdcPath } from "./stellar.js";

export class GuardedAgent {
  constructor({
    secret,
    sellerUrl,
    policy = DEFAULT_POLICY,
    onDecision = null,
    // async ({serviceId, amountXlm, invoice, reasons}) => boolean.
    // Called when policy says needs-approval; no approver = no purchase.
    requestApproval = null,
    historyPath = null,
    reportToken = null,
    pay = payInvoice,
    // "xlm" (default) or "usdc-path": seller receives exact USDC via DEX
    // path payment; buyer still only spends XLM, capped at the invoice's
    // policy-approved XLM amount (sendMax). Policy/budget stay XLM-denominated.
    payWith = "xlm",
    payUsdcPath = payInvoiceUsdcPath,
    quotePath = quoteUsdcPath,
    publicKey = null, // needed to quote the USDC path; derived in demo/setup
  }) {
    this.secret = secret;
    this.sellerUrl = sellerUrl.replace(/\/$/, "");
    this.policy = policy;
    this.onDecision = onDecision;
    this.requestApproval = requestApproval;
    this.historyPath = historyPath;
    this.reportToken = reportToken;
    this.pay = pay;
    this.payWith = payWith;
    this.payUsdcPath = payUsdcPath;
    this.quotePath = quotePath;
    this.publicKey = publicKey;
    this.history = historyPath && existsSync(historyPath)
      ? readFileSync(historyPath, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l))
      : [];
  }

  async catalog() {
    const res = await fetch(`${this.sellerUrl}/catalog`);
    return res.json();
  }

  async record(decisionRecord) {
    this.history.push(decisionRecord);
    if (this.historyPath) appendFileSync(this.historyPath, JSON.stringify(decisionRecord) + "\n");
    // Best-effort: report the decision to the seller dashboard.
    try {
      await fetch(`${this.sellerUrl}/api/decisions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(this.reportToken ? { "X-Report-Token": this.reportToken } : {}),
        },
        body: JSON.stringify(decisionRecord),
      });
    } catch { /* dashboard reporting must never block a purchase */ }
    if (this.onDecision) this.onDecision(decisionRecord);
  }

  // Buy one service call. Returns {status: "settled"|"deny"|"needs-approval"|"failed", ...}
  async buy(serviceId, input) {
    const challenge = await fetch(`${this.sellerUrl}/call/${serviceId}`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ input }),
    });
    if (challenge.status !== 402) {
      return { status: "failed", detail: `expected 402, got ${challenge.status}` };
    }
    const { invoice } = await challenge.json();

    const verdict = evaluatePolicy(this.policy, {
      serviceId, amountXlm: invoice.amountXlm, seller: invoice.payTo,
    }, this.history);

    const record = {
      at: Date.now(), serviceId, amountXlm: invoice.amountXlm,
      decision: verdict.decision, reasons: verdict.reasons,
    };

    if (verdict.decision === "deny") {
      await this.record(record);
      return { status: "deny", invoice, reasons: verdict.reasons };
    }

    if (verdict.decision === "needs-approval") {
      const approved = this.requestApproval
        ? await this.requestApproval({ serviceId, amountXlm: invoice.amountXlm, invoice, reasons: verdict.reasons })
        : false;
      if (!approved) {
        await this.record(record);
        return { status: "needs-approval", invoice, reasons: verdict.reasons };
      }
      // Human approved: counts toward daily cap / velocity like an allow.
      record.decision = "approved";
      record.reasons = [...verdict.reasons, { code: "human_approved", detail: "approved by human approver" }];
    }

    let payment;
    const usdcOption = (invoice.accepts || []).find((a) => a.asset === "USDC");
    if (this.payWith === "usdc-path" && usdcOption) {
      // Quote first: if the DEX route costs more XLM than the policy
      // approved, do not pay at all (sendMax would also enforce this
      // on-chain, but a clean refusal beats a failed transaction).
      const quote = this.publicKey
        ? await this.quotePath({ sourcePublicKey: this.publicKey, amountUsdc: usdcOption.amount, issuer: usdcOption.issuer })
        : null;
      if (this.publicKey && !quote) {
        return { status: "failed", detail: "no_usdc_path_available", invoice };
      }
      if (quote && Number(quote.sendAmountXlm) > Number(invoice.amountXlm)) {
        return { status: "failed", detail: `usdc_path_over_budget (${quote.sendAmountXlm} > ${invoice.amountXlm} XLM)`, invoice };
      }
      payment = await this.payUsdcPath({
        secret: this.secret,
        destination: invoice.payTo,
        amountUsdc: usdcOption.amount,
        sendMaxXlm: invoice.amountXlm,
        memo: invoice.memo,
        issuer: usdcOption.issuer,
        path: quote ? quote.path : [],
      });
      payment = { ...payment, asset: "USDC", amountUsdc: usdcOption.amount, quotedSendXlm: quote?.sendAmountXlm };
    } else {
      payment = await this.pay({
        secret: this.secret,
        destination: invoice.payTo,
        amountXlm: invoice.amountXlm,
        memo: invoice.memo,
      });
    }

    const delivery = await fetch(`${this.sellerUrl}/call/${serviceId}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Payment-Tx": payment.hash,
        "X-Invoice-Id": invoice.invoiceId,
      },
      body: JSON.stringify({ input }),
    });
    const body = await delivery.json();
    record.txHash = payment.hash;
    record.settleMs = payment.settleMs;
    await this.record(record);
    if (delivery.status !== 200) return { status: "failed", payment, detail: body };
    return { status: "settled", invoice, payment, result: body.result, receipt: body.receipt, reasons: record.reasons };
  }
}
