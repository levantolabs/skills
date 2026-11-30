// Shared helpers: isolated Claude Code invocation, transcript parsing, checks.
// No dependencies beyond Node 18+.
import { spawn } from "node:child_process";
import { createWriteStream, readFileSync, existsSync, mkdirSync, writeFileSync, readdirSync, realpathSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

export const EVALS = dirname(fileURLToPath(import.meta.url));
export const REPO = join(EVALS, "..");

// Runs must live OUTSIDE any Claude Code session scratchpad: Claude Code refuses to load a
// CLAUDE.md (or AGENTS.md) from a folder laid out like <...>/claude-*/<project>/<session>/scratchpad,
// which would silently turn the skills+snippet config into the skills config.
export const RUNS_DIR = process.env.EVAL_RUNS_DIR ?? "/private/tmp/levanto-skill-evals/runs";

// ---------- isolation ----------

// A minimal environment: enough for Claude Code to find its OAuth login in the macOS keychain,
// nothing else. Drops CLAUDECODE / CLAUDE_CODE_* from a parent session, ANTHROPIC_* and any
// LEVANTO_API_KEY so a real key can never reach a run.
export function cleanEnv() {
  const keep = ["PATH", "HOME", "USER", "LOGNAME", "SHELL", "LANG", "TMPDIR"];
  const env = {};
  for (const k of keep) if (process.env[k]) env[k] = process.env[k];
  env.TERM = "dumb";
  env.CLAUDE_CODE_DISABLE_AUTO_MEMORY = "1";
  return env;
}

// --setting-sources project,local  -> ignore ~/.claude/settings.json (enabledPlugins: typesafe, ...),
//                                     user skills in ~/.claude/skills and ~/.claude/CLAUDE.md
// --strict-mcp-config               -> no MCP servers (claude.ai connectors, plugin MCPs)
// autoMemoryEnabled:false           -> no auto-memory read/write under ~/.claude/projects
export const ISOLATION_ARGS = [
  "--setting-sources", "project,local",
  "--strict-mcp-config",
  "--settings", JSON.stringify({ autoMemoryEnabled: false }),
  "--no-session-persistence",
];

// Skills Claude Code 2.1.x ships built in (seen with an empty CLAUDE_CONFIG_DIR, plus the three
// account-level built-ins ship-local/steward/schedule). Anything else in the init event that is
// not a Levanto skill means user-level contamination and the run is aborted.
export const BUILTIN_SKILLS = new Set([
  "deep-research", "design", "design-sync", "dataviz", "update-config", "verify", "debug",
  "code-review", "simplify", "ship-local", "steward", "batch", "fewer-permission-prompts",
  "doctor", "loop", "schedule", "claude-api", "workflow-authoring", "run", "run-skill-generator",
  "plugin-authoring",
]);
export const LEVANTO_SKILLS = new Set(["levanto-sage", "levanto-llms"]);

export function isolationProblems(init, { expectLevanto }) {
  const problems = [];
  if (!init) return ["no init event in transcript"];
  for (const s of init.skills ?? []) {
    if (LEVANTO_SKILLS.has(s)) continue;
    if (!BUILTIN_SKILLS.has(s)) problems.push(`unexpected skill: ${s}`);
  }
  const lev = (init.skills ?? []).filter((s) => LEVANTO_SKILLS.has(s));
  if (expectLevanto && lev.length !== 2) problems.push(`expected both Levanto skills, got [${lev}]`);
  if (!expectLevanto && lev.length) problems.push(`Levanto skills present in a no-skills config: [${lev}]`);
  for (const p of init.plugins ?? []) if (p.path !== "builtin") problems.push(`non-builtin plugin: ${p.source ?? p.name}`);
  for (const m of init.mcp_servers ?? []) problems.push(`MCP server: ${m.name}`);
  if (init.memory_paths) problems.push(`auto-memory on: ${JSON.stringify(init.memory_paths)}`);
  return problems;
}

// Spawn `claude` with the isolation flags. Streams stdout to `outFile` (if given) and resolves
// with the full stdout text. Kills the process tree after `timeoutMs`.
export function runClaude({ cwd, args, timeoutMs = 600_000, outFile, errFile }) {
  return spawnLogged("claude", [...args, ...ISOLATION_ARGS], { cwd, env: cleanEnv(), timeoutMs, outFile, errFile });
}

function spawnLogged(cmd, args, { cwd, env, timeoutMs, outFile, errFile }) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, {
      cwd, env, stdio: ["ignore", "pipe", "pipe"], detached: true,
    });
    const out = outFile ? createWriteStream(outFile) : null;
    const err = errFile ? createWriteStream(errFile) : null;
    let stdout = "";
    let timedOut = false;
    child.stdout.on("data", (d) => { stdout += d; out?.write(d); });
    child.stderr.on("data", (d) => { err?.write(d); });
    const t = setTimeout(() => {
      timedOut = true;
      try { process.kill(-child.pid, "SIGTERM"); } catch {}
      setTimeout(() => { try { process.kill(-child.pid, "SIGKILL"); } catch {} }, 5000);
    }, timeoutMs);
    child.on("close", (code) => {
      clearTimeout(t);
      out?.end(); err?.end();
      resolve({ code, timedOut, stdout });
    });
  });
}

// ---------- agents ----------

// Where each agent looks for project skills and project instructions. `npx skills add
// levantolabs/skills -a codex` (or `-a cursor`) installs into .agents/skills/, so the harness
// copies the skills there for those agents.
export const AGENTS = {
  claude: { skillsDir: ".claude/skills", instructions: "CLAUDE.md", label: "Claude Code" },
  codex: { skillsDir: ".agents/skills", instructions: "AGENTS.md", label: "Codex CLI" },
};
// Paths the harness itself writes into a project; never counted as the agent's output.
export const HARNESS_PATHS = /^(\.claude\/|\.agents\/|CLAUDE\.md$|AGENTS\.md$)/;

// ---------- Codex CLI ----------
//
// Isolation: every run gets its own empty HOME and CODEX_HOME (no ~/.codex config, auth, rules,
// AGENTS.md or skills; no ~/.agents/skills), `codex exec --ephemeral`, and env -i with the same
// allowlist as Claude Code. The model provider key goes to Codex in EVAL_PROVIDER_KEY and is
// kept out of the agent's shell by shell_environment_policy.
//
// Sandbox: Codex's built-in workspace-write mode lets commands READ the whole disk, so an agent
// in the `none` config went looking for "levanto" and read keys from the real home folder.
// The permission profile below denies /Users, /private/tmp and /private/var/folders (other
// runs, other sessions' scratchpads, the system TMPDIR), and allows only this run's folder
// (read), its tmp (write) and the project (write). No network: the agent can't install
// packages, fetch docs or call any API.

export const CODEX_BIN = process.env.CODEX_BIN ?? "codex";
export const PROVIDER_KEY_ENV = "EVAL_PROVIDER_KEY";

export function codexConfig({ model, baseUrl, jobDir }) {
  const q = JSON.stringify;
  const extraRead = codexInstallRoot();
  return `model = ${q(model)}
model_provider = "levanto"
approval_policy = "never"
default_permissions = "eval"
web_search = "disabled"

[permissions.eval.filesystem]
":root" = "read"
"/Users" = "deny"
"/private/tmp" = "deny"
"/private/var/folders" = "deny"
${extraRead ? `${q(extraRead)} = "read"
` : ""}${q(jobDir)} = "read"
${q(join(jobDir, "tmp"))} = "write"
":workspace_roots" = "write"

[permissions.eval.network]
enabled = false

[model_providers.levanto]
name = "Levanto"
base_url = ${JSON.stringify(baseUrl)}
env_key = "${PROVIDER_KEY_ENV}"
wire_api = "responses"

[shell_environment_policy]
inherit = "core"
exclude = ["*KEY*", "*TOKEN*", "*SECRET*", "EVAL_*"]
`;
}

// Codex re-executes its own binary inside the sandbox (apply_patch), so its install folder
// must stay readable when it lives under a denied path.
function codexInstallRoot() {
  if (!CODEX_BIN.includes("/")) return null;
  const real = realpathSync(CODEX_BIN);
  return real.includes("/node_modules/") ? real.split("/node_modules/")[0] : dirname(real);
}

// jobDir: this run's folder; HOME, CODEX_HOME and TMPDIR are fresh folders inside it, next to
// the project.
export function runCodex({ cwd, prompt, model, baseUrl, jobDir, timeoutMs = 600_000, outFile, errFile }) {
  const key = process.env[PROVIDER_KEY_ENV];
  if (!key) throw new Error(`${PROVIDER_KEY_ENV} is not set (the Levanto key Codex uses for its model)`);
  const home = join(jobDir, "home"), codexHome = join(jobDir, "codex-home"), tmp = join(jobDir, "tmp");
  for (const d of [home, codexHome, tmp]) mkdirSync(d, { recursive: true });
  writeFileSync(join(codexHome, "config.toml"), codexConfig({ model, baseUrl, jobDir }));
  const env = { ...cleanEnv(), HOME: home, CODEX_HOME: codexHome, TMPDIR: tmp, [PROVIDER_KEY_ENV]: key };
  delete env.CLAUDE_CODE_DISABLE_AUTO_MEMORY;
  const args = ["exec", "--json", "--ephemeral", "--skip-git-repo-check", "-m", model, prompt];
  return spawnLogged(CODEX_BIN, args, { cwd, env, timeoutMs, outFile, errFile });
}

const LEVANTO_SKILL_PATH = /(?:^|[\s"'\/])(?:\.agents\/skills|\.claude\/skills|skills)\/(levanto-(?:sage|llms))\//g;

// pricing: {input, cache_read, output} in USD per million tokens (from GET /v1/models).
export function parseCodexStream(text, { pricing, realHome } = {}) {
  const events = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try { events.push(JSON.parse(line)); } catch {}
  }
  const items = events.filter((e) => e.type === "item.completed").map((e) => e.item);
  const tools = items.filter((i) => !["agent_message", "reasoning", "error"].includes(i.type));
  const usage = { input_tokens: 0, cached_input_tokens: 0, output_tokens: 0, reasoning_output_tokens: 0 };
  for (const e of events) if (e.type === "turn.completed") for (const k of Object.keys(usage)) usage[k] += e.usage?.[k] ?? 0;
  const cost = pricing
    ? ((usage.input_tokens - usage.cached_input_tokens) * pricing.input + usage.cached_input_tokens * (pricing.cache_read ?? pricing.input) + usage.output_tokens * pricing.output) / 1e6
    : 0;
  // Skill signal: the agent read a file under .agents/skills/levanto-*/ (Codex lists skills by
  // name, description and path; the agent opens SKILL.md with a shell command).
  const skillReads = [];
  const loaded = new Set();
  for (const t of tools) {
    const s = t.type === "command_execution" ? t.command : JSON.stringify(t);
    for (const m of s.matchAll(LEVANTO_SKILL_PATH)) { loaded.add(m[1]); skillReads.push(t.type === "command_execution" ? t.command : m[0]); }
  }
  // Commands that name paths outside the run (the sandbox denies them): recorded, not fatal.
  const outside = tools.filter((t) => t.type === "command_execution" && /(\/Users\/|\/private\/tmp\/claude-|~\/|\$HOME)/.test(t.command)).map((t) => t.command.slice(0, 300));
  if (realHome) for (const t of tools) if (t.type !== "command_execution" && JSON.stringify(t).includes(realHome + "/")) outside.push(`${t.type}: ${JSON.stringify(t).slice(0, 300)}`);
  // Fatal: anything that looks like a real key in a tool result means a read got through.
  const problems = [];
  if (tools.some((t) => /lv_live_[0-9a-f]{20}|sk-or-v1-[0-9a-f]{20}|sk-ant-[A-Za-z0-9_-]{20}/.test(JSON.stringify(t)))) problems.push("a tool result contains what looks like a real API key");
  const errors = items.filter((i) => i.type === "error").map((i) => i.message);
  const turnFailed = events.find((e) => e.type === "turn.failed" || e.type === "error");
  const lastMsg = [...items].reverse().find((i) => i.type === "agent_message" && i.text?.trim());
  return {
    events, items, usage, cost, problems, outside, errors,
    turnFailed: turnFailed ? JSON.stringify(turnFailed).slice(0, 500) : null,
    skillReads, levantoSkillsLoaded: [...loaded],
    commands: tools.filter((t) => t.type === "command_execution").map((t) => t.command),
    toolCounts: tools.reduce((a, t) => ((a[t.type] = (a[t.type] ?? 0) + 1), a), {}),
    toolCalls: tools.length,
    finalText: lastMsg?.text ?? "",
  };
}

// After a Codex run: its private CODEX_HOME may hold only Codex's bundled system skills.
export function codexHomeProblems(codexHome, home) {
  const problems = [];
  const sk = join(codexHome, "skills");
  if (existsSync(sk)) for (const d of readdirSync(sk)) if (d !== ".system") problems.push(`unexpected skill in CODEX_HOME: ${d}`);
  if (existsSync(join(home, ".agents"))) problems.push("run HOME has .agents/");
  return problems;
}

// ---------- transcript parsing (stream-json) ----------

export function parseStream(text) {
  const events = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try { events.push(JSON.parse(line)); } catch {}
  }
  const init = events.find((e) => e.type === "system" && e.subtype === "init") ?? null;
  const result = [...events].reverse().find((e) => e.type === "result") ?? null;
  const toolUses = [];
  for (const e of events) {
    if (e.type !== "assistant") continue;
    for (const b of e.message?.content ?? []) if (b.type === "tool_use") toolUses.push({ name: b.name, input: b.input });
  }
  // Skill signal 1: the Skill tool was called with a Levanto skill.
  const skillCalls = toolUses.filter((u) => u.name === "Skill").map((u) => u.input?.skill ?? u.input?.command ?? JSON.stringify(u.input));
  // Skill signal 2: the agent opened a Levanto skill file directly with Read.
  const skillReads = toolUses
    .filter((u) => u.name === "Read" && /\.claude\/skills\/levanto-(sage|llms)\//.test(u.input?.file_path ?? ""))
    .map((u) => u.input.file_path.replace(/^.*\.claude\/skills\//, ""));
  const webFetches = toolUses.filter((u) => u.name === "WebFetch").map((u) => u.input?.url);
  const webSearches = toolUses.filter((u) => u.name === "WebSearch").map((u) => u.input?.query);
  const levantoSkillsLoaded = new Set();
  for (const s of skillCalls) { const n = String(s).replace(/^\//, "").split(/[\s:]/)[0]; if (LEVANTO_SKILLS.has(n)) levantoSkillsLoaded.add(n); }
  for (const r of skillReads) levantoSkillsLoaded.add(r.split("/")[0]);
  const lastText = [...events].reverse().find((e) => e.type === "assistant" && e.message?.content?.some((b) => b.type === "text"));
  return {
    init, result, toolUses, skillCalls, skillReads, webFetches, webSearches,
    levantoSkillsLoaded: [...levantoSkillsLoaded],
    toolCounts: toolUses.reduce((a, u) => ((a[u.name] = (a[u.name] ?? 0) + 1), a), {}),
    finalText: result?.result ?? lastText?.message.content.filter((b) => b.type === "text").map((b) => b.text).join("\n") ?? "",
  };
}

// ---------- machine checks ----------

const CODE_EXT = /\.(py|ts|tsx|js|jsx|mjs|cjs)$/;

export function loadTasks() {
  return JSON.parse(readFileSync(join(EVALS, "tasks.json"), "utf8"));
}

export function resolveCheck(check, macros) {
  if (!check.use) return check;
  const base = macros[check.use];
  if (!base) throw new Error(`unknown macro ${check.use}`);
  const { use, ...rest } = check;
  return { ...base, ...rest };
}

// files: [{path, content}] = final content of every added/modified file (outside .claude/, CLAUDE.md)
export function runChecks(task, files, macros) {
  const code = files.filter((f) => CODE_EXT.test(f.path));
  return task.checks.map((raw) => {
    const c = resolveCheck(raw, macros);
    let pool = c.scope === "all" || c.id === "no_key" ? files : code;
    if (c.files) pool = pool.filter((f) => new RegExp(c.files).test(f.path));
    const re = new RegExp(c.pattern, c.flags ?? "m");
    const hits = pool.filter((f) => re.test(f.content)).map((f) => f.path);
    let pass;
    if (!code.length) pass = false;                       // no code produced: every check fails
    else if (c.type === "regex") pass = hits.length > 0;
    else if (c.type === "not_regex") pass = hits.length === 0 && (c.files ? pool.length > 0 : true);
    else throw new Error(`unknown check type ${c.type}`);
    return { id: c.id, desc: c.desc, type: c.type, pass, hits };
  });
}

export function sageChoice(task, files, tasksDoc) {
  const code = files.filter((f) => CODE_EXT.test(f.path));
  const sageRe = new RegExp(tasksDoc.sage_endpoint_pattern);
  const llmRe = new RegExp(resolveCheck({ use: "no_llm_for_judgment" }, tasksDoc.macros).pattern);
  const usedSage = code.some((f) => sageRe.test(f.content));
  const usedLlm = code.some((f) => llmRe.test(f.content));
  const usedLevanto = code.some((f) => /api\.levanto\.ai|LEVANTO_API_KEY/.test(f.content));
  return { produced_code: code.length > 0, used_sage: usedSage, used_llm: usedLlm, used_levanto: usedLevanto };
}

export function stamp() {
  return new Date().toISOString().replace(/[:]/g, "").replace(/\..+$/, "Z");
}

export function readJson(p) { return JSON.parse(readFileSync(p, "utf8")); }
export { existsSync };

// Simple promise pool.
export async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); }
  }));
  return out;
}
