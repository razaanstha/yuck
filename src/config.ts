export const MODEL_ALIASES = {
  "yuck-auto": {
    id: "yuck-auto",
    name: "Yuck Auto",
    description: "Balanced routing by speed, cost, context, and recent health."
  },
  "yuck-fast": {
    id: "yuck-fast",
    name: "Yuck Fast",
    description: "Lowest-latency route for edits, small questions, and tight loops."
  },
  "yuck-cheap": {
    id: "yuck-cheap",
    name: "Yuck Cheap",
    description: "Lowest-cost route for simple coding work."
  },
  "yuck-strong": {
    id: "yuck-strong",
    name: "Yuck Strong",
    description: "Higher-capability route for planning, refactors, and long context."
  }
};

export const PROVIDER_MODELS = {
  fast: {
    provider: "workers-ai",
    model: "@cf/meta/llama-3.2-3b-instruct",
    inputCostPerMTokCents: 6,
    outputCostPerMTokCents: 34,
    maxInputTokens: 80000,
    timeoutMs: 20000
  },
  cheap: {
    provider: "workers-ai",
    model: "@cf/meta/llama-3.2-3b-instruct",
    inputCostPerMTokCents: 6,
    outputCostPerMTokCents: 34,
    maxInputTokens: 80000,
    timeoutMs: 25000
  },
  strong: {
    provider: "workers-ai",
    model: "@cf/mistralai/mistral-small-3.1-24b-instruct",
    inputCostPerMTokCents: 36,
    outputCostPerMTokCents: 56,
    maxInputTokens: 128000,
    timeoutMs: 60000
  }
};

export const CODEX_PROVIDER_TOML = `model_provider = "yuck"
model = "yuck-auto"

[model_providers.yuck]
name = "Yuck"
base_url = "https://yuck-api.pandaz.workers.dev/v1"
env_key = "YUCK_API_KEY"
wire_api = "responses"
requires_openai_auth = false
supports_websockets = false
`;
