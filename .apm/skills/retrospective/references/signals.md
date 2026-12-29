# Signal families

Each row: what `scripts/harvest.mjs` (or step 1) detects, how to tell noise from friction, and the primitive it usually points to. Families are ordered by signal strength.

## 1. Intervention by the user (strongest)

| Signal | Harvest field | Noise when | Usually becomes |
|---|---|---|---|
| Mid-run correction | `corrections` (`likelyCorrection` is only a hint) | It answers a question the agent asked | `claude-md` or `rule` (path-scoped if it is about one area of the code) |
| Interrupt | `interrupts` | The user stopped for an unrelated reason | `skill-edit`: missing stop condition or missing step |
| Manual commit | `humanCommits` | Release or version bump done by hand on purpose | `script` or `skill-edit` when the same kind of commit keeps appearing |
| Parked for missing input | ticket comments | The information could not have been known | `refine-rubric`: refine should have asked |
| Question to the user | `questionsToUser` | A real product decision | `claude-md` (a standing default) when the same question recurs across tickets |

## 2. Repetition

| Signal | Harvest field | Noise when | Usually becomes |
|---|---|---|---|
| Same command chain across sessions | `repeatedSequences` | It is the skill's own intended sequence | `script` (deterministic steps) or `skill` (steps that need judgement) |
| Same files read before the first edit | `contextDiscovery` | The file is the ticket's own target | `claude-md` pointer, `docs`, or a path-scoped `rule` |
| Same question across tickets | `questionsToUser` | Different decisions that happen to be phrased alike | `claude-md` default |

## 3. Failure and waste

| Signal | Harvest field | Noise when | Usually becomes |
|---|---|---|---|
| Fail loop (same command red 3+ times) | `failLoops` | Genuine TDD red/green on a new test | `hook` (format, compile or codegen before test) or `claude-md` (correct command) |
| Recurring tool error | `toolErrors` | One-off typo | `claude-md` (paths, commands) or project setup via `docs` |
| Churn (5+ edits to one file in one session) | `churn` | A large new file built up step by step | `refine-rubric` (spec gap) or `rule` |
| Green locally, red in CI | `gh run list` | Infra outage | `hook` or `skill-edit`: align the local gates with CI |
| Rework sent back by review | ticket comments and PR reviews | A taste call | `refine-rubric` or `claude-md` |

## 4. Harness friction

| Signal | Harvest field | Noise when | Usually becomes |
|---|---|---|---|
| Permission denial | `permissionDenials` | The command was rightly blocked | `allowlist` (see the safety rules in `references/routing.md`) |
| Hook block | `hookBlocks` | The hook did its job | `skill-edit` (teach the agent the rule up front) or relaxing the hook |
| Compaction | `compactions` | Long but healthy session | `skill-edit`: split the skill or move work to a subagent |

## 5. Cost and lead time (weighting, not findings)

`metrics.byPhase` gives minutes, tokens and human wait time per phase. Do not create findings from it alone. Use it to:

- rank due entries: friction in the most expensive phase goes first in the report;
- make the effect of applied improvements visible across reports.

## Primitive choice, cheapest first

1. `allowlist` / `claude-md` / `rule` / `docs`: one line, instantly reversible.
2. `skill-edit`: changes an existing playbook.
3. `hook`: deterministic enforcement; worth it when the agent keeps forgetting.
4. `script`: deterministic steps that do not need a model.
5. `refine-rubric`: moves a problem upstream.
6. `skill` / `workflow`: new playbook or orchestration; only for repeated, judgement-heavy work.

If something can be checked mechanically, prefer the hook or script over a CLAUDE.md sentence that asks nicely.
