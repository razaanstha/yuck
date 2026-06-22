#!/usr/bin/env -S node --import tsx
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CODEX_PROVIDER_TOML, DEFAULT_MODEL, MODEL_ALIASES } from "../src/config.js";

const CLI_VERSION = "0.1.0";
const DEFAULT_API_BASE_URL = "https://yuck-api.pandaz.workers.dev";
const DEFAULT_RELEASE_BASE_URL = `${DEFAULT_API_BASE_URL}/releases`;
const args = process.argv.slice(2);
const jsonMode = consumeFlag(args, "--json");

main(args).catch((error) => {
  emitError(error.code ?? "cli_error", error.message, error.details);
  process.exit(error.exitCode ?? 1);
});

async function main(argv: string[]) {
  const command = argv.shift() ?? "help";
  if (command === "help" || command === "--help" || command === "-h") return help();
  if (command === "doctor" || command === "status") return status();
  if (command === "models") return models();
  if (command === "login") return login(argv);
  if (command === "codex") return codex(argv);
  if (command === "request") return request(argv);
  if (command === "update") return update(argv);
  if (command === "env") return printEnv();
  if (command === "version" || command === "--version" || command === "-v") return emit({ version: CLI_VERSION });
  throw cliError("unknown_command", `Unknown command: ${command}`);
}

async function login(argv: string[]) {
  const apiBaseUrl = consumeValue(argv, "--api-base-url") ?? config().apiBaseUrl ?? DEFAULT_API_BASE_URL;
  const device = await apiFetch(apiBaseUrl, "/v1/yuck/auth/device", { method: "POST" });
  const openBrowser = !consumeFlag(argv, "--no-open");
  const timeoutAt = Date.now() + (device.expires_in ?? 600) * 1000;

  if (jsonMode) {
    emit({ status: "pending", user_code: device.user_code, verification_uri_complete: device.verification_uri_complete });
  } else {
    console.log(`Open: ${device.verification_uri_complete}`);
    console.log(`Code: ${device.user_code}`);
  }

  if (openBrowser) openUrl(device.verification_uri_complete);

  while (Date.now() < timeoutAt) {
    await sleep((device.interval ?? 2) * 1000);
    const token = await apiFetch(apiBaseUrl, "/v1/yuck/auth/token", {
      method: "POST",
      body: { device_code: device.device_code },
      allowStatus: [428]
    });
    if (!token.error) {
      saveConfig({ apiBaseUrl, apiKey: token.access_token });
      writeEnvFile(token.access_token);
      const desktopEnv = installDesktopEnv(token.access_token);
      emit({ status: "authenticated", api_base_url: apiBaseUrl, api_key_prefix: token.api_key_prefix, desktop_env: desktopEnv });
      return;
    }
  }

  throw cliError("login_timeout", "Browser login timed out.", { expires_in: device.expires_in });
}

async function codex(argv: string[]) {
  const subcommand = argv.shift();
  if (subcommand === "models" || subcommand === "list") return models({ codex: true });
  if (subcommand === "run") return codexRun(argv);
  if (subcommand && isKnownModelOrProfile(subcommand)) return codexRun([subcommand, ...argv]);
  if (subcommand !== "setup") throw cliError("unknown_command", "Use: yuck codex setup");
  const global = consumeFlag(argv, "--global");
  const apiBaseUrl = consumeValue(argv, "--api-base-url") ?? DEFAULT_API_BASE_URL;
  const profilePath = join(codexHome(), "yuck.config.toml");
  const toml = codexProviderToml(apiBaseUrl, DEFAULT_MODEL);
  const cfg = config();
  const apiKey = typeof cfg.apiKey === "string" ? cfg.apiKey : null;
  const desktopEnv = apiKey ? installDesktopEnv(apiKey) : { supported: process.platform === "darwin", installed: false, reason: "missing_api_key" };
  if (apiKey) writeEnvFile(apiKey);

  mkdirSync(dirname(profilePath), { recursive: true });

  if (global) {
    const configPath = join(codexHome(), "config.toml");
    const before = existsSync(configPath) ? readFileSync(configPath, "utf8") : "";
    const after = upsertManagedBlock(before, toml);
    writeFileSync(`${configPath}.bak-yuck-${Date.now()}`, before);
    writeFileSync(configPath, after);
    emit({ status: "configured", mode: "global", path: configPath, env_file: envFilePath(), desktop_env: desktopEnv, next: nextCodexStep("codex") });
    return;
  }

  writeFileSync(profilePath, toml);
  const modelProfiles = writeCodexModelProfiles(apiBaseUrl);
  emit({
    status: "configured",
    mode: "profile",
    path: profilePath,
    model_profiles: modelProfiles,
    env_file: envFilePath(),
    desktop_env: desktopEnv,
    next: nextCodexStep(`codex -p ${codexProfileName(DEFAULT_MODEL)}`)
  });
}

function models(options: { codex?: boolean } = {}) {
  const data = Object.values(MODEL_ALIASES).map((model) => ({
    id: model.id,
    name: model.name,
    codex_profile: codexProfileName(model.id),
    command: `yuck codex run ${model.id}`,
    codex_command: `codex -p ${codexProfileName(model.id)}`
  }));
  if (jsonMode) return emit({ models: data });
  if (options.codex) {
    console.log("Yuck Codex profiles\n");
    for (const model of data) console.log(`${model.id.padEnd(36)} ${model.command}`);
    console.log("\nRun: yuck codex run glm-5.2");
    return;
  }
  for (const model of data) console.log(`${model.id.padEnd(36)} ${model.name}`);
}

async function codexRun(argv: string[]) {
  const cfg = config();
  const apiKey = process.env.YUCK_API_KEY ?? cfg.apiKey;
  if (!apiKey) throw cliError("missing_api_key", "Run yuck login first.");

  const modelArg = argv[0] && argv[0] !== "--" && !argv[0].startsWith("-") ? argv.shift() : DEFAULT_MODEL;
  const profile = resolveCodexProfile(modelArg ?? DEFAULT_MODEL);
  const separator = argv.indexOf("--");
  const passthrough = separator === -1 ? argv : argv.slice(separator + 1);
  const child = spawn("codex", ["-p", profile, ...passthrough], {
    stdio: "inherit",
    env: { ...process.env, YUCK_API_KEY: String(apiKey) }
  });

  await new Promise<void>((resolve, reject) => {
    child.on("error", reject);
    child.on("exit", (code, signal) => {
      if (signal) {
        process.kill(process.pid, signal);
        return;
      }
      process.exitCode = code ?? 0;
      resolve();
    });
  });
}

async function status() {
  const cfg = config();
  const apiKey = process.env.YUCK_API_KEY ?? cfg.apiKey;
  const apiBaseUrl = cfg.apiBaseUrl ?? DEFAULT_API_BASE_URL;
  const codexInfo = readCodexInfo();
  const result: any = {
    cli: { version: CLI_VERSION, config_path: configPath(), api_base_url: apiBaseUrl },
    auth: {
      present: Boolean(apiKey),
      source: process.env.YUCK_API_KEY ? "env" : cfg.apiKey ? "config" : "missing",
      api_key_prefix: apiKey ? `${apiKey.slice(0, 10)}...` : null
    },
    codex: codexInfo,
    usage: null
  };

  if (apiKey) {
    try {
      result.usage = await apiFetch(apiBaseUrl, "/v1/yuck/usage", { headers: authHeaders(apiKey) });
  } catch (error: any) {
      result.usage = { error: { code: error.code ?? "usage_unavailable", message: error.message } };
    }
  }

  emit(result);
}

function printEnv() {
  const apiKey = process.env.YUCK_API_KEY ?? config().apiKey;
  if (!apiKey) throw cliError("missing_api_key", "Run yuck login first.");
  if (jsonMode) emit({ env_key: "YUCK_API_KEY", present: true });
  else console.log(`export YUCK_API_KEY=${shellQuote(String(apiKey))}`);
}

async function request(argv: string[]) {
  const method = (argv.shift() ?? "get").toUpperCase();
  const path = argv.shift();
  if (!path) throw cliError("missing_path", "Use: yuck request get /v1/models");
  const bodyIndex = argv.indexOf("--body");
  const body = bodyIndex === -1 ? undefined : JSON.parse(argv[bodyIndex + 1]);
  const cfg = config();
  const apiBaseUrl = cfg.apiBaseUrl ?? DEFAULT_API_BASE_URL;
  const apiKey = process.env.YUCK_API_KEY ?? cfg.apiKey;
  const result = await apiFetch(apiBaseUrl, path, {
    method,
    body,
    headers: apiKey ? authHeaders(apiKey) : {}
  });
  emit(result);
}

async function update(argv: string[]) {
  const version = consumeValue(argv, "--version") ?? "latest";
  const installDir = consumeValue(argv, "--install-dir");
  const installPath = consumeValue(argv, "--install-path") ?? defaultInstallPath(installDir);
  const artifactUrl = consumeValue(argv, "--artifact-url") ?? releaseArtifactUrl(version);
  const tmpPath = `${installPath}.tmp-${Date.now()}`;
  const bytes = await downloadArtifact(artifactUrl);

  mkdirSync(dirname(installPath), { recursive: true });
  writeFileSync(tmpPath, bytes, { mode: 0o755 });
  chmodSync(tmpPath, 0o755);
  renameSync(tmpPath, installPath);

  emit({
    status: "updated",
    from_version: CLI_VERSION,
    requested_version: version,
    installed_path: installPath,
    artifact_url: artifactUrl
  });
}

function help() {
  const text = `Yuck CLI

Usage:
  yuck login [--api-base-url URL] [--no-open]
  yuck codex setup [--api-base-url URL] [--global]
  yuck codex run [model] [-- CODEx_ARGS...]
  yuck codex <model> [-- CODEX_ARGS...]
  yuck codex models
  yuck models
  yuck status
  yuck update [--version latest]
  yuck env
  yuck version
  yuck --json doctor
  yuck request get /v1/models

Auth:
  Uses YUCK_API_KEY first, then ~/.yuck/config.json.

Codex:
  Best command: yuck codex run glm-5.2
  Pass Codex args after --, for example: yuck codex run glm-5.2 -- --sandbox read-only
  Per-model profiles are also written, for example: codex -p yuck_glm_5_2
  Use --global to merge managed Yuck provider block into ~/.codex/config.toml.
`;
  if (jsonMode) emit({ help: text });
  else console.log(text);
}

function defaultInstallPath(installDir: string | null) {
  if (installDir) return join(installDir, "yuck");
  const current = process.argv[1] ?? "";
  if (current.endsWith(".ts")) return join(homedir(), ".local", "bin", "yuck");
  return current || join(homedir(), ".local", "bin", "yuck");
}

function releaseArtifactUrl(version: string) {
  return `${DEFAULT_RELEASE_BASE_URL}/${version}/yuck.mjs`;
}

async function downloadArtifact(url: string) {
  if (url.startsWith("file://")) {
    return readFileSync(fileURLToPath(url));
  }
  const response = await fetch(url);
  if (!response.ok) throw cliError("update_download_failed", `Failed to download update: HTTP ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

function configPath() {
  return join(homedir(), ".yuck", "config.json");
}

function config() {
  const path = configPath();
  if (!existsSync(path)) return {};
  return JSON.parse(readFileSync(path, "utf8"));
}

function saveConfig(next: Record<string, unknown>) {
  const path = configPath();
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify({ ...config(), ...next }, null, 2)}\n`, { mode: 0o600 });
}

function envFilePath() {
  return join(homedir(), ".yuck", "env");
}

function writeEnvFile(apiKey: string) {
  const path = envFilePath();
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `export YUCK_API_KEY=${shellQuote(apiKey)}\n`, { mode: 0o600 });
}

function codexHome() {
  return process.env.CODEX_HOME ?? join(homedir(), ".codex");
}

function codexProviderToml(apiBaseUrl: string, model: string) {
  return CODEX_PROVIDER_TOML
    .replace(`${DEFAULT_API_BASE_URL}/v1`, `${apiBaseUrl.replace(/\/$/, "")}/v1`)
    .replace(`model = "${DEFAULT_MODEL}"`, `model = "${model}"`);
}

function writeCodexModelProfiles(apiBaseUrl: string) {
  const written: string[] = [];
  for (const model of Object.keys(MODEL_ALIASES)) {
    const name = codexProfileName(model);
    const path = join(codexHome(), `${name}.config.toml`);
    writeFileSync(path, codexProviderToml(apiBaseUrl, model));
    written.push(name);
  }
  return written;
}

function readCodexInfo() {
  const profilePath = join(codexHome(), "yuck.config.toml");
  const globalPath = join(codexHome(), "config.toml");
  const profile = existsSync(profilePath) ? readFileSync(profilePath, "utf8") : "";
  const globalConfig = existsSync(globalPath) ? readFileSync(globalPath, "utf8") : "";
  const modelProfiles = Object.keys(MODEL_ALIASES)
    .filter((model) => existsSync(join(codexHome(), `${codexProfileName(model)}.config.toml`)))
    .map((model) => ({ model, profile: codexProfileName(model) }));
  const legacyModelProfiles = Object.keys(MODEL_ALIASES)
    .filter((model) => existsSync(join(codexHome(), `yuck-${model}.config.toml`)));
  return {
    profile_path: profilePath,
    profile_configured: profile.includes("[model_providers.yuck]"),
    model_profiles: modelProfiles,
    legacy_model_profiles: legacyModelProfiles,
    global_path: globalPath,
    global_configured: globalConfig.includes("[model_providers.yuck]"),
    model_provider: profile.includes('model_provider = "yuck"') || globalConfig.includes('model_provider = "yuck"') ? "yuck" : null,
    env_key: "YUCK_API_KEY",
    env_key_present: Boolean(process.env.YUCK_API_KEY),
    env_file_path: envFilePath(),
    env_file_present: existsSync(envFilePath()),
    desktop_env: readDesktopEnvInfo()
  };
}

function codexProfileName(model: string) {
  return `yuck_${model.replace(/[^A-Za-z0-9_]/g, "_")}`;
}

function resolveCodexProfile(value: string) {
  if (MODEL_ALIASES[value as keyof typeof MODEL_ALIASES]) return codexProfileName(value);
  if (value.startsWith("yuck_")) return value;
  const legacyPrefix = "yuck-";
  if (value.startsWith(legacyPrefix)) {
    const model = value.slice(legacyPrefix.length);
    if (MODEL_ALIASES[model as keyof typeof MODEL_ALIASES]) return codexProfileName(model);
  }
  throw cliError("unknown_model", `Unknown Yuck model: ${value}`, { models: Object.keys(MODEL_ALIASES) });
}

function isKnownModelOrProfile(value: string) {
  try {
    resolveCodexProfile(value);
    return true;
  } catch {
    return false;
  }
}

function installDesktopEnv(apiKey: string) {
  if (process.platform !== "darwin") return { supported: false, installed: false };
  const result = spawnSync("launchctl", ["setenv", "YUCK_API_KEY", apiKey], { stdio: "ignore" });
  return {
    supported: true,
    installed: result.status === 0,
    restart_required: result.status === 0 ? "Restart Codex Desktop to inherit YUCK_API_KEY." : undefined,
    reason: result.status === 0 ? undefined : "launchctl_setenv_failed"
  };
}

function readDesktopEnvInfo() {
  if (process.platform !== "darwin") return { supported: false, present: false };
  const result = spawnSync("launchctl", ["getenv", "YUCK_API_KEY"], { encoding: "utf8" });
  const value = result.status === 0 ? result.stdout.trim() : "";
  return { supported: true, present: Boolean(value), api_key_prefix: value ? `${value.slice(0, 10)}...` : null };
}

function nextCodexStep(command: string) {
  return process.platform === "darwin"
    ? `Restart Codex Desktop, or run: source ~/.yuck/env && ${command}`
    : `Run: source ~/.yuck/env && ${command}`;
}

function upsertManagedBlock(existing: string, toml: string) {
  const start = "# >>> yuck managed";
  const end = "# <<< yuck managed";
  const block = `${start}\n${toml.trim()}\n${end}\n`;
  const pattern = new RegExp(`${escapeRegExp(start)}[\\s\\S]*?${escapeRegExp(end)}\\n?`);
  if (pattern.test(existing)) return existing.replace(pattern, block);
  return `${existing.trimEnd()}\n\n${block}`;
}

async function apiFetch(apiBaseUrl: string, path: string, options: any = {}) {
  const response = await fetch(`${apiBaseUrl.replace(/\/$/, "")}${path}`, {
    method: options.method ?? "GET",
    headers: {
      "content-type": "application/json",
      ...(options.headers ?? {})
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body)
  });
  const text = await response.text();
  const data = text ? JSON.parse(text) : {};
  if (!response.ok && !(options.allowStatus ?? []).includes(response.status)) {
    throw cliError(data?.error?.code ?? "api_error", data?.error?.message ?? `HTTP ${response.status}`, data?.error?.details);
  }
  return response.ok ? data : { error: data.error };
}

function authHeaders(apiKey: string) {
  return { authorization: `Bearer ${apiKey}` };
}

function consumeFlag(argv: string[], flag: string) {
  const index = argv.indexOf(flag);
  if (index === -1) return false;
  argv.splice(index, 1);
  return true;
}

function consumeValue(argv: string[], flag: string) {
  const index = argv.indexOf(flag);
  if (index === -1) return null;
  const value = argv[index + 1];
  argv.splice(index, 2);
  return value;
}

function openUrl(url: string) {
  const platform = process.platform;
  const command = platform === "darwin" ? "open" : platform === "win32" ? "cmd" : "xdg-open";
  const args = platform === "win32" ? ["/c", "start", "", url] : [url];
  const child = spawn(command, args, { detached: true, stdio: "ignore" });
  child.unref();
}

function emit(value: any) {
  if (jsonMode) console.log(JSON.stringify(value, null, 2));
  else if (typeof value === "string") console.log(value);
  else console.log(human(value));
}

function emitError(code: string, message: string, details?: unknown) {
  const payload = { error: { code, message, details } };
  if (jsonMode) console.error(JSON.stringify(payload, null, 2));
  else console.error(`${code}: ${message}`);
}

function human(value: Record<string, unknown>) {
  return Object.entries(value).map(([key, val]) => `${key}: ${typeof val === "object" ? JSON.stringify(val) : val}`).join("\n");
}

function cliError(code: string, message: string, details?: unknown) {
  const error = new Error(message) as Error & { code?: string; details?: unknown; exitCode?: number };
  error.code = code;
  error.details = details;
  return error;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function shellQuote(value: string) {
  return `'${value.replace(/'/g, "'\\''")}'`;
}
