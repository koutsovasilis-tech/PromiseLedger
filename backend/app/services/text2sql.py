import sqlglot
from fastapi.encoders import jsonable_encoder
from sqlalchemy import text
from sqlglot import exp

from app.config import settings
from app.db import ro_engine
from app.services.llm import chat_json, chat_text

ALLOWED_TABLES = {"vessels", "routes", "trips", "suppliers", "counterparties",
                  "promises", "recommendations", "promise_history"}

SCHEMA_DOC = """PostgreSQL tables (read-only):
vessels(vessel_id, vessel_name, max_speed_knots, fuel_efficiency_rating)
routes(route_id, origin_port, destination_port, distance_nm, is_restricted, fee)
trips(trip_id, vessel_id, route_id, fuel_consumed_tons, estimated_cost)
suppliers(supplier_id, supplier_name, port_location_latitude, port_location_longtitude)
counterparties(counterparty_id, name, type['agent'|'supplier'|'terminal'], supplier_id)
promises(promise_id, counterparty_id, port, promise_type['berth'|'bunkers'|'eta'|'pilot'|'other'], promised_time, actual_time, created_at)
recommendations(recommendation_id, promise_id, vessel_id, route_id, baseline_speed_knots, recommended_speed_knots, predicted_berth_time, fuel_saved_tons, cost_saved_usd, status, decided_by, decided_at)
promise_history(promise_id, counterparty, counterparty_type, port, promise_type, promised_time, actual_time, delay_hours)  -- VIEW: only promises with known outcome; delay_hours = actual - promised, positive = late
Prefer promise_history for questions about delays/reliability. Port names are free text: use ILIKE."""

SQL_SYSTEM = f"""You translate a question (any language) into ONE exact PostgreSQL SELECT statement.
{SCHEMA_DOC}
CRITICAL RULES FOR SQL GENERATION:
1. Return ONLY the SELECT statement. Do NOT include markdown formatting, backticks (```sql), or any explanations.
2. The query must be a single SELECT statement without semicolons at the end.
3. String literals MUST be enclosed in single quotes (e.g., 'pilot', 'berth'). NEVER use unquoted strings for values.
4. When using ILIKE for text search, properly quote the pattern (e.g., ILIKE '%pilot%').
5. Use only the tables and columns provided in the schema.
Return JSON exactly matching this schema: {{"sql": "SELECT ..."}}"""

SQL_SCHEMA = {"type": "object", "properties": {"sql": {"type": "string"}}, "required": ["sql"]}

ANSWER_SYSTEM = """You answer the user's question using ONLY the SQL result rows provided.
Reply in the same language as the question, concisely. If there are no rows, say there is no data.
Never add facts that are not in the rows."""


class UnsafeSQL(ValueError):
    pass


def validate_sql(sql: str) -> str:
    """Επιστρέφει ασφαλές SQL (με LIMIT) ή πετά UnsafeSQL. Είναι το 1ο επίπεδο άμυνας·
    το 2ο είναι το read-only DB role + statement_timeout."""
    try:
        statements = sqlglot.parse(sql, read="postgres")
    except sqlglot.errors.SqlglotError as e:
        raise UnsafeSQL(f"Μη έγκυρο SQL: {e}") from e
    if len(statements) != 1 or statements[0] is None:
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


async def answer_question(question: str) -> dict:
    last_error = ""
    for _ in range(2):  # 1 retry με feedback του λάθους
        prompt = question if not last_error else f"{question}\n\nPrevious SQL was rejected: {last_error}. Fix it."
        raw_sql = (await chat_json(SQL_SYSTEM, prompt, SQL_SCHEMA)).get("sql", "")
        try:
            safe_sql = validate_sql(raw_sql)
            rows = await run_readonly(safe_sql)
            break
        except UnsafeSQL as e:
            last_error = str(e)
        except Exception as e:  # σφάλμα εκτέλεσης (π.χ. λάθος στήλη, timeout)
            # ΑΛΛΑΓΗ ΕΔΩ: Στέλνουμε το πραγματικό μήνυμα λάθους στο LLM για να το καταλάβει
            last_error = f"execution error: {str(e)}" 
    else:
        return {"answer": f"Δεν κατάφερα να φτιάξω ασφαλές ερώτημα ({last_error}). Δοκίμασε να το διατυπώσεις αλλιώς.",
                "sql": None, "rows": [], "row_count": 0}

    answer = await chat_text(ANSWER_SYSTEM, f"Question: {question}\nRows (JSON): {rows[:50]}")
    return {"answer": answer, "sql": safe_sql, "rows": rows, "row_count": len(rows)}
