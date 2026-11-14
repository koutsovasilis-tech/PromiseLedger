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
    fee NUMERIC(8,2)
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
    port_location_longitude NUMERIC(9,6)
);