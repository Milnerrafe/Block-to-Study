# Block-to-Study

A Chrome extension which, on the visiting of a selected website, presents a
block page requiring the user to spell a Jeopardy-style answer exactly. An
Anki-style spaced-repetition schedule decides which card is shown: answers you
get right come back later, answers you struggle with come back sooner.

## Install (unpacked)

1. Open `chrome://extensions`
2. Turn on **Developer mode** (top right)
3. Click **Load unpacked** and select the `src/` folder

For the Chrome Web Store, zip the contents of `src/` (the manifest must be at
the root of the zip).

## Configure

Click the extension icon — the settings open in a popup.

- **Blocked sites** — add domains such as `example.com`. Subdomains
  (`www.example.com`) are included. Any page on the site is covered.
- **Re-block timeout** — a slider from 0 to 20 minutes. After you pass the
  block page, a new tab shows it again for the same site only after this much
  time has passed since your last pass. `0` = the block page appears on every
  visit.
- **Study set** — import a CSV with two columns: the Jeopardy-style question,
  then the correct answer. The selected set powers the block page.

### CSV format

```csv
question,answer
"This network device forwards packets between networks using IP addresses",router
"The capital of Australia",Canberra
```

Quoted fields, embedded commas and CRLF line endings are handled. A header row
(`question,answer`) is skipped automatically. The file name becomes the set
name.

### Blocking rules

| Situation | Behaviour |
| --- | --- |
| Visit a selected site in a tab (first time / after timeout) | Block page is shown |
| After passing, keep using the site in that same tab | Never blocked again while you stay on that site in that tab |
| Navigate from there to a different selected site | That site's block page is shown |
| Open a new tab to the same site | Block page only if the timeout has elapsed since the last pass |
| Close the browser | All pass records reset; everything blocks again |

## The block page

The page shows a question from the active study set — nothing else. Type the
answer:

- **Correct** — you are redirected to the site instantly (the schedule is
  written first, so the spaced-repetition update always lands).
- **Wrong** — the correct spelling appears between the question and the input
  box, and you must type it exactly (case does not matter; spelling,
  punctuation and spacing do). Once it matches, you are redirected instantly.

### Spaced repetition (Anki-style)

Each card keeps SM-2 state (interval, ease, lapses) in `chrome.storage.local`.
How the answer is graded:

| Result | Grade | Effect |
| --- | --- | --- |
| Wrong, then re-typed after the reveal | Again (1) | Back in ~10 minutes, ease drops |
| Correct after wrong attempt(s) | Hard (3) | Interval × 1.2 |
| Correct first try | Good (4) | Interval × ease |
| Correct first try, fast, no edits | Easy (5) | Interval × ease × 1.3 |

When the block page needs a card it picks a random card that is due; if none
are due it picks the least recently seen one. Failed cards return after about
10 minutes, matching the re-block timeout flow.

### Optional: Chrome built-in AI

If your Chrome (138+) exposes the built-in Prompt API, the block page sends
the answer's context (attempts, timing, whether the reveal was shown) to the
background service worker, which asks the AI to regrade it 0–5 and refines the
card's schedule from the pre-answer snapshot. This runs after the redirect has
already happened, so it can never delay the gate — and the extension works
fully without it.

## Files

Everything the extension needs to run lives in `src/`:

- `src/manifest.json` — MV3 manifest (permissions: `storage`, `webNavigation`)
- `src/background.js` — service worker: decides when to block, records passes,
  runs the optional AI regrade
- `src/gate.html` / `src/gate.js` — shell page Chrome navigates to; loads the
  block page and provides `allowThrough()`, `window.blockedSite`,
  `window.blockedUrl`
- `src/block.html` / `src/block.css` / `src/block.js` — the block page
  (question, answer check, reveal, spaced repetition)
- `src/store.js` — shared store: settings, study sets, CSV parsing, SRS
  scheduler
- `src/options.html` / `src/options.css` / `src/options.js` — settings UI
- `src/icons/` — toolbar and store icons (16/32/48/128), generated from
  `icon.svg`

Outside `src/` (not part of the published extension):

- `README.md` — this file
- `LICENSE` — license
- `icon.svg` — the icon source
- `UI-Idea.png` — the original settings-page design mock
- `test-block.html` — early design draft of the block page
- `Instructions on base extension.md` — docs for the base extension this
  project was built on
- `test-block.html` — early design draft of the block page (not used at runtime)

## Block page colours

The block page background is a gradient; pick the theme in the settings popup
under **Block page colours** (bottom section) — Sunset, Ocean, Forest,
Midnight or Ember. The swatches preview the actual gradients.

## Font

The UI uses [Allo](https://allo.joshpuckett.me/) by Josh Puckett (SIL OFL),
loaded from the CDN at `https://cdn.jsdelivr.net/npm/allo-font@1.2.3/allo.css`.
