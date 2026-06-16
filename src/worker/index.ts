import { authenticate, createUserApiKey } from "../auth.js";
import { randomId, requestFingerprint, sha256Hex } from "../crypto.js";
import { getCreditBalanceCents, refundCredits, reserveCredits } from "../ledger.js";
import { callProvider, ProviderError } from "../responses.js";
import { fallbackRoute, listModels, routeRequest } from "../router.js";
import { installScript } from "./install.js";
export { RateLimitAndCredits } from "./rate-limit-and-credits.js";

export default {
  async fetch(request, env, ctx) {
    try {
      return await handleRequest(request, env, ctx);
    } catch (error) {
      console.error(error);
      return jsonError("internal_error", "Unexpected Yuck error.", 500);
    }
  },

  async queue(batch, env) {
    for (const message of batch.messages) {
      if (env.DB && message.body?.type === "usage") {
        await recordUsage(env.DB, message.body.record);
      }
      message.ack();
    }
  }
};

export async function handleRequest(request: Request, env: any, ctx: any = { waitUntil() {} }) {
  const url = new URL(request.url);

  if (request.method === "GET" && url.pathname === "/install.sh") {
    return new Response(installScript(url.origin), {
      headers: {
        "content-type": "text/x-shellscript; charset=utf-8",
        "cache-control": "public, max-age=300"
      }
    });
  }

  if (request.method === "GET" && url.pathname.match(/^\/releases\/[^/]+\/yuck\.mjs$/)) {
    const version = url.pathname.split("/")[2];
    const key = version === "latest" ? "releases/latest/yuck.mjs" : `releases/${version}/yuck.mjs`;
    const artifact = await env.ROUTE_CACHE?.get(key);
    if (!artifact) return jsonError("artifact_not_found", "Yuck CLI artifact not found.", 404);
    return new Response(artifact, {
      headers: {
        "content-type": "application/javascript; charset=utf-8",
        "cache-control": version === "latest" ? "public, max-age=300" : "public, max-age=31536000, immutable"
      }
    });
  }

  if (request.method === "GET" && url.pathname === "/v1/models") {
    return Response.json({ object: "list", data: listModels() });
  }

  if (request.method === "GET" && url.pathname === "/v1/yuck/health") {
    return Response.json({ ok: true, service: "yuck-api", environment: env.ENVIRONMENT ?? "unknown" });
  }

  if (request.method === "POST" && url.pathname === "/v1/yuck/auth/device") {
    return createDeviceSession(env);
  }

  if (request.method === "POST" && url.pathname === "/v1/yuck/auth/token") {
    return exchangeDeviceToken(request, env);
  }

  if (request.method === "GET" && url.pathname === "/v1/yuck/auth/approve") {
    return approvePage(url);
  }

  if (request.method === "POST" && url.pathname === "/v1/yuck/auth/approve") {
    return approveDeviceSession(request, env);
  }

  if (request.method === "GET" && url.pathname === "/v1/yuck/usage") {
    const auth = await requireAuth(request, env);
    if (auth instanceof Response) return auth;
    return usageResponse(env, auth);
  }

  if (request.method === "POST" && url.pathname === "/v1/responses") {
    const auth = await requireAuth(request, env);
    if (auth instanceof Response) return auth;
    return handleResponses(request, env, ctx, auth);
  }

  return jsonError("not_found", "Route not found.", 404);
}

async function handleResponses(request, env, ctx, auth) {
  const startedAt = Date.now();
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return jsonError("bad_request", "Expected JSON request body.", 400);

  const limiter = await checkRateLimit(env, auth);
  if (!limiter.ok) return jsonError("rate_limited", "Rate limit exceeded.", 429, limiter);

  const health = await readHealth(env);
  const route = routeRequest(body, { health });
  const requestId = randomId("req");
  const requestHash = await requestFingerprint(body);
  const reservation = await reserveCredits(env.DB, auth.userId, auth.projectId, requestId, route.estimatedCostCents);

  if (!reservation.ok) {
    return jsonError("insufficient_credits", "Yuck credits exhausted.", 402, {
      balance_cents: reservation.balanceCents,
      required_cents: reservation.requiredCents
    });
  }

  try {
    const result = await callProviderWithFallback(body, route, env);
    if (result.route.estimatedCostCents < route.estimatedCostCents) {
      await refundCredits(env.DB, auth.userId, auth.projectId, requestId, route.estimatedCostCents - result.route.estimatedCostCents);
    }
    const record = usageRecord(auth, requestId, requestHash, result.route, result.response, "completed", Date.now() - startedAt);
    enqueueUsage(env, ctx, record);
    const headers = {
      "x-yuck-request-id": requestId,
      "x-yuck-provider-model": result.route.providerModel,
      "x-yuck-route-reason": result.route.reason,
      "x-yuck-fallback": result.fallbackUsed ? "true" : "false"
    };
    if (body.stream === true) return streamResponse(result.response, headers);
    return Response.json(result.response, { headers });
  } catch (error) {
    await refundCredits(env.DB, auth.userId, auth.projectId, requestId, route.estimatedCostCents);
    const status = error instanceof ProviderError ? error.status : 502;
    const code = error instanceof ProviderError ? error.code : "provider_error";
    const record = usageRecord(auth, requestId, requestHash, route, null, "failed", Date.now() - startedAt, code);
    enqueueUsage(env, ctx, record);
    return jsonError(code, "Provider request failed.", status);
  }
}

async function callProviderWithFallback(body, route, env) {
  try {
    return { response: await callProvider(body, route, env), route, fallbackUsed: false };
  } catch (error) {
    const code = error instanceof ProviderError ? error.code : "provider_error";
    const nextRoute = fallbackRoute(body, route, code);
    if (!nextRoute) throw error;
    return { response: await callProvider(body, nextRoute, env), route: nextRoute, fallbackUsed: true };
  }
}

async function requireAuth(request, env) {
  const auth = await authenticate(request, env);
  if (!auth) return jsonError("unauthorized", "Missing or invalid Yuck API key.", 401);
  return auth;
}

async function usageResponse(env, auth) {
  const balanceCents = await getCreditBalanceCents(env.DB, auth.userId);
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS request_count,
            COALESCE(SUM(estimated_cost_cents), 0) AS spend_cents,
            COALESCE(SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END), 0) AS failures
     FROM usage_records WHERE user_id = ?`
  ).bind(auth.userId).first();
  const requestCount = Number(row?.request_count ?? 0);
  const failures = Number(row?.failures ?? 0);
  return Response.json({
    user_id: auth.userId,
    project_id: auth.projectId,
    credits_cents: balanceCents,
    spend_cents: Number(row?.spend_cents ?? 0),
    request_count: requestCount,
    failure_rate: requestCount ? failures / requestCount : 0
  });
}

async function createDeviceSession(env) {
  const deviceCode = randomId("dev");
  const userCode = randomUserCode();
  const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();
  await env.DB.prepare(
    "INSERT INTO device_sessions (device_code, user_code, status, expires_at) VALUES (?, ?, ?, ?)"
  ).bind(deviceCode, userCode, "pending", expiresAt).run();
  const authBase = env.AUTH_BASE_URL ?? env.PUBLIC_BASE_URL ?? "https://api.yuck.dev";
  return Response.json({
    device_code: deviceCode,
    user_code: userCode,
    verification_uri: `${authBase}/v1/yuck/auth/approve`,
    verification_uri_complete: `${authBase}/v1/yuck/auth/approve?user_code=${encodeURIComponent(userCode)}`,
    expires_in: 600,
    interval: 2
  });
}

async function exchangeDeviceToken(request, env) {
  const body = await request.json().catch(() => ({}));
  const row = await env.DB.prepare("SELECT * FROM device_sessions WHERE device_code = ?").bind(body.device_code ?? "").first();
  if (!row) return jsonError("invalid_device_code", "Unknown device code.", 400);
  if (new Date(row.expires_at).getTime() < Date.now()) return jsonError("expired_token", "Device code expired.", 400);

  if (row.status === "pending" && env.AUTH_DEV_MODE === "true") {
    await approveDeviceCode(env, row.user_code, "dev@yuck.local");
  }

  const refreshed = await env.DB.prepare("SELECT * FROM device_sessions WHERE device_code = ?").bind(body.device_code).first();
  if (refreshed.status !== "approved") return jsonError("authorization_pending", "Browser approval pending.", 428);
  return Response.json({
    access_token: refreshed.api_key_plaintext,
    token_type: "bearer",
    api_key_prefix: refreshed.api_key_plaintext.slice(0, 14)
  });
}

function approvePage(url) {
  const userCode = url.searchParams.get("user_code") ?? "";
  return new Response(`<!doctype html>
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Approve Yuck CLI</title>
<form method="post" action="/v1/yuck/auth/approve">
  <h1>Approve Yuck CLI</h1>
  <label>Code <input name="user_code" value="${escapeHtml(userCode)}"></label>
  <label>Email <input name="email" value="dev@yuck.local"></label>
  <button type="submit">Approve</button>
</form>`, { headers: { "content-type": "text/html; charset=utf-8" } });
}

async function approveDeviceSession(request, env) {
  const form = await request.formData();
  const userCode = String(form.get("user_code") ?? "");
  const email = String(form.get("email") ?? "dev@yuck.local");
  const result = await approveDeviceCode(env, userCode, email);
  if (!result.ok) return jsonError(result.code, result.message, result.status);
  return new Response("Yuck CLI approved. You can return to terminal.", {
    headers: { "content-type": "text/plain; charset=utf-8" }
  });
}

async function approveDeviceCode(env, userCode, email) {
  const row = await env.DB.prepare("SELECT * FROM device_sessions WHERE user_code = ?").bind(userCode).first();
  if (!row) return { ok: false, code: "invalid_user_code", message: "Unknown user code.", status: 400 };
  if (new Date(row.expires_at).getTime() < Date.now()) {
    return { ok: false, code: "expired_token", message: "Device code expired.", status: 400 };
  }
  const key = await createUserApiKey(env, email, "Yuck CLI");
  await env.DB.prepare(
    "UPDATE device_sessions SET status = ?, user_id = ?, api_key_id = ?, api_key_plaintext = ?, approved_at = CURRENT_TIMESTAMP WHERE user_code = ?"
  ).bind("approved", key.userId, key.keyId, key.apiKey, userCode).run();
  return { ok: true };
}

async function checkRateLimit(env, auth) {
  if (!env.LIMITER) return { ok: true };
  const id = env.LIMITER.idFromName(`user:${auth.userId}`);
  const stub = env.LIMITER.get(id);
  const response = await stub.fetch("https://limiter.local/check", {
    method: "POST",
    body: JSON.stringify({ limit: 60, windowMs: 60_000 })
  });
  return response.json();
}

async function readHealth(env) {
  if (!env.ROUTE_CACHE) return {};
  const raw = await env.ROUTE_CACHE.get("model-health");
  if (!raw) return {};
  return JSON.parse(raw);
}

function enqueueUsage(env, ctx, record) {
  if (env.TELEMETRY_QUEUE) {
    ctx.waitUntil(env.TELEMETRY_QUEUE.send({ type: "usage", record }));
  } else {
    ctx.waitUntil(recordUsage(env.DB, record));
  }
}

function usageRecord(auth, requestId, requestHash, route, response, status, latencyMs, errorCode = null) {
  const usage = response?.usage ?? {};
  return {
    id: randomId("usage"),
    userId: auth.userId,
    projectId: auth.projectId,
    requestId,
    requestHash,
    modelAlias: route.alias,
    providerModel: route.providerModel,
    routeReason: route.reason,
    status,
    inputTokens: Number(usage.input_tokens ?? route.approxInputTokens ?? 0),
    outputTokens: Number(usage.output_tokens ?? 0),
    estimatedCostCents: route.estimatedCostCents,
    latencyMs,
    errorCode
  };
}

function streamResponse(response, headers) {
  const text = response.output?.[0]?.content?.[0]?.text ?? "";
  const item = response.output?.[0] ?? {
    id: randomId("msg"),
    type: "message",
    status: "completed",
    role: "assistant",
    content: []
  };
  const part = item.content?.[0] ?? { type: "output_text", text, annotations: [] };
  const events = [
    ["response.created", { type: "response.created", response: { ...response, status: "in_progress", output: [] } }],
    ["response.in_progress", { type: "response.in_progress", response: { ...response, status: "in_progress", output: [] } }],
    ["response.output_item.added", { type: "response.output_item.added", output_index: 0, item: { ...item, content: [] } }],
    ["response.content_part.added", { type: "response.content_part.added", item_id: item.id, output_index: 0, content_index: 0, part: { ...part, text: "" } }],
    ["response.output_text.delta", { type: "response.output_text.delta", item_id: item.id, output_index: 0, content_index: 0, delta: text }],
    ["response.output_text.done", { type: "response.output_text.done", item_id: item.id, output_index: 0, content_index: 0, text }],
    ["response.content_part.done", { type: "response.content_part.done", item_id: item.id, output_index: 0, content_index: 0, part }],
    ["response.output_item.done", { type: "response.output_item.done", output_index: 0, item }],
    ["response.completed", { type: "response.completed", response }]
  ];
  const body = `${events.map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`).join("")}data: [DONE]\n\n`;
  return new Response(body, {
    headers: {
      ...headers,
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache"
    }
  });
}

async function recordUsage(db, record) {
  await db.prepare(
    `INSERT INTO usage_records
     (id, user_id, project_id, request_id, request_hash, model_alias, provider_model, route_reason, status,
      input_tokens, output_tokens, estimated_cost_cents, latency_ms, error_code)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    record.id,
    record.userId,
    record.projectId ?? null,
    record.requestId,
    record.requestHash,
    record.modelAlias,
    record.providerModel,
    record.routeReason,
    record.status,
    record.inputTokens,
    record.outputTokens,
    record.estimatedCostCents,
    record.latencyMs,
    record.errorCode
  ).run();
}

function jsonError(code: string, message: string, status: number, details: any = undefined) {
  return Response.json({ error: { code, message, details } }, { status });
}

function randomUserCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  for (const byte of bytes) code += chars[byte % chars.length];
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;"
  })[char]);
}
