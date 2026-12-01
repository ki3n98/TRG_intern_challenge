/* global showToast, google */
/* exported handleAirCheck, handleLocate, toggleAirMap */

/*
 * The Google Maps JS API is loaded lazily, on the first address submit or the
 * first "use my location" press, and only when a key exists in
 * window.BREEZY_CONFIG (see config.example.js). Having no key is the normal
 * state of this page: the section explains that instead of failing.
 */

const MAPS_BASE = 'https://maps.googleapis.com/maps/api/js';
const START_CENTER = { lat: 32.776664, lng: -96.796988 };
const START_ZOOM = 4;
const WORLD_ZOOM = 4;
const TARGET_ZOOM = 15;
const ZOOM_OUT_MS = 900;
const ZOOM_IN_MS = 1600;
const MIN_CHARS = 4;
const SUGGEST_MIN = 3;
const DEBOUNCE_MS = 250;
const MAX_SUGGESTIONS = 6;

const MSG_SHORT = '⚠️ Type an address so we know whose air to check.';
const MSG_NO_KEY = '🗺️ Add your Maps key to config.js to see the map.';
const MSG_OFFLINE = '🌐 The map could not load right now — your address is still in the box.';
const MSG_NOT_FOUND = '🤔 We could not find that address. Try adding a city or postcode.';
const MSG_KEY = '🔑 Google refused the request — check the key and billing in config.js.';

const NOTE_NO_KEY = 'The map is the one part that needs a Google Maps key: copy config.example.js to config.js and paste your key in. Everything else here works without one.';
const NOTE_OFFLINE = 'The map could not load — check the connection or the key in config.js, then check your address again.';
const NOTE_NOT_FOUND = 'That address did not land on the map. Add a city or postcode and check again.';
const NOTE_KEY = 'Google refused the request, which is a key problem and not a bad address: check the key, the Map ID and the billing account behind config.js. Everything else here works without a key.';

const GEO_REFUSALS = ['REQUEST_DENIED', 'INVALID_REQUEST', 'OVER_QUERY_LIMIT', 'UNKNOWN_ERROR'];

const GEO_TIMEOUT_MS = 8000;
const GEO_MAX_AGE_MS = 60000;
const GEO_LABEL = '⚲ Use my location';
const GEO_LOCATING = '⚲ Locating…';
const MSG_GEO_DENIED = '🙈 No location? No problem — type your address above.';
const MSG_GEO_UNAVAILABLE = '🛰️ Your device could not get a fix. Try again, or type your address.';
const MSG_GEO_TIMEOUT = '⏳ Finding you took too long. Type your address instead.';
const MSG_GEO_UNSUPPORTED = '🧭 This browser cannot share a location. Type your address instead.';
const NOTE_GEO_FALLBACK = 'No location shared — type your address above and check your air that way.';


const AQ_ENDPOINT = 'https://airquality.googleapis.com/v1/currentConditions:lookup';
const AQ_BANDS = [
  { min: 90, key: 'green', verdict: 'Barely tolerable' },
  { min: 80, key: 'yellow', verdict: 'Only just breathable' },
  { min: 70, key: 'orange', verdict: 'Genuinely foul' },
  { min: 0, key: 'red', verdict: 'A slow act of self-harm' },
];
const AQ_PENDING_VERDICT = 'Grading your air';
const AQ_PENDING_META = 'Breezy Air Index, out of 100';
const AQ_BARE_META = 'The number, and nothing else';
const AQ_POLLUTANTS = {
  pm25: 'PM2.5',
  pm10: 'PM10',
  o3: 'ozone',
  no2: 'NO₂',
  so2: 'SO₂',
  co: 'CO',
};
const AQ_BLENDS = {
  pm25: { name: 'Himalayan Peak Reserve No. 1', line: 'Filtered through granite, snow and one very expensive supply chain.', feature: 'mountain' },
  pm10: { name: 'Sahara, Deconstructed', line: 'We flew the dust in, then removed it. That is the whole product.', feature: 'lab' },
  o3: { name: 'Post-Storm Coastal No. 7', line: 'Hand-captured after the third wave, when the ozone finally got the memo.', feature: 'carbon' },
  no2: { name: 'Rush Hour Detox, Vintage 2026', line: 'Sampled 400 metres upwind of a motorway, then judged for years.', feature: 'delivery' },
  so2: { name: 'Volcanic Estate, Small Batch', line: 'Notes of brimstone, matches and quiet regret. Sommelier-rated.', feature: 'dna' },
  co: { name: 'The Underground Garage Reserve', line: 'Discontinued in most countries. Revived, somehow.', feature: 'lab' },
};
const AQ_BLEND_FALLBACK = { name: 'Breezy House Blend', line: 'Unspecified air from an unspecified place, priced with great confidence.', feature: 'dna' };
const AQ_BAND_PLANS = { green: 'casual', yellow: 'power', orange: 'power', red: 'enterprise' };
const AQ_PLAN_LABELS = { casual: 'Casual Breather', power: 'Power Inhaler', enterprise: 'Enterprise Lung' };

let savedLocation = null;
let map = null;
let marker = null;
let geocoder = null;
let mapsState = 'idle';
let mapsPromise = null;
let rafId = null;
let sessionToken = null;
let requestId = 0;
let debounceId = null;
let activeIndex = -1;
let pressInside = false;
let airData = null;
let airPending = false;
let airPlace = '';
let airId = 0;
let panelWanted = false;
let locating = false;
let searchId = 0;

const aqSection = document.getElementById('air-quality');
const aqInput = document.getElementById('aqAddressInput');
const aqSuggestions = document.getElementById('aqSuggestions');
const aqMapWrap = document.getElementById('aqMapWrap');
const aqMap = document.getElementById('aqMap');
const aqToggle = document.getElementById('aqToggle');
const aqNote = document.getElementById('aqNote');
const aqLocate = document.getElementById('aqLocate');
const aqPanel = document.getElementById('aqPanel');
const aqPanelNum = document.getElementById('aqPanelNum');
const aqPanelCat = document.getElementById('aqPanelCat');
const aqPanelMeta = document.getElementById('aqPanelMeta');
const aqPanelMark = document.getElementById('aqPanelMark');
const aqBlend = document.getElementById('aqBlend');
const aqBlendName = document.getElementById('aqBlendName');
const aqBlendLine = document.getElementById('aqBlendLine');
const aqBlendPlan = document.getElementById('aqBlendPlan');

/* A browser that cannot share a location, or a page served where it is not
   allowed, never gets a button that would only fail. */
if (geoAvailable()) aqLocate.hidden = false;

/* ── Maps loading ── */

function hasKey() {
  return Boolean(window.BREEZY_CONFIG && window.BREEZY_CONFIG.mapsKey);
}

function mapsLoaded() {
  return typeof google !== 'undefined' && Boolean(google.maps) && Boolean(google.maps.Map);
}

function loadMaps() {
  if (mapsState === 'ready') return Promise.resolve();
  if (mapsPromise) return mapsPromise;

  if (!hasKey()) {
    mapsState = 'failed';
    return Promise.reject(new Error('no maps key'));
  }

  mapsState = 'loading';
  mapsPromise = new Promise((resolve, reject) => {
    window.__breezyMapsReady = () => {
      mapsState = 'ready';
      resolve();
    };
    const script = document.createElement('script');
    script.src = `${MAPS_BASE}?key=${window.BREEZY_CONFIG.mapsKey}` +
      '&loading=async&v=weekly&libraries=geocoding,marker,places&callback=__breezyMapsReady';
    script.async = true;
    script.onerror = () => {
      mapsState = 'failed';
      mapsPromise = null;
      reject(new Error('maps script failed to load'));
    };
    document.head.appendChild(script);
  });
  return mapsPromise;
}

/* ── The seams the rest of the section is built on ── */

function resolveAddress(address) {
  return loadMaps().then(() => new Promise((resolve, reject) => {
    if (!geocoder) geocoder = new google.maps.Geocoder();
    geocoder.geocode({ address }, (results, status) => {
      const first = results && results[0];
      if (status === 'OK' && first && first.geometry) {
        const where = first.geometry.location;
        resolve({
          lat: where.lat(),
          lng: where.lng(),
          formattedAddress: first.formatted_address || address,
        });
      } else {
        const failure = new Error(`geocoder returned ${status}`);
        failure.status = status;
        reject(failure);
      }
    });
  }));
}

/**
 * Which geocoder failures mean "the key was refused" rather than "no match".
 * Reads the status the geocoder attached, falling back to the message so a
 * stand-in that only reproduces the message is classified the same way.
 *
 * @param {any} error
 * @returns {string} the refusal code, or '' when this is not a refusal
 */
function refusalCode(error) {
  const detail = String((error && error.status) || (error && error.message) || error || '');
  if (detail.includes('ZERO_RESULTS')) return '';
  return GEO_REFUSALS.find((code) => detail.includes(code)) || '';
}

function suggestionText(item) {
  const prediction = (item && item.placePrediction) || item || {};
  const label = prediction.text;
  if (!label) return '';
  return typeof label === 'string' ? label : String(label.text || '');
}

function fetchSuggestions(input) {
  const term = String(input || '').trim();
  if (term.length < SUGGEST_MIN || !hasKey()) return Promise.resolve([]);

  return loadMaps()
    .then(() => google.maps.importLibrary('places'))
    .then((places) => {
      if (!places || !places.AutocompleteSuggestion) return null;
      if (!sessionToken) sessionToken = new places.AutocompleteSessionToken();
      return places.AutocompleteSuggestion.fetchAutocompleteSuggestions({
        input: term,
        sessionToken,
      });
    })
    .then((result) => {
      const list = (result && result.suggestions) || [];
      return list
        .slice(0, MAX_SUGGESTIONS)
        .map((item) => ({ text: suggestionText(item) }))
        .filter((item) => item.text);
    })
    .catch(() => []);
}

/* ── Camera ── */

function easeInOutCubic(t) {
  const x = Math.min(Math.max(t, 0), 1);
  return x < 0.5 ? 4 * x * x * x : 1 - ((-2 * x + 2) ** 3) / 2;
}

function lerp(from, to, k) {
  return from + (to - from) * k;
}

/* Web Mercator, normalised to the unit square. Interpolating here rather than in
   lat/lng is what keeps the travel straight on screen: a line on the Mercator
   plane holds a constant bearing, while a lat/lng chord bows as it crosses the
   projection because Mercator stretches latitude toward the poles. */
function projectX(lng) {
  return (lng + 180) / 360;
}

function projectY(lat) {
  const rad = (lat * Math.PI) / 180;
  return (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2;
}

function unprojectLng(x) {
  return x * 360 - 180;
}

function unprojectLat(y) {
  return (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;
}

/* The point k of the way from one camera centre to the other, along the straight
   Mercator line between them, going the short way around the globe. */
function glide(from, to, k) {
  const x1 = projectX(to.lng);
  let x0 = projectX(from.lng);
  if (x1 - x0 > 0.5) x0 += 1;
  else if (x0 - x1 > 0.5) x0 -= 1;

  let lng = unprojectLng(lerp(x0, x1, k));
  if (lng > 180) lng -= 360;
  else if (lng < -180) lng += 360;

  return { lat: unprojectLat(lerp(projectY(from.lat), projectY(to.lat), k)), lng };
}

function readLatLng(value) {
  if (!value) return null;
  if (typeof value.lat === 'function' && typeof value.lng === 'function') {
    return { lat: value.lat(), lng: value.lng() };
  }
  if (typeof value.lat === 'number' && typeof value.lng === 'number') {
    return { lat: value.lat, lng: value.lng };
  }
  return null;
}

function readCamera(view) {
  const zoom = typeof view.getZoom === 'function' ? view.getZoom() : null;
  const center = readLatLng(typeof view.getCenter === 'function' ? view.getCenter() : null);
  return {
    zoom: typeof zoom === 'number' ? zoom : START_ZOOM,
    center: center || START_CENTER,
  };
}

function moveCameraTo(view, center, zoom) {
  if (typeof view.moveCamera === 'function') {
    view.moveCamera({ center, zoom });
    return;
  }
  if (typeof view.setZoom === 'function') view.setZoom(Math.round(zoom));
  if (typeof view.setCenter === 'function') view.setCenter(center);
}

function stopFlight() {
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
}

function prefersReducedMotion() {
  return Boolean(window.matchMedia) &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function flyTo(target, sink) {
  const view = sink || map;
  stopFlight();
  if (!view || !target) return;

  const from = readCamera(view);
  const to = { lat: Number(target.lat), lng: Number(target.lng) };

  if (prefersReducedMotion()) {
    moveCameraTo(view, to, TARGET_ZOOM);
    return;
  }

  const startedAt = performance.now();

  const frame = () => {
    rafId = null;
    const elapsed = performance.now() - startedAt;

    if (elapsed < ZOOM_OUT_MS) {
      const k = easeInOutCubic(elapsed / ZOOM_OUT_MS);
      moveCameraTo(view, glide(from.center, to, k), lerp(from.zoom, WORLD_ZOOM, k));
      rafId = requestAnimationFrame(frame);
      return;
    }

    if (elapsed < ZOOM_OUT_MS + ZOOM_IN_MS) {
      const k = easeInOutCubic((elapsed - ZOOM_OUT_MS) / ZOOM_IN_MS);
      moveCameraTo(view, to, lerp(WORLD_ZOOM, TARGET_ZOOM, k));
      rafId = requestAnimationFrame(frame);
      return;
    }

    moveCameraTo(view, to, TARGET_ZOOM);
  };

  rafId = requestAnimationFrame(frame);
}

/* ── Air quality reading ── */

/* Bands run best to worst, so the first floor the score clears wins; anything
   below 0 still lands in a band. */
function bandFor(score) {
  return AQ_BANDS.find((band) => score >= band.min) || AQ_BANDS[AQ_BANDS.length - 1];
}

/* The API sends lowercase codes but its reference page shows chemical symbols,
   so dots and case are stripped before anything is looked up. */
function pollutantKey(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function normalizeAir(json) {
  const indexes = (json && json.indexes) || [];
  const index = indexes.find((item) => item && item.code === 'uaqi') || indexes[0];
  if (!index || typeof index.aqi !== 'number') return null;

  const band = bandFor(index.aqi);
  return {
    aqi: index.aqi,
    display: String(index.aqi),
    band: band.key,
    verdict: band.verdict,
    pollutant: AQ_POLLUTANTS[pollutantKey(index.dominantPollutant)] || '',
    pollutantKey: pollutantKey(index.dominantPollutant),
    time: json.dateTime || '',
  };
}

function fetchAirQuality(where) {
  if (!hasKey()) return Promise.reject(new Error('no maps key'));

  return fetch(`${AQ_ENDPOINT}?key=${window.BREEZY_CONFIG.mapsKey}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      location: {
        latitude: Number(where.lat),
        longitude: Number(where.lng),
      },
      languageCode: 'en-US',
    }),
  }).then((response) => {
    if (!response.ok) return Promise.reject(new Error(`air quality lookup returned ${response.status}`));
    return response.json();
  }).then(normalizeAir);
}

function timeLabel(iso) {
  if (!iso) return '';
  const when = new Date(iso);
  if (Number.isNaN(when.getTime())) return '';
  return when.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function airMeta(data) {
  const bits = [];
  if (data.pollutant) bits.push(`mostly ${data.pollutant}`);
  const when = timeLabel(data.time);
  if (when) bits.push(`updated ${when}`);
  return bits.join(' · ') || AQ_BARE_META;
}

function airSummary(data) {
  return `Breezy score ${data.display}, ${data.verdict.toLowerCase()}`;
}

function clearBlend() {
  aqBlend.hidden = true;
  delete document.documentElement.dataset.plan;
  delete document.documentElement.dataset.feature;
}

/* The pollutant picks the blend and the feature, the band picks the plan; the
   two <html> attributes are the whole contract with pricing and features. */
function paintBlend(data) {
  if (!data) {
    clearBlend();
    return;
  }

  const blend = AQ_BLENDS[data.pollutantKey] || AQ_BLEND_FALLBACK;
  const plan = AQ_BAND_PLANS[data.band] || 'power';

  aqBlendName.textContent = blend.name;
  aqBlendLine.textContent = blend.line;
  aqBlendPlan.textContent = AQ_PLAN_LABELS[plan];
  document.documentElement.dataset.plan = plan;
  document.documentElement.dataset.feature = blend.feature;
  aqBlend.hidden = false;
}

function syncPanel() {
  aqPanel.hidden = !panelWanted || aqMapWrap.classList.contains('is-collapsed');
}

function paintAirPending() {
  panelWanted = true;
  aqPanel.dataset.band = 'pending';
  aqPanelNum.textContent = '···';
  aqPanelCat.textContent = AQ_PENDING_VERDICT;
  aqPanelMeta.textContent = AQ_PENDING_META;
  aqPanelMark.style.left = '0%';
  syncPanel();
}

function paintAir(data) {
  paintBlend(data);

  if (!data) {
    panelWanted = false;
    syncPanel();
    if (airPlace) aqNote.textContent = `Air check centred on ${airPlace}. No air quality reading came back for this spot.`;
    return;
  }

  aqSection.dataset.aqi = String(data.aqi);
  aqSection.dataset.aqiBand = data.band;

  /* The tick is the score as a percentage, clamped so it cannot pass the star. */
  panelWanted = true;
  aqPanel.dataset.band = data.band;
  aqPanelNum.textContent = data.display;
  aqPanelCat.textContent = data.verdict;
  aqPanelMeta.textContent = airMeta(data);
  aqPanelMark.style.left = `${Math.min(Math.max(data.aqi, 0), 100)}%`;
  syncPanel();

  if (airPlace) {
    aqMap.setAttribute('aria-label', `Map of ${airPlace}. ${airSummary(data)}.`);
    aqNote.textContent = `Air check centred on ${airPlace} — ${airSummary(data)}.`;
  }
}

function requestAir(where) {
  const id = ++airId;
  airData = null;
  delete aqSection.dataset.aqi;
  delete aqSection.dataset.aqiBand;
  clearBlend();

  if (!hasKey()) {
    airPending = false;
    paintAir(null);
    return;
  }

  airPending = true;
  paintAirPending();
  Promise.resolve(api.fetchAirQuality(where)).then((data) => {
    if (id !== airId) return;
    airPending = false;
    airData = data || null;
    paintAir(airData);
  }).catch(() => {
    if (id !== airId) return;
    airPending = false;
    paintAir(null);
  });
}

/* ── Map + marker ── */

function ensureMap() {
  if (map || !mapsLoaded()) return null;
  try {
    map = new google.maps.Map(aqMap, {
      center: START_CENTER,
      zoom: START_ZOOM,
      disableDefaultUI: true,
      gestureHandling: 'none',
      isFractionalZoomEnabled: true,
      mapId: (window.BREEZY_CONFIG && window.BREEZY_CONFIG.mapId) || google.maps.Map.DEMO_MAP_ID,
      backgroundColor: '#f0f9ff',
    });
  } catch {
    map = null;
  }
  return map;
}

function removeMarker() {
  if (!marker) return;
  marker.map = null;
  marker = null;
}

function placeMarker(position) {
  removeMarker();
  if (!map) return;
  google.maps.importLibrary('marker').then((lib) => {
    const AdvancedMarkerElement = lib.AdvancedMarkerElement || google.maps.AdvancedMarkerElement;
    if (!AdvancedMarkerElement) return;
    marker = new AdvancedMarkerElement({ map, position });
  }).catch(() => {});
}

function revealAndFly(loc) {
  // The map needs a sized container, so the box is revealed before the map exists.
  aqMapWrap.hidden = false;

  const lat = Number(loc.lat).toFixed(6);
  const lng = Number(loc.lng).toFixed(6);
  const where = { lat: Number(lat), lng: Number(lng) };
  const formatted = loc.formattedAddress || aqInput.value.trim();

  savedLocation = { lat: where.lat, lng: where.lng, formattedAddress: formatted };

  aqSection.dataset.lat = lat;
  aqSection.dataset.lng = lng;
  aqMap.setAttribute('aria-label', `Map of ${formatted}`);
  aqNote.textContent = `Air check centred on ${formatted}.`;

  airPlace = formatted;
  ensureMap();
  placeMarker(where);
  requestAir(where);
  api.flyTo(where);
}

/* ── Suggestions ── */

function suggestionItems() {
  return Array.from(aqSuggestions.querySelectorAll('li'));
}

function closeSuggestions() {
  disarmDismissal();
  aqSuggestions.hidden = true;
  aqInput.setAttribute('aria-expanded', 'false');
  aqInput.removeAttribute('aria-activedescendant');
  activeIndex = -1;
}

/* A submit must also drop a suggestion lookup that is still waiting or in flight,
   otherwise its response can pop the list open again over the fresh map. */
function cancelSuggestions() {
  if (debounceId !== null) {
    clearTimeout(debounceId);
    debounceId = null;
  }
  requestId += 1;
  closeSuggestions();
}

/* Light dismissal, the way a native <select> behaves: a press outside the widget
   or focus leaving it drops the list, and it drops the lookup that is still in
   flight with it. The widget is the input and the list only, so pressing Check
   Air counts as going outside. Node.contains and not closest(), because a
   pointerdown target can be a text node; focusout and not blur, because blur
   does not bubble and a document-level listener would never see it. */
function isInsideWidget(target) {
  return target === aqInput || aqSuggestions.contains(target);
}

function onDismissPress(event) {
  if (isInsideWidget(event.target)) {
    pressInside = true;
    return;
  }
  pressInside = false;
  cancelSuggestions();
}

/* The list itself is not focusable, so a press on its padding or its scrollbar
   blurs the input to the body. That focusout is the list's own doing, not the
   user leaving, and pointerdown always precedes it while pointerup always
   follows, so the flag covers exactly the gap between the two. Focus that fell
   out through the list is picked back up on release, otherwise the next Tab
   would leave the body and no focusout would ever be seen again. */
function onDismissRelease() {
  pressInside = false;
  if (aqSuggestions.hidden || isInsideWidget(document.activeElement)) return;
  aqInput.focus();
}

function onDismissFocusout(event) {
  if (!isInsideWidget(event.target)) return;
  if (isInsideWidget(event.relatedTarget)) return;
  if (pressInside) return;
  cancelSuggestions();
}

function armDismissal() {
  pressInside = false;
  document.addEventListener('pointerdown', onDismissPress, { capture: true });
  document.addEventListener('pointerup', onDismissRelease);
  document.addEventListener('focusout', onDismissFocusout);
}

function disarmDismissal() {
  document.removeEventListener('pointerdown', onDismissPress, { capture: true });
  document.removeEventListener('pointerup', onDismissRelease);
  document.removeEventListener('focusout', onDismissFocusout);
}

function clearSuggestions() {
  while (aqSuggestions.firstChild) aqSuggestions.removeChild(aqSuggestions.firstChild);
}

function setActive(index) {
  const items = suggestionItems();
  if (!items.length) return;
  activeIndex = (index + items.length) % items.length;
  items.forEach((item, i) => {
    item.setAttribute('aria-selected', i === activeIndex ? 'true' : 'false');
  });
  aqInput.setAttribute('aria-activedescendant', items[activeIndex].id);
}

function renderSuggestions(items) {
  clearSuggestions();
  if (!items || !items.length) {
    closeSuggestions();
    return;
  }

  items.forEach((item, index) => {
    const li = document.createElement('li');
    li.id = `aqSuggestion-${index}`;
    li.setAttribute('role', 'option');
    li.setAttribute('aria-selected', 'false');
    li.dataset.text = item.text;

    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = item.text;
    button.addEventListener('click', () => chooseSuggestion(item.text));

    li.appendChild(button);
    aqSuggestions.appendChild(li);
  });

  aqSuggestions.hidden = false;
  armDismissal();
  aqInput.setAttribute('aria-expanded', 'true');
  activeIndex = -1;
}

function chooseSuggestion(text) {
  aqInput.value = text || '';
  sessionToken = null;
  closeSuggestions();
  handleAirCheck();
}

function queueSuggestions() {
  const term = aqInput.value.trim();
  requestId += 1;
  if (debounceId !== null) clearTimeout(debounceId);

  if (term.length < SUGGEST_MIN) {
    closeSuggestions();
    return;
  }

  const id = requestId;
  debounceId = setTimeout(() => {
    Promise.resolve(api.fetchSuggestions(term)).then((items) => {
      if (id !== requestId) return;
      renderSuggestions(items);
    }).catch(() => {
      if (id === requestId) closeSuggestions();
    });
  }, DEBOUNCE_MS);
}

/* ── Geolocation ── */

function geoAvailable() {
  return Boolean(navigator.geolocation) && Boolean(window.isSecureContext);
}

/**
 * One coarse fix, bounded so a weak GPS cannot hang the page: getCurrentPosition
 * has no timeout of its own, it waits forever.
 *
 * @returns {Promise<{lat: number, lng: number, accuracy: number}>}
 */
function locate() {
  if (!navigator.geolocation) return Promise.reject(new Error('geolocation unsupported'));

  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const coords = position.coords;
        resolve({
          lat: coords.latitude,
          lng: coords.longitude,
          accuracy: typeof coords.accuracy === 'number' ? coords.accuracy : 0,
        });
      },
      (error) => reject(error),
      { enableHighAccuracy: false, timeout: GEO_TIMEOUT_MS, maximumAge: GEO_MAX_AGE_MS },
    );
  });
}

/**
 * Which message a geolocation failure earns. Reads the code the spec puts on the
 * error, falling back to a coerced one so a stand-in that only carries a string
 * still lands somewhere sensible.
 *
 * @param {any} error
 * @returns {string}
 */
function geoMessage(error) {
  const code = error && typeof error.code === 'number' ? error.code : (Number(error && error.code) || 0);
  if (code === 1) return MSG_GEO_DENIED;
  if (code === 2) return MSG_GEO_UNAVAILABLE;
  if (code === 3) return MSG_GEO_TIMEOUT;
  return MSG_GEO_UNSUPPORTED;
}

function handleLocate() {
  if (locating) return;

  /* No point waking a permission prompt that has nowhere to put the answer. */
  if (!hasKey()) {
    showToast(MSG_NO_KEY);
    aqNote.textContent = NOTE_NO_KEY;
    return;
  }

  cancelSuggestions();

  const id = ++searchId;
  locating = true;
  let stage = 'locate';
  aqLocate.disabled = true;
  aqLocate.setAttribute('aria-busy', 'true');
  aqLocate.textContent = GEO_LOCATING;

  Promise.resolve(api.locate())
    .then((fix) => {
      if (id !== searchId) return;
      const meters = Number(fix && fix.accuracy) || 0;
      const label = meters > 0 ? `your location (±${Math.round(meters)} m)` : 'your location';

      /* The map is only worth revealing once the API behind it is there, so a
         failed script falls back instead of opening an empty box. */
      stage = 'maps';
      return Promise.resolve(api.ensureMaps()).then(() => {
        if (id !== searchId) return;
        revealAndFly({
          lat: Number(fix.lat),
          lng: Number(fix.lng),
          formattedAddress: label,
        });
      });
    })
    .catch((error) => {
      if (id !== searchId) return;
      if (stage === 'maps') {
        showToast(MSG_OFFLINE);
        aqNote.textContent = NOTE_OFFLINE;
        return;
      }
      showToast(geoMessage(error));
      aqNote.textContent = NOTE_GEO_FALLBACK;
    })
    .finally(() => {
      locating = false;
      aqLocate.disabled = false;
      aqLocate.removeAttribute('aria-busy');
      aqLocate.textContent = GEO_LABEL;
    });
}

/* ── Public behaviour ── */

function handleAirCheck() {
  const address = aqInput.value.trim();
  /* Spaces do not make an address, so count the characters that carry meaning. */
  if (address.replace(/\s/g, '').length < MIN_CHARS) {
    showToast(MSG_SHORT);
    return;
  }

  const id = ++searchId;
  cancelSuggestions();

  Promise.resolve(api.resolveAddress(address))
    .then((loc) => {
      if (id !== searchId) return;
      revealAndFly(loc);
    })
    .catch((error) => {
      if (!hasKey()) {
        showToast(MSG_NO_KEY);
        aqNote.textContent = NOTE_NO_KEY;
      } else if (mapsState === 'failed') {
        showToast(MSG_OFFLINE);
        aqNote.textContent = NOTE_OFFLINE;
      } else if (refusalCode(error)) {
        showToast(MSG_KEY);
        aqNote.textContent = NOTE_KEY;
      } else {
        showToast(MSG_NOT_FOUND);
        aqNote.textContent = NOTE_NOT_FOUND;
      }
    });
}

function toggleAirMap() {
  const collapsed = aqMapWrap.classList.toggle('is-collapsed');
  aqMap.hidden = collapsed;
  syncPanel();
  aqToggle.textContent = collapsed ? 'Show map' : 'Hide map';
  aqToggle.setAttribute('aria-pressed', collapsed ? 'true' : 'false');
}

aqInput.addEventListener('input', queueSuggestions);

aqInput.addEventListener('keydown', (event) => {
  const items = suggestionItems();
  const open = !aqSuggestions.hidden && items.length > 0;

  if (event.key === 'Escape') {
    cancelSuggestions();
    return;
  }

  if (open && event.key === 'ArrowDown') {
    event.preventDefault();
    setActive(activeIndex + 1);
    return;
  }

  if (open && event.key === 'ArrowUp') {
    event.preventDefault();
    setActive(activeIndex - 1);
    return;
  }

  if (event.key !== 'Enter') return;

  const chosen = open && activeIndex >= 0 ? items[activeIndex] : null;
  if (chosen) {
    event.preventDefault();
    chooseSuggestion(chosen.dataset.text);
    return;
  }
  handleAirCheck();
});

/* An option button holds focus, so its keydown never reaches the input; Escape
   has to be caught here too, and focus goes back where it came from. */
aqSuggestions.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || aqSuggestions.hidden) return;
  cancelSuggestions();
  aqInput.focus();
});

/* Test seam. A page may pre-seed window.BreezyAirCheck (Playwright does) and its
   members win, so specs can drive resolveAddress/fetchSuggestions without a key. */
const api = {
  resolveAddress,
  fetchSuggestions,
  fetchAirQuality,
  flyTo,
  locate,
  ensureMaps: () => loadMaps(),
  /*
   * The real camera, read off the live map rather than off any dataset, so a
   * spec can prove a flight landed instead of proving a write happened. Null
   * while there is no map yet.
   */
  camera: () => {
    if (!map) return null;
    const view = readCamera(map);
    return { lat: view.center.lat, lng: view.center.lng, zoom: view.zoom };
  },
  /* Read-only, so a spec can tell a Maps failure from a geolocation failure
     instead of guessing at which one it is looking at. */
  mapsState: () => mapsState,
  state: () => ({
    revealed: !aqMapWrap.hidden,
    collapsed: aqMapWrap.classList.contains('is-collapsed'),
    saved: savedLocation ? { ...savedLocation } : null,
    flying: rafId !== null,
    air: airData ? { ...airData } : null,
    airPending,
    locating,
  }),
};

if (window.BreezyAirCheck) Object.assign(api, window.BreezyAirCheck);
window.BreezyAirCheck = api;
