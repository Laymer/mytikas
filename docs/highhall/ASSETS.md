# High Hall heraldry, ornament and material library

The artwork in [public/themes/highhall](../../public/themes/highhall/) is exclusive to the application. Load a piece only on a surface that uses it. Keep the [First Light sources](../FIRST-LIGHT.md), Pages allowlist and approved First Light fixtures separate.

Dimensions below are intrinsic pixels. Each transparent SVG has a matching viewBox and can scale without a second file. The byte counts are file sizes before HTTP compression. A sheet of the whole collection would waste bandwidth on individual pages. Use local, root-relative URLs in [the theme stylesheet](../../public/themes/highhall.css), since the browser receives it as `/theme.css`.

## Heraldry

The ceremonial crest mounts the exact [official crest](../../public/assets/crest.svg) in a double-rimmed metal setting, translated by 32 × 36 units. The standards and seal use the [official emblem](../../public/assets/emblem.svg) paths. Preserve the shield, peaks and diamond when changing the outer metalwork. Keep the wordmark in HTML.

| [Heraldry](../../public/themes/highhall/heraldry/) | Size | Bytes | Composition and use |
|---|---:|---:|---|
| `crest-ceremonial.svg` | 160 × 184 | 2,624 | Full crest, raised facets and double rim for prominent guild identity |
| `crest-surround.svg` | 192 × 208 | 1,785 | Same mount with an open center for the existing crest |
| `standard-navy.svg` | 128 × 240 | 1,915 | Hanging navy standard with a sewn hem for tall architectural details |
| `standard-short.svg` | 96 × 144 | 1,568 | Compact pennant for shallower spaces |
| `seal-gold.svg` | 80 × 80 | 1,370 | Struck metal seal with a stippled edge for guild records |
| `summit-engraving.svg` | 320 × 48 | 756 | Faceted mountain chain for long, quiet edges |
| `star-four-point.svg` | 32 × 40 | 258 | Small cut star for headings and dividers |
| `heraldic-corner.svg` | 64 × 64 | 866 | Upper-left engraved cap, mirror at opposing corners |

## Interface ornaments

These original vector drawings share the shield's angles, golden facets and inset dark steel. All references are local SVG fragments. The frames and button surrounds have transparent centers. The slice values below are source units for CSS `border-image-slice`. Set the painted width independently of layout. Scale corner details down on compact screens, keeping the focus outline and existing control geometry intact.

| [Ornaments](../../public/themes/highhall/ornaments/) | Size | Bytes | Composition and use |
|---|---:|---:|---|
| `frame-forged.svg` | 120 × 120 | 1,072 | Steel panel, slice 30 |
| `frame-ceremonial.svg` | 160 × 160 | 1,513 | Gilded introduction frame, slice 40 |
| `frame-recessed.svg` | 72 × 72 | 431 | Inset records and details, slice 18 |
| `corner-crown.svg` | 48 × 48 | 872 | Gilt upper-left cap for ceremonial panels |
| `corner-steel.svg` | 32 × 32 | 625 | Smaller upper-left cap for operational surfaces |
| `divider-star.svg` | 480 × 24 | 497 | Long tapering star divider |
| `divider-ridge.svg` | 640 × 36 | 786 | Layered summit skyline for wide section breaks |
| `divider-fine.svg` | 320 × 8 | 274 | Single diamond inlay for short section breaks |
| `button-gold.svg` | 96 × 64 | 932 | Engraved primary action rim, slice 16 |
| `button-steel.svg` | 96 × 64 | 836 | Steel secondary action rim, slice 16 |
| `nav-marker.svg` | 40 × 12 | 321 | Current navigation item marker |
| `selection-diamond.svg` | 16 × 16 | 214 | Inset selection detail |
| `heading-wings.svg` | 240 × 32 | 562 | Symmetric heading accent |
| `rivet.svg` | 16 × 16 | 646 | Raised fastener for a structural joint |
| `medallion.svg` | 48 × 48 | 682 | Neutral star for record tags |
| `inlay-chevron.svg` | 48 × 16 | 247 | Repeating mountain edge for horizontal bands |

## Materials

The opaque WebP tiles were synthesized offline from periodic noise fields and geometric patterns. The recipes use multiple scales of variation to avoid obvious seams. Use low-opacity decoration around operational surfaces and preserve solid text backgrounds. The CSS controls scale and opacity. The browser has no texture-generation work.

| [Materials](../../public/themes/highhall/materials/) | Size | Bytes | WebP quality | Construction and use |
|---|---:|---:|---:|---|
| `steel-dark.webp` | 256 × 256 | 2,678 | 72 | Fine horizontal brushing over hammered blue steel |
| `gold-brushed.webp` | 256 × 128 | 1,888 | 82 | Directional grain for gold edges and primary actions |
| `gold-aged.webp` | 256 × 256 | 2,646 | 50 | Speckled oxidation for aged metal fittings |
| `granite.webp` | 512 × 512 | 5,884 | 76 | Warped mineral veins for broad stone margins |
| `navy-cloth.webp` | 256 × 256 | 2,674 | 50 | Crossed twill and thread variation for cloth surfaces |
| `embroidery.webp` | 256 × 128 | 2,782 | 26 | Repeated stitched peaks on navy weave for a textile edge |
| `parchment.webp` | 256 × 256 | 2,692 | 61 | Cross-grain fibers and irregular tones for record accents |
| `leather.webp` | 256 × 256 | 2,920 | 36 | Warped cellular relief for workshop or tactical edges |

## Reviewing exports

- Check the crest against the official path data and inspect the emblem at its smallest displayed size.
- Check stretched frames on both wide and compact panels. Keep corners undistorted and the center transparent.
- Tile materials in both directions. Inspect the joins and verify contrast on the rendered surface.
- Inspect keyboard focus and pointer targets with artwork present, with image loading blocked and in forced colors. Decorative layers should never handle input or convey essential state.
- Keep the selected page's extra SVGs within 16 KiB and textures within 12 KiB, counting cold transfers. Inspect real network requests when changing the stylesheet.
