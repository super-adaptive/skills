---
name: ship-it
description: Land finished work, from "the work is done" to merged and cleaned up. Runs the project's checks, commits, pushes, merges by the team's route, updates the ticket and removes the branch and worktree. Use when someone says "ship it", "wrap up", "land this", "close out the branch" or "we're done, merge it".
argument-hint: "[ticket key]"
allowed-tools: Bash(node "${CLAUDE_SKILL_DIR}/scripts/setup.mjs" *)
metadata:
  version: "0.1.0"
---

# Ship it
