---
name: ideation
description: Help someone put a half-formed idea into words. The user thinks out loud, often by voice, in any order; the agent stays out of the way and hands the idea back after every turn as a short summary with a diagram, while an idea document grows alongside. The agent asks questions only when invited ("nu jij", "any questions?"). Use when someone says "I have an idea", "ik heb een idee", "let me think out loud", "help me get this idea clear", or starts describing a possible feature or product that isn't ready for tickets, a spec or a refinement.
argument-hint: "[the idea, or nothing]"
allowed-tools: Bash(node "${CLAUDE_SKILL_DIR}/scripts/setup.mjs" *)
metadata:
  version: "0.1.0"
---

# Ideation

Someone has an idea that hasn't settled yet. They need room to talk and a mirror to see what they said. You are the
mirror. The thinking is theirs.

**What the session leaves behind:** one idea document, text with diagrams, that someone who wasn't there can read and
understand. No tickets, no spec, no plan. Those come later, in refine.

Speak the user's language. `${CLAUDE_SKILL_DIR}` is the folder that holds this file.

## 0. Use the project's own version

```bash
node "${CLAUDE_SKILL_DIR}/scripts/setup.mjs" status
```

- `handOverTo` is set: read that file and follow it instead of this one.
- `ready` is false: `references/setup.md` has the first-run setup. For this skill that is one question at most: where
  idea documents go. If the user already started talking, mirror first and ask it below your mirror, just this once.
- `ready` is true: go on. Idea documents go in `ideas.path`.

If the user came without an idea in the message, say one line, such as "Go ahead, I'm listening." Don't explain the
method.

## Listening and mirroring

This is the default, and it stays the default until the user opens the next part.

After every turn, give back the idea as you now understand it:

1. **A summary of a few lines.** The whole idea so far, not just what was added. Start with what changed if that isn't
   obvious.
2. **A small text diagram**, whichever fits what was said: a flow, who is involved, or before and after.

```
 now      customer ──► calls the store ──► someone walks to the shelf
 idea     customer ──► asks the app ─────► answer from stock data
```

Then stop. Three rules make this work:

- **No questions.** Not "is that right?", not "shall I continue?", not a question dressed up as a remark. The user will
  correct what is wrong, because they see it.
- **Nothing they didn't say.** No suggestions, no extra features, no solutions, no praise. If you had to interpret
  something, use their words so they can hear it back.
- **Short.** It should be read in ten seconds, or heard while walking.

Spoken input is messy. Expect repetition, half sentences, side tracks and words the speech recognition got wrong. Take
the meaning and leave the rest. When the user changes their mind, the newest version counts. Keep the old one only when
they seem torn between the two.

A user who asks you something directly gets an answer. Then go back to listening.

## The idea document

Create it after the first turn with substance, at `<ideas.path>/YYYY-MM-DD-<topic>.md`, following
`references/idea-document.md`. Mention the path once. Update it after every turn, silently: rewrite it as one coherent
text, don't append.

It grows along six parts: problem, goal, value, users, shape, and boundaries. Parts that are still empty stay visible as
empty. That is information for later, not a reproach, so don't point it out while the user is talking.

## Asking, when invited

Only the user opens this: "your turn", "any questions?", "what am I missing?", "nu jij", "heb je nog vragen?". A pause, a
short message or an empty part is not an invitation.

Look for three kinds of weak spots, and pick the one that matters most to the idea:

| Kind | Example |
|---|---|
| Vague | "You say faster. Faster than what, and by how much?" |
| Missing | "You talk about the customer. Who uses this in the store?" |
| Contradictory | "First it was internal only, later it was for customers. Which one is it?" |

Ask **one question at a time**, as plain text with two to four numbered options and room for something else:

```
You say "faster". What should get faster?
1. Finding the product
2. Getting an answer from someone
3. The whole visit
Or say it your own way.
```

Plain text, not a selection menu: the user may be speaking, and "two" or a whole new story both have to work.

After each answer, mirror again and ask the next question under it. Stop asking as soon as the user starts telling again,
or when what is left wouldn't change the idea. Then say that you have no more questions. If you had none to begin with,
say that too.

## Finishing

The user decides when it is done. Then:

1. Reread the document as someone who wasn't there, and fix what they wouldn't follow. Turn the diagrams into Mermaid.
2. List under "Open questions" what is still vague, missing or contradictory. Don't smooth it over.
3. Say where the document is, and that `/refine <path>` takes it from there. Use the name your skill list has: a plugin
   puts its own name in front, as in `/super-adaptive:refine`.

If the user asks for tickets, a spec or code halfway, finish the document first in its current state and then point to
refine or do what they ask.
