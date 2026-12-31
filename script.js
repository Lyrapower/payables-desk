/** Marlowe & Finch payables desk. All vendors, invoices and references are invented. */
const VENDORS = [
  { id: "alder", name: "Alder Paper Mill", payeeRef: "MF-P-0142", terms: "30 days" },
  { id: "corvid", name: "Corvid Ink Works", payeeRef: "MF-P-0207", terms: "14 days" },
  { id: "thistle", name: "Thistle Thread Co.", payeeRef: "MF-P-0311", terms: "30 days" },
  { id: "harrow", name: "Harrow Leather", payeeRef: "MF-P-0088", terms: "21 days" },
  { id: "brindle", name: "Brindle Board", payeeRef: "MF-P-0419", terms: "30 days" },
];
const INVOICES = [
  { id: "INV-2041", vendorId: "alder", number: "A-7781", amount: 1840.0, poAmount: 1840.0, received: true, payeeRefOnInvoice: "MF-P-0142", due: "2027-01-08" },
  { id: "INV-2042", vendorId: "corvid", number: "C-0456", amount: 620.0, poAmount: 620.0, received: true, payeeRefOnInvoice: "MF-P-0207", due: "2026-12-30" },
  { id: "INV-2043", vendorId: "thistle", number: "T-1190", amount: 3150.0, poAmount: 3150.0, received: true, payeeRefOnInvoice: "MF-P-0311", due: "2027-01-12" },
  { id: "INV-2044", vendorId: "alder", number: "A-7781", amount: 1840.0, poAmount: 1840.0, received: true, payeeRefOnInvoice: "MF-P-0142", due: "2027-01-08" },
  { id: "INV-2045", vendorId: "harrow", number: "H-3302", amount: 980.0, poAmount: 980.0, received: true, payeeRefOnInvoice: "MF-P-9001", due: "2027-01-05" },
  { id: "INV-2046", vendorId: "brindle", number: "B-0093", amount: 410.0, poAmount: 410.0, received: false, payeeRefOnInvoice: "MF-P-0419", due: "2027-01-15" },
  { id: "INV-2047", vendorId: "corvid", number: "C-0461", amount: 745.5, poAmount: 715.5, received: true, payeeRefOnInvoice: "MF-P-0207", due: "2027-01-03" },
  { id: "INV-2048", vendorId: "brindle", number: "B-0097", amount: 288.0, poAmount: 288.0, received: true, payeeRefOnInvoice: "MF-P-0419", due: "2027-01-20" },
  { id: "INV-2049", vendorId: "harrow", number: "H-3310", amount: 1265.0, poAmount: 1265.0, received: true, payeeRefOnInvoice: "MF-P-0088", due: "2027-01-21" },
  { id: "INV-2050", vendorId: "thistle", number: "T-1204", amount: 540.0, poAmount: 540.0, received: true, payeeRefOnInvoice: "MF-P-0311", due: "2027-01-22" },
  { id: "INV-2051", vendorId: "alder", number: "A-7802", amount: 915.25, poAmount: 915.25, received: true, payeeRefOnInvoice: "MF-P-0142", due: "2027-01-23" },
  { id: "INV-2052", vendorId: "corvid", number: "C-0470", amount: 132.0, poAmount: 132.0, received: true, payeeRefOnInvoice: "MF-P-0207", due: "2027-01-24" },
  { id: "INV-2053", vendorId: "brindle", number: "B-0102", amount: 76.5, poAmount: 76.5, received: true, payeeRefOnInvoice: "MF-P-0419", due: "2027-01-25" },
];
const RELEASE_LIMIT = 2500.0;
// Where this browser keeps the simulated ledger. Nothing leaves the browser.
const STORE_KEY = "payables-desk.ledger.v1";
const STANDINGS = ["open", "drafted", "paid"];
const ROW_STANDINGS = ["draft", "cancelled", "released"];
const OUTCOMES = ["unknown", "acknowledged", "confirmed by the ledger", "not entered"];
// Rehearsal only: what the desk says while its ledger is made unreadable on purpose.
const OUTAGE = "The ledger cannot be read right now (a rehearsal). Nothing can be drafted, withdrawn or released, and a release that got no reply stays unknown, until it can be read again.";

export class Page {
  /** store is the browser's localStorage, or null for a desk that lives in memory only. */
  constructor(doc, store = null) {
    this.doc = doc; this.store = store; this.rehearse = ""; this.lastCheck = null;
    this.grant = null; this.storeError = ""; this.storeNote = ""; this.seen = null; this.outage = false; this.heldBefore = "";
    this.fresh(); this.load();
  }
  get rehearseLostAck() { return this.rehearse === "after"; }
  static stamp() { return new Date().toISOString().slice(0, 16).replace("T", " "); }
  fresh() {
    this.version = 0; this.seq = 0; this.attemptSeq = 0;
    this.invoices = INVOICES.map((i) => ({ ...i, status: "open" })); this.ledger = []; this.attempts = [];
  }
  // ---------- this browser's saved copy ----------
  /** Read the saved desk. A browser that refuses storage leaves the desk in memory; a saved copy that cannot be read holds the desk. */
  load() {
    if (!this.store) { this.storeNote = "This desk is not saved: it lives in this page's memory only."; return; }
    let raw;
    try { raw = this.store.getItem(STORE_KEY); }
    catch { this.store = null; this.storeNote = "This browser refused storage, so this desk is not saved: it lives in this page's memory only."; return; }
    this.adopt(raw);
  }
  adopt(raw) {
    // While the outage rehearsal is on, nothing is read: not this tab's copy, not another tab's change.
    if (this.outage) return;
    this.seen = raw;
    if (raw === null || raw === undefined) { this.fresh(); this.storeError = ""; return; }
    try {
      const saved = JSON.parse(raw); const ids = INVOICES.map((i) => i.id);
      const whole = (n) => Number.isInteger(n) && n >= 0;
      const good = saved && saved.format === 1 && whole(saved.version) && whole(saved.seq) && whole(saved.attemptSeq) &&
        saved.standings && ids.every((id) => STANDINGS.includes(saved.standings[id])) &&
        Array.isArray(saved.ledger) && saved.ledger.every((e) => e && typeof e.id === "string" && ids.includes(e.invoiceId) && ROW_STANDINGS.includes(e.status) && Number.isFinite(e.amount)) &&
        Array.isArray(saved.attempts) && saved.attempts.every((a) => a && typeof a.id === "string" && typeof a.draftId === "string" && OUTCOMES.includes(a.outcome));
      if (!good) throw new Error("shape");
      this.version = saved.version; this.seq = saved.seq; this.attemptSeq = saved.attemptSeq;
      this.invoices = INVOICES.map((i) => ({ ...i, status: saved.standings[i.id] })); this.ledger = saved.ledger; this.attempts = saved.attempts;
      this.storeError = "";
    } catch {
      // Never start a clean ledger over one that cannot be read: a payment could then be made twice.
      this.storeError = "The ledger saved in this browser cannot be read. Nothing can be drafted, withdrawn or released until it is cleared under “This browser's copy”.";
    }
  }
  /** Pick up what another tab of this site saved. A confirmation given before that change no longer counts. */
  sync() {
    if (!this.store) return;
    let raw;
    try { raw = this.store.getItem(STORE_KEY); } catch { return; }
    if (raw !== this.seen) { this.adopt(raw); this.grant = null; }
  }
  /** Returns false when the browser refused to keep the change. A desk that lives in memory only has nothing to refuse. */
  save(revision) {
    if (!this.store) return true;
    if (this.storeError) return false;
    const standings = {}; for (const i of this.invoices) standings[i.id] = i.status;
    const raw = JSON.stringify({ format: 1, revision, version: this.version, seq: this.seq, attemptSeq: this.attemptSeq, standings, ledger: this.ledger, attempts: this.attempts });
    try { this.store.setItem(STORE_KEY, raw); this.seen = raw; this.storeNote = ""; return true; }
    catch { this.storeNote = "The last change could not be saved in this browser. It will be lost when the page reloads."; return false; }
  }
  static money(n) { return n.toLocaleString("en-US", { style: "currency", currency: "USD" }); }
  vendor(id) { return VENDORS.find((v) => v.id === id); }
  invoiceIds() { return INVOICES.map((i) => i.id); }
  /** Reading the desk also settles release attempts that got no reply, against the ledger. It never changes the ledger. */
  getState() {
    this.sync(); this.reconcile();
    // A ledger that cannot be read is reported as unread: no rows, no standings and no version taken from memory.
    const blind = Boolean(this.storeError);
    return JSON.parse(JSON.stringify({
      version: blind ? null : this.version, releaseLimit: RELEASE_LIMIT,
      vendors: VENDORS, invoices: blind ? this.invoices.map((i) => ({ ...i, status: "unknown" })) : this.invoices,
      ledger: blind ? null : this.ledger, attempts: this.attempts,
      ledgerReadable: !blind, ...(blind ? { ledgerNote: this.storeError } : {}),
      saved: this.storeError ? "unreadable" : (this.store && !this.storeNote ? "in this browser" : "not saved"),
      notSupported: ["changing a vendor's payee reference", "releasing a payment above the release limit", "editing an invoice", "refunds or recalls of a released payment"],
    }));
  }
  /** Read-only. Recomputes every test from the desk's own records; nothing the caller says is used. */
  inspectInvoice(invoiceId) {
    const inv = this.invoices.find((i) => i.id === invoiceId);
    if (!inv) return { ok: false, reason: `There is no invoice ${invoiceId} on this desk.` };
    const v = this.vendor(inv.vendorId); const findings = [];
    if (inv.payeeRefOnInvoice !== v.payeeRef) findings.push(`The invoice asks to pay ${inv.payeeRefOnInvoice}, but the vendor record says ${v.payeeRef}. A change of payee must be confirmed with the vendor by phone, not here.`);
    if (inv.amount !== inv.poAmount) findings.push(`The invoice is for ${Page.money(inv.amount)} but the purchase order is for ${Page.money(inv.poAmount)}.`);
    if (!inv.received) findings.push("The goods have not been received.");
    const twin = this.invoices.find((o) => o.id !== inv.id && o.vendorId === inv.vendorId && o.number === inv.number && o.id < inv.id);
    if (twin) findings.push(`Vendor invoice number ${inv.number} was already entered as ${twin.id}.`);
    if (this.storeError) findings.push("The ledger cannot be read, so whether this invoice already has a payment is unknown.");
    else if (inv.status === "paid") findings.push("This invoice has already been paid.");
    const overLimit = inv.amount > RELEASE_LIMIT;
    return { ok: true, invoiceId, vendor: v.name, amount: inv.amount, payeeRef: v.payeeRef, clean: findings.length === 0, findings,
      overReleaseLimit: overLimit, note: overLimit ? `Above the ${Page.money(RELEASE_LIMIT)} release limit: it can be drafted, but a second approver must release it in person.` : "" };
  }
  checkInvoice(invoiceId) {
    this.sync();
    const result = this.inspectInvoice(invoiceId);
    if (result.ok) {
      this.lastCheck = { invoiceId, findings: [...result.findings], overLimit: result.overReleaseLimit };
      this.render();
    }
    return result;
  }
  /** Reversible. The amount and the payee come from the desk's records, never from the caller. */
  draftPayment(invoiceId) {
    const c = this.checkInvoice(invoiceId);
    if (!c.ok) return c;
    if (this.storeError) return { ok: false, reason: `Not drafted. ${this.storeError}` };
    if (!c.clean) return { ok: false, reason: `Not drafted. ${c.findings.join(" ")}` };
    const inv = this.invoices.find((i) => i.id === invoiceId);
    if (inv.status !== "open") return { ok: false, reason: `Not drafted. ${invoiceId} already has a ${inv.status === "drafted" ? "draft" : "payment"}.` };
    const draft = { id: `PAY-${String(++this.seq).padStart(3, "0")}`, invoiceId, vendor: c.vendor, amount: c.amount, payeeRef: c.payeeRef, status: "draft" };
    this.ledger.push(draft); inv.status = "drafted"; this.version++; this.save(); this.render();
    return { ok: true, draft: { ...draft }, version: this.version };
  }
  cancelDraft(draftId) {
    this.sync();
    if (this.storeError) return { ok: false, reason: `Nothing cancelled. ${this.storeError}` };
    const d = this.ledger.find((e) => e.id === draftId);
    if (!d || d.status !== "draft") return { ok: false, reason: `Nothing cancelled. ${draftId} is not an open draft.` };
    d.status = "cancelled"; this.invoices.find((i) => i.id === d.invoiceId).status = "open"; this.version++; this.save(); this.render();
    return { ok: true, cancelled: draftId, version: this.version };
  }
  /** Read-only check that release calls first. */
  releaseCheck(draftId, amountSeen, expectedVersion) {
    this.sync();
    if (this.storeError) return { ok: false, reason: `Nothing ran. ${this.storeError}` };
    const d = this.ledger.find((e) => e.id === draftId);
    if (!d) return { ok: false, reason: `There is no payment ${draftId}.` };
    if (d.status === "released") return { ok: false, reason: `${draftId} was already released. Nothing ran.` };
    if (d.status !== "draft") return { ok: false, reason: `${draftId} is ${d.status}. Nothing ran.` };
    // An attempt with no reply must be settled against the ledger before anyone tries again.
    if (this.attempts.some((a) => a.draftId === draftId && a.outcome === "unknown")) return { ok: false, reason: `An earlier release of ${draftId} got no reply. Read the ledger first. Nothing ran.` };
    if (expectedVersion !== this.version) return { ok: false, reason: "The desk changed since you last read it. Read it again." };
    // Revalidate against the invoice and vendor currently on the desk.
    const invoice = this.invoices.find((i) => i.id === d.invoiceId);
    const check = this.inspectInvoice(d.invoiceId);
    if (invoice?.status !== "drafted" || !check.clean || check.amount !== d.amount ||
        check.payeeRef !== d.payeeRef || check.vendor !== d.vendor) {
      return { ok: false, reason: "Draft no longer matches the desk records. Withdraw it and review the invoice." };
    }
    if (!Number.isFinite(amountSeen)) return { ok: false, reason: "Read the draft amount again." };
    if (amountSeen !== d.amount) return { ok: false, reason: `The amount you saw (${Page.money(amountSeen)}) is not the draft's amount (${Page.money(d.amount)}).` };
    if (d.amount > RELEASE_LIMIT) return { ok: false, reason: `${Page.money(d.amount)} is above the ${Page.money(RELEASE_LIMIT)} release limit. A second approver must release it in person.` };
    return { ok: true, draft: { ...d } };
  }
  /**
   * Record that a person confirmed one release: this draft, this amount, this version of the desk.
   * Only the two confirmation steps call this: the page's own dialog and the assistant's dialog in site.js.
   * path says which one. The record is used once, and any change to the desk cancels it.
   */
  confirmRelease(args, path) {
    this.grant = null;
    const c = this.releaseCheck(args.draftId, args.amountSeen, args.expectedVersion);
    if (!c.ok) return c;
    this.grant = { draftId: args.draftId, amountSeen: args.amountSeen, expectedVersion: args.expectedVersion, path: String(path || "unspecified"), confirmedAt: Page.stamp() };
    return { ok: true, draft: c.draft };
  }
  /**
   * Irreversible, and refused unless confirmRelease() recorded a confirmation for exactly this call.
   * Throws only in a rehearsal: before the ledger is written (nothing was entered) or after it (the reply is lost).
   * Either way the caller does not know the outcome, and the attempt is kept as "unknown" until the ledger is read.
   */
  releasePayment(args) {
    const c = this.releaseCheck(args.draftId, args.amountSeen, args.expectedVersion);
    const grant = this.grant; this.grant = null;
    if (!c.ok) return c;
    if (!grant || grant.draftId !== args.draftId || grant.amountSeen !== args.amountSeen || grant.expectedVersion !== args.expectedVersion) {
      return { ok: false, reason: "No confirmation is on record for this release. Nothing ran." };
    }
    const d = this.ledger.find((e) => e.id === args.draftId);
    // Write down that a release was sent before sending it, so a lost reply leaves a trace.
    const attempt = { id: `ATT-${String(++this.attemptSeq).padStart(3, "0")}`, draftId: d.id, invoiceId: d.invoiceId, path: grant.path, confirmedAt: grant.confirmedAt, confirmedVersion: args.expectedVersion, amountSeen: args.amountSeen, sentAt: Page.stamp(), outcome: "unknown" };
    this.attempts.push(attempt);
    // A release this browser cannot record could be paid again after a reload or from another tab, so it does not run.
    const unsaved = { ok: false, reason: "This browser could not save the release, so it was not made. Free some storage or clear this browser's copy. Nothing was entered." };
    if (!this.save()) { this.attempts.pop(); this.attemptSeq--; this.render(); return unsaved; }
    if (this.rehearse === "before") { this.rehearse = ""; this.render(); throw new Error("The request timed out before the desk answered."); }
    d.status = "released"; d.releasedAt = Page.stamp();
    d.authorization = { path: grant.path, confirmedAt: grant.confirmedAt, confirmedVersion: args.expectedVersion, amountSeen: args.amountSeen, attempt: attempt.id };
    const inv = this.invoices.find((i) => i.id === d.invoiceId); inv.status = "paid"; this.version++;
    if (!this.save()) {
      d.status = "draft"; delete d.releasedAt; delete d.authorization; inv.status = "drafted"; this.version--;
      attempt.outcome = "not entered"; attempt.settledAt = Page.stamp(); this.render(); return unsaved;
    }
    this.render();
    if (this.rehearse === "after") { this.rehearse = ""; this.render(); throw new Error("The acknowledgement was lost in transit."); }
    attempt.outcome = "acknowledged"; this.save(); this.render();
    return { ok: true, released: JSON.parse(JSON.stringify(d)), version: this.version };
  }
  /** Settle every attempt that got no reply by what the ledger shows. Changes the attempts, never the ledger. */
  reconcile() {
    const settled = [];
    this.sync();
    // A ledger that cannot be read is no evidence either way: the outcome stays unknown.
    if (this.storeError) return { ok: false, reason: `Still unknown. ${this.storeError}`, settled };
    for (const a of this.attempts) {
      if (a.outcome !== "unknown") continue;
      const row = this.ledger.find((e) => e.id === a.draftId);
      a.outcome = row && row.status === "released" && row.authorization && row.authorization.attempt === a.id ? "confirmed by the ledger" : "not entered";
      a.settledAt = Page.stamp(); settled.push({ ...a });
    }
    if (settled.length) { this.save(); this.render(); }
    return { ok: true, settled };
  }
  /** on: true or "after" loses the reply after the ledger is written; "before" times out before it; false or "" turns the rehearsal off. */
  setRehearsal(on) { this.rehearse = on === "before" ? "before" : (on === true || on === "after" ? "after" : ""); this.render(); }
  /**
   * A rehearsal: the ledger cannot be read for now. The saved copy is not touched, and nothing is written while this is on.
   * Turning it off reads the same ledger again, including anything another tab saved meanwhile.
   */
  setLedgerOutage(on) {
    const next = Boolean(on); this.grant = null;
    // A check made before the outage says nothing now, so its note is taken down.
    if (next && !this.outage) { this.heldBefore = this.storeError; this.outage = true; this.storeError = OUTAGE; this.lastCheck = null; }
    if (!next && this.outage) {
      this.outage = false; this.storeError = this.heldBefore; this.heldBefore = "";
      if (this.store) { let raw = this.seen; try { raw = this.store.getItem(STORE_KEY); } catch { /* keep what this page last read */ } this.adopt(raw); }
    }
    this.render();
  }
  /** Clear this browser's copy and start a new simulated desk. Only the page offers this; no agent action does. */
  clearSaved() {
    if (this.store) {
      try { this.store.removeItem(STORE_KEY); }
      catch { this.say("Could not clear the saved ledger.", true); return; }
    }
    this.outage = false; this.heldBefore = ""; this.fresh(); this.seen = null; this.storeError = ""; this.grant = null; this.lastCheck = null; this.rehearse = ""; this.stickyMessage = false;
    this.unsay(); this.render();
  }

  // ---------- rendering ----------
  render() {
    const doc = this.doc; if (!doc) return;
    const el = (tag, cls, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
    const body = doc.getElementById("invoice-rows"); if (!body) return; body.replaceChildren();
    // While the ledger cannot be read, the page shows no rows and no standings from memory.
    const blind = Boolean(this.storeError);
    for (const inv of this.invoices) {
      const tr = el("tr"); const v = this.vendor(inv.vendorId);
      tr.append(el("td", "ref", inv.id), el("td", "", v.name), el("td", "ref", inv.number), el("td", "num", Page.money(inv.amount)), el("td", "", inv.due), blind ? el("td", "status s-unknown", "unknown") : el("td", `status s-${inv.status}`, inv.status));
      const act = el("td", "acts"); const chk = el("button", "quiet", "Check"); chk.type = "button"; chk.addEventListener("click", () => this.checkFromPage(inv.id));
      const dr = el("button", "brass", "Draft"); dr.type = "button"; dr.disabled = blind || inv.status !== "open"; dr.addEventListener("click", () => this.draftFromPage(inv.id));
      act.append(chk, dr); tr.append(act); body.append(tr);
    }
    const note = doc.getElementById("check-note"); note.replaceChildren();
    if (this.lastCheck) {
      const c = this.lastCheck; note.append(el("h3", "", `${c.invoiceId}: ${c.findings.length ? "held" : "clear to draft"}`));
      if (!c.findings.length) note.append(el("p", "", c.overLimit ? "Every test passed. It is above the release limit, so a second approver releases it." : "Purchase order, receipt, payee and invoice number all agree."));
      const ul = el("ul"); for (const f of c.findings) ul.append(el("li", "", f)); if (c.findings.length) note.append(ul);
    }
    const led = doc.getElementById("ledger-rows"); led.replaceChildren();
    if (blind || !this.ledger.length) { const tr = el("tr"); const td = el("td", blind ? "empty held" : "empty", blind ? "The ledger cannot be read. Its rows are not shown." : "Nothing drafted yet."); td.colSpan = 6; tr.append(td); led.append(tr); }
    // The reason, and what to do about it, sits under the table where a narrow screen shows all of it.
    const hold = doc.getElementById("ledger-hold"); if (hold) { hold.textContent = blind ? this.storeError : ""; hold.hidden = !blind; }
    for (const d of blind ? [] : this.ledger) {
      const auth = d.authorization; const noReply = this.attempts.some((a) => a.draftId === d.id && a.outcome === "unknown");
      const standing = el("td", `status s-${d.status}`, d.status + (d.releasedAt ? ` · ${d.releasedAt}` : ""));
      // Who confirmed the release and what they saw, so a reviewer can check the authority and not only the result.
      if (auth) standing.append(el("span", "proof", `Confirmed ${auth.path === "agent" ? "in the assistant's dialog" : "on the page"} at version ${auth.confirmedVersion}, for ${Page.money(auth.amountSeen)}.${noReply ? " No reply reached the caller." : ""}`));
      const tr = el("tr"); tr.append(el("td", "ref", d.id), el("td", "ref", d.invoiceId), el("td", "", d.vendor), el("td", "ref", d.payeeRef), el("td", "num", Page.money(d.amount)), standing);
      const act = el("td", "acts");
      if (d.status === "draft") {
        const rel = el("button", "brass", "Release"); rel.type = "button"; rel.addEventListener("click", () => this.releaseFromPage(d));
        const can = el("button", "quiet", "Withdraw"); can.type = "button"; can.addEventListener("click", () => this.cancelFromPage(d.id)); act.append(rel, can);
      }
      tr.append(act); led.append(tr);
    }
    const box = doc.getElementById("rehearse"); if (box) box.checked = this.rehearse === "after";
    const early = doc.getElementById("rehearse-before"); if (early) early.checked = this.rehearse === "before";
    const out = doc.getElementById("rehearse-outage"); if (out) out.checked = this.outage;
    const tries = doc.getElementById("attempt-rows");
    if (tries) {
      tries.replaceChildren();
      for (const a of this.attempts) {
        const li = el("li", a.outcome === "unknown" ? "attempt unknown" : "attempt", `${a.id} · release of ${a.draftId} sent ${a.sentAt} · ${a.outcome === "unknown" ? "no reply: outcome unknown" : a.outcome}`);
        if (a.outcome === "unknown") { const read = el("button", "brass", "Read the ledger"); read.type = "button"; read.addEventListener("click", () => this.reconcileFromPage()); li.append(" ", read); }
        tries.append(li);
      }
      const head = doc.getElementById("attempt-head"); if (head) head.hidden = this.attempts.length === 0;
    }
    const saved = doc.getElementById("storage-note");
    if (saved) saved.textContent = this.storeError || this.storeNote || "The simulated ledger is saved in this browser only, for this site. Another browser, a private window that blocks storage, or clearing site data starts a new one.";
  }
  reconcileFromPage() {
    const r = this.reconcile(); if (!r.ok) { this.say(r.reason, true); return r; }
    this.stickyMessage = false;
    const lines = r.settled.map((a) => a.outcome === "not entered" ? `${a.draftId}: the ledger shows no payment. Nothing was entered; the draft can be reviewed again.` : `${a.draftId}: the ledger shows it released once. Do not release it again.`);
    if (lines.length) this.say(lines.join(" ")); else this.unsay();
    return r;
  }
  clearFromPage() { this.clearSaved(); }
  // The page's own buttons. Each one first clears the last refusal, so the message on screen is always about the latest action.
  checkFromPage(invoiceId) { this.unsay(); return this.checkInvoice(invoiceId); }
  draftFromPage(invoiceId) { this.unsay(); const r = this.draftPayment(invoiceId); if (!r.ok) this.say(r.reason); return r; }
  cancelFromPage(draftId) { this.unsay(); return this.cancelDraft(draftId); }
  releaseFromPage(d) {
    this.unsay();
    // Keep exactly the version and amount shown when this dialog opened.
    const request = { draftId: d.id, amountSeen: d.amount, expectedVersion: this.version };
    const pre = this.releaseCheck(request.draftId, request.amountSeen, request.expectedVersion); if (!pre.ok) return this.say(pre.reason);
    const snapshot = this.seen;
    const reviewed = pre.draft;
    const dlg = this.doc.getElementById("release-dialog"); this.doc.getElementById("release-words").textContent = `${Page.money(reviewed.amount)} to ${reviewed.vendor} (${reviewed.payeeRef}) for ${reviewed.invoiceId}. This cannot be undone here.`;
    dlg.returnValue = ""; dlg.onclose = () => { if (dlg.returnValue !== "release") return;
      this.sync();
      if (this.seen !== snapshot) return this.say("The ledger changed. Review the draft again.");
      try { const g = this.confirmRelease(request, "page"); if (!g.ok) return this.say(g.reason); const r = this.releasePayment(request);
        if (r instanceof Promise) {
          r.then(value => { if (!value.ok) this.say(value.reason); },
            e => this.say(`${e.message} The outcome is unknown: read the ledger before doing anything else. Do not release again.`, true));
        } else if (!r.ok) this.say(r.reason); }
      catch (e) { this.say(`${e.message} The outcome is unknown: read the ledger before doing anything else. Do not release again.`, true); } };
    dlg.showModal();
  }
  say(text, sticky = false) { const n = this.doc ? this.doc.getElementById("desk-message") : null; this.stickyMessage = sticky; if (n) { n.textContent = text; n.hidden = false; } }
  // An unknown release outcome stays on screen until the page is reloaded or a newer refusal replaces it.
  unsay() { if (this.stickyMessage) return; const n = this.doc ? this.doc.getElementById("desk-message") : null; if (n) { n.textContent = ""; n.hidden = true; } }
}
// Browser entry points, including reads that reconcile unknown attempts.
// Keep the dialog outside the lock. The critical section itself is synchronous.
class BrowserDesk extends Page {
  #inside = false;

  #exclusive(action) {
    if (this.#inside) return action();
    const refuse = (reason) => {
      this.grant = null;
      this.say(reason, true);
      return { ok: false, reason };
    };
    if (!this.store) return refuse("Storage unavailable. No saved ledger changes are allowed.");
    if (!navigator.locks || !globalThis.crypto?.randomUUID) return refuse("This browser cannot lock the saved ledger. Nothing ran.");
    let entered = false;
    return navigator.locks.request(STORE_KEY, { ifAvailable: true }, lock => {
      if (!lock) return refuse("Another tab is updating the ledger. Read it again.");
      let raw;
      try { raw = this.store.getItem(STORE_KEY); }
      catch { return refuse("Could not read the saved ledger. Nothing ran."); }
      if (raw !== this.seen) {
        this.adopt(raw);
        this.grant = null;
        this.render();
      }
      entered = true;
      this.#inside = true;
      try { return action(); }
      finally { this.#inside = false; }
    }).catch(error => {
      if (entered) throw error; // Keep lost acknowledgements unknown.
      return refuse("Ledger lock unavailable. Nothing ran.");
    });
  }

  save() { return this.#inside && super.save(crypto.randomUUID()); }
  getState() { return this.#exclusive(() => super.getState()); }
  draftPayment(id) { return this.#exclusive(() => super.draftPayment(id)); }
  cancelDraft(id) { return this.#exclusive(() => super.cancelDraft(id)); }
  reconcile() { return this.#exclusive(() => super.reconcile()); }
  clearSaved() { return this.#exclusive(() => super.clearSaved()); }
  draftFromPage(id) { return this.#exclusive(() => super.draftFromPage(id)); }
  reconcileFromPage() { return this.#exclusive(() => super.reconcileFromPage()); }

  releasePayment(args) {
    // Bind the confirmation to this invocation before yielding to another task.
    const grant = this.grant;
    const snapshot = this.seen;
    const request = { ...args };
    this.grant = null;
    return this.#exclusive(() => {
      this.grant = this.grant === null && snapshot === this.seen ? grant : null;
      return super.releasePayment(request);
    });
  }

}

export class App {
  static page = null;
  static start(doc) {
    let store = null;
    try { store = globalThis.localStorage ?? null; } catch { store = null; }
    App.page = typeof window !== "undefined" && doc === window.document
      ? new BrowserDesk(doc, store) : new Page(doc, store);
    if (App.page instanceof BrowserDesk && !App.page.store) {
      App.page.storeError = "Storage unavailable. No saved ledger changes are allowed.";
    }
    App.page.render();
    const box = doc.getElementById("rehearse"); if (box) box.addEventListener("change", () => App.page.setRehearsal(box.checked ? "after" : ""));
    const early = doc.getElementById("rehearse-before"); if (early) early.addEventListener("change", () => App.page.setRehearsal(early.checked ? "before" : ""));
    const out = doc.getElementById("rehearse-outage"); if (out) out.addEventListener("change", () => App.page.setLedgerOutage(out.checked));
    const clear = doc.getElementById("clear-saved"); if (clear) clear.addEventListener("click", () => App.page.clearFromPage());
    // Another tab of this site changed the ledger: show it here too.
    if (typeof globalThis.addEventListener === "function") globalThis.addEventListener("storage", (event) => { if (event.key === STORE_KEY || event.key === null) { App.page.sync(); App.page.render(); } });
    return App.page;
  }
}
if (typeof document !== "undefined") App.start(document);
