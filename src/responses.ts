import { randomId } from "./crypto.js";

export async function callProvider(body, route, env) {
  if (env.MOCK_PROVIDER === "true" || (!env.AI && !env.AI_GATEWAY_URL)) {
    return mockResponse(body, route);
  }

  if (route.provider === "workers-ai" && env.AI) {
    const messages = toMessages(body);
    const result = await env.AI.run(route.providerModel, {
      messages,
      max_tokens: body.max_output_tokens ?? body.max_tokens ?? 1024,
      temperature: body.temperature ?? 0.2
    });
    const text = result?.response ?? result?.text ?? "";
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
