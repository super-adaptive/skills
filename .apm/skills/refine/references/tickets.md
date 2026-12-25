# Tickets

A ticket says where the work stands. The spec in the repository says what the work is. When both hold the content, they
drift apart, and nobody knows which one to believe.

## Reading

Use the tool in `tickets.access`. Tool names differ per setup, so look at what the MCP server or CLI offers rather than
assuming a name.

| System | Up | Down |
|---|---|---|
| Jira | the `parent` field; on older projects the "Epic Link" field | JQL `parent = ABC-90` |
| Linear | parent issue, then the project | sub-issues; issues of the project |
| GitHub Issues | the parent of a sub-issue: `gh api repos/{owner}/{repo}/issues/{n}/parent` | `gh api repos/{owner}/{repo}/issues/{n}/sub_issues` |
| Azure DevOps | relation `System.LinkTypes.Hierarchy-Reverse` | relation `System.LinkTypes.Hierarchy-Forward` |
| `paste` or `none` | ask the user to paste the ticket and what it belongs to, or work from the description they give | same |

`tickets.hierarchy` runs from high to low. Stop at `tickets.refineUpTo`: higher levels are investment and portfolio
decisions that this team doesn't make. A missing parent is normal; say so and refine what there is, without inventing one.

If access fails, say what failed and offer to work from pasted text. Don't end the session over it.

## Changing, after approval

**The refined ticket** gets a short text a stakeholder can read: what will be possible and for whom, what is out, and a
link to the spec. Keep what others wrote in the description when it isn't covered by the spec. Set
`tickets.statuses.refined` when it is configured. Otherwise name the status you would choose in the approval table.

**Its children** get one of these:

| Situation | Action |
|---|---|
| Fully covered by the spec, not started | close, with a comment that links the refined ticket and the spec |
| Partly covered | keep, and cut the text down to what the spec doesn't cover |
| Being worked on by someone | leave alone, name the person in the table, and let the team decide |
| Not covered | leave alone |

- Close, never delete: comments and history stay findable. Use the status or resolution that means "not separately done",
  so closed children don't count as delivered work.
- Don't create stories or sub-tasks for the new spec. Tasks live with the spec, where the building agent uses them.
- The spec must be reachable from the ticket. When it isn't pushed yet, write the path and the branch, not a dead link.
- Never touch a ticket above the refined one, other than the comment the team explicitly asked for.
