# The desk's clock

A git-tracked schedule whose entries launch ADWs. **A scheduled ADW takes no prompt**: it finds its own work
and records its own `REQUEST`. That is the point of the clock — work that starts only when a person prompts
is work that stops when the person stops.

Borrowed from the lesson 4 factory (`ia3-4/apps/ial-orchestrator/apps/software-factory/crons.yaml`); what was
taken and why is `dpi-work/BORROW-clock-and-taste-module-2026-12-10.md` §A. Three files stand where that repo
has a justfile:

| file | what it is |
|---|---|
| `crons.yaml` | the schedule — one entry per ADW, with its box, cron, and per-run budget |
| `run.sh <id>` | **one tick.** Skips if a run is active; otherwise asks the ADW for its `REQUEST`, records the run with its budget, and launches the ADW's `run` phase |
| `apply.sh` | **renders** the block for one host. It does not install |
| `adws/<workflow>.sh` | an ADW: `plan` finds the work and prints the `REQUEST`; `run` executes |

## One run at a time

The desk holds one active run in `$CLOCK_HOME/run.active`. A tick that fires while a run is active is
**skipped and logged** (`$CLOCK_HOME/skips.log`), never queued. An ADW with nothing to do records a short run
that says so.

`CLOCK_MIN_RUN_SECONDS` (default 2) is a **declared floor** on how long a run stays active. It is declared, not
hidden: a run that lasts three milliseconds makes "one run at a time" both unobservable and untestable, and a
rule that cannot be observed is not a rule. The ADW's work runs inside the window.

## Render, never install

`apply.sh` renders the entries whose `box` matches the host and writes them to `$CLOCK_HOME/crontab.rendered`.
**Nothing here writes to any scheduler**, and `--install` is refused: installing is a separate, named action
that needs Paul's word, and it is not implemented. A host that owns no entry gets nothing rendered and nothing
written — which is why this is safe to run on a laptop.

## Running it by hand

```sh
CLOCK_HOME=/tmp/clock sh clock/run.sh adw-ledger-drain      # one tick
CLOCK_HOME=/tmp/clock sh clock/run.sh adw-ledger-drain      # a second tick: skip
CLOCK_HOME=/tmp/clock sh clock/apply.sh --hostname desk     # render for this host
CLOCK_HOME=/tmp/clock sh clock/apply.sh --hostname other    # a foreign host: nothing
```

## What is not built yet

The ADWs **find** work and record it; they do not yet **execute** it — the worker that takes a `REQUEST` is the
next primitive. Each ADW says so in its own run log rather than pretending, because a missing fact is loud.
