// @ts-check
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { test, expect } from '@playwright/test';

/* Resolved from this spec file, so the suite works from any checkout location. */
const PAGE_URL = pathToFileURL(path.join(__dirname, '..', 'index.html')).href;

test('home page visual snapshot is unchanged', async ({ page }) => {
  await page.goto(PAGE_URL);
  await page.evaluate(() => document.fonts.ready);
  await expect(page).toHaveScreenshot('home-full-final.png', { fullPage: true });
});

test('page loads with no page errors', async ({ page }) => {
  /** @type {string[]} */
  const errors = [];

  page.on('pageerror', (error) => errors.push(String(error)));

  await page.goto(PAGE_URL);
  await page.evaluate(() => document.fonts.ready);

  expect(errors).toEqual([]);
});
