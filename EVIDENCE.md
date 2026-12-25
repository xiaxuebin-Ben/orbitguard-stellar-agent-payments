# OrbitGuard — Testnet Evidence (2026-12-15)

Network: Stellar testnet · Buyer `GDD5PSZVZS5G6NUPDFYVWRPK6M7T4MEJSCMVNON5C25RCOBSABKUS6AN` ·
Seller `GAZG3N7T7XMKQ3NO2RR5ALUUPYJN5HHAYUQPMDXFKXQWLJVK74CTY5SK`

Reproduce everything below with: `npm install && npm run setup && npm run demo`
(the demo asserts each step and exits non-zero if reality differs).

## Settled purchases (policy-approved, paid, verified, delivered)

| Service | Amount | Settle time | Ledger | Transaction |
|---|---|---|---|---|
| risk-scan | 0.5 XLM | 2,562 ms | 6,254,617 | [`08742e4bfeab9c62…`](https://stellar.expert/explorer/testnet/tx/08742e4bfeab9c62677f59cc7072d2f17f656b847f6c20c3e90ebf4921743673) |
| summarize | 0.3 XLM | 3,290 ms | 6,254,619 | [`37632d8f4c352d76…`](https://stellar.expert/explorer/testnet/tx/37632d8f4c352d762314b65b739843b92901907faf5fcb246062c64707573a72) |
| lead-score | 0.8 XLM | 4,123 ms | 6,254,621 | [`504ba5aed3ea42ff…`](https://stellar.expert/explorer/testnet/tx/504ba5aed3ea42ff87ce8c756a90f74357ef6d2e590e406de47353d965d5e59b) |

Each transaction memo is `og:<invoiceId>`, binding the on-chain payment to the
HTTP 402 invoice it settled.

## Refusals (the guardrails working)

| Attack / violation | Result |
|---|---|
| Agent tries 50 XLM `deep-research` | **Policy deny before payment** — `per_call_cap`, `service_not_allowed`, `daily_cap` (no tx created) |
| Replay of a settled tx hash against a fresh invoice | **HTTP 409** `payment_replay_rejected` |
| Underpayment: 0.01 XLM against a 0.5 XLM invoice ([tx](https://stellar.expert/explorer/testnet/tx/c32800b0db34a7a59541900c67a8a9cbf0fbb90ec68b0a5790bf74f2e5c7f5ef)) | **HTTP 402** `underpaid (0.0100000 < 0.5 XLM)`, nothing delivered |

## Receipt ledger

3 hash-chained receipts, chain verification `ok: true`,
head `eb60e8e69c4e3a6bd152df9b974d5bcb7ab64545e74377d283382bce04d89747`.
Verify locally: `npm run verify-ledger`. Editing any past receipt breaks the chain (covered by tests).

## Tests

`npm test` — 11/11 passing (policy rules, ledger tamper detection, exact stroop
math, deterministic services, 402 challenge, delivery, replay, underpayment).


## V4 run (2026-12-15, same accounts)

8 settlements, median 4,695 ms / p95 5,558 ms / min 4,221 ms / max 5,558 ms.
The 1.8 XLM `market-brief` call exceeded the 1.5 XLM auto-approve threshold,
was routed to the human approver, approved, and settled; approved spend
counts toward the daily cap.

| Service | Amount | Settle time | Ledger | Transaction |
|---|---|---|---|---|
| risk-scan | 0.5 XLM | 5,558 ms | 6,254,755 | [`89073f10…`](https://stellar.expert/explorer/testnet/tx/89073f10a29a2deb897f0b14f798b4a45b7046de7397d3d3aea1cb710174484c) |
| summarize | 0.3 XLM | 4,645 ms | 6,254,756 | [`34ea20ca…`](https://stellar.expert/explorer/testnet/tx/34ea20cadb4346f4c634769a4e3b011e554eea4b97e9a99400cbfa595ae6be1e) |
| lead-score | 0.8 XLM | 4,695 ms | 6,254,757 | [`9805ef81…`](https://stellar.expert/explorer/testnet/tx/9805ef812f67e4c8ce515dcdfcf07672b6ae751077ec35ad0585c717248139c4) |
| market-brief | 1.8 XLM | 4,221 ms | 6,254,758 | [`d25f0657…`](https://stellar.expert/explorer/testnet/tx/d25f06572fbf797ab693478173b62b2c09fba01c88181190239589555d8c6504) |
| summarize | 0.3 XLM | 5,098 ms | 6,254,759 | [`a9ef5003…`](https://stellar.expert/explorer/testnet/tx/a9ef5003c80ccbd05d8b402b54321f6788f0cd0633f89ac403dc7cc7cc91806d) |
| summarize | 0.3 XLM | 4,261 ms | 6,254,760 | [`e5fdacd5…`](https://stellar.expert/explorer/testnet/tx/e5fdacd50c8105bda3f41a91605a21795c029922c142078acc18e43b1e89983c) |
| summarize | 0.3 XLM | 5,059 ms | 6,254,761 | [`fd47c997…`](https://stellar.expert/explorer/testnet/tx/fd47c9970b20cacc07d25821f8f0d363bfbc0d91f0fabb3139954d50c37399f1) |
| summarize | 0.3 XLM | 4,657 ms | 6,254,762 | [`df4df275…`](https://stellar.expert/explorer/testnet/tx/df4df27529e1443670e63a18d40e3e4ed32ca210ab2814fb3a8f8c046c3c2774) |

### V4 refusals and refunds

| Attack / violation | Result |
|---|---|
| Replay of a settled tx hash | **HTTP 409** `payment_replay_rejected` (concurrent double-delivery race also covered by tests) |
| Underpayment 0.01 vs 0.5 XLM ([`b93bfce6…`](https://stellar.expert/explorer/testnet/tx/b93bfce69705caee30c8584b171ec7380bb48c51020754e9f7c50d2e579ef713)) | **HTTP 402** rejected, **auto-refunded** [`7eba48f4…`](https://stellar.expert/explorer/testnet/tx/7eba48f4d1b0242c9d854f36a973463bfcf66433201ab9d9c95b81c964a19dd8) |
| Overpayment 1 vs 0.5 XLM ([`7ebd1fd3…`](https://stellar.expert/explorer/testnet/tx/7ebd1fd37388ec70938f7b34cc59a5ab7bbe9a70e95d1ed5a08199707c854b2c)) | **HTTP 402** rejected (exact-amount scheme), **auto-refunded** [`d09da53d…`](https://stellar.expert/explorer/testnet/tx/d09da53d265258096f867a3afc63e40472856c8c518c6b501f61c20897562600) |
| Agent restart | 9 decisions / 4.6 XLM spend history reloaded from disk, daily cap intact |

Ledger after V4 run: 23 entries (receipts + refunds in
one hash chain), verification `ok: true`, head
`cdcf47671d8b90189c2b5437acf0aeb7fd51eda7d152b949a357c1ff6bf608af`.

Clean-clone judge check (fresh directory, fresh Friendbot accounts):
`npm install && npm run setup && npm run demo` → 15/15 checks PASS
(n=8, median 4,722 ms, p95 5,082 ms); `npm test` → 18/18.

## V5 run (2026-12-16, same accounts): USDC path-payment settlement

Invoices now advertise `accepts[]`: exact XLM or exact USDC. The USDC leg is
a DEX `pathPaymentStrictReceive` — the buyer holds only XLM, `sendMax` is
capped at the policy-approved XLM budget, and the seller receives exact USDC.
No captcha faucet involved. Reproduce: `npm run demo:usdc` (8/8 checks PASS).

| Step | Result |
|---|---|
| Seller + buyer USDC trustlines created | [`897a679b…`](https://stellar.expert/explorer/testnet/tx/897a679bacd6b1a4fb78defe76924040d1aa1a3fbff51d1642464a4f4d992126) seller, [`666be848…`](https://stellar.expert/explorer/testnet/tx/666be848a3015fe6dce136be6a79172ed666b6bdc47492e8860111c3c417d476) buyer |
| DEX quote for 0.05 USDC | send ~0.0213526 XLM, within the 0.5 XLM policy budget (testnet DEX price, not a market price) |
| Buy risk-scan, USDC settlement | seller received **exact 0.05 USDC**, settled in 4,598 ms, ledger 6,276,413, tx [`c196b449…`](https://stellar.expert/explorer/testnet/tx/c196b449a253885468b6a5ba1083d395903220ee377dab20dc703b892389bc2d) |
| Seller USDC balance | 0 → 0.05 USDC exactly |
| Receipt | denominated USDC in the same hash-chained ledger (24 entries, `ok: true`) |

Dashboard screenshot run (2026-12-16, same ledger): risk-scan allow +
market-brief human-approved + deep-research deny + summarize settled in
0.03 USDC via path payment (ledger 6,276,417, tx `24993b5e…`) + underpayment
rejected and auto-refunded (refund tx
[`b6fe8524…`](https://stellar.expert/explorer/testnet/tx/b6fe852411f359a7a6e20ca637dc1a5648513fd3cdebfff87787489601a2e9b6)).
Ledger after: 28 entries (23 receipts, 5 refunds), verification `ok: true`.
Screenshot: `docs/dashboard.png`. Tests: 25/25.

Clean-clone judge check V5 (2026-12-16, fresh directory, fresh Friendbot
accounts incl. USDC trustlines from `npm run setup`):
`npm install && npm run setup && npm run demo` → 15/15 PASS
(n=8, median 4,796 ms, p95 5,183 ms); `npm run demo:usdc` → 8/8 PASS
(0.05 USDC settled in 1,776 ms); `npm test` → 25/25.
