// @ts-check
import assert from 'node:assert/strict';
import test from 'node:test';
import { ownerApproved } from '../.github/test-integrity/approval.mjs';

const label = { name: 'qa-integrity-approved' };
const owner = { login: 'Laymer', id: 15147427 };
const contributor = { login: 'fixture', id: 42 };
const reviewed = { base: { sha: 'a'.repeat(40) }, head: { sha: 'b'.repeat(40) } };
const event = { action: 'labeled', sender: owner, label, pull_request: reviewed };
const current = { ...reviewed, state: 'open', labels: [label] };
const application = { id: 100, event: 'labeled', actor: owner, label };
const removal = { ...application, id: 101, event: 'unlabeled' };
const foreignReapplication = { ...application, id: 102, actor: contributor };

// Policy oracle: docs/TESTING.md. These objects use the webhook and REST field names.
test('the owner can approve the current open diff on the initial label event', () => {
  assert.equal(ownerApproved(event, current, [application], '1'), true);
});

test('synchronization, label removal, unrelated labels and replays cannot carry approval', () => {
  for (const action of ['synchronize', 'unlabeled', 'edited', 'reopened']) {
    assert.equal(ownerApproved({ ...event, action }, current, [application], '1'), false, action);
  }
  assert.equal(ownerApproved({ ...event, label: { name: 'documentation' } }, current, [application], '1'), false);
  assert.equal(ownerApproved(event, { ...current, labels: [] }, [application], '1'), false);
  assert.equal(ownerApproved(event, current, [application], '2'), false);
});

test('both the event sender and the latest label application must belong to the owner', () => {
  assert.equal(ownerApproved({ ...event, sender: contributor }, current, [application], '1'), false);
  assert.equal(ownerApproved(event, current, [], '1'), false);
  assert.equal(ownerApproved(event, current, [removal, application], '1'), false);
  assert.equal(ownerApproved(event, current, [foreignReapplication, application, removal], '1'), false);
});

test('stale base, stale head and closed PR stop evaluation even with a valid owner label', () => {
  for (const changed of [{ base: reviewed.head }, { head: reviewed.base }, { state: 'closed' }]) {
    assert.throws(() => ownerApproved(event, { ...current, ...changed }, [application], '1'),
      /closed or its reviewed revisions have changed/);
  }
});
