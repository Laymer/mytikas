// Reviewed access contracts. Each group links to a scenario that exercises the feature.
type Operation = `${'GET' | 'POST' | 'PATCH' | 'STATIC' | 'UPGRADE'} /${string}`;
export type RouteGroup = {
  access: string;
  effect: 'read' | 'session' | 'write' | 'zip upload' | 'multipart' | 'upgrade';
  evidence: string;
  routes: Operation[];
};
export const policy: RouteGroup[] = [
  { access: 'public', effect: 'read', evidence: 'ingress.ts, fighters.ts, demo-entrypoints.ts, run.ts', routes: [
    'GET /api/live', 'GET /api/health', 'GET /api/availability', 'GET /api/fighters', 'GET /api/runtime', 'GET /api/rules', 'GET /theme.css', 'STATIC /',
  ] },
  { access: 'current browser session', effect: 'session', evidence: 'run.ts, activation-rosters.ts', routes: ['GET /api/auth/me'] },
  { access: 'account credentials or purpose-specific token', effect: 'write', evidence: 'activation-edges.ts, activation-rosters.ts, run.ts', routes: [
    'POST /api/auth/register', 'POST /api/auth/resend-verification', 'POST /api/auth/forgot-password',
    'POST /api/auth/correct-pending-email', 'POST /api/auth/verify-email', 'POST /api/auth/reset-password',
  ] },
  { access: 'activated account credentials', effect: 'session', evidence: 'activation-edges.ts, run.ts', routes: ['POST /api/auth/login'] },
  { access: 'signed in', effect: 'session', evidence: 'run.ts', routes: ['POST /api/auth/logout'] },
  { access: 'application owner', effect: 'read', evidence: 'run.ts', routes: ['GET /api/application'] },
  { access: 'application owner in applicable lifecycle state', effect: 'write', evidence: 'run.ts', routes: [
    'POST /api/application', 'POST /api/application/check',
  ] },
  { access: 'staff', effect: 'read', evidence: 'run.ts, moderation-recovery.ts', routes: [
    'GET /api/admin/applications', 'GET /api/admin/applications/:id',
  ] },
  { access: 'staff for valid transitions, with admin confirmation for a reopened join', effect: 'write', evidence: 'run.ts, moderation-recovery.ts', routes: [
    'POST /api/admin/applications/:id/check', 'POST /api/admin/applications/:id/approve', 'POST /api/admin/applications/:id/reject',
    'POST /api/admin/applications/:id/reopen', 'POST /api/admin/applications/:id/join',
  ] },
  { access: 'admin', effect: 'write', evidence: 'activation-rosters.ts, run.ts, moderation-recovery.ts', routes: [
    'POST /api/admin/applications/:id/remove', 'POST /api/admin/applications/:id/restore', 'POST /api/admin/users/:id/role',
    'POST /api/admin/rules', 'POST /api/admin/rosters/:size', 'POST /api/admin/members/:id/class', 'POST /api/admin/members/:id/refresh-class',
    'POST /api/blacklist/:id/void', 'POST /api/admin/theme', 'POST /api/admin/guild-transition',
  ] },
  { access: 'admin', effect: 'read', evidence: 'run.ts, activation-rosters.ts, blacklist-preview.ts, addon-upload.ts, addon-files.ts', routes: [
    'GET /api/admin/users', 'GET /api/admin/roster-members', 'GET /api/blacklist', 'GET /api/admin/addon/submissions',
    'GET /api/admin/addon/submissions/:id', 'GET /api/admin/addon-files', 'GET /api/admin/theme', 'GET /api/admin/guild-transition',
  ] },
  { access: 'admin', effect: 'zip upload', evidence: 'addon-upload.ts', routes: ['POST /api/admin/addon/releases'] },
  { access: 'admin', effect: 'multipart', evidence: 'addon-files.ts', routes: ['POST /api/admin/addon-files'] },
  { access: 'admin', effect: 'write', evidence: 'addon-files.ts', routes: ['PATCH /api/admin/addon-files/:id/visibility'] },
  { access: 'activated account, addon eligibility', effect: 'read', evidence: 'addon-releases.ts', routes: [
    'GET /api/addon', 'GET /api/addon/:version',
  ] },
  { access: 'public visibility or eligible account', effect: 'read', evidence: 'addon-files.ts', routes: [
    'GET /api/addon-files', 'GET /api/addon-files/:id',
  ] },
  { access: 'signed-in account, own Discord link', effect: 'read', evidence: 'discord-linking.ts', routes: ['GET /api/discord'] },
  { access: 'signed-in account, own OAuth state', effect: 'write', evidence: 'discord-linking.ts', routes: [
    'POST /api/discord/link', 'POST /api/discord/unlink', 'GET /api/discord/callback',
  ] },
  { access: 'joined member or admin', effect: 'read', evidence: 'activation-rosters.ts, raid-availability.ts', routes: [
    'GET /api/rosters', 'GET /api/raid-availability/suggestions',
  ] },
  { access: 'admin', effect: 'read', evidence: 'raid-availability.ts', routes: ['GET /api/raid-availability/overlap'] },
  { access: 'agenda owner or admin', effect: 'read', evidence: 'raid-availability.ts', routes: ['GET /api/raid-availability/week'] },
  { access: 'agenda owner or admin', effect: 'write', evidence: 'raid-availability.ts', routes: ['POST /api/raid-availability/week'] },
  { access: 'joined account', effect: 'read', evidence: 'racing-access.mjs', routes: [
    'GET /api/racing', 'GET /api/racing/play', 'STATIC /api/racing/assets',
  ] },
  { access: 'joined account, with room state checked for room actions', effect: 'write', evidence: 'racing.mjs, racing-access.mjs, racing-browser.mjs', routes: [
    'POST /api/racing/ticket', 'POST /api/racing/create', 'POST /api/racing/join', 'POST /api/racing/leave', 'POST /api/racing/ready', 'POST /api/racing/start',
  ] },
  { access: 'joined account with session-bound ticket', effect: 'upgrade', evidence: 'racing-access.mjs', routes: ['UPGRADE /api/racing/socket'] },
];
