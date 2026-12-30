# Super Adaptive skills

Agent skills for working the Super Adaptive way: describe work at the level of the intent, and work the details out
together with an agent. Written for Claude Code, and installable with [APM](https://microsoft.github.io/apm/), as a
Claude Code plugin or with the [skills CLI](https://github.com/vercel-labs/skills).

| Skill | For | Leaves behind |
|---|---|---|
| [`ideation`](.apm/skills/ideation/SKILL.md) | Someone with a half-formed idea. You talk, by voice if you like; the agent mirrors it back with diagrams and asks questions only when you invite them. | An idea document |
| [`refine`](.apm/skills/refine/SKILL.md) | A product owner and a team. The agent leads the refinement on a shared canvas in the browser, with questions, diagrams and clickable prototypes. | An approved spec in the repository, and tidied tickets |
| [`ship-it`](.apm/skills/ship-it/SKILL.md) | Whoever finished a piece of work. The agent runs the checks, merges by the team's route and cleans up. It asks only when something needs a decision. | The work on the default branch, with a note on how it was verified |
| [`retrospective`](.apm/skills/retrospective/SKILL.md) | Whoever just shipped work with agents. The agent reads back the sessions of the run, finds what caused friction, and keeps count across runs. | Pull requests for small fixes, tickets for larger ones, and a report |

```mermaid
flowchart LR
  idea([Rough idea]) --> ideation --> doc[Idea document]
  doc --> refine
  ticket[Ticket] --> refine
  refine --> spec[Spec in the repository]
  refine --> status[Tickets: status and a link]
  spec --> build([Build]) --> shipit[ship-it]
  shipit --> retrospective
  retrospective --> better[Rules, allowlists, hooks, skills:<br/>as pull requests or tickets]
```

## Install

Pick **one** of these three channels. They all install the same four skills, so with two channels you can get every skill
twice.

**[APM](https://microsoft.github.io/apm/getting-started/installation/)**, in a project, or with `-g` for yourself in every
project:

```bash
apm install super-adaptive/skills --target claude
apm install -g super-adaptive/skills --target claude
```

**Claude Code plugin:**

```bash
claude plugin marketplace add super-adaptive/skills
claude plugin install super-adaptive@super-adaptive
```

A plugin puts its name in front of its skills: `/super-adaptive:refine` instead of `/refine`.

**skills CLI:**

```bash
npx skills add super-adaptive/skills
```

You need Node 20.12 or later. Then start Claude Code in the repository you work in, or in a folder that holds several
cloned repositories:

```
/ideation
/refine ABC-123
/ship-it ABC-123
/retrospective ABC-123,ABC-124
```

## The first run

A skill needs to know how your team works. The first time, it looks around, asks what it can't find out (ticket system
and levels, spec framework, where idea documents go, how finished work lands), and installs a version in the project:

```mermaid
flowchart TB
  call["/refine ABC-123"] --> check{Project has its own<br/>version and config?}
  check -- yes --> work[Refine with the team's settings]
  check -- no --> ask[A few questions] --> install[Copy the skill, write the config] --> work
```

| Path | What it is |
|---|---|
| `.claude/skills/<skill>/` | the project's own copy; it wins over your personal one |
| `.super-adaptive/config.json` | the team's answers, shared by all skills |
| `.super-adaptive/sessions/` | canvas sessions; ignored by git |

Commit the first two and the whole team has the same setup. The config never holds passwords or tokens: the skills use
the MCP server or command-line tool you are already signed in to.

Supported spec frameworks: [OpenSpec](https://github.com/Fission-AI/OpenSpec),
[superpowers](https://github.com/obra/superpowers) and plain Markdown.

## Shipping

`/ship-it` takes the work on a branch from "done" to merged:

```mermaid
flowchart LR
  work([Finished work]) --> docs[Spec and docs<br/>in line] --> verify[Run the checks,<br/>replay the evidence]
  verify -- fails --> fix[Fix] --> verify
  verify -- passes --> land[Commit and merge<br/>by the team's route] --> finish[Ticket, cleanup,<br/>retrospective]
```

It merges by itself, but it stops and asks when it shouldn't decide alone, for example:

- the branch changes the checks themselves (CI, lint settings, the `ship` settings), or removes, skips or loosens a test:
  a person approves that diff first
- bringing in the default branch gives a conflict
- the checks still fail after three rounds of fixing

There are two routes. With `pull-request`, the default, it pushes, opens a pull request, waits for CI and merges exactly
the commit it verified; a required review is left to the reviewer. With `local-merge` it merges into the default branch
on your machine and pushes that, without a pull request. GitHub goes through `gh`, other hosts through their own
command-line tool or MCP server.

The team's choices are the `ship` settings in `.super-adaptive/config.json`:

```json
{
  "ship": {
    "route": "pull-request",
    "mergeStrategy": "squash",
    "checks": ["npm run lint", "npm test"],
    "beforeMerge": [{ "run": "npm run test:e2e", "when": ["src/**"] }],
    "afterMerge": [{ "run": "npm run docs", "when": ["docs/**"] }],
    "protectedPaths": ["policies/**"]
  }
}
```

The first run asks for `route`, `mergeStrategy` (`merge`, `squash` or `rebase`) and `checks`; the rest is optional.
`when` limits a command to changes in matching files, and `protectedPaths` adds files that need a person's approval.

To have tickets moved, set `tickets.statuses.inReview` (when the pull request opens) and `tickets.statuses.done` (when
the work is merged) to status names from your ticket system. The first run offers this once. Without them `/ship-it`
leaves the ticket as it is and says so.

`ship-it` is adapted from the [`ship-it` plugin](https://github.com/applab-nl/claude-code-plugins/tree/main/ship-it)
by AppLab (MIT).

## The retrospective

After shipping, `/retrospective` starts in a fresh session and reads the Claude Code transcripts, the git history and the
ticket comments of the run. Two small Node scripts do the counting, so the agent only interprets:

```mermaid
flowchart LR
  run([Shipped run]) --> harvest[harvest.mjs: signals<br/>with evidence] --> analyse[Agent: root cause,<br/>primitive, scope]
  analyse --> ledger[(ledger.mjs: friction<br/>ledger, thresholds)]
  ledger -- due, small --> pr[Pull request]
  ledger -- due, larger --> ticket[Ticket in the backlog]
  ledger -- not yet --> watch[Watched, counted<br/>again next run]
```

A one-line fix, such as a CLAUDE.md rule or an allowlist entry, may follow from one occurrence. A new hook needs two, a
new script or skill three, on at least two tickets. The retrospective never merges and never edits itself. The ledger
lives in `~/.claude/retrospective/`, outside any repository, so that a friction seen in a second project is noticed.
`/ship-it` offers a retrospective once the work has landed. To offer it at the end of a ship skill of your own, see
[`delivery-integration.md`](.apm/skills/retrospective/references/delivery-integration.md).

## The refinement canvas

A small Node server without dependencies, on `127.0.0.1` only. The server sends nothing anywhere: its data stays on the laptop that runs it.
The page loads one thing from outside: the [Mermaid](https://mermaid.js.org) library from jsDelivr, pinned to a version
and hash. Where that is blocked, the agent sends drawings as SVG instead. Prototypes run sealed off, without network.

## Develop

```
.apm/skills/<skill>/   the skills: this is what gets installed
shared/                files every skill carries a copy of; edit them here, then run npm run sync
scripts/               repository tooling
test/                  tests, including the canvas in a real browser, with the only npm dependencies
```

```bash
(cd test && npm ci && npx playwright install chromium)
npm test
apm install --target claude   # try the skills in this repository; also refreshes apm.lock.yaml
```

Keep dependencies and lockfiles out of the root: Claude Code would install them for everyone who installs the plugin.

## Release

1. Set the new version in `apm.yml`, both at the top and in the `marketplace` entry, and in every `SKILL.md`.
2. Run `apm pack`. It generates `.claude-plugin/marketplace.json`; never edit that file by hand.
3. Commit `apm.yml`, `marketplace.json` and the `SKILL.md` files together, and tag the commit `v<version>`.

Claude Code compares versions: people who installed the plugin get no update as long as the version stays the same, even
when the skills changed. CI fails when `marketplace.json` is out of date (`apm pack --check-versions --check-clean`) or
when a version differs (`npm test`).

## License

[MIT](LICENSE)
