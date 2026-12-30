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
CREATE INDEX by_booking ON delivery(booking);
CREATE INDEX by_intent ON delivery(intent);
CREATE TABLE outbox(booking TEXT PRIMARY KEY REFERENCES recognition(booking), kind TEXT NOT NULL);
"""


def evidence(db, booking, facts):
    """Classify the retained records in the caller's transaction."""
    current = db.execute("SELECT intent,cents,currency,status FROM booking WHERE id=?",
                         (booking,)).fetchone()
    if not current or current[:3] != facts:
        return "inconsistent"
    keys = (booking, facts[0])
    prior = db.execute("SELECT booking,intent,cents,currency FROM recognition "
                       "WHERE booking=? OR intent=?", keys).fetchall()
    receipts = db.execute("SELECT DISTINCT booking,intent,cents,currency FROM delivery "
                          "WHERE booking=? OR intent=?", keys).fetchall()
    effect = db.execute("SELECT kind FROM outbox WHERE booking=?", (booking,)).fetchone()
    if not prior and not receipts and not effect and current[3] in (
            "awaiting_payment", "payment_processing"):
        return "pending"
    if (prior == receipts == [(booking, *facts)] and effect == ("payment_recognized",)
            and current[3] in ("paid", "onchain_pending", "onchain_submitted", "confirmed")):
        return current[3]
    return "inconsistent"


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
            facts = (intent, cents, currency)
            seen = db.execute("SELECT booking,intent,cents,currency FROM delivery WHERE event=?",
                              (event,)).fetchone()
            if seen and seen != (booking, *facts):
                return "REVIEW"

            # A receipt alone says nothing about the committed booking outcome.
            state = evidence(db, booking, facts)
            if state == "inconsistent":
                return "REVIEW"
            if seen:
                return "REVIEW" if state == "pending" else "REDELIVERY"
            if state != "pending":
                result = "SAME_SETTLEMENT"
            else:
                db.execute("INSERT INTO recognition VALUES (?,?,?,?)", (booking, *facts))
                db.execute("UPDATE booking SET status='paid' WHERE id=?", (booking,))
                db.execute("INSERT INTO outbox VALUES (?, 'payment_recognized')", (booking,))
                state = "paid"
                result = "RECOGNIZED"
            db.execute("INSERT INTO delivery VALUES (?,?,?,?,?)", (event, booking, *facts))

            # Even successful SQL statements can have their effects changed by a trigger.
            receipt = db.execute("SELECT booking,intent,cents,currency FROM delivery WHERE event=?",
                                 (event,)).fetchone()
            if (receipt != (booking, *facts) or
                    evidence(db, booking, facts) != state):
                db.rollback()
                return "REVIEW"
            return result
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

    def test_replay_uses_committed_booking_outcome(self):
        self.assertEqual(self.apply(), 'RECOGNIZED')
        self.db.execute("UPDATE booking SET status='confirmed' WHERE id='A'")
        self.assertEqual(self.apply('e2'), 'SAME_SETTLEMENT')
        for status in ('refunded', 'cancelled', 'payment_processing', 'unknown'):
            with self.subTest(status=status):
                self.db.execute("UPDATE booking SET status=? WHERE id='A'", (status,))
                self.assertEqual(self.apply(), 'REVIEW')
                self.assertEqual(self.apply('e3'), 'REVIEW')
                self.assertEqual(self.db.execute(
                    "SELECT status FROM booking WHERE id='A'").fetchone(), (status,))
        self.assertEqual(self.counts(), (2, 1, 1))

    def test_incomplete_or_conflicting_history_stays_untouched(self):
        for sql in ("DELETE FROM recognition", "DELETE FROM outbox", "DELETE FROM delivery",
                    "UPDATE delivery SET cents=1", "UPDATE recognition SET currency='CAD'",
                    "UPDATE outbox SET kind='unexpected'"):
            with self.subTest(sql=sql):
                self.assertEqual(self.apply(), "RECOGNIZED")
                self.db.execute(sql)
                before = list(self.db.iterdump())
                self.assertEqual(self.apply(), 'REVIEW')
                self.assertEqual(self.apply('e2'), 'REVIEW')
                self.assertEqual(list(self.db.iterdump()), before)
                self.db.executescript("DELETE FROM delivery; DELETE FROM outbox; "
                                      "DELETE FROM recognition; "
                                      "UPDATE booking SET status='payment_processing';")

    def test_silent_write_failure_rolls_back(self):
        self.db.execute("CREATE TRIGGER divert AFTER INSERT ON outbox BEGIN "
                        "UPDATE booking SET status='cancelled' WHERE id=NEW.booking; END")
        self.assertEqual(self.apply(), 'REVIEW')
        self.assertEqual(self.counts(), (0, 0, 0))
        self.assertEqual(self.db.execute("SELECT status FROM booking WHERE id='A'").fetchone(),
                         ('payment_processing',))

    def test_replay_cannot_silently_rewind_a_confirmed_booking(self):
        self.apply()
        self.db.execute("UPDATE booking SET status='confirmed' WHERE id='A'")
        self.db.execute("CREATE TRIGGER rewind AFTER INSERT ON delivery BEGIN "
                        "UPDATE booking SET status='paid' WHERE id=NEW.booking; END")
        self.assertEqual(self.apply('e2'), 'REVIEW')
        self.assertEqual(self.counts(), (1, 1, 1))
        self.assertEqual(self.db.execute("SELECT status FROM booking WHERE id='A'").fetchone(),
                         ('confirmed',))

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
