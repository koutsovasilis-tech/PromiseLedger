INSERT INTO vessels(vessel_name,max_speed_knots,fuel_efficiency_rating) VALUES
('MV Aegean Wing', 21, 90),
('MV Trident Strider', 19, 81),
('MV East Pearl', 22, 76),
('MV Horizon Feather', 18 , 85),
('MV Flying Strait', 20, 88),
('MV Delta Cruiser', 23, 91),
('MV Gliding Waves', 17, 86),
('MV Float Drifter', 26, 83),
('MV Crystal Nomad', 21, 88),
('MV Archipelago Cross', 23, 92);

INSERT INTO routes (origin_port, destination_port, distance_nm, is_restricted, fee) VALUES
('Piraeus', 'Rotterdam', 2840.5, 'FALSE', 0),
('Piraeus', 'Singapore', 5610.0, 'FALSE', 0),
('Rotterdam', 'New York', 3320.0, 'FALSE', 0),
('Shanghai', 'Los Angeles', 5680.5, 'FALSE', 0),
('Piraeus', 'Alexandria', 515.0, 'TRUE', 5000),
('Hamburg', 'Singapore', 8420.0, 'FALSE', 0),
('Hong Kong', 'Long Beach', 6120.0, 'FALSE', 0),
('Barcelona', 'Buenos Aires', 6150.0, 'TRUE', 4300),
('Santos', 'Rotterdam', 5110.0, 'FALSE', 0),
('Tokyo', 'Sydney', 3930.0, 'FALSE', 0);

INSERT INTO suppliers (supplier_name, port_location_latitude, port_location_longitude) VALUES
('Piraeus Marine Bunkers', 37.942000, 23.646500),
('Rotterdam Europort Fuel', 51.916700, 4.500000),
('Singapore Strait Supply', 1.333300, 103.700000),
('Gibraltar Bay Fuels', 36.140800, -5.353600),
('Fujairah Gulf Marine', 25.128800, 56.326500),
('Hamburg Bunker Hub', 53.551100, 9.993700),
('Panama Canal Fuel Terminal', 9.130000, -79.722000),
('Houston Marine Services', 29.760400, -95.369800),
('Shanghai Port Bunkering', 31.230400, 121.473700),
('Suez Canal Energy Point', 30.585200, 32.265400);

INSERT INTO trips (vessel_id, route_id, fuel_consumed_tons, estimated_cost) VALUES
(1, 1, 145.50, 87300.00),
(2, 2, 310.20, 186120.00),
(3, 5, 28.40, 17040.00),
(4, 3, 195.00, 117000.00),
(5, 4, 290.80, 174480.00),
(6, 6, 450.10, 270060.00),
(7, 7, 330.50, 198300.00),
(8, 8, 345.00, 207000.00),
(9, 9, 280.00, 168000.00),
(10, 10, 210.40, 126240.00);

-- =========================================================================
-- SEED DATA SOURCES & ATTRIBUTION:
-- 1. Seaport Names, Countries, and GPS Coordinates: 
--    Sourced from Upply Global Seaport Open Data Dataset (Available via 
--    https://opendata.upply.com/seaports and Humanitarian Data Exchange - HDX).
-- 2. Global Port Locations & Maritime Infrastructure: 
--    Cross-referenced with IMF PortWatch Global Ports Database 
--    (Available via https://data.humdata.org/dataset/ports).
-- 3. Bunkering Port and Fuel Cost Baselines: 
--    Informed by USDA Agricultural Transportation Open Data Platform 
--    (Daily Bunker Fuel Prices via https://agtransport.usda.gov).
-- =========================================================================