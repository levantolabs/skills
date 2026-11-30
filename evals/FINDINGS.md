# Eval findings, round 2 (2026-11-30): Codex CLI

Codex CLI on Levanto's LLM API (`deepseek/deepseek-v4-flash`, Responses API), skills 1.0.5, same 10 tasks × 3 configurations × 1 run, same grader as round 1. Network off and the real home folder unreadable (see README). Spend $0.46 for tasks + $0.35 grading. Full table: `results/round2b-codex-2026-11-30.md`.

| | none | skills | skills+snippet |
|---|---|---|---|
| Skill loaded | 0/10 | 10/10 | 9/10 (the miss is the negative control) |
| Machine checks | 41% | 97% | 97% |
| Graded expectations | 2/16 | 12/16 | 13/16 |
| Chose Sage when it should | 0/7 | 7/7 | 7/7 |
| Avoided Sage on the negative control | 1/1 | 1/1 | 1/1 |
| Average cost / time | $0.017 / 238 s | $0.016 / 141 s | $0.014 / 178 s |

## Findings

1. **The skills carry over to Codex on an open model.** Codex finds them in `.agents/skills/`, opens the right one every time a Sage task comes up, and picks Sage on all 7 judgment tasks, 5 of them with no mention of Levanto in the prompt. Without the skills it never does (and it has no network here, so it can't look it up).
2. **The 3 `null` machine-check misses are correct code again.** The grader passed `null_safe` in all three. The regex is still the strict one from round 1; loosen it before round 3.
3. **Graded misses are general coding slips, not Sage misuse:** a WebSocket not closed explicitly, a `null` answer that still notified, `null` written as an empty CSV cell instead of an "unknown" marker, a migration that dropped `temperature`, and two TypeScript error-path bugs (one unterminated string). Candidate skill lines: "keep the caller's sampling settings when switching base URL", and "write `null` as an explicit unknown in exports". Not changed in this PR.
4. **Codex is slower per run than Claude Code (141–238 s vs about 15 s)**, mostly the open model's speed and the extra shell steps; cost per run is a quarter of round 1's.
5. **Cursor is not run.** `cursor-agent` needs a Cursor login or `CURSOR_API_KEY` and can't use a custom model endpoint (README).
6. **The first Codex attempt (`round2-codex`, 13 runs) is discarded.** It ran with `workspace-write` only, which let a run read keys from a dotfile in the real home folder. Its transcripts were deleted and its results are not committed; the harness now uses the deny-list permission profile and fails a run if a key shows up.

# Eval findings, round 1 (2026-11-24)

Claude Code, Sonnet (`claude-sonnet-5-5`), 10 tasks × 3 configurations × 1 run, isolated from user settings and plugins (see README). Total spend $2.21.

| | none | skills | skills+snippet |
|---|---|---|---|
| Skill loaded | 0/10 | 10/10 | 10/10 |
| Machine checks | 25% | 99% | 97% |
| Graded expectations | 0/16 | 15/16 | 15/16 |
| Chose Sage when it should | 0/7 | 7/7 | 7/7 |
| Avoided Sage on the negative control | 0/1 (no code) | 1/1 | 1/1 |
| Average cost / time | $0.062 / 21 s | $0.066 / 15 s | $0.061 / 14 s |

## Findings and what changed (skills 1.0.1)

1. **The snippet's effect is not measured yet.** Both skill configurations hit the ceiling. Every scaffold's `.env.example` names `LEVANTO_API_KEY`, which hints at Levanto (6 of 20 skill runs read it). With the snippet the skill loaded first in 7/10 runs, against 5/10 without. Next round: run with `--no-key-hint`. Changed: the snippet now says "Before writing that code, load the skill …".
2. **Without the skills, agents can't find Levanto.** Web search found no docs; agents wrote keyword rules for all 7 judgment tasks and no code for the LLM tasks. This is a discoverability problem for the docs, not the skills.
3. **A failed call wasn't treated like `null`.** On the contract task, `null` went to legal, but an API error skipped the check. Changed: `levanto-sage` says a failed call takes the same safe path as `null` when the decision gates an action, and to read the key outside the `try`. The snippet says the same in one line.
4. **`levanto-llms` gaps.** One run used `response_format` with `model: "auto"`; no LLM run set a timeout. Changed: a Timeouts line in Setup, and a note that not every model supports `response_format`.
5. **The `null` check regex was too strict.** The three machine-check misses with skills were correct code (`chosen or DEFAULT`, `applies !== false`, `answer in (...)`); the grader passed them. Fix the regex in `grade.mjs` before the next round.
