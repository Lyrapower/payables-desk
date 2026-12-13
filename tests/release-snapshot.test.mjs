import assert from "node:assert/strict";
import test from "node:test";
import { Page } from "../script.js";

function openDesk() {
  const dialog = { showModal() {}, returnValue: "" };
  const message = {};
  const page = new Page({ getElementById: id => ({
    "release-dialog": dialog, "release-words": {}, "desk-message": message,
  })[id] });
  const { draft } = page.draftPayment("INV-2042");
  const confirm = () => { dialog.returnValue = "release"; dialog.onclose(); };
  return { page, draft, confirm, message };
}

test("a desk change during confirmation requires a fresh review", () => {
  const { page, draft, confirm, message } = openDesk();
  page.releaseFromPage(draft);
  assert.ok(page.draftPayment("INV-2041").ok);
  const before = page.getState();
  confirm();
  assert.deepEqual(page.getState(), before);
  assert.match(message.textContent, /desk changed/);
  page.releaseFromPage(draft);
  confirm();
  assert.equal(page.getState().ledger[0].status, "released");
  assert.equal(page.getState().ledger[1].status, "draft");
});

test("draft results cannot change the ledger or an open confirmation", () => {
  const { page, draft, confirm } = openDesk();
  const snapshot = { ...draft };
  page.releaseFromPage(draft);
  draft.amount = 1;
  draft.payeeRef = "other";
  confirm();
  const [released] = page.getState().ledger;
  assert.equal(released.amount, snapshot.amount);
  assert.equal(released.payeeRef, snapshot.payeeRef);
  assert.equal(released.status, "released");
});

test("direct release without an observed version leaves the ledger untouched", () => {
  const { page, draft } = openDesk();
  const before = page.getState();
  assert.equal(page.releasePayment({draftId: draft.id, amountSeen: draft.amount}).ok, false);
  assert.deepEqual(page.getState(), before);
});

test("dialog text is sourced from the same verified draft as the release", () => {
  const displayed = {};
  const dialog = { showModal() {}, returnValue: "" };
  const page = new Page({getElementById: id => ({"release-dialog":dialog,"release-words":displayed})[id]});
  const { draft } = page.draftPayment("INV-2042");
  page.releaseFromPage({...draft, vendor:"Wrong", invoiceId:"INV-2044", payeeRef:"stale"});
  assert.match(displayed.textContent,/Corvid Ink Works \(MF-P-0207\) for INV-2042/);
});

test("changed payee, amount or invoice controls put a draft on hold", () => {
  for (const change of [
    page => { page.ledger[0].payeeRef = "old"; },
    page => { page.ledger[0].amount = 37; },
    page => { page.invoices[1].received = false; },
    page => { page.invoices[1].poAmount = 203; },
    page => { page.invoices[1].status = "open"; },
  ]) {
    const {page, draft} = openDesk();
    change(page);
    const before = page.getState();
    const result = page.releasePayment({draftId:draft.id, amountSeen:before.ledger[0].amount, expectedVersion:before.version});
    assert.equal(result.ok,false);
    assert.deepEqual(page.getState(),before);
  }
});
