# Florence

[Open Florence](http://127.0.0.1:8748/) or [start the server](florence/README.md#start-locally). The web app uses the same [mobile interface](ledger/README.md) on phones and larger screens. Use fictional details only. Approved care notes persist in the configured store. **Notes → Ask Florence** searches those records. **My profile → Voice settings** adjusts spoken prompts and playback. Configured voice and AI services run automatically for eligible accounts when used and may incur charges.

[Florence documentation](documentation/README.md) explains feature and interface decisions, system architecture and the research behind them.

## Start a session

Open this folder as a trusted Codex project. [AGENTS.md](AGENTS.md) routes work to the relevant skills. The [builder](.codex/agents/florence_builder.toml) and [reviewer](.codex/agents/florence_reviewer.toml) are optional specialist roles for [Codex subagents](https://learn.chatgpt.com/docs/agent-configuration/subagents).

### A first planning prompt

> Use florence_builder to plan one synthetic workflow. A caregiver asks what helped Kit during a drill, switches to a second child with the same name, and corrects an older note. Show where each answer comes from and what happens if access expires before playback. Have florence_reviewer challenge the design using the local cases. Stop before implementation.

## What the next agent can use

| Need | Resource |
| --- | --- |
| Preserve every accepted note and make it correctable | [Record design](.agents/skills/florence-records/references/records.md) and [seven lifecycle checks](.agents/skills/florence-records/references/checks.md) |
| Find an important detail in thousands of entries | [Evidence fixtures and scorer](.agents/skills/florence-evidence/SKILL.md) and [shift handoff exercise](resources/handoff.md) |
| Customize how a voice sounds without changing the facts | [Voice controls and consent](.agents/skills/florence-voice/SKILL.md) and [15 voice scenarios](.agents/skills/florence-voice/references/acceptance.md) |
| Review evidence, change a draft or use a shared device | [Seven screen walkthroughs](.agents/skills/florence-interface/references/walkthrough.md) |
| Reuse SDK, database and healthcare examples | [Five pinned example collections and four upstream skills](resources/README.md) |

The [server guide](florence/README.md) describes SQLite, hosted storage, voice and ranking options. Use [local speech intake](voice_intake/README.md) for isolated acoustic experiments.

## Verify the kit

From the repository root, run the offline check with Python 3.11 or newer. It uses only the standard library.

```powershell
python resources/verify.py
```

The check covers source hashes, local links, skill entry points, agent and MCP configuration, 16 cases against 13 notes and 4,109 notes, and the scorer's own regression tests. The 4,096 added entries are generated in memory. The [scoring guide](.agents/skills/florence-evidence/SKILL.md#score-captured-responses) explains how to test a future app separately. Keep expected answers out of model input.

Correct citations can accompany false claims. Use exact wording checks for fixed replies. Review other claims against the full passage and listen to the actual playback. The kit cannot guarantee zero hallucinations, perfect recall or clinical readiness.

## Documentation tools

[Project configuration](.codex/config.toml) enables public [OpenAI](https://developers.openai.com/learn/docs-mcp) and [LiveKit](https://docs.livekit.io/intro/coding-agents/) documentation MCP searches with explicit tool lists. Both are optional for offline work. Use generic technical questions only. Searches leave the machine. No medical, database or voice account is connected by this kit.

If tools are missing, check the project in a fresh Codex session and run `codex mcp list`. Project settings depend on [workspace trust](https://developers.openai.com/codex/config-basic/). The local files remain usable offline. Before processing real data, resolve [governance and provider requirements](.agents/skills/florence-records/references/records.md#before-real-data) for the actual deployment.
