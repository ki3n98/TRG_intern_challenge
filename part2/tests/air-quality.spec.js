// @ts-check
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { test, expect } from '@playwright/test';

/* Resolved from this spec file, so the suite works from any checkout location. */
const PAGE_URL = pathToFileURL(path.join(__dirname, '..', 'index.html')).href;
const INDEX_HTML = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

const MSG_SHORT = '⚠️ Type an address so we know whose air to check.';
const MSG_NOT_FOUND = '🤔 We could not find that address. Try adding a city or postcode.';
const ADDRESS = '1 Inverness Terrace, London';
const LOC = { lat: 51.520924, lng: -0.140354, formattedAddress: `${ADDRESS}, UK` };
const DENVER = { lat: 39.7392, lng: -104.9903 };

/* Mirrors WORLD_ZOOM in components/air-quality/air-quality.js: the flight never
   dips below this zoom, it starts here and climbs to TARGET_ZOOM from here. */
const WORLD_ZOOM = 4;

/* A key-shaped string with no value behind it. It only has to make hasKey() true
   in the page; nothing is ever sent with it, and it is not a credential. */
const FAKE_KEY = 'test-key-not-a-real-key';

/**
 * Stand-in for a resolved geocode: the section is driven through its own
 * BreezyAirCheck seam, so no google.maps stubbing and no key are needed.
 *
 * @param {import('@playwright/test').Page} page
 * @param {{ resolve?: boolean; suggestions?: boolean }} [options]
 */
function stubAirCheck(page, options = {}) {
  const { resolve = true, suggestions = true } = options;
  return page.addInitScript(
    ([wantResolve, wantSuggestions, loc]) => {
      /** @type {Record<string, unknown>} */
      const stub = {};
      if (wantResolve) {
        stub.resolveAddress = () => Promise.resolve(loc);
      }
      if (wantSuggestions) {
        stub.fetchSuggestions = (input) =>
          Promise.resolve([
            { text: `${input} Street, London, UK` },
            { text: `${input} Mews, London, UK` },
          ]);
      }
      /** @type {any} */ (window).BreezyAirCheck = stub;
    },
    [resolve, suggestions, LOC],
  );
}

/**
 * Pin window.BREEZY_CONFIG before any page script runs, so a local config.js on
 * a developer's machine cannot change what a test proves.
 *
 * config.js is a classic script and its `window.BREEZY_CONFIG = {...}` is a
 * sloppy-mode assignment, so defining the property as non-writable first makes
 * that assignment a silent no-op — the same trick the live spec uses. Pass '' as
 * the key for the tests that exist to prove the no-key fallback: with a real key
 * on disk they would open sockets to Google and assert on different messages.
 *
 * @param {import('@playwright/test').Page} page
 * @param {string} mapsKey
 * @param {string} [mapId]
 */
function pinConfig(page, mapsKey, mapId = '') {
  return page.addInitScript(
    ([key, id]) => {
      Object.defineProperty(window, 'BREEZY_CONFIG', {
        value: Object.freeze({ mapsKey: key, mapId: id }),
        writable: false,
        configurable: false,
      });
    },
    [mapsKey, mapId],
  );
}

/**
 * The keyless state — what a visitor without config.js gets, on any machine.
 *
 * @param {import('@playwright/test').Page} page
 */
function pinKeyless(page) {
  return pinConfig(page, '');
}

/**
 * A reading in the Air Quality API's own shape, so normalizeAir is exercised
 * rather than bypassed. The `category` and the `color` are what Google really
 * sends for a score it is happy with — pleasant, green — which is exactly the
 * point: the panel must take the number and nothing else, so a test can prove
 * the verdict and the accent are ours and not Google's.
 *
 * @param {number} score
 * @returns {Record<string, unknown>}
 */
function airReading(score) {
  return {
    indexes: [
      {
        code: 'uaqi',
        aqi: score,
        aqiDisplay: String(score),
        category: 'Good air quality',
        dominantPollutant: 'pm25',
        color: { red: 0.0627, green: 0.7255, blue: 0.5059 },
      },
    ],
    dateTime: '2026-07-21T14:30:00Z',
  };
}

/**
 * Answer the Air Quality REST call from inside the page, so the whole data layer
 * runs — fetchAirQuality, normalizeAir, bandFor — with no key and no socket.
 * The BreezyAirCheck seam is one level too high for this: replacing
 * fetchAirQuality hands the page an already-normalised reading and the band
 * table never gets exercised.
 *
 * One entry per search, in order; the last entry repeats for any search after
 * it. `delay` holds the response, `never: true` never answers at all.
 *
 * @param {import('@playwright/test').Page} page
 * @param {Array<{ body?: Record<string, unknown>, delay?: number, never?: boolean }>} readings
 */
function stubAirEndpoint(page, readings) {
  return page.addInitScript((entries) => {
    const host = /** @type {any} */ (window);
    const realFetch = host.fetch;
    let calls = 0;

    host.fetch = (input, init) => {
      const url = String(input);
      if (!url.startsWith('https://airquality.googleapis.com')) return realFetch(input, init);

      const entry = entries[Math.min(calls, entries.length - 1)];
      calls += 1;

      if (entry.never) return new Promise(() => { /* the reading never lands */ });

      return new Promise((resolve) => {
        setTimeout(() => {
          resolve(new Response(JSON.stringify(entry.body), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }));
        }, entry.delay || 0);
      });
    };
  }, readings);
}

/**
 * Read the panel: what it says, what it is painted with, and whether anything
 * Google sent leaked into it. Runs in the page.
 */
function readPanel() {
  const panel = /** @type {HTMLElement} */ (document.getElementById('aqPanel'));
  const num = /** @type {HTMLElement} */ (document.getElementById('aqPanelNum'));

  /* The headline colour is a color-mix in oklab, so it computes to oklab() and
     not to the rgb() a reader expects. Painting it onto a 1px canvas flattens
     it to the sRGB the screen actually gets. */
  const ctx = /** @type {CanvasRenderingContext2D} */ (
    document.createElement('canvas').getContext('2d')
  );
  const flatten = (colour) => {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, 1, 1);
    ctx.fillStyle = colour;
    ctx.fillRect(0, 0, 1, 1);
    const pixel = ctx.getImageData(0, 0, 1, 1).data;
    return `rgb(${pixel[0]}, ${pixel[1]}, ${pixel[2]})`;
  };

  return {
    band: panel.dataset.band,
    score: num.textContent,
    verdict: /** @type {HTMLElement} */ (document.getElementById('aqPanelCat')).textContent,
    meta: /** @type {HTMLElement} */ (document.getElementById('aqPanelMeta')).textContent,
    text: panel.innerText,
    inline: panel.getAttribute('style'),
    border: getComputedStyle(panel).borderLeftColor,
    numColor: flatten(getComputedStyle(num).color),
  };
}

/**
 * @param {import('@playwright/test').Page} page
 */
async function openPage(page) {
  await page.goto(PAGE_URL);
  await page.evaluate(() => document.fonts.ready);
}

/**
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<string>}
 */
function toastText(page) {
  return page.locator('#toast').innerText();
}

/**
 * @param {import('@playwright/test').Page} page
 */
async function checkAir(page) {
  const submit = page.locator('.air-quality .btn-primary');
  await submit.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
  await submit.click();
}

/**
 * @param {import('@playwright/test').Page} page
 * @param {string} address
 */
async function submitAddress(page, address) {
  await page.locator('#aqAddressInput').fill(address);
  await checkAir(page);
}

/**
 * Everything the hide/show toggle must leave alone: what was typed, what was
 * resolved, where the input sits and where the card starts.
 *
 * Collapsing the map reflows #aqCoords upward because the map's own space is
 * reclaimed — that reflow is intended, so its position is deliberately not read
 * here; only its text is, and the text must survive.
 */
function readSearchState() {
  const host = /** @type {any} */ (window);
  const section = document.getElementById('air-quality');
  return {
    value: /** @type {HTMLInputElement} */ (document.getElementById('aqAddressInput')).value,
    lat: section.dataset.lat,
    lng: section.dataset.lng,
    coords: document.getElementById('aqCoords').textContent,
    inputTop: Math.round(document.getElementById('aqAddressInput').getBoundingClientRect().top),
    cardTop: Math.round(document.querySelector('.aq-card').getBoundingClientRect().top),
    saved: host.BreezyAirCheck.state().saved,
  };
}

/**
 * Click the middle of an element after centring it in the viewport, so the
 * fixed toast can never sit on top of the click point.
 *
 * @param {import('@playwright/test').Locator} locator
 */
async function clickCentered(locator) {
  await locator.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
  await locator.click();
}

test('[section] sits between How It Works and Pricing and is wired up', async ({ page }) => {
  const how = INDEX_HTML.indexOf('id="how"');
  const air = INDEX_HTML.indexOf('id="air-quality"');
  const pricing = INDEX_HTML.indexOf('id="pricing"');
  expect(how).toBeGreaterThan(-1);
  expect(air).toBeGreaterThan(how);
  expect(pricing).toBeGreaterThan(air);

  /* The four references added for the section: stylesheet, script, two nav links. */
  expect(INDEX_HTML).toContain('href="components/air-quality/air-quality.css"');
  expect(INDEX_HTML).toContain('src="components/air-quality/air-quality.js"');
  expect(INDEX_HTML.match(/href="#air-quality"/g)).toHaveLength(2);

  expect(INDEX_HTML.indexOf('how.css')).toBeLessThan(INDEX_HTML.indexOf('air-quality.css'));
  expect(INDEX_HTML.indexOf('air-quality.css')).toBeLessThan(INDEX_HTML.indexOf('pricing.css'));
  expect(INDEX_HTML.indexOf('newsletter.js')).toBeLessThan(INDEX_HTML.indexOf('air-quality.js'));
  expect(INDEX_HTML.indexOf('air-quality.js')).toBeLessThan(INDEX_HTML.indexOf('base/base.js'));

  await openPage(page);
  const order = await page.evaluate(() =>
    Array.from(document.querySelectorAll('body > section')).map((el) => el.id),
  );
  expect(order.indexOf('air-quality')).toBeGreaterThan(order.indexOf('how'));
  expect(order.indexOf('air-quality')).toBeLessThan(order.indexOf('pricing'));
});

test('[nav] both navbars list Air Quality and the desktop link scrolls to the section', async ({ page }) => {
  await openPage(page);

  const desktop = await page.$$eval('.main-nav-links .nav-link', (els) =>
    els.map((el) => /** @type {HTMLAnchorElement} */ (el).textContent.trim()),
  );
  expect(desktop).toEqual([
    'Features',
    'How It Works',
    'Air Quality',
    'Pricing',
    'Reviews',
    'Promotions',
  ]);

  const mobile = await page.$$eval('#mobileMenu .mobile-link', (els) =>
    els.map((el) => /** @type {HTMLAnchorElement} */ (el).textContent.trim()),
  );
  expect(mobile.slice(0, 4)).toEqual(['Features', 'How It Works', 'Air Quality', 'Pricing']);

  expect(await page.locator('.main-nav-links a[href="#air-quality"]').textContent()).toBe('Air Quality');
  expect(await page.locator('#mobileMenu a[href="#air-quality"]').textContent()).toBe('Air Quality');

  await page.locator('.nav-link[href="#air-quality"]').click();
  await expect
    .poll(
      () => page.evaluate(() => Math.round(document.getElementById('air-quality').getBoundingClientRect().top)),
      { timeout: 5000 },
    )
    .toBeLessThanOrEqual(5);
});

test('[nav overflow] .main-nav does not overflow horizontally at 1025px', async ({ page }) => {
  await page.setViewportSize({ width: 1025, height: 800 });
  await openPage(page);

  const box = await page.locator('.main-nav').evaluate((el) => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
  }));
  expect(box.scrollWidth).toBeLessThanOrEqual(box.clientWidth);
});

test('[lazy maps] no maps.googleapis.com request before an address is submitted', async ({ page }) => {
  /** @type {string[]} */
  const requests = [];
  page.on('request', (request) => {
    if (request.url().includes('maps.googleapis.com')) requests.push(request.url());
  });

  await pinKeyless(page);
  await openPage(page);
  expect(await page.locator('#aqMapWrap').isHidden()).toBe(true);

  await page.locator('#aqAddressInput').fill(ADDRESS);
  await page.waitForTimeout(500);
  expect(requests).toEqual([]);

  await checkAir(page);
  await page.waitForTimeout(500);
  expect(requests).toEqual([]);
  expect(await page.locator('#aqMapWrap').isHidden()).toBe(true);
});

test('[short input] fewer than four characters toasts and keeps the map hidden', async ({ page }) => {
  await openPage(page);

  await submitAddress(page, 'abc');
  expect(await toastText(page)).toBe(MSG_SHORT);
  expect(await page.locator('#aqMapWrap').isHidden()).toBe(true);

  await submitAddress(page, '   ');
  expect(await toastText(page)).toBe(MSG_SHORT);
  expect(await page.locator('#aqMapWrap').isHidden()).toBe(true);
});

test('[no key] a plausible address explains config.js instead of failing', async ({ page }) => {
  /** @type {string[]} */
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));

  await pinKeyless(page);
  await openPage(page);
  await submitAddress(page, ADDRESS);

  const toast = await toastText(page);
  expect(toast).toContain('config.js');

  const note = await page.locator('#aqNote').innerText();
  expect(note).toContain('config.js');

  expect(await page.locator('#aqMapWrap').isHidden()).toBe(true);
  expect(await page.evaluate(() => /** @type {any} */ (window).BreezyAirCheck.state().revealed)).toBe(false);
  expect(errors).toEqual([]);
});

test('[geocoder refusal] a refused key is not blamed on the address', async ({ page }) => {
  /** @type {string[]} */
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));

  await pinConfig(page, FAKE_KEY);
  await page.addInitScript(() => {
    /** @type {any} */ (window).BreezyAirCheck = {
      resolveAddress: () => Promise.reject(new Error('geocoder returned REQUEST_DENIED')),
      /* Stubbed too, or typing an address would make the real page fetch the
         Maps JS API and the default suite would stop being offline. */
      fetchSuggestions: () => Promise.resolve([]),
    };
  });
  await openPage(page);

  /* A key/billing/quota refusal is the owner's problem, not the visitor's typo. */
  await submitAddress(page, ADDRESS);

  await expect(page.locator('#toast')).toContainText('config.js');
  const refused = await toastText(page);
  expect(refused).not.toContain('could not find that address');
  expect(await page.locator('#aqNote').innerText()).toContain('config.js');
  expect(await page.locator('#aqMapWrap').isHidden()).toBe(true);

  /* An address that simply did not match keeps the not-found message. */
  await page.evaluate(() => {
    /** @type {any} */ (window).BreezyAirCheck.resolveAddress = () =>
      Promise.reject(new Error('geocoder returned ZERO_RESULTS'));
  });
  await submitAddress(page, ADDRESS);
  await expect(page.locator('#toast')).toHaveText(MSG_NOT_FOUND);

  expect(errors).toEqual([]);
});

test('[offline] a Maps script that cannot load falls back inside the card', async ({ page }) => {
  /** @type {string[]} */
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));

  await pinConfig(page, FAKE_KEY);
  await page.route('**maps.googleapis.com/**', (route) => route.abort());
  await openPage(page);

  await submitAddress(page, ADDRESS);

  await expect(page.locator('#toast')).toContainText('could not load', { timeout: 15000 });
  const toast = await toastText(page);
  expect(toast).not.toContain('could not find that address');

  /* The fallback line lives inside the card, and the map box never appears. */
  await expect(page.locator('.aq-card #aqNote')).toContainText('config.js');
  await expect(page.locator('#aqMapWrap')).toBeHidden();
  expect(await page.evaluate(() => /** @type {any} */ (window).BreezyAirCheck.state().revealed)).toBe(false);

  expect(errors).toEqual([]);
});

test('[resolved] the coordinate is mirrored to the DOM and never persisted', async ({ page }) => {
  await stubAirCheck(page);
  await openPage(page);

  await submitAddress(page, ADDRESS);

  await expect(page.locator('#aqMapWrap')).toBeVisible();
  await expect(page.locator('#aqCoords')).toBeVisible();

  const stored = await page.evaluate(() => {
    const host = /** @type {any} */ (window);
    const section = document.getElementById('air-quality');
    return {
      lat: section.dataset.lat,
      lng: section.dataset.lng,
      coords: document.getElementById('aqCoords').textContent,
      label: document.getElementById('aqMap').getAttribute('aria-label'),
      saved: host.BreezyAirCheck.state().saved,
    };
  });

  expect(stored.lat).toBe('51.520924');
  expect(stored.lng).toBe('-0.140354');
  expect(stored.coords).toMatch(/^-?\d+\.\d{6}, -?\d+\.\d{6}$/);
  expect(stored.coords).toBe('51.520924, -0.140354');
  expect(stored.label).toContain(ADDRESS);
  expect(stored.saved).toMatchObject({ lat: LOC.lat, lng: LOC.lng });

  expect(await page.evaluate(() => localStorage.length)).toBe(0);
  expect(await page.evaluate(() => sessionStorage.length)).toBe(0);

  await page.reload();
  await page.evaluate(() => document.fonts.ready);
  expect(await page.locator('#aqMapWrap').isHidden()).toBe(true);
  expect(await page.evaluate(() => document.getElementById('air-quality').dataset.lat)).toBeUndefined();
  expect(await page.evaluate(() => document.getElementById('air-quality').dataset.lng)).toBeUndefined();
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
  expect(await page.evaluate(() => sessionStorage.length)).toBe(0);
});

test('[fly-to] glides to the address at world zoom, then climbs in', async ({ page }) => {
  await openPage(page);

  /** @type {{ center: { lat: number; lng: number }, zoom: number }[]} */
  let calls;

  await page.evaluate(() => {
    const host = /** @type {any} */ (window);
    host.__calls = [];
    host.BreezyAirCheck.flyTo(
      { lat: 51.520924, lng: -0.140354 },
      { moveCamera: (view) => host.__calls.push(view) },
    );
  });

  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const host = /** @type {any} */ (window);
          const last = host.__calls[host.__calls.length - 1];
          return last && last.zoom === 15 ? host.__calls.length : 0;
        }),
      { timeout: 10000, message: 'the fly-to never reached the target camera' },
    )
    .toBeGreaterThan(0);

  calls = await page.evaluate(() => /** @type {any} */ (window).__calls);

  expect(calls.length).toBeGreaterThanOrEqual(20);

  const zooms = calls.map((call) => call.zoom);
  expect(Math.min(...zooms)).toBe(WORLD_ZOOM);
  expect(zooms.every((z, i) => i === 0 || z >= zooms[i - 1])).toBe(true);

  const last = calls[calls.length - 1];
  expect(last.zoom).toBe(15);
  expect(last.center.lat).toBeCloseTo(51.520924, 9);
  expect(last.center.lng).toBeCloseTo(-0.140354, 9);
});

test('[fly-to] reduced motion issues exactly one camera call with the final camera', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openPage(page);

  await page.evaluate(() => {
    const host = /** @type {any} */ (window);
    host.__calls = [];
    host.BreezyAirCheck.flyTo(
      { lat: 51.520924, lng: -0.140354 },
      { moveCamera: (view) => host.__calls.push(view) },
    );
  });

  /* Long enough that an animated loop would have emitted dozens of frames. */
  await page.waitForTimeout(600);

  const calls = await page.evaluate(() => /** @type {any} */ (window).__calls);
  expect(calls).toHaveLength(1);
  expect(calls[0]).toEqual({ center: { lat: 51.520924, lng: -0.140354 }, zoom: 15 });
  expect(await page.evaluate(() => /** @type {any} */ (window).BreezyAirCheck.state().flying)).toBe(false);
});

test('[fly-to] a second call cancels the flight already in progress', async ({ page }) => {
  await openPage(page);

  /* A sink that remembers the camera it was handed, so the second flight starts
     where the first one actually left the camera instead of at the world view. */
  await page.evaluate(() => {
    const host = /** @type {any} */ (window);
    const cam = { center: { lat: 20, lng: 0 }, zoom: 4 };
    host.__calls = [];
    host.__mark = 0;
    host.__sink = {
      moveCamera: (view) => {
        cam.center = { lat: view.center.lat, lng: view.center.lng };
        cam.zoom = view.zoom;
        host.__calls.push({ lat: cam.center.lat, lng: cam.center.lng, zoom: cam.zoom });
      },
      getCenter: () => cam.center,
      getZoom: () => cam.zoom,
    };
  });

  /* Launch the first flight and cut in from inside the page. A runner-side poll
     spends most of the 900 ms pan on round trips, so it used to land the cut-in
     after the camera had already arrived at London — the opposite of mid-flight. */
  await page.evaluate(
    ([where, elsewhere]) => {
      const host = /** @type {any} */ (window);
      host.BreezyAirCheck.flyTo(where, host.__sink);
      const deadline = performance.now() + 5000;
      const watch = () => {
        const last = host.__calls[host.__calls.length - 1];
        if (last && last.lat > 30) {
          host.__mark = host.__calls.length;
          host.BreezyAirCheck.flyTo(elsewhere, host.__sink);
          return;
        }
        if (performance.now() < deadline) requestAnimationFrame(watch);
      };
      requestAnimationFrame(watch);
    },
    [LOC, DENVER],
  );

  await expect
    .poll(
      () => page.evaluate(() => /** @type {any} */ (window).BreezyAirCheck.state().flying),
      { timeout: 10000, message: 'the first flight never started' },
    )
    .toBe(true);
  expect(await page.evaluate(() => /** @type {any} */ (window).BreezyAirCheck.state().flying)).toBe(true);

  await expect
    .poll(
      () => page.evaluate(() => /** @type {any} */ (window).BreezyAirCheck.state().flying),
      { timeout: 15000, message: 'the second flight never finished' },
    )
    .toBe(false);

  const after = await page.evaluate(() => {
    const host = /** @type {any} */ (window);
    return { mark: host.__mark, calls: host.__calls.slice(host.__mark - 1) };
  });

  /* Proof the first loop really was mid-flight when the second one started. */
  expect(after.calls[0].lat).toBeGreaterThan(30);
  expect(after.calls[0].zoom).toBeLessThan(15);

  const rest = after.calls.slice(1);
  expect(rest.length).toBeGreaterThan(10);

  /* Denver sits at lat 39.74 and the cut-in caught the camera below 45. If the first
     loop were still driving the camera it would keep climbing to London at 51.52. */
  expect(Math.max(...rest.map((call) => call.lat))).toBeLessThan(45);

  const last = rest[rest.length - 1];
  expect(last.zoom).toBe(15);
  expect(last.lat).toBeCloseTo(DENVER.lat, 6);
  expect(last.lng).toBeCloseTo(DENVER.lng, 6);
});

test('[suggestions] debounce, arrow keys, Escape and selection', async ({ page }) => {
  /** @type {string[]} */
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));

  await stubAirCheck(page);
  await openPage(page);

  const input = page.locator('#aqAddressInput');
  const list = page.locator('#aqSuggestions');
  const options = list.locator('li');

  expect(await input.getAttribute('aria-expanded')).toBe('false');
  expect(await list.isHidden()).toBe(true);

  await input.fill('1 inv');
  await expect(options).toHaveCount(2);
  await expect(options.first()).toHaveText('1 inv Street, London, UK');
  expect(await input.getAttribute('aria-expanded')).toBe('true');
  expect(await options.first().getAttribute('role')).toBe('option');

  await page.keyboard.press('Escape');
  await expect(list).toBeHidden();
  expect(await input.getAttribute('aria-expanded')).toBe('false');

  await input.fill('1 inve');
  await expect(options.first()).toHaveText('1 inve Street, London, UK');
  await page.keyboard.press('ArrowDown');
  await expect(options.first()).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowUp');
  await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowDown');
  await expect(options.first()).toHaveAttribute('aria-selected', 'true');

  await page.keyboard.press('Enter');
  await expect(input).toHaveValue('1 inve Street, London, UK');
  await expect(list).toBeHidden();
  await expect(page.locator('#aqMapWrap')).toBeVisible();
  await expect(page.locator('#aqCoords')).toHaveText('51.520924, -0.140354');

  /* Clicking an option fills the input and runs the check too. */
  await input.fill('1 inv');
  await expect(options.first()).toHaveText('1 inv Street, London, UK');
  await clickCentered(options.nth(1).locator('button'));
  await expect(input).toHaveValue('1 inv Mews, London, UK');
  await expect(page.locator('#aqMapWrap')).toBeVisible();

  expect(errors).toEqual([]);
});

test('[suggestions] a failing fetcher never blocks manual entry', async ({ page }) => {
  /** @type {string[]} */
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));

  await page.addInitScript(() => {
    /** @type {any} */ (window).BreezyAirCheck = {
      fetchSuggestions: () => Promise.reject(new Error('suggestions down')),
      resolveAddress: () =>
        Promise.resolve({ lat: 39.74, lng: -104.99, formattedAddress: 'Denver, CO' }),
    };
  });
  await openPage(page);

  const input = page.locator('#aqAddressInput');
  await input.fill('den');
  await page.waitForTimeout(600);
  await expect(page.locator('#aqSuggestions')).toBeHidden();
  expect(await input.getAttribute('aria-expanded')).toBe('false');

  await input.fill('denver');
  await page.waitForTimeout(600);
  await checkAir(page);
  await expect(page.locator('#aqMapWrap')).toBeVisible();
  await expect(page.locator('#aqCoords')).toHaveText('39.740000, -104.990000');
  expect(errors).toEqual([]);
});

test('[toggle] hides only the map surface and never resets the search', async ({ page }) => {
  await stubAirCheck(page);
  await openPage(page);

  const toggle = page.locator('#aqToggle');

  await expect(toggle).toBeHidden();

  /* Count camera moves so a re-show can be proven not to replay the animation. */
  await page.evaluate(() => {
    const host = /** @type {any} */ (window);
    host.__fly = 0;
    const inner = host.BreezyAirCheck.flyTo;
    host.BreezyAirCheck.flyTo = (target, sink) => {
      host.__fly += 1;
      return inner(target, sink);
    };
  });

  await submitAddress(page, ADDRESS);
  await expect(page.locator('#aqMapWrap')).toBeVisible();
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveText('Hide map');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  expect(await page.evaluate(() => /** @type {any} */ (window).__fly)).toBe(1);

  const before = await page.evaluate(readSearchState);

  await toggle.click();

  await expect(page.locator('#aqMap')).toBeHidden();
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveText('Show map');
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => /** @type {any} */ (window).BreezyAirCheck.state().collapsed)).toBe(true);

  const after = await page.evaluate(readSearchState);
  expect(after).toEqual(before);

  await toggle.click();

  await expect(page.locator('#aqMap')).toBeVisible();
  await expect(toggle).toHaveText('Hide map');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  expect(await page.evaluate(() => /** @type {any} */ (window).__fly)).toBe(1);
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
});

/* ── The Breezy Air Index ──
 *
 * Every test below pins a fake key and answers the Air Quality endpoint from
 * inside the page (stubAirEndpoint), so none of them needs config.js or a
 * socket to Google while still running the real normalisation and bands.
 */

test('[breezy score] keeps the Google number and puts our verdict and colour on it', async ({ page }) => {
  /** @type {string[]} */
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));

  /* The four bands and the colours each one is painted with — ours, from the
     stylesheet. `accent` is the saturated band colour on the border; the
     headline is that colour lifted 30% toward white so it clears 4.5:1 on the
     panel, which is what `headline` pins. Google's own colour in every response
     below is the green it sends for air it likes, so a matching accent proves
     the page ignored it. */
  const cases = [
    { aqi: 75, band: 'orange', verdict: 'Genuinely foul', accent: 'rgb(245, 158, 11)', headline: 'rgb(250, 189, 115)' },
    { aqi: 19, band: 'red', verdict: 'A slow act of self-harm', accent: 'rgb(244, 63, 94)', headline: 'rgb(255, 131, 141)' },
    { aqi: 85, band: 'yellow', verdict: 'Only just breathable', accent: 'rgb(251, 191, 36)', headline: 'rgb(253, 211, 125)' },
    { aqi: 90, band: 'green', verdict: 'Barely tolerable', accent: 'rgb(16, 185, 129)', headline: 'rgb(119, 207, 166)' },
  ];

  await pinConfig(page, FAKE_KEY);
  await stubAirCheck(page);
  await stubAirEndpoint(page, cases.map((testCase) => ({ body: airReading(testCase.aqi) })));
  await openPage(page);

  expect(await page.locator('.aq-panel-unit').textContent()).toBe('Breezy score');

  for (const testCase of cases) {
    await submitAddress(page, ADDRESS);
    await expect(page.locator('#aqPanel')).toHaveAttribute('data-band', testCase.band);

    const panel = await page.evaluate(readPanel);
    expect(panel.score, `headline for ${testCase.aqi}`).toBe(String(testCase.aqi));
    expect(panel.verdict, `verdict for ${testCase.aqi}`).toBe(testCase.verdict);
    expect(panel.band, `band for ${testCase.aqi}`).toBe(testCase.band);
    expect(panel.border, `left border for ${testCase.aqi}`).toBe(testCase.accent);
    expect(panel.numColor, `headline colour for ${testCase.aqi}`).toBe(testCase.headline);

    /* The accent is a stylesheet rule off [data-band], never an inline colour. */
    expect(panel.inline || '').not.toContain('--aq-accent');

    /* Google sent "Good air quality" and a green swatch; neither survives. */
    expect(panel.text).not.toContain('Good air quality');
    expect(panel.text).not.toContain('AQI');

    /* Pollutant and update time, and not a single letter of AQI. */
    expect(panel.meta).toMatch(/^mostly PM2\.5 · updated \d{1,2}:\d{2}/);
  }

  expect(errors).toEqual([]);
});

test('[scale] puts the tick at the score and the star at the 100 end', async ({ page }) => {
  await pinConfig(page, FAKE_KEY);
  await stubAirCheck(page);
  await stubAirEndpoint(page, [{ body: airReading(85) }]);
  await openPage(page);

  await submitAddress(page, ADDRESS);
  await expect(page.locator('#aqPanel')).toHaveAttribute('data-band', 'yellow');

  expect(await page.locator('#aqPanelMark').evaluate((el) => el.style.left)).toBe('85%');

  /* The tick slides to its mark over 0.6s, so measure it once it has arrived. */
  await page.waitForTimeout(800);

  const geometry = await page.evaluate(() => {
    const scale = /** @type {HTMLElement} */ (document.querySelector('.aq-panel-scale'));
    const bar = scale.getBoundingClientRect();
    const tick = /** @type {HTMLElement} */ (scale.querySelector('.aq-panel-mark')).getBoundingClientRect();
    const star = /** @type {HTMLElement} */ (scale.querySelector('.aq-panel-star')).getBoundingClientRect();
    return {
      tickRatio: (tick.left - bar.left) / bar.width,
      starGap: bar.right - star.right,
      starSize: star.width * star.height,
      gradient: getComputedStyle(scale).backgroundImage,
    };
  });

  expect(geometry.tickRatio).toBeCloseTo(0.85, 2);
  expect(Math.abs(geometry.starGap)).toBeLessThan(1);
  expect(geometry.starSize).toBeGreaterThan(0);

  /* Our bands, left to right: foul red up to barely tolerable green, broken at
     70, 80 and 90 out of 100. */
  expect(geometry.gradient.startsWith('linear-gradient(90deg, rgb(244, 63, 94)')).toBe(true);
  expect(geometry.gradient.endsWith('rgb(16, 185, 129) 100%)')).toBe(true);
  for (const stop of ['70%', '80%', '90%']) {
    expect(geometry.gradient).toContain(stop);
  }
});

test('[note verdict] the note and the map label carry our verdict, not Google\'s', async ({ page }) => {
  await pinConfig(page, FAKE_KEY);
  await stubAirCheck(page);
  await stubAirEndpoint(page, [{ body: airReading(75) }]);
  await openPage(page);

  await submitAddress(page, ADDRESS);
  await expect(page.locator('#aqPanel')).toHaveAttribute('data-band', 'orange');

  const note = await page.locator('#aqNote').innerText();
  expect(note).toBe(`Air check centred on ${LOC.formattedAddress} — Breezy score 75, genuinely foul.`);
  expect(note).not.toContain('Good air quality');

  const label = await page.locator('#aqMap').getAttribute('aria-label');
  expect(label).toContain(ADDRESS);
  expect(label).toContain('genuinely foul');
  expect(label).not.toContain('Good air quality');
});

test('[breezy copy] the intro line and the pitch line survive from pending to painted', async ({ page }) => {
  /** @type {string[]} */
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));

  await pinConfig(page, FAKE_KEY);
  await stubAirCheck(page);
  /* First search is never answered — that is the pending state; the second one
     lands, and the pitch line has to survive both. */
  await stubAirEndpoint(page, [{ never: true }, { body: airReading(85) }]);
  await openPage(page);

  expect(await page.locator('#air-quality .section-sub').textContent())
    .toBe('Everything below is scored on the Breezy Air Index, 0 to 100. Only ours reaches 100.');

  const pitch = page.locator('.aq-panel-pitch');
  expect(await pitch.textContent())
    .toBe('Our premium artisanal air is rated at 100. Tested by extremely smart people.');

  await submitAddress(page, ADDRESS);

  await expect(page.locator('#aqPanel')).toBeVisible();
  await expect(page.locator('#aqPanel')).toHaveAttribute('data-band', 'pending');
  await expect(page.locator('#aqPanelCat')).toHaveText('Grading your air');
  await expect(page.locator('#aqPanelMeta')).toHaveText('Breezy Air Index, out of 100');
  await expect(pitch).toBeVisible();

  /* After a reading the same line is still there, under a real score. */
  await submitAddress(page, ADDRESS);
  await expect(page.locator('#aqPanelNum')).toHaveText('85');
  await expect(pitch).toBeVisible();

  expect(errors).toEqual([]);
});

test('[no index] a spot with no index keeps the box off and says so', async ({ page }) => {
  /** @type {string[]} */
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));

  await pinConfig(page, FAKE_KEY);
  await stubAirCheck(page);
  await stubAirEndpoint(page, [{ body: { indexes: [], dateTime: '2026-07-21T14:30:00Z' } }]);
  await openPage(page);

  /* Reykjavik really answers like this: a 200 with nothing in `indexes`. */
  await submitAddress(page, ADDRESS);

  await expect(page.locator('#aqMapWrap')).toBeVisible();
  await expect(page.locator('#aqPanel')).toBeHidden();

  const note = await page.locator('#aqNote').innerText();
  expect(note).toContain(ADDRESS);
  expect(note).toContain('No air quality reading came back for this spot.');
  expect(note).not.toContain('Good air quality');

  const after = await page.evaluate(() => {
    const host = /** @type {any} */ (window);
    return {
      air: host.BreezyAirCheck.state().air,
      pending: host.BreezyAirCheck.state().airPending,
      aqi: document.getElementById('air-quality').dataset.aqi,
    };
  });
  expect(after.air).toBeNull();
  expect(after.pending).toBe(false);
  expect(after.aqi).toBeUndefined();

  expect(errors).toEqual([]);
});

test('[stale] a slow first reading never paints over a faster second one', async ({ page }) => {
  /** @type {string[]} */
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));

  await pinConfig(page, FAKE_KEY);
  await stubAirCheck(page);
  /* The first search is answered slowly, the second one fast. */
  await stubAirEndpoint(page, [
    { body: airReading(75), delay: 900 },
    { body: airReading(19), delay: 30 },
  ]);
  await openPage(page);

  /* Two searches back to back, so the first is still in flight when the second goes out. */
  await submitAddress(page, ADDRESS);
  await submitAddress(page, ADDRESS);

  await expect(page.locator('#aqPanelNum')).toHaveText('19');

  /* The first response lands a second later and must be dropped on the floor. */
  await page.waitForTimeout(1200);
  await expect(page.locator('#aqPanelNum')).toHaveText('19');
  await expect(page.locator('#aqPanel')).toHaveAttribute('data-band', 'red');
  await expect(page.locator('#aqPanelCat')).toHaveText('A slow act of self-harm');

  expect(errors).toEqual([]);
});
