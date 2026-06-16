import assert from "node:assert/strict";
import test from "node:test";
import { createUserApiKey } from "../src/auth.js";
import { handleRequest } from "../src/worker/index.js";
import { FakeD1 } from "./helpers/fake-d1.js";

test("GET /v1/models returns direct Cloudflare model ids", async () => {
  const response = await handleRequest(new Request("https://api.yuck.dev/v1/models"), env());
  const body: any = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(body.data.map((model) => model.id), [
    "kimi-k2.7-code",
    "glm-4.7-flash",
    "gpt-oss-120b",
    "llama-4-scout-17b-16e-instruct",
    "glm-5.2",
    "kimi-k2.6",
    "gemma-4-26b-a4b-it",
    "nemotron-3-120b-a12b"
  ]);
});

test("POST /v1/responses uses mock provider and records metadata only", async () => {
  const testEnv = env();
  const key = await createUserApiKey(testEnv, "api@yuck.local");
  const response = await handleRequest(new Request("https://api.yuck.dev/v1/responses", {
    method: "POST",
    headers: {
      authorization: `Bearer ${key.apiKey}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({ model: "glm-4.7-flash", input: "fix typo" })
  }), testEnv, waitCtx());

  const body: any = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.status, "completed");
  assert.equal(testEnv.DB.usageRecords.length, 1);
  assert.equal(testEnv.DB.usageRecords[0].request_hash.length, 64);
  assert.equal("prompt" in testEnv.DB.usageRecords[0], false);
});

test("POST /v1/responses streams Responses events when requested", async () => {
  const testEnv = env();
  const key = await createUserApiKey(testEnv, "stream@yuck.local");
  const response = await handleRequest(new Request("https://api.yuck.dev/v1/responses", {
    method: "POST",
    headers: {
      authorization: `Bearer ${key.apiKey}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({ model: "glm-4.7-flash", input: "fix typo", stream: true })
  }), testEnv, waitCtx());

  const text = await response.text();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/event-stream/);
  assert.match(text, /event: response\.output_text\.delta/);
  assert.match(text, /event: response\.completed/);
  assert.match(text, /data: \[DONE\]/);
  assert.equal(testEnv.DB.usageRecords.length, 1);
});

test("credit exhaustion blocks before provider call", async () => {
  const testEnv = env({ DEFAULT_CREDITS_CENTS: 0 });
  const key = await createUserApiKey(testEnv, "empty@yuck.local");
  const response = await handleRequest(new Request("https://api.yuck.dev/v1/responses", {
    method: "POST",
    headers: {
      authorization: `Bearer ${key.apiKey}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({ model: "glm-4.7-flash", input: "fix typo" })
  }), testEnv, waitCtx());

  const body: any = await response.json();
  assert.equal(response.status, 402);
  assert.equal(body.error.code, "insufficient_credits");
  assert.equal(testEnv.DB.usageRecords.length, 0);
});

test("provider failure retries compatible fallback and records one usage event", async () => {
  const calls: string[] = [];
  const testEnv = env({
    MOCK_PROVIDER: "false",
    AI: {
      async run(model) {
        calls.push(model);
        if (calls.length === 1) throw new Error("provider timeout");
        return { response: "fallback ok" };
      }
    }
  });
  const key = await createUserApiKey(testEnv, "fallback@yuck.local");
  const response = await handleRequest(new Request("https://api.yuck.dev/v1/responses", {
    method: "POST",
    headers: {
      authorization: `Bearer ${key.apiKey}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({ model: "glm-5.2", input: "plan a database migration and refactor auth" })
  }), testEnv, waitCtx());

  const body: any = await response.json();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-yuck-fallback"), "true");
  assert.equal(body.output[0].content[0].text, "fallback ok");
  assert.equal(calls.length, 2);
  assert.match(calls[0], /glm/);
  assert.match(calls[1], /glm-4\.7-flash/);
  assert.equal(testEnv.DB.usageRecords.length, 1);
  assert.match(testEnv.DB.usageRecords[0].route_reason, /^provider_fallback_/);
  assert.match(testEnv.DB.usageRecords[0].provider_model, /glm-4\.7-flash/);
});

test("device auth exchanges approved code for Yuck API key in dev mode", async () => {
  const testEnv = env({ AUTH_DEV_MODE: "true" });
  const deviceResponse = await handleRequest(new Request("https://api.yuck.dev/v1/yuck/auth/device", {
    method: "POST"
  }), testEnv);
  const device: any = await deviceResponse.json();

  const tokenResponse = await handleRequest(new Request("https://api.yuck.dev/v1/yuck/auth/token", {
    method: "POST",
    body: JSON.stringify({ device_code: device.device_code })
  }), testEnv);
  const token: any = await tokenResponse.json();

  assert.equal(tokenResponse.status, 200);
  assert.match(token.access_token, /^yuck_/);
});

function env(overrides = {}) {
  return {
    DB: new FakeD1(),
    MOCK_PROVIDER: "true",
    DEFAULT_CREDITS_CENTS: 500,
    AUTH_BASE_URL: "https://api.yuck.dev",
    PUBLIC_BASE_URL: "https://api.yuck.dev",
    ...overrides
  };
}

function waitCtx() {
  return {
    waitUntil(promise) {
      return promise;
    }
  };
}
