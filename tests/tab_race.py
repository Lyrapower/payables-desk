"""Run with Python Playwright and Chromium. Uses only the local demo."""
import asyncio
import functools
import http.server
import os
import threading
from pathlib import Path

from playwright.async_api import async_playwright


async def run(url):
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=os.getenv("CHROMIUM"))
        context = await browser.new_context()
        tabs = [await context.new_page() for _ in range(2)]
        for page in tabs:
            await page.goto(url)
            await page.evaluate("async () => {window.desk = (await import('./script.js')).App.page}")
        a, b = tabs
        draft = await a.evaluate("desk.draftPayment('INV-2042')")
        assert draft["ok"], draft
        for page in tabs:
            ok = await page.evaluate("""version => {
              window.args = {draftId:'PAY-001',amountSeen:620,expectedVersion:version};
              const approved = desk.confirmRelease(args, 'page').ok;
              const set = Storage.prototype.setItem;
              Storage.prototype.setItem = function(key, value) {
                if (key === 'payables-desk.ledger.v1' && !window.paused) {
                  window.paused = true;
                  const until = performance.now()+200;
                  while (performance.now()<until) {}
                }
                return set.call(this,key,value);
              };
              return approved;
            }""", draft["version"])
            assert ok
        replies = await asyncio.gather(*(p.evaluate("desk.releasePayment(args)") for p in tabs))
        await b.reload()
        snapshot = await b.evaluate("async () => (await import('./script.js')).App.page.getState()")
        wins = sum(bool(r["ok"]) for r in replies)
        print("successes", wins, "attempts", len(snapshot["attempts"]), "ledger", len(snapshot["ledger"]))
        assert wins == 1 and len(snapshot["attempts"]) == len(snapshot["ledger"]) == 1
        assert snapshot["ledger"][0]["status"] == "released"
        assert not (await a.evaluate("desk.releasePayment(args)"))["ok"]
        # Hold a real Web Lock in another tab. Every writing entry point must refuse.
        await b.evaluate("""() => new Promise(ready => {
          navigator.locks.request('payables-desk.ledger.v1', () =>
            new Promise(done => { window.unlock = done; ready(true); }));
        })""")
        before = await a.evaluate("JSON.stringify(localStorage)")
        for action in ["clearSaved()", "cancelDraft('PAY-001')", "getState()",
                       "reconcile()", "draftPayment('INV-2048')", "releasePayment(args)"]:
            assert not (await a.evaluate("desk." + action))["ok"], action
        assert before == await a.evaluate("JSON.stringify(localStorage)")
        await b.evaluate("unlock()")
        await a.evaluate("desk.clearSaved()")
        assert (await a.evaluate("desk.draftFromPage('INV-2042')"))["ok"]
        await a.evaluate("desk.releaseFromPage(desk.ledger[0])")
        await b.evaluate("async () => {window.desk = (await import('./script.js')).App.page}")
        await b.evaluate("desk.clearSaved()")
        assert (await b.evaluate("desk.draftPayment('INV-2042')"))["ok"]
        await a.locator('#release-dialog [value=release]').click()
        await a.wait_for_function("document.querySelector('#desk-message').textContent.includes('changed')")
        assert (await b.evaluate("desk.getState()"))["attempts"] == []
        await a.evaluate("desk.releaseFromPage(desk.ledger[0])")
        await a.locator('#release-dialog [value=release]').click()
        await a.wait_for_function("desk.ledger[0].status === 'released'")
        assert len((await b.evaluate("desk.getState()"))["attempts"]) == 1
        await a.evaluate("Object.defineProperty(navigator, 'locks', {value: undefined})")
        assert not (await a.evaluate("desk.draftPayment('INV-2048')"))["ok"]
        print("Contention, stale dialog, fresh confirmation and missing locks checked")
        await browser.close()


if __name__ == "__main__":
    handler = functools.partial(http.server.SimpleHTTPRequestHandler,
                                directory=str(Path(__file__).resolve().parents[1]))
    with http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            asyncio.run(run(f"http://127.0.0.1:{server.server_port}/"))
        finally:
            server.shutdown()
