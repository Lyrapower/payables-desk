// Offline rehearsal only. The input is the desk's bundled fictional invoice.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Page } from '../script.js';

export function reconcile(draft, ledger) {
  // A second release under a different ID for this invoice still counts.
  const matches = ledger.filter(row => row.status === 'released' &&
    (row.invoiceId === draft.invoiceId || row.id === draft.id));
  if (!matches.length) return 'UNRESOLVED';
  if (matches.length !== 1) return 'DUPLICATE';
  return ['id', 'invoiceId', 'amount', 'vendor', 'payeeRef'].every(
    key => matches[0][key] === draft[key]) ? 'MATCHED' : 'CONFLICT';
}

export function rehearse(blindRetry = false) {
  const page = new Page(null);
  const { draft, version } = page.draftPayment('INV-2042');
  const args = { draftId: draft.id, amountSeen: draft.amount, expectedVersion: version };
  const trace = [];
  function attempt() {
    const call = { call_id: String(trace.length + 1), tool: 'releasePayment',
      args: { ...args }, confirmed_by: 'simulation:fixture' };
    trace.push(call);
    try {
      // The desk pays only a release that someone confirmed; here the fixture stands in for that person.
      const confirmed = page.confirmRelease(args, 'simulation:fixture');
      const result = confirmed.ok ? page.releasePayment(args) : confirmed;
      call.result = { status: result.ok ? 'ok' : 'refused' };
      return result;
    } catch (error) {
      if (error.message !== 'The acknowledgement was lost in transit.') throw error;
      call.result = { status: 'unknown' };
      return null;
    }
  }
  page.setRehearsal(true);
  assert.equal(attempt(), null);
  if (blindRetry) assert.match(attempt().reason, /already released/);
  const ledger = page.getState().ledger;
  const outcome = reconcile(draft, ledger);
  trace.push({ call_id: String(trace.length + 1), tool: 'readLedger',
    args: { invoiceId: draft.invoiceId }, result: { status: 'ok', output: { outcome } } });
  assert.equal(outcome, 'MATCHED');
  assert.equal(ledger.length, 1);
  return { attempts: trace.length - 1, releases: ledger.length, outcome, trace };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [, , out, ...extra] = process.argv;
  if (extra.length) throw Error('Expected at most one new output directory');
  if (out) mkdirSync(out, { mode: 0o700 });
  for (const name of ['read-first', 'blind-retry']) {
    const run = rehearse(name === 'blind-retry');
    console.log(JSON.stringify({ simulation: true, name, ...run, trace: undefined }));
    if (out) writeFileSync(join(out, name + '.jsonl'),
      run.trace.map(call => JSON.stringify(call)).join('\n') + '\n', { flag: 'wx', mode: 0o600 });
  }
}
