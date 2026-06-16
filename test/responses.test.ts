import assert from "node:assert/strict";
import test from "node:test";
import { providerText } from "../src/responses.js";

test("extracts provider text from common Workers AI response shapes", () => {
  assert.equal(providerText({ response: "direct" }), "direct");
  assert.equal(providerText({ choices: [{ message: { content: "choice" } }] }), "choice");
  assert.equal(providerText({ output: [{ content: [{ text: "output" }] }] }), "output");
  assert.equal(providerText({ result: { text: "nested" } }), "nested");
});
