# Part 2: Check Your Air Quality

## What I Built and Why

I added an interactive Check Your `Air Quality` section between `How It Works` and `Pricing`.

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
The camera flight is a two-phase `requestAnimationFrame` animation with cubic ease-in-out: it pans across the map at zoom 4 over, then climbs to zoom 15. A second search cancels any in-flight animation frame.

### 4. Real-Time Air Quality Overlay ("Breezy Air Index")
Once an address resolves, `fetchAirQuality()` sends a POST request to Google's Air Quality API for those coordinates from Google's Places API. A monotonic `airId` counter ensures a slow response from an earlier search can never overwrite a newer search's reading. If no reading is available (or the API call fails), the overlay stays hidden and the inline note updates cleanly.


## Process Notes

0. Before writing new code, I set up Playwright, ESLint, Stylelint, and BrowserSync, and wrote regression tests (`page.spec.js` and `visual.spec.js`) against the existing page. Then I split the monolithic file into `base/` and `components/<section>/` directories, using the test suite and visual snapshot to prove the refactor preserved the original layout and behavior.
1. I started with the core lazy-loaded map and geocoding flow, then iterated through concrete UX issues as I tested in the browser.
2. Linear lat/lng interpolation curved awkwardly across long distances, so I switched the camera glide to normalized Web Mercator math and adjusted the default center and world zoom for smoother flights.
3. Added a first prototype of the air quality overlay, then reworked its copy, scale bar, and styling to match the page's card aesthetic and Breezy's satirical voice (and removed temporary prototype once the panel replaced them).
4. While testing the suggestion dropdown manually, I noticed clicking outside or dragging the scrollbar didn't behave like a native select—leading to the `pointerdown`/`pointerup`/`focusout` dismissal state machine and tests for scrollbar dragging, blur, Escape from option buttons, and stale in-flight responses.
5. Checking Firefox DevTools console output surfaced Google's `loading=async` performance warning on the Maps script tag; adding `&loading=async` resolved it cleanly while verifying the remaining WebGL/CSP-probe warnings were third-party Firefox/Google Maps noise.

## Working with AI tools
I used AI coding assistants iteratively throughout Part 2 and reviewing/testing every change with linters, Playwright, and DevTools. Unedited session transcripts are saved in `../llm_logs/` and are browsable in the browser at <https://ki3n98.github.io/TRG_intern_challenge/llm-logs/>.
