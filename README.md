# Yuck

Yuck is smart middle layer for AI coding assistants. V1 targets Codex: Codex keeps local tools and workflow, while Yuck handles model routing, cost caps, fallback, and metadata-only telemetry.

## Commands

Install CLI after publishing release artifacts:

```bash
curl -fsSL https://github.com/yuck-sh/yuck/releases/latest/download/install.sh | sh
```

The release must include `yuck.mjs` and `install.sh`. The included GitHub Actions release workflow builds and uploads both when pushing a `v*` tag.

Build local install artifact:

```bash
npm run build:cli
./dist/yuck.mjs --json doctor
```

```bash
yuck login
yuck codex setup
yuck status
yuck update
yuck version
yuck --json doctor
yuck request get /v1/models
```

`yuck login` opens browser device auth and stores `YUCK_API_KEY` in `~/.yuck/config.json`.

Default API base URL is currently `https://yuck-api.pandaz.workers.dev`.

`yuck codex setup` writes `~/.codex/yuck.config.toml`, then Codex can run with:

```bash
codex -p yuck
```

Use `yuck codex setup --global` to merge a managed Yuck block into `~/.codex/config.toml`.

`yuck update` replaces the installed CLI with the latest release artifact:

```bash
yuck update
yuck update --version v0.1.0
```

## API

- `POST /v1/responses` accepts OpenAI Responses-shaped requests from Codex.
- `GET /v1/models` returns `yuck-auto`, `yuck-fast`, `yuck-cheap`, `yuck-strong`.
- `GET /v1/yuck/usage` returns credits, spend, request count, and failure rate.
- `POST /v1/yuck/auth/device` starts CLI browser login.
- `POST /v1/yuck/auth/token` exchanges approved device code for Yuck API key.

## Privacy

Yuck stores metadata only by default: token counts, cost, latency, model, status, user/project IDs, and request fingerprint. Prompt and response text are not stored in D1 usage records.

## Cloudflare

Bindings in `wrangler.jsonc`:

- `DB`: D1 for users, API keys, credits, usage, route policies, device sessions.
- `ROUTE_CACHE`: KV for route config and model health snapshots.
- `LIMITER`: Durable Object for per-user rate limiting.
- `TELEMETRY_QUEUE`: async usage writes.
- `HEALTH_QUEUE`: async provider health probes.

Apply local migration:

```bash
npm run d1:migrate:local
```

Run Worker locally:

```bash
MOCK_PROVIDER=true wrangler dev
```
