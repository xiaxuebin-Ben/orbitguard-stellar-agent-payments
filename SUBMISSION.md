# DoraHacks 提交文案终版 V5（Ben 提交时粘贴，GitHub/视频链接待填）

## 标题（带证据）
OrbitGuard v5 — Policy-Guarded Agent Payments on Stellar: 8 Settlements (median 4.7s) + Exact-USDC Path Payment, Human-Approved Purchase, 50-XLM Overspend Denied, Replay/Underpay/Overpay Rejected + Auto-Refunded, 25/25 Tests

## 一句话
x402/MPP answer how an agent pays. OrbitGuard answers whether it should be allowed to — a deterministic spend-policy engine (caps, allowlists, velocity, approval threshold) in front of a pay-per-call service marketplace on Stellar, settling in exact XLM or exact USDC, with hash-chained receipts for audit.

## 描述（粘贴区）
Agent payments went live on Stellar in 2026, but no finance team hands an autonomous agent an unbounded wallet. OrbitGuard is the control plane:

- Seller lists priced API services; every call starts with an HTTP 402 invoice (x402-shaped) advertising two settlement options in `accepts[]`: exact XLM, or exact USDC delivered by a DEX path payment — the buyer sends XLM capped at the policy budget (`sendMax`), the seller receives exact USDC. No captcha faucet, no USDC balance needed on the buyer side.
- Buyer agent policy-checks each invoice (per-call cap, rolling daily cap, service/seller allowlists, velocity limit, human-approval threshold) and pays on Stellar only when allowed or human-approved. Refusals carry machine-readable reasons and create no transaction. Spend history persists across restarts, so the daily cap cannot be reset by restarting.
- Seller verifies payment on-chain (exact amount, destination, invoice-bound memo, USDC code **and issuer**), rejects replays (including concurrent double-delivery) / underpayments / overpayments / expired invoices, auto-refunds wrong-amount payments, delivers, and issues a hash-chained receipt an auditor can verify in both directions.

Evidence (Stellar testnet, reproducible with `npm install && npm run setup && npm run demo`, USDC leg with `npm run demo:usdc`):
- 8 autonomous purchases settled, median 4,695ms / p95 5,558ms (stellar.expert links in README/EVIDENCE.md)
- USDC settlement: seller received exact 0.05 USDC via path payment, buyer quoted 0.0213526 XLM against a 0.5 XLM `sendMax` cap, settled in 4,598ms — tx c196b449…
- 1.8 XLM call above the auto-approve threshold routed to a human approver, approved, settled — tx d25f0657…
- 50 XLM premium call denied by policy before payment, no transaction created
- Replay → HTTP 409; underpayment and overpayment → HTTP 402, nothing delivered, funds auto-refunded on-chain
- 25/25 tests; clean-clone run verified end-to-end with fresh Friendbot accounts (demo 15/15 checks, USDC demo 8/8 checks)

Why this layer: ~199M x402 settlements have run through known facilitators, but only 0.6–7.5% of screened volume looks identifiably agentic (TRM Labs), and only 5% of companies have the full set of agent controls (BCG). Sellers are ready; autonomous buyers are the bottleneck. OrbitGuard implements four of those controls today, and the policy + receipt layers are settlement-agnostic: the same stack fronts x402/MPP USDC in production. Roadmap: x402 + MPP facilitator protocol via OpenZeppelin Channels, Soroban on-chain policy contract, chat/webhook approval transports, seller discovery.

## 链接
- GitHub: （待 Ben 建仓库后填，建议名 orbitguard-stellar-agent-payments）
- Demo 视频: （待录，90 秒脚本见 docs/demo-script.md）
- Testnet 证据: README + EVIDENCE.md 内 stellar.expert 链接

## Ben 操作（本人，逐步点）
1. 建 GitHub 仓库：
   1. 打开 https://github.com/new
   2. Repository name 填 `orbitguard-stellar-agent-payments`
   3. 选 Public。不要勾选 Add a README / .gitignore / license（本地已有，勾了会冲突）
   4. 点 Create repository
   5. 打开 https://github.com/settings/installations ，点 Muse 对应 App 的 Configure，
      在 Repository access 里把新仓库勾上，点 Save（不勾 Muse 推送会 403）
   6. 回到聊天告诉 Muse「仓库建好了」，Muse 推送全部代码并回报链接
2. DoraHacks 提交（建议 12-28，截止 12-30 04:00 CST）：
   1. 打开 Stellar Hacks: Full Orbit 的 DoraHacks 页面，点 Submit / 提交 BUIDL
   2. 标题粘贴上面「标题」，描述粘贴「一句话 + 描述」
   3. GitHub 链接填 Muse 推送后回报的仓库地址，视频链接填录好的 demo
   4. 提交后截图或把提交链接发回聊天，Muse 核对
3. 获奖后 14 天内 Didit 验证（本人）。
