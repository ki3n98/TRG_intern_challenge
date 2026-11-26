// @ts-check
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { test, expect } from '@playwright/test';

/*
 * Opt-in live spec against the real Google Maps APIs. It runs only with
 * LIVE_MAPS=1 in the environment AND a GOOGLE_MAP_KEY in .env; with no key every
 * test skips, and with no Map ID the marker test skips. The default suite is
 * therefore offline: it never opens a socket to Google, which is what keeps the
 * full-page visual baseline stable and CI-safe.
 *
 * GOOGLE_MAP_KEY is deliberately spelled out as a plain literal here. A variable
 * NAME is not a secret and grepping for it proves nothing; the secret is the
 * VALUE, and no value from .env may ever appear in a tracked file. The check that
 * matters is `git grep -I -E 'AIza[0-9A-Za-z_-]{30,}'` returning nothing.
 *
 * A refused or wrong geocode is a failure, never a silent fallback.
 */

const PAGE_URL = pathToFileURL(path.join(__dirname, '..', 'index.html')).href;
const ENV_PATH = path.join(__dirname, '..', '.env');

const LONDON = '1 Inverness Terrace, London';
const MOUNTAIN_VIEW = '1600 Amphitheatre Parkway, Mountain View, CA';

/** @returns {Record<string, string>} */
function readEnv() {
  if (!fs.existsSync(ENV_PATH)) return {};
  /** @type {Record<string, string>} */
  const env = {};
  for (const entry of fs.readFileSync(ENV_PATH, 'utf8').split(/\r?\n/)) {
    const at = entry.indexOf('=');
    if (at < 1 || entry.trim().startsWith('#')) continue;
    env[entry.slice(0, at).trim()] = entry.slice(at + 1).trim().replace(/^["']|["']$/g, '');
  }
  return env;
}

const env = readEnv();
const liveRequested = process.env.LIVE_MAPS === '1';
const mapsKey = env.GOOGLE_MAP_KEY || '';
const mapId = env.GOOGLE_MAP_ID || '';

/**
 * Load the page with the .env credentials. BREEZY_CONFIG is pinned read-only,
 * so a local config.js (which assigns the same global) cannot swap in other
 * values behind the test's back.
 *
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<string[]>} page errors, collected for the rest of the test
 */
async function openLive(page) {
  /** @type {string[]} */
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));

  await page.addInitScript(([key, id]) => {
    Object.defineProperty(window, 'BREEZY_CONFIG', {
      value: Object.freeze({ mapsKey: key, mapId: id }),
      writable: false,
      configurable: false,
    });
  }, [mapsKey, mapId]);

  await page.goto(PAGE_URL);
  await page.evaluate(() => document.fonts.ready);
  return errors;
}

/**
 * Click the middle of an element after centring it, so the fixed toast can
 * never sit on top of the click point.
 *
 * @param {import('@playwright/test').Locator} locator
 */
async function clickCentered(locator) {
  await locator.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
  await locator.click();
}

/**
 * @param {import('@playwright/test').Page} page
 * @param {string} address
 */
async function submitAddress(page, address) {
  await page.locator('#aqAddressInput').fill(address);
  await clickCentered(page.locator('.air-quality .btn-primary'));
}

/**
 * The live camera and the flight flag, both read off the real map. `dataset.lat`
 * is written before flyTo runs, so polling it proves a write happened and
 * nothing about the animation; this is what proves the camera actually landed.
 * Runs in the page.
 */
function readFlight() {
  const host = /** @type {any} */ (window);
  const seam = host.BreezyAirCheck;
  return {
    flying: seam.state().flying,
    camera: seam.camera(),
    saved: seam.state().saved,
  };
}

/** What the map box shows right now. Runs in the page. */
function readMap() {
  const box = document.getElementById('aqMap');
  const rect = box.getBoundingClientRect();
  return {
    lat: Number(document.getElementById('air-quality').dataset.lat),
    lng: Number(document.getElementById('air-quality').dataset.lng),
    tiles: box.querySelectorAll('canvas, img').length,
    markers: box.querySelectorAll('gmp-advanced-marker').length,
    // Google's "This page can't load Google Maps correctly" overlay.
    errorDialog: Boolean(box.querySelector('.gm-err-container')) ||
      box.innerText.includes("can't load Google Maps"),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
  };
}

test.describe('live Google Maps', () => {
  test.skip(!liveRequested, 'set LIVE_MAPS=1 to run the live Google Maps spec — the default suite stays offline');
  test.skip(!mapsKey, 'no GOOGLE_MAP_KEY in .env — the live spec is opt-in');
  test.slow();

  test('geocodes a real address and draws the map', async ({ page }) => {
    const errors = await openLive(page);

    /*
     * Ask the real geocoder directly first, so a refusal fails with Google's own
     * status. An invalid key never calls back at all, hence the time limit.
     */
    const geocode = await page.evaluate((address) => Promise.race([
      /** @type {any} */ (window).BreezyAirCheck.resolveAddress(address).then(
        (loc) => ({ error: '', lat: loc.lat, lng: loc.lng }),
        (error) => ({ error: String(error && error.message ? error.message : error), lat: NaN, lng: NaN }),
      ),
      new Promise((resolve) => {
        setTimeout(() => resolve({ error: 'no answer in 20s (invalid key?)', lat: NaN, lng: NaN }), 20000);
      }),
    ]), LONDON);

    expect(geocode.error, 'the real geocoder must answer OK').toBe('');
    expect(geocode.lat).toBeGreaterThan(51.4);
    expect(geocode.lat).toBeLessThan(51.6);
    expect(geocode.lng).toBeGreaterThan(-0.3);
    expect(geocode.lng).toBeLessThan(0);

    await submitAddress(page, LONDON);

    await expect(page.locator('#aqMapWrap')).toBeVisible({ timeout: 30000 });
    await expect
      .poll(() => page.evaluate(readMap), { timeout: 30000, message: 'no map tiles appeared' })
      .toMatchObject({ lat: Number(geocode.lat.toFixed(6)), lng: Number(geocode.lng.toFixed(6)) });
    await expect
      .poll(async () => (await page.evaluate(readMap)).tiles, { timeout: 30000, message: 'no map tiles appeared' })
      .toBeGreaterThanOrEqual(4);

    await expect(page.locator('#aqCoords')).toHaveText(`${geocode.lat.toFixed(6)}, ${geocode.lng.toFixed(6)}`);
    expect(await page.locator('#aqMap').getAttribute('aria-label')).toContain('London');
    expect(errors).toEqual([]);
  });

  test('marker shows, is replaced on a second search, and survives hide/show', async ({ page }) => {
    test.skip(!mapId, 'no GOOGLE_MAP_ID in .env — Advanced Markers need a Map ID');
    const errors = await openLive(page);

    await submitAddress(page, LONDON);
    await expect
      .poll(async () => (await page.evaluate(readMap)).markers, { timeout: 30000, message: 'no marker appeared' })
      .toBe(1);
    expect((await page.evaluate(readMap)).errorDialog).toBe(false);

    /*
     * A second search moves the map and replaces the marker instead of adding
     * one. The dataset is written before the flight starts, so the wait is on
     * the live camera: the flight must be over (flying false), the real zoom
     * must be 15 and the real centre must be the resolved target.
     */
    const flightStartedAt = Date.now();
    await submitAddress(page, MOUNTAIN_VIEW);

    /** @type {{flying: boolean, camera: null | {lat: number, lng: number, zoom: number}, saved: null | {lat: number, lng: number}}} */
    let landed = { flying: true, camera: null, saved: null };
    await expect
      .poll(
        async () => {
          landed = await page.evaluate(readFlight);
          if (landed.flying || !landed.camera || !landed.saved) return false;
          return (
            Math.abs(landed.camera.lat - landed.saved.lat) < 1e-6 &&
            Math.abs(landed.camera.lng - landed.saved.lng) < 1e-6 &&
            Math.abs(landed.camera.zoom - 15) < 1e-6
          );
        },
        { timeout: 45000, message: 'the second search never landed the camera on the address' },
      )
      .toBe(true);

    console.log(
      `flight landed after ${Date.now() - flightStartedAt}ms — ` +
        `zoom ${landed.camera.zoom}, centre ${landed.camera.lat.toFixed(6)}, ${landed.camera.lng.toFixed(6)} ` +
        `(target ${landed.saved.lat.toFixed(6)}, ${landed.saved.lng.toFixed(6)})`,
    );

    expect(landed.camera.zoom).toBe(15);
    expect(landed.camera.lat).toBeCloseTo(37.42, 1);
    expect(landed.camera.lng).toBeCloseTo(-122.08, 1);

    await expect
      .poll(async () => (await page.evaluate(readMap)).markers, { timeout: 30000 })
      .toBe(1);

    /* Hide → show: the same map comes back painted, with its marker, and no error. */
    const toggle = page.locator('#aqToggle');
    await clickCentered(toggle);
    await expect(page.locator('#aqMap')).toBeHidden();
    await clickCentered(toggle);
    await expect(page.locator('#aqMap')).toBeVisible();

    await expect
      .poll(() => page.evaluate(readMap), { timeout: 15000, message: 'the map did not repaint after show' })
      .toMatchObject({ markers: 1, errorDialog: false });
    const shown = await page.evaluate(readMap);
    expect(shown.tiles).toBeGreaterThanOrEqual(4);
    expect(shown.width).toBeGreaterThan(0);
    expect(shown.height).toBeGreaterThan(0);
    expect(shown.lat).toBeCloseTo(37.42, 1);

    expect(errors).toEqual([]);
  });
});
