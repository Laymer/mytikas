export interface Quarantine {
  suite: string;
  test: string;
  owner: string;
  issue: string;
  evidence: string;
  expires: string;
}

// The registry is an ownership report. All registered cases continue to run.
export function validateQuarantine(entries: unknown, now: Date, suites: readonly string[]) {
  if (!Array.isArray(entries)) throw Error('Expected an array of quarantine entries');
  const seen = new Set<string>();
  for (const entry of entries) {
    if (!entry || !suites.includes(entry.suite) || typeof entry.test !== 'string' || !entry.test.trim())
      throw Error('Invalid quarantine suite or test');
    const key = entry.suite + '\0' + entry.test;
    if (seen.has(key)) throw Error(`Duplicate quarantine entry for ${entry.suite} / ${entry.test}`);
    seen.add(key);
    if (typeof entry.owner !== 'string' || !entry.owner.trim() ||
        typeof entry.issue !== 'string' || !/^https:\/\/github\.com\/Mytikas-Monster\/mytikas\/issues\/[1-9]\d*$/.test(entry.issue) ||
        typeof entry.evidence !== 'string' || !entry.evidence.trim())
      throw Error(`Missing owner, tracking issue or evidence for ${entry.test}`);
    const deadline = new Date(entry.expires + 'T00:00:00Z');
    if (!Number.isFinite(deadline.getTime()) || deadline.toISOString().slice(0, 10) !== entry.expires)
      throw Error(`Invalid calendar expiry for ${entry.test}`);
    if (now >= deadline) throw Error(`Quarantine expired for ${entry.test} on ${entry.expires} UTC`);
  }
}
