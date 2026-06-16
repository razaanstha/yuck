export class RateLimitAndCredits {
  state: any;

  constructor(state: any) {
    this.state = state;
  }

  async fetch(request: Request) {
    const body: any = await request.json().catch(() => ({}));
    const now = Date.now();
    const windowMs = Number(body.windowMs ?? 60_000);
    const limit = Number(body.limit ?? 60);
    const key = `window:${Math.floor(now / windowMs)}`;
    const current = Number((await this.state.storage.get(key)) ?? 0);

    if (current >= limit) {
      return Response.json({ ok: false, code: "rate_limited", limit, remaining: 0 }, { status: 429 });
    }

    await this.state.storage.put(key, current + 1, { expirationTtl: Math.ceil(windowMs / 1000) + 60 });
    return Response.json({ ok: true, limit, remaining: Math.max(0, limit - current - 1) });
  }
}
