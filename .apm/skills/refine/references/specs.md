# Writing the spec

Whatever the framework, the spec has to carry all of this:

- why the work exists and who benefits
- behaviour, including what happens when things go wrong
- what is out of scope
- decisions with their reason, and the options that were rejected
- assumptions you made that the team saw
- the evidence: flows, properties and judgement points
- the screens and integrations involved, by name
- a link to the ticket, and to the idea document when there was one

Follow what the repository already does over what is written here: look at two or three existing specs first. When the
framework brings its own skill or command for writing a spec, use that and feed it the approved content. Don't let it
start the interview again.

With several repositories in one folder, write one spec in the repository `specs.path` points to, and name in it which
repositories change.

## openspec

One refined ticket is one change: `<specs.path>/changes/<change-name>/`, with a short kebab-case name.

1. Check what exists: `openspec list` and `openspec list --specs`. Extend an existing capability instead of adding a
   near-duplicate.
2. `openspec new change <change-name>`, then `openspec instructions <artifact> --change <change-name> --json` gives the
   current template and rules for each artifact. Those win over this page.
3. Write `proposal.md` (why, what changes, capabilities, impact), `specs/<capability>/spec.md` and, when there are
   decisions to record, `design.md`. Leave `tasks.md` to the pod unless they ask for it.
4. `openspec validate <change-name> --strict` until it passes.

Without the CLI, write the same files by hand:

```markdown
## ADDED Requirements

### Requirement: Guest checkout
The system SHALL let a customer order without an account.

#### Scenario: Paying as a guest
- **WHEN** a customer without an account enters an e-mail address and pays
- **THEN** the order is placed and a confirmation goes to that address
```

Use `## MODIFIED Requirements` with the complete new text of the requirement when behaviour changes. A new capability's
spec starts with `## Purpose`. Every flow from the evidence becomes a scenario, and every property a requirement with a
scenario that would break it. Judgement points go in `design.md` under "Evidence".

Next step for the pod: continue the change with OpenSpec's own commands.

## superpowers

One design document: `<specs.path>/YYYY-MM-DD-<topic>-design.md`. Sections: Intent, Goals, Non-goals, Constraints,
Approaches (what was considered, what was chosen and why), Design, Evidence, Left to the builder.

The refinement takes the place of the brainstorming skill, so don't run that one again. Next step for the pod: the
writing-plans skill, on this document.

## markdown

One file per refined ticket: `<specs.path>/<ticket-or-date>-<topic>.md`.

```markdown
# <Title>

Ticket: <link> · Refined: <date> · Status: approved

## Why
## What users can do
## Flow
## Rules and data
## Screens and integrations
## Out of scope
## Decisions
## Assumptions
## Evidence
### Flows
### Properties
### Judgement points
## Open questions
```

Put the Mermaid source of the diagrams in the document itself; most repository viewers draw it.
