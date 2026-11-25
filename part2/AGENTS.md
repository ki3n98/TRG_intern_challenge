# AGENTS.md

Plain HTML/CSS/JS. No build step, no npm, no framework. The page must work when opened directly from disk (`file://`).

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

## Verify
- `npx playwright test`: behaviour, screenshots and accessibility (axe). Must pass.
- `npx stylelint "**/*.css"`: must report no errors.
- `npx eslint .`: must report no errors.
- Validate `index.html` with the W3C Nu HTML Checker before finishing a change to the markup.

## Ask first
Adding any dependency or build tool, adding a new top-level folder, or changing the `:root` variables or breakpoints.
