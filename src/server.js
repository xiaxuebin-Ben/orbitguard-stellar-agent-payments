// OrbitGuard seller server: a pay-per-call service marketplace.
//
// Flow (same shape as x402, settled with a native Stellar payment):
//   1. Agent POSTs /call/:serviceId            -> 402 + invoice {amount, payTo, memo, expiresAt}
//   2. Agent policy-checks, pays on Stellar, retries with header X-Payment-Tx: <hash>
//   3. Server verifies the payment on-chain (amount, destination, memo),
//      rejects replays and expired invoices, runs the service, returns the
//      result plus a hash-chained receipt.
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { SERVICES, catalog } from "./services.js";
import { Ledger } from "./ledger.js";
import { verifyPayment, explorerTxUrl, payInvoice, payUsdc, USDC_ISSUER } from "./stellar.js";

const here = dirname(fileURLToPath(import.meta.url));
const INVOICE_TTL_MS = 5 * 60 * 1000;

export function createSellerServer({
  sellerPublicKey,
  ledgerPath,
  verify = verifyPayment,
  sellerSecret = null,      // enables auto-refund of wrong-amount payments
  reportToken = null,       // if set, /api/decisions requires X-Report-Token
  invoiceTtlMs = INVOICE_TTL_MS,
  refund = payInvoice,
  refundUsdc = payUsdc,
  usdcIssuer = USDC_ISSUER, // set null to advertise XLM-only invoices
}) {
  const ledger = new Ledger(ledgerPath);
  const invoices = new Map(); // invoiceId -> invoice
  const decisions = [];       // policy decisions reported by agents (for dashboard)
  const pendingTx = new Set(); // tx hashes being verified (replay-race guard)

  function sumAmount(entries) {
    return entries.reduce((a, e) => a + Number(e.amountXlm), 0)
      .toFixed(7).replace(/0+$/, "").replace(/\.$/, "") || "0";
  }

  function json(res, status, body) {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body, null, 2));
  }

  async function readBody(req) {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 1_000_000) throw new Error("body too large");
      chunks.push(chunk);
    }
    const raw = Buffer.concat(chunks).toString("utf8");
    return raw ? JSON.parse(raw) : {};
  }

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://localhost");

      if (req.method === "GET" && url.pathname === "/") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        return res.end(readFileSync(join(here, "dashboard.html"), "utf8"));
      }
      if (req.method === "GET" && url.pathname === "/catalog") {
        return json(res, 200, { seller: sellerPublicKey, assets: usdcIssuer ? ["XLM", "USDC"] : ["XLM"], usdcIssuer, network: "stellar:testnet", services: catalog() });
      }
      if (req.method === "GET" && url.pathname === "/api/stats") {
        const receipts = ledger.entries.filter((e) => e.type === "receipt");
        return json(res, 200, {
          seller: sellerPublicKey,
          settledCalls: receipts.length,
          refunds: ledger.entries.filter((e) => e.type === "refund").length,
          revenueXlm: sumAmount(receipts.filter((e) => (e.asset || "XLM") === "XLM")),
          revenueUsdc: sumAmount(receipts.filter((e) => e.asset === "USDC")),
          ledger: ledger.verify(),
          receipts: receipts.slice(-20).reverse(),
          decisions: decisions.slice(-20).reverse(),
        });
      }
      if (req.method === "POST" && url.pathname === "/api/decisions") {
        if (reportToken && req.headers["x-report-token"] !== reportToken) {
          return json(res, 401, { error: "unauthorized_decision_report" });
        }
        const body = await readBody(req);
        decisions.push({ ...body, at: Date.now() });
        return json(res, 201, { recorded: true });
      }

      const callMatch = url.pathname.match(/^\/call\/([\w-]+)$/);
      if (req.method === "POST" && callMatch) {
        const service = SERVICES[callMatch[1]];
        if (!service) return json(res, 404, { error: "unknown_service" });
        const body = await readBody(req);
        const txHash = req.headers["x-payment-tx"];
        const invoiceId = req.headers["x-invoice-id"];

        // Step 1: no payment proof yet -> issue an invoice with HTTP 402.
        if (!txHash) {
          const id = randomBytes(8).toString("hex");
          const invoice = {
            invoiceId: id,
            serviceId: service.id,
            amountXlm: service.priceXlm,
            asset: "XLM",
            // Settlement options: pay exact XLM, or exact USDC via DEX path
            // payment (buyer sends XLM, seller receives USDC). Same invoice,
            // same memo binding either way.
            accepts: [
              { asset: "XLM", amount: service.priceXlm },
              ...(usdcIssuer ? [{
                asset: "USDC", amount: service.priceUsdc, issuer: usdcIssuer,
                via: "path_payment_strict_receive", sendAsset: "XLM",
              }] : []),
            ],
            payTo: sellerPublicKey,
            memo: `og:${id}`,
            expiresAt: Date.now() + invoiceTtlMs,
          };
          invoices.set(id, invoice);
          return json(res, 402, { error: "payment_required", invoice });
        }

        // Step 2: verify proof. Replay, expiry, underpayment all reject.
        const invoice = invoices.get(invoiceId);
        if (!invoice) return json(res, 400, { error: "unknown_invoice" });
        if (invoice.serviceId !== service.id) return json(res, 400, { error: "invoice_service_mismatch" });
        if (Date.now() > invoice.expiresAt) return json(res, 410, { error: "invoice_expired" });
        // Reserve the tx hash synchronously before any await, so two
        // concurrent deliveries of the same payment cannot both pass.
        if (ledger.hasTx(txHash) || pendingTx.has(txHash)) {
          return json(res, 409, { error: "payment_replay_rejected" });
        }
        pendingTx.add(txHash);
        let check;
        try {
          check = await verify({
            txHash,
            expectedMemo: invoice.memo,
            expectedDestination: sellerPublicKey,
            amountXlm: invoice.amountXlm,
            accepts: invoice.accepts,
          });
        } finally {
          pendingTx.delete(txHash);
        }
        if (!check.ok) {
          // Wrong amount but real payment to us: return the funds instead of
          // keeping them. Stablecoin rails have no chargeback, so the
          // seller-side refund is the dispute mechanism.
          let refundTx = null;
          if (check.refundable && sellerSecret && check.payer) {
            try {
              const r = check.asset === "USDC"
                ? await refundUsdc({
                    secret: sellerSecret, destination: check.payer,
                    amountUsdc: check.amountXlm, memo: `og-refund:${invoice.invoiceId}`,
                  })
                : await refund({
                    secret: sellerSecret, destination: check.payer,
                    amountXlm: check.amountXlm, memo: `og-refund:${invoice.invoiceId}`,
                  });
              refundTx = r.hash;
              ledger.append({
                type: "refund", at: Date.now(), serviceId: service.id,
                invoiceId: invoice.invoiceId, amountXlm: check.amountXlm, asset: check.asset || "XLM",
                payer: sellerPublicKey, seller: check.payer, txHash: refundTx,
                refundOf: txHash, explorer: explorerTxUrl(refundTx),
              });
            } catch { /* refund failure is reported, not hidden */ }
          }
          return json(res, 402, {
            error: "payment_verification_failed", detail: check.error,
            ...(refundTx ? { refundTx, refundExplorer: explorerTxUrl(refundTx) } : {}),
          });
        }

        invoices.delete(invoiceId); // single-use
        const result = service.run(body.input || {});
        const receipt = ledger.append({
          type: "receipt",
          at: Date.now(),
          serviceId: service.id,
          invoiceId,
          amountXlm: check.amountXlm,
          asset: check.asset || "XLM",
          payer: check.payer,
          seller: sellerPublicKey,
          txHash,
          ledgerSeq: check.ledger,
          explorer: explorerTxUrl(txHash),
        });
        return json(res, 200, { result, receipt });
      }

      return json(res, 404, { error: "not_found" });
    } catch (err) {
      return json(res, 500, { error: "internal_error", detail: String(err.message || err) });
    }
  });

  return { server, ledger };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const sellerPublicKey = process.env.SELLER_PUBLIC_KEY;
  if (!sellerPublicKey) {
    console.error("Set SELLER_PUBLIC_KEY (run `npm run setup` first, it writes .env).");
    process.exit(1);
  }
  const port = Number(process.env.PORT || 4020);
  const { server } = createSellerServer({
    sellerPublicKey,
    ledgerPath: process.env.LEDGER_PATH || "data/receipts.jsonl",
    sellerSecret: process.env.SELLER_SECRET || null,
    reportToken: process.env.REPORT_TOKEN || null,
  });
  server.listen(port, () => console.log(`OrbitGuard seller on http://localhost:${port}  (dashboard at /)`));
}
