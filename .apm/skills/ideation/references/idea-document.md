# The idea document

Write it in the user's language and as close to their words as readable text allows. Full sentences, short paragraphs. It
describes the idea, not the conversation: no "the user said", no history of who changed what.

````markdown
# <The idea in a few words>

<Two or three sentences: what it is, for whom, and why it is worth it.>

_Status: idea · <date> · <name, if known>_

## Problem
<What goes wrong now, and for whom.>

## Goal
<What is different when it works.>

## Value
<Why it is worth doing.>

## Users
<Who uses it or notices it.>

## Shape
<Roughly how it works or looks.>

```mermaid
flowchart LR
  now[Calls the store] --> idea[Asks the app]
```

## Boundaries
<What it deliberately isn't.>

## Open questions
- <What is still vague, missing or contradictory.>
````

- Translate the headings along with the text.
- An empty part keeps its heading with "Not discussed yet."
- One or two diagrams, each showing something the text doesn't make obvious. Useful forms: a flow
  (`flowchart LR`), who talks to whom (`flowchart TB` with the people and systems around the idea), or two small flows
  for before and after. Use the user's words as labels.
- Something you inferred and the user never confirmed goes under Open questions, not in the text as a fact.
