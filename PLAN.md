# OrbitGuard — Stellar Hacks: Full Orbit 参赛计划

开工：2026-12-15（提交期 12-15 00:00 – 12-30 04:00 CST）
目标：12-28 前达到可提交状态（V5），Ben 本人建 GitHub 仓库 + DoraHacks 提交。

## 竞赛事实（核实于 2026-12-15）
- 奖池 $10,000 XLM，前十名（1st $3,000 … 6–10th 各 $400），获奖后 14 天内 Didit 验证。
- 评审 100 分：Working product 30 / Innovation 25 / Market fit 25 / Code quality 20。
- 官方 mixtape 点名：x402 / MPP agent payments 已上 mainnet，Stellar Skills / Building with AI 鼓励 AI 助手开发。
- DoraHacks 页面 2026-12-15 实查：Hackers 764，Builds 93，**提交列表私有**（"Submissions are set private"），看不到竞品标题。V5 对照改用官方 x402 示例 + 通用赢家规律；截止前再查一次列表是否公开。
- SDK：`@stellar/stellar-sdk` v17.5.0（Node >=22.12）。Testnet Horizon `horizon-testnet.stellar.org`，Soroban RPC `soroban-testnet.stellar.org`（实测 healthy），Friendbot 免费注资。
- x402 官方路径默认 USDC（SEP-41 SAC `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`），但 testnet USDC 只能走 Circle faucet（验证码、不可脚本化）；实测 testnet DEX 有 USDC 流动性（path payment 可达），但评委复现依赖该流动性，不可靠。

## 产品定版：OrbitGuard
**一句话：给 AI agent 的带护栏钱包 + 按调用付费的服务市场——agent 在预算策略内自动付费买 API 服务，每笔结算在 Stellar 上可验证，每张收据哈希链留证。**

为什么不是又一个 x402 demo（创新点）：
1. 官方 x402 示例解决"怎么付"；没人解决"agent 该不该付、付多少、事后怎么审计"。OrbitGuard 的核心是**策略引擎**（单笔上限/日上限/白名单/速率/审批阈值，确定性评分、拒绝必给理由）+ **证据收据**（哈希链账本，链上 tx 与本地收据双向可验）。
2. HTTP 402 挑战-应答流程与 x402 同构（402 → 价格 → 付费 → 交付），结算层用 Stellar 原生支付（memo 绑定发票），testnet 上评委零验证码、一条命令真跑通；资产可配置（XLM 默认，USDC 路径已验证可达并写进 roadmap 对接 x402/MPP facilitator）。
3. 卖家侧是真市场：3 个确定性付费服务（风险扫描/摘要/线索评分）+ 目录发现 + 防重放/防少付/发票过期校验，全部有测试和链上证据。

市场故事：agent 经济的瓶颈从"能不能付"变成"敢不敢让它自己付"。企业给 agent 发钱包前需要预算护栏和审计账本——这正是 OrbitGuard。Stellar 低费率+5 秒结算使按调用微付费成立。

## V1–V5 迭代（每版先列否定清单）
- **V1 能跑**：402 流程 + testnet 真支付 + 1 个服务。
  否定：单服务像 demo；无策略=和 x402 示例无区别；无证据=评委确认不了。
- **V2 补公式缺项**：3 服务目录、策略引擎（5 条规则+理由）、防重放/少付/过期、仪表盘。
  否定：没有量化证据；README 无运行验证；标题无数字。
- **V3 验证证据**：testnet 全流程证据跑（3 笔成功+1 笔策略拒绝+1 笔重放拒绝+1 笔少付拒绝，tx 哈希入 EVIDENCE.md/README）、单元测试、干净目录 clone 复跑、结算耗时实测。
  否定：评委视角——第一眼看不懂价值；无视频；代码结构/注释质量。
- **V4 自我挑战**：假设评委只给 3 分钟：README 首屏一句话+证据表+一条命令；假设对手做真 x402 facilitator：我们补 USDC path-payment 结算选项 + x402 兼容说明；安全自查（密钥、重放、发票伪造、金额精度）。
  否定：仪表盘丑=不像产品；无 demo 视频丢分；提交文案无证据数字。
- **V5 对照补短板**：对照官方 x402 demo/往届 Stellar Hacks 赢家（列表私有时的替代对照）补：demo 视频（90 秒）、仪表盘打磨、提交文案标题带证据、截止前复查竞品列表。

## 分工
- Muse：全部代码、测试、证据、README、提交文案、视频素材。
- Ben（必须本人）：① GitHub 建公开仓库（建议名 `orbitguard-stellar-agent-payments`）并把仓库加入 GitHub App 选择；② DoraHacks 最终提交（12-30 04:00 前，建议 12-28）；③ 获奖后 Didit 验证。
- 红线：不花真钱（testnet）、不注册新账号、不发 X、密钥不进仓库/聊天/日志。

## 进度（2026-12-15 开工日）
- V1–V3 已完成并本地提交（b0ca6a3）：3 服务市场 + 策略引擎 + 哈希链收据 + 仪表盘；testnet 证据跑 7/7（3 结算 2.6–4.1s、策略拒绝、重放 409、少付 402）；11/11 测试；干净目录新账户复跑 7/7；仪表盘截图 docs/dashboard.png；提交文案 SUBMISSION.md、视频脚本 docs/demo-script.md。
- 待 V4：demo 视频录制；USDC path-payment 结算选项评估（防对手真 x402）；README 首屏再打磨。
- 待 V5：截止前复查 DoraHacks 竞品列表是否公开（12-15 为私有，93 builds/764 hackers）；对照补短板；Ben 建仓库+推送；12-28 前提交。

## V4 自我否定轮（2026-12-15）
敌对评委打分 V3：Working 21/30、Innovation 16/25、Market 13/25、Code 13/20，总分 63/100。
否定清单（最弱在前）：
1. needs-approval 是死胡同——只停不停办，审批流不存在（Market/Working）。
2. agent 历史只在内存，重启即清零日上限，护栏可绕过（Working/Code）。
3. 卖家收错金额不退——少付/多付的钱被吞，稳定币无 chargeback 时这是信任硬伤（Market）。
4. 只验 amount ≥ price，多付静默接受，被操纵的 agent 可超支（Innovation/Working）。
5. replay 检查在 await verify 之前，并发双交付可双过（Code）。
6. /api/decisions 无鉴权，任何人可伪造仪表盘决策记录（Code）。
7. 证据只有 3 笔结算、无延迟统计；Market 无数字无来源；README 首屏无证据数字。
8. 无 LICENSE 文件（README 声称 MIT）、无 CI、版本 0.3.0 与标题 v3 不一致感。

V4 修复（全部落地并验证）：
- 审批流端到端：market-brief 1.8 XLM（超 1.5 阈值、低于 2 上限）→ 人工批准 → 链上结算；批准计入日上限；无审批人/被拒则不付款（测试覆盖）。
- 历史持久化 JSONL，重启后 9 条决策/4.6 XLM 仍计入日上限（demo 实测）。
- 精确金额验证（x402 exact 语义）：少付/多付均 402 拒绝 + 卖家自动链上退款，退款入同一哈希链账本（demo 两笔退款 tx 入 EVIDENCE）。
- replay 竞态修复：tx 哈希在 await 前同步预留；并发双交付测试恰一胜（200+409）。
- decisions 端点 token 鉴权（setup 生成 REPORT_TOKEN），伪造 401 测试。
- 证据扩到 8 笔结算：median 4,695ms / p95 5,558ms；干净目录新账户复跑 15/15 PASS（median 4,722ms）。
- Market 数字带来源入 README：x402 ~199M 笔/$52.7M 但可识别 agent 占比仅 0.6–7.5%（TRM）；仅 5% 企业有完整 agent 控制（BCG）；Stellar Q3 2026 支付量 $29.22B、均费 ~$0.0003（Blockworks）；p-card 类比+无 chargeback 论点（TMLS）。
- LICENSE、CI workflow、版本 0.4.0、测试 11→18 全过。

V4 自评：Working 25/30、Innovation 18/25、Market 17/25、Code 16/20，总分 76/100。
竞品可见性复查（2026-12-15）：DoraHacks 公开页仍看不到提交列表/标题（JS 渲染或私有，公开抓取 18 行无 buidls）；第三方人数互相矛盾不可信。V5 前需登录态浏览器再查，或继续以官方 x402 示例为对照。

V5 待办：demo 视频录制（脚本需更新到 V4 场景）；仪表盘截图重拍（含 approved/refund）；USDC path-payment 结算选项评估；提交文案终版；Ben 建仓库推送；12-28 前提交。

## V5 完成（2026-12-16）
- USDC path-payment 结算选项落地并真跑：发票 `accepts[]`（精确 XLM 或精确 USDC），
  买家只花 XLM（sendMax 封顶策略预算）、卖家收到精确 USDC，绕开验证码 faucet；
  验证查 asset code+issuer+精确金额，错额 USDC 可退款。证据 tx c196b449… 入 EVIDENCE。
- demo 脚本更新到 V4/V5 场景（审批/拒绝/退款/USDC，90 秒分镜+旁白原文）。
- 仪表盘重拍 docs/dashboard.png：真实运行数据（23 结算、13.1 XLM+0.08 USDC、
  5 退款、allow/approved/deny、USDC 收据），已目检。
- 提交文案终版 SUBMISSION.md（标题带 USDC+25/25 证据，Ben 逐步点击说明）。
- 测试 18→25 全过；干净克隆新账户：demo 15/15（median 4,796ms）、demo:usdc 8/8、test 25/25。
- 剩余阻塞（Ben 本人）：建 GitHub 公开仓库 + 加入 App 选择 → Muse 推送；
  录 demo 视频（脚本已备）；DoraHacks 提交（建议 12-28，截止 12-30 04:00 CST）。
  竞品列表仍私有/不可见，截止前登录态再查一次。
