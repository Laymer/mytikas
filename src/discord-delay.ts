const maxDelaySeconds = 3600;

export function discordQuotaPauseSeconds(hintSeconds: number) {
  return Number.isFinite(hintSeconds) ? Math.min(maxDelaySeconds, Math.max(0, hintSeconds)) : 0;
}

export function discordRetryDelaySeconds(attempt: number, hintSeconds = 0) {
  const localDelay = Math.min(maxDelaySeconds, 15 * 2 ** (attempt - 1));
  return Math.max(localDelay, discordQuotaPauseSeconds(hintSeconds));
}
