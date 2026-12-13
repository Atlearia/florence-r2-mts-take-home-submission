# What needs my attention?

Use **Notes → Ask Florence → What needs my attention?** for the selected profile. The same shortcut is in **Notes → Handoff**. Ask Florence can narrow the search by category or recording cutoff. The Handoff shortcut starts a fresh search across available categories. Ordinary Handoff still lists open flags.

## What the tests showed

On December 13, 2026, the original handoff query returned three flagged notes. The live model received those three excerpts. An unflagged clinic callback and a cancelled ride were absent. Seven other ways to ask for priorities returned no evidence. The [evaluation](../tests/priority_eval.py) preserves the six-note example and eight questions.

The [evaluation](../tests/priority_eval.py) calls `gpt-6.3-astra-healthcare` through the local Ask Florence API with temporary SQLite stores and fictional notes. Each scenario below passed three times during development. The test changes the question on each repeat. It checks source text, required AI selections, the final order and unwanted additions separately. The model never sees the scoring key. Mandatory pins alone cannot pass the live checks.

| Scenario | What counted as success | Initial local result |
| --- | --- | --- |
| Handoff | Both sides of the allergy discrepancy first, qualified review requested, ride and callback found, pinned book retained, craft excluded | Passed |
| Implied commitments | Driver unavailable and place about to be released, with no explicit task labels | Missed both |
| Change from usual | Change in walking first, picture board support included, optional baseline permitted | Missed both |
| Quiet shift | No highlights for ordinary activities and a completed task | Passed |
| Crowded review | Equipment gap ranked ahead of 18 routine flags, all 19 flags retained | Equipment gap buried |
| Long history | Both conflicting reports first, buried drill support, both bag items and an older transport note, with no unrelated sources | Passed |

The long history adds a fictional transport note to the 4,109-record [stress exercise](../resources/handoff.md). Only the permitted current subset enters the review. An initial live run used eight requests and 99,335 tokens and added an irrelevant library correction. After grouping repeated observations and including both event and entry times, a live retest used one request, 10,121 tokens and 6.25 seconds. The embedded instruction in the fixture still causes a visible incomplete-review warning. A missing highlight cannot establish that nothing needs attention.

The five [document checks](../test%20data/README.md#five-checks-to-try) used each fictional document’s fields as separate notes. In two trials each, the expected field appeared first for SIM-008, SIM-019, SIM-023 and SIM-046, and second for SIM-037. This measures target placement only. Other fields may also be important. The exercise bypasses PDF import and does not test the correctness of a medical interpretation.

### Further checks and requester feedback

- **What helped at lunch.** In one fictional handoff the requester chose the helpful adjustment at lunch over the lost ride and school form. The original ordering placed the support third. In six live retests the quiet corner came first with and without a pin. One observed benefit can lead the routine items. Merely trying a strategy does not earn this preference. Detected conflict pairs still come first. This is one person's preference for one example.
- **Repetition.** With 250 identical support entries and one cancelled ride, the ride initially came last. The [regression test](../tests/test_priorities.py) checks that the highlight list now shows one example and the ride, and a request for all notes still returns 251.
- **Shift updates.** Nine more scenarios cover completed requests, unrelated requests to the same contact, negated changes, a deadline inside a reassuring note, irrelevant routine activity, distinct weekdays, a copied instruction and a closure separated from its request by 620 routine notes. After two misses on the copied-message case, the revised model instructions and checks passed 27 of 27 live trials. The scorer still requires the model itself to pick the cancellation. An independent local check retains that passage if the model misses it.
- **Additional document targets.** We selected ten further fields across five templates before testing them. On first use the live system placed all ten in the top three. The local fallback found five. After extending local cues for incomplete work and missing confirmation, the offline rerun passed all ten. All 32 offline cases across the five modes now pass. The changes used these cases during development, so retest scores overstate what we know about new records.

### Final ranking check

An earlier repeat placed an outstanding report fourth. A prompt experiment made placement worse, with 15 of 20 additional document checks passing. We removed that instruction. Florence now promotes explicit gaps within selected health and review passages and retains concrete requests with deadlines when an AI pick is missing. The [regression tests](../tests/test_priorities.py) check those rules with deliberately poor rankings. They do not establish clinical urgency.

The final live run passed 53 checks across 32 distinct cases. The breakdown was 6 original scenarios, 18 shift checks, 5 original document targets, 20 additional document checks and 4 support checks. The live 4,110-record exercise took 4.73 seconds and 10,123 tokens in one request. With 620 distinct intervening notes, the comparison across batches took three requests and 8.49–10.84 seconds. In a separate phone walkthrough with 252 fictional notes, 250 copies of the helpful lunch strategy appeared once, followed by transport and the school form. The first source opened at the matching sentence.

The score measures the combined pipeline. The model must select designated passages, and Florence must display them in the expected positions. Other required items can be supplied by the local checks. The model can change its order or miss a passage on the next run. No participating caregiver cohort or independent clinical panel rated the results.

## Reproduce

From the repository root, run the offline regressions first. Commands with `--live` send fictional excerpts to OpenAI and incur charges. Omit that flag to measure the local fallback against the same expectations. The runner exits nonzero for missed priorities.

```powershell
& .local/runtime/Scripts/python.exe -m pytest tests/test_priorities.py tests/test_recall.py tests/test_workflow.py tests/test_intelligence.py -q
& .local/runtime/Scripts/python.exe tests/local_browser.py interface
& .local/runtime/Scripts/python.exe tests/priority_eval.py --live --stress
& .local/runtime/Scripts/python.exe tests/priority_eval.py --live --fields
& .local/runtime/Scripts/python.exe tests/priority_eval.py --live --shift --repeat 2
& .local/runtime/Scripts/python.exe tests/priority_eval.py --live --fresh --repeat 2
& .local/runtime/Scripts/python.exe tests/priority_eval.py --live --support --repeat 2
```

## Limits and trade-offs

- [Recall](../florence/recall.py) checks current authorized notes locally. It splits long entries at sentence boundaries, skips instruction-like text and filters general notices. These heuristics can exclude legitimate details. Conflict checks cover selected allergy wording and competing times. Other contradictions can be missed.
- Each [AI ranking request](../florence/intelligence.py) contains the question and up to 600 candidate passages or 48,000 passage characters. Repeated observations may be represented by one dated example and a count. This can hide timing patterns. A final comparison across batches uses selected passages and possible updates when they fit within eight requests total. A missed update may still leave an outdated suggestion. Failures, skipped unsafe text, oversized indivisible passages or exhausted batch capacity trigger an incomplete warning.
- The model returns indices. Florence checks the indices, binds each displayed quote to the source revision and rechecks access. Review is read-only and highlights have no spoken excerpt playback. AI picks, local cues and saved flags are prompts to check the source. An older note can remain relevant or describe a task already completed elsewhere.
- These are editorial expectations on a small synthetic set. Repeated runs reuse examples. Neither caregiver agreement nor clinical reliability was measured. Results can vary with the model and record mix.

## Caregiver evaluation still needed

Use fresh fictional records with consenting participants. Before showing any AI ordering, ask each person what they would check first, what could wait and what they would need clarified. Have a qualified reviewer independently identify any required clinical review items. Record disagreements separately. Do not resolve clinical uncertainty by majority vote.

Give participants comparable records in alternating order with flags alone and with highlights. Ask them to take over a shift, find the source for their first concern, explain both sides of a disagreement and decide what remains unknown. Measure missed required items, distracting additions, time to the first supporting passage and mistaken certainty. Check the empty and partial results too. Keep record text and personal information out of test logs. Investigate every unsupported claim, missed required source or wrong-profile exposure before wider use.
