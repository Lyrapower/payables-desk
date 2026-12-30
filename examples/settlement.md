# Replaying settlement evidence

Run `python3 -I -B examples/settlement.py` with Python 3.10+ and SQLite. Six tests use new, temporary databases with fictional records. There are no external services. This exercise covers one full settlement per booking in a single provider account. Split payments and refunds need separate accounting.

* The webhook adapter verifies the signature, event type, final status and provider account. Resolve the booking and amount from trusted records. Compare the actual received amount in minor units and currency to the original purchase. Missing mappings, mismatches and REVIEW go to operations for reconciliation. Never infer success from a timeout.
* The booking service owns the transaction. The event ID deduplicates delivery. The intent identifies settlement evidence. Booking uniqueness also catches a different intent for the same obligation. A late message cannot reset a terminal status. A second actual charge needs review even when the second recognition is blocked.
* A transaction records the receipt, recognition, status and a single outbox item together. The downstream worker should use a stable booking-scoped effect key, check fulfillment eligibility and reconcile uncertain external results. One outbox row cannot guarantee exactly one external effect.

SQLite serializes the writers in this example. For a production database use the database's transaction, row-locking and unique constraint mechanisms and test races against that database. Include account and tenant in keys for shared tables. Keep provider payloads and customer records out of logs. The example does not authenticate webhooks, contact a provider, fulfill a booking or change any application route.
