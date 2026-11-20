import json
import logging

import sqlglot
from fastapi.encoders import jsonable_encoder
from sqlalchemy import text
from sqlglot import exp
from sqlglot.tokens import Tokenizer, TokenType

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
counterparties(counterparty_id, name, type['agent'|'supplier'|'terminal'])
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
- Compute totals, averages, medians and percentiles in SQL, never leave them to the reader. Median or P80: percentile_cont(0.5) or percentile_cont(0.8) WITHIN GROUP (ORDER BY delay_hours). Time windows: now(), current_date and interval '7 days'.
Examples:
Q: Ποια πλοία έχουν μέγιστη ταχύτητα πάνω από 20 κόμβους;
{{"sql": "SELECT vessel_name, max_speed_knots FROM vessels WHERE max_speed_knots > 20 ORDER BY max_speed_knots DESC"}}
Q: Ποιος agent καθυστερεί συχνότερα στη Ροττερνταμ;
{{"sql": "SELECT counterparty, count(*) AS late_promises, round(avg(delay_hours)::numeric, 2) AS avg_delay_hours FROM promise_history WHERE port ILIKE 'Rotterdam' AND counterparty_type = 'agent' AND delay_hours > 0.25 GROUP BY counterparty ORDER BY late_promises DESC"}}
Q: Ποιες υποσχέσεις τύπου pilot υπάρχουν;
{{"sql": "SELECT promise_id, port, promised_time, actual_time FROM promises WHERE promise_type = 'pilot' ORDER BY promised_time DESC"}}
Q: What is the median delay in hours at Rotterdam?
{{"sql": "SELECT round((percentile_cont(0.5) WITHIN GROUP (ORDER BY delay_hours))::numeric, 2) AS median_delay_hours FROM promise_history WHERE port ILIKE 'Rotterdam'"}}
Q: How many pending promises are due in the next 14 days?
{{"sql": "SELECT count(*) AS due_promises FROM promises WHERE actual_time IS NULL AND promised_time BETWEEN now() AND now() + interval '14 days'"}}
Return JSON: {{"sql": "..."}}"""

ANSWER_ROW_LIMIT = 50

SQL_SCHEMA = {"type": "object", "properties": {"sql": {"type": "string"}}, "required": ["sql"]}

ANSWER_SYSTEM = """You summarize SQL query results to answer the user's question.
- The provided JSON rows are ALREADY filtered by the database to match the user's question.
- If the rows list is NOT empty, you MUST present the data from the rows clearly. NEVER say there is no data when rows are present.
- Only say there are no results if the rows list is completely empty ([]).
- Use ONLY numbers that appear in the rows or in "Total rows". Never add up, average or estimate values yourself.
- If "Total rows" is larger than "Rows shown", say that only the first rows are shown and give the total. If the result was capped, say the real total may be higher.
- ALWAYS reply in the exact same language as the user's Question (e.g., if the question is in Greek, reply ONLY in Greek)."""


class UnsafeSQL(ValueError):
    pass


# Η μοναδική επιτρεπόμενη "κανονικοποίηση": LIKE/ILIKE με pattern χωρίς εισαγωγικά (π.χ. ILIKE %pilot%).
# Δουλεύουμε σε επίπεδο tokens (όχι regex πάνω στο κείμενο): μέσα σε string literals δεν αγγίζουμε ποτέ τίποτα,
# και το pattern αποτελείται αποκλειστικά από tokens % / λέξη / αριθμό που ακουμπούν μεταξύ τους.
_PATTERN_PARTS = {TokenType.MOD, TokenType.VAR, TokenType.NUMBER}


def quote_bare_like_patterns(sql: str) -> str:
    try:
        tokens = Tokenizer().tokenize(sql)
    except sqlglot.errors.SqlglotError as e:
        raise UnsafeSQL(f"Μη έγκυρο SQL: {e}") from e

    spans: list[tuple[int, int]] = []  # (start, end_exclusive) των pattern που θα μπουν σε εισαγωγικά
    i = 0
    while i < len(tokens) - 1:
        if tokens[i].token_type not in (TokenType.LIKE, TokenType.ILIKE):
            i += 1
            continue
        j = i + 1
        group = []
        while j < len(tokens) and tokens[j].token_type in _PATTERN_PARTS:
            tok = tokens[j]
            if sql[tok.start:tok.end + 1] != tok.text:  # αν οι θέσεις δεν συμφωνούν, δεν πειράζουμε τίποτα
                group = []
                break
            if group and tok.start != group[-1].end + 1:  # πρέπει να ακουμπούν (χωρίς κενό)
                break
            group.append(tok)
            j += 1
        if group and any(t.token_type == TokenType.MOD for t in group):
            spans.append((group[0].start, group[-1].end + 1))
        i = max(j, i + 1)

    for start, end in reversed(spans):
        sql = f"{sql[:start]}'{sql[start:end]}'{sql[end:]}"
    return sql


# Ρητή allowlist συναρτήσεων. ΚΑΘΕ κόμβος exp.Func (typed ή Anonymous) πρέπει να ανήκει εδώ, αλλιώς απορρίπτεται.
# Cast/Case είναι σύνταξη (x::numeric, CASE WHEN), όχι κλήσεις συναρτήσεων βάσης.
_ALLOWED_FUNC_NAMES = {
    "count", "sum", "avg", "min", "max", "coalesce", "round", "date_trunc", "extract", "lower", "upper", "nullif", "abs",
    "now", "current_date", "current_time", "current_timestamp", "date_part",
    "greatest", "least", "ceil", "ceiling", "floor", "length", "char_length", "concat", "trim", "substring", "to_char",
    "stddev", "stddev_pop", "stddev_samp", "variance", "var_pop", "var_samp",
    "percentile_cont", "percentile_disc", "string_agg", "group_concat", "array_agg",
    "row_number", "rank", "dense_rank", "lag", "lead",
}
_ALLOWED_FUNC_CLASSES = tuple(
    getattr(exp, n) for n in (
        "Count", "Sum", "Avg", "Min", "Max", "Coalesce", "Round", "DateTrunc", "TimestampTrunc", "Extract",
        "Lower", "Upper", "Nullif", "Abs", "Cast", "Case",
        "CurrentDate", "CurrentTime", "CurrentTimestamp", "Greatest", "Least", "Ceil", "Floor", "Length", "Concat",
        "Trim", "Substring", "ToChar", "Stddev", "StddevPop", "StddevSamp", "Variance", "VariancePop",
        "PercentileCont", "PercentileDisc", "GroupConcat", "ArrayAgg", "RowNumber", "Rank", "DenseRank", "Lag", "Lead",
    ) if hasattr(exp, n)
)
# Defense in depth: ονόματα που απορρίπτονται ανεξάρτητα από το πώς τα αναγνωρίζει ο parser.
_BLOCKED_NAME_PREFIXES = ("pg_", "set_config", "lo_", "dblink", "generate_series", "current_setting",
                          "txid_", "query_to_xml", "xpath", "version", "inet_")
# Κόμβοι που παράγουν γραμμές/πίνακες από συναρτήσεις ή τρέχουν κώδικα ανά γραμμή.
_BLOCKED_NODE_CLASSES = tuple(
    getattr(exp, n) for n in ("Lateral", "Unnest", "GenerateSeries", "Command", "Into", "Values")
    if hasattr(exp, n)
)


def _function_allowed(label: str, anonymous: bool, allowed_class: bool) -> bool:
    # Αποδεκτή αν το όνομά της είναι στη λίστα, ή (για συναρτήσεις που ο parser γνωρίζει) αν ανήκει σε επιτρεπτή κλάση.
    return label in _ALLOWED_FUNC_NAMES or (not anonymous and allowed_class)


def _func_label(fn: exp.Expression) -> str:
    try:
        return (fn.name if isinstance(fn, exp.Anonymous) else fn.sql_name()).lower()
    except Exception:
        return type(fn).__name__.lower()


# 1ο επίπεδο άμυνας. Το 2ο είναι ο χρήστης μόνο για ανάγνωση και το statement_timeout στη βάση.
def validate_sql(sql: str) -> str:
    cleaned = quote_bare_like_patterns(sql.strip().rstrip(";").strip())
    try:
        statements = [st for st in sqlglot.parse(cleaned, read="postgres") if st is not None]
    except sqlglot.errors.SqlglotError as e:
        raise UnsafeSQL(f"Μη έγκυρο SQL: {e}") from e
    if len(statements) != 1:
        raise UnsafeSQL("Επιτρέπεται ακριβώς ένα statement")
    tree = statements[0]
    if not isinstance(tree, exp.Select):
        raise UnsafeSQL("Επιτρέπεται μόνο SELECT")
    if tree.args.get("locks"):
        raise UnsafeSQL("FOR UPDATE/SHARE δεν επιτρέπεται")

    cte_names = {c.alias_or_name.lower() for c in tree.find_all(exp.CTE)}
    for node in tree.walk():
        if isinstance(node, _BLOCKED_NODE_CLASSES):
            raise UnsafeSQL(f"Δεν επιτρέπεται: {type(node).__name__}")
        if isinstance(node, exp.Table):
            # Πίνακας-συνάρτηση (FROM generate_series(...), FROM pg_ls_dir(...)) δεν έχει Identifier στο this.
            if not isinstance(node.this, exp.Identifier):
                raise UnsafeSQL("Δεν επιτρέπονται συναρτήσεις/εκφράσεις στο FROM")
            if node.db or node.catalog:
                raise UnsafeSQL("Δεν επιτρέπονται schema-qualified πίνακες")
            name = node.name.lower()
            if name not in ALLOWED_TABLES and name not in cte_names:
                raise UnsafeSQL(f"Πίνακας εκτός allowlist: {node.name}")
        if isinstance(node, exp.Func):
            label = _func_label(node)
            if label.startswith(_BLOCKED_NAME_PREFIXES):
                raise UnsafeSQL(f"Συνάρτηση δεν επιτρέπεται: {label}")
            if not _function_allowed(label, isinstance(node, exp.Anonymous), isinstance(node, _ALLOWED_FUNC_CLASSES)):
                raise UnsafeSQL(f"Συνάρτηση εκτός allowlist: {label}")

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

    shown = rows[:ANSWER_ROW_LIMIT]
    capped = len(rows) >= settings.sql_row_limit
    prompt = (f"Question: {question}\nTotal rows: {len(rows)}" + (" (result capped, the real total may be higher)" if capped else "")
              + f"\nRows shown: {len(shown)}\nRows (JSON): {json.dumps(shown, ensure_ascii=False, default=str)}")
    answer = await chat_text(ANSWER_SYSTEM, prompt)
    return {"answer": answer, "sql": safe_sql, "rows": rows, "row_count": len(rows)}
