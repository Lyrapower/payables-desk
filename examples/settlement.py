"""One full settlement per booking. Offline SQLite reference, no provider calls."""
import sqlite3
import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

SCHEMA = """
CREATE TABLE booking(id TEXT PRIMARY KEY, intent TEXT UNIQUE NOT NULL,
    cents INTEGER NOT NULL CHECK(cents>0), currency TEXT NOT NULL, status TEXT NOT NULL);
CREATE TABLE recognition(booking TEXT PRIMARY KEY REFERENCES booking(id),
    intent TEXT UNIQUE NOT NULL, cents INTEGER NOT NULL, currency TEXT NOT NULL);
CREATE TABLE delivery(event TEXT PRIMARY KEY, booking TEXT NOT NULL,
    intent TEXT NOT NULL, cents INTEGER NOT NULL, currency TEXT NOT NULL);
CREATE TABLE outbox(booking TEXT PRIMARY KEY REFERENCES recognition(booking), kind TEXT NOT NULL);
"""


def settle(path, booking, event, intent, cents, currency):
    """Caller verifies source, account, signature and success, resolves booking internally.

    IDs are scoped to one provider account per database. Never accept the booking
    or expected currency from the webhook as the source of truth.
    """
    if (type(cents) is not int or not 0 < cents < 2**63 or
            not all(isinstance(x, str) and x.strip() == x and 0 < len(x) <= 255
                    for x in (booking, event, intent, currency))):
        raise ValueError("invalid normalized settlement")
    db = sqlite3.connect(path.as_uri() + "?mode=rw", uri=True, timeout=5)
    try:
        db.execute("PRAGMA foreign_keys = ON")
        with db:
            db.execute("BEGIN IMMEDIATE")
            expected = db.execute("SELECT intent,cents,currency,status FROM booking WHERE id=?",
                                  (booking,)).fetchone()
            facts = (intent, cents, currency)
            if not expected or expected[:3] != facts:
                return "REVIEW"
            seen = db.execute("SELECT booking,intent,cents,currency FROM delivery WHERE event=?",
                              (event,)).fetchone()
            if seen:
                return "REDELIVERY" if seen == (booking, *facts) else "REVIEW"
            prior = db.execute("SELECT booking,intent,cents,currency FROM recognition "
                               "WHERE booking=? OR intent=?", (booking, intent)).fetchall()
            if prior and prior != [(booking, *facts)]:
                return "REVIEW"
            if not prior and expected[3] not in ("awaiting_payment", "payment_processing"):
                return "REVIEW"
            db.execute("INSERT INTO delivery VALUES (?,?,?,?,?)", (event, booking, *facts))
            if prior:
                return "SAME_SETTLEMENT"
            db.execute("INSERT INTO recognition VALUES (?,?,?,?)", (booking, *facts))
            db.execute("UPDATE booking SET status='paid' WHERE id=?", (booking,))
            db.execute("INSERT INTO outbox VALUES (?, 'payment_recognized')", (booking,))
            return "RECOGNIZED"
    finally:
        db.close()


class Rehearsal(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name).resolve() / "simulation.db"
        self.db = sqlite3.connect(self.path, isolation_level=None)
        self.addCleanup(self.db.close)
        self.db.executescript(SCHEMA)
        self.db.executemany("INSERT INTO booking VALUES (?,?,620,'USD','payment_processing')",
                            [('A', 'pi_A'), ('B', 'pi_B')])

    def apply(self, event='e1', intent='pi_A', cents=620, currency='USD'):
        return settle(self.path, 'A', event, intent, cents, currency)

    def counts(self):
        return tuple(self.db.execute("SELECT count(*) FROM " + t).fetchone()[0]
                     for t in ('delivery', 'recognition', 'outbox'))

    def test_lost_reply_new_delivery_and_conflict(self):
        self.apply()  # discard response, reconnect on each call
        self.assertEqual(self.apply(), 'REDELIVERY')
        self.assertEqual(self.apply('e2'), 'SAME_SETTLEMENT')
        self.assertEqual(self.apply('e3', 'pi_other'), 'REVIEW')
        self.assertEqual(settle(self.path, 'B', 'e1', 'pi_B', 620, 'USD'), 'REVIEW')
        self.assertEqual(self.counts(), (2, 1, 1))

    def test_retry_replaced_intent(self):
        self.apply()
        self.db.execute("UPDATE booking SET intent='pi_retry' WHERE id='A'")
        self.assertEqual(self.apply('e2', 'pi_retry'), 'REVIEW')
        self.assertEqual(self.counts(), (1, 1, 1))

    def test_late_success_cannot_regress(self):
        for state in ('confirmed', 'refunded', 'cancelled', 'CANCELED', 'onchain_submitted'):
            self.db.execute("UPDATE booking SET status=? WHERE id='A'", (state,))
            self.assertEqual(self.apply(), 'REVIEW')
            self.assertEqual(self.db.execute("SELECT status FROM booking WHERE id='A'").fetchone()[0], state)
        self.assertEqual(self.counts(), (0, 0, 0))

    def test_bad_evidence(self):
        self.assertEqual(self.apply(cents=621), 'REVIEW')
        self.assertEqual(self.apply(currency='CAD'), 'REVIEW')
        with self.assertRaises(ValueError):
            self.apply(cents=True)
        self.assertEqual(self.counts(), (0, 0, 0))

    def test_rollback_before_commit(self):
        self.db.execute("CREATE TRIGGER stop BEFORE INSERT ON outbox BEGIN SELECT RAISE(ABORT,'stop'); END")
        with self.assertRaises(sqlite3.IntegrityError):
            self.apply()
        self.assertEqual(self.counts(), (0, 0, 0))
        self.db.execute("DROP TRIGGER stop")
        self.assertEqual(self.apply(), 'RECOGNIZED')

    def test_concurrent_distinct_events(self):
        start = threading.Barrier(8)
        def submit(i):
            start.wait(timeout=10)
            return self.apply('event_' + str(i))
        with ThreadPoolExecutor(max_workers=8) as pool:
            results = list(pool.map(submit, range(8)))
        self.assertCountEqual(results, ['RECOGNIZED'] + ['SAME_SETTLEMENT'] * 7)
        self.assertEqual(self.counts(), (8, 1, 1))


if __name__ == '__main__':
    unittest.main(verbosity=2)
