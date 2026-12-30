# Public prototype contracts

The public landing origin is `https://mytikas.monster`; the account and API origin is `https://app.mytikas.monster`. Pages contains only landing content. Accounts, staff pages and APIs run together on the laptop. Public PostgreSQL uses a separate Compose project and volume. Normal local and seeded demo configurations remain independent.

`/theme.css` is public and sessionless. It returns the stylesheets of the design an admin chose in `site_theme_events`, and an empty stylesheet for the current UI or when the lookup fails. It is sent `private, no-cache`: browsers revalidate it on every page with its ETag, and the CDN neither stores it nor applies its browser cache TTL. Behind Cloudflare a bare `no-cache` on this `.css` URL reached browsers as `max-age=14400`, which would hold a previous design for up to four hours. Designs only restyle the existing markup. The static landing build removes the link, so the landing site keeps its own look.

The identifiers in [src/theme.ts](../src/theme.ts) are `classic`, `marble`, `night`, `warcamp` and `highhall`. With no event the app uses `classic`. Otherwise the highest event ID wins. Admin saves append a row after a transactional role check. [Migration 015](../migrations/015_site_theme_highhall.sql) extends only the identifier check on the table from 012. Each alternative loads `base.css` followed by its own stylesheet. [High Hall](HIGH-HALL.md) selects local artwork by page and viewport. Wave keeps its own game assets, canvas and controls.

The top bar is built in the browser by `rosterNavigation` in `public/roster.js`, from the same `/api/auth/me` answer as before. It only arranges links the account could already open: member pages go into the My Tikas menu, and the server still checks every page and API. The menu's Sign out first reads `/api/auth/me` for a CSRF token, because some pages load `common.js` under a different URL.

Only `/api/availability` permits anonymous, noncredentialed cross-origin reads from the configured landing origin. It must not establish a session. `/api/live` checks the process; `/api/health` checks database/schema readiness. Secure, host-only, HttpOnly, SameSite=Lax session cookies and CSRF checks remain required. Discord review links are configured-origin URLs with an application hash; validated local return paths preserve these through login.

Cloudflare ingress shares the app network namespace and reaches loopback. Public services publish no host ports. Only loopback ingress is trusted in this explicit profile; forwarded client identity is not trusted in local mode. A replacement app requires replacement of the tunnel container.

Use Node 24, Express, TypeScript, plain browser JavaScript and PostgreSQL. Web, migration and worker commands are separate entrypoints in one image. External PostgreSQL supports `DATABASE_TLS=verify-full`, optional `DATABASE_CA_FILE`, `DATABASE_POOL_MAX`, `DATABASE_CONNECT_TIMEOUT_MS`, and `DATABASE_QUERY_TIMEOUT_MS`. URL SSL parameters are rejected to prevent overriding certificate verification.

Migrations are immutable and serialized with an advisory lock. Existing installations with the original checksum-free migration table must compare their applied SQL against the repository before running once with `ADOPT_MIGRATION_CHECKSUMS=1`. Remove that setting afterward. A mismatch aborts the transaction. Never edit an applied migration to repair a mismatch.

The coordinator owns package scripts, CI, migrations reservations and integration. Subsystem tests should have independent entrypoints. Reservation: 003 is worker heartbeat. Feature branches depend on the contract branch and must include tests and tracker IDs. Independent review precedes merging. Only the initial audited empty-repository bootstrap may publish without a PR; all subsequent merges require `ci-required` and resolved conversations, without requiring a second human approver.

Public acceptance requires a real external-network registration, Discord delivery, signed-out review-link login, staff decisions, resubmission history, joining, outage/restart persistence and backup recovery. Record timestamp, browser/device, commit/image digest and redacted evidence. Fixture results are not live acceptance. Coverage is measured separately for backend, browser and Node utilities; 95% is aspirational and never implied by passing tests.

## Activation, email delivery and rosters

Migration 004 adds explicit activation exemptions for pre-existing accounts, a separate verification timestamp, and a session authentication version. A session without a version is version zero. Login stores the version read alongside the password hash, so a concurrent reset cannot make a newly written session valid with an obsolete password. Authenticated requests compare the database version and activation state.

New applications start at `PENDING_EMAIL`. Immutable registration submissions retain their rules acceptance; verification updates status and inserts one uniquely keyed Discord job in the same transaction. Token operations acquire the user row before modifying purpose-specific token records. Reset and email correction follow that lock order. Correction cancels verification and reset tokens. Token digests use SHA-256 over 32 random bytes; links carry tokens in fragments and require a CSRF-protected POST. The browser removes the fragment immediately and keeps the token only in memory.

Email jobs contain AES-256-GCM encrypted recipients, subjects and bodies, using an independent 32-byte `EMAIL_OUTBOX_KEY`. The worker claims leases, retries transient failures with bounded exponential backoff (eight attempts maximum), recovers expired leases, and discards expired/cancelled/delivered/terminal payloads. SMTP delivery is at least once: a crash after SMTP acceptance but before acknowledgement may duplicate an email. The link remains single-use. SMTP certificate validation and TLS are required; raw SMTP logging is disabled. Email and class refresh have independent worker loops. Test transports capture mail without external delivery; demo transport captures only in worker memory and never connects to SMTP.

Roster saves use advisory transaction lock 3, also acquired before membership removal. Permission checks run inside the mutation transaction. A roster revision represents all slots; a conflicting save returns 409. Removal clears assignments and increments every affected revision atomically. Class jobs use fenced leases and recheck membership before applying a result. Only validated identity, US region and PvP ruleset profiles supply class metadata. Class refresh never writes membership or manual overrides.

## Guild transition

Only administrators can read or write `/api/admin/guild-transition`. GET returns
`{showLegacy, allowLegacy, revision, updatedAt}`. POST takes both booleans and the
previous string revision. It uses the usual session, origin and CSRF checks,
rechecks the admin role inside the transaction and returns the saved settings.
A stale revision returns 409. Unchanged settings keep the same revision.

Migration 014 creates `guild_transition_events`. The runtime role can read and
append revisions, each with the acting admin and timestamp. With no events,
both flags are true, the revision is `"0"` and `updatedAt` is null. A database
failure cannot activate the grace period.

* `showLegacy` controls inclusion of Olympus Mytikas in `/api/fighters`. The
  service reads the setting before using the Armory cache and checks again
  before returning a combined page. Each guild has an independent validated
  snapshot, a 15-minute refresh interval and a 30-second failure retry interval.
  Rows with matching character IDs or profile URLs count once, preferring
  Mytikas, before sorting and pagination. The response includes `showLegacy`,
  `partial` for missing snapshots, and `stale` based on the oldest included
  snapshot. No usable snapshot yields HTTP 503. If settings are unavailable
  the directory serves only Mytikas.
* `allowLegacy` controls membership checks for approved applications and
  blacklist scans. A validated US PvP Olympus Mytikas profile yields an
  internal `LEGACY_MATCH`. The transaction resolves it to `MATCH` or
  `GUILD_MISMATCH` under shared advisory lock 5. Settings writes take that
  lock exclusively, so a change made during a network fetch applies when
  the check commits. Existing memberships, manual confirmations, class
  lookups and permissions are independent of these settings.
