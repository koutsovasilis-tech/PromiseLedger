CREATE TABLE vessels (
    vessel_id SERIAL PRIMARY KEY,
    vessel_name VARCHAR(100) NOT NULL,
    max_speed_knots DECIMAL(4,1),
    fuel_efficiency_rating INT
);

CREATE TABLE routes (
    route_id SERIAL PRIMARY KEY,
    origin_port VARCHAR(100) NOT NULL,
    destination_port VARCHAR(100) NOT NULL,
    distance_nm DECIMAL(8,2),
    is_restricted BOOLEAN,
    fee NUMERIC(8,2),
    co2_emissions_tons DECIMAL(8,2),
    eco_rating VARCHAR(10)
);

CREATE TABLE trips (
    trip_id SERIAL PRIMARY KEY,
    vessel_id INT REFERENCES vessels(vessel_id),
    route_id INT REFERENCES routes(route_id),
    fuel_consumed_tons NUMERIC(6,2),
    estimated_cost NUMERIC(10,2)
);

CREATE TABLE suppliers (
    supplier_id SERIAL PRIMARY KEY,
    supplier_name VARCHAR(100) NOT NULL,
    port_location_latitude NUMERIC(9,6),
    port_location_longitude NUMERIC(9,6),
    product_item VARCHAR(255),
    price_eur DECIMAL(10,2),
    email VARCHAR(255),
    phone VARCHAR(50)
);

CREATE TABLE payment_plans(
    plan_id SERIAL PRIMARY KEY,
    plan_name VARCHAR(50) UNIQUE NOT NULL,
    price_monthly DECIMAL(10,2) NOT NULL,
    features TEXT NOT NULL
);


-- Δημιουργία Read-Only Χρήστη για το LLM
CREATE USER ledger_ro WITH PASSWORD 'ledger_ro';
DO $$ BEGIN EXECUTE format('GRANT CONNECT ON DATABASE %I TO ledger_ro', current_database()); END $$;
GRANT USAGE ON SCHEMA public TO ledger_ro;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO ledger_ro;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO ledger_ro;
