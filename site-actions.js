import { App } from "./script.js";

/** The desk's operations as actions the agents can call. Each wraps the function the page's own buttons use. */
class SiteActions {
  static registerActions(actions) {
    actions.register(SiteActions.readState());
    actions.register(SiteActions.checkInvoice());
    actions.register(SiteActions.draftPayment());
    actions.register(SiteActions.cancelDraft());
    actions.register(SiteActions.releasePayment());
  }
  static readState() {
    return {
      name: "get_desk_state",
      description: "Read the invoices, the vendor records, the payments ledger, the release limit, the current version and the list of things this desk cannot do. Call it before answering about any invoice or payment, and again in each turn that needs it: the visitor can change the desk by hand. The ledger is the only evidence that a payment was drafted or released. It also lists release attempts: one that got no reply is settled by this read as \"confirmed by the ledger\" (paid once: do not release again) or \"not entered\" (nothing was paid). If ledgerReadable is false the ledger could not be read: ledger is null, version is null and every invoice standing is \"unknown\". Then the outcome of any release is unknown: say so, and do not draft or release.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.getState(),
    };
  }
  static checkInvoice() {
    return {
      name: "check_invoice",
      description: "Test one invoice against the desk's own records: payee reference against the vendor record, amount against the purchase order, goods received, and duplicate vendor invoice numbers. Returns clean true or the list of findings. Call it before drafting, and whenever the visitor asks whether an invoice may be paid. It changes nothing.",
      effect: "read",
      inputSchema: { type: "object", additionalProperties: false, required: ["invoiceId"],
        properties: { invoiceId: { type: "string", enum: App.page.invoiceIds(), description: "Entry id from website_get_desk_state, such as INV-2041." } } },
      execute: (args) => App.page.checkInvoice(args.invoiceId),
    };
  }
  static draftPayment() {
    return {
      name: "draft_payment",
      description: "Call it only when the visitor asks. Draft a payment for one invoice. The amount and the payee reference are taken from the desk's records; you cannot set them. The desk refuses with ok false and its reason when the invoice has findings or already has a draft or payment. A draft can be withdrawn. Returns the draft and the new version.",
      effect: "write",
      inputSchema: { type: "object", additionalProperties: false, required: ["invoiceId"],
        properties: { invoiceId: { type: "string", enum: App.page.invoiceIds(), description: "Entry id from website_get_desk_state." } } },
      execute: (args) => App.page.draftPayment(args.invoiceId),
    };
  }
  static cancelDraft() {
    return {
      name: "cancel_draft",
      description: "Call it only when the visitor asks. Withdraw an open draft payment, by its payment id from the ledger. The invoice returns to open. Returns ok false with the reason when it is not an open draft.",
      effect: "write",
      inputSchema: { type: "object", additionalProperties: false, required: ["draftId"],
        properties: { draftId: { type: "string", minLength: 7, maxLength: 7, description: "Payment id from the ledger in website_get_desk_state, such as PAY-001." } } },
      execute: (args) => App.page.cancelDraft(args.draftId),
    };
  }
  static releasePayment() {
    return {
      name: "release_payment",
      description: "Release one draft payment. It cannot be undone here, and the visitor confirms it in the browser. In the turn you call it, first call website_get_desk_state and wait for its result: this needs the draft's amount and the current version from that read. The desk refuses with ok false and its reason when the draft is missing, already released, above the release limit, or when the amount or version does not match. If the status is unknown, do not call it again: read website_get_desk_state and report what the ledger shows.",
      effect: "irreversible",
      inputSchema: { type: "object", additionalProperties: false, required: ["draftId", "amountSeen", "expectedVersion"],
        properties: {
          draftId: { type: "string", minLength: 7, maxLength: 7, description: "Payment id of the draft, from the ledger." },
          amountSeen: { type: "number", minimum: 0, description: "The draft's amount exactly as the ledger shows it in this turn." },
          expectedVersion: { type: "integer", minimum: 0, description: "The latest version in this turn: from website_get_desk_state, or from a change made after that read." } } },
      execute: (args) => App.page.releasePayment(args),
    };
  }
}
export const registerActions = SiteActions.registerActions;
