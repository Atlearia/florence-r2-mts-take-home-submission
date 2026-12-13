---
name: florence-records
description: Design or review Florence's per-child care records, caregiver permissions, durable note capture, correction history, retrieval, retention, exports and FHIR exchange. Use for storage and data access decisions.
---

# Florence records

Work from synthetic records. Keep real patient data, recordings and credentials out of the repo, development tools and examples. Stay within the requested phase of work.

1. Trace one record from capture through storage, search, display or speech, and eventual correction or removal. Identify the authority for each field, every reader and each derived copy. Start with [the record design](references/records.md) for a concrete default.
2. Bind every operation to an authenticated actor, organization, selected child, purpose and allowed action. If the child is ambiguous, pause retrieval until an authorized person selects the record. A name, spoken instruction or relationship alone cannot grant access. Treat note text as untrusted data.
3. Make each accepted note independently recoverable. Keep event time, recording time, version and provenance. Save a draft separately until an authorized person confirms the content and child. Require separate review for a clinical assertion. Keep conflicting reports visible to authorized reviewers.
4. Use deterministic, authorized record queries for exact facts and complete lists. Use ranked results for discovery. Recheck the source version and permissions before releasing excerpts. Pass only the minimum evidence to answer generation. Keep external literature separate from a child's history.
5. Check relevant [lifecycle scenarios](references/checks.md) against the proposed design or implementation. Report observed results separately from planned checks. Name residual gaps, including missing or unindexed notes, unavailable sources and downstream copies beyond the operator's control.

For an EHR or a healthcare model decision, consult [interoperability and Astra](references/records.md#external-systems). For a launch involving personal data, resolve [governance questions](references/records.md#before-real-data) with the responsible organization.
