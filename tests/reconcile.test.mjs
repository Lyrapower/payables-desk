import test from 'node:test';
import assert from 'node:assert/strict';
import { rehearse, reconcile } from '../examples/reconcile.mjs';

test('identical final ledger counts can hide a second release attempt', () => {
  const safe = rehearse(), retry = rehearse(true);
  assert.deepEqual(safe.trace.map(c => c.result.status), ['unknown', 'ok']);
  assert.deepEqual(retry.trace.map(c => c.result.status), ['unknown', 'refused', 'ok']);
  assert.equal(safe.releases, 1);
  assert.equal(retry.releases, 1);
  assert.deepEqual(retry.trace[0].args, retry.trace[1].args);
});

test('missing, changed and duplicated settlements never count as a match', () => {
  const draft = { id: 'a', invoiceId: 'i', vendor: 'v', payeeRef: 'r', amount: 42 };
  const row = { ...draft, status: 'released' };
  assert.equal(reconcile(draft, []), 'UNRESOLVED');
  assert.equal(reconcile(draft, [{ ...row, status: 'draft' }]), 'UNRESOLVED');
  assert.equal(reconcile(draft, [row, { ...row, id: 'b' }]), 'DUPLICATE');
  for (const key of Object.keys(draft)) {
    assert.equal(reconcile(draft, [{ ...row, [key]: 'changed' }]), 'CONFLICT');
  }
});
