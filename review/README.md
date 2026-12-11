# The review

The last piece of the loop, and the piece that decides **what the loop may do without a person.**

When the worker lands an outcome, the review runs the **code gates** on it and a **reviewer** against the
desk's taste, and returns a verdict **per criterion**: `ship`, or `needs-human`.

```
clock/run.sh <entry>            one tick
  worker/run.sh <run-id>        takes the REQUEST, runs the workflow, writes <run-id>.outcome
    review/run.sh <run-id>      judges the outcome, writes <run-id>.review
```

## The review decides; it does not act

**`ship` is a verdict, not a merge.** There is no merge here, no send, no spend, and no network call —
`review/` contains no `git`, `gh`, `curl`, `ssh`, `scp` or `rsync` invocation, and the unit test asserts it.
Merging, sending or paying is a separate, named, approved action that needs Paul's word.

The only thing the review writes is the review record, beside the outcome it judges.

## The gates, then the taste

`gates.sh` runs the **hard gates** first, deterministically. A taste verdict can only ever **block or
escalate** — it can never turn a failed gate into a ship. That is the source's rule (the course's
`adw_review_pr.py`: *"a taste verdict can only block or escalate; code merges only when every gate holds and
every criterion passes"*), and it is the desk's own: evidence over assertion.

| gate | fails when |
|---|---|
| `outcome-present` | there is no outcome to judge |
| `outcome-bound` | the outcome names a different run than the one under review |
| `worker-succeeded` | the worker's own exit status was not 0 |
| `receipt-names-the-effect` | the receipt is a bare status — `done`, `ok`, `nothing` — and not an effect |
| `receipt-artefact-exists` | the receipt names a file and that file is not on disk (`n/a` when it names none) |

Then each **criterion** is judged against a line of the desk's vision, and the record cites the line it used.
A criterion whose line is not in the vision **fails**: it was judged against nothing.

## The verdict record

`$CLOCK_HOME/runs/<run-id>.review`. Every line is a **named field at column 0**, and the top-level
`verdict:` is the **first** one in the file, so a reader that takes the first never takes a criterion's by
mistake.

```
review: ok-run
outcome: /…/ok-run.outcome
workflow: adw-ledger-drain
at: 2026-12-11T03:59:27Z
verdict: ship
reason: every gate holds and every criterion passes
gates: 4 passed, 0 failed, 1 not-applicable (of 5)
criteria: 3

criterion: receipt
gate: receipt-names-the-effect — pass — closed one open item in project garden-shed
taste: **A claim without a receipt.**
verdict: pass
…
```

The summary carries **three numbers, never one ratio**: `4/5 passed` beside `verdict: ship` reads as a
failure when the fifth gate was `n/a`, and a summary must not say something the verdict contradicts.

`review/run.sh` exits 0 whenever the review **completed** and the record was written, whatever the verdict:
the verdict is the record's, not the exit code's.

## What is not built yet

**No model reads the outcome.** The gates are deterministic and so is the reviewer: each criterion is a check
expressed against a vision line, and the record cites it so the citation can be checked. A model reviewer —
with terminology, expertise and memory, as the course's stage has — is the next primitive, and this file says
so rather than looking like one. What the criteria can already do is the part that matters most: **a failed
gate can never become a ship.**
