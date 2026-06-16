import assert from "node:assert/strict";
import test from "node:test";
import { createUserApiKey } from "../src/auth.js";
import { handleRequest } from "../src/worker/index.js";
import { FakeD1 } from "./helpers/fake-d1.js";

test("GET /v1/models returns Yuck model aliases", async () => {
  const response = await handleRequest(new Request("https://api.yuck.dev/v1/models"), env());
  const body: any = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(body.data.map((model) => model.id), ["yuck-auto", "yuck-fast", "yuck-cheap", "yuck-strong"]);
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
    body: JSON.stringify({ model: "yuck-auto", input: "fix typo" })
  }), testEnv, waitCtx());

  const body: any = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.status, "completed");
  assert.equal(testEnv.DB.usageRecords.length, 1);
  assert.equal(testEnv.DB.usageRecords[0].request_hash.length, 64);
  assert.equal("prompt" in testEnv.DB.usageRecords[0], false);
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
    body: JSON.stringify({ model: "yuck-auto", input: "fix typo" })
  }), testEnv, waitCtx());

  const body: any = await response.json();
  assert.equal(response.status, 402);
  assert.equal(body.error.code, "insufficient_credits");
  assert.equal(testEnv.DB.usageRecords.length, 0);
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
