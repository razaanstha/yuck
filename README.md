# Yuck

Yuck is smart middle layer for AI coding assistants. V1 targets Codex: Codex keeps local tools and workflow, while Yuck handles model routing, cost caps, fallback, and metadata-only telemetry.

## Commands

Install CLI from deployed Cloudflare backend:

```bash
curl -fsSL https://yuck-api.pandaz.workers.dev/install.sh | sh
```

Install a pinned CLI version from deployed Cloudflare backend:

```bash
YUCK_VERSION=v0.1.0 curl -fsSL https://yuck-api.pandaz.workers.dev/install.sh | sh
```

The Worker serves `/install.sh` and CLI artifacts from `/releases/:version/yuck.mjs`. Publish artifacts into `ROUTE_CACHE` at `releases/latest/yuck.mjs` and `releases/vX.Y.Z/yuck.mjs`.

Build local install artifact:

```bash
npm run build:cli
./dist/yuck.mjs --json doctor
```

```bash
yuck login
yuck codex setup
source ~/.yuck/env
codex -p yuck
yuck status
yuck env
yuck update
yuck version
yuck --json doctor
yuck request get /v1/models
```

`yuck login` opens browser device auth, stores the key in `~/.yuck/config.json`, and writes `~/.yuck/env` for shells that launch Codex.

Default API base URL is currently `https://yuck-api.pandaz.workers.dev`.

`yuck codex setup` writes `~/.codex/yuck.config.toml`, then Codex can run with:

```bash
source ~/.yuck/env
codex -p yuck
```

It also writes one Codex profile per direct model:

```bash
codex -p yuck-glm-5.2
codex -p yuck-kimi-k2.7-code
codex -p yuck-gpt-oss-120b
codex -p yuck-gemma-4-26b-a4b-it
```

Or use:

```bash
eval "$(yuck env)"
codex -p yuck
```

Use `yuck codex setup --global` to merge a managed Yuck block into `~/.codex/config.toml`.

`yuck update` replaces the installed CLI with the latest Cloudflare-hosted release artifact:

```bash
yuck update
yuck update --version v0.1.0
```

## API

- `POST /v1/responses` accepts OpenAI Responses-shaped requests from Codex.
- `GET /v1/models` returns direct Cloudflare coding model IDs:
  - `kimi-k2.7-code`
  - `glm-4.7-flash`
  - `gpt-oss-120b`
  - `llama-4-scout-17b-16e-instruct`
  - `glm-5.2`
  - `kimi-k2.6`
  - `gemma-4-26b-a4b-it`
  - `nemotron-3-120b-a12b`
- `GET /v1/yuck/usage` returns credits, spend, request count, and failure rate.
- `POST /v1/yuck/auth/device` starts CLI browser login.
- `POST /v1/yuck/auth/token` exchanges approved device code for Yuck API key.

## Privacy

Yuck stores metadata only by default: token counts, cost, latency, model, status, user/project IDs, and request fingerprint. Prompt and response text are not stored in D1 usage records.

## Cloudflare

Bindings in `wrangler.jsonc`:

- `DB`: D1 for users, API keys, credits, usage, route policies, device sessions.
- `ROUTE_CACHE`: KV for route config, model health snapshots, and CLI release artifacts.
- `LIMITER`: Durable Object for per-user rate limiting.

Queues are optional in V1. If `TELEMETRY_QUEUE` is bound later, usage writes go through Queue. Without it, Worker records usage with `waitUntil`.

Apply local migration:

```bash
npm run d1:migrate:local
```

Run Worker locally:

```bash
MOCK_PROVIDER=true wrangler dev
```
