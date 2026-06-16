import { hashApiKey, newApiKey, randomId } from "./crypto.js";
import { seedCreditsIfEmpty } from "./ledger.js";

export function bearerToken(request) {
  const value = request.headers.get("authorization") ?? "";
  const match = value.match(/^Bearer\s+(.+)$/i);
  return match?.[1] ?? null;
}

export async function authenticate(request, env) {
  const token = bearerToken(request);
  if (!token) return null;
  const keyHash = await hashApiKey(token);
  const row = await env.DB.prepare(
    `SELECT api_keys.id AS key_id, api_keys.user_id, api_keys.project_id, users.email
     FROM api_keys
     JOIN users ON users.id = api_keys.user_id
     WHERE api_keys.key_hash = ? AND api_keys.revoked_at IS NULL`
  ).bind(keyHash).first();
  if (!row) return null;
  await env.DB.prepare("UPDATE api_keys SET last_used_at = CURRENT_TIMESTAMP WHERE id = ?").bind(row.key_id).run();
  return {
    keyId: row.key_id,
    userId: row.user_id,
    projectId: row.project_id,
    email: row.email
  };
}

export async function createUserApiKey(env, email = null, name = "Yuck CLI") {
  const existingUser = email
    ? await env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(email).first()
    : null;
  const userId = existingUser?.id ?? randomId("user");
  const keyId = randomId("ak");
  const apiKey = newApiKey();
  const keyHash = await hashApiKey(apiKey);
  const keyPrefix = apiKey.slice(0, 14);
  if (!existingUser) {
    await env.DB.prepare("INSERT INTO users (id, email) VALUES (?, ?)").bind(userId, email).run();
  }
  await env.DB.prepare(
    "INSERT INTO api_keys (id, user_id, name, key_hash, key_prefix) VALUES (?, ?, ?, ?, ?)"
  ).bind(keyId, userId, name, keyHash, keyPrefix).run();
  await seedCreditsIfEmpty(env.DB, userId, env.DEFAULT_CREDITS_CENTS ?? 500);
  return { userId, keyId, apiKey, keyPrefix };
}
