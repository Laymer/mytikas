// @ts-check
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ownerId = 15147427; // Laymer
const approvalLabel = 'qa-integrity-approved';

/** @typedef {{base: {sha: string}, head: {sha: string}}} Revisions */
/** @typedef {{action: string, sender: {id: number}, label?: {name: string}, pull_request: Revisions}} PullRequestEvent */
/** @typedef {Revisions & {state: string, labels: {name: string}[]}} LivePullRequest */
/** @typedef {{id: number, event: string, label: {name: string}, actor: {id: number} | null}} LabelEvent */

/**
 * @param {PullRequestEvent} event Webhook snapshot from GitHub.
 * @param {LivePullRequest} current Current pull request returned by GitHub.
 * @param {LabelEvent[]} history Paginated label changes for this pull request.
 * @param {string} attempt GitHub run attempt number.
 */
export function ownerApproved(event, current, history, attempt) {
  if (current.state !== 'open' || current.base.sha !== event.pull_request.base.sha ||
      current.head.sha !== event.pull_request.head.sha) {
    throw new Error('The pull request is closed or its reviewed revisions have changed.');
  }
  if (attempt !== '1' || event.action !== 'labeled' || event.sender.id !== ownerId ||
      event.label?.name !== approvalLabel || !current.labels.some(label => label.name === approvalLabel)) {
    return false;
  }
  const latest = history.filter(change => change.label.name === approvalLabel &&
    (change.event === 'labeled' || change.event === 'unlabeled')).sort((a, b) => b.id - a.id)[0];
  return latest?.event === 'labeled' && latest.actor?.id === ownerId;
}

if (import.meta.main) {
  const [eventPath, evidence, attempt] = process.argv.slice(2);
  if (!eventPath || !evidence || !attempt) throw new Error('Expected event file, evidence directory and run attempt.');
  /** @param {string} file */
  const read = file => JSON.parse(readFileSync(file, 'utf8'));
  const approved = ownerApproved(read(eventPath), read(join(evidence, 'current.json')),
    read(join(evidence, 'label-history.json')), attempt);
  console.log(`INTEGRITY_OVERRIDE=${approved ? '1' : '0'}`);
}
