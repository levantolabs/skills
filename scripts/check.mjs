#!/usr/bin/env node
// Checks every skill against the Agent Skills spec and our own rules.
// Run: node scripts/check.mjs   (exit code 1 on any problem)
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const problems = [];
const fail = (where, msg) => problems.push(`${where}: ${msg}`);

const skillsDir = join(root, "skills");
const versions = new Set();

for (const dir of readdirSync(skillsDir)) {
  const path = join(skillsDir, dir, "SKILL.md");
  if (!existsSync(path)) { fail(dir, "missing SKILL.md"); continue; }
  const text = readFileSync(path, "utf8");
  const fm = text.match(/^---\n([\s\S]*?)\n---\n/);
  if (!fm) { fail(dir, "no frontmatter"); continue; }
  const name = fm[1].match(/^name:\s*(.+)$/m)?.[1].trim();
  if (name !== dir) fail(dir, `name "${name}" must equal the folder name`);
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name ?? "") || (name ?? "").length > 64) fail(dir, "name must be lowercase-hyphen, at most 64 chars");
  const descBlock = fm[1].match(/^description:\s*(>-?\n(?:[ \t]+.*\n?)+|.+)$/m)?.[1] ?? "";
  const desc = descBlock.replace(/^>-?\n/, "").split("\n").map((l) => l.trim()).join(" ").trim();
  if (!desc) fail(dir, "missing description");
  if (desc.length > 1024) fail(dir, `description is ${desc.length} chars (max 1024)`);
  const version = fm[1].match(/version:\s*"?([\d.]+)"?/)?.[1];
  versions.add(version);
  const lines = text.split("\n").length;
  if (lines > 500) fail(dir, `SKILL.md is ${lines} lines (max 500)`);
  // Every reference file mentioned must exist, and every reference file must be mentioned.
  const mentioned = new Set([...text.matchAll(/references\/([\w.-]+\.md)/g)].map((m) => m[1]));
  const refDir = join(skillsDir, dir, "references");
  const present = existsSync(refDir) ? new Set(readdirSync(refDir)) : new Set();
  for (const m of mentioned) if (!present.has(m)) fail(dir, `mentions references/${m}, which doesn't exist`);
  for (const p of present) if (!mentioned.has(p)) fail(dir, `references/${p} is never mentioned in SKILL.md`);
  // No secrets: a real-looking key must never appear.
  for (const f of [path, ...[...present].map((p) => join(refDir, p))]) {
    if (/lv_live_[0-9a-f]{16,}/.test(readFileSync(f, "utf8"))) fail(f, "contains what looks like a real key");
  }
}

// All manifests carry the same version as the skills.
const manifests = [".claude-plugin/plugin.json", ".codex-plugin/plugin.json", ".cursor-plugin/plugin.json", ".antigravity-plugin/plugin.json", "plugin.json"];
for (const m of manifests) {
  const p = join(root, m);
  if (!existsSync(p) || !statSync(p).isFile()) { fail(m, "missing"); continue; }
  const v = JSON.parse(readFileSync(p, "utf8")).version;
  versions.add(v);
}
if (versions.size !== 1) fail("versions", `skills and manifests disagree: ${[...versions].join(", ")}`);

// Directory rules. Claude's directory blocks an npx package that isn't pinned to an exact version.
// Each host reads its own file: Claude Code .mcp.json, Copilot CLI mcp.json, Antigravity
// mcp_config.json, Cursor the mcpServers in its manifest. They must start the same server.
const mcpFiles = [".mcp.json", "mcp.json", "mcp_config.json", ".cursor-plugin/plugin.json"];
const servers = {};
for (const f of mcpFiles) {
  if (!existsSync(join(root, f))) { fail(f, "missing"); continue; }
  const mcp = JSON.parse(readFileSync(join(root, f), "utf8"));
  if (!Object.keys(mcp.mcpServers ?? {}).length) fail(f, "declares no MCP server");
  for (const [name, server] of Object.entries(mcp.mcpServers ?? {})) {
    if (server.command === "npx" && !(server.args ?? []).some((a) => /^[@\w./-]+@\d+\.\d+\.\d+$/.test(a))) {
      fail(f, `server "${name}" must pin its npx package to an exact version, such as levanto@1.7.0`);
    }
    servers[f] = JSON.stringify([name, server.command, server.args]);
  }
}
if (new Set(Object.values(servers)).size > 1) fail("mcp", `${mcpFiles.join(", ")} must start the same server: ${JSON.stringify(servers)}`);
// Cursor starts plugin MCP servers without the user's environment, and reads .mcp.json before
// mcp.json, so its manifest names the server and passes the key (empty when unset, so the
// server can fall back to .env).
if (JSON.parse(readFileSync(join(root, ".cursor-plugin/plugin.json"), "utf8")).mcpServers?.levanto?.env?.LEVANTO_API_KEY !== "${LEVANTO_API_KEY:-}") {
  fail(".cursor-plugin/plugin.json", 'the levanto server must set env LEVANTO_API_KEY to "${LEVANTO_API_KEY:-}"');
}
const agentPluginsMcp = JSON.parse(readFileSync(join(root, "mcp.json"), "utf8"));
if (agentPluginsMcp.$schema !== "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json") fail("mcp.json", "Copilot CLI ignores it without the Agent Plugins $schema");
// Every logo or icon a manifest names must exist.
const icons = [
  [".claude-plugin/plugin.json", (m) => [m.icon]],
  [".codex-plugin/plugin.json", (m) => [m.interface?.logo, m.interface?.composerIcon]],
  [".cursor-plugin/plugin.json", (m) => [m.logo]],
  [".antigravity-plugin/plugin.json", (m) => [m.logo]],
];
for (const [m, pick] of icons) {
  for (const icon of pick(JSON.parse(readFileSync(join(root, m), "utf8")))) {
    if (!icon) fail(m, "names no logo");
    else if (!existsSync(join(root, icon))) fail(m, `logo ${icon} doesn't exist`);
  }
}
// The Codex directory's listing limits.
const codex = JSON.parse(readFileSync(join(root, ".codex-plugin/plugin.json"), "utf8")).interface ?? {};
if ((codex.displayName ?? "").length > 30) fail(".codex-plugin/plugin.json", "displayName is over 30 characters");
if ((codex.shortDescription ?? "").length > 30) fail(".codex-plugin/plugin.json", "shortDescription is over 30 characters");
if ((codex.defaultPrompt ?? []).some((p) => p.length > 128)) fail(".codex-plugin/plugin.json", "a defaultPrompt is over 128 characters");

if (problems.length) {
  console.error(problems.map((p) => `✗ ${p}`).join("\n"));
  process.exit(1);
}
console.log(`✓ ${readdirSync(skillsDir).length} skills and ${manifests.length} manifests OK (version ${[...versions][0]})`);
