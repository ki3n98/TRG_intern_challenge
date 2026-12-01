# TRG Intern Challenge

Two-part take-home test (see `Intern Code Test Instructions.docx`).

**Live demo of Part 2:** <https://ki3n98.github.io/TRG_intern_challenge/>

| | |
| --- | --- |
| [Part 1](part1/README.md) | Fixed the FAQ accordion, which could open but never close. Write-up in `part1/README.md`. |
| [Part 2](part2/README.md) | New "Check Your Air Quality" section (lazy-loaded Google Maps, accessible address combobox, live air-quality overlay), built after refactoring the single-file original into `base/` + `components/<section>/` and adding Playwright, ESLint, and Stylelint coverage. |
| [AI session transcripts](https://ki3n98.github.io/TRG_intern_challenge/llm-logs/) | Unedited coding-agent transcripts for all of the above, 10 sessions. |

## Reading the transcripts

The transcripts are exported HTML files. GitHub does not render HTML that is
stored in a repository, so the copies under `llm_logs/` and `part1/` have to be
downloaded before they can be read. The
[browsable index](https://ki3n98.github.io/TRG_intern_challenge/llm-logs/)
serves the identical files over GitHub Pages, so each session opens in the
browser with its message tree, full-text search, and tool-output filters.

The published files are the same bytes as the ones in the repo; the deploy
workflow copies them and generates the index
(`.github/scripts/build-log-index.mjs`) without modifying them.

## Running Part 2 locally

```bash
cd part2
npm install
npm test                 # Playwright: behaviour + visual regression
npm run lint:js          # ESLint
npm run lint:css         # Stylelint
npm run dev              # BrowserSync on http://localhost:3000
```

The page needs no key: with no `config.js` the map stays hidden and a toast
explains how to add one, so nothing is spent on visitors who ignore the map.
To exercise the real Maps and Air Quality calls, copy `config.example.js` to
`config.js` (`config.js` is gitignored) and paste your own `mapsKey` / `mapId`. The
opt-in live specs additionally need `LIVE_MAPS=1` and a `GOOGLE_MAP_KEY` in
`.env`.

The live demo does ship a key to the browser, because that is how the Maps JS API
works; [`part2/README.md`](part2/README.md#note-on-the-key-the-live-demo-uses)
explains why and how to deploy your own.
