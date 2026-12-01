# Part 2: Check Your Air Quality

**Live demo:** <https://ki3n98.github.io/TRG_intern_challenge/>

## What I Built and Why

I added an interactive `Check Your Air Quality` section between `How It Works` and `Pricing`.

Breezy is a satirical landing page selling "premium artisanal air," so I wanted a feature that felt genuinely useful and leaned into the joke. Visitors can type their address with live autocomplete suggestions, watch a map smoothly fly from a wide view into their neighborhood with a dropped marker, and receive a real-time air quality reading for their exact location.

Before building the feature, I refactored the single-file original into `base/` + `components/<section>/`, still **plain HTML, CSS, and classic `<script>` tags** with zero build step. Each section is easier to develop and test on its own, and a coding agent only needs to load the folder it is editing instead of the entire page.

## How It Works Technically

All feature logic lives in:
* `components/air-quality/air-quality.js`
* `components/air-quality/air-quality.css`

### 1. Lazy API loading and a graceful no-key path
The page makes no Google Maps requests when it loads. The Maps JS API is injected only once the user has typed enough characters to ask for suggestions, or submits an address, and only if `window.BREEZY_CONFIG.mapsKey` is set. That way a normal page view never spends quota on someone who ignores the map.

### 2. Accessible address combobox and autocomplete
Typing 3+ characters debounces 250 ms before hitting the Places API, and one run of typing shares a single AutocompleteSessionToken that resets once a suggestion is picked. The list is a real combobox.

### 3. Map reveal, camera flight, and marker
Google Maps needs a visible, sized container to initialize cleanly, so the map is unhidden before `new google.maps.Map(...)` runs. Coordinates stay in memory and are mirrored to `data-lat` / `data-lng` on `#air-quality`; nothing is written to disk. 
The camera flight is a two-phase `requestAnimationFrame` animation with cubic ease-in-out: it pans across the map at zoom 4 over 900 ms, then climbs to zoom 15 over 1600 ms. A second search cancels any in-flight animation frame.

### 4. Real-Time Air Quality Overlay ("Breezy Air Index")
Once an address resolves, `fetchAirQuality()` sends a POST request to Google's Air Quality API for those coordinates resolved via Google's Geocoding API. A monotonic `airId` counter ensures a slow response from an earlier search can never overwrite a newer search's reading. If no reading is available (or the API call fails), the overlay stays hidden and the inline note updates cleanly.

## Setup

**No setup is required to try the full feature:** the [live demo](https://ki3n98.github.io/TRG_intern_challenge/) already has the Google Maps and Air Quality credentials injected at deploy time via GitHub Actions secrets (`.github/workflows/deploy.yml`), so autocomplete, map flights, and live air-quality readings work out of the box.

### Running locally and testing
No build step is required — open `index.html` directly or serve `part2/` with any static server.

```bash
cd part2
npm install
npm run dev       # BrowserSync at http://localhost:3000
npm test          # Playwright behaviour + visual regression tests
npm run lint:js   # ESLint
npm run lint:css  # Stylelint
```

### Optional: running live Google Maps & Air Quality calls locally
Locally, with no `config.js`, the page degrades gracefully (the map stays hidden and a toast/note explains how to add a key) and `npm test` runs against test doubles without calling Google Maps APIs. If you want to test live API calls locally with your own key:

1. Copy `config.example.js` to `config.js` (`config.js` is gitignored).
2. Paste a Google Maps API key into `mapsKey` (and optionally a `mapId`; leaving `mapId` blank falls back to `DEMO_MAP_ID`).
3. Ensure **Maps JavaScript API**, **Geocoding API**, **Places API (New)**, and **Air Quality API** are enabled on that key's Google Cloud project.
4. To run the opt-in live Playwright specs (`tests/air-quality-live.spec.js`), set `GOOGLE_MAP_KEY` (and optionally `GOOGLE_MAP_ID`) in `part2/.env` and run `LIVE_MAPS=1 npm test`.

### Note on the key the live demo uses
The Maps JavaScript API runs in the browser, so the key the [live demo](https://ki3n98.github.io/TRG_intern_challenge/) uses is delivered to — and readable in the page source by — every visitor. That is inherent to any client-side Maps embed rather than a leak in this project: the key is never committed (it lives in the gitignored `config.js` / `.env` locally and is written into the deployed `config.js` by `.github/workflows/deploy.yml` from GitHub Actions secrets), and the page deliberately makes no Google request until a visitor actually uses the map, so an ordinary page view cannot spend anything. Anyone re-deploying this site should use their own key and apply Google's standard safeguards on it — an HTTP referrer restriction to their own domain, a per-API quota cap, and a billing alert — instead of reusing the demo key. For completeness: the unedited AI transcripts published under [`/llm-logs/`](https://ki3n98.github.io/TRG_intern_challenge/llm-logs/) also contain a key in the tool output where it was configured, and they are published verbatim on purpose — so treat the demo key as public.

## What I Would Improve With More Time

- **Add a lightweight backend proxy with caching:** Moving Air Quality and Geocoding lookups behind a small serverless endpoint would keep API keys off the client, allow rate limiting, and let nearby/repeated lookups share a short-TTL cache.
- **Enhanced scrolling landing page:** Adding subtle scroll-triggered section reveals and hero parallax effects (respecting `prefers-reduced-motion`), along with active nav-link highlighting as you scroll and `scroll-margin-top` offsets so anchor jumps land cleanly below the fixed header.
- **Run tests and linters in CI:** Adding a GitHub Actions job that runs ESLint, Stylelint, and Playwright on push/PR (with locally bundled or stubbed fonts so visual snapshots don't depend on fetching Google Fonts over the network) would catch regressions automatically before deployment.

## Process Notes

0. Before writing new code, I set up Playwright, ESLint, Stylelint, and BrowserSync, and wrote regression tests (`page.spec.js` and `visual.spec.js`) against the existing page. Then I split the monolithic file into `base/` and `components/<section>/` directories, using the test suite and visual snapshot to prove the refactor preserved the original layout and behavior.
1. I started with the core lazy-loaded map and geocoding flow, then iterated through concrete UX issues as I tested in the browser.
2. Linear lat/lng interpolation curved awkwardly across long distances, so I switched the camera glide to normalized Web Mercator math and adjusted the default center and world zoom for smoother flights.
3. Added a first prototype of the air quality overlay, then reworked its copy, scale bar, and styling to match the page's card aesthetic and Breezy's satirical voice (and removed the temporary coordinate readout once the panel replaced it).
4. While testing the suggestion dropdown manually, I noticed clicking outside or dragging the scrollbar didn't behave like a native select—leading to the `pointerdown`/`pointerup`/`focusout` dismissal state machine and tests for scrollbar dragging, blur, Escape from option buttons, and stale in-flight responses.
5. Checking Firefox DevTools console output surfaced Google's `loading=async` performance warning on the Maps script tag; adding `&loading=async` resolved it cleanly while verifying the remaining WebGL/CSP-probe warnings were third-party Firefox/Google Maps noise.

## Working with AI tools
I used AI coding assistants iteratively throughout Part 2, reviewing and testing every change with linters, Playwright, and DevTools. Unedited session transcripts are saved in `../llm_logs/` and are browsable in the browser at <https://ki3n98.github.io/TRG_intern_challenge/llm-logs/>.
