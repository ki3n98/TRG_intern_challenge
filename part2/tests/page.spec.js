// @ts-check
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { test, expect } from '@playwright/test';

/* Resolved from this spec file, so the suite works from any checkout location. */
const PAGE_URL = pathToFileURL(path.join(__dirname, '..', 'index.html')).href;

const HERO_TOAST = '📺 Playing: "The Art of Nothing" (3 min)';
const EMAIL_BAD = '⚠️ Please enter a valid email. We need it for... air reasons.';
const EMAIL_OK = '🎉 Welcome to Breezy! Check your inbox (or just inhale).';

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
 * @returns {Promise<boolean>}
 */
function toastIsShown(page) {
  return page.locator('#toast').evaluate((el) => el.classList.contains('show'));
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

test('[interactions] FAQ accordion opens, switches and closes', async ({ page }) => {
  await openPage(page);

  const questions = page.locator('.faq-q');
  const answers = page.locator('.faq-a');
  const hasClass = (/** @type {import('@playwright/test').Locator} */ loc, /** @type {string} */ cls) =>
    loc.evaluate((el, c) => el.classList.contains(c), cls);

  await questions.nth(0).scrollIntoViewIfNeeded();
  await questions.nth(0).click();
  expect(await hasClass(questions.nth(0), 'open')).toBe(true);
  expect(await hasClass(answers.nth(0), 'open')).toBe(true);

  await questions.nth(1).click();
  expect(await hasClass(questions.nth(1), 'open')).toBe(true);
  expect(await hasClass(answers.nth(1), 'open')).toBe(true);
  expect(await hasClass(questions.nth(0), 'open')).toBe(false);
  expect(await hasClass(answers.nth(0), 'open')).toBe(false);

  await questions.nth(1).click();
  expect(await hasClass(questions.nth(1), 'open')).toBe(false);
  expect(await hasClass(answers.nth(1), 'open')).toBe(false);
});

test('[toast] all four toast triggers show their message', async ({ page }) => {
  await openPage(page);

  await page.locator('.hero .btn-secondary').click();
  expect(await toastText(page)).toBe(HERO_TOAST);
  expect(await toastIsShown(page)).toBe(true);

  /** @type {[string, string][]} */
  const pricing = [
    ['🫁 Welcome aboard, Casual Breather!', 'Get Started'],
    ['🎉 Power Inhaler activated! Take a deep breath.', 'Start Free Trial'],
    ['📞 Our Air Sales team will reach out within 1 business breath.', 'Contact Sales'],
  ];

  for (const [expected, label] of pricing) {
    const button = page.locator('.pricing .btn', { hasText: label });
    await clickCentered(button);
    expect(await toastText(page)).toBe(expected);
    expect(await toastIsShown(page)).toBe(true);
  }
});

test('[more dropdown] opens, closes on outside click, stays open on inside click', async ({ page }) => {
  await openPage(page);

  const dropdown = page.locator('#moreDropdown');
  const isOpen = () => dropdown.evaluate((el) => el.classList.contains('open'));

  await page.locator('.more-btn').click();
  expect(await isOpen()).toBe(true);

  // A click inside the dropdown must not close it.
  await dropdown.click({ position: { x: 5, y: 5 } });
  expect(await isOpen()).toBe(true);

  // A click anywhere outside must close it.
  await page.mouse.click(640, 400);
  expect(await isOpen()).toBe(false);
});

test('[hamburger] mobile menu opens with scroll lock and closes on a link click', async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 800 });
  await openPage(page);

  await expect(page.locator('.hamburger')).toBeVisible();

  const bodyOverflow = () => page.evaluate(() => document.body.style.overflow);
  const menuOpen = () => page.locator('#mobileMenu').evaluate((el) => el.classList.contains('open'));
  const burgerOpen = () => page.locator('#hamburgerBtn').evaluate((el) => el.classList.contains('open'));

  await page.locator('.hamburger').click();
  expect(await menuOpen()).toBe(true);
  expect(await burgerOpen()).toBe(true);
  expect(await bodyOverflow()).toBe('hidden');
  await expect(page.locator('#mobileMenu')).toBeVisible();

  await page.locator('.mobile-link[href="#features"]').click();
  expect(await menuOpen()).toBe(false);
  expect(await burgerOpen()).toBe(false);
  expect(await bodyOverflow()).toBe('');
});

test('[newsletter] invalid email is rejected, valid email is accepted and cleared', async ({ page }) => {
  await openPage(page);

  const input = page.locator('#emailInput');
  const submit = page.locator('.nl-form .btn-primary');
  await input.evaluate((el) => el.scrollIntoView({ block: 'center' }));

  await input.fill('foo');
  await clickCentered(submit);
  expect(await toastText(page)).toBe(EMAIL_BAD);
  expect(await input.inputValue()).toBe('foo');

  await input.fill('a@b.co');
  await clickCentered(submit);
  expect(await toastText(page)).toBe(EMAIL_OK);
  expect(await input.inputValue()).toBe('');
});

test('[smooth scroll] clicking the Features nav link scrolls the page', async ({ page }) => {
  await openPage(page);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);

  await page.locator('.nav-link[href="#features"]').click();

  await expect
    .poll(() => page.evaluate(() => window.scrollY), { timeout: 5000 })
    .toBeGreaterThan(0);
});

test('[placeholder link] clicking a "#" link neither errors nor jumps the page', async ({ page }) => {
  /** @type {string[]} */
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));

  await openPage(page);

  /** @type {string[]} */
  const jumps = [];
  /** @type {import('@playwright/test').Locator[]} */
  const placeholders = [
    page.locator('.util-link').first(),
    page.locator('.main-nav-links a[href="#"]').first(),
    page.locator('footer a[href="#"]').first(),
  ];

  for (const link of placeholders) {
    await link.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const before = await page.evaluate(() => window.scrollY);
    await link.click();
    await page.waitForTimeout(200);
    const after = await page.evaluate(() => window.scrollY);
    if (after !== before) {
      jumps.push(`scrollY moved ${before} -> ${after}`);
    }
  }

  expect(errors).toEqual([]);
  expect(jumps).toEqual([]);
  expect(await page.evaluate(() => window.location.hash)).toBe('');
});

test('[footer contrast] footer text computes to the slate-400 token', async ({ page }) => {
  await openPage(page);

  await expect(page.locator('footer .footer-brand p')).toHaveCSS('color', 'rgb(148, 163, 184)');
  await expect(page.locator('footer .footer-bottom')).toHaveCSS('color', 'rgb(148, 163, 184)');
  await expect(page.locator('.logos p')).toHaveCSS('color', 'rgb(30, 41, 59)');
});

test('[headings] one h1, no itemprop, and no skipped heading level', async ({ page }) => {
  await openPage(page);

  const report = await page.evaluate(() => {
    const levels = Array.from(document.querySelectorAll('h1, h2, h3, h4, h5, h6')).map((h) =>
      Number(/** @type {HTMLHeadingElement} */ (h).tagName.slice(1)),
    );
    const skips = [];
    for (let i = 1; i < levels.length; i += 1) {
      if (levels[i] > levels[i - 1] + 1) {
        skips.push(`${levels[i - 1]} -> ${levels[i]} at index ${i}`);
      }
    }
    return {
      h1: document.querySelectorAll('h1').length,
      itemprop: document.querySelectorAll('[itemprop]').length,
      levels,
      skips,
    };
  });

  expect(report.h1).toBe(1);
  expect(report.itemprop).toBe(0);
  expect(report.skips).toEqual([]);
});

test('[no page errors] load plus the full interaction sequence is error free', async ({ page }) => {
  /** @type {string[]} */
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));

  await openPage(page);

  await page.locator('.faq-q').first().click();
  await page.locator('.hero .btn-secondary').click();
  await page.locator('.more-btn').click();
  await page.mouse.click(640, 400);
  await page.locator('.nav-link[href="#features"]').click();
  await page.waitForTimeout(500);
  await page.locator('.util-link').first().click();
  await page.locator('.main-nav-links a[href="#"]').first().click();
  await page.locator('#emailInput').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.locator('#emailInput').fill('a@b.co');
  await clickCentered(page.locator('.nl-form .btn-primary'));
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.locator('footer a[href="#"]').first().click();
  await page.waitForTimeout(500);

  expect(errors).toEqual([]);
});
