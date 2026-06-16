import { MODEL_ALIASES, PROVIDER_MODELS } from "./config.js";
import { inputText } from "./crypto.js";

const STRONG_WORDS = /\b(plan|architecture|architect|refactor|migration|security|review|debug|large|complex|multi-file|database|performance)\b/i;
const FAST_WORDS = /\b(fix typo|rename|format|small|quick|one-line|simple)\b/i;

export function listModels() {
  return Object.values(MODEL_ALIASES).map((model) => ({
    id: model.id,
    object: "model",
    created: 1781596800,
    owned_by: "yuck",
    name: model.name,
    description: model.description
  }));
}

export function classifyRequest(body) {
  const text = `${body?.instructions ?? ""}\n${inputText(body?.input)}`;
  const approxTokens = estimateTokens(text);
  const effort = body?.reasoning?.effort ?? body?.reasoning_effort ?? "medium";

  if (body?.model && MODEL_ALIASES[body.model]) return { tier: body.model, reason: `explicit_${body.model}`, approxTokens };
  if (body?.model === "yuck-strong") return { tier: "strong", reason: "explicit_strong", approxTokens };
  if (body?.model === "yuck-fast") return { tier: "fast", reason: "explicit_fast", approxTokens };
  if (body?.model === "yuck-cheap") return { tier: "cheap", reason: "explicit_cheap", approxTokens };
  if (effort === "high" || effort === "xhigh") return { tier: "strong", reason: "high_reasoning_effort", approxTokens };
  if (approxTokens > 12000) return { tier: "strong", reason: "large_context", approxTokens };
  if (STRONG_WORDS.test(text)) return { tier: "strong", reason: "coding_complexity_keywords", approxTokens };
  if (FAST_WORDS.test(text) || approxTokens < 800) return { tier: "fast", reason: "small_fast_request", approxTokens };
  return { tier: "cheap", reason: "default_cost_optimized", approxTokens };
}

export function routeRequest(body: any, options: any = {}) {
  const classification = classifyRequest(body);
  const health = options.health ?? {};
  const primary = PROVIDER_MODELS[classification.tier] ?? PROVIDER_MODELS.cheap;
  const fallbackTier = fallbackTierFor(classification.tier);
  const fallback = PROVIDER_MODELS[fallbackTier];
  const degraded = health[primary.model]?.status === "down";
  const selected = degraded ? fallback : primary;
  const estimatedCostCents = estimateCostCents(classification.approxTokens, body?.max_output_tokens ?? 1024, selected);

  return {
    alias: body?.model && MODEL_ALIASES[body.model] ? body.model : classification.tier,
    tier: degraded ? fallbackTier : classification.tier,
    provider: selected.provider,
    providerModel: selected.model,
    fallbackTier,
    fallbackProvider: fallback.provider,
    fallbackProviderModel: fallback.model,
    reason: degraded ? `fallback_${classification.reason}` : classification.reason,
    approxInputTokens: classification.approxTokens,
    estimatedCostCents,
    timeoutMs: selected.timeoutMs
  };
}

function fallbackTierFor(tier) {
  if (tier === "glm-4.7-flash") return "gemma-4-26b-a4b-it";
  if (tier === "gemma-4-26b-a4b-it") return "glm-4.7-flash";
  if (tier === "fast") return "gemma-4-26b-a4b-it";
  if (tier === "cheap") return "glm-4.7-flash";
  return "glm-4.7-flash";
}

export function fallbackRoute(body: any, route: any, errorCode = "provider_error") {
  if (!route.fallbackProviderModel || route.fallbackProviderModel === route.providerModel) return null;
  const fallback = PROVIDER_MODELS[route.fallbackTier] ?? PROVIDER_MODELS.cheap;
  return {
    ...route,
    tier: route.fallbackTier,
    provider: route.fallbackProvider,
    providerModel: route.fallbackProviderModel,
    reason: `provider_fallback_${errorCode}_${route.reason}`,
    estimatedCostCents: estimateCostCents(route.approxInputTokens, body?.max_output_tokens ?? 1024, fallback),
    timeoutMs: fallback.timeoutMs
  };
}

export function estimateTokens(text) {
  if (!text) return 0;
  return Math.ceil(text.length / 4);
}

export function estimateCostCents(inputTokens, maxOutputTokens, model) {
  const input = (inputTokens / 1_000_000) * model.inputCostPerMTokCents;
  const output = ((maxOutputTokens ?? 0) / 1_000_000) * model.outputCostPerMTokCents;
  return Math.max(1, Math.ceil(input + output));
}
