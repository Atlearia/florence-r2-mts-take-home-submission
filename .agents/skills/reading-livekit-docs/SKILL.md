---
name: reading-livekit-docs
description: Verify LiveKit SDK details and provider support from public documentation for Florence.
license: MIT
metadata:
  author: livekit
---

# Reading LiveKit documentation

Use the project's `livekit-docs` MCP with generic SDK terms. Start with `docs_search`,
then `get_pages` for the current reference. Use `code_search` for public examples.
Keep identifiers, project details, notes and transcripts out of queries. If unavailable,
look up the same public pages at https://docs.livekit.io/ or use `lk docs` if already
installed. This workflow requires no login, account linking or feedback submission.

## How to research

- **Search before you read.** Search returns per-page excerpts, which is usually enough to pick the
  right page. Fetch full pages only once you know which one you need, or you'll fill the context
  window with pages you don't use.
- **Use code search for how, docs for what.** Docs tell you a parameter exists. LiveKit's own
  examples show how it's called. When a docs page and a working example disagree, go with the
  example and mention the discrepancy.
- **Use the changelog for version questions.** "Is X available yet", "when did Y change", and "why
  doesn't this argument exist" are answered by the changelog, not search.
- **Check the version you're on.** The installed SDK and CLI determine what works, and a documented
  feature may not exist in the installed version. For any CLI command, `--help` on the installed
  binary outranks every other source.

## Reporting what you found

- **Cite the page** when a decision rests on it, so the user can check you.
- **Say when you couldn't verify something.** "I could not confirm this signature against the docs"
  is useful to the user. A silent guess isn't.
- **Mark unverified code.** If you had to write LiveKit code without a lookup, add a comment at the
  call site saying it's unverified, and say so in your reply.
- **Don't invent a flag or parameter to make an example look complete.** An incomplete example with
  a note is better than a plausible fabrication.

## When sources disagree

Compare the public reference with the actual SDK version in the project.
Explain any discrepancy locally and flag unverified behavior.
