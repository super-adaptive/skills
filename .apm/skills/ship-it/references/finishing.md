# Finishing

The merge is done and stands, whatever happens below. A step that fails is reported, not a reason to undo anything. The
order after the merge: default branch, ticket, `afterMerge`, clean up, retrospective.

## Update the default branch locally

`<after>` is the default branch's commit with the merge in it:

```bash
git -C "<primary>" fetch origin
git -C "<primary>" rev-parse "origin/<default>"          # <after>
```

When step 1 of the skill found the work merged already, `<after>` is that merge commit (`mergeCommit` on the host) and
`<before>` is its first parent, `<after>^1`. With `rebase` you can't tell where it started: there is no `<before>`.

With `local-merge` the primary checkout is up to date already. With `pull-request`:

- `<wt>` is `<primary>`: `git switch <default>`, then `git merge --ff-only "origin/<default>"`.
- Otherwise, if `<primary>` is on `<default>` and clean (see `references/landing.md`):
  `git -C "<primary>" merge --ff-only "origin/<default>"`.
- `<primary>` is on another branch, or not clean, or can't fast-forward: leave it alone and report it. Another session
  may be working there.

## Ticket

| Moment | Status |
|---|---|
| the pull request is open | `tickets.statuses.inReview` |
| the work is merged | `tickets.statuses.done` |

The ticket is the one that was given, or the key in the branch name, the commits or the spec. Use the tool in
`tickets.access`. None found, or no system: say "no ticket linked" in the report and go on.

- A status that isn't in the config: leave the ticket as it is, and say so. Don't choose one.
- Never move a ticket back, and never touch the levels above it.
- Work in other repos still has to land for the same ticket: it is done only after the last one.
- `paste`, or access fails: tell the person which ticket goes to which status. Don't keep trying.

## Commands after the merge

Run `ship.afterMerge` in the updated checkout: from the folder that holds the config in `<primary>`, or from the shared
folder with several repos. In order, each as `( cd "<folder>" && <run> )`. One with `when` runs only if a glob matches
the changed files you listed before the merge.

- One fails: report it with its output, don't retry, and name the commands after it that you didn't run.
- The default branch could not be updated locally: don't run them, and list them in the report.
- They leave changed files behind: report those, and don't commit them to the default branch.

## Clean up

Follow "Cleaning up" in `references/landing.md`.

## Offer a retrospective

Only when the `retrospective` skill is available in this project or to this user, there is a `<before>`, and no pending
file or report for this `<after>` exists yet. Otherwise skip this without a word.

`<retrospective>` below is the name of that skill in your skill list: `retrospective`, or with the plugin's name in front,
as in `super-adaptive:retrospective`. When both are there, use `retrospective`.

1. Write `<retro>/pending/<runId>.json`, where `<retro>` is the absolute path of `$RETRO_HOME`, or of
   `~/.claude/retrospective` when that isn't set. Create `<retro>/pending` and `<retro>/logs` first.

```json
{
  "runId": "2026-12-18-a1b2c3d",
  "project": "/abs/path/to/repo",
  "tickets": ["ABC-123"],
  "branches": ["feat/abc-123-slug"],
  "gitRange": "9f8e7d6..a1b2c3d",
  "since": "2026-12-01T00:00:00Z",
  "createdAt": "2026-12-18T09:12:00Z"
}
```

| Field | Value |
|---|---|
| `runId` | today's date and the short form of `<after>` |
| `project` | `<primary>` |
| `tickets` | every ticket that landed. Without one, the branch name, because the retrospective searches by it |
| `gitRange` | `<before>..<after>` |
| `since` | when the oldest of those tickets was created, or 30 days ago |

2. Ask: "Run a retrospective over this run?"
   - **Yes, now:** start it in a fresh context, in the background:
     `cd "<primary>" && claude -p "/<retrospective> --run <runId> --confirmed" > "<retro>/logs/<runId>.log" 2>&1 &`
   - **Later:** leave the file; `/<retrospective>` picks it up.
   - **Skip:** delete the file.
3. With no one to ask, leave the file and end with "Retrospective ready: /<retrospective> --run <runId>".
