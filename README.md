# Marlowe & Finch · Payables Desk (v0.1.1, 2026-12-09)

An open agentic website for the Open Agentic Web Challenge. A fictional bindery's payables desk where no payment
moves because an agent says it is in order: every invoice is tested against the desk's own records, and the ledger
alone says what was paid. All firms, invoices and references are invented.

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
- No real model has driven the assistant. Clerk-to-controller delegation and the six sample queries are untested with a model.
- Hosted as a GitHub Pages project page (manifest read there on 2026-12-09). No second-origin peer network, so the spec's cross-site checks (section 6, items 4 to 6) are not demonstrated.
- Invalid-network, over-budget and denied-origin errors rely on the runtime and were not shown separately.
- Only Chromium was used here; Safari and a phone were not checked. The assistant panel still uses the runtime's default look.
- No video, screenshots for Devpost, or description text yet.
