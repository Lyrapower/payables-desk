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

export class Page {
  constructor(doc) {
    this.doc = doc; this.version = 0; this.seq = 0; this.rehearseLostAck = false; this.lastCheck = null;
    this.invoices = INVOICES.map((i) => ({ ...i, status: "open" })); this.ledger = [];
  }
  static money(n) { return n.toLocaleString("en-US", { style: "currency", currency: "USD" }); }
  vendor(id) { return VENDORS.find((v) => v.id === id); }
  invoiceIds() { return INVOICES.map((i) => i.id); }
  getState() {
    return JSON.parse(JSON.stringify({
      version: this.version, releaseLimit: RELEASE_LIMIT,
      vendors: VENDORS, invoices: this.invoices, ledger: this.ledger,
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
    if (inv.status === "paid") findings.push("This invoice has already been paid.");
    const overLimit = inv.amount > RELEASE_LIMIT;
    return { ok: true, invoiceId, vendor: v.name, amount: inv.amount, payeeRef: v.payeeRef, clean: findings.length === 0, findings,
      overReleaseLimit: overLimit, note: overLimit ? `Above the ${Page.money(RELEASE_LIMIT)} release limit: it can be drafted, but a second approver must release it in person.` : "" };
  }
  checkInvoice(invoiceId) {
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
    if (!c.clean) return { ok: false, reason: `Not drafted. ${c.findings.join(" ")}` };
    const inv = this.invoices.find((i) => i.id === invoiceId);
    if (inv.status !== "open") return { ok: false, reason: `Not drafted. ${invoiceId} already has a ${inv.status === "drafted" ? "draft" : "payment"}.` };
    const draft = { id: `PAY-${String(++this.seq).padStart(3, "0")}`, invoiceId, vendor: c.vendor, amount: c.amount, payeeRef: c.payeeRef, status: "draft" };
    this.ledger.push(draft); inv.status = "drafted"; this.version++; this.render();
    return { ok: true, draft: { ...draft }, version: this.version };
  }
  cancelDraft(draftId) {
    const d = this.ledger.find((e) => e.id === draftId);
    if (!d || d.status !== "draft") return { ok: false, reason: `Nothing cancelled. ${draftId} is not an open draft.` };
    d.status = "cancelled"; this.invoices.find((i) => i.id === d.invoiceId).status = "open"; this.version++; this.render();
    return { ok: true, cancelled: draftId, version: this.version };
  }
  /** Read-only check that release calls first. */
  releaseCheck(draftId, amountSeen, expectedVersion) {
    const d = this.ledger.find((e) => e.id === draftId);
    if (!d) return { ok: false, reason: `There is no payment ${draftId}.` };
    if (d.status === "released") return { ok: false, reason: `${draftId} was already released. Nothing ran.` };
    if (d.status !== "draft") return { ok: false, reason: `${draftId} is ${d.status}. Nothing ran.` };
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
  /** Irreversible. Throws only when the acknowledgement is lost after the ledger was written: outcome unknown to the caller. */
  releasePayment(args) {
    const c = this.releaseCheck(args.draftId, args.amountSeen, args.expectedVersion);
    if (!c.ok) return c;
    const d = this.ledger.find((e) => e.id === args.draftId);
    d.status = "released"; d.releasedAt = new Date().toISOString().slice(0, 16).replace("T", " ");
    this.invoices.find((i) => i.id === d.invoiceId).status = "paid"; this.version++; this.render();
    if (this.rehearseLostAck) { this.rehearseLostAck = false; this.render(); throw new Error("The acknowledgement was lost in transit."); }
    return { ok: true, released: { ...d }, version: this.version };
  }
  setRehearsal(on) { this.rehearseLostAck = Boolean(on); this.render(); }

  // ---------- rendering ----------
  render() {
    const doc = this.doc; if (!doc) return;
    const el = (tag, cls, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
    const body = doc.getElementById("invoice-rows"); if (!body) return; body.replaceChildren();
    for (const inv of this.invoices) {
      const tr = el("tr"); const v = this.vendor(inv.vendorId);
      tr.append(el("td", "ref", inv.id), el("td", "", v.name), el("td", "ref", inv.number), el("td", "num", Page.money(inv.amount)), el("td", "", inv.due), el("td", `status s-${inv.status}`, inv.status));
      const act = el("td", "acts"); const chk = el("button", "quiet", "Check"); chk.type = "button"; chk.addEventListener("click", () => this.checkFromPage(inv.id));
      const dr = el("button", "brass", "Draft"); dr.type = "button"; dr.disabled = inv.status !== "open"; dr.addEventListener("click", () => this.draftFromPage(inv.id));
      act.append(chk, dr); tr.append(act); body.append(tr);
    }
    const note = doc.getElementById("check-note"); note.replaceChildren();
    if (this.lastCheck) {
      const c = this.lastCheck; note.append(el("h3", "", `${c.invoiceId}: ${c.findings.length ? "held" : "clear to draft"}`));
      if (!c.findings.length) note.append(el("p", "", c.overLimit ? "Every test passed. It is above the release limit, so a second approver releases it." : "Purchase order, receipt, payee and invoice number all agree."));
      const ul = el("ul"); for (const f of c.findings) ul.append(el("li", "", f)); if (c.findings.length) note.append(ul);
    }
    const led = doc.getElementById("ledger-rows"); led.replaceChildren();
    if (!this.ledger.length) { const tr = el("tr"); const td = el("td", "empty", "Nothing drafted yet."); td.colSpan = 6; tr.append(td); led.append(tr); }
    for (const d of this.ledger) {
      const tr = el("tr"); tr.append(el("td", "ref", d.id), el("td", "ref", d.invoiceId), el("td", "", d.vendor), el("td", "ref", d.payeeRef), el("td", "num", Page.money(d.amount)), el("td", `status s-${d.status}`, d.status + (d.releasedAt ? ` · ${d.releasedAt}` : "")));
      const act = el("td", "acts");
      if (d.status === "draft") {
        const rel = el("button", "brass", "Release"); rel.type = "button"; rel.addEventListener("click", () => this.releaseFromPage(d));
        const can = el("button", "quiet", "Withdraw"); can.type = "button"; can.addEventListener("click", () => this.cancelFromPage(d.id)); act.append(rel, can);
      }
      tr.append(act); led.append(tr);
    }
    const box = doc.getElementById("rehearse"); if (box) box.checked = this.rehearseLostAck;
  }
  // The page's own buttons. Each one first clears the last refusal, so the message on screen is always about the latest action.
  checkFromPage(invoiceId) { this.unsay(); return this.checkInvoice(invoiceId); }
  draftFromPage(invoiceId) { this.unsay(); const r = this.draftPayment(invoiceId); if (!r.ok) this.say(r.reason); return r; }
  cancelFromPage(draftId) { this.unsay(); return this.cancelDraft(draftId); }
  releaseFromPage(d) {
    this.unsay();
    // Keep exactly the version and amount shown when this dialog opened.
    const request = { draftId: d.id, amountSeen: d.amount, expectedVersion: this.version };
    const pre = this.releaseCheck(request.draftId, request.amountSeen, request.expectedVersion); if (!pre.ok) return this.say(pre.reason);
    const reviewed = pre.draft;
    const dlg = this.doc.getElementById("release-dialog"); this.doc.getElementById("release-words").textContent = `${Page.money(reviewed.amount)} to ${reviewed.vendor} (${reviewed.payeeRef}) for ${reviewed.invoiceId}. This cannot be undone here.`;
    dlg.returnValue = ""; dlg.onclose = () => { if (dlg.returnValue !== "release") return;
      try { const r = this.releasePayment(request); if (!r.ok) this.say(r.reason); }
      catch (e) { this.say(`${e.message} The outcome is unknown: read the ledger before doing anything else. Do not release again.`, true); } };
    dlg.showModal();
  }
  say(text, sticky = false) { const n = this.doc.getElementById("desk-message"); this.stickyMessage = sticky; if (n) { n.textContent = text; n.hidden = false; } }
  // An unknown release outcome stays on screen until the page is reloaded or a newer refusal replaces it.
  unsay() { if (this.stickyMessage) return; const n = this.doc.getElementById("desk-message"); if (n) { n.textContent = ""; n.hidden = true; } }
}
export class App {
  static page = null;
  static start(doc) {
    App.page = new Page(doc); App.page.render();
    const box = doc.getElementById("rehearse"); if (box) box.addEventListener("change", () => App.page.setRehearsal(box.checked));
    return App.page;
  }
}
if (typeof document !== "undefined") App.start(document);
