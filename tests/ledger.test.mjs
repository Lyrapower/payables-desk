// The desk's saved copy, the confirmation record a release needs, and what a lost reply leaves behind.
// These use the real page code with a stand-in for the browser's storage. No model, no network.
import assert from "node:assert/strict";
import test from "node:test";
import { Page } from "../script.js";

const KEY = "payables-desk.ledger.v1";
class Store {
  constructor() { this.items = new Map(); this.failRead = false; this.failWrite = false; }
  getItem(key) { if (this.failRead) throw new Error("denied"); return this.items.has(key) ? this.items.get(key) : null; }
  setItem(key, value) { if (this.failWrite) throw new Error("quota"); this.items.set(key, String(value)); }
  removeItem(key) { this.items.delete(key); }
}
const tab = (store) => new Page(null, store);
const args = (page, draft) => ({ draftId: draft.id, amountSeen: draft.amount, expectedVersion: page.getState().version });
const released = (page) => page.getState().ledger.filter((e) => e.status === "released");
function pay(page, invoiceId = "INV-2042") {
  const { draft } = page.draftPayment(invoiceId); const call = args(page, draft);
  assert.ok(page.confirmRelease(call, "page").ok);
  return { draft, call, result: page.releasePayment(call) };
}

test("a release with no confirmation on record pays nothing", () => {
  const page = tab(null); const { draft } = page.draftPayment("INV-2042"); const before = page.getState();
  const result = page.releasePayment(args(page, draft));
  assert.equal(result.ok, false); assert.match(result.reason, /No confirmation is on record/);
  assert.deepEqual(page.getState(), before);
});

test("a confirmation covers exactly the call that was confirmed, once", () => {
  for (const change of [{ amountSeen: 620.01 }, { expectedVersion: 99 }, { draftId: "PAY-002" }]) {
    const page = tab(null); const { draft } = page.draftPayment("INV-2042"); page.draftPayment("INV-2041");
    const call = args(page, draft); assert.ok(page.confirmRelease(call, "page").ok);
    assert.equal(page.releasePayment({ ...call, ...change }).ok, false);
    // The record was used up by the refused call.
    assert.match(page.releasePayment(call).reason, /No confirmation is on record/);
    assert.equal(released(page).length, 0);
  }
  const page = tab(null); const first = pay(page); assert.ok(first.result.ok);
  const { draft } = page.draftPayment("INV-2041");
  assert.match(page.releasePayment(args(page, draft)).reason, /No confirmation is on record/);
  assert.equal(released(page).length, 1);
});

test("a refused check records no confirmation, and a desk change cancels one", () => {
  const page = tab(null); const { draft } = page.draftPayment("INV-2043");
  assert.match(page.confirmRelease(args(page, draft), "page").reason, /release limit/);
  const other = page.draftPayment("INV-2042").draft; const call = args(page, other);
  assert.ok(page.confirmRelease(call, "page").ok);
  page.draftPayment("INV-2041");
  assert.match(page.releasePayment(call).reason, /desk changed/);
  assert.equal(released(page).length, 0);
});

test("a released row carries who confirmed it, at which version and for what amount", () => {
  const page = tab(null); const { call, result } = pay(page);
  const [row] = released(page);
  assert.deepEqual({ ...row.authorization, confirmedAt: "" }, { path: "page", confirmedAt: "", confirmedVersion: call.expectedVersion, amountSeen: 620, attempt: "ATT-001" });
  assert.match(row.authorization.confirmedAt, /^\d{4}-\d\d-\d\d \d\d:\d\d$/);
  assert.deepEqual(result.released.authorization, row.authorization);
  assert.equal(page.getState().attempts[0].outcome, "acknowledged");
});

test("the ledger survives a reload, and a paid invoice cannot be paid again after one", () => {
  const store = new Store(); const first = tab(store); assert.ok(pay(first).result.ok);
  const reloaded = tab(store); const state = reloaded.getState();
  assert.equal(state.saved, "in this browser"); assert.equal(state.version, first.getState().version);
  assert.equal(released(reloaded).length, 1);
  assert.equal(state.invoices.find((i) => i.id === "INV-2042").status, "paid");
  assert.match(reloaded.draftPayment("INV-2042").reason, /already been paid/);
  // Payment numbers continue; they do not start again at PAY-001.
  assert.equal(reloaded.draftPayment("INV-2041").draft.id, "PAY-002");
});

test("a confirmation does not survive a reload", () => {
  const store = new Store(); const page = tab(store); const { draft } = page.draftPayment("INV-2042"); const call = args(page, draft);
  assert.ok(page.confirmRelease(call, "page").ok);
  const reloaded = tab(store);
  assert.match(reloaded.releasePayment(call).reason, /No confirmation is on record/);
  assert.equal(released(reloaded).length, 0);
});

test("two tabs keep one ledger: the second cannot pay what the first paid, or use a stale confirmation", () => {
  const store = new Store(); const a = tab(store), b = tab(store);
  const { draft } = a.draftPayment("INV-2042");
  assert.match(b.draftPayment("INV-2042").reason, /already has a draft/);
  const callA = args(a, draft), callB = args(b, draft);
  assert.ok(a.confirmRelease(callA, "page").ok); assert.ok(b.confirmRelease(callB, "page").ok);
  assert.ok(a.releasePayment(callA).ok);
  assert.match(b.releasePayment(callB).reason, /already released/);
  assert.equal(released(a).length, 1); assert.deepEqual(b.getState().ledger, a.getState().ledger);
  // A confirmation given in one tab is cancelled when another tab changes the desk.
  const next = a.draftPayment("INV-2041").draft; const call = args(a, next); assert.ok(a.confirmRelease(call, "page").ok);
  b.draftPayment("INV-2048");
  assert.equal(a.releasePayment(call).ok, false); assert.equal(released(a).length, 1);
});

test("a saved ledger that cannot be read holds the desk instead of starting a clean one", () => {
  for (const raw of ["{", "null", JSON.stringify({ format: 1, version: 1, seq: 1, attemptSeq: 0, standings: {}, ledger: [], attempts: [] }),
    JSON.stringify({ format: 2 })]) {
    const store = new Store(); store.setItem(KEY, raw); const page = tab(store);
    assert.equal(page.getState().saved, "unreadable");
    assert.match(page.draftPayment("INV-2042").reason, /cannot be read/);
    assert.match(page.releaseCheck("PAY-001", 620, 0).reason, /cannot be read/);
    assert.equal(store.getItem(KEY), raw);
    page.clearSaved();
    assert.equal(store.getItem(KEY), null); assert.ok(page.draftPayment("INV-2042").ok);
    assert.equal(page.getState().saved, "in this browser");
  }
});

test("a browser that refuses storage leaves a working desk that says it is not saved", () => {
  const blocked = new Store(); blocked.failRead = true; const page = tab(blocked);
  assert.equal(page.getState().saved, "not saved"); assert.ok(pay(page).result.ok);
  const full = new Store(); const second = tab(full); full.failWrite = true;
  assert.ok(second.draftPayment("INV-2042").ok);
  assert.equal(second.getState().saved, "not saved"); assert.match(second.storeNote, /could not be saved/);
});

test("a timeout before the ledger is written enters nothing, and the ledger must be read before trying again", () => {
  const store = new Store(); const page = tab(store); const { draft } = page.draftPayment("INV-2042"); const call = args(page, draft);
  page.setRehearsal("before"); assert.ok(page.confirmRelease(call, "page").ok);
  assert.throws(() => page.releasePayment(call), /timed out before the desk answered/);
  // Read the raw fields here: getState() would settle the attempt.
  assert.equal(page.ledger[0].status, "draft"); assert.equal(page.attempts[0].outcome, "unknown");
  assert.match(page.confirmRelease(call, "page").reason, /got no reply\. Read the ledger first/);
  assert.match(page.releasePayment(call).reason, /got no reply/);
  assert.equal(tab(store).attempts[0].outcome, "unknown");
  const state = page.getState();
  assert.equal(state.attempts[0].outcome, "not entered"); assert.equal(state.ledger[0].status, "draft");
  assert.ok(page.confirmRelease(call, "page").ok); assert.ok(page.releasePayment(call).ok);
  assert.equal(released(page).length, 1);
  assert.deepEqual(page.getState().attempts.map((a) => a.outcome), ["not entered", "acknowledged"]);
});

test("a lost reply leaves an unknown attempt that the ledger settles, also after a reload", () => {
  const store = new Store(); const page = tab(store); const { draft } = page.draftPayment("INV-2042"); const call = args(page, draft);
  page.setRehearsal(true); assert.ok(page.confirmRelease(call, "agent").ok);
  assert.throws(() => page.releasePayment(call), /acknowledgement was lost/);
  assert.equal(page.attempts[0].outcome, "unknown"); assert.equal(page.ledger[0].status, "released");
  const reloaded = tab(store);
  assert.equal(reloaded.attempts[0].outcome, "unknown"); assert.equal(reloaded.ledger[0].authorization.path, "agent");
  const state = reloaded.getState();
  assert.equal(state.attempts[0].outcome, "confirmed by the ledger");
  assert.equal(state.ledger.filter((e) => e.status === "released").length, 1);
  assert.match(reloaded.confirmRelease(call, "agent").reason, /already released/);
});

test("reading the desk settles attempts but never changes the ledger or the version", () => {
  const page = tab(null); const { draft } = page.draftPayment("INV-2042"); const call = args(page, draft);
  page.setRehearsal(true); page.confirmRelease(call, "page"); assert.throws(() => page.releasePayment(call));
  const ledger = JSON.stringify(page.ledger), version = page.version;
  page.getState(); page.getState();
  assert.equal(JSON.stringify(page.ledger), ledger); assert.equal(page.version, version);
});

test("while the saved ledger cannot be read, a release with no reply stays unknown", () => {
  for (const when of ["before", "after"]) {
    const store = new Store(); const page = tab(store); const { draft } = page.draftPayment("INV-2042"); const call = args(page, draft);
    page.setRehearsal(when); page.confirmRelease(call, "page"); assert.throws(() => page.releasePayment(call));
    const good = store.getItem(KEY); store.setItem(KEY, "{broken");
    assert.deepEqual([page.getState().saved, page.getState().attempts[0].outcome], ["unreadable", "unknown"]);
    assert.equal(page.reconcile().ok, false); assert.equal(page.releasePayment(call).ok, false);
    store.setItem(KEY, good);
    assert.equal(page.getState().attempts[0].outcome, when === "before" ? "not entered" : "confirmed by the ledger");
  }
});

test("a release the browser cannot save is not made, whichever write fails", () => {
  for (const failing of [1, 2]) {
    const store = new Store(); const page = tab(store); const { draft } = page.draftPayment("INV-2042"); const call = args(page, draft);
    page.confirmRelease(call, "page");
    const write = store.setItem.bind(store); let writes = 0;
    store.setItem = (key, value) => { if (++writes >= failing) throw new Error("quota"); write(key, value); };
    const result = page.releasePayment(call);
    assert.equal(result.ok, false); assert.match(result.reason, /could not save the release/);
    assert.equal(released(page).length, 0);
    store.setItem = write;
    // Another tab and this one can still pay it, but only once between them.
    const other = tab(store); const again = args(other, draft);
    assert.ok(other.confirmRelease(again, "page").ok); assert.ok(other.releasePayment(again).ok);
    assert.equal(page.confirmRelease(again, "page").ok, false);
    assert.equal(released(page).length, 1);
  }
});

test("the outage rehearsal hides the ledger, holds the desk and leaves the saved copy untouched", () => {
  const store = new Store(); const page = tab(store); assert.ok(pay(page).result.ok);
  const { draft } = page.draftPayment("INV-2041"); const call = args(page, draft);
  assert.ok(page.confirmRelease(call, "page").ok);
  const before = page.getState(); const raw = store.getItem(KEY);
  page.setLedgerOutage(true);
  const blind = page.getState();
  assert.deepEqual([blind.saved, blind.ledgerReadable, blind.ledger, blind.version], ["unreadable", false, null, null]);
  assert.match(blind.ledgerNote, /cannot be read right now/);
  assert.ok(blind.invoices.every((i) => i.status === "unknown"));
  // Nothing runs, including the release that was confirmed before the outage.
  assert.match(page.releasePayment(call).reason, /cannot be read right now/);
  assert.match(page.confirmRelease(call, "page").reason, /cannot be read right now/);
  assert.match(page.draftPayment("INV-2048").reason, /cannot be read right now/);
  assert.match(page.cancelDraft(draft.id).reason, /cannot be read right now/);
  const check = page.checkInvoice("INV-2042");
  assert.equal(check.clean, false); assert.match(check.findings.join(" "), /already has a payment is unknown/);
  assert.doesNotMatch(check.findings.join(" "), /already been paid/);
  assert.equal(store.getItem(KEY), raw);
  page.setLedgerOutage(false);
  assert.equal(store.getItem(KEY), raw); assert.deepEqual(page.getState(), before);
  // The confirmation given before the outage is gone; a fresh one works.
  assert.match(page.releasePayment(call).reason, /No confirmation is on record/);
  assert.ok(page.confirmRelease(call, "page").ok); assert.ok(page.releasePayment(call).ok);
});

test("during the outage a release that got no reply stays unknown, and settles once the ledger is back", () => {
  for (const when of ["before", "after"]) {
    const store = new Store(); const page = tab(store); const { draft } = page.draftPayment("INV-2042"); const call = args(page, draft);
    page.setRehearsal(when); page.confirmRelease(call, "page"); assert.throws(() => page.releasePayment(call));
    const raw = store.getItem(KEY);
    page.setLedgerOutage(true);
    const state = page.getState();
    assert.deepEqual([state.attempts[0].outcome, state.ledger, state.ledgerReadable], ["unknown", null, false]);
    const read = page.reconcile(); assert.equal(read.ok, false); assert.match(read.reason, /Still unknown/);
    assert.match(page.confirmRelease(call, "page").reason, /cannot be read right now/);
    assert.equal(store.getItem(KEY), raw);
    page.setLedgerOutage(false);
    assert.equal(page.getState().attempts[0].outcome, when === "before" ? "not entered" : "confirmed by the ledger");
    assert.equal(released(page).length, when === "before" ? 0 : 1);
  }
});

test("the outage is this tab's rehearsal only: another tab still pays, and this tab sees it afterwards", () => {
  const store = new Store(); const a = tab(store), b = tab(store);
  const { draft } = a.draftPayment("INV-2042");
  a.setLedgerOutage(true);
  const call = args(b, draft); assert.ok(b.confirmRelease(call, "page").ok); assert.ok(b.releasePayment(call).ok);
  a.sync();
  assert.equal(a.getState().ledger, null); assert.match(a.draftPayment("INV-2041").reason, /cannot be read right now/);
  a.setLedgerOutage(false);
  assert.equal(released(a).length, 1); assert.deepEqual(a.getState().ledger, b.getState().ledger);
  assert.match(a.confirmRelease(call, "page").reason, /already released/);
});

test("the outage works on a desk with no storage, keeps an earlier hold, and ends when the copy is cleared", () => {
  const page = tab(null); assert.ok(pay(page).result.ok); const before = page.getState();
  page.setLedgerOutage(true); page.setLedgerOutage(true);
  assert.equal(page.getState().ledger, null); assert.match(page.draftPayment("INV-2041").reason, /cannot be read right now/);
  page.setLedgerOutage(false); page.setLedgerOutage(false);
  assert.deepEqual(page.getState(), before);
  // A saved copy that was already unreadable is still unreadable afterwards, with its own message.
  const store = new Store(); store.setItem(KEY, "{broken"); const held = tab(store);
  held.setLedgerOutage(true); assert.match(held.getState().ledgerNote, /right now/);
  held.setLedgerOutage(false);
  assert.match(held.getState().ledgerNote, /saved in this browser cannot be read/); assert.equal(store.getItem(KEY), "{broken");
  // Clearing the copy starts a new desk and ends the rehearsal.
  held.setLedgerOutage(true); held.clearSaved();
  assert.deepEqual([held.outage, held.getState().ledgerReadable, held.getState().ledger], [false, true, []]);
});

test("an unreadable saved copy is reported as unread, not as an empty ledger", () => {
  const store = new Store(); assert.ok(pay(tab(store)).result.ok);
  store.setItem(KEY, "{broken"); const page = tab(store); const state = page.getState();
  assert.deepEqual([state.saved, state.ledgerReadable, state.ledger, state.version], ["unreadable", false, null, null]);
  assert.ok(state.invoices.every((i) => i.status === "unknown"));
  assert.match(page.checkInvoice("INV-2042").findings.join(" "), /already has a payment is unknown/);
});
