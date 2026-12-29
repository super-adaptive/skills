# Routing: scope, threshold, action

## Scope

Decide where the improvement lives by asking who else would benefit.

| Scope | When | Target |
|---|---|---|
| `project` | The friction is about this codebase: its build, its domain, its conventions, its paths | `<repo>/CLAUDE.md`, `<repo>/.claude/rules/`, `<repo>/.claude/settings.json`, `<repo>/.claude/skills/` |
| `global` | The friction is about how this person works, across repos: tooling habits, language preferences, generic commands | `~/.claude/CLAUDE.md`, `~/.claude/settings.json`, `~/.claude/skills/` |
| `pipeline` | The friction is in the way of working itself: the skills for ideation, refine, building, shipping and this retrospective | `retrospective.pipelineRepo` in the config. Not set: the project's own copies in `.claude/skills/`, and say that the change belongs upstream too |

Tie-breakers:

- In doubt between project and global, choose project. The ledger moves an entry to global by itself once it shows up
  in a second project.
- Anything about the steps of a workflow skill is pipeline, even when it was noticed in one project.
- Secrets, tokens and credentials never go into any of these files.

## Thresholds

Defaults; override them in `$RETRO_HOME/config.json`.

| Primitive | Occurrences | Distinct tickets |
|---|---|---|
| claude-md, rule, allowlist, docs | 1 | 1 |
| skill-edit, refine-rubric, hook | 2 | 1 |
| script, skill, workflow | 3 | 2 |

A rejected entry comes back only when its occurrences have doubled since the rejection.

## Action

| Primitive | Action |
|---|---|
| claude-md, rule, allowlist, docs | pull request in the scope's repository |
| skill-edit, 20 changed lines or fewer | pull request in the scope's repository |
| skill-edit, larger | ticket |
| hook, script, skill, workflow, refine-rubric | ticket in the backlog, label `retrospective` |

## Allowlist safety

Allowed in a direct pull request:

- Read-only or local, reversible commands: test, lint, build, typecheck, `git status/diff/log`, `gh pr view/list`,
  `gh run list/view`.
- Narrow patterns. Prefer `Bash(pnpm vitest:*)` over `Bash(pnpm:*)`.

Never in a direct pull request; a ticket at most, with the risk spelled out:

- Destructive commands: `rm`, `git reset --hard`, `git push --force`, `git clean`, dropping databases.
- Outbound or supply-chain commands: `curl`, `wget`, `npm publish`, package installs with wildcards, `docker push`.
- Deploys, anything that touches production, and anything that reads secrets.
- Any bare wildcard such as `Bash(*)` or `Bash(git:*)`.

## CLAUDE.md hygiene

- Read the target file first. Edit an existing line rather than adding a near-duplicate.
- One line per rule, imperative, with the reason in a few words: "Run `pnpm vitest`, not `pnpm test` (test runs e2e
  too)".
- When a CLAUDE.md gets long (more than about 150 instructions), prefer a path-scoped rule in `.claude/rules/` and say so
  in the pull request.
