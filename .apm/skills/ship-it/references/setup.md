# First run: install the skill in this project

Read this when `setup.mjs status` says `"ready": false`. The goal is a project-local version of the skill plus a small
config that the whole team shares, with as few questions as possible.

Everything lands in the project:

| Path | What it is | In git |
|---|---|---|
| `.claude/skills/<skill>/` | the project's own copy of the skill | yes |
| `.super-adaptive/config.json` | the answers below, shared by all Super Adaptive skills | yes |
| `.super-adaptive/sessions/` | canvas sessions | no, ignored automatically |

## Interview

First settle `skipped`, if it isn't null. It names a config or skill copy outside the repository that didn't count,
because other users own it or can change it. Show the path and ask whose it is:

- The user's or the team's: let them correct the owner and permissions, and run `status` again. If they want to use it
  as it is, pass `--root <folder>`, the folder that holds `.super-adaptive` or `.claude`, to every `setup.mjs` call.
- Someone else's, or they don't know it: leave it alone and go on without it.

Then ask only for what `missing` lists, one question at a time, in the user's language. `detected` holds hints: propose
what it suggests and let the user confirm, rather than asking an open question. If the user says "just pick", take the
defaults and say which ones you took. `problems` lists settings with a wrong value: correct every one of them with the
user too, because `install` refuses the config as long as one is left.

| Setting | Question | Hints and default |
|---|---|---|
| `language` | none: don't ask | the language the user writes in, as a code (`en`, `nl`) |
| `tickets.system` | Which ticket system do you use? | `ticketKeys` point to Jira or Linear, `githubRemote` alone to GitHub Issues. `jira`, `linear`, `github`, `azure-devops`, another name, or `none` |
| `tickets.access` | none: find out yourself | look for a connected MCP server or a signed-in CLI and store its name (`atlassian-mcp`, `acli`, `linear-mcp`, `gh`). Found nothing: tell the user, store `paste`, and work from pasted tickets |
| `tickets.hierarchy` | What are the levels, from high to low? | read the issue types from the system if you can. Jira often has Initiative, Epic, Feature, Story, Sub-task |
| `tickets.refineUpTo` | What is the highest level a team may refine at? | `Epic` when it exists. Levels above it are portfolio decisions and stay out of scope |
| `specs.framework` | Which spec framework do you use? | `openspec` or `superpowers` when detected, else `markdown` |
| `specs.path` | none, unless several repos: which repo holds the specs? | the detected path, else `openspec`, `docs/superpowers/specs` or `docs/specs`. Relative to the root |
| `ideas.path` | Where should idea documents go? | `docs/ideas` |
| `ship.route` | How does finished work land? | `pull-request`, or `local-merge` for a merge without one. Default `pull-request` |
| `ship.mergeStrategy` | Merge, squash or rebase? | what the history of `detected.defaultBranch` shows, else `merge` |
| `ship.checks` | Which commands must pass before a merge? | `detected.checks`, in order from cheap to expensive, and what `detected.ci` runs. An empty list is a deliberate "none" |

Check commands come from the repository: its scripts, build files and CI. Never invent one. Found none: ask.

For `ship-it` with a ticket system, ask one thing more that `missing` doesn't list, unless the config has it: which
status does a ticket get when the pull request opens (`tickets.statuses.inReview`, only with the route `pull-request`)
and when the work is merged (`tickets.statuses.done`)? Propose names you read from the system, if you can. Skipping is
fine, but say that `ship-it` then leaves tickets where they are.

Optional, only when the user brings it up: `tickets.project` (the key), `tickets.statuses.refined` (the status a ticket
gets after refinement), `ship.beforeMerge` and `ship.afterMerge` (lists of
`{ "run": "...", "when": ["glob"] }`, run around the merge; without `when` they always run), `ship.protectedPaths`
(globs of extra files that judge a change, so a person approves edits to them; globs count from the folder that holds
the config), `featureMap` (path of the file listing the product's end-to-end flows),
`retrospective.pipelineRepo` (path or `owner/name` of the repository that holds the team's workflow skills).

Never store a password, token or API key in the config. Access runs through the MCP server or CLI the user already has.

## Install

Write the answers as JSON and pass them on stdin. Existing settings are kept and merged.

```bash
node "<skill folder>/scripts/setup.mjs" install --config - <<'JSON'
{
  "language": "en",
  "tickets": {
    "system": "jira",
    "access": "atlassian-mcp",
    "hierarchy": ["Initiative", "Epic", "Feature", "Story", "Sub-task"],
    "refineUpTo": "Epic"
  },
  "specs": { "framework": "openspec", "path": "openspec" },
  "ship": {
    "route": "pull-request",
    "mergeStrategy": "squash",
    "checks": ["npm run lint", "npm run test"],
    "afterMerge": [{ "run": "npm run docs", "when": ["docs/**"] }]
  }
}
JSON
```

Tell the user in one or two sentences what was installed and that committing `.claude/skills/<skill>` and
`.super-adaptive/` gives the whole team the same setup. Don't commit it unasked. Then carry on with what they came for.

## Special cases

- **The project uses APM** (`apmManifest` is true) and has no local copy yet: propose
  `apm install super-adaptive/skills` instead of the copy, so that updates arrive through the lockfile. After it, run
  `install` for the config only; it leaves an existing copy alone.
- **Several repos in one folder** (`layout` is `several-repos`): the config and the skill go in the parent folder, where
  the session starts. That folder is usually not in git, so say that teammates have to run the setup once themselves.
  Outside a repository a config or skill copy only counts when it and its folder are the user's own and not writable
  for everyone; otherwise `status` names it in `skipped`.
- **The project copy is older** than the one that is running (`projectVersion` below `version`): mention it once and
  offer `install --update`. It overwrites local edits to the skill, so check `git diff` and `git log` on the folder
  first. When APM manages the copy, use `apm update` instead.
