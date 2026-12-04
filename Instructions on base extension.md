# Site Gate

A Chrome extension (Manifest V3) that shows your own block page on websites you
select. Your page's JavaScript calls `allowThrough()` to let the user through to
the real site.

## Install (unpacked)

1. Open `chrome://extensions`
2. Turn on **Developer mode** (top right)
3. Click **Load unpacked** and select this folder

## Configure

Click the extension icon — the settings open in a popup: blocked sites and the
re-block timeout slider.

- **Blocked sites** — add domains such as `example.com`. Subdomains
  (`www.example.com`) are included. Any page on the site is covered.
- **Re-block timeout** — a slider from 0 to 20 minutes. After you pass the
  block page, a new tab shows it again for the same site only after this much
  time has passed since your last pass. `0` = the block page appears on every
  visit.

### Blocking rules

| Situation | Behaviour |
| --- | --- |
| Visit a selected site in a tab (first time / after timeout) | Block page is shown |
| After passing, keep using the site in that same tab | Never blocked again while you stay on that site in that tab |
| Navigate from there to a different selected site | That site's block page is shown |
| Open a new tab to the same site | Block page only if the timeout has elapsed since the last pass |
| Close the browser | All pass records reset; everything blocks again |

## Your block page

Your page is **three files you own and can replace entirely**:

- `block.html` — your HTML
- `block.css` — your styles (optional)
- `block.js` — your script

Nothing in the extension's behaviour is defined by these files — replace them
freely.

### API available to your script

Defined before any of your code runs:

- `allowThrough()` — dismisses the block page and continues to the site that
  was requested. Records the pass time for the re-block timeout.
- `window.blockedSite` — the hostname that triggered the block (string).
- `window.blockedUrl` — the full URL that was requested (string).

Example `block.js`:

```js
document.getElementById('go').addEventListener('click', function () {
  allowThrough();
});
```

**Important (Chrome MV3 policy):** inline `<script>...</script>` blocks and
`onclick="..."` attributes do **not** run on extension pages. Put all your
JavaScript in `block.js` (or another `.js` file included with a `src`
attribute). Inline CSS (`<style>`, `style="..."`) and
`<link rel="stylesheet">` are fine.

**Note:** your `block.js` runs directly — do not wrap its initialisation in a
`DOMContentLoaded` listener. That event has already fired by the time the
extension injects your page. Every element that appears above your
`<script src="block.js">` tag in `block.html` already exists when your code
runs, so you can query the DOM immediately.

## Extension files (do not edit)

- `manifest.json` — MV3 manifest (permissions: `storage`, `webNavigation`)
- `background.js` — service worker: decides when to block, records passes
- `gate.html` / `gate.js` — shell page Chrome navigates to; loads your
  `block.html` / `block.css` / `block.js` and provides the API above
- `options.html` / `options.css` / `options.js` — settings UI, shown when the
  toolbar icon is clicked
- `store.js` — settings store used by the settings UI
