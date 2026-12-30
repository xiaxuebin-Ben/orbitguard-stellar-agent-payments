# OrbitGuard v5 — Policy-Guarded Agent Payments on Stellar

**8 autonomous purchases settled on-chain (median 4.7 s, p95 5.6 s) · 1
human-approved · exact-USDC settlement via DEX path payment (buyer sends XLM,
capped at the policy budget) · 50-XLM overspend denied before payment ·
replay, underpayment and overpayment rejected and auto-refunded · 25/25
tests · judges reproduce everything in 3 commands, no captcha.**

x402 and MPP answer "how does an agent pay?" OrbitGuard answers the question
that blocks real deployment: "should this agent be allowed to pay — and can we
prove afterwards what it decided?" It is the corporate-card control stack for
agents: per-call ceiling, rolling daily cap, allowlists, velocity limit,
human-approval threshold, and a hash-chained audit ledger — enforced
*before* the payment, because stablecoin rails have no chargeback.

OrbitGuard is a guarded wallet + pay-per-call service marketplace on Stellar:

- A **seller** lists API services with prices. Every call starts with an
  HTTP `402 Payment Required` challenge carrying an invoice (amount, pay-to
  address, invoice-bound memo, expiry) — the same shape as x402. The invoice
  advertises two settlement options in `accepts[]`: exact **XLM**, or exact
  **USDC** delivered by a DEX path payment (the buyer sends XLM, the seller
  receives USDC, `sendMax` caps the buyer's spend at the policy budget).
- A **buyer agent** evaluates each invoice against a deterministic **spend
  policy** (per-call cap, rolling daily cap, service/seller allowlists,
  velocity limit, human-approval threshold) and pays on Stellar **only when
  the policy allows** — or when a **human approver** signs off on an
  above-threshold call. Refusals come with machine-readable reasons. Spend
  history is **persisted**, so restarting the agent does not reset the budget.
- The seller **verifies the payment on-chain** (exact amount, destination,
  memo), rejects replays (including concurrent double-delivery) /
  underpayments / overpayments / expired invoices, **auto-refunds**
  wrong-amount payments, delivers the result, and issues a **hash-chained
  receipt** an auditor can verify in both directions: ledger → chain and
  chain → ledger.

## Evidence (Stellar testnet, 2026-12-15/16, V4+V5 runs)

Dashboard snapshot (live at `http://localhost:4020` after `npm start`):

| Settled calls | Revenue | Auto-refunds | Receipt ledger |
|---|---|---|---|
| 23 | 13.1 XLM + 0.08 USDC | 5 | valid (28 entries) |

Policy decisions shown on the dashboard: `summarize` 0.3 XLM allow,
`deep-research` 50 XLM deny (per-call cap + allowlist + daily cap),
`market-brief` 1.8 XLM human-approved, `risk-scan` 0.5 XLM allow.
Settled receipts table links every payment to stellar.expert
(e.g. USDC [`c196b449…`](https://stellar.expert/explorer/testnet/tx/c196b449a253885468b6a5ba1083d395903220ee377dab20dc703b892389bc2d),
XLM [`89073f10…`](https://stellar.expert/explorer/testnet/tx/89073f10a29a2deb897f0b14f798b4a45b7046de7397d3d3aea1cb710174484c)).

Demo video (118 s, evidence walkthrough): see DoraHacks submission /
`docs/orbitguard-demo-v6.mp4` in this repo.

| Claim | Proof |
|---|---|
| 8 services bought autonomously, settled on-chain, median 4,695 ms / p95 5,558 ms | [`89073f10…`](https://stellar.expert/explorer/testnet/tx/89073f10a29a2deb897f0b14f798b4a45b7046de7397d3d3aea1cb710174484c), [`34ea20ca…`](https://stellar.expert/explorer/testnet/tx/34ea20cadb4346f4c634769a4e3b011e554eea4b97e9a99400cbfa595ae6be1e), [`9805ef81…`](https://stellar.expert/explorer/testnet/tx/9805ef812f67e4c8ce515dcdfcf07672b6ae751077ec35ad0585c717248139c4), [`d25f0657…`](https://stellar.expert/explorer/testnet/tx/d25f06572fbf797ab693478173b62b2c09fba01c88181190239589555d8c6504) + 4 batch calls in [EVIDENCE.md](EVIDENCE.md) |
| 1.8 XLM call above auto-approve threshold routed to human, approved, settled | [`d25f0657…`](https://stellar.expert/explorer/testnet/tx/d25f06572fbf797ab693478173b62b2c09fba01c88181190239589555d8c6504) |
| 50 XLM premium call refused by policy, no payment created | `per_call_cap` + `service_not_allowed` + `daily_cap` (see [EVIDENCE.md](EVIDENCE.md)) |
| Replay of a settled tx rejected (concurrent double-delivery also tested) | HTTP 409 `payment_replay_rejected` |
| Underpayment (0.01 vs 0.5 XLM) rejected, auto-refunded on-chain | HTTP 402, pay [`b93bfce6…`](https://stellar.expert/explorer/testnet/tx/b93bfce69705caee30c8584b171ec7380bb48c51020754e9f7c50d2e579ef713), refund [`7eba48f4…`](https://stellar.expert/explorer/testnet/tx/7eba48f4d1b0242c9d854f36a973463bfcf66433201ab9d9c95b81c964a19dd8) |
| Overpayment (1 vs 0.5 XLM) rejected (exact-amount scheme), auto-refunded | HTTP 402, pay [`7ebd1fd3…`](https://stellar.expert/explorer/testnet/tx/7ebd1fd37388ec70938f7b34cc59a5ab7bbe9a70e95d1ed5a08199707c854b2c), refund [`d09da53d…`](https://stellar.expert/explorer/testnet/tx/d09da53d265258096f867a3afc63e40472856c8c518c6b501f61c20897562600) |
| Spend history survives agent restart | 9 decisions / 4.6 XLM still counted toward daily cap after restart |
| Receipt ledger tamper-evident (receipts + refunds, one chain) | hash chain verifies; edit-detection covered by tests |
| USDC settlement: seller receives exact 0.05 USDC via DEX path payment, buyer quoted 0.0213526 XLM, `sendMax` capped at 0.5 XLM budget | [`c196b449…`](https://stellar.expert/explorer/testnet/tx/c196b449a253885468b6a5ba1083d395903220ee377dab20dc703b892389bc2d), reproduce with `npm run demo:usdc` |
| Test suite + clean-clone judge run | `npm test` → 25/25; fresh accounts, demo 15/15 checks PASS (V4), USDC demo 8/8 PASS (V5) |

Full detail: [EVIDENCE.md](EVIDENCE.md).

## Run it (judges: 3 commands, no accounts, no captcha)

Requires Node.js ≥ 22.12.

```bash
npm install
npm run setup   # creates + Friendbot-funds buyer & seller testnet accounts, adds USDC trustlines, writes .env
npm run demo    # full evidence run: 8 settlements + approval + deny + replay + under/overpay refunds, all asserted
npm run demo:usdc  # USDC path-payment settlement: exact 0.05 USDC to seller, buyer spends XLM only
npm test        # 25 unit/integration tests
```

To see the dashboard, start the seller and open <http://localhost:4020>:

```bash
set -a; source .env; set +a
npm start
```

The dashboard shows settled calls, revenue, ledger validity, every policy
decision (including refusals), and receipts linked to the block explorer.

### Environment variables

| Variable | Meaning |
|---|---|
| `BUYER_PUBLIC_KEY` / `BUYER_SECRET` | Agent wallet (created by `npm run setup`, testnet only) |
| `SELLER_PUBLIC_KEY` / `SELLER_SECRET` | Marketplace wallet |
| `PORT` | Seller port (default 4020) |
| `STELLAR_HORIZON_URL` | Horizon endpoint (default testnet) |
| `LEDGER_PATH` | Receipt ledger file (default `data/receipts.jsonl`) |
| `REPORT_TOKEN` | Shared token agents must present to report decisions (set by setup) |
| `USDC_ISSUER` | USDC issuer for the USDC settlement option (default: Circle testnet issuer) |

Secrets live only in `.env` (gitignored). Never commit it; testnet keys are
worthless by design, mainnet keys must come from a real signer/KMS.

## How it works

```
Agent ──POST /call/risk-scan──────────────▶ Seller
      ◀─402 {invoice: amount, payTo, memo}─
Agent: policy.evaluate(invoice) ── deny ──▶ stop, log reason (no payment)
      │ allow
      ──Stellar payment (memo = og:<invoiceId>)──▶ network (~4 s)
      ──POST /call/risk-scan  X-Payment-Tx: <hash>─▶ Seller
Seller: verify on Horizon (exact amount, destination, memo, not replayed,
        invoice unexpired) → run service → result + hash-chained receipt
        wrong amount → reject + auto-refund the payer on-chain
```

Design choices worth noting:

- **Deterministic policy, no model in the loop.** Same inputs → same decision,
  every decision logged with reasons. An agent's spending authority should be
  auditable like a corporate card limit, not vibes.
- **Integer stroop math everywhere** (`src/money.js`). Prices, caps, and
  underpayment checks never touch floating point.
- **Invoice-bound memo + single-use invoices + replay set** make a payment
  proof non-transferable between calls. The tx hash is reserved
  synchronously before verification, so concurrent double-delivery of the
  same payment cannot both pass (race covered by a test).
- **Exact-amount verification + auto-refund.** Overpaying is rejected too —
  a manipulated agent cannot silently overspend — and wrong-amount payments
  are returned on-chain instead of kept. On rails without chargeback, the
  refund path *is* the dispute mechanism.
- **Persisted spend history.** Daily cap and velocity limit read from a
  JSONL history file, so restarting the agent does not reset its budget.
- **Human approval is a real flow, not a dead end.** Above-threshold calls
  invoke an approver callback (chat/webhook in production); approved spend
  still counts toward caps; no approver means no purchase.
- **Horizon-lag tolerant verification** (polls up to 20 s) and idempotent
  resubmission of the same signed envelope — the two failure modes we hit
  for real on testnet, handled in `src/stellar.js`.
- **USDC without the faucet.** Testnet USDC normally needs a captcha
  faucet, which a judge cannot script. OrbitGuard sidesteps it: the buyer
  pays XLM and the seller receives exact USDC through a DEX
  `pathPaymentStrictReceive`, with `sendMax` set to the policy-approved XLM
  amount — the guardrail caps the spend in the same unit the policy approved.
  Verification checks asset code **and issuer** (anyone can mint a token
  called "USDC") and exact amount, for both settlement options. If the DEX
  route quotes above budget, the agent refuses before paying. Honest caveat:
  testnet DEX prices are not market prices (our 0.05 USDC cost ~0.021 XLM);
  the mechanism and the cap are what transfer to mainnet.
- **Deterministic services** (risk scan, extractive summary, lead score) so
  delivered output is verifiable against what was paid for. Sellers plug
  model calls / data feeds into the same slots in production.

## Settlement options: XLM default, USDC via path payment

The 402 challenge/response shape mirrors x402. Settlement defaults to native
XLM because Friendbot makes it judge-reproducible with one command, while
testnet USDC normally requires a captcha faucet. V5 adds the USDC option
without the faucet: invoices carry `accepts[]` (exact XLM **or** exact USDC),
and the USDC leg is a DEX path payment — buyer sends XLM capped at the
policy budget, seller receives exact USDC. `npm run demo:usdc` proves it
end-to-end on testnet. What remains for production x402/MPP is the
facilitator protocol layer (see Roadmap), not the asset.

## Roadmap

1. **x402 + MPP facilitator protocol** via the OpenZeppelin Channels
   facilitator / MPP Charge mode in USDC (SEP-41 SAC), keeping the policy +
   receipt layers unchanged — they are already settlement-agnostic (XLM and
   USDC path payment both settle today).
2. **Soroban policy contract**: move caps/allowlists on-chain with smart-account
   context rules, so the guardrail holds even if the agent process is compromised.
3. **Approval transports**: ship chat/webhook approvers with one-tap
   approve/deny and approval expiry (the callback seam already exists).
4. **Seller discovery**: publish the catalog as an OpenAPI/x402 Bazaar-style
   discovery document so any agent can find and price services.
5. **Mainnet**: same code, `Networks.PUBLIC`, keys from KMS/passkey smart account.

## Market fit (numbers, with sources)

The rail already works; the controls are missing:

- **~199M x402 settlements / ~$52.7M settled** through known facilitators
  since May 2025, 99.6% in USDC — but after screening out self-payments and
  bulk flows, only **0.6%–7.5% of screened volume looks identifiably
  agentic** ([TRM Labs, Sep 2026](https://www.trmlabs.com/trm-tech-blog/whos-actually-paying-measuring-ai-agent-payments-onchain)).
  Sellers are ready (46,712 paid x402 endpoints listed Dec 2026); autonomous
  buyers are the bottleneck.
- **Only 5% of companies have the full set of agent controls** (cost
  guardrails, audit/logging, human-in-the-loop, shut-off), while 42% expect
  agents to act autonomously by 2030; firms with all six controls generate
  3× the agentic-AI value ([BCG Applied AI Index 2026, summarized](https://www.eneralabs.com/blog/bcg-applied-ai-index-2026-agentic-governance-enterprise/)).
  OrbitGuard implements four of those controls today.
- **Stellar fits per-call pricing**: ~5 s settlement, average fee ~$0.0003
  in Q3 2026, payment volume $29.22B in Q3 2026 (+77.9% QoQ), 76.5% USDC
  ([Blockworks Stellar Q3 2026](https://blockworks.com/api/investor-report/stellar-token-holder-report-q3-2026/pdf)).
  A 0.3 XLM service call settles for a fraction of a cent — card rails
  cannot price this.
- Agent spend looks like corporate p-card spend — many small delegated
  purchases without per-item approval — except stablecoin rails have **no
  chargeback**, so pre-transaction policy enforcement must do that work
  ([TMLS, The Agent P-Card](https://www.tmls.nyc/research/agent-payment-financial-controls)).
  That is exactly OrbitGuard's layer, and it is settlement-agnostic: the
  same policy + receipt stack fronts x402/MPP USDC in production.

## Layout

```
src/policy.js     deterministic spend-policy engine
src/ledger.js     hash-chained receipt ledger
src/stellar.js    testnet payments + on-chain verification (SDK v17)
src/services.js   priced deterministic services
src/server.js     seller marketplace (402 flow, dashboard, stats API)
src/agent.js      guarded buyer agent (approval flow, persisted history)
src/dashboard.html
scripts/          setup-testnet, demo + demo-usdc (evidence runs), verify-ledger
test/             25 tests (node --test)
PLAN.md           build plan + iteration log    EVIDENCE.md  on-chain proof
```

Built for Stellar Hacks: Full Orbit (Dec 2026). MIT license.
