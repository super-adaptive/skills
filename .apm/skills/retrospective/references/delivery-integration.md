# Offering a retrospective after delivery

The retrospective works best when the skill that ships the work offers it, right after the merge. Add this as the last
step of that skill (a `/ship-it`, `/release` or similar), after the merge to the default branch succeeded.

Installed as a plugin, this skill has the plugin's name in front. Then write `/super-adaptive:retrospective` wherever this
page says `/retrospective`.

```markdown
## Last step: offer a retrospective

1. Work out the run:
   - `runId` = `<YYYY-MM-DD>-<short sha of the default branch after the merge>`
   - `tickets` = every ticket shipped in this run, the whole train
   - `branches` = their branch names
   - `gitRange` = `<sha before the merge>..<sha after>`
   - `since` = the earliest creation date of those tickets, or 30 days ago
2. Write `$RETRO_HOME/pending/<runId>.json` (default `~/.claude/retrospective/pending/`).
3. In an interactive session, ask "Run a retrospective over this run?":
   - **Yes, now**: start it in a fresh context, in the background:
     `claude -p "/retrospective --run <runId> --confirmed" > ~/.claude/retrospective/logs/<runId>.log 2>&1 &`
   - **Later**: leave the pending file; `/retrospective` picks it up.
   - **Skip**: delete the pending file.
4. In a headless session, leave the pending file and end with
   "Retrospective ready: /retrospective --run <runId>".
```

Without such a step, run `/retrospective ABC-1,ABC-2` by hand after shipping.

## Pending file

```json
{
  "runId": "2026-12-18-a1b2c3d",
  "project": "/abs/path/to/repo",
  "tickets": ["ABC-123", "ABC-124"],
  "branches": ["feat/abc-123-slug", "feat/abc-124-slug"],
  "gitRange": "9f8e7d6..a1b2c3d",
  "since": "2026-12-01T00:00:00Z",
  "createdAt": "2026-12-18T09:12:00Z"
}
```

## Permissions for a background run

A background `claude -p` can't ask for permission. Give it what it needs up front, in `~/.claude/settings.json` or with
`--allowedTools`:

- `Bash(node <skill folder>/scripts/*)`
- `Bash(git worktree:*)`, `Bash(git switch:*)`, `Bash(git add:*)`, `Bash(git commit:*)`,
  `Bash(git push -u origin retrospective/*)`
- `Bash(gh pr create:*)`, `Bash(gh pr view:*)`, `Bash(gh run list:*)`
- the tools of the ticket system in `tickets.access` for listing, commenting on and creating tickets
- `Edit` and `Write`; the retrospective only edits in its own `retrospective/<runId>` worktree
