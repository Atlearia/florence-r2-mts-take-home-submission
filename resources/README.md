# Mobile app development resources

The [handoff exercise](handoff.md) uses fictional records. [Hospital forms](hospital_forms/catalog.json) lists public blank sources for the optional local library. The [Windows helper](windows.ps1) synthesizes test audio in memory.

## Installed skills

- [LiveKit skills](https://github.com/livekit/agent-skills/tree/bebe6dd9a07427726b2d006768356f85f3d2690c) cover [documentation](../.agents/skills/reading-livekit-docs/SKILL.md), [agent design](../.agents/skills/building-livekit-agents/SKILL.md) and [testing](../.agents/skills/testing-livekit-agents/SKILL.md). Local edits remove account setup, feedback, CLI telemetry and cloud defaults. They require deliberate confirmation for dictated changes and validated speech. See the [MIT license](upstream/livekit-skills/LICENSE).
- [Supabase Postgres best practices](https://github.com/supabase/agent-skills/tree/c9be0e931b7930f7d02126d04774d904c381e7d7) includes [indexes, concurrency and access control](../.agents/skills/supabase-postgres-best-practices/SKILL.md). The [row security example](../.agents/skills/supabase-postgres-best-practices/references/security-rls-basics.md) was adapted to use transaction-local identity. See the [MIT license](upstream/supabase-skills/LICENSE). The skill works as a reference without a Supabase account.

## Refreshing the references

[sources.lock.json](sources.lock.json) records each upstream repository, full commit, license and local SHA-256. Keep the upstream licenses with the skills.

To refresh, compare the pinned source with a chosen revision, inspect instructions and data flows, preserve local adaptations, then update the commit and hashes of the reviewed files. Run `python resources/verify.py`. The check detects local drift against this manifest. It does not authenticate a changed manifest, test the examples or approve any provider for sensitive use.
