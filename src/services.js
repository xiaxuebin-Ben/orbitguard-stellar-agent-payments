// Paid services sold in the OrbitGuard marketplace.
//
// Deliberately deterministic and dependency-free: the same input always
// produces the same output, so a buyer agent (or a judge) can verify that
// what was delivered matches what was paid for. In production these slots
// are where a seller plugs in a model call, a data feed, or a compute job —
// the payment and policy layers do not change.

const RISK_SIGNALS = [
  { pattern: /\b(guaranteed|risk[- ]free|100%|double your|get rich)\b/i, flag: "unrealistic_promise", weight: 30 },
  { pattern: /\b(urgent|act now|limited time|expires today|last chance)\b/i, flag: "pressure_tactics", weight: 20 },
  { pattern: /\b(wire transfer|gift card|crypto only|untraceable)\b/i, flag: "suspicious_payment", weight: 25 },
  { pattern: /\b(password|seed phrase|private key|verification code)\b/i, flag: "credential_request", weight: 35 },
  { pattern: /https?:\/\/\d{1,3}(\.\d{1,3}){3}/i, flag: "raw_ip_url", weight: 15 },
  { pattern: /\b(dear customer|dear user|account suspended|verify now)\b/i, flag: "phishing_template", weight: 20 },
];

function riskScan({ text = "" }) {
  const flags = [];
  let score = 0;
  for (const { pattern, flag, weight } of RISK_SIGNALS) {
    if (pattern.test(text)) { flags.push(flag); score += weight; }
  }
  score = Math.min(score, 100);
  return {
    riskScore: score,
    verdict: score >= 50 ? "high" : score >= 20 ? "medium" : "low",
    flags,
    charsScanned: text.length,
  };
}

function summarize({ text = "", maxSentences = 2 }) {
  const sentences = text.replace(/\s+/g, " ").match(/[^.!?]+[.!?]+/g) || [];
  if (!sentences.length) return { summary: text.slice(0, 200), sentencesIn: 0, sentencesOut: 0 };
  const freq = new Map();
  for (const w of text.toLowerCase().match(/[a-z]{4,}/g) || []) freq.set(w, (freq.get(w) || 0) + 1);
  const scored = sentences.map((s, i) => ({
    s: s.trim(), i,
    score: (s.toLowerCase().match(/[a-z]{4,}/g) || []).reduce((a, w) => a + (freq.get(w) || 0), 0),
  }));
  const picked = [...scored].sort((a, b) => b.score - a.score).slice(0, maxSentences)
    .sort((a, b) => a.i - b.i).map((x) => x.s);
  return { summary: picked.join(" "), sentencesIn: sentences.length, sentencesOut: picked.length };
}

function leadScore({ company = "", employees = 0, budgetUsd = 0, timelineDays = 999, hasDecisionMaker = false }) {
  let score = 0;
  const breakdown = {};
  breakdown.size = employees >= 200 ? 25 : employees >= 50 ? 18 : employees >= 10 ? 10 : 4;
  breakdown.budget = budgetUsd >= 50000 ? 30 : budgetUsd >= 10000 ? 20 : budgetUsd >= 1000 ? 10 : 0;
  breakdown.timeline = timelineDays <= 30 ? 25 : timelineDays <= 90 ? 15 : timelineDays <= 180 ? 8 : 0;
  breakdown.decisionMaker = hasDecisionMaker ? 20 : 0;
  score = Object.values(breakdown).reduce((a, b) => a + b, 0);
  return { company, score, grade: score >= 70 ? "A" : score >= 45 ? "B" : score >= 25 ? "C" : "D", breakdown };
}

export const SERVICES = {
  "risk-scan": {
    id: "risk-scan", name: "Text Risk Scan", priceXlm: "0.5", priceUsdc: "0.05",
    description: "Deterministic fraud/phishing signal scan for agent-ingested text. Input: {text}.",
    run: riskScan,
  },
  "summarize": {
    id: "summarize", name: "Extractive Summary", priceXlm: "0.3", priceUsdc: "0.03",
    description: "Extractive summarization with sentence provenance counts. Input: {text, maxSentences}.",
    run: summarize,
  },
  "lead-score": {
    id: "lead-score", name: "B2B Lead Score", priceXlm: "0.8", priceUsdc: "0.08",
    description: "Transparent rule-based lead qualification score with breakdown. Input: {company, employees, budgetUsd, timelineDays, hasDecisionMaker}.",
    run: leadScore,
  },
  "market-brief": {
    id: "market-brief", name: "Market Brief", priceXlm: "1.8", priceUsdc: "0.18",
    description: "Deterministic market-brief scaffold from supplied signals. Priced above the default auto-approve threshold on purpose: a guarded agent must get human approval before buying. Input: {topic, signals[]}.",
    run: ({ topic = "", signals = [] }) => ({
      topic,
      signalCount: signals.length,
      brief: signals.slice(0, 5).map((sig, i) => `${i + 1}. ${String(sig).slice(0, 140)}`),
      verdict: signals.length >= 3 ? "enough-signal" : "thin-signal",
    }),
  },
  "deep-research": {
    id: "deep-research", name: "Deep Research Report", priceXlm: "50", priceUsdc: "5",
    description: "Premium long-form research. Priced above the default agent policy cap on purpose: a guarded agent must refuse it without human approval.",
    run: ({ topic = "" }) => ({ topic, report: `Research stub for "${topic}".` }),
  },
};

export function catalog() {
  return Object.values(SERVICES).map(({ run, ...rest }) => rest);
}
