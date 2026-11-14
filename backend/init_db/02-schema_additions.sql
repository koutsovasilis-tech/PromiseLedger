CREATE TABLE IF NOT EXISTS counterparties (
    counterparty_id SERIAL PRIMARY KEY,
    name VARCHAR(150) NOT NULL,
    type VARCHAR(50) NOT NULL,
    UNIQUE (name, type)
);

CREATE TABLE IF NOT EXISTS promises (
    promise_id SERIAL PRIMARY KEY,
    counterparty_id INT REFERENCES counterparties(counterparty_id) ON DELETE CASCADE,
    port VARCHAR(100) NOT NULL,
    promise_type VARCHAR(50) NOT NULL,
    promised_time TIMESTAMPTZ NOT NULL,
    actual_time TIMESTAMPTZ,
    extraction_confidence NUMERIC(4,3),
    email_sent_at TIMESTAMPTZ,
    raw_email TEXT,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS recommendations (
    recommendation_id SERIAL PRIMARY KEY,
    promise_id INT REFERENCES promises(promise_id) ON DELETE CASCADE,
    vessel_id INT REFERENCES vessels(vessel_id) ON DELETE CASCADE,
    route_id INT REFERENCES routes(route_id) ON DELETE CASCADE,
    baseline_speed_knots NUMERIC(5,2),
    recommended_speed_knots NUMERIC(5,2),
    predicted_berth_time TIMESTAMPTZ,
    fuel_saved_tons NUMERIC(10,2),
    cost_saved_usd NUMERIC(12,2),
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);