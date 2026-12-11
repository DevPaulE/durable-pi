# templates/WO — what a round is scaffolded from

`clock/adws/adw-round-cycle.sh` takes the first `queued` round in `rounds.yaml` and copies this directory to
`orchestrator/<id>/`. So a round starts with the gate discipline already in it, rather than with a blank
directory and a memory of the rules.

| file | what it is |
|---|---|
| `WO.md` | the work order's shape: the claim, the rows, the red-first gates, the constraints, the backport |
| `gate.sh` | the acceptance gate's skeleton, carrying rules 1–9 in its header |
| `verify.sh` | the independent verifier, delegating to `dpi-work/tools/verify-claim.sh` |

## Two copies, and the honest note about them

**This copy is the scaffold.** It lives with the repo it scaffolds, so a round is reproducible from
`durable-pi` alone.

**The governance copy is `dpi-work/templates/WO/`.** It is the one Paul signed (T1–T3), and it carries
`BACKPORT.md` — the append-only log of every rule that proved itself and was ported back. A backport lands
*there*, because the log is the compounding step and a log split across two repos compounds nothing.

**The risk this creates, said out loud:** the two copies can drift, and the gate's rules are exactly the thing
that must not. A round's `gate.sh` and this one must be kept in step by hand until the template is generated
from the governance copy rather than copied. That is a real piece of work and it is not pretended away here.
