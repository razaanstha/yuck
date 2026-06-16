const encoder = new TextEncoder();

export function randomId(prefix = "id") {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const value = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${prefix}_${value}`;
}

export function newApiKey() {
  return `yuck_${randomId("key").slice(4)}_${randomId("sec").slice(4)}`;
}

export async function sha256Hex(value) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function hashApiKey(apiKey) {
  return sha256Hex(`yuck-api-key:${apiKey}`);
}

export async function requestFingerprint(body) {
  const redacted = {
    model: body?.model,
    instructions: Boolean(body?.instructions),
    inputShape: summarizeInputShape(body?.input),
    maxOutputTokens: body?.max_output_tokens ?? body?.max_tokens ?? null,
    reasoning: body?.reasoning ?? null
  };
  return sha256Hex(JSON.stringify(redacted));
}

function summarizeInputShape(input) {
  if (typeof input === "string") {
    return { type: "string", length: input.length };
  }
  if (Array.isArray(input)) {
    return {
      type: "array",
      length: input.length,
      textLength: inputText(input).length
    };
  }
  if (input && typeof input === "object") {
    return { type: "object", keys: Object.keys(input).sort() };
  }
  return { type: typeof input };
}

export function inputText(input) {
  if (typeof input === "string") return input;
  if (!Array.isArray(input)) return "";
  return input.map((item) => {
    if (typeof item === "string") return item;
    if (typeof item?.content === "string") return item.content;
    if (Array.isArray(item?.content)) {
      return item.content.map((part) => part?.text ?? part?.content ?? "").join("\n");
    }
    return "";
  }).join("\n");
}
