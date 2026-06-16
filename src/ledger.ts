import { randomId } from "./crypto.js";

export async function getCreditBalanceCents(db, userId) {
  const row = await db.prepare(
    "SELECT COALESCE(SUM(delta_cents), 0) AS balance FROM credit_ledger WHERE user_id = ?"
  ).bind(userId).first();
  return Number(row?.balance ?? 0);
}

export async function seedCreditsIfEmpty(db, userId, defaultCreditsCents) {
  const existing = await db.prepare("SELECT id FROM credit_ledger WHERE user_id = ? LIMIT 1").bind(userId).first();
  if (existing) return;
  await db.prepare(
    "INSERT INTO credit_ledger (id, user_id, delta_cents, reason) VALUES (?, ?, ?, ?)"
  ).bind(randomId("credit"), userId, Number(defaultCreditsCents), "initial_beta_credits").run();
}

export async function reserveCredits(db, userId, projectId, requestId, cents) {
  const balance = await getCreditBalanceCents(db, userId);
  if (balance < cents) {
    return { ok: false, balanceCents: balance, requiredCents: cents };
  }
  await db.prepare(
    "INSERT INTO credit_ledger (id, user_id, project_id, delta_cents, reason, request_id) VALUES (?, ?, ?, ?, ?, ?)"
  ).bind(randomId("credit"), userId, projectId ?? null, -Math.abs(cents), "request_reservation", requestId).run();
  return { ok: true, balanceCents: balance - cents, requiredCents: cents };
}

export async function refundCredits(db, userId, projectId, requestId, cents) {
  await db.prepare(
    "INSERT INTO credit_ledger (id, user_id, project_id, delta_cents, reason, request_id) VALUES (?, ?, ?, ?, ?, ?)"
  ).bind(randomId("credit"), userId, projectId ?? null, Math.abs(cents), "request_refund", requestId).run();
}
