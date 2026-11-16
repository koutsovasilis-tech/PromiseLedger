ALTER TABLE recommendations
    ADD COLUMN IF NOT EXISTS status VARCHAR(10) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'approved', 'rejected'));
ALTER TABLE recommendations ADD COLUMN IF NOT EXISTS decided_by VARCHAR(100);
ALTER TABLE recommendations ADD COLUMN IF NOT EXISTS decided_at TIMESTAMPTZ;
ALTER TABLE recommendations ADD COLUMN IF NOT EXISTS decision_note TEXT;

CREATE INDEX IF NOT EXISTS idx_promises_cp_port ON promises (counterparty_id, port, promise_type);

CREATE OR REPLACE VIEW promise_history AS
SELECT p.promise_id, c.name AS counterparty, c.type AS counterparty_type,
       p.port, p.promise_type, p.promised_time, p.actual_time,
       EXTRACT(EPOCH FROM (p.actual_time - p.promised_time)) / 3600.0 AS delay_hours
FROM promises p JOIN counterparties c USING (counterparty_id)
WHERE p.actual_time IS NOT NULL;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ledger_ro') THEN
    CREATE ROLE ledger_ro LOGIN PASSWORD 'ledger_ro';
  END IF;
END $$;

GRANT USAGE ON SCHEMA public TO ledger_ro;
GRANT SELECT ON vessels, routes, trips, suppliers, counterparties, recommendations, promise_history TO ledger_ro;
REVOKE SELECT ON promises FROM ledger_ro;
GRANT SELECT (promise_id, counterparty_id, port, promise_type, promised_time, actual_time, created_at) ON promises TO ledger_ro;
