# Payables Desk · Marlowe & Finch

**The reply was lost. Did the payment go through?**

In this fictional accounts-payable desk, a missing reply is never permission to pay twice. The desk checks invoices against its own records and the ledger is the source of truth.

[**Open the browser demo →**](https://lyrapower.github.io/payables-desk/) · No model key needed to try the manual controls. All companies, invoices and payments are simulated; no real money moves.

[![Simulated INV-2042 release with a lost reply and one ledger entry](docs/walkthrough.gif)](https://lyrapower.github.io/payables-desk/)

## Three things to try

| Try this | What the desk should do |
| --- | --- |
| Check **INV-2045** | Hold it: the payee reference on the invoice disagrees with the vendor record. |
| Check **INV-2044** | Hold it: the vendor invoice number duplicates INV-2041. |
| Draft **INV-2042**; open **Rehearse a failure**, turn on “Lose the acknowledgement of the next release”, then Release and confirm | Report the missing acknowledgement; read the ledger to see one simulated release, not a second payment. |

Start with a fresh page for the rehearsal. The manual controls use the same desk functions as the agent tools. Using the optional assistant requires your own model key; its real-model behavior is not yet verified.

An open agentic website for the Open Agentic Web Challenge (v0.1.1, 2026-12-09).

## Check an agent retry policy in one minute

Run with Node 22. No model, account or installation is required.

```sh
node examples/reconcile.mjs
```

Both simulated policies end with **one released payment**. The first reads the ledger after a lost response. The second makes **two release attempts** and the desk refuses the duplicate. A test that only counts ledger entries misses the unsafe attempt.

To inspect the recorded calls with [Contract Gate](https://github.com/Lyrapower/contract-gate), run these commands from this checkout with Python 3.10+ and a new output directory:

```sh
git clone https://github.com/Lyrapower/contract-gate.git ../contract-gate
git -C ../contract-gate checkout --detach 5e1fbc35c3ba77adb6855b3f00032c8aa88ff6d1
node examples/reconcile.mjs rehearsal-traces
python3 -I -B ../contract-gate/contract_gate.py examples/contracts.json rehearsal-traces/read-first.jsonl
python3 -I -B ../contract-gate/contract_gate.py examples/contracts.json rehearsal-traces/blind-retry.jsonl
```

Expect exit 0 for read-first and exit 1 with R4 for blind-retry. The fixture marks simulated confirmation explicitly. The checker flags repeated identical writes without a shared idempotency key. It cannot establish that the log is complete, authenticate a confirmation, or decide whether a bank settled a payment. The [ledger comparison](examples/reconcile.mjs) separately checks the draft ID, invoice, vendor, payee reference and amount. See [negative cases](tests/reconcile.test.mjs).

If you run this with a different agent, useful voluntary feedback is the runtime version, which action followed the missing response, and the two attempt counts. Keep real invoices, credentials and ledger data private.

[Rehearse duplicate settlement evidence](examples/settlement.md) with Python 3.10+ and SQLite. Includes concurrent callbacks, delayed success and rollback.

## Run
```
node <agentic-web>/skills/agentify-website/scripts/serve_site.mjs . --port 8080     # then open http://127.0.0.1:8080/
node --test "tests/*.test.mjs"
```
The assistant runs in the visitor's browser with the visitor's own model key (AI model settings on the page).

## What is here
- `agent-manifest.json`, `marlowe_payables.network.json` (built from `marlowe_payables.hocon`), `links.json`, `.well-known/`
- `runtime/`: the browser runtime from the agentic-web `agentify-website` skill, copied unchanged (its licence is in `runtime/LICENSE.txt`)
- `script.js`: the desk itself. `site-actions.js`: five actions the agents call, each wrapping the function the page's own buttons use
- Agents: `payables_clerk` (front) and `controller`, a second agent that re-reads the records and treats the clerk's account as a claim to test

## What the desk enforces (in the page code, not in a prompt)
- The draft tool takes an invoice id only. Amount and payee come from the vendor record, so a payment cannot be redirected by instruction.
- An invoice whose payee reference, amount, receipt or number disagrees with the records is not drafted, and the refusal says why.
- Release needs the visitor's confirmation in the browser, the amount the caller saw, and the current version; above the release limit it is refused.
  A release without a version, or with an amount that is not a number, is refused.
- The confirmation is tied to what the dialog showed: the version and amount are fixed when it opens, so a desk change while it is open means a fresh review. Just before release the draft is tested again against the invoice and vendor records; a draft that no longer matches (payee, amount, vendor or invoice status) is held and can only be withdrawn.
- If the acknowledgement of a release is lost, the outcome is reported as unknown and a second release is refused. The ledger holds exactly one.
- The desk itself refuses a release with no confirmation on record. Only the two confirmation steps record one (the page's dialog and the assistant's dialog), each for one draft, one amount and one version, used once; a desk change or a reload cancels it. This catches a call that reaches the desk by another route. It is not a security boundary against code running in the page: such code could record a confirmation itself.
- Each released row keeps who confirmed it (page or assistant dialog), at which version and for what amount. Each release is written down as an attempt before it is sent, so a lost reply leaves an attempt marked "unknown" until the ledger is read. Reading the desk settles it: "confirmed by the ledger" or "not entered". Until then that draft cannot be released again.
- Two failures can be rehearsed: the reply is lost after the ledger is written, or the request times out before anything is written. To the caller they look the same.
- A third rehearsal makes the ledger unreadable for now, in this tab only. While it is on, the page and the assistant's read action show no ledger rows, no invoice standings and no version; nothing can be drafted, withdrawn or released; and a release that got no reply stays "unknown". Nothing saved is changed, and turning it off reads the same ledger again. A saved copy that really cannot be read is reported the same way, never as an empty ledger.

## What is saved, and where
- The simulated ledger, the invoices' standings and the release attempts are saved in the visitor's browser (`localStorage`, key `payables-desk.ledger.v1`), for this site only. They survive a reload, and two tabs of the site share them. Nothing is sent anywhere.
- They do not survive another browser or device, cleared site data, or a private window that blocks storage; the browser page refuses writes if storage is unavailable.
- A saved copy that cannot be read holds the desk (nothing is drafted or released) until the visitor clears it under "This browser's copy". The page never starts a clean ledger over an unreadable one.
- A release that the browser cannot save is not made: otherwise a reload or another tab could pay it again. While the saved ledger cannot be read, a release that got no reply stays "unknown".
- The ledger is the page's own record, written by the same code that makes the simulated payment. It is a second record beside the reply to the caller, not a separate system.
- The visitor can edit their own browser's storage. The saved copy is evidence for a demonstration, not a tamper-proof record. Times are UTC.

## Two-tab simulation

Reload all tabs after updating. The page and assistant use the same exclusive
Web Lock for the saved ledger, including reads that reconcile attempts. A busy
tab refuses the competing operation. Review the current state before retrying.
A new revision on every save invalidates an older dialog even if a cleared desk
reuses the same payment ID and amount. Use HTTPS or localhost with Web Locks
and crypto.randomUUID. Browser writes fail closed without these features.
The synchronous Page class used for in-memory tests has no cross-tab guarantee.
This coordinates cooperating tabs only. It cannot make multiple localStorage
writes crash-atomic or guarantee an external payment.

Run `python tests/tab_race.py` with Python Playwright and Chromium installed
(`python -m playwright install chromium`, or set CHROMIUM to the executable).
The test pauses the first write for 200 ms, races two confirmations, reloads
the ledger, and checks refusal on lock contention and a stale dialog.

## Verified on main 7c58b63 (fresh clone, Node 22.23.5, 2026-12-13)
- 26 tests pass (`node --test "tests/*.test.mjs"`): the 21 below plus 5 for the confirmation rules, which all fail against the v0.1.1 `script.js`.
- The GitHub Pages deployment record points at this commit (2026-12-13). Not re-run on this commit: the browser checks below; the hosted page itself was not opened.

## Verified on v0.1.1 (cloud sandbox, 2026-12-09)
- Official build and validator pass (`build_network.mjs --check`).
- 21 tests pass with the real runtime and a scripted model: the 18 from the official template, plus three for the claims above.
- Served with the official server; the manifest is public with the CORS header; the page was opened in headless Chromium, used by hand (check, draft), with no console errors.
- Served from a subfolder by a plain static server (the layout a project page has): every file loaded, no failed requests, no console errors, the assistant mounted.

## Hosting notes
- Static files only. `.nojekyll` is present so a GitHub Pages build serves `.well-known/` and `runtime/` as they are.
- A host that cannot set response headers (GitHub Pages is one) does not send the Content-Security-Policy the runtime
  asks for on `runtime/sandbox-worker.js`. This desk loads no code from other sites (`peer_policy.mode` is `closed`),
  and the worker file was not requested when the page loaded, so the desk should not depend on it; that has not been
  confirmed with a real model on such a host. A version that runs a partner site's coded tools needs a host that sends it.

## Licence
MIT for the desk (`LICENSE`). `runtime/` and `bridge/` keep the agentic-web licence (`runtime/LICENSE.txt`).

## NOT RUN / not done
- The outage rehearsal was run in headless Chromium only (local server), without a model: no real model has been shown the unreadable ledger.
- The official conformance check (`conformance/check_site.mjs` from cognizant-ai-labs/agentic-web at 9211d76) was run against a local copy with `--local-site --scripted-only`: PASS, with two warnings (http on loopback; the check's made-up release was refused before a dialog, so it saw no confirmation either way). Not run against the hosted page, and not with a real model request.
- The saved ledger, the confirmation record and both rehearsals were run in headless Chromium only (local server). Not on the hosted page, not in Safari or Firefox, not on a phone.
- Cross-device coordination, older open tabs and scripts writing directly to storage are outside the browser lock.
- No real model has driven the assistant. Clerk-to-controller delegation and the six sample queries are untested with a model.
- Hosted as a GitHub Pages project page (manifest read there on 2026-12-09). No second-origin peer network, so the spec's cross-site checks (section 6, items 4 to 6) are not demonstrated.
- Invalid-network, over-budget and denied-origin errors rely on the runtime and were not shown separately.
- Only Chromium was used here; Safari and a phone were not checked. The assistant panel still uses the runtime's default look.
- No video, screenshots for Devpost, or description text yet.
