export const MODEL_ALIASES = {
  "kimi-k2.7-code": {
    id: "kimi-k2.7-code",
    name: "Kimi K2.7 Code",
    description: "Moonshot AI frontier-scale coding model for agentic workloads."
  },
  "glm-4.7-flash": {
    id: "glm-4.7-flash",
    name: "GLM 4.7 Flash",
    description: "Fast multilingual instruction and tool-calling model."
  },
  "gpt-oss-120b": {
    id: "gpt-oss-120b",
    name: "GPT OSS 120B",
    description: "OpenAI open-weight model for high-reasoning agentic tasks."
  },
  "llama-4-scout-17b-16e-instruct": {
    id: "llama-4-scout-17b-16e-instruct",
    name: "Llama 4 Scout 17B 16E Instruct",
    description: "Meta MoE text and vision model."
  },
  "glm-5.2": {
    id: "glm-5.2",
    name: "GLM 5.2",
    description: "Z.ai flagship agentic coding model."
  },
  "kimi-k2.6": {
    id: "kimi-k2.6",
    name: "Kimi K2.6",
    description: "Moonshot AI frontier-scale agentic model."
  },
  "gemma-4-26b-a4b-it": {
    id: "gemma-4-26b-a4b-it",
    name: "Gemma 4 26B A4B IT",
    description: "Google open model optimized for intelligence per parameter."
  },
  "nemotron-3-120b-a12b": {
    id: "nemotron-3-120b-a12b",
    name: "Nemotron 3 120B A12B",
    description: "NVIDIA hybrid MoE model for agentic AI systems."
  }
};

export const PROVIDER_MODELS = {
  "kimi-k2.7-code": {
    provider: "workers-ai",
    model: "@cf/moonshotai/kimi-k2.7-code",
    inputCostPerMTokCents: 95,
    outputCostPerMTokCents: 400,
    maxInputTokens: 262144,
    timeoutMs: 60000
  },
  "glm-4.7-flash": {
    provider: "workers-ai",
    model: "@cf/zai-org/glm-4.7-flash",
    inputCostPerMTokCents: 6.05,
    outputCostPerMTokCents: 40,
    maxInputTokens: 131072,
    timeoutMs: 30000
  },
  "gpt-oss-120b": {
    provider: "workers-ai",
    model: "@cf/openai/gpt-oss-120b",
    inputCostPerMTokCents: 35,
    outputCostPerMTokCents: 75,
    maxInputTokens: 128000,
    timeoutMs: 60000
  },
  "llama-4-scout-17b-16e-instruct": {
    provider: "workers-ai",
    model: "@cf/meta/llama-4-scout-17b-16e-instruct",
    inputCostPerMTokCents: 27,
    outputCostPerMTokCents: 85,
    maxInputTokens: 131000,
    timeoutMs: 60000
  },
  "glm-5.2": {
    provider: "workers-ai",
    model: "@cf/zai-org/glm-5.2",
    inputCostPerMTokCents: 140,
    outputCostPerMTokCents: 440,
    maxInputTokens: 262144,
    timeoutMs: 60000
  },
  "kimi-k2.6": {
    provider: "workers-ai",
    model: "@cf/moonshotai/kimi-k2.6",
    inputCostPerMTokCents: 95,
    outputCostPerMTokCents: 400,
    maxInputTokens: 262144,
    timeoutMs: 60000
  },
  "gemma-4-26b-a4b-it": {
    provider: "workers-ai",
    model: "@cf/google/gemma-4-26b-a4b-it",
    inputCostPerMTokCents: 10,
    outputCostPerMTokCents: 30,
    maxInputTokens: 256000,
    timeoutMs: 60000
  },
  "nemotron-3-120b-a12b": {
    provider: "workers-ai",
    model: "@cf/nvidia/nemotron-3-120b-a12b",
    inputCostPerMTokCents: 50,
    outputCostPerMTokCents: 150,
    maxInputTokens: 256000,
    timeoutMs: 60000
  },
  fast: {
    provider: "workers-ai",
    model: "@cf/zai-org/glm-4.7-flash",
    inputCostPerMTokCents: 6.05,
    outputCostPerMTokCents: 40,
    maxInputTokens: 131072,
    timeoutMs: 20000
  },
  cheap: {
    provider: "workers-ai",
    model: "@cf/google/gemma-4-26b-a4b-it",
    inputCostPerMTokCents: 10,
    outputCostPerMTokCents: 30,
    maxInputTokens: 256000,
    timeoutMs: 25000
  },
  strong: {
    provider: "workers-ai",
    model: "@cf/zai-org/glm-5.2",
    inputCostPerMTokCents: 140,
    outputCostPerMTokCents: 440,
    maxInputTokens: 262144,
    timeoutMs: 60000
  }
};

export const DEFAULT_MODEL = "glm-5.2";

export const CODEX_PROVIDER_TOML = `model_provider = "yuck"
model = "${DEFAULT_MODEL}"

[model_providers.yuck]
name = "Yuck"
base_url = "https://yuck-api.pandaz.workers.dev/v1"
env_key = "YUCK_API_KEY"
wire_api = "responses"
requires_openai_auth = false
supports_websockets = false
`;
