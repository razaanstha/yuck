import assert from "node:assert/strict";
import test from "node:test";
import { classifyRequest, routeRequest } from "../src/router.js";

test("routes simple requests to fast path", () => {
  const body = { model: "yuck-auto", input: "fix typo in README" };
  const route = routeRequest(body);
  assert.equal(route.tier, "fast");
  assert.equal(route.reason, "small_fast_request");
});

test("routes complex planning requests to strong path", () => {
  const body = { model: "yuck-auto", input: "plan a database migration and refactor auth" };
  const route = routeRequest(body);
  assert.equal(route.tier, "strong");
  assert.equal(route.reason, "coding_complexity_keywords");
});

test("falls back when primary model health is down", () => {
  const body = { model: "yuck-strong", input: "large refactor plan" };
  const primary = routeRequest(body);
  const route = routeRequest(body, { health: { [primary.providerModel]: { status: "down" } } });
  assert.equal(route.tier, "fast");
  assert.match(route.reason, /^fallback_/);
});

test("classifies large context as strong", () => {
  const body = { model: "yuck-auto", input: "x".repeat(60_000) };
  assert.equal(classifyRequest(body).tier, "strong");
});
