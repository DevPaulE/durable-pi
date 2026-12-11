# WO — <title> (round <N>)

**Owner:** <seat>. **written_at:** <date>. **Status: PROPOSED.** **base:** <repo> <commit>.
**terminal_condition:** closed when Paul signs the row set, or marks this REJECTED.

## The claim
<what changes, in one line>

## The rows
| # | row | pass when | command |
|---|---|---|---|
| R1 | <requirement> | <the evidence that closes it> | <the command> |
| R2 | … | … | … |

At least one row is a **valid case** (so the gate cannot pass by refusing everything).

## The red-first gates
Each row is shown **RED at the base commit before the build** (see `gate.sh`). A gate never seen RED is decoration.

## Constraints
- No push without Paul's word.
- Never touch the live desk (4790/4791).
- No outbound action (ticket, email, post, external account write) without Paul's explicit yes to that action.
- A seat never declares its own work complete; a different seat cross-checks the committed diff.

## Done means
- The rows RED at the base, GREEN at the new commit, with the two exit codes recorded.
- The unit test for any deterministic half, passing.
- `verify.sh` run by a different seat, with its receipt.

## The backport
<what to port into `templates/WO/` when this is done, per BACKPORT.md>
