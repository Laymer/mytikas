import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { themeCss } from "../src/theme.js";

const root = "public/themes/highhall";
const scenes = [
  "high-hall", "dawn-peaks", "champions-balcony", "council-chamber", "war-table",
  "ceremonial-gates", "watchtower", "strategist-ridges", "guild-armoury",
];
const profiles = {
  m: { width: 640, height: 240, avif: 28, webp: 40 },
  t: { width: 960, height: 320, avif: 48, webp: 68 },
  d: { width: 1440, height: 480, avif: 72, webp: 98 },
  u: { width: 1920, height: 560, avif: 92, webp: 128 },
};
const vectors = {
  heraldry: ["crest-ceremonial", "crest-surround", "standard-navy", "standard-short",
    "seal-gold", "summit-engraving", "star-four-point", "heraldic-corner"],
  ornaments: ["frame-forged", "frame-ceremonial", "frame-recessed", "corner-crown", "corner-steel",
    "divider-star", "divider-ridge", "divider-fine", "button-gold", "button-steel", "nav-marker",
    "selection-diamond", "heading-wings", "rivet", "medallion", "inlay-chevron"],
};
const tiles = [
  ["steel-dark", 256, 256, 6], ["gold-brushed", 256, 128, 5], ["gold-aged", 256, 256, 6],
  ["granite", 512, 512, 10], ["navy-cloth", 256, 256, 6], ["embroidery", 256, 128, 6],
  ["parchment", 256, 256, 6], ["leather", 256, 256, 6],
] as const;

function budget(name: string, length: number, kib: number) {
  assert.ok(length > 0 && length <= kib * 1024, `${name} has ${length} bytes, limit ${kib} KiB`);
}

// These exports are single-image AVIFs (ispe box) and opaque, lossy WebP (VP8 frame).
// Check their headers in the backend suite. The browser suite renders the selected files.
function dimensions(file: string, bytes: Buffer) {
  if (file.endsWith(".avif")) {
    assert.equal(bytes.toString("ascii", 4, 12), "ftypavif", file);
    const ispe = bytes.indexOf("ispe");
    assert.ok(ispe > 0 && ispe < bytes.indexOf("mdat"), file);
    return [bytes.readUInt32BE(ispe + 8), bytes.readUInt32BE(ispe + 12)];
  }
  assert.equal(bytes.toString("ascii", 0, 4), "RIFF", file);
  assert.equal(bytes.readUInt32LE(4), bytes.length - 8, file);
  assert.equal(bytes.toString("ascii", 8, 16), "WEBPVP8 ", file);
  return [bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff];
}

export async function assertHighHallAssets() {
  const css = await readFile(root + ".css", "utf8");
  budget("highhall.css", Buffer.byteLength(css), 40);
  budget("/theme.css (gzip)", gzipSync(await themeCss("highhall")).length, 12);
  assert.doesNotMatch(css, /@import|@font-face|https?:|data:/i);

  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  assert.ok(entries.every(file => file.isDirectory() || file.isFile()), "Only local theme files");
  const actual = entries.filter(file => file.isFile())
    .map(file => `${file.parentPath}/${file.name}`.replaceAll("\\", "/"));
  const expected: string[] = [];
  const fingerprints = new Set<string>();
  for (const scene of scenes) {
    for (const [profile, limits] of Object.entries(profiles)) {
      for (const format of ["avif", "webp"] as const) {
        const stem = `${root}/scenes/${scene}-${profile}-`;
        const file = actual.find(path => path.startsWith(stem) && path.endsWith("." + format));
        assert.ok(file, `Missing ${stem}*.${format}`);
        const bytes = await readFile(file);
        budget(file, bytes.length, limits[format]);
        assert.deepEqual(dimensions(file, bytes), [limits.width, limits.height], file);
        const id = createHash("sha256").update(bytes).digest("hex").slice(0, 8);
        assert.equal(file, `${stem}${id}.${format}`, "Scene URL must change with the artwork");
        assert.ok(!fingerprints.has(id), `Duplicate composition at ${file}`);
        fingerprints.add(id);
        assert.ok(css.includes(file.slice("public".length)), `Unreferenced scene ${file}`);
        expected.push(file);
      }
    }
  }

  for (const [name, width, height, limit] of tiles) {
    const file = `${root}/materials/${name}.webp`;
    const bytes = await readFile(file);
    budget(file, bytes.length, limit);
    assert.deepEqual(dimensions(file, bytes), [width, height], file);
    expected.push(file);
  }

  for (const [folder, names] of Object.entries(vectors)) {
    for (const name of names) {
      const file = `${root}/${folder}/${name}.svg`;
      const svg = await readFile(file, "utf8");
      budget(file, Buffer.byteLength(svg), 7);
      assert.match(svg, /^<svg [^>]*viewBox="0 0 [1-9]\d* [1-9]\d*"/, file);
      assert.doesNotMatch(svg, /<(!|script|style|image|foreignObject|animate|set)|\son\w+\s*=/i,
        `${file} must use static vector shapes`);
      assert.doesNotMatch(svg, /(?:href\s*=\s*|url\()(?!"?#)/i, `${file} may only reference internal SVG fragments`);
      const mark = name === "crest-ceremonial" ? "crest" :
        ["standard-navy", "standard-short", "seal-gold"].includes(name) ? "emblem" : undefined;
      if (mark) {
        const official = await readFile(`public/assets/${mark}.svg`, "utf8");
        const paths = [...official.matchAll(/<path [^>]*\bd="([^"]+)"/g)];
        assert.ok(paths.length && paths.every(([_, d]) => svg.includes(`d="${d}"`)), `${file} preserves the ${mark}`);
      }
      expected.push(file);
    }
  }
  assert.deepEqual(actual.sort(), expected.sort(), "No extra exports or masters in the public directory");
  for (const [, url] of css.matchAll(/url\(\s*["']?([^"')\s?]+)/gi)) {
    const official = url === "/assets/crest.svg" || url === "/assets/emblem.svg";
    assert.ok(official || expected.includes("public" + url), `Unknown artwork URL ${url}`);
  }
}
