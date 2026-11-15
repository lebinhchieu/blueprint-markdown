---
name: blueprint-grill
description: >
  Ask the user in a blueprint-markdown doc instead of chat. Every question is a card (context he
  knows, a picture, the pick, other options, category chips); he answers in the preview (Accept
  recommended, notes), clicks Copy answers, pastes them back. Use for "grill me" / "stress-test
  this" in a doc or preview, and whenever you need the user to decide two or more things, or one
  thing that needs context or options; also for "cards" or a "digest".
---

# Blueprint grill

One channel, two modes. The reader decides; reading costs him more than answering, so every
question arrives as a card he can answer in one click. Load `blueprint-markdown` for syntax.
Name and reply style: follow the CLAUDE.md files.

| Mode | When | Rules |
|---|---|---|
| **Grill** | He says "grill me" / "stress-test" | Invoke `mattpocock-skills:grilling` first and follow it unchanged: design tree, frontier rounds, a recommended answer per question, sub-agents for facts, done when the frontier is empty, no action before he confirms. Never edit it. |
| **Decisions** | You hold two or more decisions for him, or one that needs context | Sort by tier, act on Tier 2, send Tier 1 as cards (see Decision mode). |

A single plain question with an obvious answer stays in chat, with the card fields in one line each.

## The card

Build cards with `scripts/bp_cards.py` (`card()`, `figure()`, `box()`, `flow()`, `legend()`, `page()`;
`references/example.md` shows a page). Each question has:

- **Category chips** on the first line of the body. Kind: Business | Technical | Process. Area: the
  system or layer it touches, from the project's context docs (`CONTEXT-MAP.md`, `CONTEXT.md`;
  ask once when none exist). You categorize; he reads. Kind colours purple, info, gray; Area teal;
  keep success, warning and danger for state. A legend at the top lists only the categories used.
- **Context**: a screen, step or term he knows, plus one real example with numbers.
- **Question**: one sentence that "yes" answers.
- **Options**: the pick first (`rec`), then at most 2 others, each with why not. The pick's body
  holds risk and undo.
- **Picture** on every card: before/after boxes, timeline, sequence or wireframe; a table when a
  table shows it better. Mark example data "illustrative", unchecked facts "not verified".
- Plain short words, one idea per sentence, a term explained at first use.

## Per round or digest

1. Write one doc per grill or digest (default `docs/grill-<topic>.md`; in a squad the scope or
   goal `artifacts/` folder). Every question of the frontier goes in the same round; one
   `:::qa-copy` at the end. Plain text questions can use `rec="text"` without options.
2. Ids are unique per file and never reused (`r<round>-q<n>` in grill, `<file-slug>-q<n>` in a
   digest): answers persist per id in his browser. `multi` flag = pick several.
3. Run `node skills/blueprint-markdown/validate.mjs <file>` and fix; it does not check inline chips,
   so look at them. Draw-check SVGs when you can.
4. Chat message, nothing else: file path + "answer in the preview, **Copy answers**, paste here".
5. Wait. The pasted text is one line block per question, `<id> <title>: <answer>`:
   `✅ accept recommended (…)` = yes; `(unanswered)` = ask again or say it is non-blocking;
   `notes:` lines are extra remarks. Record each answer where the project keeps decisions.
6. Next round: append `## Round N` to the **same file** (earlier rounds stay as the record), fresh
   ids. Facts you can look up are your job, so keep them out of questions.

## Decision mode

- **Tier 1, waits for him**: irreversible choices (data model, contract, new dependency, vendor),
  merge, push, deploy, a goal or scope change, a team change. Send them as cards.
- **Tier 2, undoable**: take your pick, do it, and list it under "Done, veto by number" (`done_cards()`)
  with its undo. Every Tier 2 act is a numbered row. When unsure, use Tier 1.
- One digest per check-in. A veto means you undo that row.

## Notes

- Answers live in the preview's localStorage; the .md is never changed by answering. Exported HTML
  works the same (keyed by file path).
- Grill mode ends when the frontier is empty: summarize the settled decisions in chat and wait for
  his confirmation.
