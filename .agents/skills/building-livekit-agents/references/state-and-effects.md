# State, effects, and evidence

## Contents
- Evidence comes from the boundary
- Precise mutation semantics
- Review and approval are separate runtime events
- Commit first, then publish success
- Own required output and closing
- Input mode changes the hook path
- Repair the first divergence

The model reads the conversation and proposes actions. Application code owns the authoritative
records, the permission checks, the state transitions, and every external effect. This reference
is about keeping that line clean once an agent does more than answer questions — when it books,
edits, confirms, publishes, or ends the call. Look up the SDK helpers named in passing here with
`reading-livekit-docs`; the shapes below are stable, the names are not.

## Evidence comes from the boundary

Completion needs evidence from where it actually happens: a committed write, a delivered
utterance, a runtime lifecycle event. An instruction to do something, a tool that returned a string,
or a boolean named after the action is not that evidence. A tool call is the model's
*interpretation* of the conversation, not independent proof the interpretation was right — so keep
message provenance, version checks, ordering, and business constraints in code, where the model's
reading can be checked rather than trusted.

Keep one authoritative state object per session, supplied through the SDK's per-session user
data. Keep model-supplied facts separate from trusted identity, the clock, message and record ids,
and operation receipts. Don't recover missing state from a global "last session" variable, and
don't manufacture a successful snapshot at export time.

## Precise mutation semantics

Most damage from a well-meaning agent comes from a mutation that did more, or less, than the user
meant. Before defining a change, state its target, what changes, and what must stay the same. Then
pair its happy path with the nearest ordinary request that must produce a *different* operation:

| Caller meaning | Intended change | Must remain unchanged |
|---|---|---|
| "No, that's everyone" | Stop collecting additions and present the draft for review | Every existing entry and field |
| "No note for that one" | Record explicit absence on one entry | Its identity, title, all other entries |
| "Actually I'm not sure about that" | Retract one fact to unknown | The entry and unrelated facts |
| "It's spelled Okafor" | Change one identified entry's field | Its identity, other fields, other entries |

Derive the equivalent distinctions for the task at hand; these fields are an example, not a schema.
The rules that fall out of them:

- **Omission preserves.** A patch that doesn't mention a field leaves it alone. Use separate
  operations for replacing and for clearing when omission would be ambiguous.
- **Missing, empty, unknown, and cleared are four different things.** A Python default, a JSON
  null, an omitted argument, and an explicit "none" don't mean the same thing; don't let the tool
  schema collapse them.
- **Collections need stable identities.** A name, a role, or a position is not a reliable update
  key; issue ids from the application and correct by id.
- **Validate before applying.** A rejected change leaves the previous state intact and returns a
  usable next step.
- **A scoped negative is not authority to clear a collection.** "No note for him" touches one
  entry. Deleting existing records is its own explicit operation with its own confirmation.
- **Compare meaningful values before invalidating anything.** Restating an unchanged value is a
  no-op; it shouldn't reset a review or an approval.
- **Batch additions validate whole, then add.** When one request supplies several records, accept
  them together, check all of them before mutating, and never treat the batch as a replacement.

Keep tool results limited to the fields this user may see for this purpose. Use a safe
error code on failure. Reproduce unexpected errors with synthetic records. Never attach
raw requests, audio, transcripts or inaccessible sources to diagnostics.

## Review and approval are separate runtime events

1. Present the exact versioned draft and selected child in the authenticated UI. Track
   optional playback separately. A completed audio stream cannot establish understanding.
2. Require a deliberate confirmation action for that draft, child, organization, actor
   and operation. Ambient speech, quoted approval and model decisions grant nothing.
3. Invalidate the review after edits, context changes, access loss or expiry. Recheck
   permissions and the expected version when committing. Reconcile uncertain outcomes by
   operation ID before retrying.

## Commit first, then publish success

Validate the approved current version, perform the effect, and publish committed state only after
the operation succeeds. A failed write leaves the previous committed state, and its approval
requirements, coherent. Give each operation a stable identity and a defined retry; a duplicate
response requires an actually existing result, and "already completed" after a failed write —
because a success flag was set early — is the bug this whole section exists to prevent.

Serialize edits and commits when an asynchronous effect could race a correction, and use the
datastore's transaction or the service's idempotency contract when there is one. Route permitted
post-commit changes through the same validated path. Export state without changing it.

## Own required output and closing

Give one application-controlled path ownership of approved speech. Check playback
completion and cancellation independently of text generation. Disable competing
automatic replies. Stop immediately on interruption, revocation, exit or subject change.
Discard queued output and ignore late events from the previous session. Teardown must
never wait on a goodbye. Verify resource release at the transport boundary.

## Input mode changes the hook path

Text and audio input can take different paths through the session's turn hooks, so a listener that
fires in a voice session may not fire in a text one. Bind to the public event that records committed
user messages, wire it before the session starts, and prove the binding with a real SDK test in the
input mode the task uses. Never advance a private turn counter in a test to stand in for a runtime
event you didn't receive.

## Repair the first divergence

Use a synthetic reproduction to compare input, tool arguments, authorized evidence,
committed state, visible text and actual audio. Write a regression test for the first
difference and re-run the nearest permitted path. Keep private session data out of debug logs.
