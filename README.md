# Promise Ledger

**Smart Maritime Operations Assistant**

Ships adjust their speed around promises that arrive by email: "the berth will be free at 06:00", "bunkers on Tuesday". When a promise slips, the vessel either burns fuel racing to a berth that isn't ready, or arrives late and pays for it. Nobody keeps score of who actually keeps their word.

Promise Ledger keeps that score. It reads the email, checks what that agent or supplier has really done at that port in the past, predicts when the thing will actually happen, and recommends a speed that gets the ship there just in time. A person approves or rejects every recommendation, and the real outcome is written back so the next prediction is a little better.

Demo video: `[add link]`
Team: `George-Anastasios Koutsovasilis, Sotiris Papaswthriou, Alexandros Drakopoulos, Giannhs Panoushs, Antzela Kalemi`

---

## Contents

1. [A worked example](#a-worked-example)
2. [What it does](#what-it-does)
3. [How the pieces fit](#how-the-pieces-fit)
4. [Decisions we made on purpose](#decisions-we-made-on-purpose)
5. [API](#api)
6. [Tech stack](#tech-stack)
7. [Data and assumptions](#data-and-assumptions)
8. [Run it](#run-it)
9. [Try the promise flow](#try-the-promise-flow)
10. [Tests](#tests)
11. [Evaluation](#evaluation)
12. [What is real and what is not](#what-is-real-and-what-is-not)
13. [Known limits and what we would do next](#known-limits-and-what-we-would-do-next)
14. [Sources](#sources)

---

## A worked example

An agent in Rotterdam emails that the berth will be free in ten days. The vessel is on the Piraeus to Rotterdam leg, 2,840.5 nautical miles, currently doing 18 knots.

At 18 knots the ship arrives after about 158 hours and then sits at anchor for roughly 82 hours waiting. Our model recommends 11.8 knots instead. It arrives when the berth is predicted to be ready, burns about 41 tonnes less fuel, and removes the waiting entirely.

Those figures come from our default cost assumptions (listed further down) and a synthetic history, so read them as a demonstration of the mechanism, not as a measured saving.

---

## What it does

Not everything below has a screen yet, so here is where each part lives.

| Part | In the web app | Through the API |
|---|---|---|
| Route planning with weather, ETA, fuel and CO2 | Yes, map and side panels | `POST /trips/plan` |
| Live voyage telemetry (simulation, optional real feed) | Yes, fleet dock | `/monitoring/telemetry/sessions` |
| Gmail inbox import | Yes, Inbox button | `/inbox/status`, `/inbox/sync` |
| Chat over the data | Yes | `POST /chat` |
| Email to promise, delay prediction, speed advice, approval, outcomes, scoreboard | Not wired into the screens yet | Yes, see [Try the promise flow](#try-the-promise-flow) |
| Eco, Budget and Fast comparison | Not wired into the screens yet | `POST /route-options` |
| Safety monitoring and Pushover alerts | Runs in the background | Voyages are registered through `/monitoring/voyages` |

### Reads promises from email

Send an email's text to `POST /promises/extract` (the Swagger page at `/docs` is the easiest way), or connect a Gmail inbox from the Inbox button in the app. A local language model pulls out who is promising, which port, what kind of promise (berth, bunkers, ETA, pilot) and when. It only extracts text. Relative dates like "tomorrow" or "Tuesday" are resolved by ordinary code against the date the email was sent, so the same email always gives the same answer. Anything uncertain, such as a missing time, is flagged for review instead of guessed silently.

The Gmail option reads a mailbox over IMAP, read-only, and never marks anything as read. New emails go through the same extractor, and an email that has already been imported is skipped.

### Predicts when it will really happen

For each counterparty, port and promise type we keep the history of promised time against actual time. The prediction is the median delay plus a pessimistic P80, shown with how many past promises it rests on.

Some agents have only a handful of past promises. For those, the prediction borrows from everyone else at the same port, weighted so that one lucky or unlucky sample cannot dominate. As an agent builds a record, their own history takes over.

### Recommends a speed

Fuel burned per hour grows with the cube of speed, so per nautical mile it grows with the square. Racing to a berth that isn't ready is expensive, and so is waiting for it at anchor. The optimizer minimizes fuel cost plus waiting cost plus a penalty for arriving after the berth is gone. The answer is exact, not searched for: we solve it in closed form.

If the vessel cannot make the berth even at full speed, the recommendation says so rather than quietly returning the maximum.

### Compares Eco, Budget and Fast for a route

For a route such as Piraeus to Santorini (127 nm in our default), the app computes three options for the selected vessel:

| Option | Speed rule |
|---|---|
| Fast | The vessel's maximum speed |
| Budget | The speed with the lowest total of fuel, carbon cost and time cost |
| Eco | Slow steaming at 60% of maximum, never faster than Budget |

With the EU ETS carbon cost included and the default assumptions, for MV Aegean Wing:

| | Speed | Time | CO2 | Total cost |
|---|---|---|---|---|
| Eco | 12.6 kn | 10.1 h | 5.0 t | 5,482 |
| Budget | 14.1 kn | 9.0 h | 6.2 t | 5,419 |
| Fast | 21.0 kn | 6.0 h | 13.8 t | 6,448 |

Carbon cost follows the EU ETS shipping rules as we understand them: 100% of emissions for voyages between EU ports, 50% when only one end is an EU port, nothing when neither is. The allowance price is a setting, not a market feed.

### Plans weather-aware trips

A separate trip planner routes a voyage between ports, reads wind along the route from Open-Meteo, and turns it into a speed penalty for each segment. ETA, fuel and CO2 come from the same cube-law fuel model as everything else, with that penalty applied.

Next to those figures the planner shows an XGBoost estimate as a benchmark (`backend/data/maritime_voyages.csv`, 1,440 rows; retrain with `backend/scripts/train_xgboost.py`). It never replaces the cube-law numbers: the model has no speed input, so it cannot react to the speed you choose or predict an ETA, the dataset does not document the unit of its target so it is reported in the dataset's own units, and it refuses to predict for distances outside its training range. Long routes such as Piraeus to Rotterdam therefore come back as "out of training range" rather than with a made-up number.

### Shows a vessel moving along the plan

After a route is planned, the app can start a live telemetry session. By default it is a simulation: a vessel advances along the planned route using the same fuel and wind physics, with a time scale you can change (by default one real second is one voyage hour) and controls for speed and a storm. The session lives in memory. If `TELEMETRY_FEED_URL` is set, the service tries a real position feed first and falls back to the simulation when the feed is unavailable. The fleet dock labels which of the two you are looking at.

### Watches voyages in progress

Registered voyages are checked every 60 seconds against a set of plain rules:

- overdue against ETA plus a buffer (the larger of 2 hours or 10% of the voyage)
- AIS signal silent for more than 90 minutes
- silent for much longer, which we flag as possible dark-fleet behavior
- position far from the planned route (50 nm by default)
- implied speed between two fixes that no ship could achieve, which suggests a bad or spoofed position

Alerts go out through Pushover. The most serious ones use Pushover's emergency priority, which keeps re-alerting until someone acknowledges. The same alert is not repeated within an hour.

### Answers questions about the data

The chat turns a plain-language question into SQL, runs it, and answers from the rows it got back. Every answer shows the SQL and the rows underneath, so you can see where it came from. If the database has no matching rows, it says so.

Totals, averages, medians and percentiles are computed by the query, not by the model. The model that writes the answer is given the rows as JSON together with the total row count, is shown at most the first 50 rows, and is told to use only numbers that appear in them. Questions such as "what is the median delay at Rotterdam?" or "how many promises are due in the next 14 days?" work because the query may use `percentile_cont`, `now()`, `stddev`, `string_agg` and similar functions.

### Keeps a person in the loop and learns from outcomes

Recommendations are saved as pending. A person approves or rejects each one, and the decision, who made it and when are stored. When the real event happens, entering the actual time feeds the ledger, and the scoreboard shows how often promises held within an hour.

---

## How the pieces fit

```mermaid
flowchart LR
    G[Gmail inbox or pasted email] --> X[Extractor<br/>local model]
    X --> P[(PostgreSQL<br/>promises and history)]
    P --> D[Delay prediction<br/>per agent, port, type]
    D --> O[Speed optimizer<br/>fuel, waiting, late]
    O --> A{Person approves?}
    A -->|actual time recorded| P
    W[Open-Meteo wind] --> T[Trip planner and monitor]
    T --> N[Pushover alerts]
    P --> C[Chat over the data]
```

Five services run under Docker Compose: the frontend (a production build served by nginx), the FastAPI backend, PostgreSQL, Ollama serving the language model, and a one-shot job that downloads the model.

The pure calculations (fuel physics, speed optimization, carbon cost, delay statistics, geometry, safety rules) live in modules with no database or web dependencies, which is what makes them testable on their own.

---

## Decisions we made on purpose

**The model reads, the code calculates.** A language model is good at turning an email into fields and unreliable at arithmetic. So it never computes a date, a cost or a speed. It outputs text fields under a fixed schema, and everything numeric is ordinary, repeatable code.

**The model runs on the machine.** Emails stay local. We use `qwen2.5:7b` through Ollama, so there is no per-request cost and it works offline once the model is downloaded.

**The chat cannot hurt the database.** Generated SQL is parsed and rejected unless it is a single SELECT on an allowed table, with a row limit, and it may only call functions from a fixed list (aggregates, date functions, `percentile_cont` and similar). Functions that read files, sleep, generate rows or inspect the server are refused. It then runs under a separate read-only database user with a statement timeout, and column permissions hide the stored raw email text from that user.

**Sparse history is handled explicitly.** A new agent should not be judged on three data points. The prediction blends their record with the port's, and shows how many samples each side contributed.

**A person decides.** The system recommends. It never changes a ship's speed on its own.

**Assumptions are visible.** Every recommendation returns the assumptions behind it (prices, costs, constants), and they all live in one settings file.

---

## API

Interactive docs are at `http://localhost:8000/docs` once the backend is up.

| Method | Route | What it does |
|---|---|---|
| POST | `/promises/extract` | Turn email text into a stored promise |
| GET | `/promises` | List promises with their delay when known |
| GET | `/promises/scoreboard` | How often promises held within an hour |
| POST | `/promises/{id}/predict` | Predicted real time, P80, and the samples behind it |
| POST | `/promises/{id}/optimize` | Recommended speed with fuel and cost comparison |
| POST | `/promises/{id}/outcome` | Record the actual time |
| GET | `/recommendations` | List recommendations, optionally by status |
| POST | `/recommendations/{id}/approve` | Approve a pending recommendation |
| POST | `/recommendations/{id}/reject` | Reject a pending recommendation |
| POST | `/route-options` | Eco, Budget and Fast for a distance and vessel |
| GET | `/vessels`, `/routes` | Reference data |
| POST | `/chat` | Question in, answer plus SQL plus rows out |
| GET | `/inbox/status` | Whether Gmail is configured |
| POST | `/inbox/sync` | Import new promises from the inbox |
| POST | `/trips/plan` | Route, weather-adjusted ETA, fuel and CO2 |
| GET | `/trips/chokepoints` | Chokepoint passages available to the planner |
| POST | `/monitoring/voyages` | Register a voyage to watch |
| POST | `/monitoring/voyages/{id}/position` | Submit an AIS position |
| GET | `/monitoring/voyages`, `/monitoring/alerts` | Current voyages and alerts |
| POST | `/monitoring/check` | Run one monitoring cycle now |
| POST | `/monitoring/test-notification` | Test the Pushover setup |
| POST | `/monitoring/telemetry/sessions` | Start a live telemetry session on a planned route |
| GET, DELETE | `/monitoring/telemetry/sessions/{id}` | Read the current state, or end the session |
| POST | `/monitoring/telemetry/sessions/{id}/control` | Change time scale, speed or storm, or restart |
| GET | `/health` | Liveness |
| GET | `/health/ready` | Whether the database and the language model are ready |

---

## Tech stack

| Layer | What we used |
|---|---|
| Frontend | React, Vite, Tailwind CSS, lucide icons, Leaflet and MapLibre GL for the map |
| Backend | Python 3.12, FastAPI, SQLAlchemy (async), asyncpg, Pydantic |
| Database | PostgreSQL |
| Language model | `qwen2.5:7b` via Ollama, run locally with schema-constrained JSON output |
| Fuel benchmark | XGBoost with a scikit-learn pipeline (benchmark only) |
| Routing and weather | `searoute`, Open-Meteo |
| Mail | IMAP (Python standard library) |
| Alerts | Pushover |
| SQL safety | sqlglot |
| Packaging | Docker Compose with health checks, one command to start everything. The frontend is built for production and served by nginx |

---

## Data and assumptions

### The data is synthetic where it matters

The promise history (416 promises across 10 counterparties) is generated by `backend/scripts/generate_seed_promises.py` with a fixed seed, so it is the same every time. Its timestamps are relative to the moment the database is created, which keeps the four pending promises in the future. Each counterparty was given its own behavior: one is reliable, one is chronically late at Rotterdam, one is erratic, one has only three records. The prediction finds those patterns, which shows the mechanism works. It says nothing about how accurate it would be on real agents. The same goes for the vessel list, the routes and the trips table.

The fuel model's training file is the only dataset not generated by us. It sits in `backend/data`.

### Settings that drive the numbers

These are assumptions, not measurements. They are all in `backend/app/config.py`, and most can be overridden per request.

| Setting | Default | Effect |
|---|---|---|
| Fuel price | 675 per tonne | All fuel costs |
| Operating cost | 400 per hour | Decides the Budget speed |
| Waiting cost | 900 per hour | Cost of arriving early |
| Late penalty | 1,500 per hour | Cost of missing the berth |
| Base consumption | 20 t/day at maximum speed for a vessel rated 0 | Scales every vessel |
| Efficiency rating | Stored as -10 to +10, changes consumption by up to 15% | Separates efficient from wasteful vessels |
| Eco speed | 60% of maximum | Definition of Eco |
| Allowance price | 75 per tonne CO2 | Carbon cost |
| CO2 per tonne of fuel | 3.114 | Converts fuel to CO2 |
| Minimum speed | 8 knots | Lower bound for every recommendation |

Of these, operating cost and fuel price matter most. On the Santorini example, and before adding the carbon cost, the Budget speed moves from 9.8 knots at 100 per hour to 21 knots (the maximum) at 1,000 per hour.

The money in the model is a single unit. Real allowance prices are in euros, so treat the carbon figure as illustrative until the units are aligned.

---

## Run it

You need Docker with Compose v2. The first start builds the images and downloads the language model (about 5 GB), so allow some time and a decent connection. On a small machine, put `OLLAMA_MODEL=qwen2.5:3b` in `.env` before the first start to use a smaller model.

```
docker compose up --build
```

| What | Where |
|---|---|
| App | http://localhost:5173 |
| API docs | http://localhost:8000/docs |
| Readiness | http://localhost:8000/health/ready |

Start-up order is enforced with health checks. The database must be healthy and the model server up before the API starts, and the app starts once the API answers. The model itself downloads in the background. Until it is there, the chat and the email extraction answer 503 with a message saying so, and `/health/ready` shows `llm_model_ready: false`. Everything else works in the meantime.

Only ports 8000 (API) and 5173 (app) are published. The database and the model server are reachable only inside the Compose network, so a Postgres or Ollama already running on your machine does not collide with them. If 8000 or 5173 is taken, set `API_PORT` or `FRONTEND_PORT` in `.env`, and keep `VITE_API_URL` and `CORS_ORIGINS` consistent with the new ports.

The database is created and filled on the first start from the scripts in `backend/init_db`, which only run against an empty database. To reset it, run `docker compose down`, find the volume with `docker volume ls` (the one ending in `_pgdata`) and remove it with `docker volume rm`. Do not use `docker compose down -v` unless you also want to download the model again, because it removes that volume too.

Everything is optional. Without a `.env` file the defaults work. To change something, copy `.env.example` to `.env`:

| Variable | Purpose |
|---|---|
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | Database login. The defaults are for a local demo on a private network, and the password must be URL-safe because it is placed in a connection URL |
| `OLLAMA_MODEL` | Which model to download and use |
| `API_PORT`, `FRONTEND_PORT`, `VITE_API_URL`, `CORS_ORIGINS` | Ports and addresses, if the defaults are taken |
| `GMAIL_ADDRESS`, `GMAIL_APP_PASSWORD`, `GMAIL_FOLDER` | Enables the inbox import. Use a dedicated mailbox, 2-Step Verification on, and an app password, never the normal password |
| `PUSHOVER_USER_KEY`, `PUSHOVER_APP_TOKEN` | Enables alert notifications. Empty means alerts are only logged |
| `TELEMETRY_FEED_URL`, `TELEMETRY_FEED_API_KEY` | Optional real position feed for the live telemetry |

The read-only database user that the chat runs under (`ledger_ro`) has a fixed password set in `backend/init_db/01-schema.sql`. It can only read.

For development, the second compose file runs the API with auto-reload on a bind mount and publishes the database on `127.0.0.1:5432`:

```
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build
```

For the frontend, `cd frontend && npm install && npm run dev` serves it with hot reload.

To check that everything came up, run `docker compose ps`: `db`, `ollama`, `api` and `frontend` should be healthy (`ollama-init` exits once the model is downloaded). `http://localhost:8000/health/ready` reports `ready: true` when the database and the language model are both usable.

---

## Try the promise flow

The promise forecast and approval steps are exposed through the API and not yet through screens. The quickest way to try them is the Swagger page at http://localhost:8000/docs. The model has to be ready (see `/health/ready`) for the first step.

1. `POST /promises/extract` with an email whose date is a few days from today:

   ```
   {"email_text": "Subject: Berth Rotterdam\n\nDear Captain, the berth will be free on 28 November 2026 at 06:00.\n\nRegards,\nRotterdam Maritime Agency"}
   ```

   The response contains a `promise_id`, the extracted fields, and any review warnings.

2. `POST /promises/{promise_id}/predict` gives the predicted real time, the P80, and how many past promises it rests on. Rotterdam Maritime Agency has a long history in the seed data, so this one rests on real samples.

3. `POST /promises/{promise_id}/optimize` with
   `{"vessel_id": 1, "route_id": 1, "current_speed_knots": 18, "distance_remaining_nm": 500}`
   returns the recommended speed with the fuel and cost comparison, and a `recommendation_id`.

4. `POST /recommendations/{recommendation_id}/approve` with `{"decided_by": "your name"}`.

5. `POST /promises/{promise_id}/outcome` with `{"actual_time": "<an ISO time>"}`, then `GET /promises/scoreboard`.

For Eco, Budget and Fast on a route, call `POST /route-options` with `{"vessel_id": 1, "distance_nm": 127}`.

---

## Tests

The repository has tests for route geometry, weather speed factors, safety rules, telemetry, Pushover payloads and the XGBoost benchmark, in `backend/tests`. pytest is not part of the runtime image, so install it inside the running API container first:

```
docker compose exec api sh -c "pip install -q pytest && python -m pytest"
```

---

## Evaluation

The two features that depend on the language model have a small golden set in `backend/scripts/eval_golden.py`: 15 questions for the chat and 11 emails for the extractor. Run it inside the API container once the model is ready:

```
docker compose exec api python -m scripts.eval_golden
```

For the chat it runs a reference SQL query on the same database and compares the rows with what the chat returned (execution accuracy). The reference queries pass through the same safety validator as generated ones, so a validator that is too strict shows up as a failure. For the extractor it checks counterparty, type, port, promise type and the final promised time, and reports the review flag separately.

We are not printing a score here, because it depends on the model and on the machine. Run it to see the current numbers. The sets are small, so read the percentages as a smoke signal and not as a benchmark.

---

## What is real and what is not

We would rather say it than have a judge find it.

- The promise history, vessel list, routes and trips are generated data, as described above.
- The login screen is a stand-in. Any password is accepted and nothing is stored beyond the browser.
- The web app does not yet expose the promise forecast, speed advice and approval flow, or the Eco, Budget and Fast comparison. They work through the API.
- Prediction quality on real counterparties is unknown. We have not measured it, because we have no real promise history.
- The EU ETS figures follow the rules as we read them, but we did not apply every exemption. In particular, some routes to small islands may be exempt, and we did not check whether Piraeus to Santorini is one of them.
- The cost model uses a first-order fuel law. It ignores cargo, hull fouling, currents and engine behavior at low load.
- The XGBoost figure is a benchmark with undocumented units and no speed input. It is shown next to the cube-law numbers and never mixed with them. Its training data is 1,440 voyages on Nigerian coastal routes (Port Harcourt-Lagos, Lagos-Apapa, Escravos-Lagos, Warri-Bonny) made by oil service boats, tankers, surfer boats and fishing trawlers, so it says nothing about Mediterranean or North Sea routes, and no decision uses it.
- The cube-law fuel model is a textbook approximation. We have not calibrated it against measured consumption for the vessels in the seed data.
- The delay prediction matches history by exact counterparty, port and promise type, weighs old and recent promises equally, has no outlier handling and gives a point estimate with no confidence interval. With only a handful of samples the P80 is mostly noise. The shrinkage constant (5) is a judgment call, not a fitted value.
- The speed recommendation optimizes one predicted time. If the counterparty turns out later than predicted, the vessel will have slowed down for nothing, because uncertainty is not yet part of the optimization.
- Approving a recommendation records the decision, who made it and when. Nothing happens downstream: no voyage or order is updated, there is no action queue, and there is no screen for it.

---

## Known limits and what we would do next

- Replace the synthetic history with a real one, even a few months of a single agent's emails, and measure the prediction against simply trusting the promise.
- Feed the weather and port-congestion signals into the delay prediction itself. Today weather affects trip ETA, but not the promise forecast.
- Optimize against both the median and the P80 arrival time, so the advice can say "arrive safely with 80% confidence". Add a confidence interval and recency weighting to the delay prediction itself.
- Understand non-English emails and dates. The date parser currently handles English only, and all times are treated as UTC.
- Normalize port and agent names. "Rotterdam" and "rotterdam" are currently different records.
- Bring the promise flow into the web app: a persistent list of imported promises, with predict, recommend and approve buttons on each.
- Make approval do something: update the voyage, queue the action, and show it in the app.
- Real authentication and roles, so that only an authorized person can approve.

---

## Sources

- Open-Meteo for wind data
- OpenStreetMap contributors for map tiles
- Port, seaport and bunker-price reference data as credited in `backend/seed.py` (Upply Global Seaport Open Data, IMF PortWatch, USDA Agricultural Transportation Open Data Platform)
- The voyages dataset in `backend/data/maritime_voyages.csv` 
