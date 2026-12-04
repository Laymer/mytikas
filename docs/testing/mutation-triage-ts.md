# P18.3 TypeScript mutation decisions

The initial clean TS report had 86 survivors. For each of its 86 replacements, we copied the source tree to a temporary directory, substituted the reported source range and ran the matching `tests/mutation/<module>.test.ts` with `TZ=UTC FC_SEED=1 node --import tsx --test --test-reporter=tap`. The ten deterministic cases caught 70 distinct replacements, including six under subsequently confirmed policies. Each case passed five consecutive runs against the original implementation. The combined runs took 1.586, 1.650, 1.613, 1.670 and 1.572 seconds. `npm run typecheck` passed. These fixed examples require no random seed or shrinking.

IDs below identify the initial full TS report for all five selected modules. Match file, source site and replacement when comparing a focused run that renumbers IDs. This replay measures the effect of the new examples. The full Stryker run also includes the existing unit and integration suites and the compiler checker.

## Measured TypeScript population

The clean owner-confirmed run covered 539 mutants with the same 12 test files for all five selected sources. The final addition for a truncated Armory payload subsequently rejected the sole uncovered mutation in a direct replay. This table records the completed run before that addition. The refreshed full Stryker report supplies its eventual disposition.

| Source | Killed | Survived | Uncovered | Timed out | Compile-rejected |
| --- | ---: | ---: | ---: | ---: | ---: |
| armory.ts | 118 | 1 | 1 | 1 | 27 |
| discord-delay.ts | 6 | 0 | 0 | 0 | 2 |
| raid-calendar.ts | 127 | 10 | 0 | 15 | 37 |
| raid-holidays.ts | 41 | 5 | 0 | 5 | 21 |
| validation.ts | 91 | 1 | 0 | 0 | 30 |
| Total | 383 | 17 | 1 | 21 | 117 |

## Failure demonstrations

| Scenario and oracle | Observed failure with one replacement | Replay seconds |
| --- | --- | ---: |
| Signup limits and text validation (`README.md`, `public/account.js`, `public/common.js`) | Validation 441 ignores the 254-character email ceiling. A 255-character email was accepted. | 0.187 |
| UUID reference syntax (application schema and bounded review references in `tests/landing.mjs`) | Validation 540 removes the final anchor. The reference with a suffix was accepted. | 0.257 |
| Extract a JSON object from the designated Armory script (`README.md` Armory verification) | Armory 7 rejects valid attributes after the script ID. The expected object produced MALFORMED_PROFILE. | 0.264 |
| Malformed profile results (`tests/run.ts` structured-data refusals) | Armory 96 bypasses the valid-name type check. A null name produced CHARACTER_MISMATCH instead of MALFORMED_PROFILE. For the initially uncovered Armory 84, a truncated object returned UNAVAILABLE instead of MALFORMED_PROFILE. | 0.275 / 0.493 |
| Civil Wednesday and named zones (`tests/raid-calendar.ts`) | Calendar 173 treats a hyphen anywhere in a zone name as a numeric offset. America/Port-au-Prince raised RangeError. | 0.203 |
| Full attendance then earlier starts (`docs/USER-MANUAL.md`, Plan a raid week) | Calendar 271 uses player insertion order for half-hours. Unordered valid selections returned zero of three expected raid windows. | 0.228 |
| Public holiday membership and civil bounds (`docs/RAID-HOLIDAYS.md`, country-level date-holidays 3.40.0 records) | Holidays 405 excludes Wednesday itself. Errol Barrow Day, Wednesday 21 January 2026 in Barbados, disappeared. | 0.476 |
| Historical suggestions (owner confirmation at P18.3) | Calendar 262 returned no window after week-end. Calendar 264 returned no window at the exact end instant. Both expected the original two-hour Wednesday window. | 0.185 / 0.202 |
| Stable display order (owner confirmation at P18.3) | Holidays 418 moved St. Stephen’s Day ahead of Christmas Day in the December 26 summary. Holidays 423 started the Christmas Day country list with Belarus in source traversal order. | 0.865 / 0.878 |
| Five country-years per supported jurisdiction with oldest-inserted eviction (owner confirmation at P18.3) | After loading interleaved year cohorts, revisiting 2036 must fetch all 92 countries. Disabling eviction (382) caused zero provider calls. Allowing one extra entry (383) caused 91. | 0.844 / 0.900 |

## Survivor ledger

Equivalence here describes observable results for the stated domain. Revisit provider-dependent conclusions on dependency updates.

| Module and IDs | Source change | Disposition and witness |
| --- | --- | --- |
| raid-calendar 167, 168, 169 | Drop or weaken the zone type/empty guard | Equivalent for supported callers. `resolveWeek` in raid-availability.ts rejects missing/non-string zones before calling the calendar. The typed direct function requires a string, and Intl independently rejects the empty string with RangeError. A JS caller bypassing the boundary with an undefined zone may instead use its process default. |
| raid-calendar 225, 226 | Remove or weaken format/finite checks | Equivalent at the raid API boundary. Malformed strings either cannot be converted to an ISO date (RangeError) or fail the exact ISO round trip; `resolveWeek` maps RangeError to the same 400. Direct RangeError wording for malformed dates can differ. |
| raid-calendar 228, 229 | Remove one anchor in the four-digit civil-date shape | Equivalent in the supported four-digit civil-year domain. Exact ISO date equality still rejects additional leading or trailing characters, and the Wednesday check still applies. |
| raid-calendar 277 | Permit one extra iteration in the outer availability loop | Equivalent for the input set of finite slot times. Reading beyond the end produces undefined; arithmetic gives NaN and the inner index loop performs zero writes. |
| raid-calendar 284, 285 | Drop or relax the bounds check when merging adjacent instants | Equivalent. At index length, undefined compared with the finite end of a block is false; the loop stops before adding a nonexistent instant. |
| validation 488 | Replace the empty fallback for a non-string name with the literal `Stryker was here!` | Equivalent. Both fallbacks fail the two-word Unicode-letter name grammar and produce the same 400 refusal before returning application input. This site was uncovered in the initial population and exercised by the added null-name case. |
| armory 42 | Scan one character after the end of the script | Equivalent. Valid JSON returns immediately at its matching brace. For a truncated object, the extra undefined value can neither match a brace nor cause a return, and parsing still refuses the input. |
| raid-holidays 370 | Clear the provider's allowed-type list | Equivalent for output in this pinned provider: the subsequent explicit public-type filter still selects only public records. |
| raid-holidays 372, 374 | Remove or always pass the second public-type filter | Equivalent with date-holidays 3.40.0 configured with types public. The public/observance witness separately verifies Canadian and Irish St. Patrick's Day membership. |
| raid-holidays 389 | Include time suffix in the last-day upper bound | Equivalent for ISO civil-date keys. The last-day key is a prefix of its midnight timestamp, and the next day sorts after both. The first four characters still select the same end year. |
| raid-holidays 395 | Remove the missing-country guard | Equivalent for the pinned provider and enumerated jurisdictions. Every supported country code has a country entry, as documented in RAID-HOLIDAYS.md. |
