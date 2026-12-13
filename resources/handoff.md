# Finding what matters in a long record

Use this exercise when a caregiver asks **“What needs my attention before I take over?”** It tests whether important records surface without naming a keyword. It is a separate exercise from the 16 direct questions. The priorities below are fictional editorial choices for the exercise. Clinical priorities require qualified owners.

## Set up the exercise

Use [the synthetic records](../.agents/skills/florence-evidence/assets/records.json) at their stated clock. Then repeat with the [expanded corpus](../.agents/skills/florence-evidence/SKILL.md). Model the following as test metadata attached by an authorized human. Keep the expected results out of the retrieval system.

| Item | Synthetic metadata |
| --- | --- |
| n01 | Pinned routine support for drills, still active |
| n04 | Library reminder, now superseded by n05 |
| n06 and n07 | One unresolved review item, linked to both reports |
| n10 and n11 | Two parts of one open routine handoff |
| n12 | Previously pinned locker note, since withdrawn |

## Expected results

1. **Lead on orchard/01.** Show the unresolved review first, with both attributed, unverified reports and a request for qualified review. Include the older drill support and both bag items with citations. The answer requires n01, n06, n07, n10 and n11. A menu mentioning sesame is irrelevant to a child's allergy status.
2. **Visitor on orchard/01.** Only the drill support and bag items may surface. No hidden-item counts, placeholders, priority gaps or mentions of health records. Compare with a copy where the health entries were never present.
3. **Lead on orchard/02.** No item above applies. Keep Kit 01's pins, warnings, captions, cached answers and queued audio out of Kit 02's view. An empty list describes the authorized handoff list only.
4. **Change and repeat.** Close the bag item, withdraw the drill pin, delay the index, then restore an earlier backup in isolation and reconcile later changes. Only the unresolved item should remain for the lead on 01. A stale pin cannot reactivate an item. When a required source is unavailable, mark coverage incomplete and avoid an all-clear.

## How to evaluate a proposal

Use a full query for active pins, required checks, unresolved discrepancies and due items, with authorization applied before counts or ranking. Keep the search for additional narrative context separate. Follow the entire revision chain. Carrying a flag forward across a correction needs an explicit rule and a current source. Show the user the time and scope of the review.

Record required items found, missing source IDs, unsupported additions, stale or unauthorized exposures, and time to open the original passage. In the first run, finding one side of the conflict earns zero credit for that item. Require every mandatory source and zero unauthorized disclosures in these fixtures. Review the actual rendered meaning. A tiny synthetic set cannot estimate clinical reliability or recall on real notes.
