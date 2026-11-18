import logging
import re

import sqlglot
from fastapi.encoders import jsonable_encoder
from sqlalchemy import text
from sqlglot import exp

from app.config import settings
from app.db import ro_engine
from app.services.llm import chat_json, chat_text

log = logging.getLogger("uvicorn.error")

ALLOWED_TABLES = {"vessels", "routes", "trips", "suppliers", "counterparties",
                  "promises", "recommendations", "promise_history"}

SCHEMA_DOC = """PostgreSQL tables (read-only):
vessels(vessel_id, vessel_name, max_speed_knots, fuel_efficiency_rating[-10..10, higher = more fuel efficient])
routes(route_id, origin_port, destination_port, distance_nm, is_restricted, fee, co2_emissions_tons, eco_rating['A+'|'A'|'B'|'C'])
trips(trip_id, vessel_id, route_id, fuel_consumed_tons, estimated_cost)
suppliers(supplier_id, supplier_name, port_location_latitude, port_location_longitude, product_item, price_eur, email, phone)
counterparties(counterparty_id, name, type['agent'|'supplier'|'terminal'], supplier_id)
promises(promise_id, counterparty_id, port, promise_type['berth'|'bunkers'|'eta'|'pilot'|'other'], promised_time, actual_time, created_at)
recommendations(recommendation_id, promise_id, vessel_id, route_id, baseline_speed_knots, recommended_speed_knots, predicted_berth_time, fuel_saved_tons, cost_saved_usd, status, decided_by, decided_at)
promise_history(promise_id, counterparty, counterparty_type, port, promise_type, promised_time, actual_time, delay_hours)  -- VIEW: only promises with known outcome; delay_hours = actual - promised, positive = late
Prefer promise_history for questions about delays/reliability. Port names are free text: use ILIKE."""

SQL_SYSTEM = f"""You translate a question (any language) into ONE PostgreSQL SELECT statement.
{SCHEMA_DOC}
Rules:
- SELECT only, a single statement, no trailing semicolon. Use only the tables and columns listed above.
- Never use SELECT *: list the columns you need.
- String values and LIKE patterns MUST be in single quotes, e.g. ILIKE '%pilot%'.
- promise_type and type columns hold exact lowercase values: compare with = 'pilot', not ILIKE.
- Port names in the database are in English (Rotterdam, Piraeus, Singapore, Antwerp...). Translate port names from the question to English.
Examples:
Q: Ποια πλοία έχουν μέγιστη ταχύτητα πάνω από 20 κόμβους;
{{"sql": "SELECT vessel_name, max_speed_knots FROM vessels WHERE max_speed_knots > 20 ORDER BY max_speed_knots DESC"}}
Q: Ποιος agent καθυστερεί συχνότερα στη Ροττερνταμ;
{{"sql": "SELECT counterparty, count(*) AS late_promises, round(avg(delay_hours)::numeric, 2) AS avg_delay_hours FROM promise_history WHERE port ILIKE 'Rotterdam' AND counterparty_type = 'agent' AND delay_hours > 0.25 GROUP BY counterparty ORDER BY late_promises DESC"}}
Q: Ποιες υποσχέσεις τύπου pilot υπάρχουν;
{{"sql": "SELECT promise_id, port, promised_time, actual_time FROM promises WHERE promise_type = 'pilot' ORDER BY promised_time DESC"}}
Return JSON: {{"sql": "..."}}"""

SQL_SCHEMA = {"type": "object", "properties": {"sql": {"type": "string"}}, "required": ["sql"]}

ANSWER_SYSTEM = """You summarize SQL query results to answer the user's question.
- The provided JSON rows are ALREADY filtered by the database to match the user's question.
- If the rows list is NOT empty, you MUST present the data from the rows clearly. NEVER say there is no data when rows are present.
- Only say there are no results if the rows list is completely empty ([]).
- ALWAYS reply in the exact same language as the user's Question (e.g., if the question is in Greek, reply ONLY in Greek)."""


_UNQUOTED_LIKE = re.compile(r"\b(ilike|like)\s+(?![\'\"(])(\w*%[\w%]*)", re.IGNORECASE)


def fix_unquoted_like(sql: str) -> str:
    return _UNQUOTED_LIKE.sub(lambda m: f"{m.group(1)} '{m.group(2)}'", sql)


class UnsafeSQL(ValueError):
    pass


# 1ο επίπεδο άμυνας. Το 2ο είναι ο χρήστης μόνο για ανάγνωση και το statement_timeout στη βάση.
def validate_sql(sql: str) -> str:
    try:
        statements = [st for st in sqlglot.parse(fix_unquoted_like(sql.strip().rstrip(";")), read="postgres") if st is not None]
    except sqlglot.errors.SqlglotError as e:
        raise UnsafeSQL(f"Μη έγκυρο SQL: {e}") from e
    if len(statements) != 1:
        raise UnsafeSQL("Επιτρέπεται ακριβώς ένα statement")
    tree = statements[0]
    if not isinstance(tree, exp.Select):
        raise UnsafeSQL("Επιτρέπεται μόνο SELECT")
    if tree.find(exp.Into):
        raise UnsafeSQL("SELECT INTO δεν επιτρέπεται")

    cte_names = {c.alias_or_name.lower() for c in tree.find_all(exp.CTE)}
    for t in tree.find_all(exp.Table):
        name = t.name.lower()
        if name not in ALLOWED_TABLES and name not in cte_names:
            raise UnsafeSQL(f"Πίνακας εκτός allowlist: {t.name}")
        if t.db:
            raise UnsafeSQL("Δεν επιτρέπονται schema-qualified πίνακες")
    for fn in tree.find_all(exp.Anonymous):
        if fn.name.lower().startswith(("pg_", "set_config", "lo_", "dblink")):
            raise UnsafeSQL(f"Συνάρτηση δεν επιτρέπεται: {fn.name}")

    inner = tree.sql(dialect="postgres")
    return f"SELECT * FROM ({inner}) AS q LIMIT {settings.sql_row_limit}"


async def run_readonly(sql: str) -> list[dict]:
    async with ro_engine.connect() as conn:
        await conn.execute(text("SET TRANSACTION READ ONLY"))
        await conn.execute(text(f"SET LOCAL statement_timeout = {int(settings.sql_timeout_ms)}"))
        result = await conn.execute(text(sql))
        return jsonable_encoder([dict(r) for r in result.mappings()])


def _error_text(e: Exception) -> str:
    orig = getattr(e, "orig", e)
    first_line = (str(orig).splitlines() or [orig.__class__.__name__])[0]
    return f"{orig.__class__.__name__}: {first_line[:200]}"


async def answer_question(question: str) -> dict:
    last_error, last_sql = "", None
    for _ in range(2):  # 1 retry με feedback του λάθους
        prompt = question
        if last_error:
            hint = ""
            if last_error.startswith("Μη έγκυρο SQL"):
                hint = "Hint: string values and LIKE patterns must be in single quotes.\n"
            prompt = (
                f"{question}\n\nYour previous SQL:\n{last_sql}\nIt failed with: {last_error}\n"
                f"{hint}Write a corrected single SELECT statement."
            )
        last_sql = (await chat_json(SQL_SYSTEM, prompt, SQL_SCHEMA)).get("sql", "")
        try:
            safe_sql = validate_sql(last_sql)
            rows = await run_readonly(safe_sql)
            break
        except UnsafeSQL as e:
            last_error = str(e)
        except Exception as e:  # σφάλμα εκτέλεσης (π.χ. λάθος στήλη, δικαιώματα, timeout)
            last_error = _error_text(e)
        log.warning("text2sql failed | error: %s | sql: %s", last_error, last_sql)
    else:
        return {"answer": f"Δεν κατάφερα να φτιάξω ασφαλές ερώτημα ({last_error}). Δοκίμασε να το διατυπώσεις αλλιώς.",
                "sql": last_sql, "rows": [], "row_count": 0}

    answer = await chat_text(ANSWER_SYSTEM, f"Question: {question}\nRows (JSON): {rows[:50]}")
    return {"answer": answer, "sql": safe_sql, "rows": rows, "row_count": len(rows)}
