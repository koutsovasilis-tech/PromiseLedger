import random
from database import get_db_connection

def seed_database():
    conn=get_db_connection()
    cur=conn.cursor()

    print("Starting new seed...")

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

    route_prototype=[
        ('Piraeus', 'Rotterdam', 2840.5, False, 0), ('Piraeus', 'Singapore', 5610.0, False, 0),
        ('Rotterdam', 'New York', 3320.0, False, 0), ('Shanghai', 'Los Angeles', 5680.5, False, 0),
        ('Piraeus', 'Alexandria', 515.0, True, 5000), ('Hamburg', 'Singapore', 8420.0, False, 0),
        ('Hong Kong', 'Long Beach', 6120.0, False, 0), ('Barcelona', 'Buenos Aires', 6150.0, True, 4300),
        ('Santos', 'Rotterdam', 5110.0, False, 0), ('Tokyo', 'Sydney', 3930.0, False, 0)
    ]

    route_ids=[]
    for o_port,d_port,distance,restrict,fee in route_prototype:
        cur.execute(
            "INSERT INTO routes (origin_port, destination_port, distance_nm, is_restricted, fee) VALUES (%s,%s,%s,%s,%s) RETURNING route_id;",
            (o_port,d_port,distance,restrict,fee)
        )
        route_id=cur.fetchone()[0]
        route_ids.append(route_id)
    print(f"{len(route_ids)} routes have been inserted succesfully.")

    supplier_prototype=[
            ('Piraeus Marine Bunkers', 37.942000, 23.646500), ('Rotterdam Europort Fuel', 51.916700, 4.500000),
            ('Singapore Strait Supply', 1.333300, 103.700000), ('Gibraltar Bay Fuels', 36.140800, -5.353600),
            ('Fujairah Gulf Marine', 25.128800, 56.326500), ('Hamburg Bunker Hub', 53.551100, 9.993700),
            ('Panama Canal Fuel Terminal', 9.130000, -79.722000), ('Houston Marine Services', 29.760400, -95.369800),
            ('Shanghai Port Bunkering', 31.230400, 121.473700), ('Suez Canal Energy Point', 30.585200, 32.265400)
    ]
    
    for name, lat, lon in supplier_prototype:
        cur.execute(
            "INSERT INTO suppliers (supplier_name, port_location_latitude, port_location_longitude) VALUES (%s, %s, %s);",
            (name, lat, lon)
        )
    print(f"{len(supplier_prototype)} suppliers have been inserted succesfully.")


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


    conn.commit()
    cur.close()
    conn.close()
    print("Database successfully seeded with matching relational data!")

if __name__ == "__main__":
    seed_database()


# =========================================================================
# SEED DATA SOURCES & ATTRIBUTION:
# 1. Seaport Names, Countries, and GPS Coordinates: 
#    Sourced from Upply Global Seaport Open Data Dataset (Available via 
#    https://opendata.upply.com/seaports and Humanitarian Data Exchange - HDX).
# 2. Global Port Locations & Maritime Infrastructure: 
#    Cross-referenced with IMF PortWatch Global Ports Database 
#    (Available via https://data.humdata.org/dataset/ports).
# 3. Bunkering Port and Fuel Cost Baselines: 
#    Informed by USDA Agricultural Transportation Open Data Platform 
#    (Daily Bunker Fuel Prices via https://agtransport.usda.gov).
# =========================================================================