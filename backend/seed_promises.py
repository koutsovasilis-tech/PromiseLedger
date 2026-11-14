import os
import random
from datetime import datetime, timedelta, timezone
import psycopg2
from dotenv import load_dotenv

load_dotenv()

DATABASE_URL = os.getenv("DATABASE_URL", "postgresql://postgres@127.0.0.1:5432/maritime_db")

COUNTERPARTIES = [
    ("Global Bulk Terminals", "Terminal"),
    ("Nordic Chartering AG", "Charterer"),
    ("Aegean Logistics Ltd", "Agent"),
    ("Pacific Energy Corp", "Shipper"),
    ("Mediterranean Shipping Co", "Carrier"),
    ("Panama Canal Authority", "Authority")
]

PORTS = ["Rotterdam", "Sydney", "Tokyo", "Barcelona", "Buenos Aires", "Singapore", "Antwerp", "Houston"]
PROMISE_TYPES = ["BERTH_ARRIVAL", "CARGO_READY", "PILOT_ONBOARD", "BUNKER_START"]

def seed_promises():
    print("Starting randomized promises seed...")
    conn = psycopg2.connect(DATABASE_URL)
    cur = conn.cursor()

    cur.executemany(
        "INSERT INTO counterparties (name, type) VALUES (%s, %s) ON CONFLICT DO NOTHING;",
        COUNTERPARTIES
    )
    conn.commit()

    cur.execute("SELECT counterparty_id, name FROM counterparties;")
    cp_map = {name: cid for cid, name in cur.fetchall()}
    cp_ids = list(cp_map.values())

    cur.execute("TRUNCATE TABLE recommendations, promises RESTART IDENTITY CASCADE;")
    conn.commit()

    now = datetime.now(timezone.utc)
    promises_data = []

    for _ in range(40):
        cp_id = random.choice(cp_ids)
        port = random.choice(PORTS)
        p_type = random.choice(PROMISE_TYPES)
        
        days_ago = random.randint(1, 30)
        promised_t = now - timedelta(days=days_ago, hours=random.randint(0, 12))
        
        delay_hours = random.choices(
            [random.uniform(-2, 2), random.uniform(2, 8), random.uniform(8, 24)], 
            weights=[0.5, 0.3, 0.2]
        )[0]
        
        actual_t = promised_t + timedelta(hours=delay_hours)
        confidence = round(random.uniform(0.80, 0.99), 3)

        promises_data.append((cp_id, port, p_type, promised_t, actual_t, confidence))

    for _ in range(10):
        cp_id = random.choice(cp_ids)
        port = random.choice(PORTS)
        p_type = random.choice(PROMISE_TYPES)
        
        days_ahead = random.randint(1, 7)
        promised_t = now + timedelta(days=days_ahead, hours=random.randint(0, 12))
        
        actual_t = None  # Not yet occurred, ready for prediction testing
        confidence = round(random.uniform(0.85, 0.98), 3)

        promises_data.append((cp_id, port, p_type, promised_t, actual_t, confidence))

    cur.executemany(
        """
        INSERT INTO promises (counterparty_id, port, promise_type, promised_time, actual_time, extraction_confidence)
        VALUES (%s, %s, %s, %s, %s, %s)
        """,
        promises_data
    )

    conn.commit()
    cur.close()
    conn.close()
    print("Successfully seeded 40 historical and 10 upcoming randomized promises for the ML model!")

if __name__ == "__main__":
    seed_promises()


"""
DATA PROVENANCE & REAL-WORLD REFERENCES FOR SEED_PROMISES.PY:
-----------------------------------------------------------------
1. Core Ports (Directly matching your original seed.py & routes table):
   - Rotterdam (Europe / Netherlands)
   - Sydney (Australia)
   - Tokyo (Japan)
   - Barcelona (Spain / Mediterranean)
   - Buenos Aires (South America / Argentina)

2. Expanded Real-World Global Shipping Hubs:
   - Singapore (Primary Asian transshipment & container hub)
   - Antwerp (Major European port complementing Rotterdam)
   - Houston (Key North American energy & cargo shipping gateway)

3. Counterparties & Promise Types:
   - Simulated real-world charterers, terminal operators, and agents 
     (e.g., Global Bulk Terminals, Nordic Chartering AG, Aegean Logistics Ltd).
   - Promise types (BERTH_ARRIVAL, CARGO_READY, PILOT_ONBOARD, BUNKER_START) 
     directly align with the ML delay prediction model's feature expectations.
"""