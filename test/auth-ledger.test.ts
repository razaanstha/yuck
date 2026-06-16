import assert from "node:assert/strict";
import test from "node:test";
import { authenticate, createUserApiKey } from "../src/auth.js";
import { getCreditBalanceCents, reserveCredits } from "../src/ledger.js";
import { FakeD1 } from "./helpers/fake-d1.js";

test("creates hashed API key and authenticates bearer token", async () => {
  const env = { DB: new FakeD1(), DEFAULT_CREDITS_CENTS: 500 };
  const key = await createUserApiKey(env, "dev@yuck.local");
  const request = new Request("https://api.yuck.dev/v1/yuck/usage", {
    headers: { authorization: `Bearer ${key.apiKey}` }
  });

  const auth = await authenticate(request, env);
  assert.equal(auth.userId, key.userId);
  assert.equal(auth.email, "dev@yuck.local");
  assert.notEqual(env.DB.apiKeys[0].key_hash, key.apiKey);
});

test("reserves credits and rejects over-budget request", async () => {
  const env = { DB: new FakeD1(), DEFAULT_CREDITS_CENTS: 2 };
  const key = await createUserApiKey(env, "budget@yuck.local");

  assert.equal(await getCreditBalanceCents(env.DB, key.userId), 2);
  assert.equal((await reserveCredits(env.DB, key.userId, null, "req_1", 1)).ok, true);
  assert.equal((await reserveCredits(env.DB, key.userId, null, "req_2", 5)).ok, false);
});
