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
    model: "@cf/meta/llama-3.1-8b-instruct",
    inputCostPerMTokCents: 2,
    outputCostPerMTokCents: 8,
    maxInputTokens: 8192,
    timeoutMs: 20000
  },
  cheap: {
    provider: "workers-ai",
    model: "@cf/meta/llama-3.1-8b-instruct",
    inputCostPerMTokCents: 2,
    outputCostPerMTokCents: 8,
    maxInputTokens: 8192,
    timeoutMs: 25000
  },
  strong: {
    provider: "ai-gateway",
    model: "workersai/@cf/meta/llama-3.1-70b-instruct",
    inputCostPerMTokCents: 25,
    outputCostPerMTokCents: 75,
    maxInputTokens: 32768,
    timeoutMs: 60000
  }
};

export const CODEX_PROVIDER_TOML = `model_provider = "yuck"
model = "yuck-auto"

[model_providers.yuck]
name = "Yuck"
base_url = "https://api.yuck.dev/v1"
env_key = "YUCK_API_KEY"
wire_api = "responses"
requires_openai_auth = false
supports_websockets = false
`;
