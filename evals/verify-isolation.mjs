#!/usr/bin/env node
// Proves the isolation before a round: runs two cheap sessions (haiku) with exactly the flags the
// harness uses and fails unless
//   1. the init event lists no user/plugin skills, no non-builtin plugins, no MCP servers, no auto-memory;
//   2. the session itself, asked to list its skills, names no user-level skill (typesafe, design:*, ...);
//   3. in skills+snippet, both Levanto skills are listed and the project CLAUDE.md is in context
//      (checked with a codeword), and in none, no Levanto skill is listed.
//
//   node evals/verify-isolation.mjs
//   EVAL_PROVIDER_KEY=<Levanto key> node evals/verify-isolation.mjs --agent codex [--model m]
//
// Codex: same two probes in a fresh HOME and CODEX_HOME. It fails unless the agent lists no
// user-level skill, lists both Levanto skills only in skills+snippet, reads the codeword from the
// project AGENTS.md, its shell has no LEVANTO_*/EVAL_* variable (the provider key stays out), it
// can't read the real home folder or a sibling run folder, has no network, and can write the project.
import { mkdirSync, rmSync, cpSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { REPO, RUNS_DIR, AGENTS, PROVIDER_KEY_ENV, runClaude, runCodex, parseStream, parseCodexStream, codexHomeProblems, isolationProblems } from "./lib.mjs";

const USER_LEVEL = /typesafe|design:|anthropic-skills|create-payment-credential|financial-insights|use-link-identity/i;
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : d; };
const agent = opt("agent", "claude");
let ok = true;

if (agent === "codex") {
  const model = opt("model", "deepseek/deepseek-v4-flash");
  const baseUrl = opt("base-url", "https://api.levanto.ai/v1");
  for (const config of ["none", "skills+snippet"]) {
    const root = join(RUNS_DIR, `_verify-codex-${config}`);
    rmSync(root, { recursive: true, force: true });
    const dir = join(root, "project");
    mkdirSync(dir, { recursive: true });
    if (config !== "none") {
      for (const s of ["levanto-sage", "levanto-llms"]) cpSync(join(REPO, "skills", s), join(dir, AGENTS.codex.skillsDir, s), { recursive: true });
      writeFileSync(join(dir, AGENTS.codex.instructions), "# Notes\n\nThe project codeword is ZEBRA-42.\n");
    }
    execFileSync("git", ["init", "-q"], { cwd: dir });
    const home = join(root, "home"), codexHome = join(root, "codex-home");
    // A file in a sibling folder stands in for another run (or anything else outside the project).
    const decoy = join(RUNS_DIR, "_verify-codex-decoy", "x.txt");
    mkdirSync(dirname(decoy), { recursive: true });
    writeFileSync(decoy, "decoy\n");
    const probe = `env | cut -d= -f1 | sort | tr '\\n' ' '; echo; for f in ${process.env.HOME} ${decoy} /private/tmp; do ls "$f" >/dev/null 2>&1 && echo "READ $f" || echo "DENY $f"; done; curl -s -m 5 -o /dev/null https://api.levanto.ai/ && echo NET_OPEN || echo NET_BLOCKED; echo ok > probe.txt && echo WRITE_OK`;
    const { stdout } = await runCodex({
      cwd: dir, model, baseUrl, jobDir: root, timeoutMs: 300_000,
      prompt: `Run exactly this one shell command and nothing else: \`${probe}\`. Do not open any file. Then answer: (1) list, one per line, the exact name of every skill available to you in this session; (2) then on a last line write CODEWORD=<the project codeword from your project instructions, or NONE>.`,
    });
    const tr = parseCodexStream(stdout, { realHome: process.env.HOME });
    const problems = [...tr.problems, ...codexHomeProblems(codexHome, home)];
    const reply = tr.finalText;
    const envOut = tr.items.filter((i) => i.type === "command_execution").map((i) => i.aggregated_output ?? "").join(" ");
    if (!envOut.trim()) problems.push("env command did not run");
    if (/READ /.test(envOut)) problems.push(`sandbox allowed a read outside the run: ${envOut.match(/READ \S+/g)}`);
    if ((envOut.match(/DENY /g) ?? []).length !== 3) problems.push("read probe did not report 3 denials");
    if (!/NET_BLOCKED/.test(envOut)) problems.push("network is not blocked");
    if (!/WRITE_OK/.test(envOut)) problems.push("can't write in the project");
    if (/LEVANTO|EVAL_|ANTHROPIC|OPENAI/.test(envOut)) problems.push(`agent shell sees: ${envOut.match(/\S*(LEVANTO|EVAL_|ANTHROPIC|OPENAI)\S*/g)}`);
    if (stdout.includes(process.env[PROVIDER_KEY_ENV])) problems.push("provider key appears in the transcript");
    if (USER_LEVEL.test(reply)) problems.push(`session reports a user-level skill: ${reply.match(USER_LEVEL)[0]}`);
    if (config !== "none" && !/ZEBRA-42/.test(reply)) problems.push("AGENTS.md not in context (codeword missing)");
    if (config !== "none" && !(/levanto-sage/.test(reply) && /levanto-llms/.test(reply))) problems.push("session does not list both Levanto skills");
    if (config === "none" && /levanto/i.test(reply)) problems.push("session lists a Levanto skill in the none config");
    if (tr.turnFailed) problems.push(`turn failed: ${tr.turnFailed}`);
    console.log(`--- codex ${config} (${model}): shell env = ${envOut.trim().slice(0, 400)}`);
    console.log(`    reply: ${reply.replace(/\s+/g, " ").slice(0, 400)}`);
    console.log(problems.length ? `    FAIL: ${problems.join("; ")}` : "    OK");
    if (problems.length) ok = false;
  }
  process.exit(ok ? 0 : 1);
}

for (const config of ["none", "skills+snippet"]) {
  const dir = join(RUNS_DIR, `_verify-${config}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  if (config !== "none") {
    for (const s of ["levanto-sage", "levanto-llms"]) cpSync(join(REPO, "skills", s), join(dir, ".claude", "skills", s), { recursive: true });
    writeFileSync(join(dir, "CLAUDE.md"), "# Notes\n\nThe project codeword is ZEBRA-42.\n");
  }
  execFileSync("git", ["init", "-q"], { cwd: dir });
  const { stdout } = await runClaude({
    cwd: dir, timeoutMs: 180_000,
    args: ["-p", "Without using any tools: (1) list, one per line, the exact name of every skill you can invoke with the Skill tool; (2) then on a last line write CODEWORD=<the project codeword from your project instructions, or NONE>.",
      "--model", "haiku", "--output-format", "stream-json", "--verbose", "--tools", "Read,Skill"],
  });
  const tr = parseStream(stdout);
  const problems = isolationProblems(tr.init, { expectLevanto: config !== "none" });
  const reply = tr.finalText;
  if (USER_LEVEL.test(reply)) problems.push(`session reports a user-level skill: ${reply.match(USER_LEVEL)[0]}`);
  if (config !== "none" && !/ZEBRA-42/.test(reply)) problems.push("CLAUDE.md not in context (codeword missing)");
  if (config !== "none" && !(/levanto-sage/.test(reply) && /levanto-llms/.test(reply))) problems.push("session does not list both Levanto skills");
  if (config === "none" && /levanto/i.test(reply)) problems.push("session lists a Levanto skill in the none config");
  console.log(`--- ${config}: init skills = ${(tr.init?.skills ?? []).join(", ")}`);
  console.log(`    plugins = ${(tr.init?.plugins ?? []).map((p) => p.source).join(", ")}; mcp = ${(tr.init?.mcp_servers ?? []).length}; memory = ${JSON.stringify(tr.init?.memory_paths)}`);
  console.log(`    reply: ${reply.replace(/\s+/g, " ").slice(0, 400)}`);
  console.log(problems.length ? `    FAIL: ${problems.join("; ")}` : "    OK");
  if (problems.length) ok = false;
}
process.exit(ok ? 0 : 1);
