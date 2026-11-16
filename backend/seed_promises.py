import os
import random
from datetime import datetime, timedelta, timezone
import psycopg2
from dotenv import load_dotenv

load_dotenv()

COUNTERPARTIES = [
    ("Global Bulk Terminals", "supplier"),
    ("Nordic Chartering AG", "agent"),
    ("Aegean Logistics Ltd", "agent"),
    ("Pacific Energy Corp", "supplier"),
    ("Mediterranean Shipping Co", "agent"),
    ("Panama Canal Authority", "agent")
]

PORTS = ["Rotterdam", "Antwerp", "Piraeus", "Sydney", "Tokyo", "Barcelona", "Buenos Aires", "Singapore", "Houston"]
PROMISE_TYPES = ["berth", "eta"]

def seed_promises():
    print("Starting randomized promises seed...")
    
    # Bulletproof σύνδεση: Δοκιμάζει 3 διαφορετικά δίκτυα για να παρακάμψει το Docker DNS glitch
    urls_to_try = [
        "postgresql://maritime_user:password@db:5432/maritime_db",
        "postgresql://maritime_user:password@netcompany-hackathon-db-1:5432/maritime_db",
        "postgresql://maritime_user:password@127.0.0.1:5432/maritime_db"
    ]
    
    conn = None
    for url in urls_to_try:
        try:
            print(f"Δοκιμάζω σύνδεση στο: {url.split('@')[1]} ...")
            conn = psycopg2.connect(url)
            print("Επιτυχία!")
            break
        except Exception as e:
            print(f"Σφάλμα: {e}")
            continue
            
    if not conn:
        raise Exception("Απέτυχαν όλες οι προσπάθειες. Δες τα παραπάνω errors.")

    cur = conn.cursor()

    cur.executemany(
        "INSERT INTO counterparties (name, type) VALUES (%s, %s) ON CONFLICT (name, type) DO NOTHING;",
        COUNTERPARTIES
    )
    conn.commit()

    cur.execute("SELECT counterparty_id, name FROM counterparties;")
    cp_map = {name: cid for cid, name in cur.fetchall()}
    cp_ids = list(cp_map.values())

    now = datetime.now(timezone.utc)
    promises_data = []

    for _ in range(250):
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

    for _ in range(150):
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
    print("Successfully seeded 250 historical and 150 upcoming randomized promises for the ML model!")

if __name__ == "__main__":
    seed_promises()


"""
DATA PROVENANCE & REAL-WORLD REFERENCES FOR SEED_PROMISES.PY:
-----------------------------------------------------------------
1. Core Ports (Directly matching your original seed.py & routes table):
   - Rotterdam (Europe / Netherlands)
   - Piraeus (Europe / Greece)
   - Sydney (Australia)
   - Tokyo (Japan)
   - Barcelona (Spain / Mediterranean)
   - Buenos Aires (South America / Argentina)

2. Expanded Real-World Global Shipping Hubs:
   - Singapore (Primary Asian transshipment & container hub)
   - Antwerp (Major European port complementing Rotterdam)
   - Houston (Key North American energy & cargo shipping gateway)

3. Counterparties & Promise Types:
   - Simulated real-world agents and suppliers 
     (e.g., Global Bulk Terminals, Nordic Chartering AG, Aegean Logistics Ltd).
   - Lowercase types ('agent', 'supplier') and promise types ('berth', 'eta') 
     directly align with the static SQL baseline and ML delay prediction model.
"""