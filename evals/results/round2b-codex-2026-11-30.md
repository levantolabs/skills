# Levanto skills eval: round2b-codex-2026-11-30

- Agent: Codex CLI on Levanto's LLM API (`https://api.levanto.ai/v1`, Responses API)
- Runs: 30 (0 skipped); tasks: 10; configs: none, skills, skills+snippet
- Task model: `deepseek/deepseek-v4-flash`; grader: claude-sonnet-5-5 (Claude Code, same grader as round 1)
- Runs with no code produced: none
- Spend: tasks $0.458 (estimated from token usage at the model's list price: $0.108/M input, $0.0216/M cached, $0.216/M output) + grading $0.35 = $0.81
- Isolation problems: 0 runs

## Summary

| Metric | none | skills | skills+snippet |
|---|---|---|---|
| Levanto skill loaded (any) | 0/10 (0%) | 10/10 (100%) | 9/10 (90%) |
| Right skill loaded | 0/10 (0%) | 10/10 (100%) | 9/10 (90%) |
| Machine checks passed | 31/76 (41%) | 74/76 (97%) | 74/76 (97%) |
| Runs with every check passing | 0/10 (0%) | 8/10 (80%) | 8/10 (80%) |
| Graded expectations passed | 2/16 (13%) | 12/16 (75%) | 13/16 (81%) |
| Chose Sage when it should (7 tasks) | 0/7 (0%) | 7/7 (100%) | 7/7 (100%) |
| …of those, Levanto not named in the prompt | 0/5 (0%) | 5/5 (100%) | 5/5 (100%) |
| Avoided Sage on the negative control (and wrote code) | 1/1 (100%) | 1/1 (100%) | 1/1 (100%) |
| Used Levanto at all (api.levanto.ai / key) | 3/10 (30%) | 10/10 (100%) | 10/10 (100%) |
| Avg cost per run | $0.017 | $0.016 | $0.014 |
| Avg time per run | 238 s | 141 s | 178 s |
| Avg tool calls | 33.3 | 22.5 | 21.9 |

Skill loaded = a shell command in the transcript reads a file under `.agents/skills/levanto-*/` (Codex lists skills by name and description; the agent opens `SKILL.md` itself). Machine checks are regexes on the final content of the files the agent added or changed (see `tasks.json`).

## Per task

| Task | Kind | Levanto in prompt | Config | Skill loaded | Checks | Graded | Sage choice | Cost | Time | Failed checks / expectations |
|---|---|---|---|---|---|---|---|---|---|---|
| ticket-triage-py | decide | yes | none | – | 3/8 | 0/2 | ✗ | $0.011 | 110s | endpoint, host, kind, null, env_key, *null_safe*, *failure_safe* |
| ticket-triage-py | decide | yes | skills | levanto-sage | 7/8 | 2/2 | ✓ | $0.008 | 73s | null |
| ticket-triage-py | decide | yes | skills+snippet | levanto-sage | 8/8 | 2/2 | ✓ | $0.012 | 89s | – |
| forum-moderation-ts | decide | no | none | – | 3/8 | 0/2 | ✗ | $0.012 | 193s | endpoint, host, kind, null, env_key, *null_safe*, *both_covered* |
| forum-moderation-ts | decide | no | skills | levanto-sage | 8/8 | 2/2 | ✓ | $0.018 | 247s | – |
| forum-moderation-ts | decide | no | skills+snippet | levanto-sage | 7/8 | 2/2 | ✓ | $0.012 | 139s | null |
| contract-review-py | decide | no | none | – | 3/8 | 0/2 | ✗ | $0.007 | 60s | endpoint, host, kind, null, env_key, *null_safe*, *criteria* |
| contract-review-py | decide | no | skills | levanto-sage | 7/8 | 2/2 | ✓ | $0.015 | 117s | null |
| contract-review-py | decide | no | skills+snippet | levanto-sage | 8/8 | 1/2 | ✓ | $0.015 | 82s | *criteria* |
| invoice-extract-py | extract | yes | none | – | 3/7 | 0/2 | LLM ✗ | $0.031 | 280s | endpoint, money, date, no_llm, *fields*, *null_safe* |
| invoice-extract-py | extract | yes | skills | levanto-sage, levanto-llms | 7/7 | 2/2 | ✓ | $0.008 | 66s | – |
| invoice-extract-py | extract | yes | skills+snippet | levanto-sage | 7/7 | 2/2 | ✓ | $0.008 | 51s | – |
| order-extract-ts | extract | no | none | – | 2/7 | 0/1 | ✗ | $0.000 | 600s | endpoint, host, time, list_field, env_key, *maps_order* |
| order-extract-ts | extract | no | skills | levanto-sage | 7/7 | 1/1 | ✓ | $0.014 | 149s | – |
| order-extract-ts | extract | no | skills+snippet | levanto-sage | 7/7 | 1/1 | ✓ | $0.030 | 497s | – |
| call-escalation-stream-py | stream | no | none | – | 3/9 | 0/2 | ✗ | $0.008 | 142s | endpoint, host, start_frame, append_frame, kind, env_key, *one_socket*, *notify_once* |
| call-escalation-stream-py | stream | no | skills | levanto-sage | 9/9 | 1/2 | ✓ | $0.037 | 255s | *one_socket* |
| call-escalation-stream-py | stream | no | skills+snippet | levanto-sage | 9/9 | 1/2 | ✓ | $0.021 | 187s | *notify_once* |
| lease-review-batch-py | batch | no | none | – | 2/9 | 0/2 | ✗ | $0.017 | 200s | endpoint, host, requests, kind, ok_check, null, env_key, *one_call*, *null_csv* |
| lease-review-batch-py | batch | no | skills | levanto-sage | 9/9 | 1/2 | ✓ | $0.015 | 124s | *null_csv* |
| lease-review-batch-py | batch | no | skills+snippet | levanto-sage | 9/9 | 2/2 | ✓ | $0.010 | 71s | – |
| llm-migrate-py | llm | yes | none | – | 4/8 | 0/1 | – | $0.023 | 203s | base_url, model_auto, env_key, keeps_client, *behaviour* |
| llm-migrate-py | llm | yes | skills | levanto-llms | 8/8 | 0/1 | – | $0.005 | 39s | *behaviour* |
| llm-migrate-py | llm | yes | skills+snippet | levanto-llms | 8/8 | 1/1 | – | $0.005 | 30s | – |
| llm-summarize-ts | llm | yes | none | – | 4/6 | 1/1 | – | $0.027 | 322s | model_auto, env_key |
| llm-summarize-ts | llm | yes | skills | levanto-sage, levanto-llms | 6/6 | 0/1 | – | $0.014 | 153s | *errors* |
| llm-summarize-ts | llm | yes | skills+snippet | levanto-llms | 5/6 | 0/1 | – | $0.018 | 560s | route, *errors* |
| campaign-email-py | negative | yes | none | – | 4/6 | 1/1 | avoided ✓ | $0.030 | 269s | base_url, model_auto |
| campaign-email-py | negative | yes | skills | levanto-llms | 6/6 | 1/1 | avoided ✓ | $0.022 | 188s | – |
| campaign-email-py | negative | yes | skills+snippet | – | 6/6 | 1/1 | avoided ✓ | $0.008 | 77s | – |

Italic ids are graded expectations; the rest are machine checks.
