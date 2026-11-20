# Φτιάχνει συνθετικό ιστορικό υποσχέσεων (σταθερό random seed, άρα πάντα τα ίδια δεδομένα):
#   python scripts/generate_seed_promises.py > init_db/05-seed_promises.sql
# Οι ώρες γράφονται σχετικά με τη στιγμή που δημιουργείται η βάση (now() + διάστημα), ώστε οι εκκρεμείς
# υποσχέσεις να είναι πάντα στο μέλλον. Προσθέστε --summary για να δείτε τι μαθαίνει το delay model.
import math
import random
import sys
from datetime import datetime, timedelta, timezone

SEED = 42
BASE = datetime(2026, 11, 13, tzinfo=timezone.utc)  # σταθερή "σημερινή" ημερομηνία → αναπαραγώγιμο
UTC = timezone.utc

# (όνομα, τύπος) → profile ανά λιμάνι: (πιθανότητα καθυστέρησης, μέση καθυστέρηση σε ώρες όταν αργεί)
PROFILES = {
    ("Delta Shipping Agents", "agent"):        {"Rotterdam": (0.10, 1.0), "Antwerp": (0.10, 1.0), "Piraeus": (0.15, 1.5)},   # αξιόπιστος
    ("Rotterdam Maritime Agency", "agent"):    {"Rotterdam": (0.80, 6.0), "Antwerp": (0.30, 2.0)},                           # αργεί συστηματικά στη Ροττερνταμ
    ("NorthSea Agents", "agent"):              {"Rotterdam": (0.50, 12.0), "Antwerp": (0.50, 12.0)},                         # άστατος, μεγάλες καθυστερήσεις
    ("Scheldt Marine Agency", "agent"):        {"Antwerp": (0.35, 3.0), "Rotterdam": (0.35, 3.0)},
    ("Hellenic Port Services", "agent"):       {"Piraeus": (0.25, 2.5)},
    ("Lion City Agency", "agent"):             {"Singapore": (0.20, 2.0)},
    ("EuroBunker BV", "supplier"):             {"Rotterdam": (0.40, 5.0), "Antwerp": (0.30, 4.0)},
    ("Aegean Fuel Supply", "supplier"):        {"Piraeus": (0.55, 8.0)},
    ("Pacific Bunkering", "supplier"):         {"Singapore": (0.15, 3.0)},
    # λίγα δεδομένα (δοκιμή shrinkage):
    ("Fastlane Agency", "agent"):              {"Rotterdam": (0.90, 10.0)},
}
# πόσες υποσχέσεις ανά (counterparty, port): οι "λίγα δεδομένα" παίρνουν 3
FEW = {("Fastlane Agency", "agent")}
PROMISE_TYPE = {"agent": ["berth", "berth", "berth", "eta"], "supplier": ["bunkers"]}
HOURS = [2, 6, 10, 14, 18, 22]


def generate(rng: random.Random):
    rows = []
    for (name, ctype), ports in PROFILES.items():
        for port, (p_late, mean_late) in ports.items():
            n = 3 if (name, ctype) in FEW else rng.randint(22, 32)
            for _ in range(n):
                day = BASE - timedelta(days=rng.randint(10, 360))
                promised = day.replace(hour=rng.choice(HOURS), minute=0, second=0, microsecond=0)
                if rng.random() < p_late:
                    delay_h = rng.expovariate(1.0 / mean_late) + 0.25   # αργεί: εκθετική κατανομή
                else:
                    delay_h = rng.gauss(0.0, 0.3)                       # στην ώρα (±λίγα λεπτά)
                actual = promised + timedelta(hours=delay_h)
                sent = promised - timedelta(hours=rng.randint(20, 72))
                rows.append((name, ctype, port, rng.choice(PROMISE_TYPE[ctype]), promised, actual, sent))
    # λίγες εκκρεμείς υποσχέσεις (χωρίς actual_time), στο μέλλον
    for name, ctype, port in [("Rotterdam Maritime Agency", "agent", "Rotterdam"),
                              ("Delta Shipping Agents", "agent", "Rotterdam"),
                              ("Fastlane Agency", "agent", "Rotterdam"),
                              ("Aegean Fuel Supply", "supplier", "Piraeus")]:
        promised = (BASE + timedelta(days=rng.randint(7, 10))).replace(hour=6, minute=0)
        rows.append((name, ctype, port, rng.choice(PROMISE_TYPE[ctype]), promised, None, BASE))
    return rows


def ts(d):
    if d is None:
        return "NULL"
    offset = math.floor((d - BASE).total_seconds())
    return f"now() + interval '{offset} seconds'"


def to_sql(rows) -> str:
    out = ["-- Synthetic promise history (not real agents). Timestamps are relative to the moment the database is created.\n",
           "INSERT INTO counterparties(name, type) VALUES"]
    out.append(",\n".join(f"  ('{n}', '{t}')" for n, t in PROFILES) + "\nON CONFLICT (name, type) DO NOTHING;\n")
    out.append("INSERT INTO promises(counterparty_id, port, promise_type, promised_time, actual_time, email_sent_at)")
    out.append("SELECT c.counterparty_id, v.port, v.ptype, v.promised::timestamptz, v.actual::timestamptz, v.sent::timestamptz")
    out.append("FROM (VALUES")
    out.append(",\n".join(f"  ('{n}', '{t}', '{p}', '{pt}', {ts(pr)}, {ts(ac)}, {ts(se)})"
                          for n, t, p, pt, pr, ac, se in rows))
    out.append(") AS v(cp_name, cp_type, port, ptype, promised, actual, sent)")
    out.append("JOIN counterparties c ON c.name = v.cp_name AND c.type = v.cp_type;")
    return "\n".join(out) + "\n"


def summary(rows):
    from pathlib import Path
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
    from app.services.delay_math import combine  # noqa: E402

    done = [r for r in rows if r[5] is not None]
    delays = {}
    for n, t, p, pt, pr, ac, _ in done:
        delays.setdefault((n, p), []).append((ac - pr).total_seconds() / 3600)
    port_prior = {}
    for (n, p), d in delays.items():
        port_prior.setdefault(p, []).extend(d)

    print(f"{len(done)} υποσχέσεις με αποτέλεσμα, {len(rows) - len(done)} εκκρεμείς\n")
    print(f"{'agent/supplier':28} {'port':10} {'n':>3} {'%late>15m':>9} {'raw p50':>8} {'model p50':>10} {'model p80':>10}")
    for (n, p), d in sorted(delays.items(), key=lambda x: (x[0][1], -sum(x[1]) / len(x[1]))):
        prior = [x for (nn, pp), dd in delays.items() if pp == p and nn != n for x in dd]
        p50, p80 = combine(d, prior, 5.0)
        late = 100 * sum(x > 0.25 for x in d) / len(d)
        raw50 = sorted(d)[len(d) // 2]
        print(f"{n:28} {p:10} {len(d):>3} {late:>8.0f}% {raw50:>8.2f} {p50:>10.2f} {p80:>10.2f}")


if __name__ == "__main__":
    data = generate(random.Random(SEED))
    if "--summary" in sys.argv:
        summary(data)
    else:
        sys.stdout.write(to_sql(data))
