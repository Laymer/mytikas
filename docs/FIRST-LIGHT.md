# The First Light of Mytikas

## Public release contract

The apex site is built by [mytikas.monster](https://github.com/Mytikas-Monster/mytikas.monster). The application and its themed homepage belong to [mytikas](https://github.com/Mytikas-Monster/mytikas). Keep the landing HTML, CSS, script, artwork exports, build allowlist and tests together in paired changes. The application adds a theme link that its static build removes. With the same APP_ORIGIN, run `npm run build:landing` in both checkouts and compare the two landing-dist trees recursively. Only the static artifact belongs on Pages.

The four figures are interpretations of the 29 December 2026 US PvP Armory renders for Vaelik Deathtorque, Laymer Migii, Montgomery Blessington and Parsley Thedruid. Preserve helmets where faces are concealed. Keep desktop, wide, square and portrait art separately composed. Use a single eager picture with intrinsic sizes, local AVIF and WebP, real HTML headings and controls, and an independent 1200 × 630 social export. Keep the larger production masters outside the public directory. Use system serif and sans-serif stacks without remote font requests.

Keep all four characters and the standard clear of the main text at their intended sizes. The small-screen reading order is title, actions, illustration. The header may wrap without dropping links. Retain the ascent, chronicle, recruitment and return anchors, the readable static chronicle, cross-host links, unauthenticated availability check and manual retry. History in the archive and content script retains references to Olympus. Do not copy those into current guild promotion. The old summit PNG is unused and excluded from Pages.

## Reviewing the layout change

The new shield, navigation, typography and art necessarily replace the former summit.png reference. The reference under tests/fixtures/first-light contains the reviewed built HTML and CSS plus hashes for the visual inputs. tests/visual.ts pins its manifest, checks image bytes and compares exact rendered header and hero pixels in the same browser, including the real Fighters link. Compare phone, compact, tablet and desktop views. Never generate this reference from the candidate during CI. Preserve application smoke checks. Review any future reference change separately alongside the previous and proposed screenshots.

Landing tests must catch missing or duplicate build hooks, unintended exports, script or CSP regressions, missing assets and the wrong responsive image family. Check root and project paths, no-script reading, focus, reduced motion, fallback and all availability states. Measure performance separately from functional tests. Browser emulation and automated accessibility scores cannot establish field responsiveness or complete assistive technology conformance.

## Application contract

All five selectable themes retain their individual layout and palette. [First Light — The High Hall](HIGH-HALL.md) uses application-only illustrations and the existing shield. Keep its assets outside the Pages allowlist and the approved landing reference.

Preserve game colours, existing forms, class displays, admin roles, historical records, integration slugs, Discord IDs and add-on archive names and paths. Keep the OlympusMytikas repository link and file names until the add-on itself is renamed by its owner. The public directory explicitly explains temporary inclusion of both guilds while enabled. The admin panel names both guilds to make the two choices unambiguous.

The [transition contract](USER-MANUAL.md#manage-the-guild-transition) is the only extension to guild policy. Test each switch independently, duplicate transfers, source outages, revision conflicts, changes during a remote lookup, CSRF, demotion, runtime grants and non-admin denial. Use synthetic data for every captured state. Follow the [014 rollout and rollback instructions](PRODUCTION-ROLLOUT.md) before enabling the matched web and worker release. The grace period has no timer.
