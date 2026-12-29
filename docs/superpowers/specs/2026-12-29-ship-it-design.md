# ship-it: design

Status: approved, 2026-12-29

## Intent

A `/ship-it` skill in this package takes finished work on a branch through the checks and lands it. It completes the
chain ideation, refine, build, ship, retrospective. It is adapted from the `ship-it` plugin of AppLab (MIT), and works
for any team, not for one person's setup.

## Goals

- One invocation from "the work is done" to "merged and cleaned up", without questions on the normal path.
- Follow the method: the producer verifies first, behaviour over inspection, at most three rounds of fixing and then
  escalation, and a change never decides on the rules that judge it.
- Same first run, config and updates as the other skills.

## Non-goals

Deploying, releasing, upgrading dependencies, applying migrations. A team can list its own commands to run before or
after the merge.

## Constraints

- A skill is installed as a folder of its own, so it can't reach outside it. Shared files are copied by `npm run sync`.
- `SKILL.md` stays under 500 lines, its description under 1024 characters.
- No personal conventions: no Linear sentinel, no `phantom`, no fixed commit style.

## Approaches

1. **One shared skill, project differences in the config (chosen).** Updates arrive through APM, and the team's
   answers survive them.
2. **Generate a tailored skill per project,** as the plugin does. More freedom, but every project gets a fork that APM
   would overwrite.
3. **Copy the plugin's skill as it is.** Least work, but it carries one person's setup and ignores the config, the
   evidence in the spec and the retrospective.

## Design

### Config

| Setting | Required | Meaning |
|---|---|---|
| `ship.route` | yes | `pull-request` (default) or `local-merge` |
| `ship.mergeStrategy` | yes | `merge`, `squash` or `rebase` |
| `ship.checks` | yes | commands that must pass, in order, cheap to expensive; an empty list is a deliberate "none" |
| `ship.beforeMerge`, `ship.afterMerge` | no | list of `{ "run": "...", "when": ["glob"] }`; `when` is optional |
| `ship.protectedPaths` | no | globs of extra files that judge a change, next to the built-in list |
| `tickets.statuses.inReview`, `tickets.statuses.done` | no | the statuses a ticket gets on opening and on merging |

`language`, `tickets.system` and, when there is a system, `tickets.access` are required too. `setup.mjs` validates the
`ship` settings, and detects check scripts, CI and the default branch as hints for the interview.

### Flow

1. **Prepare:** find the state of the branch and resume there; for a merged branch only the ticket,
   the cleanup and the offer of a retrospective are left. Bring spec and docs in line with what was built; ask about
   unplanned differences.
2. **Verify:** run `ship.checks`, then replay the evidence from the spec. Three rounds of fixing at most, then stop and
   say what failed and why. Never weaken a check to get past it.
3. **Protect the checks:** when the branch changes CI, existing checks or the `ship` config, a person approves that
   part before the merge. For existing tests that means removed, skipped or loosened ones; other edits to tests are
   normal work, listed in the verification note.
4. **Land:** commit in the style of the repository, bring in the default branch, check again when that changed the
   branch, then merge by the configured route once everything is green. The agent merges by itself. The pull request or
   merge commit says how the change was verified.
5. **Finish:** update the ticket, run `afterMerge`, clean up branch and worktree, and offer the retrospective.

It stops and asks on a conflict, an unclear fix, or a finding whose severity is in doubt. It never force-pushes, skips
hooks, or removes a branch or worktree with work that isn't merged.

## Evidence

- **Flows:** a project without `ship` settings gets the first-run interview; one with them is `ready`. A consumer that
  installs the package with APM gets the skill.
- **Properties:** an invalid route, strategy or check list is refused; existing settings survive an install; the other
  skills need no `ship` settings.
- **Judgement points:** the skill reads like its siblings, and an agent following it stops where this design says so.

## Left to the builder

Exact wording, the split between `SKILL.md` and references, and how checks are detected.
