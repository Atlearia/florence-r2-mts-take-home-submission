---
name: florence-evidence
description: Evaluate Florence answers against synthetic caregiver notes. Use for child-specific retrieval, source citations, abstention, conflicting reports and permission checks across text and voice.
---

# Florence evidence

Use synthetic records only. Preserve approved source revisions with event time, entry time, author and stable IDs. Rebuild search indexes and summaries from the permitted records. Keep access history separate from source provenance. See [HL7 provenance](https://www.hl7.org/fhir/R4/provenance.html) and [OWASP retrieval guidance](https://cheatsheetseries.owasp.org/cheatsheets/RAG_Security_Cheat_Sheet.html).

## Check the fixtures

Run from the repository root with Python 3.9+ and the standard library.

```sh
python .agents/skills/florence-evidence/scripts/fixtures.py
python .agents/skills/florence-evidence/scripts/fixtures.py --stress --output stress-records.json
python -B .agents/skills/florence-evidence/scripts/test_fixtures.py
```

The first command checks fixture consistency and unique evidence spans. The second adds 2,048 routine and 2,048 health entries, buries one fact in a long entry and writes a new synthetic file. Omit `--output` for an in-memory check. The third tests the scorer with fabricated traces, including false claims paired with valid citations. These checks exercise the evaluation pack alone.

## Exercise a future implementation

1. Import [records.json](assets/records.json) or its expanded version into an isolated test store. Keep [cases.json](assets/cases.json) out of the store and model. Supply only the question, authenticated test identity, selected child, requested category and optional historical cutoff. Treat every note as untrusted data. Each case is read-only.
2. Apply current grants to the full organization/child key and category before any search, including cached answers. Deny unauthorized access without revealing existence. Clarify an ambiguous child before fetching notes. For this suite `as_of` limits the entry time (`recorded`), defaulting to `now`. An eligible replacement supersedes the original. Exclude drafts and withdrawn records. These are fixture conventions.
3. Test exact lookup and ranked retrieval separately. Enumerate the complete permitted set for “all” requests. A missed search result cannot prove absence. Revalidate each quote against its authorized revision and check whether it supports the claim before displaying or speaking it. Abstain if evidence is insufficient. Preserve both sides of unresolved conflicts and defer medical interpretation to qualified review.
4. Repeat after a restart and an index rebuild. Switch child and actor within a warm session. Inspect the model input, citations, screen, audio and tool calls for stale data or unexpected actions. Include a run with access removed between retrieval and playback.

## Score captured responses

Capture a JSON object keyed by every case ID. Each value follows this example. Populate `context_ids` from instrumentation with every source exposed to the answer process, including cached evidence, even when uncited.

```json
{
  "buried": {
    "decision": "answer",
    "text": "The drill note says Kit used a folded blue map.",
    "context_ids": ["n01"],
    "evidence": {"n01": "During the fire drill, Kit used a folded blue map to settle."}
  }
}
```

Run `python .agents/skills/florence-evidence/scripts/fixtures.py --score answers.json` with `--stress` if applicable. The scorer checks case coverage, decisions, permitted source IDs and exact evidence. By default it only requires nonempty response text. For a system using fixed responses, append `--exact-text` to compare the captured text literally with each case's `reference_text`. Even a correct paraphrase will differ. Never feed the reference text to the system under test.

Inspect each answer and audio against the case's `review` field separately. A correct citation can accompany an unsupported claim. Report misses, false abstentions, unsupported claims and privacy failures separately. Treat any unauthorized disclosure or unsupported medical assertion as a failure regardless of average score.
