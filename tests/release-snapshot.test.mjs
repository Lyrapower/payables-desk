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
