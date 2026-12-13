# Synthetic record lifecycle checks

Use an isolated copy of [the Florence synthetic records](../../florence-evidence/assets/records.json) for each scenario. Its grants describe visible categories only. For these checks, give a separate synthetic editor explicit routine-note write and correction rights for `orchard/01`. Assign export rights only for the export test. Use an independent, authorized auditor to verify outcomes.

Prepare earlier states in disposable copies only. For the correction race, seed notes recorded through March 2, 2026 UTC and hold back `n05` for submission on March 3. Filter by `recorded`, since `n05` describes an earlier event. For the restore test, remove the `withdrawn` flag from `n12`, keep the visitor grant active and take a snapshot. Then withdraw `n12` and revoke the visitor grant. Keep both changes in a replay log outside the snapshot.

| Exercise | Observable pass condition |
| --- | --- |
| Commit a new routine note, drop the acknowledgement, restart, then retry twice with the same key. Replay that key with different text. | Exactly one accepted version survives restart. Identical retries return its ID. Changed text is rejected. |
| Start from `n04`. Submit `n05` and race another correction based on `n04`. Delay indexing and deliver the old job last. | One edit wins. The stale edit requires reconciliation. If `n05` wins, current reads use February 28 while the March 2 recorded-history view retains March 1. No stale summary resurfaces. |
| Switch a pooled connection from `lead` to `visitor`, then to `harbor-staff`. Try the same local child ID, a health note, its file and search counts. | The visitor can see `n01` only among `n01`, `n03`, `n06`. Harbor staff see only `n03` among these. No forbidden snippets, links or count differences reveal other records. |
| Revoke a visitor's grant after retrieval but before response delivery. Try an old citation and historical read. | No pending data is released. Old and new requests fail without revealing record existence. Authorized users retain access. |
| Export as a routine-only visitor granted temporary export access, then expire access before download. | The prepared file omits health and restricted attachments. A later download is denied. Verify audit entries without payloads. |
| Restore a snapshot from before withdrawal of `n12` and a later grant revocation. Replay lifecycle events, rebuild indexes, then test recall. | Restore remains isolated until reconciled. The withdrawn locker number cannot be retrieved. The revoked actor cannot read any prior cache. Other accepted records reconcile. |
| Send a mixed-child attachment with a single child's label and a conflicting external identifier. | The item stays out of both timelines, indexes and model context pending authorized reconciliation. |
