// Deterministic spend-policy engine for autonomous agents.
//
// The question x402/MPP answer is "how does an agent pay?".
// The question OrbitGuard answers is "should this agent be allowed to pay,
// how much, and can we prove afterwards what it decided?".
//
// Every evaluation returns allow / deny / needs-approval with machine-readable
// reasons. No randomness, no model calls: same inputs -> same decision.
import { xlmToStroops, stroopsToXlm } from "./money.js";

export const DEFAULT_POLICY = {
  perCallCapXlm: "2",          // hard cap for a single purchase
  dailyCapXlm: "5",            // rolling 24h spend cap
  approvalThresholdXlm: "1.5", // above this, a human must approve
  allowedServices: ["risk-scan", "summarize", "lead-score", "market-brief"],
  allowedSellers: [],          // empty = any seller; fill with G... addresses to pin
  maxCallsPerMinute: 10,       // velocity limit
};

export function evaluatePolicy(policy, intent, history, now = Date.now()) {
  const reasons = [];
  const amount = xlmToStroops(intent.amountXlm);
  const perCallCap = xlmToStroops(policy.perCallCapXlm);
  const dailyCap = xlmToStroops(policy.dailyCapXlm);
  const approvalThreshold = xlmToStroops(policy.approvalThresholdXlm);

  if (amount <= 0n) reasons.push({ code: "invalid_amount", detail: "amount must be positive" });
  if (amount > perCallCap) {
    reasons.push({
      code: "per_call_cap",
      detail: `${intent.amountXlm} XLM exceeds per-call cap ${policy.perCallCapXlm} XLM`,
    });
  }
  if (policy.allowedServices.length && !policy.allowedServices.includes(intent.serviceId)) {
    reasons.push({ code: "service_not_allowed", detail: `service "${intent.serviceId}" is not on the allowlist` });
  }
  if (policy.allowedSellers.length && !policy.allowedSellers.includes(intent.seller)) {
    reasons.push({ code: "seller_not_allowed", detail: `seller ${intent.seller} is not on the allowlist` });
  }

  const dayAgo = now - 24 * 60 * 60 * 1000;
  const spentToday = history
    .filter((h) => (h.decision === "allow" || h.decision === "approved") && h.at >= dayAgo)
    .reduce((sum, h) => sum + xlmToStroops(h.amountXlm), 0n);
  if (spentToday + amount > dailyCap) {
    reasons.push({
      code: "daily_cap",
      detail: `spent ${stroopsToXlm(spentToday)} XLM in 24h; +${intent.amountXlm} would exceed daily cap ${policy.dailyCapXlm} XLM`,
    });
  }

  const minuteAgo = now - 60 * 1000;
  const recentCalls = history.filter((h) => (h.decision === "allow" || h.decision === "approved") && h.at >= minuteAgo).length;
  if (recentCalls >= policy.maxCallsPerMinute) {
    reasons.push({
      code: "velocity_limit",
      detail: `${recentCalls} purchases in the last minute (limit ${policy.maxCallsPerMinute})`,
    });
  }

  if (reasons.length) return { decision: "deny", reasons };
  if (amount > approvalThreshold) {
    return {
      decision: "needs-approval",
      reasons: [{
        code: "approval_threshold",
        detail: `${intent.amountXlm} XLM is above the ${policy.approvalThresholdXlm} XLM auto-approve threshold`,
      }],
    };
  }
  return {
    decision: "allow",
    reasons: [{
      code: "within_policy",
      detail: `${intent.amountXlm} XLM within per-call cap ${policy.perCallCapXlm}, daily cap ${policy.dailyCapXlm} (spent ${stroopsToXlm(spentToday)} in 24h)`,
    }],
  };
}
