---
name: florence-interface
description: Plan or review Florence caregiver web screens for child selection, source inspection, correction, shared-device privacy, keyboard access and recovery after interruption.
---

# Florence interface

Trace a task through the screens the caregiver sees. For each transition identify the selected child, available action, feedback, focus destination and what must disappear. Use [the screen walkthrough](references/walkthrough.md) with fictional data. For a design review, distinguish expected states from observations of a working interface.

1. **Select safely.** Keep the active child and an authorized distinguishing detail visible at decisions. Require explicit selection when names overlap. On a shared device, provide a quick lock. Remove prior content from view, the accessibility tree and pending announcements on lock or account change. Keep names and note text out of page titles, URLs and notifications.
2. **Check the source.** Put a descriptive source control beside each claim. Open the cited revision at the supporting passage, label event and entry dates separately, and preserve the return point. Distinguish an unresolved conflict, insufficient documentation and a failed lookup. Offer a useful next step for each. Give restricted users a generic response with no evidence counts.
3. **Correct and recover.** Let authorized editors compare the current and proposed text before confirming. Make the child and changed fields explicit. If the source changed, show the newer revision for review. If the save outcome is unknown, offer a status check before retry. See [W3C error prevention](https://www.w3.org/WAI/WCAG22/Understanding/error-prevention-legal-financial-data.html).
4. **Support quiet use.** Keep a complete typed path with readable answers, captions and controls for stopping audio. Check [keyboard access, visible focus and non-color cues](https://www.w3.org/TR/WCAG22/). Expose brief [status messages](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html) such as “Answer ready” without moving focus or automatically announcing sensitive text. Keep the full answer accessible on demand.
