# The worker

It takes the `REQUEST` a clock run recorded and runs the work it names. The clock *finds* work; the worker
*does* it.

```
clock/run.sh <entry>          one tick: records the run and its REQUEST, launches the entry's ADW
  clock/adws/<workflow>.sh run <run-id> <record>     the ADW hands the run on
    worker/run.sh <run-id>    the worker: reads the REQUEST, routes it, records the outcome
      worker/workflows/<workflow>.sh <run-id> <record>   the workflow's work
```

| file | what it is |
|---|---|
| `run.sh <run-id>` | reads the run record, routes on the workflow it names, runs that workflow, writes the outcome |
| `workflows/<workflow>.sh` | one workflow's work. Prints one line beginning `receipt:` — what changed |

## The outcome

Written to `$CLOCK_HOME/runs/<run-id>.outcome`, bound to the run id it came from:

```
outcome: adw-ledger-drain-20261211T034102Z
entry: adw-ledger-drain
workflow: adw-ledger-drain
finished: 2026-12-11T03:41:02Z
worker_rc: 0
receipt: wrote work/adw-ledger-drain-20261211T034102Z.md — claimed garden-shed, line dated 2026-02-26: …
```

It is deliberately **not** named `.txt`: the clock's own record is the newest `runs/*.txt`, and a second
`.txt` would be read as "the run" by anything that takes the newest one.

## A fault is loud, and it names the thing

- a run with no record → `worker: fault: the run record is missing at <path> — nothing to route`
- a record naming a workflow that does not exist → `worker: fault: no workflow named '<w>' — looked for <path>`
- a REQUEST that disagrees with its record about the workflow → `worker: fault: … names '<a>' but its REQUEST names '<b>'`

Nothing falls back to a default workflow. A REQUEST naming no work the worker can do is a fact the person
needs; a worker that silently does nothing is the failure this primitive exists to prevent.

## What the worker may do

**It runs work. It does not send, pay, or write outside the desk.** Every effect is a file under
`$CLOCK_HOME`, plus — where a workflow says so — a file under the desk root. There is no network call and no
key in this directory, because those need Paul's word and there is no code path here for them.

The shipped workflows are bounded on purpose: the drain **claims** the oldest unclosed item and writes a work
order; it does not append to the ledger. A scheduled job that writes to an append-only record on its own is
Paul's decision, not a step in a primitive.
