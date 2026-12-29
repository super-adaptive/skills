# Landing

`<wt>`, `<primary>`, `<branch>`, `<default>` and `<root>` come from step 1 of the skill. Run `gh` from `<wt>`, and from
`<primary>` once the worktree is gone.

A checkout is **clean** when `git status --short --untracked-files=all` shows nothing but the setup files of step 0 that
stay uncommitted, and folders that `git worktree list` shows as worktrees of this repository.

## 1. Bring in the default branch

A new commit can drop an approval that was given. So with an open pull request, look first:
`gh pr view <number> --json headRefOid,mergeStateStatus,reviewDecision`. Go straight to 2 when `reviewDecision` is
`APPROVED`, `mergeStateStatus` is not `BEHIND` or `DIRTY`, and `headRefOid` is `git -C "<wt>" rev-parse HEAD`.

```bash
git -C "<wt>" fetch origin
git -C "<wt>" merge-base --is-ancestor "origin/<default>" HEAD   # exit 0: nothing to bring in, go to 2
git -C "<wt>" merge --no-edit "origin/<default>"
```

Use `git -C "<wt>" rebase "origin/<default>"` instead of the merge only when `ship.mergeStrategy` is `rebase` and
`origin/<branch>` doesn't exist. A pushed branch is never rebased.

- **Conflict:** read the conflicting parts with `git -C "<wt>" diff` first, then undo with `merge --abort` or
  `rebase --abort`. Show those parts, propose how to resolve them, and ask. After the answer, merge or rebase again,
  resolve as agreed, stage those files and finish with `git -C "<wt>" commit --no-edit` or
  `git -C "<wt>" -c core.editor=true rebase --continue`. Then steps 3 and 4 of the skill again.
- **`git -C "<wt>" diff --quiet "origin/<default>" HEAD` now exits 0:** the work was on `<default>` already. Treat
  it as "nothing to ship" in step 1 of the skill.
- **It brought something in:** run steps 3 and 4 of the skill again. This is not a round of fixing by itself.

## 2. Fix the commit

`<verified>` is `git -C "<wt>" rev-parse HEAD`: the commit that passed steps 3 and 4, with everything committed. Only
this commit may be merged. Any new commit, yours or someone else's, means verifying again and a new `<verified>`. Only a
commit that does nothing but tick evidence in the spec becomes the new `<verified>` as it is.

## 3. The verification note

It goes in the pull request, or in the merge commit when there is no pull request. With `local-merge` and `rebase` there
is neither, so put it in the final report.

```markdown
## How this was verified

- Checks: `npm run lint`, `npm test`, passed on <verified>
- Evidence: <flow or property>, replayed: <what you saw>
- Existing tests edited: <file, what changed and why>, or "none"
- Approved by a person: <files that judge a change, and who approved them>, or "nothing needed approval"
- Not verified: <what, and why>, or "nothing"
- Waiting for approval: <the question and the files; only while it is open>
```

Say only what happened. Judgement points you looked at yourself are evidence, not an approval.

## 4. Commands before the merge

Run `ship.beforeMerge` last, when everything else is green: after 5b for a pull request, at the start of 6 for a local
merge. In order, each as `( cd "<root>" && <run> )`. One with `when` runs only if a changed file matches a glob.

- One fails: treat it as a failed check.
- One changes files: commit those, verify again, and don't run that command a second time. After any other new commit,
  all of them run again.

## 5. Route `pull-request`

These are the commands for GitHub. Other hosts: see the end of this section.

### 5a. Push and open

```bash
git -C "<wt>" push -u origin HEAD
```

Rejected: stop and report. A hook that fails here is a failed check.

An open pull request is reused. Otherwise write the body from the repository's pull request template, or else: what
changed and why, links to the ticket and the spec, and the verification note.

```bash
cd "<wt>" && gh pr create --base "<default>" --head "<branch>" --title "<title>" --body-file - <<'EOF_BODY'
<body>
EOF_BODY
```

For an existing pull request, and after every new `<verified>`, read the body with `gh pr view <number> --json body`,
replace the whole verification note and nothing else, and write it back with `gh pr edit <number> --body-file -`.

Then move the ticket: `references/finishing.md`, under "Ticket".

### 5b. Wait for CI

First work out which checks to **expect**: the jobs in this repo's CI whose triggers and path filters fit this change.

Start **one** watcher in the background and wait for the notification that it has ended. Don't poll it, don't schedule
wake-ups, and don't start this skill again.

```bash
cd "<wt>" && for i in $(seq 30); do gh pr checks <number> --json name >/dev/null 2>&1 && break; sleep 10; done
gh pr checks <number> --watch --interval 30
```

The first line gives CI five minutes to register its checks; leave it out when you expect none. If nothing can notify
you, run it in the foreground with the longest timeout there is; when that runs out, leave the pull request open and
report.

- **Green** is exit code 0 with every expected check there and finished.
- **Checks are missing, or none are reported:** fine only when you expected none, because `detected.ci` is empty or the
  triggers and path filters rule them out. Say so in the note. Otherwise start the watcher once more, and then ask.
- **A check failed:** find it with `gh pr checks <number> --json name,state,link`, and read the log with
  `gh run view <run id from the link> --log-failed`. Fix the cause: back to step 3 of the skill, one round. For a check
  that isn't required, see `UNSTABLE` below.

### 5c. Look once more

```bash
gh pr view <number> --json state,isDraft,headRefOid,mergeable,mergeStateStatus,reviewDecision,reviews,comments
gh pr checks <number> --json name,state,link
gh api --paginate "repos/{owner}/{repo}/pulls/<number>/comments"
```

Leave `{owner}` and `{repo}` as they are; `gh` fills them in.

| What you see | What you do |
|---|---|
| `headRefOid` is not `<verified>` | someone pushed: fetch, `merge --ff-only "origin/<branch>"`, and back to step 3 of the skill |
| an expected check is missing or not finished for `<verified>` | back to 5b |
| a comment or review with a finding | step 6 of the skill says which ones block |
| `reviewDecision` is `REVIEW_REQUIRED` or `CHANGES_REQUESTED`, or `mergeStateStatus` is `BLOCKED` | report what is missing and who can give it, leave the pull request open and stop. The next run picks it up |
| `BEHIND` | back to 1 |
| `DIRTY` | back to 1, which shows the conflict |
| `DRAFT` | ask whether it is ready |
| `UNSTABLE` | a check that isn't required still runs: wait as in 5b. It failed: read its log, and step 6 of the skill says whether it blocks. If not, mention it and merge |
| `UNKNOWN` | the host is still working it out: look again after a few seconds, a few times at most |
| `CLEAN` or `HAS_HOOKS` | merge |

### 5d. Merge

Write down `<before>`, the default branch's commit before the merge, then merge with the flag of `ship.mergeStrategy`:

```bash
git -C "<wt>" fetch origin && git -C "<wt>" rev-parse "origin/<default>"                # <before>
cd "<wt>" && gh pr merge <number> --<merge|squash|rebase> --match-head-commit <verified>
gh pr view <number> --json state,headRefOid,mergeCommit
```

No `--delete-branch`: it also touches local branches and checkouts, and the cleanup below looks first.

- `state` is `MERGED`: go to `references/finishing.md`.
- Still `OPEN` without an error: a merge queue has it. Report that and stop; the next run cleans up.
- Refused because the head commit differs: back to 5c. Refused by a rule of the host: report and stop.
- Refused by a permission check of your own session: ask the person once. Don't rephrase the command to get past it.

### Other hosts

The same steps hold for GitLab, Azure DevOps and others, through the CLI or MCP server that is available. Look at its
help for the commands. What must not get lost:

- one background wait for the pipeline of `<verified>`
- the comments, the approvals and the merge state, read just before the merge
- a merge of exactly `<verified>`, right away and not "when the pipeline succeeds". GitLab takes the commit as `sha`. If
  the host can't check it, compare the head of the merge request with `<verified>` right before you merge
- afterwards, the merged state and the head commit as the host reports them

No CLI or MCP server: push the branch, hand over the link for opening the pull request together with the text for it,
and stop.

## 6. Route `local-merge`

The primary checkout must be free for the merge:

```bash
git -C "<primary>" branch --show-current
git -C "<primary>" status --short --untracked-files=all
git -C "<primary>" log --oneline "origin/<default>..<default>"
```

- **`<wt>` is `<primary>`:** you work there yourself, so run `git switch <default>` once it is clean.
- **Otherwise** it must already be on `<default>` and clean. If not, stop and ask: another session may be working there.
- The last command must print nothing. Commits there were never pushed, and your push would publish them: stop and ask.

**When you go back from here** to 1 or to step 3 of the skill, or stop before the merge is committed, and `<wt>` is
`<primary>`: run `git switch <branch>` first. You start this section from the top when you get here again.

When the host can tell whether `<default>` is protected, look before you merge: with rights to bypass the rules, the
push would simply succeed. On GitHub:

```bash
cd "<wt>" && gh api "repos/{owner}/{repo}/rules/branches/<default>" --jq '.[].type'
gh api "repos/{owner}/{repo}/branches/<default>" --jq .protected
```

- **A rule other than `deletion` or `non_fast_forward`:** stop and suggest the route `pull-request`.
- **No such rule, but `true`:** read `gh api "repos/{owner}/{repo}/branches/<default>/protection"`. If it limits more
  than force pushes and deletions, stop and suggest `pull-request` too. The answer `Branch not protected` is fine.
- **Any other error, or in doubt:** ask.

Then fetch again, because someone may have pushed during the checks:

```bash
git -C "<primary>" fetch origin && git -C "<primary>" merge --ff-only "origin/<default>"
git -C "<primary>" rev-parse HEAD                                       # <before>
git -C "<primary>" merge-base --is-ancestor <before> <verified>         # not exit 0: back to 1
```

Then merge by `ship.mergeStrategy`:

| Strategy | Command |
|---|---|
| `merge` | `git -C "<primary>" merge --no-ff --no-commit <verified>`, then commit |
| `squash` | `git -C "<primary>" merge --squash <verified>`, then commit |
| `rebase` | `git -C "<primary>" merge --ff-only <verified>`, no commit of its own |

```bash
git -C "<primary>" commit -F - <<'EOF_MESSAGE'
<subject in the style of the repository>

<what landed and why, and the verification note>
EOF_MESSAGE
git -C "<primary>" diff --quiet <verified> HEAD && git -C "<primary>" push origin "<default>"
```

- **A hook refuses the commit:** put the checkout back with the commands below. The first drops what the hook rewrote,
  but not the setup files of step 0. Clean again: treat it as a failed check. Not clean: stop and report what is left.

  ```bash
  git -C "<primary>" restore -- . ':!*.super-adaptive/*' ':!*.claude/skills/ship-it/*'
  git -C "<primary>" reset --merge
  git -C "<primary>" status --short --untracked-files=all
  ```

- The `diff` finds a difference: a hook changed something that was never verified. Don't push; report and stop.
- **The push is rejected:** stop and report. Say that the merge exists only in `<primary>`. Undo nothing, clean up
  nothing, and don't try again. If the host protects the branch, suggest the route `pull-request`.
- The push succeeds but its output says that rules were bypassed: quote that in the report.

## Cleaning up

Read what you still need of this skill first: when it runs from the copy in `<wt>`, its files go with the worktree.

Then the proof that the work has landed. Without it, keep the worktree and the branches, and report.

| Route | Proof |
|---|---|
| `pull-request` | the host says merged, **and** `git merge-base --is-ancestor "<branch>" <commit>` exits 0 for the head commit the host merged, or for `origin/<default>` after a fetch |
| `local-merge` with `merge` or `rebase` | `git fetch origin`, then `git merge-base --is-ancestor "<branch>" "origin/<default>"` exits 0 |
| `local-merge` with `squash` | git can't see it. In the run that merged and pushed, the worktree may go. Keep the branch, local and remote, and say that its content has landed |

**1. The worktree,** when `<wt>` is not `<primary>`:

```bash
git -C "<wt>" worktree list
git -C "<wt>" status --short --ignored
```

- Another worktree inside `<wt>`: keep `<wt>` and the branch, and report. Git would delete that one along with it.
- Changed or untracked files: keep the worktree and the branch, and name the files. If they are only the setup files of
  step 0, say so: this may be the only copy of the team's answers.
- Ignored files (`!!`) disappear with the worktree, without a warning from git. Dependencies and build output may go.
  Ask about anything made by hand that `<primary>` doesn't have, such as an `.env` or a local database.

If this session entered the worktree with `EnterWorktree`, leave it with `ExitWorktree` and the action `keep`. Then:

```bash
cd "<primary>" && git worktree remove "<wt>"
```

If git refuses, report it and leave it. If the session itself was started in `<wt>`, its shell stops working when the
folder is gone: do the rest first, and this and the local branch at the very end, in one command.

**2. The remote branch,** if it exists and isn't in someone's fork:

```bash
git -C "<primary>" ls-remote origin "refs/heads/<branch>"        # <remote tip>
cd "<primary>" && gh pr list --base "<branch>" --state open      # must be empty
git -C "<primary>" push origin --delete "<branch>"
```

- No `<remote tip>`: the host removed the branch already.
- It must be the commit that was merged. With `local-merge` an older one will do, when
  `git -C "<primary>" merge-base --is-ancestor <remote tip> <verified>` exits 0; if an earlier session merged,
  `<verified>` is the tip of `<branch>`. Otherwise keep the branch and report.
- A pull request that builds on this branch: keep the branch and report. Without GitHub, ask the host in its own way, or
  skip this check when it can't tell.

**3. The local branch.** It can't be checked out anywhere, so this comes after the worktree, or after `<primary>` went
back to `<default>`.

- `pull-request`: `git -C "<primary>" branch -D "<branch>"`. After a squash or rebase git can't see the merge; the proof
  above is what makes this safe.
- `local-merge`: `git -C "<primary>" branch -d "<branch>"`. If git refuses, keep the branch and report.
