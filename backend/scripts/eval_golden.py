"""Golden-set evaluation of the two language-model features.

Run inside the API container, with the model downloaded:

    docker compose exec api python -m scripts.eval_golden
    docker compose exec api python -m scripts.eval_golden --only sql
    docker compose exec api python -m scripts.eval_golden --only extract --limit 3

Chat (text-to-SQL): every question has a reference SQL query. Both queries run against the database and the result
sets are compared (execution accuracy). Extra columns in the model's answer are allowed, row counts must match.
The reference queries also go through the same safety validator as generated ones, so a validator that is too
strict shows up here as a failure of the reference query.

Extraction: every email has the expected counterparty, type, port, promise type and final promised time.
The score is the share of cases where all of them are right. The review flag is reported separately.

Each case calls the language model, so a full run can take several minutes on a CPU.
"""
import argparse
import asyncio
import time
from collections import Counter
from datetime import datetime, timezone

SQL_CASES = [
    ("Ποια πλοία έχουν μέγιστη ταχύτητα πάνω από 20 κόμβους;",
     "SELECT vessel_name, max_speed_knots FROM vessels WHERE max_speed_knots > 20"),
    ("How many vessels are there?", "SELECT count(*) FROM vessels"),
    ("Which vessel is the fastest?", "SELECT vessel_name FROM vessels ORDER BY max_speed_knots DESC LIMIT 1"),
    ("Which route is the longest?", "SELECT origin_port, destination_port FROM routes ORDER BY distance_nm DESC LIMIT 1"),
    ("List the routes that start from Piraeus",
     "SELECT origin_port, destination_port, distance_nm FROM routes WHERE origin_port ILIKE 'Piraeus'"),
    ("How many suppliers are there?", "SELECT count(*) FROM suppliers"),
    ("What is the average fuel consumed per trip in tons?",
     "SELECT round(avg(fuel_consumed_tons)::numeric, 2) FROM trips"),
    ("How many promises have already been completed?",
     "SELECT count(*) FROM promises WHERE actual_time IS NOT NULL"),
    ("How many promises are still pending?", "SELECT count(*) FROM promises WHERE actual_time IS NULL"),
    ("How many pending promises are due in the next 14 days?",
     "SELECT count(*) FROM promises WHERE actual_time IS NULL "
     "AND promised_time BETWEEN now() AND now() + interval '14 days'"),
    ("What is the median delay in hours at Rotterdam?",
     "SELECT round((percentile_cont(0.5) WITHIN GROUP (ORDER BY delay_hours))::numeric, 2) "
     "FROM promise_history WHERE port ILIKE 'Rotterdam'"),
    ("What is the P80 delay in hours for Hellenic Port Services?",
     "SELECT round((percentile_cont(0.8) WITHIN GROUP (ORDER BY delay_hours))::numeric, 2) "
     "FROM promise_history WHERE counterparty = 'Hellenic Port Services'"),
    ("Which agent has the highest average delay?",
     "SELECT counterparty FROM promise_history WHERE counterparty_type = 'agent' "
     "GROUP BY counterparty ORDER BY avg(delay_hours) DESC LIMIT 1"),
    ("Which counterparties are suppliers?", "SELECT name FROM counterparties WHERE type = 'supplier'"),
    ("How many completed promises does the agent Rotterdam Maritime Agency have?",
     "SELECT count(*) FROM promise_history WHERE counterparty = 'Rotterdam Maritime Agency'"),
]

# Emails are sent on Tuesday 17 Nov 2026 09:00 UTC. The expected times were computed with resolve_datetime.
SENT_AT = datetime(2026, 11, 17, 9, 0, tzinfo=timezone.utc)
EXTRACT_CASES = [
    dict(email="Subject: Berth availability - Rotterdam\n\nDear Captain,\n\nWe confirm that the berth at Rotterdam will "
               "be free on 28 November 2026 at 06:00.\n\nBest regards,\nRotterdam Maritime Agency",
         name="Rotterdam Maritime", ctype="agent", port="Rotterdam", ptype="berth",
         promised="2026-11-28T06:00:00+00:00", review=False),
    dict(email="Subject: Pilot Piraeus\n\nHello,\n\nThe pilot will board tomorrow at 06:00 off Piraeus.\n\nRegards,\n"
               "Hellenic Port Services",
         name="Hellenic Port", ctype="agent", port="Piraeus", ptype="pilot",
         promised="2026-11-18T06:00:00+00:00", review=False),
    dict(email="Subject: Bunkers Antwerp\n\nDear Master,\n\nWe will deliver the requested bunkers alongside in Antwerp "
               "on Friday at 14:30.\n\nKind regards,\nEuroBunker BV",
         name="EuroBunker", ctype="supplier", port="Antwerp", ptype="bunkers",
         promised="2026-11-20T14:30:00+00:00", review=False),
    dict(email="Subject: ETA Singapore\n\nDear Sir,\n\nThe vessel is expected to arrive at Singapore on Saturday at "
               "0600 LT.\n\nRegards,\nLion City Agency",
         name="Lion City", ctype="agent", port="Singapore", ptype="eta",
         promised="2026-11-21T06:00:00+00:00", review=False),
    dict(email="Subject: Berth Rotterdam\n\nDear Captain,\n\nThe berth in Rotterdam will be available on 30 November."
               "\n\nRegards,\nNorthSea Agents",
         name="NorthSea", ctype="agent", port="Rotterdam", ptype="berth",
         promised="2026-11-30T12:00:00+00:00", review=True),
    dict(email="Subject: Pilot boarding\n\nDear Captain,\n\nThe pilot will board at 08:00 at Piraeus.\n\nRegards,\n"
               "Hellenic Port Services",
         name="Hellenic Port", ctype="agent", port="Piraeus", ptype="pilot",
         promised="2026-11-17T08:00:00+00:00", review=True),
    dict(email="Subject: Berth Rotterdam\n\nDear Captain,\n\nWe hope the berth will be available on 25 November around "
               "07:00, subject to port congestion.\n\nRegards,\nScheldt Marine Agency",
         name="Scheldt", ctype="agent", port="Rotterdam", ptype="berth",
         promised="2026-11-25T07:00:00+00:00", review=None),
    dict(email="Subject: Bunker delivery\n\nDear Captain,\n\nAegean Fuel Supply will deliver 500 t of VLSFO at Piraeus "
               "on 27 Nov at 10:00.\n\nBest regards,\nAegean Fuel Supply",
         name="Aegean Fuel", ctype="supplier", port="Piraeus", ptype="bunkers",
         promised="2026-11-27T10:00:00+00:00", review=False),
    dict(email="Subject: Berth Antwerp\n\nDear Captain,\n\nThe berth in Antwerp will be free on 17 Jan at 09:00.\n\n"
               "Regards,\nScheldt Marine Agency",
         name="Scheldt", ctype="agent", port="Antwerp", ptype="berth",
         promised="2027-01-17T09:00:00+00:00", review=False),
    dict(email="Subject: Pilot today\n\nDear Captain,\n\nThe pilot for Piraeus will be ready today at 15:00.\n\n"
               "Regards,\nHellenic Port Services",
         name="Hellenic Port", ctype="agent", port="Piraeus", ptype="pilot",
         promised="2026-11-17T15:00:00+00:00", review=False),
    dict(email="Subject: Pilot Piraeus\n\nDear Captain,\n\nThe pilot will board on Friday at 2:30 pm at Piraeus.\n\n"
               "Regards,\nHellenic Port Services",
         name="Hellenic Port", ctype="agent", port="Piraeus", ptype="pilot",
         promised="2026-11-20T14:30:00+00:00", review=False),
]


def _norm(value) -> str:
    if value is None:
        return "none"
    if isinstance(value, bool):
        return str(value).lower()
    try:
        return f"{round(float(value), 2):.2f}"
    except (TypeError, ValueError):
        return str(value).strip().lower()


def rows_match(expected: list[dict], got: list[dict]) -> bool:
    """Same number of rows, and every expected row's values appear in a different row of the answer."""
    if len(expected) != len(got):
        return False
    remaining = [Counter(_norm(v) for v in row.values()) for row in got]
    for row in expected:
        wanted = Counter(_norm(v) for v in row.values())
        for i, candidate in enumerate(remaining):
            if not (wanted - candidate):
                del remaining[i]
                break
        else:
            return False
    return True


def percent(part: int, total: int) -> str:
    return f"{part}/{total} ({100 * part / total:.0f}%)" if total else "0/0"


async def run_sql(limit: int | None) -> None:
    from app.services.text2sql import UnsafeSQL, answer_question, run_readonly, validate_sql

    cases = SQL_CASES[:limit] if limit else SQL_CASES
    passed = rejected_reference = 0
    print(f"\n=== Chat: execution accuracy on {len(cases)} questions ===")
    for question, golden_sql in cases:
        started = time.time()
        try:
            expected = await run_readonly(validate_sql(golden_sql))
        except UnsafeSQL as e:
            rejected_reference += 1
            print(f"FAIL  {question}\n      the reference query is rejected by the validator: {e}")
            continue
        except Exception as e:
            print(f"SKIP  {question}\n      the reference query could not run: {e}")
            continue
        result = await answer_question(question)
        ok = rows_match(expected, result["rows"])
        passed += ok
        print(f"{'PASS' if ok else 'FAIL'}  {question}  ({time.time() - started:.0f}s)")
        if not ok:
            print(f"      expected {expected[:3]}\n      got      {result['rows'][:3]}\n      sql      {result['sql']}")
    print(f"\nChat execution accuracy: {percent(passed, len(cases))}"
          + (f", of which {rejected_reference} reference queries rejected by the validator" if rejected_reference else ""))


async def run_extract(limit: int | None) -> None:
    from app.services.extraction import extract_promise

    cases = EXTRACT_CASES[:limit] if limit else EXTRACT_CASES
    all_ok = 0
    fields = Counter()
    review_known = review_ok = 0
    print(f"\n=== Extraction: accuracy on {len(cases)} emails ===")
    for case in cases:
        started = time.time()
        r = await extract_promise(case["email"], SENT_AT)
        e = r.extracted
        checks = {
            "counterparty": case["name"].lower() in e.counterparty_name.lower(),
            "type": e.counterparty_type == case["ctype"],
            "port": e.port.strip().lower() == case["port"].lower(),
            "promise_type": e.promise_type == case["ptype"],
            "promised_time": r.promised_time.isoformat() == case["promised"],
        }
        for name, ok in checks.items():
            fields[name] += ok
        flagged = bool(r.reasons)
        if case["review"] is not None:
            review_known += 1
            review_ok += flagged == case["review"]
        ok = all(checks.values())
        all_ok += ok
        subject = case["email"].split("\n")[0].replace("Subject: ", "")
        print(f"{'PASS' if ok else 'FAIL'}  {subject}  ({time.time() - started:.0f}s)")
        if not ok:
            wrong = [name for name, good in checks.items() if not good]
            print(f"      wrong: {', '.join(wrong)}\n      got {e.counterparty_name!r} / {e.counterparty_type} / {e.port!r} / "
                  f"{e.promise_type} / {r.promised_time.isoformat()}  (date_text={e.date_text!r}, time_text={e.time_text!r})")
    print(f"\nExtraction, all fields right: {percent(all_ok, len(cases))}")
    for name in ("counterparty", "type", "port", "promise_type", "promised_time"):
        print(f"  {name:14} {percent(fields[name], len(cases))}")
    print(f"  review flag as expected: {percent(review_ok, review_known)} (reported separately, not part of the score)")


async def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--only", choices=["sql", "extract"])
    parser.add_argument("--limit", type=int, help="run only the first N cases of each set")
    args = parser.parse_args()

    from app.services import llm

    state = await llm.status()
    if not state["model_ready"]:
        raise SystemExit("The language model is not ready yet. Check http://localhost:8000/health/ready and try again.")
    if args.only != "extract":
        await run_sql(args.limit)
    if args.only != "sql":
        await run_extract(args.limit)


if __name__ == "__main__":
    asyncio.run(main())
