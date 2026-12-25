# The canvas

A page on `127.0.0.1` that you draw on and the team answers on. The facilitator shares it on a big screen or in a call.
You steer the view, and they can pan and zoom at any time.

```bash
CANVAS="<skill>/scripts/canvas.mjs"
node "$CANVAS" start --session ABC-123 --title "Checkout without account" --language nl   # opens the browser
node "$CANVAS" apply ops.json      # change the canvas; "-" or no file reads stdin
node "$CANVAS" wait                # returns as soon as the team answers or writes something
node "$CANVAS" state               # everything on the canvas, with the answers
node "$CANVAS" stop
```

`start` prints the `url`. Give it to the facilitator in case no browser opened. `--language` takes `en` or `nl` and sets
the page's own buttons. The same session name later resumes the canvas with everything on it, so after an interruption
run `start` and `state` and continue.

## The rhythm

1. `apply`: put the question and whatever explains it, then `focus` on both.
2. `wait`: run it **in the background** when you get notified of finished background commands, so the facilitator can also
   type in the terminal. Otherwise run it in the foreground with a command timeout of ten minutes. `"timedOut": true` only
   means the team is still talking: wait again, say nothing.
3. Handle every event you get, `apply` the result, and ask the next question.

Set a `status` before work that takes more than a few seconds ("Building a prototype of the basket"), so the room knows
what it is looking at. The page itself shows when you are waiting for an answer.

Events from `wait`:

| `type` | Meaning |
|---|---|
| `answer` | `id`, `selected` (labels) and `text`. The text can add to a choice or replace it. `changed` marks a corrected answer: check what you built on the earlier one |
| `approval` | `id`, `approved`, `text` |
| `message` | the team wrote something without being asked. Respond to it before the next question |
| `diagram-error` | the browser couldn't draw `id`. Fix the Mermaid, or send it as `svg` when Mermaid itself couldn't load. The team is still busy with the question, so `wait` again after it |

When someone answers in the terminal instead, record it so the canvas stays complete:
`{ "op": "answer", "id": "who", "selected": ["Guests"], "text": "" }`, or with `"approved": true` for an approval.

## Operations

`apply` takes a JSON list and carries out all of it or nothing. An error names the operation and the reason.

| Operation | Fields |
|---|---|
| `frame` | `id`, `title`. A titled column. Frames stand side by side in the order you add them |
| `put` | `id`, `frame`, `type`, optional `width` in pixels, plus the fields below. Adds an element at the bottom of its frame, or replaces the element with that `id` in place. Replacing a question clears its answer |
| `remove` | `id` of an element, or of a frame with everything in it |
| `focus` | `ids`: a list of elements and frames, or `"all"`. Moves the view so they fill the screen |
| `status` | `text` shown while you work |
| `answer` | see above |

There are no coordinates. Pick the frame; the page does the layout.

| `type` | Fields |
|---|---|
| `question` | `question`, `options` (each `label`, optional `description` and `recommended`; an empty list makes an open question), optional `header` (a few words), `markdown` (context), `multi`. Free text is always possible, so never add an "Other" option |
| `approval` | `title`, optional `header` and `markdown`. Gives Approve and Ask for changes |
| `note` | `markdown`, optional `title` |
| `tickets` | `items`: a tree of `key`, `title`, `type`, `status`, `children`; `start` and `level` name the key the team began with and the key you refine at |
| `diagram` | `mermaid` or `svg`, optional `title`, `caption` |
| `prototype` | `html`, `title`, optional `width` (default 1100) and `height` (default 700) |

`"file": "path"` instead of `html`, `svg` or a note's `markdown` reads that file. Use it for anything longer than a few
lines; keep those files in `.super-adaptive/sessions/<session>/`.

## Example

```json
[
  { "op": "frame", "id": "flow", "title": "Checking out as a guest" },
  { "op": "put", "id": "flow-main", "frame": "flow", "type": "diagram",
    "mermaid": "flowchart LR\n  basket[Basket] --> email[E-mail address] --> pay[Pay] --> done[Confirmation]" },
  { "op": "put", "id": "account-offer", "frame": "flow", "type": "question",
    "header": "Accounts", "question": "When do we offer a guest an account?",
    "options": [
      { "label": "After paying", "description": "Nothing stands between the guest and the order", "recommended": true },
      { "label": "Before paying", "description": "More accounts, and some guests will leave here" },
      { "label": "Never", "description": "Simplest; returning guests type everything again" }
    ] },
  { "op": "focus", "ids": ["flow-main", "account-offer"] }
]
```

## Making it readable from the back of the room

- One open question on the canvas at a time.
- Put a question in the same frame as the drawing it is about, so both fit on the screen when you focus on them. Three
  things in focus is about the limit.
- One frame per topic works well: context, a frame per flow, prototype, spec. Six or so in total.
- Diagrams: at most about twelve boxes, in the team's words, no technical names unless the team uses them.
- Don't move the view while the team is reading. Focus when there is something new to look at.

## Prototypes

A prototype is one self-contained HTML file. It runs sealed off: inline CSS and JavaScript only, no network, no storage,
images as `data:` addresses. Use realistic content from the team's own domain, and make the step under discussion really
work. Match the product's look when the repository has a design system or stylesheet; otherwise keep it plain, so nobody
debates colours. The facilitator clicks it once to use it, and Esc hands the mouse back to the canvas.
