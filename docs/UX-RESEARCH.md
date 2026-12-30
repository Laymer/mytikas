# UX research behind the site designs

The app offers four alternative designs next to the current UI. An administrator picks one
for everyone in **Admin tools · Site design**. This page records the research each design
applies and its limits.

## Method

Sources are restricted to peer-reviewed work in leading venues: *MIS Quarterly*, *Information
Systems Research*, *Journal of the Association for Information Systems*, *International Journal
of Human-Computer Studies*, *Interacting with Computers*, *Behaviour & Information Technology*,
*Ergonomics*, *Motivation and Emotion*, and the ACM CHI and MobileHCI proceedings. Where one
exists, a meta-analysis is preferred over single studies. Each citation was checked against
its publisher or index record. Claims that could not be confirmed were left out.

## What predicts continued use

| Finding | Source | Rule for the designs |
| --- | --- | --- |
| Continuance intention follows satisfaction and perceived usefulness. Satisfaction follows confirmation of expectations. | Bhattacherjee 2001. Evaluated across studies by the meta-analysis of Ambalov 2018. | Make every existing feature easier to reach. Remove nothing, because usefulness carries the most weight. |
| Usefulness correlated with usage more strongly than ease of use did. Ease of use may act through usefulness. | Davis 1989 | A redesign improves effort and appeal, not usefulness. Strict feature parity protects usefulness. |
| Habit weakens the link between intention and continued use. Satisfaction, frequent use, comprehensive use and a stable context build habit. | Limayem, Hirt & Cheung 2007 | Keep page structure, control order and wording identical in every design. Switching designs must not break members' habits. |
| In consumer settings, hedonic motivation and habit add to the prediction of intention and use. Explained variance rose from 56% to 74% for intention and from 40% to 52% for use. | Venkatesh, Thong & Xu 2012 | Use guild artwork for enjoyment, kept to places where it does not cost effort. |
| In four studies, felt autonomy, competence and relatedness predicted enjoyment and future play. Study 4 surveyed an online multiplayer community. Felt competence was related to intuitive controls. | Ryan, Rigby & Przybylski 2006 | Show guild identity (relatedness) and each member's status clearly. Make the main action on each screen obvious (competence). |

## First impressions and appeal

| Finding | Source | Rule for the designs |
| --- | --- | --- |
| Visual appeal is judged within 50 ms, consistently with longer viewing. | Lindgaard et al. 2006 | Give every page header a calm, strong image, so the first glance is good. |
| Perceived aesthetics correlated strongly with perceived usability before and after use. Aesthetics affected post-use perceived usability; actual usability did not. | Tractinsky, Katz & Ikar 2000 | Polish matters for a working tool too, especially for forms and grids. |
| Sites with low visual complexity and high prototypicality were rated most appealing. Complexity registered even at 17 ms. | Tuch et al. 2012 | Use familiar layouts: brand top left, navigation on top, cards. Use one accent colour and more white space. |
| Users rated content as most important. Aesthetics drove the first impression most. Content had the largest effect on intention to revisit or recommend; aesthetics had a small but significant effect. | Thielsch, Blotenberg & Jaron 2014 | Keep art out of the way of content. It stays in header bands and never sits behind form text. |

## Ergonomics

| Finding | Source | Rule for the designs |
| --- | --- | --- |
| Dark text on a light background gave better visual acuity and proofreading for both younger and older adults. | Piepenbrock et al. 2013 | Make one design light (Marble Temple) for reading-heavy work such as rules, applications and reports. |
| Targets of 9.2 mm (discrete taps) and 9.6 mm (serial taps) suffice for one-handed thumb use. | Parhi, Karlson & Bederson 2006 | Give all controls at least 44 CSS px. That is about 7–8 mm on a common 390 px wide phone, so War Camp uses 52–56 px on phones, which is about 9 mm. |
| The area the thumb can reach depends on device size, hand size and grip. | Bergstrom-Lehtovirta & Oulasvirta 2014 | Put phone navigation within thumb reach: War Camp moves it into a bottom bar, where the tabs share its width and the My Tikas menu opens upward. |
| Delays of a few seconds lowered performance, attitudes and intentions to return. Delay interacts with familiarity and site breadth. | Galletta et al. 2004; Galletta et al. 2006 | Use no web fonts, one small stylesheet and vector art of at most 32 KB per image. Keep a familiar structure. |

Contrast and target size also follow the W3C's WCAG 2.2, a standard rather than research.
Text has at least 4.5:1 contrast (3:1 when large), focus is always visible, controls are at
least 44 px, and reduced-motion settings are respected.

## Navigation

All five designs, including the current UI, share one top bar. Visitors see three public tabs:
**The summit**, **Our fighters** and **Your account**. After sign-in the account tab becomes
**My Tikas**, and the member pages move into its menu, with **Sign out** last.

- **Fewer top-level items.** Visual complexity registers within a first glance and lowers
  appeal (Tuch et al. 2012), so the bar keeps to three tabs for everyone.
- **Opening on hover.** The menu follows the W3C WAI-ARIA disclosure navigation pattern: a
  link and a separate arrow button with `aria-expanded`, not an application menu. It meets
  WCAG 2.2 SC 1.4.13, Content on Hover or Focus: it opens after a short rest, stays open while
  the pointer crosses into it, closes about 300 ms after leaving, and Escape dismisses it.
  Touch screens and keyboards use the arrow button.
- **Limit.** Pages inside a menu are less discoverable than visible tabs. The current page is
  marked inside the menu, and My Tikas is highlighted while you are on one of its pages. Public
  addon files no longer have a visitor tab and are shared by their direct link.

## The four alternative designs

All four keep the pages, controls, labels and order of the current UI. A browser test
compares each design with the current UI on every page, including open navigation
and expanded administrative controls.

| Design | Character | Ergonomic emphasis |
| --- | --- | --- |
| Marble Temple | Light stone and bronze, a temple at dawn | Reading comfort: dark-on-light text, readable system fonts, quiet surfaces for forms, rules and reports |
| Summit Night | Deep blue, a moonlit summit under an aurora | Low visual complexity: one cool accent, flat surfaces, a narrower content width, calm heat maps in dense grids |
| War Camp | Ember and crimson, banners and campfires at sunset | Thumb-first phones: bottom navigation bar, targets of about 9 mm, raised primary actions and accent-topped cards |
| First Light — The High Hall | The summit at sunrise, seen through the doors and galleries of the guild hall | Confine paintings to the introduction. Keep records, calendars and decisions on quiet surfaces with system text and distinct focus outlines. |

[High Hall](HIGH-HALL.md) makes one exception to the vector-only artwork guidance.
It loads one responsive local painting per illustrated view. Its largest AVIF budget is
92 KiB on high-density desktops. The compact composition has a 28 KiB AVIF budget.
The extra transfer buys depth and a different setting for each activity. Check loading
and layout shift against Current UI whenever the artwork changes.

Shared improvements:
- On desktop the navigation stays at the top, and the current page is marked. Raid availability is the exception: its pinned save bar takes that place.
- Primary actions are filled and secondary actions are outlined.
- Status tags are shown as pills.
- Inputs are at least 46 px tall.
- Focus outlines are 3 px, in a colour that is not the accent.
- Each page header shows the design's artwork behind its title.

## Limits

- No peer-reviewed study gives a recipe for "maximum retention" from interface components
  alone. The strongest evidence, from IS continuance research, says usefulness and
  satisfaction dominate. Aesthetics strongly shapes first impressions and perceived
  usability, but has only a small direct effect on intention to return.
- Several findings come from other settings: banking, ATMs, mobile internet, games. They
  transfer as direction, not as effect sizes.
- The 9.2 mm finding is physical. How many CSS pixels that is depends on the device.

## Measuring the effect

The app keeps no analytics, and none were added. To compare designs, run each one for whole
guild weeks. Then compare data the app already stores:
- members who saved raid availability per guild week (`raid_agendas`);
- sign-ins (`sessions`);
- application completion (`applications`, `events`).

Record which design was active from `site_theme_events`.

## References

- Ambalov, I. A. (2018). A meta-analysis of IT continuance: An evaluation of the expectation-confirmation model. *Telematics and Informatics*, 35(6), 1561–1571. https://doi.org/10.1016/j.tele.2018.03.016
- Bergstrom-Lehtovirta, J., & Oulasvirta, A. (2014). Modeling the functional area of the thumb on mobile touchscreen surfaces. *Proceedings of CHI 2014*, 1991–2000. https://doi.org/10.1145/2556288.2557354
- Bhattacherjee, A. (2001). Understanding information systems continuance: An expectation-confirmation model. *MIS Quarterly*, 25(3), 351–370. https://doi.org/10.2307/3250921
- Davis, F. D. (1989). Perceived usefulness, perceived ease of use, and user acceptance of information technology. *MIS Quarterly*, 13(3), 319–340. https://doi.org/10.2307/249008
- Galletta, D. F., Henry, R., McCoy, S., & Polak, P. (2004). Web site delays: How tolerant are users? *Journal of the Association for Information Systems*, 5(1), 1–28. https://doi.org/10.17705/1jais.00044
- Galletta, D. F., Henry, R., McCoy, S., & Polak, P. (2006). When the wait isn't so bad: The interacting effects of website delay, familiarity, and breadth. *Information Systems Research*, 17(1), 20–37.
- Limayem, M., Hirt, S. G., & Cheung, C. M. K. (2007). How habit limits the predictive power of intention: The case of information systems continuance. *MIS Quarterly*, 31(4), 705–737. https://doi.org/10.2307/25148817
- Lindgaard, G., Fernandes, G., Dudek, C., & Brown, J. (2006). Attention web designers: You have 50 milliseconds to make a good first impression! *Behaviour & Information Technology*, 25(2), 115–126. https://doi.org/10.1080/01449290500330448
- Parhi, P., Karlson, A. K., & Bederson, B. B. (2006). Target size study for one-handed thumb use on small touchscreen devices. *Proceedings of MobileHCI 2006*, 203–210. https://doi.org/10.1145/1152215.1152260
- Piepenbrock, C., Mayr, S., Mund, I., & Buchner, A. (2013). Positive display polarity is advantageous for both younger and older adults. *Ergonomics*, 56(7), 1116–1124.
- Ryan, R. M., Rigby, C. S., & Przybylski, A. (2006). The motivational pull of video games: A self-determination theory approach. *Motivation and Emotion*, 30(4), 347–363. https://doi.org/10.1007/s11031-006-9051-8
- Thielsch, M. T., Blotenberg, I., & Jaron, R. (2014). User evaluation of websites: From first impression to recommendation. *Interacting with Computers*, 26(1), 89–102. https://doi.org/10.1093/iwc/iwt033
- Tractinsky, N., Katz, A. S., & Ikar, D. (2000). What is beautiful is usable. *Interacting with Computers*, 13(2), 127–145. https://doi.org/10.1016/S0953-5438(00)00031-X
- Tuch, A. N., Presslaber, E. E., Stöcklin, M., Opwis, K., & Bargas-Avila, J. A. (2012). The role of visual complexity and prototypicality regarding first impression of websites: Working towards understanding aesthetic judgments. *International Journal of Human-Computer Studies*, 70(11), 794–811.
- Venkatesh, V., Thong, J. Y. L., & Xu, X. (2012). Consumer acceptance and use of information technology: Extending the unified theory of acceptance and use of technology. *MIS Quarterly*, 36(1), 157–178. https://doi.org/10.2307/41410412
- W3C (2023). *Web Content Accessibility Guidelines (WCAG) 2.2*. W3C Recommendation (a standard, not peer-reviewed research).
