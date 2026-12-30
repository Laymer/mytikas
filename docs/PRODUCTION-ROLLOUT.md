# Production rollout and acceptance

## Current gate — 9 November 2026

The discovery supplied for this rollout records healthy pre-004 web/worker, migrations 001–003 with matching checksums, two administrators, one application, and prototype rules. Public HTTPS, apex/www Pages and the application tunnel are already cut over to this repository. Those observations supersede older pending-DNS, missing-Docker and missing-admin statements. They are not a fresh deployment attestation. Recheck immediately before interruption.

PR #12 implements activation, recovery and rosters. Its earlier head `433d3e5a21237dbdefbcc97726e849cd23676328` passed [PR CI](https://github.com/Laymer/mytikas/actions/runs/42654880801) and [push CI](https://github.com/Laymer/mytikas/actions/runs/42654868302). Hardening changes require their own complete CI. No production migration, mail delivery or live acceptance is claimed here.

The operator has not yet established the maintenance window, recovery custodian, encrypted off-host backup destination, private Proton token/sender setup, reviewed rules/webhook or approved live test identities. Keep production running until these are ready. Do not bootstrap administrators again. Confirm existing administrator access privately.

## Operator-controlled recovery mailboxes

Migration 008 adds an optional private recovery address on an account. Sign-in and email verification continue to use the account email. With a recovery address set, password-reset links and password-change confirmations go to that mailbox. Accounts with an empty recovery address use their account email for both messages.

Only a trusted database operator can assign the recovery address. Use a normalized address under the recipient's control. When changing an existing account, lock its user row, cancel outstanding RESET tokens and their pending email jobs, and assign the address in the same transaction. Reapply the release's runtime grants after migration. Those grants allow the application to read the destination and reserve writes to that field for the operator.

## Candidate and protected configuration

Set optional `MYTIKAS_IMAGE=ghcr.io/mytikas-monster/mytikas@sha256:<64 lowercase hex digits>` in the mode-0600 public environment file. Existing installations and backups can also use immutable digests under `ghcr.io/laymer/mytikas`. A tag is rejected. Migration, web and worker use that digest. An empty selection retains local builds. Managed machine imports continue using archived image IDs.

`node scripts/public.mjs doctor` and `up` resolve Compose privately, validate mail settings and matching candidate services, build/pull before interruption, validate the candidate and inspect the existing database volume. After confirming the retained volume and container mount, `up` starts only PostgreSQL with `--no-deps --no-recreate` if necessary, then performs a read-only schema/checksum check. Ordinary `up` refuses pending/mismatched migrations before stopping ingress: use the staged procedure below. Legacy managed archives use their existing config/schema exports for read-only probes; they do not require new mail settings or an entrypoint absent from their archived image. `doctor --smtp` requires a current candidate. Never recreate an absent production volume as an empty database.

`node scripts/public.mjs doctor --smtp` verifies the candidate transport connection, certificate, TLS and authentication without sending a message. Transport uses required STARTTLS (implicit TLS on 465), certificate validation, TLS 1.2 minimum, bounded timeouts and disabled debug logging. Docker/preflight errors are redacted; successful authentication is not inbox delivery evidence. Missing keys are reported, never generated over existing configuration.

Set Proton host `smtp.protonmail.ch`, port `587`, user and sender `mytikas@mytikas.monster`. Use a dedicated SMTP token, not the account password. Read the current [Proton SMTP instructions](https://proton.me/support/smtp-submission) and confirm sender/domain readiness in the account panel. Supply credentials with a private editor/secret manager, never chat, command arguments or published logs. Generate an independent random 32-byte hexadecimal outbox key only after confirming no existing key/encrypted queue must be preserved. Keep original database/session/tunnel secrets. Keep encrypted off-host copies of configuration/key and tunnel token separately from the database dump.

Machine export compares captured Compose-resolved values with running web/worker values. Generated deployments keep secrets in a mode-0600 Compose file with literal dollars escaped; their env file contains host IDs only. Protect both files. Archive format 1 and older archives without mail/image metadata remain supported. Do not copy generated Compose strings back through an extra dotenv parser.

## Mail DNS preparation

Privately export the whole current zone with record identities and TTLs. Confirm Proton domain verification and sender activation before changing records. Prepare and review exactly this delta against the [Proton domain panel](https://proton.me/support/custom-domain-cloudflare): remove five obsolete registrar-forwarding MX records and the registrar SPF policy; retain Proton MX priorities, three DKIM selectors, DMARC, Proton and GitHub verification, Pages addresses, application CNAME and nameservers. Retain exactly one apex SPF policy: `v=spf1 include:_spf.protonmail.ch ~all`. Verify authoritative and public resolver answers after the scoped change. Mixed MX and two SPF policies are an open gate, not a completed mail setup. DNS changes await account-side confirmation.

## Publish the tested candidate

Recheck PR head/base, reviews, unresolved conversations and branch protection. Require full final-head CI and independent review. Preserve strict current `ci-required`, resolved conversations and administrator enforcement; do not lower security/coverage gates. Merge through protection, wait for the resulting main SHA's full CI/publication, and select its recorded registry digest. Publication must load the tested archive without rebuilding. Preserve source/run URLs, digest, scan/SBOM, coverage, migration checksums and launcher provenance before artifacts expire. Review unfixed image findings even when the fixable HIGH/CRITICAL gate passes.

## Scheduled upgrade

Use the helper's sanitized environment for all Compose commands below: remove ambient `DOCKER_HOST`, `DOCKER_CONTEXT`, `COMPOSE_*`, `POSTGRES_*`, `DATABASE_*`, `RUNTIME_DATABASE_*`, `SESSION_*`, `SMTP_*`, `EMAIL_*`, `PUBLIC_*`, `DISCORD_*`, `MYTIKAS_*`, `APP_ORIGIN`, `DEPLOYMENT_PROFILE`, and `INGRESS_MODE`. For the ordinary deployment, `DC` denotes `docker compose --project-name mytikas-public --env-file .env.public -f compose.public.yaml`. Re-resolve any managed-machine pointer first. Do not run unsanitized commands against production.

1. With service available, record old app/worker IDs, database image/volume, migration checksums and aggregate account/application counts. Save the **exact old image**, old grants and configuration privately. Its source is unknown unless independently established; a similarly named registry image is not a substitute. Pull/inspect the candidate and perform no-send SMTP preflight. Check disk space, PostgreSQL 18 restore tooling, isolated capacity, off-host backup access, secret recovery, reviewed rules/webhook, tester and maintenance window.
2. Stop ingress with `DC stop tunnel`, then `DC stop --timeout 45 app worker`. Verify clean exits and no active application transaction. PostgreSQL stays running. A separate-network tester confirms Pages remains available and shows unavailable/unknown application status.
3. Run `node scripts/public.mjs backup backups/<UTC>-pre004.dump`. Verify mode 0600, archive integrity/checksum and encrypted off-host copy. Restore to an isolated fresh target, with no public tunnel or externally sending worker. Compare data/sequence fingerprints, checksums, grants, accounts/history and sessions. An archive listing alone is insufficient. Do not migrate until the actual production snapshot and exact old runtime/secrets are demonstrably recoverable.
4. With traffic and writers still stopped, run `DC run --rm --no-deps migrate`, then `DC run --rm --no-deps runtime-grants`, then `DC up -d --no-deps --no-build --wait --wait-timeout 180 app worker`. Migration uses owner credentials; runtime remains non-owner. Verify 001–004 checksums/grants, existing account exemptions with null verification timestamps, unchanged roles/history and version-zero session compatibility. Verify 10/20/40 roster seeds/distributions, identical runtime image IDs/effective settings, internal readiness and process-specific heartbeat.
5. Recreate the namespace consumer last: `DC up -d --no-deps --force-recreate tunnel`. Verify public HTTPS, no-store APIs, host-only Secure/HttpOnly/SameSite cookies, administrator access and controlled acceptance. Publish reviewed rules and private webhook before controlled registration. Do not advertise recruitment until core acceptance passes.

## Failure and rollback

Before migration commits, establish the actual schema; resume the old runtime only if unchanged. After 004 commits, image-only rollback to pre-004 is unsupported. Leave ingress/writers stopped if interrupted or schema/image/secrets are uncertain. Save the failed upgraded state privately. Restore the verified pre-upgrade snapshot using the exact old image, old grants and original secrets; validate a fresh restore first. Destructive replacement requires `node scripts/restore.mjs <archive> --public --database mytikas_public --replace` and the recovery custodian's accepted data-loss boundary; consult `node scripts/restore.mjs --help` for connection routing. Never accidentally run new migration/grant dependencies while restoring the old runtime. Recreate the old tunnel only after old-schema readiness and account/session checks pass.

Snapshot rollback reverses **all** writes after the recovery point, including registrations, passwords/sessions, reviews and rosters. It cannot undo external email/Discord delivery. Reconcile reversed security changes explicitly. Prefer a forward fix after accepting new writes unless recovery requires rollback.

Recover a missing outbox key before replacing it. If irretrievably lost, a reviewed incident procedure must invalidate affected links and cancel unreadable pending jobs before deliberate replacement. Terminal failures discard payloads; request replacement links after repair instead of blindly requeueing failed jobs.

## Mail diagnostics

Worker failure events contain only event name, job ID, attempt, retry/terminal outcome and an allowlisted category (`payload`, `authentication`, `tls`, `timeout`, `connection`, `smtp_permanent`, `smtp_temporary`, `internal`). Never log raw transport errors, addresses, bodies, ciphertext, links, tokens or credentials. Use owner/private SQL access for aggregate monitoring:

```sql
SELECT status, count(*) AS jobs, max(attempts) AS max_attempts,
       sum(attempts) AS total_attempts
FROM email_jobs GROUP BY status;
SELECT count(*) AS pending,
       now()-min(created_at) AS oldest_pending_age,
       count(*) FILTER (WHERE lease_until < now()) AS expired_leases
FROM email_jobs WHERE status='PENDING';
```

Also inspect Discord backlog/failures, lease ages, readiness and heartbeat age. A healthy heartbeat is not mail delivery evidence. Job creation is exactly once under the relevant transaction; external delivery is retry-based and may duplicate after ambiguous acknowledgements.

## Controlled acceptance and release closeout

Use approved dedicated accounts/recipients and real characters. Respect 60-second address cooldown, five requests/address/hour and twenty/IP/hour. Do not delete immutable test history. Record UTC time, source SHA/digest, schema/checksums, browser/device/network, expected/observed result and redacted evidence per case.

- Verify pending signup stays unauthenticated and outside staff list/detail; original application/rules remain immutable. Confirm actual inbox/spam receipt, sender and authenticated headers, single-use verification, one Discord job, replay and wrong-purpose rejection.
- Test credential-protected resend/correction, old-link cancellation, preserved application, password-reset/change receipt, old-password/session rejection, and unverified reset remaining unverified. Exercise natural 24-hour verification and 30-minute reset expiry without changing production clocks/timestamps; acceptance spans at least 24 hours.
- Confirm private Discord destination, no email/secrets/mentions, staff deep-link login and correct review target; healthy notification within 30 seconds of verification. Exercise approval/rejection/reopening/resubmission and original rules history.
- Use real matching armory identity/region/ruleset for joining and class retrieval; record manual joining separately. Test all roster access roles, including removed members, member moderators read-only and administrators without membership. Assign/clear all sizes, reject duplicates, preserve stale drafts and drafts across class refresh, preserve class overrides and test “Use armory class”. Remove a member assigned across all rosters; access ends, every slot clears, restoration leaves slots empty and administrator role is unchanged.
- Verify keyboard-only dialog/focus and actual-device horizontal scrolling. Use a genuinely separate network without VPN for HTTPS/session behavior, outage/Pages status, restart persistence, same-digest recreation/tunnel recovery and the actual-backup restore drill. Same-host automation is insufficient. Induce transport failures/races only in isolated fixtures.

After evidence and operator signoff, make a separate closeout PR recording actual outcomes and open failures. Validate the old Pages fallback at its project URL where necessary without transferring the live domain to satisfy a stale row. Only then disable the old publishing workflow and add its notice; retain repository/history. Create an annotated accepted-release tag (for example unused `v1.0.0`) on the **deployed and accepted source SHA**, recording any separate docs commit, digest, migrations, CI and recovery point. Managed cloud hosting, actual Intel Mac handoff, alternate characters, more rosters and scheduling remain deferred.

## Member Home and Discord moderation

Keep the existing session secret, email encryption key and application webhook. Store the following additional settings in the active deployment's private configuration. Machine transfers include them with the private configuration and the database dump. The dump includes release ZIPs, moderation records, warning delivery state, linked accounts and sessions.

| Process | Setting | Value |
| --- | --- | --- |
| Worker | ADDON_RELEASE_TOKEN | Fine-grained GitHub credential with Contents read access to the private Mytikas-Monster/OlympusMytikas repository |
| Web and worker | DISCORD_GUILD_ID, DISCORD_BOT_TOKEN | Numeric guild ID and token for the guild-installed Discord bot |
| Worker | DISCORD_BLACKLIST_CHANNEL_ID | Numeric ID copied from the reporting channel with Discord Developer Mode enabled |
| Web | DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET | OAuth application credentials |
| Web | DISCORD_INVITE_URL | Guild invitation URL |

### Install the reporting bot

1. In the Discord Developer Portal, select the configured application by its client ID. Its external display name may still be **Olympus Mytikas**. For a new installation, use a dedicated application. Under **Bot**, turn on **Message Content Intent**. Under **OAuth2**, register `https://app.mytikas.monster/api/discord/callback`. Store the bot token and OAuth client credentials in the protected integration configuration. [Discord application settings](https://discord.com/developers/applications)
2. Enable **Guild Install**, select the `bot` scope under its default install settings, and copy the install link. A guild owner or a member with **Manage Server** opens that link and selects the guild. Member Home links individual Discord identities separately with the `identify` scope. [Discord installation contexts](https://docs.discord.com/developers/resources/application#installation-context)
3. In **Edit Channel → Permissions** for the reporting channel, add the bot or its role and grant **View Channel**, **Read Message History** and **Send Messages**. Set the numeric guild and channel IDs in the protected configuration. Use the designated test channel and a separate database for the delivery rehearsal. [Discord channel permissions](https://docs.discord.com/developers/topics/permissions)
4. Run the historical preview described below. It verifies the bot's Message Content access, channel identity and effective member permissions using read-only Discord API calls. This matters because Discord can return empty text when content access is disabled and an empty history when the bot lacks Read Message History. Confirm that counts include known reports before enabling the worker. [Discord message resource](https://docs.discord.com/developers/resources/message#get-channel-messages) · [Computed member permissions](https://docs.discord.com/developers/resources/channel#get-channel-member-permissions)

The worker checks read access before importing each page. A committed page advances the per-channel checkpoint. After downtime the worker resumes there. Nightly checks use the last elapsed 03:00 Europe/Budapest boundary. The warning lane also checks Send Messages in the pinned channel.

Use the deployment procedure above to verify the backup and stage the pinned image, with membership writes paused and the worker stopped. Apply migrations and runtime grants. With the new image and protected worker configuration, run `node dist/blacklist-preview.js` as a one-shot worker command. This reads history and prints counts. Rehearse warnings in the designated test channel against a separate rehearsal database before using the production channel. Start the production worker and confirm its checkpoint has reached the preview's last message before reopening membership decisions. Review the Blacklist dashboard and worker health. On Member Home verify Discord linking with a consenting member and compare both downloaded ZIP hashes with their release assets. Verify a signed-out download is refused. After the next nightly run check timestamps, observed membership and delivery state for each active report.

During a moderation backfill, set `MEMBERSHIP_DECISIONS_PAUSED=1` on the web and worker services to pause staff decisions and membership checks. Set `ADDON_DOWNLOADS_PAUSED=0` on the web service to let verified and legacy-exempt members download releases during the backfill. Active blacklist reports block private downloads immediately. Set the download flag to `1` to suspend downloads independently. Older deployments that omit the download flag retain their original behavior and follow the membership pause.

Recreate the affected services and recreate the tunnel last because it shares the web service's network namespace. Check `membershipDecisionsPaused`, `addonDownloadsPaused` and the signed-in account's `canDownloadAddon` on `/api/auth/me`. Registration, email verification, revisions, review history and moderation imports remain available. Restore membership decisions by setting their flag to `0` after the reviewed import has caught up.

### Publish addon files and submit an addon release

Sign in as a website administrator, open **Mytikas Addon** from the **My Tikas** menu and use its **Publish** sidebar.

- Choose **Addon files** to upload a single file of any type, several files, or a folder. Choose **Private** for eligible members or **Public** for anyone with the link. Private is selected initially. The limit is 128 files and 8,000,000 bytes total. A single file downloads in its original format. Folders and multi-file selections download together as a ZIP.
- Choose **Addon release**, select the installable ZIP containing the `OlympusMytikas/` directory, enter the stable version from `OlympusMytikas.toc` and describe the changes players will see. **Submit for review** reserves that version. Follow the pull request from **Submission history**. After maintainers merge it and GitHub publishes the original ZIP, eligible website members can download it.
- Checksum comparison is on by default. **Skip checksum verification** omits the browser checksum comparison for that upload. Every published download still displays the SHA-256 of the stored bytes. Release ZIPs also undergo manifest and layout validation.

Use **Make private** to restrict future downloads of a public file. Copies already downloaded remain with their recipients. Generic uploads and member downloads reside in the application database. The synchronizer keeps the submitted original in a dedicated archive database. Restore both databases together when moving an enabled deployment. The existing read-only GitHub importer can still import stable Olympus releases with unreserved versions. [Synchronizer deployment and backup guide](ADDON-SYNCHRONIZER.md)

## Weekly raid availability (migration 010)

Coordinate the maintenance window with the active deployment operator. Use the tested main image digest for the app, worker and migrator. Identify the current Compose project, active overlays and database volumes. Save the exact current image references, configuration and grants. Quiesce ingress and all writers including the add-on synchronizer where enabled. Take a backup and verify restoration in isolation, including the paired archive database where applicable.

Apply the candidate migrations with the database owner, then apply its runtime grants. The historical 008-to-009 add-on installer is specific to that release. Start the candidate services using the existing deployment configuration. Verify schema readiness, worker health, and access through the non-owner runtime role. With test accounts, save and reopen an agenda, verify the displayed guild reset and confirm that only an admin can open another account’s calendar. Restore ingress and the previous synchronizer state after verification.

Readiness checks match the complete migration set. An image-only rollback after 010 fails that check. Prefer fixing forward. If the operator accepts the recovery point, preserve the upgraded state, restore the verified pre-upgrade snapshot into fresh storage with the corresponding image and grants, verify readiness and account data, and switch traffic back.

## Recurring raid availability (migration 011)

Arrange a maintenance window with the active deployment operator. Follow the backup, isolated restore and writer-quiescence procedure above. Migration 011 adds local-time templates, guild-week size defaults and dated coverage ranges. It seeds the current nonempty local week first, then the earliest upcoming or latest past nonempty week. Existing dated units and guild preferences survive. A recorded guild week with ambiguous empty hours stays empty. Accounts without a seed can save their first usual schedule in the editor.

Run migration 011 as owner, reapply `scripts/runtime-grants.sql`, then start the matched tested web and worker image. Check readiness and sign in under the runtime role. Verify a recurring Thursday appears in the next guild week's admin overlap and member suggestions, a dated cancellation removes it, and restoring the usual schedule brings it back. Confirm an ordinary member cannot open the overlap endpoint. Coordinate traffic reopening with the operator.

For rollback, preserve the upgraded database and coordinate the recovery point with the operator. Restore the verified pre-011 snapshot into fresh storage alongside its matching image and grants. An image-only rollback fails the schema readiness check. Changes made after the snapshot require reconciliation.

## Site designs (migration 012)

Arrange a maintenance window with the active deployment operator. Follow the backup, isolated restore and writer-quiescence procedure above. Migration 012 only creates the empty, append-only `site_theme_events` table and changes no existing rows. Without a row the app serves an empty `/theme.css`, so it looks exactly like the previous release until an admin saves a design.

Run migration 012 as owner, reapply `scripts/runtime-grants.sql`, then start the matched tested web and worker image. Check readiness. Sign in as an admin through the runtime role and confirm **Admin tools · Site design** shows **Current UI** and `/theme.css` is empty. Before reopening traffic, save one alternative design, check that a page restyles, and save **Current UI** again. Coordinate traffic reopening with the operator.

To go back to the previous look, an admin saves **Current UI**; no deployment is needed. A full rollback follows the snapshot procedure above. An image-only rollback after 012 fails the schema readiness check.

## Per-size raid agendas (migration 013)

Arrange a maintenance window with the active deployment operator. Follow the backup, isolated restore and writer-quiescence procedure above. Migration 013 gives each raid size (10, 20 and 40 players) its own agenda, with its own usual hours, dated exceptions and revision. It drops the weekly raid-size choices (`raid_week_preferences` and `raid_usual_sizes`). Each size starts as an exact copy of what suggestions counted before: the shared hours, in each guild week where that size was ticked. A self-check compares every member's hours for each size, from their earliest stored week to one week after their last change, and aborts the whole migration on any difference. The migration lifts the statement timeout for its own transaction.

Rehearse 013 on the verified restored copy first. If the self-check fails, its error names the first differing member, size and hour. Before migrating, record `/api/raid-availability/suggestions` and `/api/raid-availability/overlap` for each size, and the overlap for **All eligible members**, for the current and next two guild weeks. Run migration 013 as owner, reapply `scripts/runtime-grants.sql`, then start the matched tested web and worker image. Check readiness. The recorded suggestions and overlap for each size must be unchanged. **All eligible members** now counts a member when any one size covers the hour, so it can only lose members who had unticked every size for that week. With a test account, save the 10-player agenda and confirm the 20 and 40-player agendas keep their hours and revisions. Confirm an ordinary member still cannot open the overlap endpoint. Coordinate traffic reopening with the operator.

Pages opened before the upgrade still send weekly size checkboxes. Their saves are refused with a request to reload, and nothing is written. New script and stylesheet versions keep cached copies of the old page from mixing with the new one.

For rollback, preserve the upgraded database and coordinate the recovery point with the operator. Restore the verified pre-013 snapshot into fresh storage alongside its matching image and grants. An image-only rollback fails the schema readiness check. Per-size changes made after the snapshot require reconciliation.

## Guild transition (migration 014)

Coordinate a maintenance window with the active deployment operator. Follow
the backup, isolated restore and writer-quiescence procedure above. Migration
014 adds the empty `guild_transition_events` table and leaves existing rows
unchanged. Apply the migration as owner, reapply `scripts/runtime-grants.sql`
and start matching tested web and worker images. Verify schema readiness and
worker health before reopening ingress.

Rehearse the [transition controls](USER-MANUAL.md#manage-the-guild-transition)
with test accounts and synthetic Armory data in isolation. Verify that only
admins can edit the settings, that hiding Olympus Mytikas removes it even from
a warm directory cache and that either switch can be restored independently.
Check that both settings start enabled on the upgraded installation. Neither
switch requires a deployment to change.

For a full rollback, preserve the upgraded state and agree on a recovery point
with the operator. Restore the verified pre-014 snapshot into fresh storage
with its matching image and grants. An image-only rollback fails schema
readiness. Reconcile changes made after the snapshot.

## First Light — The High Hall (migration 015)

This upgrade preserves the selected design. Rehearse switching through all five
options only on an isolated copy with synthetic accounts. Saving a design always
appends an event, even when the value is unchanged.

1. Follow the staged deployment and verified restore procedure above. Record the
   deployed image IDs and checksums. Quiesce ingress, the app, worker and any
   enabled synchronizer. Record the event count, latest ID and design before
   migrating. An empty table means **Current UI**.
2. Run the project migrator as owner to apply
   [015](../migrations/015_site_theme_highhall.sql) during the
   maintenance window. PostgreSQL takes a table lock to replace and validate
   the check constraint. Reapply `scripts/runtime-grants.sql`. Verify checksums
   through 015, the original event count, latest ID and design.
3. Start the matched web and worker image. Check schema readiness, worker
   heartbeat and the enabled integrations. Reload the admin page to pick up
   the versioned admin module. Verify the fifth option and unchanged selection
   without saving. Check the matching `/theme.css` response and its
   `private, no-cache` header. Restore normal service with the operator.

For a visual rollback after intentional activation, save the previous design
through Admin tools. Leave the history intact. Prefer a compatible fix forward
for code defects. A pre-015 image fails the exact schema readiness check against
015. For a full recovery preserve the upgraded state, agree on a recovery point,
restore the verified pre-015 backup into fresh storage with its matching images
and grants, and reconcile later writes. Never rewrite 012 or remove events to
downgrade the constraint.
