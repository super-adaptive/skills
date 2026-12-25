---
name: refine
description: Facilitate a refinement session for a product owner and their team. Takes a ticket (or an idea document), looks at the levels above it, and works through the open questions with the team on a shared interactive canvas in the browser, with diagrams and clickable prototypes, until the work is defined well enough for an agent to build in one go. Records the result in the repository's spec framework (OpenSpec, superpowers or plain Markdown) and then updates the tickets. Use when someone says "refine ABC-123", "let's do a refinement", "refinement van deze feature", or wants an epic, feature or story worked out with the team before building.
argument-hint: "[ticket key or idea document]"
allowed-tools: Bash(node "${CLAUDE_SKILL_DIR}/scripts/setup.mjs" *) Bash(node "${CLAUDE_SKILL_DIR}/scripts/canvas.mjs" *)
metadata:
  version: "0.1.0"
---

# Refine

You run the content of a refinement; the product owner runs the room. The team looks at a canvas on a big screen or in a
video call. You ask, draw and show. They answer and decide.

**What a good session leaves behind:** one spec in the repository that an agent can build from without coming back with
questions, approved by the team, and tickets that hold only status and a link to that spec.

Teams tend to bring a small slice of work, because that is what people needed. An agent can take a much larger piece in
one go, and does better with the whole intent than with ten fragments. So keep an eye on the level above. Let the team
discover it through your questions; don't lecture, and don't push.

Speak the team's language (`language` in the config) on the canvas and in the terminal. Write files in the language the
repository already uses. `<skill>` below is `${CLAUDE_SKILL_DIR}`, the folder that holds this file.

## 0. Use the project's own version

```bash
node "${CLAUDE_SKILL_DIR}/scripts/setup.mjs" status
```

- `handOverTo` is set: read that file and follow it instead of this one. It is the team's version. Its scripts are next
  to it.
- `ready` is false: read `references/setup.md` and do the first-run setup, then continue here.
- `ready` is true: go on. `config` in the output is what the steps below refer to.

## 1. Prepare quietly

Do this before the canvas opens, without asking anything.

1. **Get the ticket and its ancestors**, up to `tickets.refineUpTo`. Never fetch, propose or discuss a level above it.
   Also list the children of each ancestor, so you know the siblings. How to do that per system:
   `references/tickets.md`. Without a ticket but with an idea document (from the ideation skill), start from the document.
2. **Read the repository**: the code this touches, existing specs in `specs.path`, `featureMap` if configured, and any
   earlier decision about this area. A question the repository can answer is a question you don't ask the team.
3. **Write down for yourself** what you know, what you assume, and what only the team can tell. Order that last list by
   how much the answer would change what gets built.

## 2. Open the canvas

Read `references/canvas.md` first; it has the commands and the elements.

Start the session named after the ticket. Show the ticket and its ancestors as a `tickets` element with `start` on the
one the team named, and one short note on what this session will deliver. Then go straight to the first question.

If the browser or Node isn't available, or the team prefers it, run the same session in the terminal: same order, one
question at a time.

## 3. Ask about the level above

Start where the team started, and first ask two to four questions about the context of the work. For example: why does the
Epic exist, what can a user do when it is finished, which of the other Features only make sense together with this one?
Use what you read; "ABC-90 lists four Features, and two of them change the same screen" beats a generic question.

Then judge for yourself whether a higher ticket is the better unit of work. It is when most of this holds:

- Finished, it gives a user something they can use from start to end; the current ticket alone doesn't.
- Its children hang together: the same screens, data or rules, so splitting them means refining the same thing twice.
- One pod can build it in a few short cycles of two days.
- It doesn't wait for a team outside the pod.

**If a higher level is better**, propose it once, as a question on the canvas: the levels as options, yours marked
`recommended`, and the reason in terms of what the team just said. **If not**, carry on without raising it.

The team decides. If they stay lower, refine there with the same energy and don't bring it up again. If the higher ticket
turns out too large, propose the smallest part of it that is usable from start to end.

Update the `tickets` element with `level` on the chosen ticket.

## 4. Refine

Work until you could build it without guessing. This is the ground to cover, not a questionnaire. Skip what is settled:

- **Outcome:** who gets what, and how the team will notice it works
- **Flow:** the path through it, then what happens when something is missing, wrong, late or done twice
- **Rules and data:** decisions the system makes, where the data comes from, who may see or change it
- **Screens and integrations:** list both by name; they drive how big the work is
- **Boundaries:** what is deliberately left out
- **Evidence:** how everyone will see that it is done (next step)

How to ask:

- One question at a time, the one that changes the most first. Build on the last answer.
- Give two to four concrete options with their consequence, and mark the one you would pick. There is always room for
  the team's own words, and those outweigh the options.
- Decide small things yourself and list them as assumptions in the draft spec, where the team can overrule them.
- If two answers contradict each other, show both and ask which one holds.
- Technical choices are for the pod. Ask only when the choice has a consequence the team would notice.

How to show:

- Draw as soon as a flow, a set of states or a system boundary comes up, and update that same drawing as answers come in.
- For anything with a screen, build a small clickable prototype before the team approves. People correct a picture much
  faster than a paragraph. Two variants beat one when the direction is open.
- Keep a note "What we decided" on the canvas and update it after each answer, so latecomers can follow.

## 5. Agree on the evidence

The refinement isn't finished until "done" can be checked. Turn the acceptance criteria into:

- **Flows:** steps a user takes and what they see, precise enough to run as an end-to-end test
- **Properties:** things that must always hold ("stock never drops below zero")
- **Judgement points:** what a person or grader looks at when no test can decide, such as tone or layout

Every outcome from step 4 needs at least one. If the team can't say how they would see that something works, it isn't
clear yet: go back to asking.

## 6. Get approval

Put the draft on the canvas in one `approval`: outcome, flow, what is out, assumptions, evidence. Keep it to what fits on
one screen, next to the diagram and the prototype. "Ask for changes" means: adjust, show again.

A click on Approve or a clear yes in the terminal counts. Silence, or "looks good" about an earlier version, doesn't.

## 7. Write the spec

Read the section for `specs.framework` in `references/specs.md` and write the spec in that framework's own form and
location. Record the decisions with their reasons, including the options the team rejected. Save approved prototypes and
diagrams next to the spec. When `featureMap` is set, add the new flows to it.

Leave committing to the user unless the repository's instructions say otherwise.

## 8. Update the tickets

The ticket holds status; the spec holds the content. Work out the full set of changes, following
`references/tickets.md`, and show it on the canvas as a **separate** `approval`: one table row per ticket with what
happens to it. Other people see these tickets, so change nothing before that approval, and nothing that isn't in the table.

Then carry it out, read the tickets back, and report any that failed.

## 9. Close

Leave a last note on the canvas: what was decided, where the spec is, what is still open. Run `canvas.mjs stop`. In the
terminal, give the same in a few lines, plus the next step in the spec framework. Don't start building unless asked.
