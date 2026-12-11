# The desk — product vision

A desk for one person's own work: a ledger of what was decided, what is open, and where they left off — read
back as pages, never as a chat log.

## What the desk is

It is a **record with a reading surface**, not an assistant with a memory. The record is `log.jsonl` and it is
append-only. Everything a person sees — the pages, the brief, the summary — is **derived from that record by
code**, so a stale or wrong page cannot exist: it is rebuilt from the log every time.

Its promise, in one line: **evidence over assertion.**

## How it feels

- **Quiet.** It says what happened and stops. No encouragement, no summary of what it just did, no questions it
  does not need answered.
- **Small.** One line is a note, not a document. A page is a view, not a report.
- **Plain.** A sentence, never a payload. The person is reading their own work, not the machine's.

## What it refuses to ship

**A claim without a receipt.**

If the desk says a line was recorded, that line is in the ledger, and the desk shows the receipt that names it:
`recorded <id> <date>`. If it refused, it says `refused: <reason>` — a sentence the person can act on. If
neither, it says nothing was recorded.

A model's own sentence is never the evidence. The desk composes the answer from the record, so a claim the
record does not support cannot reach the person. This is the one refusal everything else is built on: a desk
that says "this should now be recorded" when it is not is worse than a notebook, because the person trusts it.

The other refusals follow from it:

- **A placeholder.** An append-only record has no delete. A line written to see it work is permanent except by
  closure.
- **An invented date.** A date is plausible when it is today or inside the project's own range. A date that is
  neither is refused, and the refusal names it.
- **A summary the person cannot check.** Every item shown carries the id of the line it came from, or it is not
  shown.
- **A silent pass.** A missing fact is loud: a missing key, an unreachable provider, an unwired module — each
  says so, at the place it is missing.
