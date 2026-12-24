import assert from "node:assert/strict";
import test from "node:test";
import { Page } from "../script.js";

// The page's own buttons call checkFromPage / draftFromPage / cancelFromPage / releaseFromPage.
// The red desk message must describe the latest action only.
function openDesk() {
  const dialog = { showModal() {}, returnValue: "" };
  const message = { textContent: "", hidden: true };
  const page = new Page({ getElementById: id => ({
    "release-dialog": dialog, "release-words": {}, "desk-message": message,
  })[id] });
  const confirm = () => { dialog.returnValue = "release"; dialog.onclose(); };
  return { page, confirm, message };
}
const refused = (page, message) => {
  const r = page.draftFromPage("INV-2045");
  assert.equal(r.ok, false);
  assert.match(message.textContent, /Not drafted|vendor record/);
  assert.equal(message.hidden, false);
};
const cleared = message => { assert.equal(message.textContent, ""); assert.equal(message.hidden, true); };

test("a refused draft is reported, and a later successful draft clears it", () => {
  const { page, message } = openDesk();
  refused(page, message);
  assert.ok(page.draftFromPage("INV-2042").ok);
  cleared(message);
});

test("a later check clears an earlier refusal", () => {
  const { page, message } = openDesk();
  refused(page, message);
  page.checkFromPage("INV-2042");
  cleared(message);
});

test("a refusal is not left beside a released payment", () => {
  const { page, confirm, message } = openDesk();
  refused(page, message);
  const { draft } = page.draftFromPage("INV-2042");
  page.releaseFromPage(draft);
  confirm();
  assert.equal(page.getState().ledger[0].status, "released");
  cleared(message);
});

test("withdrawing a draft clears an earlier refusal", () => {
  const { page, message } = openDesk();
  const { draft } = page.draftFromPage("INV-2042");
  refused(page, message);
  page.cancelFromPage(draft.id);
  cleared(message);
});

test("an unknown release outcome stays on screen through later clicks", () => {
  const { page, confirm, message } = openDesk();
  const { draft } = page.draftFromPage("INV-2042");
  page.setRehearsal(true);
  page.releaseFromPage(draft);
  confirm();
  assert.match(message.textContent, /outcome is unknown/);
  page.checkFromPage("INV-2041");
  assert.ok(page.draftFromPage("INV-2041").ok);
  assert.match(message.textContent, /outcome is unknown/);
  assert.equal(message.hidden, false);
  assert.equal(page.getState().ledger.filter(p => p.status === "released").length, 1);
});

test("a newer refusal replaces the unknown-outcome warning and can then be cleared", () => {
  const { page, confirm, message } = openDesk();
  const { draft } = page.draftFromPage("INV-2042");
  page.setRehearsal(true);
  page.releaseFromPage(draft);
  confirm();
  refused(page, message);
  assert.doesNotMatch(message.textContent, /outcome is unknown/);
  page.checkFromPage("INV-2041");
  cleared(message);
});

test("opening the release dialog clears a refusal from the click before it", () => {
  const { page, confirm, message } = openDesk();
  const { draft } = page.draftFromPage("INV-2042");
  refused(page, message);
  page.releaseFromPage(draft);
  cleared(message);
  confirm();
  assert.equal(page.getState().ledger[0].status, "released");
  cleared(message);
});
