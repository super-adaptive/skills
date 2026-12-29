---
name: retrospective
description: Look back on a finished delivery run and improve the way of working. Harvests the Claude Code transcripts, git history and ticket comments of the shipped tickets, finds friction (corrections, interrupts, fail loops, repeated command chains, permission prompts, context found again and again), keeps it in a friction ledger, and turns friction that recurs into improvements - CLAUDE.md rules, allowlists, hooks, scripts, skill edits or new skills - as pull requests or tickets. Use after shipping, when a pending retrospective is waiting, or when someone asks for a retro, a retrospective, "lessons learned", "wat kunnen we verbeteren" or "what slowed us down" about work done with agents.
argument-hint: "[--run <runId> | ticket keys] [--confirmed]"
allowed-tools: Bash(node "${CLAUDE_SKILL_DIR}/scripts/setup.mjs" *) Bash(node "${CLAUDE_SKILL_DIR}/scripts/harvest.mjs" *) Bash(node "${CLAUDE_SKILL_DIR}/scripts/ledger.mjs" *)
metadata:
  version: "0.1.0"
---

# Retrospective

Turns one delivery run into improvements of the process. You find and propose; you never merge, and you never change
the default branch.

- **Fresh context.** Run in a new session, not in the one that did the work. A session that wrote the code is a poor
  judge of how it got there.
- **Evidence or it didn't happen.** Every finding cites at least one transcript line, commit or ticket comment.
- **Ledger before action.** One run is an anecdote. Small fixes may act on one occurrence; new skills and automation
  need repetition. The thresholds live in `scripts/ledger.mjs`, not in your judgement.
- **Improvements go through the same gate as other work.** Low-risk changes become a pull request, everything else a
  ticket in the backlog. People review both.
- **Never improve yourself in place.** A finding about this skill becomes a pipeline-scoped ticket, never an edit of
  this file.

Speak the user's language (`language` in the config), also in the report. `<skill>` below is `${CLAUDE_SKILL_DIR}`, the
folder that holds this file. `$RETRO_HOME` is `~/.claude/retrospective` unless the variable is set: the ledger is
personal and spans projects.

## 0. Use the project's own version

```bash
node "${CLAUDE_SKILL_DIR}/scripts/setup.mjs" status
```

- `handOverTo` is set: read that file and follow it instead of this one.
- `ready` is false: `references/setup.md` has the first-run setup. This skill needs only the ticket system and how to
  reach it; another Super Adaptive skill may have stored those already.
- `ready` is true: go on.

## 1. Pick the run and confirm

1. Arguments: `--run <runId>`, or ticket keys (`/retrospective ABC-1,ABC-2`), and optionally `--confirmed`.
2. Without arguments, list `$RETRO_HOME/pending/*.json` whose `project` is this project. None: ask which tickets to look
   back on.
3. Read the pending file. Its shape is in `references/delivery-integration.md`. With ticket keys only, work out the
   branches and the git range from the tickets and the git log, and say what you found.
4. Unless `--confirmed` was passed, ask "Run a retrospective over <runId> (<tickets>)?" with *Yes*, *Later* (keep it
   pending) and *Skip* (delete the pending file and stop). If you can't ask, because you run headless without
   `--confirmed`, stop and leave the pending file in place.

## 2. Harvest

```bash
node "<skill>/scripts/harvest.mjs" --tickets <ABC-1,ABC-2> --branches <feat/abc-1-x,...> --since <since> \
  --repo <project> --git-range <gitRange> --out "$RETRO_HOME/work/<runId>.harvest.json"
```

Create `$RETRO_HOME/work` first. Read the harvest JSON, not the raw transcripts. Open a transcript line only when an
excerpt is ambiguous: `sed -n '<line>p' <file> | head -c 2000`.

Then add what the script can't see:

- **Tickets**, through `tickets.access`: the comments of each ticket. Collect every time it was parked for missing
  input, and what was missing, plus any rework that review sent back.
- **CI**, when `gh` or another CI tool is available: the runs on the default branch in the window that failed while the
  local checks were green.

## 3. Analyse

Go through the signal families in `references/signals.md`. For each candidate:

1. **Noise or friction?** A message in the middle of a run that answers a question the agent asked is not a
   correction, though the question itself may be a finding: why did the agent have to ask? One flaky test is noise.
2. **Root cause.** Merge signals that share a cause. A fail loop, three tool errors and a correction can all be one
   missing line in CLAUDE.md.
3. **Primitive.** Choose the cheapest primitive that removes the cause, from the table in `references/signals.md`.
   When the behaviour can be checked mechanically, prefer a hook, script or allowlist over a sentence in CLAUDE.md.
4. **Scope.** Project, global or pipeline: see `references/routing.md`.
5. **Key.** Run `node "<skill>/scripts/ledger.mjs" list` first, and reuse a key when it is the same friction in other
   words. Only a new friction gets a new kebab-case key.

Write the findings to `$RETRO_HOME/work/<runId>.findings.json`:

```json
[{
  "key": "build-before-test",
  "family": "failure",
  "primitive": "hook",
  "scope": "project",
  "summary": "Agent runs tests before compiling; 3 red loops on missing generated sources",
  "proposal": "PostToolUse hook on Edit for *.kt that runs ./gradlew compileKotlin",
  "runId": "<runId>", "project": "<absolute repo path>", "tickets": ["ABC-1"],
  "evidence": [{ "session": "…", "file": "…", "line": 212, "excerpt": "…" }]
}]
```

Keep a finding even when it isn't due yet. The ledger is the memory that makes the second and third time count.

## 4. Ledger

```bash
node "<skill>/scripts/ledger.mjs" add --file "$RETRO_HOME/work/<runId>.findings.json"
node "<skill>/scripts/ledger.mjs" due
```

Act only on the entries `due` returns. The rest stay `watching`.

## 5. Act on what is due

Use the action table in `references/routing.md`.

**As a pull request**: claude-md, rule, allowlist, docs, and a skill edit of 20 changed lines or fewer.

1. In the repository of the scope, create `retrospective/<runId>` from the default branch, in a separate worktree when
   the current one has uncommitted changes.
2. One commit per ledger key, with the message `retrospective(<key>): <summary>` and the evidence in the body.
3. Push and open a pull request with the label `retrospective`; its body is the matching section of the report. Never
   merge.
4. `node "<skill>/scripts/ledger.mjs" set <key> pr-open --ref <pr url>`
5. Global scope while `~/.claude` is not a repository with a remote: put the change as a patch in the report under
   "Apply by hand", and set `pr-open` with `--note manual`.

Follow the allowlist safety rules in `references/routing.md`. Never a wildcard over destructive or outbound commands.

**As a ticket**: hook, script, skill, workflow, refine-rubric, and a larger skill edit.

1. Look for a duplicate first: search the ticket system for the key words, with the label `retrospective`. Found one:
   add the new evidence as a comment, and don't create another.
2. Otherwise create a ticket in the backlog, with the label `retrospective`. Keep the part people read short: the
   friction, how often it happened, and the proposed primitive. Put the evidence and a draft of the implementation in a
   separate, clearly marked section for the agent, so the refinement has a running start.
3. `node "<skill>/scripts/ledger.mjs" set <key> ticketed --ref <ticket key>`

## 6. Close the loop

For every ledger entry with status `pr-open` or `ticketed`, look up the outcome: the state of the pull request, or the
status of the ticket.

- Merged or done: `applied`.
- Closed or cancelled: `rejected`, with a `--note` that says why when you can see it. A rejected entry comes back only
  when its evidence has doubled.

Then run `node "<skill>/scripts/ledger.mjs" stats`. When the precision of one primitive drops below 50% over five or more
decisions, add a pipeline-scoped finding about this skill.

## 7. Report and finish

1. Write `$RETRO_HOME/reports/<project name>/<runId>.md` from `assets/report.md`, in the user's language.
2. Delete the pending file.
3. Finish with five lines at most: the biggest friction, the pull requests, the tickets, how many frictions are still
   being watched, and where the report is.

## Never

- Commit to the default branch, merge a pull request, or rewrite history.
- Change the code that was just shipped. A product bug found on the way becomes a normal ticket, without the
  `retrospective` label.
- Propose anything without evidence, or turn one occurrence into a new skill.
- Add a CLAUDE.md line that repeats an existing one. Read the file first and edit the line that is there.
- Edit this skill.
