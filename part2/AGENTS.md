# AGENTS.md

Plain HTML/CSS/JS.

## Rules
- Each page section has its own folder (`components/hero/`, `components/faq/`, …). Its CSS and JS go only in that folder.
- Name files after their folder: `components/faq/faq.css`, `components/faq/faq.js`. Never `style.css` or `script.js`.
- Add a `.js` file only if the section has behaviour.
- `base/base.css` is only for rules shared across sections: `:root` variables, the reset, typography, `.btn*`, `.container`, section headings.
- All markup stays in `index.html`. Don't generate HTML from JS or fetch partials.
- No `<style>` or `<script>` blocks in `index.html`. Inline `onclick`/`style` attributes are allowed.
- Use classic `<script src>` tags before `</body>`, never `type="module"`. `components/toast/toast.js` loads first because other scripts call `showToast()`.
- Load `base/base.css` first, then section stylesheets in page order.
- When adding, renaming or removing a file, update its `<link>`/`<script>` tag in `index.html`.
- Use the CSS variables in `:root` for colours, radii and shadows. Add a new variable rather than hard-coding a value.
- Every CSS declaration gets its own line: one `property: value;` per line, with `{` and `}` on lines of their own. Never pack two declarations onto one line and never keep a whole rule on one line — even a one-declaration rule spans three lines. A long value may wrap: one comma-separated layer per line, indented two spaces deeper than the property (see `background` in `.hero`, `components/hero/hero.css`). `rule-empty-line-before` is switched off in `stylelint.config.js` on purpose, so do not add blank lines between rules to satisfy it.
- `config.js` is an optional, gitignored local file that defines `window.BREEZY_CONFIG` (Google Maps key and mapId); `config.example.js` is the committed template for it. Never put a key in a tracked file.
- `components/air-quality/` loads the Google Maps JS API lazily, only when an address is submitted or the "use my location" button is pressed, and must degrade gracefully with no key: the map stays hidden and a toast explains how to add `config.js`. Its live spec (`tests/air-quality-live.spec.js`) is opt-in twice over: it runs only with `LIVE_MAPS=1` in the environment *and* a `GOOGLE_MAP_KEY` in `.env` (the marker test also needs `GOOGLE_MAP_ID`), so a plain `npx playwright test` never calls the Maps APIs.
- Limit the use of comments. Only use it to explain complex algorithms; and use it sparingly.

## Verify
- `npx playwright test`: behaviour, screenshots and accessibility (axe). Must pass.
- `npx stylelint "**/*.css"`: must report no errors.
- `npx eslint .`: must report no errors.
- Validate `index.html` with the W3C Nu HTML Checker before finishing a change to the markup.

## Ask first
Adding any dependency or build tool, adding a new top-level folder, or changing the `:root` variables or breakpoints.
