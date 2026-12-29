import { mkdir, readFile, writeFile, copyFile, rm, lstat } from 'node:fs/promises';
import { resolve } from 'node:path';

const origin = process.env.APP_ORIGIN || 'https://app.mytikas.monster';
const url = new URL(origin);
if (url.protocol !== 'https:' || url.origin !== origin || url.username || url.password) throw new Error('APP_ORIGIN must be a bare HTTPS origin');
const csp = `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src ${origin}; base-uri 'none'; form-action 'none'`;

// Only these reviewed derivatives go to Pages. Never copy the app, art masters or fixtures.
const files = ['style.css', 'content.js', 'landing.js', 'assets/crest.svg', 'assets/emblem.svg', 'assets/first-light-share.jpg'];
const widths = {
  wide: [1920, 2560, 3440],
  desktop: [960, 1280, 1600, 1920, 2560],
  tablet: [768, 1024, 1536],
  mobile: [360, 480, 640, 828, 1080, 1440],
};
for (const [family, sizes] of Object.entries(widths)) {
  for (const width of sizes) {
    for (const format of ['avif', 'webp']) files.push(`assets/first-light-${family}-${width}.${format}`);
  }
}
if (!(await lstat('public/assets')).isDirectory()) throw new Error('Expected a local assets directory');
for (const file of ['index.html', ...files]) {
  if (!(await lstat(`public/${file}`)).isFile()) throw new Error(`Expected a regular file: ${file}`);
}

// Keep template drift from silently publishing broken cross-origin links or status controls.
let html = await readFile('public/index.html', 'utf8');
function replaceHook(hook, replacement, count = 1) {
  const parts = html.split(hook);
  if (parts.length !== count + 1) throw new Error(`Expected ${count} landing hook(s): ${hook}`);
  html = parts.join(replacement);
}
replaceHook('<head>', `<head><meta http-equiv="Content-Security-Policy" content="${csp}"><meta name="application-origin" content="${origin}">`);
// The app's theme is intentionally absent from Pages. Remove the whole line
// to keep the two static artifacts byte-for-byte identical.
replaceHook('  <link rel="stylesheet" href="/theme.css">\n', '');
replaceHook('href="/account.html"', `href="${origin}/account.html"`, 2);
replaceHook('href="/fighters.html"', `href="${origin}/fighters.html"`);
replaceHook('<script src="/runtime.js"></script>', '<script src="landing.js"></script>');
const marker = '<!-- application-availability -->';
if (!html.match(/<div id="recruitment-content">([\s\S]*?)<\/div>/)?.[1].includes(marker)) {
  throw new Error('Missing landing hook inside recruitment-content');
}
if (/\bid\s*=\s*["']availability(?:-retry)?["']/i.test(html)) throw new Error('Availability controls must be injected only once');
replaceHook(marker, `<p class="muted" id="availability" role="status">Application availability is unknown. Check again when the guild server is online.</p>
      <button class="button" id="availability-retry" type="button">Check availability</button>`);

const output = resolve('landing-dist');
await rm(output, { recursive: true, force: true });
await mkdir(`${output}/assets`, { recursive: true });
for (const file of files) await copyFile(`public/${file}`, `${output}/${file}`);
await writeFile(`${output}/index.html`, html);
await writeFile(`${output}/.nojekyll`, '');
console.log('Landing artifact built in landing-dist (explicit public file allowlist).');
