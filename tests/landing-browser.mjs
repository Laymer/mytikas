import { chromium, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
execFileSync(process.execPath, ['scripts/build-landing.mjs']);
const server = createServer(async (req, res) => {
  const path = req.url.replace(/^\/mytikas\//, '/');
  const file = path === '/' ? 'index.html' : path.slice(1);
  if (!/^[a-z0-9./-]+$/i.test(file) || file.includes('..')) { res.writeHead(404).end(); return; }
  try {
    const mime = { html: 'text/html', js: 'application/javascript', css: 'text/css', png: 'image/png', svg: 'image/svg+xml', webp: 'image/webp', avif: 'image/avif', jpg: 'image/jpeg' };
    res.setHeader('Content-Type', mime[file.split('.').pop()] || 'application/octet-stream');
    res.end(await readFile(`landing-dist/${file}`));
  } catch { res.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch();
const availability = 'https://app.mytikas.monster/api/availability';
const errors = [];
async function watch(page) {
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => {
    if (response.url().startsWith(origin + '/') && !response.ok()) errors.push(`${response.status()} ${response.url()}`);
    const format = response.url().match(/\.(avif|webp)$/)?.[1];
    if (format && response.headers()['content-type'] !== 'image/' + format) errors.push('Wrong MIME type for ' + response.url());
  });
  page.on('console', message => {
    if (message.text().includes('Content Security Policy')) errors.push(message.text());
  });
  await page.route('**/*', route => {
    const url = route.request().url();
    if (url.startsWith(origin + '/')) return route.continue();
    errors.push(`Unexpected external request: ${url}`);
    return route.abort();
  });
}

async function checkArtwork(page, path, family, format = 'avif') {
  const img = page.locator('.hero-art img');
  await expect(img).toBeVisible();
  await expect(img).toHaveAttribute('fetchpriority', 'high');
  await expect(img).toHaveAttribute('alt', /Vaelik Deathtorque.*Laymer Migii.*Montgomery Blessington.*Parsley Thedruid/);
  // The entire portrait/tablet canvas and the right 60% of the two wide
  // compositions belong to the party and standard. Never crop or cover them.
  const protectedStart = family === 'desktop' || family === 'wide' ? 0.4 : 0;
  const scene = await img.evaluate(async (image, left) => {
    await image.decode();
    const box = image.getBoundingClientRect();
    const { naturalWidth, naturalHeight, currentSrc } = image;
    const cta = document.querySelector('.hero-copy .button').getBoundingClientRect();
    const foot = document.querySelector('.hero-foot').getBoundingClientRect();
    const copy = document.querySelector('.hero-copy').getBoundingClientRect();
    const hero = document.querySelector('.hero').getBoundingClientRect();
    const protectedX = box.left + left * box.width;
    return {
      naturalWidth, naturalHeight, currentSrc,
      visible: box.width > 0 && box.height > 0 && box.left >= 0 && box.right <= innerWidth &&
        box.top >= hero.top && box.bottom <= hero.bottom && box.bottom <= foot.top + 1,
      undistorted: Math.abs(box.height - box.width * naturalHeight / naturalWidth) <= 2,
      covered: copy.bottom > box.top + 1 && copy.top < box.bottom && copy.right > protectedX,
      fits: document.documentElement.scrollWidth <= innerWidth,
      collision: cta.bottom > foot.top && cta.top < foot.bottom && cta.right > foot.left && cta.left < foot.right,
      requests: performance.getEntriesByType('resource').map(e => e.name).filter(url => url.includes('/assets/first-light-')),
    };
  }, protectedStart);
  const label = `${path} at ${page.viewportSize().width}px`;
  assert.ok(scene.currentSrc.startsWith(`${origin}${path}assets/first-light-${family}-`), `${label}: ${scene.currentSrc}`);
  assert.ok(scene.currentSrc.endsWith('.' + format), label);
  assert.deepEqual(scene.requests, [scene.currentSrc], label);
  assert.ok(scene.naturalWidth > 0 && scene.naturalHeight > 0 && scene.visible, label);
  assert.ok(scene.undistorted, `${label} changed artwork aspect ratio`);
  assert.equal(scene.covered, false, `${label} hero copy covers the companions`);
  assert.ok(scene.fits, `${label} page overflow`);
  assert.equal(scene.collision, false, `${label} CTA overlaps hero footer`);
  await expect(page.getByRole('heading', { level: 1, name: 'MYTIKAS', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: /Discover the ascent/i })).toHaveAttribute('href', '#ascent');
}

async function checkResponsive() {
  // A fresh document at each viewport avoids counting speculative downloads
  // of the previous composition while resizing a previously loaded page.
  for (const [family, sizes] of Object.entries({
    mobile: [[320,568], [375,812], [390,844,3], [430,932]],
    tablet: [[768,1024,2], [1024,768], [844,390]],
    desktop: [[1280,720], [1366,768], [1920,1080], [2560,1440], [3840,2160]],
    wide: [[3440,1440]],
  })) {
    for (const [width, height, deviceScaleFactor = 1] of sizes) {
      const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor, javaScriptEnabled: false });
      await watch(page);
      await page.goto(origin + '/mytikas/');
      await checkArtwork(page, '/mytikas/', family);
      if (width === 390) {
        await expect(page.locator('#availability')).toContainText('Application availability is unknown');
        await page.getByRole('link', { name: 'Chronicle', exact: true }).click();
        await expect(page).toHaveURL(origin + '/mytikas/#chronicle');
        await page.locator('#chronicle summary').focus();
        await page.keyboard.press('Enter');
        await expect(page.locator('#lore')).toBeVisible();
        await expect(page.locator('#lore p')).toHaveCount(10);
        await expect(page.locator('#recruitment a.button')).toHaveAttribute('href', 'https://app.mytikas.monster/account.html');
      }
      await page.close();
    }
  }
}

try {
  const page = await browser.newPage();
  await watch(page);
  await page.addInitScript(() => {
    window.checks = [];
    const fetch = window.fetch;
    window.fetch = (url, init) => {
      window.checks.push({ credentials: init?.credentials, cache: init?.cache });
      return fetch(url, init);
    };
  });
  if (process.env.FRONTEND_COVERAGE === '1') await page.coverage.startJSCoverage({ resetOnNavigation: false });
  let state = 'ready';
  const measurements = [];
  await page.route(availability, async route => {
    assert.equal(route.request().method(), 'GET');
    assert.equal((await route.request().allHeaders()).cookie, undefined);
    if (state === 'stalled') return;
    if (state === 'offline') return route.abort();
    await route.fulfill({
      status: ['unavailable', 'failed'].includes(state) ? 503 : 200,
      headers: { 'Access-Control-Allow-Origin': origin },
      json: { ready: state === 'malformed' ? 'yes' : ['ready', 'failed'].includes(state) },
    });
  });
  let chronicle;
  for (const path of ['/', '/mytikas/']) {
    await page.goto(origin + path);
    await expect(page.locator('#availability')).toContainText('Applications are available');
    await expect(page.getByRole('link', { name: 'Apply / sign in' })).toHaveAttribute('href', 'https://app.mytikas.monster/account.html');
    await expect(page.getByRole('navigation', {name: 'Main navigation'}).getByRole('link', {name: 'Our fighters'}))
      .toHaveAttribute('href', 'https://app.mytikas.monster/fighters.html');
    await checkArtwork(page, path, 'desktop');
    await expect(page.locator('#recruitment-content #availability[role=status]')).toHaveCount(1);
    await expect(page.locator('#recruitment-content #availability-retry')).toHaveCount(1);
    state = 'unavailable';
    await page.locator('#availability-retry').click();
    await expect(page.locator('#availability')).toContainText('temporarily unavailable');
    for (state of ['not-ready', 'failed']) {
      await page.locator('#availability-retry').click();
      await expect(page.locator('#availability-retry')).toBeEnabled();
      await expect(page.locator('#availability')).toContainText('temporarily unavailable');
    }
    state = 'malformed';
    await page.locator('#availability-retry').click();
    await expect(page.locator('#availability')).toContainText('availability is unknown');
    state = 'offline';
    await page.locator('#availability-retry').click();
    await expect(page.locator('#availability')).toContainText('availability is unknown');
    await page.getByText('Read the complete chronicle').click();
    await expect(page.locator('#lore')).toBeVisible();
    chronicle = await page.locator('#lore p').allTextContents();
    assert.equal(chronicle.length, 10);
    state = 'ready';
    if (process.env.FRONTEND_COVERAGE === '1') {
      measurements.push(...await page.coverage.stopJSCoverage());
      await page.coverage.startJSCoverage({ resetOnNavigation: false });
    }
  }
  // Exercise the chronicle fallback with the canonical script and an empty
  // article, as needed by a landing template without pre-rendered prose.
  const html = (await readFile('landing-dist/index.html', 'utf8')).replace(/<article id="lore">[\s\S]*?<\/article>/, '<article id="lore"></article>');
  await page.route(origin + '/', route => route.fulfill({ contentType: 'text/html', body: html }), { times: 1 });
  await page.goto(origin + '/');
  await page.getByText('Read the complete chronicle').click();
  await expect(page.locator('#lore')).toContainText('The Ascent of Mytikas');
  await expect(page.locator('#lore p')).toHaveCount(10);
  assert.deepEqual(await page.locator('#lore p').allTextContents(), chronicle);
  await expect(page.locator('#availability')).toContainText('Applications are available');
  // The disabled retry must recover even when the network never replies.
  state = 'stalled';
  const retry = page.locator('#availability-retry');
  const stalled = page.waitForRequest(availability);
  await retry.click();
  await stalled;
  await expect(retry).toBeDisabled();
  await expect(page.locator('#availability')).toContainText('Checking application availability');
  const pending = await page.evaluate(() => window.checks.length);
  await retry.evaluate(button => button.click());
  assert.equal(await page.evaluate(() => window.checks.length), pending);
  await expect(retry).toBeEnabled({ timeout: 8000 });
  await expect(page.locator('#availability')).toContainText('availability is unknown');
  state = 'ready';
  await retry.click();
  await expect(page.locator('#availability')).toContainText('Applications are available');
  assert.ok(await page.evaluate(() => window.checks.length > 1 && window.checks.every(
    check => check.credentials === 'omit' && check.cache === 'no-store'
  )));

  // Check real image dimensions and browser decoding in both delivery formats.
  const dimensions = await page.evaluate(async () => {
    const result = {};
    for (const source of document.querySelectorAll('.hero-art source')) {
      for (const candidate of source.srcset.split(',')) {
        const image = new Image();
        image.src = candidate.trim().split(/\s+/)[0];
        await image.decode();
        result[image.src] = [image.naturalWidth, image.naturalHeight];
      }
    }
    const preview = new Image();
    preview.src = 'assets/first-light-share.jpg';
    await preview.decode();
    return { result, preview: [preview.naturalWidth, preview.naturalHeight] };
  });
  assert.equal(Object.keys(dimensions.result).length, 34);
  for (const [url, [width, height]] of Object.entries(dimensions.result)) {
    assert.equal(width, Number(url.match(/-(\d+)\./)[1]), url);
    assert.ok(height > 0);
  }
  assert.deepEqual(dimensions.preview, [1200, 630]);

  // A browser without AVIF must still get the portrait composition.
  const built = await readFile('landing-dist/index.html', 'utf8');
  const webp = built.replace(/<source\b[^>]*type="image\/avif"[^>]*>/g, '');
  await page.goto('about:blank');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route(origin + '/', route => route.fulfill({ contentType: 'text/html', body: webp }), { times: 1 });
  await page.goto(origin + '/');
  await checkArtwork(page, '/', 'mobile', 'webp');
  await page.route('**/assets/first-light-*', route => route.abort());
  await page.reload();
  await expect(page.locator('.hero h1')).toBeVisible();
  await expect(page.getByRole('link', { name: /Discover the ascent/i })).toBeVisible();
  await expect(page.locator('#availability')).toContainText('Applications are available');
  await checkResponsive();
  assert.deepEqual(errors, []);
  if (process.env.FRONTEND_COVERAGE === '1') {
    const coverage = [...measurements, ...await page.coverage.stopJSCoverage()];
    await mkdir('coverage/raw/frontend', { recursive: true });
    await writeFile('coverage/raw/frontend/landing.json', JSON.stringify(coverage));
  }
  console.log('✓ Landing paths, responsive images, readiness/outage/retry, static chronicle and credential-free requests');
} finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
