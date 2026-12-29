import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile, mkdtemp, mkdir, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { reviewDestination, api } from '../public/common.js';
execFileSync(process.execPath, ['scripts/build-landing.mjs']);
assert.deepEqual((await readdir('landing-dist')).sort(), ['.nojekyll', 'assets', 'content.js', 'index.html', 'landing.js', 'style.css']);
const html = await readFile('landing-dist/index.html', 'utf8');
assert.equal((html.match(/https:\/\/app.mytikas.monster\/account.html/g) || []).length, 2);
assert.match(html, /href="https:\/\/app\.mytikas\.monster\/fighters\.html">Our fighters<\/a>/i);
assert.match(html, /Content-Security-Policy/);
assert.match(html, /id="availability-retry"/);
assert.doesNotMatch(html, /<form|runtime.js|href="\//);
assert.equal((html.match(/id="availability" role="status"/g) || []).length, 1);
assert.equal((html.match(/id="availability-retry" type="button"/g) || []).length, 1);
assert.doesNotMatch(html, /application-availability|theme\.css|summit\.png|<base\b|\b(?:src|href)="\//);
assert.match(html, /<title>Mytikas\b[^<]*<\/title>/i);
assert.match(html, /property="og:image" content="https:\/\/mytikas\.monster\/assets\/first-light-share\.jpg"/);
assert.doesNotMatch(html.slice(0, html.indexOf('<p class="archive-label">')), /olympus/i);
assert.doesNotMatch(html.slice(html.indexOf('<section id="recruitment"')), /olympus/i);
assert.match(html, /Unofficial WoW Forever guild fan site\./);
assert.deepEqual([...html.matchAll(/<script\b[^>]*src="([^"]+)"/g)].map(m => m[1]), ['content.js', 'landing.js']);

function checkPolicy(markup, origin) {
  const csp = `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src ${origin}; base-uri 'none'; form-action 'none'`;
  assert.ok(markup.includes(`<head><meta http-equiv="Content-Security-Policy" content="${csp}"><meta name="application-origin" content="${origin}">`));
  assert.equal(markup.split(`href="${origin}/account.html"`).length - 1, 2);
  assert.equal(markup.split(`href="${origin}/fighters.html"`).length - 1, 1);
}
checkPolicy(html, 'https://app.mytikas.monster');

// Independent of the build allowlist. Include every derivative, even those
// Chromium does not choose on this machine, and no unrelated public files.
const widths = {
  wide: [1920, 2560, 3440],
  desktop: [960, 1280, 1600, 1920, 2560],
  tablet: [768, 1024, 1536],
  mobile: [360, 480, 640, 828, 1080, 1440],
};
const derivatives = Object.entries(widths).flatMap(([family, sizes]) =>
  sizes.flatMap(width => ['avif', 'webp'].map(ext => `assets/first-light-${family}-${width}.${ext}`)));
const assets = [...derivatives, 'assets/crest.svg', 'assets/emblem.svg', 'assets/first-light-share.jpg'];
const files = [...assets, 'content.js', 'landing.js', 'style.css'];
const expected = [...files, 'assets', 'index.html', '.nojekyll'].sort();
assert.deepEqual((await readdir('landing-dist', { recursive: true })).sort(), expected);
const candidates = [...html.matchAll(/srcset="([^"]+)"/g)].flatMap(match => match[1].split(',').map(entry => {
  const [file, descriptor] = entry.trim().split(/\s+/);
  assert.equal(descriptor, file.match(/-(\d+)\./)?.[1] + 'w', entry);
  return file;
}));
assert.deepEqual(candidates.sort(), derivatives.sort());
for (const match of html.matchAll(/(?:src|href)="([^"#]+)"/g)) {
  if (match[1].startsWith('https:')) {
    assert.match(match[1], /^https:\/\/app\.mytikas\.monster\/(account|fighters)\.html$/);
    continue;
  }
  assert.ok(files.includes(match[1]), match[1]);
  await readFile(`landing-dist/${match[1]}`);
}
const css = await readFile('landing-dist/style.css', 'utf8');
for (const match of css.matchAll(/url\(\s*['"]?([^'")\s]+)/gi)) assert.ok(assets.includes(match[1]), match[1]);

// The ten paragraphs are a historical record, including the old guild name.
const article = html.match(/<article id="lore">([\s\S]*?)<\/article>/)[1];
const paragraphs = [...article.matchAll(/<p>([\s\S]*?)<\/p>/g)].map(m => m[1]);
assert.equal(paragraphs.length, 10);
assert.equal(createHash('sha256').update(paragraphs.join('\n\n')).digest('hex'),
  '116cc9ca7dea5d9bf2dfe2f34053062c28e27e0879cf06289e778e0bcbfc6f19');

// Negative builds must never alter the artifact used by the rest of the suite.
const tmp = await mkdtemp(join(tmpdir(), 'mytikas-landing-'));
try {
  const alternate = 'https://accounts.example.test:8443';
  const build = (origin = alternate) => execFileSync(process.execPath, [resolve('scripts/build-landing.mjs')], {
    cwd: tmp, env: { ...process.env, APP_ORIGIN: origin }, stdio: 'pipe',
  });
  const source = await readFile('public/index.html', 'utf8');
  const template = join(tmp, 'public/index.html');
  await mkdir(join(tmp, 'public/assets'), { recursive: true });
  for (const file of [...files, 'assets/private.txt']) await writeFile(join(tmp, 'public', file), 'fixture');
  await writeFile(template, source);
  build();
  checkPolicy(await readFile(join(tmp, 'landing-dist/index.html'), 'utf8'), alternate);
  assert.deepEqual((await readdir(join(tmp, 'landing-dist'), { recursive: true })).sort(), expected);
  for (const invalid of ['http://example.test', 'https://example.test/path', 'https://user@example.test']) {
    assert.throws(() => build(invalid), /bare HTTPS origin/);
  }
  const marker = '<!-- application-availability -->';
  for (const replacement of ['', marker + marker, marker + '<p id="availability"></p>']) {
    await writeFile(template, source.replace(marker, replacement));
    assert.throws(() => build(), /landing hook|injected only once/);
  }
  await writeFile(template, source);
  const crest = join(tmp, 'public/assets/crest.svg');
  await rm(crest);
  await symlink('private.txt', crest);
  assert.throws(() => build(), /regular file/);
} finally {
  await rm(tmp, { recursive: true, force: true });
}
for (const invalid of ['https://evil.test/admin.html', '//evil.test', '/admin.html#<script>', '/admin.html?x=1', '/account.html', '/admin.html%23abc', '/admin.html\\evil']) assert.equal(reviewDestination(invalid), null);
assert.equal(reviewDestination('/admin.html#12345678-1234-1234-1234-123456789abc'), '/admin.html#12345678-1234-1234-1234-123456789abc');
const originalFetch = globalThis.fetch;
try {
  globalThis.fetch = async () => new Response('<html>tunnel error</html>', { status: 502 });
  await assert.rejects(api('/api/application', {}), e => e.uncertain && /may have been saved/.test(e.message));
  globalThis.fetch = async () => new Response(JSON.stringify({ error: 'Login required' }), { status: 401 });
  await assert.rejects(api('/api/application'), /session has expired/);
  globalThis.fetch = async () => { throw new TypeError('offline'); };
  await assert.rejects(api('/api/application'), /could not be reached/);
  const realTimeout = globalThis.setTimeout;
  try {
    globalThis.setTimeout = callback => realTimeout(callback, 0);
    globalThis.fetch = async (_path, options) => new Promise((_resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
    });
    await assert.rejects(api('/api/application', {}), error => error.uncertain);
  } finally { globalThis.setTimeout = realTimeout; }
} finally { globalThis.fetch = originalFetch; }
console.log('✓ Landing allowlist, links, CSP, review destinations and API failure handling');
