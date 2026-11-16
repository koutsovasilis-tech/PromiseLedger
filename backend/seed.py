import random
from database import get_db_connection

def seed_database():
    conn = None
    try:
        conn = get_db_connection()
        cur = conn.cursor()

        print("Starting new seed...")

        # Clear existing data cleanly if re-seeding
        cur.execute("TRUNCATE TABLE trips, routes, vessels, suppliers, payment_plans RESTART IDENTITY CASCADE;")

        vessel_prototype = [
            ('MV Aegean Wing', 21, 90), ('MV Trident Strider', 19, 81),
            ('MV East Pearl', 22, 76), ('MV Horizon Feather', 18 , 85),
            ('MV Flying Strait', 20, 88), ('MV Delta Cruiser', 23, 91),
            ('MV Gliding Waves', 17, 86), ('MV Float Drifter', 26, 83),
            ('MV Crystal Nomad', 21, 88), ('MV Archipelago Cross', 23, 92)
        ]

        vessel_ids=[]
        for name, speed, efficiency in vessel_prototype:
            cur.execute(
                "INSERT INTO vessels(vessel_name,max_speed_knots,fuel_efficiency_rating) VALUES (%s,%s,%s) RETURNING vessel_id;",
                (name,speed,efficiency)
            )
            vessel_id=cur.fetchone()[0]
            vessel_ids.append(vessel_id)
        print(f"{len(vessel_ids)} vessels have been inserted succesfully.")

        route_prototype = [
            ('Piraeus', 'Rotterdam', 2840.5, False, 0, 128.50, 'B'), 
            ('Piraeus', 'Singapore', 5610.0, False, 0, 230.10, 'C'),
            ('Rotterdam', 'New York', 3320.0, False, 0, 150.20, 'B'), 
            ('Shanghai', 'Los Angeles', 5680.5, False, 0, 245.00, 'C'),
            ('Piraeus', 'Alexandria', 515.0, True, 5000, 25.40, 'A+ (Eco-Optimized)'), 
            ('Hamburg', 'Singapore', 8420.0, False, 0, 360.80, 'C'),
            ('Hong Kong', 'Long Beach', 6120.0, False, 0, 270.50, 'B'), 
            ('Barcelona', 'Buenos Aires', 6150.0, True, 4300, 275.00, 'B'),
            ('Santos', 'Rotterdam', 5110.0, False, 0, 220.10, 'A'), 
            ('Tokyo', 'Sydney', 3930.0, False, 0, 175.30, 'A')
        ]

        route_ids = []
        for o_port, d_port, distance, restrict, fee, co2_emissions, eco_rating in route_prototype:
            cur.execute(
                """
                INSERT INTO routes (origin_port, destination_port, distance_nm, is_restricted, fee, co2_emissions_tons, eco_rating) 
                VALUES (%s, %s, %s, %s, %s, %s, %s) 
                RETURNING route_id;
                """,
                (o_port, d_port, distance, restrict, fee, co2_emissions, eco_rating)
            )
            route_id = cur.fetchone()[0]
            route_ids.append(route_id)
            
        print(f"{len(route_ids)} routes have been inserted succesfully.")

        supplier_prototype = [
            ('Piraeus Marine Bunkers', 37.942000, 23.646500, 'VLSFO Fuel (per ton)', 580.50, 'sales@piraeusbunkers.gr', '+30 210 5550192'),
            ('Rotterdam Europort Fuel', 51.916700, 4.500000, 'Engine Oil SAE 40', 1250.00, 'orders@rotterdamfuel.nl', '+31 10 4398100'),
            ('Singapore Strait Supply', 1.333300, 103.700000, 'Navigation Radar Module', 4300.00, 'support@singaporesupply.sg', '+65 6221 8900'),
            ('Gibraltar Bay Fuels', 36.140800, -5.353600, 'VLSFO Fuel (per ton)', 595.00, 'sales@gibraltarfuels.gi', '+350 200 75000'),
            ('Fujairah Gulf Marine', 25.128800, 56.326500, 'Fresh Water Supply (per ton)', 45.00, 'water@fujairahmarine.ae', '+971 9 2228100'),
            ('Hamburg Bunker Hub', 53.551100, 9.993700, 'Engine Oil SAE 40', 1230.00, 'orders@hamburgbunkers.de', '+49 40 361230'),
            ('Panama Canal Fuel Terminal', 9.130000, -79.722000, 'Emergency Towing Line', 2100.00, 'deck@panamafuel.pa', '+507 272 4500'),
            ('Houston Marine Services', 29.760400, -95.369800, 'VLSFO Fuel (per ton)', 570.00, 'sales@houstonmarine.us', '+1 713 555 8900'),
            ('Shanghai Port Bunkering', 31.230400, 121.473700, 'Navigation Radar Module', 4150.00, 'support@shanghaibunker.cn', '+86 21 6321 0000'),
            ('Suez Canal Energy Point', 30.585200, 32.265400, 'Fresh Water Supply (per ton)', 48.50, 'ops@suezenergy.eg', '+20 65 339 0000')
        ]

        for name, lat, lon, product_item, price_eur, email, phone in supplier_prototype:
            cur.execute(
                """
                INSERT INTO suppliers (supplier_name, port_location_latitude, port_location_longitude, product_item, price_eur, email, phone) 
                VALUES (%s, %s, %s, %s, %s, %s, %s);
                """,
                (name, lat, lon, product_item, price_eur, email, phone)
            )
            
        print(f"{len(supplier_prototype)} suppliers have been inserted succesfully with catalog and contact data.")

        payment_plans_data = [
            ('Free Plan', 0.00, 'Basic routing, standard delays, 5 daily predictions'),
            ('Enterprise Premium', 299.99, 'Unlimited AI optimization, real-time eco-routing, priority support')
        ]

        cur.executemany(
            """
            INSERT INTO payment_plans (plan_name, price_monthly, features) 
            VALUES (%s, %s, %s) 
            ON CONFLICT (plan_name) DO NOTHING;
            """,
            payment_plans_data
        )
        print("Payment plans inserted successfully.")

        for _ in range(50):  # Generates 50 random trips
            random_vessel_id = random.choice(vessel_ids)
            random_route_id = random.choice(route_ids)
            
            fuel_consumed = round(random.uniform(120.0, 550.0), 2)
            estimated_cost = round(fuel_consumed * random.uniform(600.0, 750.0), 2)
            
            cur.execute(
                "INSERT INTO trips (vessel_id, route_id, fuel_consumed_tons, estimated_cost) VALUES (%s, %s, %s, %s);",
                (random_vessel_id, random_route_id, fuel_consumed, estimated_cost)
            )
        print("Inserted 50 randomized trips linked to valid vessels and routes.")

        # Commit everything together only if all steps succeed
        conn.commit()
        print("Database successfully seeded with matching relational data!")

    except Exception as e:
        if conn:
            conn.rollback()
        print(f"Error seeding database: {e}")
        raise
    finally:
        if conn:
            cur.close()
            conn.close()

if __name__ == "__main__":
    seed_database()