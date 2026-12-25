# Demo 视频脚本（90 秒，录屏 + 字幕/旁白）— V5 版

录制准备（录之前全部打开、字体放大）：
1. 终端 A：`npm run demo` 已跑完一遍的输出（或现场跑，结算等待可加速剪辑）。
2. 终端 B：`npm run demo:usdc` 输出。
3. 浏览器：仪表盘 `http://localhost:4020`（先 `npm start`，数据含 approved/deny/refund/USDC 收据）。
4. 浏览器标签：stellar.expert 上一笔 USDC path payment tx（c196b449…）和一笔退款 tx。

分镜：
1. (0–10s) 仪表盘全景，扫过 Settled / Revenue (XLM+USDC) / Auto-refunds / Ledger valid 四张卡。
   旁白："x402 lets agents pay. OrbitGuard decides whether they should — and proves what happened."
2. (10–30s) 终端 `npm run demo`：3 笔 PASS 结算逐行出现，放大 settleMs 和 tx 哈希；
   market-brief 行出现 `[human approval] … approved`。
   旁白："Inside policy, the agent buys autonomously. Above the threshold, a human approves first."
3. (30–45s) policy deny 行 + 仪表盘 deny 记录（50 XLM deep-research）。
   旁白："A 50-XLM premium call is denied before payment. No transaction is ever created."
4. (45–60s) replay 409、underpayment 402 + refund tx、overpayment 402 + refund tx 三行。
   旁白："Replays are rejected. Wrong amounts are rejected and auto-refunded on-chain — stablecoin rails have no chargeback, so the refund path is the dispute mechanism."
5. (60–75s) `npm run demo:usdc` 输出 + stellar.expert 的 path payment tx：
   展示卖家收到精确 0.05 USDC、买家只花约 0.021 XLM、sendMax 封顶 0.5。
   旁白："Same invoice, USDC settlement: the buyer sends XLM, the seller receives exact USDC through the DEX — no captcha faucet, capped at the policy budget."
6. (75–90s) README 首屏证据表 + 三条命令。
   旁白："Clone, setup, demo. Judges reproduce everything in three commands. No captcha, no accounts. 25 of 25 tests pass."

剪辑：demo 全程约 60 秒，结算等待加速到 2–4 倍；每行 PASS 出现时短暂停顿；
字幕用上面旁白原文，不要加未验证的数字。
