import { randomId } from "./crypto.js";

export async function callProvider(body, route, env) {
  if (env.MOCK_PROVIDER === "true" || (!env.AI && !env.AI_GATEWAY_URL)) {
    return mockResponse(body, route);
  }

  if (route.provider === "workers-ai" && env.AI) {
    const messages = toMessages(body);
    const maxTokens = maxProviderTokens(body);
    const input = route.providerModel.includes("/zai-org/") ? {
      prompt: messages.map((message) => message.content).join("\n\n"),
      temperature: body.temperature ?? 0.2
    } : {
      messages,
      max_tokens: maxTokens,
      temperature: body.temperature ?? 0.2
    };
    const result = await env.AI.run(route.providerModel, input);
    const text = providerText(result);
    return responseEnvelope(text, route);
  }

  if (env.AI_GATEWAY_URL) {
    const gatewayResponse = await fetch(env.AI_GATEWAY_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "cf-aig-collect-log": "false",
        ...(env.AI_GATEWAY_TOKEN ? { authorization: `Bearer ${env.AI_GATEWAY_TOKEN}` } : {})
      },
      body: JSON.stringify({ ...body, model: route.providerModel })
    });
    if (!gatewayResponse.ok) {
      throw new ProviderError("provider_error", gatewayResponse.status, await gatewayResponse.text());
    }
    return gatewayResponse.json();
  }

  throw new ProviderError("provider_unconfigured", 503, "No Workers AI or AI Gateway binding configured.");
}

function maxProviderTokens(body) {
  const requested = Number(body.max_output_tokens ?? body.max_tokens ?? 1024);
  if (!Number.isFinite(requested) || requested <= 0) return 1024;
  return Math.max(64, Math.floor(requested));
}

export function toMessages(body) {
  const messages = [];
  if (body.instructions) messages.push({ role: "system", content: body.instructions });
  if (typeof body.input === "string") messages.push({ role: "user", content: body.input });
  if (Array.isArray(body.input)) {
    for (const item of body.input) {
      if (typeof item === "string") messages.push({ role: "user", content: item });
      else if (item?.role && typeof item?.content === "string") messages.push({ role: item.role, content: item.content });
      else if (item?.role && Array.isArray(item?.content)) {
        messages.push({
          role: item.role,
          content: item.content.map((part) => part?.text ?? part?.content ?? "").join("\n")
        });
      }
    }
  }
  return messages.length ? messages : [{ role: "user", content: "Continue." }];
}

export function responseEnvelope(text, route) {
  const outputTokens = Math.max(1, Math.ceil(text.length / 4));
  return {
    id: randomId("resp"),
    object: "response",
    created_at: Math.floor(Date.now() / 1000),
    status: "completed",
    model: route.alias,
    output: [
      {
        id: randomId("msg"),
        type: "message",
        status: "completed",
        role: "assistant",
        content: [
          {
            type: "output_text",
            text,
            annotations: []
          }
        ]
      }
    ],
    usage: {
      input_tokens: route.approxInputTokens,
      output_tokens: outputTokens,
      total_tokens: route.approxInputTokens + outputTokens
    },
    yuck: {
      provider_model: route.providerModel,
      route_reason: route.reason,
      estimated_cost_cents: route.estimatedCostCents
    }
  };
}

export function providerText(result) {
  if (typeof result === "string") return result;
  const direct = result?.response ?? result?.text ?? result?.output_text ?? result?.result?.response ?? result?.result?.text;
  if (typeof direct === "string" && direct.length > 0) return direct;
  const choice = result?.choices?.[0];
  const choiceText = choice?.message?.content ?? choice?.text ?? choice?.delta?.content;
  if (typeof choiceText === "string") return choiceText;
  const output = result?.output?.[0]?.content?.[0]?.text ?? result?.result?.output?.[0]?.content?.[0]?.text;
  if (typeof output === "string") return output;
  return "";
}

function mockResponse(_body, route) {
  return responseEnvelope(`Yuck mock response via ${route.providerModel}.`, route);
}

export class ProviderError extends Error {
  code: string;
  status: number;

  constructor(code: string, status: number, message: string) {
    super(message);
    this.code = code;
    this.status = status;
  }
}
