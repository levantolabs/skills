# Levanto skills

Agent skills that teach coding agents to build with [Levanto](https://levanto.ai):

| Skill | Use it for |
|---|---|
| [`levanto-sage`](skills/levanto-sage/SKILL.md) | Code that asks Levanto Sage a question about content and gets a typed answer: yes/no, choice, scale, sort or tags, each with a confidence and `null` when Sage isn't sure. Also extraction of typed fields from documents, and decisions that update as text streams in. |
| [`levanto-llms`](skills/levanto-llms/SKILL.md) | Code that generates text through Levanto's OpenAI- and Anthropic-compatible API, with the router (model `auto`) and open-weight models. |

They follow the open [Agent Skills](https://agentskills.io) format, so they work in Claude Code, Codex, Cursor, GitHub Copilot, Antigravity, opencode, JetBrains Junie, Devin Desktop and other tools that read it.

## Install

The quickest way sets up everything (skills, the `AGENTS.md` section and your key):

```bash
npx levanto init
```

Or ask your agent:

```text
Set up Levanto in this project. Fetch https://docs.levanto.ai/agent-setup.md and follow it.
```

Skills only, for any agent:

```bash
npx skills add levantolabs/skills
```

As a plugin:

| Tool | Command |
|---|---|
| Claude Code | `/plugin marketplace add levantolabs/skills`, then `/plugin install levanto@levanto` |
| GitHub Copilot CLI | `copilot plugin marketplace add levantolabs/skills`, then `copilot plugin install levanto@levanto` |
| Antigravity | `agy plugin install https://github.com/levantolabs/skills` |

The Claude Code, Cursor, Copilot CLI and Antigravity plugins also add the `levanto` MCP server, which gives the agent Sage as tools. It reads `LEVANTO_API_KEY` from your environment.

## What the plugin runs and sends

- **Skills:** instructions for your agent; they run nothing by themselves. Commands they mention (a `curl` that checks your key, `npx levanto ...`) run only when your agent runs them, with its usual approval. Code written with them calls `https://api.levanto.ai` with your key. They point the agent to `https://docs.levanto.ai` for live docs.
- **MCP server (Claude Code, Cursor, Copilot CLI and Antigravity plugins):** starts `npx -y levanto@1.7.0 mcp`, which downloads the [`levanto`](https://www.npmjs.com/package/levanto) package from npm. When the agent calls one of its tools (`decide`, `decide_batch`, `extract`, `extract_batch`), the server sends that call's content and questions to `https://api.levanto.ai`, with the key from `LEVANTO_API_KEY` or from `.env` in the folder it runs in. If the agent passes a file path, the server reads that file and sends its contents. It sends nothing else.

How Levanto handles that data: [Privacy Policy](https://levanto.ai/privacy) · [Terms](https://levanto.ai/terms).

## Make sure your agent uses them

Agents don't always load a skill on their own. Add [`AGENTS-snippet.md`](AGENTS-snippet.md) to your project's `AGENTS.md` (or `CLAUDE.md`): a few lines that tell the agent when to reach for Levanto. `npx levanto init` does this for you.

## Key

Create a key at [platform.levanto.ai](https://platform.levanto.ai) and put it in `.env` as `LEVANTO_API_KEY`. The skills never ask for the key in chat.

## Docs and support

[docs.levanto.ai](https://docs.levanto.ai) · [Integrations](https://docs.levanto.ai/integrations) · Questions and bugs: [open an issue](https://github.com/levantolabs/skills/issues) or write to team@levanto.ai.

## License

MIT
