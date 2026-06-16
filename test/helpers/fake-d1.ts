export class FakeD1 {
  users: any[];
  apiKeys: any[];
  creditLedger: any[];
  usageRecords: any[];
  deviceSessions: any[];

  constructor() {
    this.users = [];
    this.apiKeys = [];
    this.creditLedger = [];
    this.usageRecords = [];
    this.deviceSessions = [];
  }

  prepare(sql) {
    return new FakeStatement(this, sql);
  }
}

class FakeStatement {
  db: FakeD1;
  sql: string;
  values: any[];

  constructor(db: FakeD1, sql: string) {
    this.db = db;
    this.sql = sql.replace(/\s+/g, " ").trim();
    this.values = [];
  }

  bind(...values: any[]) {
    this.values = values;
    return this;
  }

  async first() {
    const sql = this.sql;
    const v = this.values;

    if (sql.startsWith("SELECT id FROM users WHERE email")) {
      return this.db.users.find((user) => user.email === v[0]) ?? null;
    }

    if (sql.startsWith("SELECT api_keys.id AS key_id")) {
      const key = this.db.apiKeys.find((item) => item.key_hash === v[0] && !item.revoked_at);
      if (!key) return null;
      const user = this.db.users.find((item) => item.id === key.user_id);
      return { key_id: key.id, user_id: key.user_id, project_id: key.project_id, email: user?.email ?? null };
    }

    if (sql.startsWith("SELECT COALESCE(SUM(delta_cents)")) {
      const balance = this.db.creditLedger
        .filter((row) => row.user_id === v[0])
        .reduce((sum, row) => sum + row.delta_cents, 0);
      return { balance };
    }

    if (sql.startsWith("SELECT id FROM credit_ledger")) {
      return this.db.creditLedger.find((row) => row.user_id === v[0]) ?? null;
    }

    if (sql.startsWith("SELECT COUNT(*) AS request_count")) {
      const rows = this.db.usageRecords.filter((row) => row.user_id === v[0]);
      return {
        request_count: rows.length,
        spend_cents: rows.reduce((sum, row) => sum + row.estimated_cost_cents, 0),
        failures: rows.filter((row) => row.status === "failed").length
      };
    }

    if (sql.startsWith("SELECT * FROM device_sessions WHERE device_code")) {
      return this.db.deviceSessions.find((row) => row.device_code === v[0]) ?? null;
    }

    if (sql.startsWith("SELECT * FROM device_sessions WHERE user_code")) {
      return this.db.deviceSessions.find((row) => row.user_code === v[0]) ?? null;
    }

    throw new Error(`Unsupported first SQL: ${sql}`);
  }

  async run() {
    const sql = this.sql;
    const v = this.values;

    if (sql.startsWith("INSERT INTO users")) {
      this.db.users.push({ id: v[0], email: v[1] });
      return ok();
    }

    if (sql.startsWith("INSERT INTO api_keys")) {
      this.db.apiKeys.push({ id: v[0], user_id: v[1], name: v[2], key_hash: v[3], key_prefix: v[4], revoked_at: null });
      return ok();
    }

    if (sql.startsWith("UPDATE api_keys SET last_used_at")) {
      const key = this.db.apiKeys.find((row) => row.id === v[0]);
      if (key) key.last_used_at = new Date().toISOString();
      return ok();
    }

    if (sql.startsWith("INSERT INTO credit_ledger")) {
      if (sql.includes("(id, user_id, delta_cents, reason)")) {
        this.db.creditLedger.push({
          id: v[0],
          user_id: v[1],
          project_id: null,
          delta_cents: Number(v[2]),
          reason: v[3],
          request_id: null
        });
        return ok();
      }
      this.db.creditLedger.push({
        id: v[0],
        user_id: v[1],
        project_id: v[2] ?? null,
        delta_cents: Number(v[3]),
        reason: v[4],
        request_id: v[5] ?? null
      });
      return ok();
    }

    if (sql.startsWith("INSERT INTO usage_records")) {
      this.db.usageRecords.push({
        id: v[0],
        user_id: v[1],
        project_id: v[2],
        request_id: v[3],
        request_hash: v[4],
        model_alias: v[5],
        provider_model: v[6],
        route_reason: v[7],
        status: v[8],
        input_tokens: v[9],
        output_tokens: v[10],
        estimated_cost_cents: v[11],
        latency_ms: v[12],
        error_code: v[13]
      });
      return ok();
    }

    if (sql.startsWith("INSERT INTO device_sessions")) {
      this.db.deviceSessions.push({
        device_code: v[0],
        user_code: v[1],
        status: v[2],
        expires_at: v[3]
      });
      return ok();
    }

    if (sql.startsWith("UPDATE device_sessions SET status")) {
      const row = this.db.deviceSessions.find((item) => item.user_code === v[4]);
      if (row) {
        row.status = v[0];
        row.user_id = v[1];
        row.api_key_id = v[2];
        row.api_key_plaintext = v[3];
        row.approved_at = new Date().toISOString();
      }
      return ok();
    }

    throw new Error(`Unsupported run SQL: ${sql}`);
  }
}

function ok() {
  return { success: true, meta: {} };
}
