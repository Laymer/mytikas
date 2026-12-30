# First Light — The High Hall

The [summit](FIRST-LIGHT.md) introduces the four companions. Inside the application the viewer walks through the gates, into the guild's hall and on to its working rooms. The paintings share an eastern light source, deep blue distance, warm stone, oak, steel and navy cloth. The shield and peak silhouette come from the existing guild marks. The companions remain in the approved homepage painting. A figure in every room would compete with members' names and the work in front of them.

## Selection and delivery

- An administrator can [select the design](USER-MANUAL.md) in Admin tools. The wire value is `highhall`. There is no per-user setting. [Migration 015](PRODUCTION-ROLLOUT.md#first-light--the-high-hall-migration-015) leaves the selected design and all earlier events intact.
- [The theme handler](../src/theme.ts) returns the shared foundation and [highhall.css](../public/themes/highhall.css) in that order. Its existing private revalidation, ETags, classic default and empty CSS fallback apply. Use root-relative URLs because the browser receives this CSS at `/theme.css`.
- [The admin module](../public/admin.js) exposes the option and marks review buttons with their existing decision key. The available decisions vary with status and permissions, so order is an unreliable styling hook. The versioned module URL on [admin.html](../public/admin.html) lets previously cached pages fetch the updated module on reload.
- The theme uses native CSS, existing page structure and local assets. Portal introductions select their scene using the visible account state, existing IDs, page classes or script path. Keep the corresponding browser checks when renaming these hooks. The account waits for the sign-in form or the signed-in toolbar to avoid a second download. Signing in or out changes the scene.
- The separate Pages build omits the theme link. Keep its file allowlist, approved visual reference, companion art and standalone repository independent of this design.

## Surface guide

| Surface | Scene stem | Treatment |
|---|---|---|
| Application homepage | Existing First Light picture | Retain responsive summit compositions. Frame the header, archive, recruitment crest and footer. |
| Signed-out account, signup and rules | `ceremonial-gates` | Open oak doors, inset cloth, short embroidered standard and gold submit buttons. The rules have a separate recessed reading surface. |
| Member Home, Discord and application status | `high-hall` | Sunlit nave, engraved mountain line and guild seal. Put decisions, revisions and notices on solid panels. |
| Verification, correction and password recovery | `dawn-peaks` | A distant pass and a quiet sky. Keep instructions, error messages and the active form together. |
| Our fighters | `champions-balcony` | A gallery overlooking the valley. Keep class accents on names, a metal corner on each link, and clear pagination, retry and stale states. |
| Raid Roster | `war-table` | A campaign map and small metal markers. Preserve five columns, role text and colour, empty cells, local scrolling and the assignment dialog. The admin editor shares this cell treatment. |
| Raid availability | `strategist-ridges` | The armillary instrument and mountain silhouettes end above the calendar. Show ranks, selection, mixed hours, draft flags, hover and drag previews in the existing grids. |
| Application review and administration | `council-chamber` | Light on the eastern windows. Distinguish the queue, selected record, nested disclosures, guild transition, design, roles, rules and roster controls. Approval and joining use gold. Rejection and removal use red. |
| Addon files, publication and releases | `guild-armoury` | A closed helm and workshop tools. Subtle leather on the publishing panel, clear visibility labels, monospaced hashes and the existing checksum checkmark. |
| Blacklist | `watchtower` | Distant fortifications, compact search, sober table header and prominent correction actions. Keep report details and bot status readable. |
| Mytikas Wave | No scene | Restore Classic metrics and game paints affected by the shared theme. Protect the lobby, HUD, canvas, touch controls and short landscape rules. |

The [asset register](highhall/ASSETS.md) covers the vector and material library. Some reusable pieces are held in reserve. The stylesheet requests only the pieces it uses. Keep decorative boxes out of hit testing. Preserve native selects, checkboxes, file controls and disclosure arrows. The book stack is reserved for headings and ceremonial text. The system UI stack carries controls, records, times and small labels.

Use ivory on blue steel for routine text, pale gold for hierarchy, amber for warnings, mint for success, salmon for danger and cold blue for focus. Retain the existing class hues and blue, green and red role meanings. The darkest overlap cells meet the target. Low levels need dark ink. Check the first digit of ranked windows separately. Keep the agenda's sticky controls and internal scroll areas. Focus scrolling makes room for them and the frozen labels. Reduced motion removes transitions. Forced colours suppress optional decoration while retaining checks, selection and outlines.

## Environment exports and budgets

The [local scenes](../public/themes/highhall/scenes/) have opaque AVIF and WebP exports. Each name is `<stem>-<profile>-<first eight hex digits of SHA-256>.<format>`. Change the URL whenever an export changes. The ordering below is the effective selection for a fixed viewport with typed image-set support.

| Profile | Selection | Dimensions | AVIF / WebP limit, KiB | Actual largest AVIF / WebP, bytes |
|---|---|---|---|---|
| m | Through 600 CSS px | 640 × 240 | 28 / 40 | 14,113 / 24,714 |
| t | 601–1024 CSS px | 960 × 320 | 48 / 68 | 27,742 / 50,822 |
| d | Other desktop and ultrawide | 1440 × 480 | 72 / 98 | 56,174 / 95,728 |
| u | At least 1280 CSS px and 1.5 dppx | 1920 × 560 | 92 / 128 | 78,946 / 122,614 |

The content width is capped. A 3840 px screen at 1× still uses the desktop painting. Browsers without typed image-set use the tablet WebP. Background layers reserve no extra height. If an image fails, the same heading and text remain on the dark surface.

The eighteen source paintings were generated as separate long compositions and compact vignettes. Keep the lossless masters outside the public tree. Retain a calm shadowed left side and place the focus in the right third. Use a closer viewpoint for the mobile version, leaving room below the focal point for wrapped copy. Avoid lettering, invented insignia, faces and painted interface elements. Check a phone crop before exporting. Use the compact master for m and the panorama for t, d and u. These derivatives used Sharp offline, cover resizing aligned right, AVIF quality starting at 51 and WebP at 78, effort 4. Lower quality in steps of five if necessary and inspect the result at actual size. Never add an image encoder to the runtime to serve these files.

Keep the new stylesheet under 40 KiB raw and the combined theme under 12 KiB gzip. Allow 16 KiB for selected SVGs and 12 KiB for materials on any one view. Including compressed CSS, the maximum incremental body budgets for a single illustrated view are 80, 108, 138 and 168 KiB for m, t, d and u respectively, using the larger format limits. The homepage and Wave have no extra scene and a 40 KiB ceiling. The uncompressed local lab includes the rest of the application and response overhead. Keep synthetic signup, review and agenda cold loads under 160, 175 and 245 KiB on mobile, and 210, 220 and 275 KiB on standard desktop. Review any increase in these budgets against Current UI.

## Verification

Run the repository's [normal suites and integrity procedure](TESTING.md). Use a disposable checkout for landing builds if a previous local distribution needs to stay intact.

- `npm test` exercises the asset register, all 25 design pairs, cache validators, authorization, fallback and restart. `npm run test:database` verifies the constraint upgrade against empty and populated histories, including identity gaps. Run the runtime-role suite for append-only enforcement.
- Run `BROWSER=chromium HIGHHALL_GALLERY=1 npm run test:browser` for the synthetic gallery under `test-results/highhall/`. Use one engine per output directory. Repeat the browser and roster-browser suites with Chromium, Firefox and WebKit. Only the normal Chromium coverage runs need `FRONTEND_COVERAGE=1`. Retain the separate backend, utility and frontend coverage checks.
- [The theme matrix](../tests/theme-browser.ts) checks controls, paths, form attributes, responsive overflow and solid text contrast against Current UI. [High Hall checks](../tests/highhall-visual.ts) sample the actual composited backgrounds with the introduction text hidden, exercise draft interactions, cache changes and missing art, and compare the Wave lobby and practice geometry with Classic. Run `node --import tsx tests/racing-browser.mjs` for multiplayer driving.
- Review gallery screenshots against First Light and the four originals at 390 and 1280 px. Check High Hall at 320, 430, 768, 1024, 1440, 1920, 2560, 3440 and 3840 px as well. Check high density, 200% zoom, keyboard travel under sticky controls, forced colours and reduced motion. Verify long names, narrow menus, expanded tools, pending and failed requests, alerts and action clarity. Inspect actual painted textures and rank numerals. Review generated screenshots independently. Keep them out of the landing fixtures.
- Run the landing, landing-browser, visual and two-host checks. Compare clean static outputs from the original application, candidate and standalone landing checkout with the same APP_ORIGIN. The files should be identical.
- Run `node --import tsx tests/highhall-performance.mjs` for five paired cold loads per page and profile in Chromium. It writes `test-results/highhall/lab.json`. Inspect the medians and outliers. Target LCP at most 2.5 seconds and CLS at most 0.1. The longest observed event is a diagnostic for input delay and rendering work. Only field data can establish the 200 ms INP target for real users. The app adds no analytics.

## Local comparison, 30 December 2026

Chromium 159.0.8154.6 used synthetic PostgreSQL data and a new browser context per load. The order alternated between designs. The 390 × 844 phone used DPR 2, 4 Mbit/s down, 2 Mbit/s up, 80 ms latency and a 2× CPU slowdown. The 1440 × 900 desktop used DPR 1 and unthrottled loopback. Values are five-run medians for Current UI → High Hall. Bytes include the uncompressed local page, resources, initial API responses and browser estimates for headers before interaction.

| Profile and view | LCP ms | CLS | Longest sampled event ms | Bytes |
|---|---:|---:|---:|---:|
| Phone, signup | 392 → 844 | 0 → 0 | 16 → 16 | 64,568 → 138,001 |
| Phone, review | 408 → 556 | .01911 → .00201 | 16 → 16 | 80,388 → 149,205 |
| Phone, agenda | 420 → 684 | .14003 → .00020 | 32 → 32 | 153,075 → 218,820 |
| Desktop, signup | 52 → 112 | .06298 → 0 | 16 → 16 | 64,568 → 185,565 |
| Desktop, review | 56 → 76 | .02626 → .03015 | 16 → 24 | 80,388 → 185,853 |
| Desktop, agenda | 56 → 80 | .19721 → .00042 | 24 → 24 | 153,075 → 247,483 |

The largest LCP increase was 452 ms on phone signup. Waiting for the signed-out form before fetching the gates costs time but avoids sending it to signed-in visitors. The agenda reserves the height of the timeline while loading, reducing visible movement. Across 30 High Hall loads the worst LCP was 852 ms, CLS was .04776 or less and the longest recorded input event lasted 40 ms. The interactions were typing in the login field, opening administrative disclosures and toggling a slot twice. Treat these figures as a reproducible local reference, subject to machine load. Physical devices, production traffic, real accounts and external services were outside this measurement.
