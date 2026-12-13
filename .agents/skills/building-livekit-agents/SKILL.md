---
name: building-livekit-agents
description: Structure voice turns, handoffs, tool state and effects specifically when building Florence with LiveKit Agents.
license: MIT
metadata:
  author: livekit
---

# Building LiveKit agents

Use this when choosing LiveKit for the browser. Consult `reading-livekit-docs` for the exact
SDK in use. See [Florence voice](../florence-voice/SKILL.md) for evidence and playback
rules. The [starter notes](../florence-voice/references/starters.md) identify demo defaults.

## Before writing code

- Choose a pipeline, provider boundary and measurable timing targets. Compare transcription
  accuracy, interruption behavior, speech controls, cost and each processor receiving audio or
  text. Do not assume a hosted project or recording.
- Keep local tests synthetic with provider fakes. Default to no recording, transcript logging,
  trace payloads, automatic replies or speculative speech. Evaluate separate transcription,
  reasoning and synthesis stages so unsupported words cannot reach the speaker.
- Bind grants and session identity on the server. Enforce cancellation on a subject switch
  and revocation. Plan the positive path and one failure test before expanding the tool set.

## How voice changes the requirements

A voice agent is more than a chat agent with a speaker attached. These constraints drive most
design decisions:

**Latency.** Users expect a reply within a few hundred milliseconds. Context size, tool count,
whether a tool call sits on the critical path, and whether responses stream all add to or save from
that budget. Plan for network stalls and provider timeouts too; they happen routinely.

**Context size.** A 10,000-token system prompt with 50 tool definitions feels sluggish on any
model, because the model re-reads all of it every turn. Give each phase only the tools it can reach
and the instructions it needs.

**Listening.** Users can't skim or scroll back, and they'll talk over the agent. Long replies are a
bug, silence sounds broken, and interruptions are normal.

## Structure: handoffs and tasks

The usual failure is one agent that does everything. It collects every tool, instruction, and piece
of state until it's slow and unreliable, and by that point splitting it is a rewrite.

**Handoffs** transfer control from one agent to another. Put them at natural conversation
boundaries, like greeting → intake → resolution, or general support → billing specialist. Each
agent then carries only its own tools and instructions. Choose a boundary where the context can be
summarized for the next agent. If the next agent needs everything the previous one had, the
boundary is in the wrong place.

**Tasks** are tightly scoped prompts aimed at one outcome. Use them for discrete operations that
don't need a full agent, or where a focused prompt works better than a general one.

If you can't say in one sentence what an agent is responsible for, split it.

## Tools

- **Tool descriptions drive behavior.** When an agent calls the wrong tool or calls one at the
  wrong time, check the description before blaming the model. The most common cause is a
  description that doesn't say when to use the tool.
- **Keep tools off the critical path where you can.** Users hear every tool call they wait on as
  latency.
- **Plan for tool failure.** Decide what the agent says when a backend is down or returns nothing.
  An agent that makes up an answer when a tool fails is very hard to catch later.

## Keep state in application code

A model can propose a search or edit. Validate the subject, user, scope, dates and version in
application code. A transcript or model tool argument cannot authorize a change. For a record
edit, require a separate authenticated confirmation of the exact reviewed draft.
For spoken record answers, keep control of the final wording and all paths that emit audio.
Use the same authorized sources and validated response as the screen. Preserve uncertainty.

## Make every change mean exactly one thing

The costliest agent bugs are mutations that did more or less than the caller meant: "no note for
him" clearing the whole list, a correction that also reset a confirmed field, a re-stated value
that invalidated an approval. Before writing a mutating tool, state its target, what changes, and
what must stay the same — then pair it with the nearest request that must do something *different*.

Preserve omitted fields. Distinguish empty, unknown and explicitly cleared values.
Use stable IDs for collection entries. A scoped negative never clears a collection.
For dictated edits, require a deliberate authenticated UI action bound to the exact draft
and child. Track speech delivery separately. Report success only after the commit.
See [state and effects](references/state-and-effects.md) for review and cancellation.

## Start with a failing complete-path test

Before expanding the tool surface or polishing the persona, pick one ordinary user goal and drive
it through the real agent to its required effect — the booking exists, the record changed, the
call ended. Write the expected result from the user's request, not from the application's own
export. Then pair it with the first guard that must refuse, because a test that rejects everything
proves nothing about the guard. Keep that pair green while you add everything else.

## Verify the result

Pair [turn tests](../testing-livekit-agents/SKILL.md) with the [voice exercises](../florence-voice/references/acceptance.md).
Check committed state and audio independently. Report what ran and which boundaries are still untested.
