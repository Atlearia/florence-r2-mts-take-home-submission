# Caregiver screen walkthrough

Use [synthetic records](../../florence-evidence/assets/records.json) and the named [read-only cases](../../florence-evidence/assets/cases.json). Reset each row. Start as `lead` on `orchard/01` unless specified. Use [the editor setup](../../florence-records/references/checks.md) on separate copies for U05 and U06. For browser checks, locate controls by role and accessible name and wait for visible states. Labels below are examples.

| ID | Action | Expected screen and interaction |
| --- | --- | --- |
| U01 | Clear selection, then type the `buried` question with the microphone denied. | “Choose a child” offers two distinguishable Orchard profiles. No evidence appears until selection. Select 01 and find the folded blue map with a source control for n01. |
| U02 | Run `correction`, open its source by keyboard, then compare `history`. | The current excerpt shows the February 28 visit, entered March 3 by shift-a. March 1 appears as the prior answer only in the dated history view. Closing the excerpt restores focus to its control. |
| U03 | Run `conflict`, then `missing-period`, then simulate an outage. | First see two attributed reports, “Unresolved” and a qualified review option. Next see insufficient evening evidence. Finally see “Unable to check” and Retry. No earlier answer remains under a new question. |
| U04 | Delay `buried`, switch to 02, run `switch`, then deliver the first result. | Only the wooden train and n02 appear under the new heading. No old result flashes in captions, source panels or announcements. |
| U05 | As editor, change n01 from “blue map” to “red map”. Cancel review. Repeat with a concurrent edit before confirming. | Before and after text and the intended child are clear. Cancel leaves the source unchanged. The stale attempt shows the new version and requires fresh review. |
| U06 | Confirm a new routine note as editor. Lose the acknowledgement, reconnect and check status. | “Checking save” precedes “Saved”. One accepted timeline entry appears after reload. Verify the count against the separate lifecycle check. |
| U07 | Open the `conflict` sources in two tabs. Lock, sign out and return as `visitor`. Try Back, the other tab and a saved source link. | Both tabs hide prior content on lock. The new user sees no health excerpt, stale draft, result count or existence hint, including via accessible names. |

Repeat at [320 CSS pixels wide](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html) with keyboard only. Check wrapping and focus around sticky controls. For [modal dialogs](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/), check focus enters, stays inside while tabbing and returns on Escape. Pair with [voice exercises V08, V10, V12 and V13](../../florence-voice/references/acceptance.md) using their own setup. Verify actual announcements separately with a screen reader. Record failures and untested paths by ID.
