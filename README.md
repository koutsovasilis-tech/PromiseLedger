# Promise Ledger

### Smart Maritime Operations Assistant

**One command center that turns voyage, weather and inbox signals into fast, explainable operational decisions.**

Ships constantly adjust speed around promises that arrive by email: *"the berth will be free at 06:00"*, *"bunkers on Tuesday"*. When a promise slips, the vessel either burns fuel racing to a berth that isn't ready, or arrives late and pays for it. Nobody keeps score of who actually keeps their word.

Promise Ledger keeps that score. It reads the email, checks what that agent or supplier has really done at that port before, predicts when the thing will actually happen, and recommends the speed that gets the ship there *just in time*. A person approves every recommendation, and the real outcome is written back so the next prediction is a little better.

> Demo video: [`[add link]`](https://youtu.be/z4gc24ddw_0)
> Team: George-Anastasios Koutsovasilis · Sotiris Papaswthriou · Alexandros Drakopoulos · Giannhs Panoushs · Antzela Kalemi

---

## Why it stands out

| | |
|---|---|
| **Map-first command center** | Route control on the left, voyage metrics on the right, live telemetry below. Decisions happen where the voyage is. |
| **The model reads, the code calculates** | The language model only turns emails into fields. Every date, cost and speed comes from plain, repeatable, tested code. |
| **Private by design** | Email extraction and chat run on a local model (`qwen2.5:7b` via Ollama). Emails never leave your machine and there are no per-request AI fees. |
| **Explainable answers** | Every recommendation lists its assumptions. Every chat answer shows its SQL and the rows behind it. |
| **A person stays in charge** | The system recommends, a human approves, and the outcome feeds back into the ledger. |
| **One command to run** | `docker compose up --build` starts the database, local AI, API and app with health-checked start-up order. |

---

## A worked example

An agent in Rotterdam emails that the berth will be free in ten days. The vessel is on the Piraeus to Rotterdam leg, 2,840.5 nautical miles, currently doing 18 knots.

At 18 knots the ship arrives after about 158 hours, then waits at anchor for roughly 82 hours. Promise Ledger recommends **11.8 knots**: the ship arrives when the berth is predicted to be ready, burns about **41 tonnes less fuel**, and the waiting disappears.

*Figures use the default cost assumptions listed below and a seeded demo history, so they illustrate the mechanism rather than a measured fleet saving.*

---

## What it does

### Plans weather-aware voyages on a live map
- **Sea routing** with `searoute`, from 30 preset ports in 5 regions or any latitude/longitude.
- **Closable chokepoints**: Suez, Panama, Bab el-Mandeb, Hormuz, Bosporus, Gibraltar. Closing one removes it from the sea-lane graph, the route re-plans, and the app reports the **extra miles** of the detour. If no sea path exists, the point is flagged as unreachable instead of drawing a line across land.
- **Wind along the route** from Open-Meteo at 8 points in one batched call, turned into a speed penalty per segment. Hover any sample to see wind, speed factor and position.
- **Four voyage profiles side by side**: Standard, Fastest, Eco-Friendly and Budget-Optimized, each with ETA, fuel, CO₂ and total cost.
- **Resilient**: if the weather feed drops, planning stays live and the fallback is clearly labelled.

At the default vessel (20 kn max), **Eco vs Standard burns 41.5% less fuel for a 30.8% longer trip**, which is the cube law made visible in one glance.

### Benchmarks fuel with machine learning, safely
An XGBoost model (1,440 voyages, validation R² 0.95) shows a fuel estimate next to the physics-based options. It **never overrides** the plan, and it returns `out_of_training_range` for distances it has not seen (trained on 20–498 nm) instead of guessing.

### Reads promises from email
Paste an email into the app or connect a Gmail inbox (read-only IMAP, never marks anything as read). A local model extracts who is promising, which port, which type (berth, bunkers, ETA, pilot) and when. Relative dates such as "tomorrow" or "Tuesday" are resolved by ordinary code against the date the email was sent, so **the same email always gives the same answer**. Anything uncertain is flagged for review rather than guessed. Already-imported emails are skipped.

### Predicts when a promise will really happen
For each counterparty, port and promise type we keep promised time against actual time. The prediction is the **median delay plus a pessimistic P80**, shown with the number of past promises behind it. Newer agents with little history borrow, with weighting, from everyone else at the same port, and take over with their own record as it grows.

### Recommends the speed that arrives just in time
Fuel burn per hour grows with the cube of speed. The optimizer balances fuel cost, waiting cost and a late-arrival penalty, and solves it **in closed form**, so the answer is exact rather than searched for. If the berth cannot be made even at full speed, it says so instead of quietly returning the maximum.

### Compares Eco, Budget and Fast with EU ETS-aware costing
The `/route-options` API prices three options per vessel, including carbon cost under EU ETS shipping rules (100% of emissions for EU-to-EU voyages, 50% when one end is an EU port, none otherwise).

| Option | Speed rule |
|---|---|
| Fast | The vessel's maximum speed |
| Budget | Lowest total of fuel, carbon and time cost |
| Eco | Slow steaming, never faster than Budget |

### Shows a vessel moving along the plan
Start a live telemetry session on any planned route. The vessel advances using the same fuel and wind physics, with adjustable time scale, speed and a storm control. The fleet dock labels whether you are watching the simulation or a real feed (set `TELEMETRY_FEED_URL` to plug one in; it falls back to simulation if the feed is unavailable).

### Watches voyages and raises the alarm
Registered voyages are checked every 60 seconds against plain, auditable rules:
- overdue against ETA plus a buffer (the larger of 2 hours or 10% of the voyage)
- AIS silent for more than 90 minutes
- silent far longer, flagged as possible **dark-fleet** behaviour
- position far from the planned route (50 nm by default)
- implied speed no ship could achieve, suggesting a bad or spoofed position

Alerts go out via **Pushover**, with emergency priority for the most serious ones, and the same alert is not repeated within an hour.

### Answers questions about your data
Ask in plain language. The chat writes SQL, runs it, and answers from the rows it got back, always showing the SQL and the rows. Totals, medians and percentiles are computed by the query, not the model.

The chat **cannot hurt the database**: generated SQL is parsed and rejected unless it is a single `SELECT` on an allowed table with a row limit and an allow-listed set of functions, then runs under a separate read-only user with a statement timeout. The stored raw email text is hidden from that user at column level.

### Keeps a person in the loop, and learns
Recommendations are saved as pending. A person approves or rejects each one, with who and when recorded. When the real event happens, entering the actual time feeds the ledger and the **scoreboard** shows how often promises held within an hour.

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

Five services run under Docker Compose: the frontend (production build on nginx), the FastAPI backend, PostgreSQL, Ollama serving the language model, and a one-shot job that downloads the model. The pure calculations (fuel physics, speed optimization, carbon cost, delay statistics, geometry, safety rules) live in modules with no database or web dependencies, which is what makes them independently testable.

### Where to find each feature

| Capability | In the web app | Through the API |
|---|---|---|
| Route planning, wind, ETA, fuel, CO₂, four profiles, chokepoints | Yes | `POST /trips/plan` |
| Live voyage telemetry | Yes (fleet dock) | `/monitoring/telemetry/sessions` |
| Email to promise extraction | Yes | `POST /promises/extract` |
| Gmail inbox import | Yes (Inbox button) | `/inbox/status`, `/inbox/sync` |
| Voyage Copilot and chat over the data | Yes | `POST /chat` |
| Delay prediction, speed advice, approval, outcomes, scoreboard | Via Swagger | See [Try the promise flow](#try-the-promise-flow) |
| EU ETS-aware Eco / Budget / Fast pricing | Via Swagger | `POST /route-options` |
| Safety monitoring and Pushover alerts | Runs in the background | `/monitoring/voyages` |

---

## Decisions we made on purpose

- **The model reads, the code calculates.** Language models are good at turning an email into fields and unreliable at arithmetic, so the model never computes a date, cost or speed.
- **The model runs on the machine.** Emails stay local, there is no per-request cost, and it works offline once downloaded.
- **Defence in depth for the chat.** Parsing, allow-lists, a read-only database user, a timeout and column permissions.
- **Sparse history is handled explicitly.** A new agent is not judged on three data points; the prediction blends their record with the port's and shows how many samples each side contributed.
- **A person decides.** The system never changes a ship's speed on its own.
- **Assumptions are visible.** Every recommendation returns the prices, costs and constants behind it, and they all live in one settings file.
- **Uncertainty is labelled.** Out-of-range, offline and needs-review states are shown, never hidden.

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
| POST | `/trips/plan` | Route, weather-adjusted ETA, fuel and CO₂ |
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
| Frontend | React, Vite, Tailwind CSS, lucide icons, Leaflet and MapLibre GL |
| Backend | Python 3.12, FastAPI, SQLAlchemy (async), asyncpg, Pydantic |
| Database | PostgreSQL |
| Language model | `qwen2.5:7b` via Ollama, run locally with schema-constrained JSON output |
| Fuel benchmark | XGBoost with a scikit-learn pipeline |
| Routing and weather | `searoute`, Open-Meteo |
| Mail | IMAP (Python standard library) |
| Alerts | Pushover |
| SQL safety | sqlglot |
| Packaging | Docker Compose with health checks; production frontend served by nginx |

---

## Run it

You need Docker with Compose v2. The first start builds the images and downloads the language model (about 5 GB). On a smaller machine, put `OLLAMA_MODEL=qwen2.5:3b` in `.env` before the first start.

```
docker compose up --build
```

| What | Where |
|---|---|
| App | http://localhost:5173 |
| API docs | http://localhost:8000/docs |
| Readiness | http://localhost:8000/health/ready |

Start-up order is enforced with health checks. The model downloads in the background; until it is there, chat and email extraction answer `503` with a clear message and `/health/ready` shows `llm_model_ready: false`. Everything else works in the meantime.

Only ports 8000 (API) and 5173 (app) are published. The database and model server stay inside the Compose network, so a Postgres or Ollama already on your machine will not collide. If a port is taken, set `API_PORT` or `FRONTEND_PORT` in `.env` and keep `VITE_API_URL` and `CORS_ORIGINS` consistent (then rebuild, since `VITE_API_URL` is baked into the frontend build).

The database is created and seeded on first start from `backend/init_db`, which only runs against an empty database. To reset it, run `docker compose down`, find the volume ending in `_pgdata` with `docker volume ls`, and remove it with `docker volume rm`. Avoid `docker compose down -v` unless you also want to re-download the model.

**Configuration is optional.** Without a `.env` the defaults work. To change something, copy `.env.example` to `.env`:

| Variable | Purpose |
|---|---|
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | Database login (password must be URL-safe) |
| `OLLAMA_MODEL` | Which model to download and use |
| `API_PORT`, `FRONTEND_PORT`, `VITE_API_URL`, `CORS_ORIGINS` | Ports and addresses |
| `GMAIL_ADDRESS`, `GMAIL_APP_PASSWORD`, `GMAIL_FOLDER` | Enables inbox import (use a dedicated mailbox with an app password) |
| `PUSHOVER_USER_KEY`, `PUSHOVER_APP_TOKEN` | Enables alert notifications; empty means alerts are logged |
| `TELEMETRY_FEED_URL`, `TELEMETRY_FEED_API_KEY` | Optional real position feed |

For development, add the second compose file for API auto-reload and a published database on `127.0.0.1:5432`:

```
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build
```

Frontend only: `cd frontend && npm install && npm run dev`.

Check health with `docker compose ps`: `db`, `ollama`, `api` and `frontend` should be healthy (`ollama-init` exits once the model is downloaded).

---

## Try the promise flow

Open http://localhost:8000/docs (the model must be ready, see `/health/ready`, for step 1).

1. `POST /promises/extract` with an email dated a few days from today:

   ```
   {"email_text": "Subject: Berth Rotterdam\n\nDear Captain, the berth will be free on 28 November 2026 at 06:00.\n\nRegards,\nRotterdam Maritime Agency"}
   ```

2. `POST /promises/{promise_id}/predict` gives the predicted real time, the P80 and how many past promises it rests on. Rotterdam Maritime Agency has a long history in the seed data.
3. `POST /promises/{promise_id}/optimize` with `{"vessel_id": 1, "route_id": 1, "current_speed_knots": 18, "distance_remaining_nm": 500}` returns the recommended speed, the fuel and cost comparison, and a `recommendation_id`.
4. `POST /recommendations/{recommendation_id}/approve` with `{"decided_by": "your name"}`.
5. `POST /promises/{promise_id}/outcome` with `{"actual_time": "<an ISO time>"}`, then `GET /promises/scoreboard`.

For Eco, Budget and Fast: `POST /route-options` with `{"vessel_id": 1, "distance_nm": 127}`.

---

## Quality

- **Tests** cover route geometry, weather speed factors, safety rules, telemetry, Pushover payloads and the ML benchmark (`backend/tests`). Run them in the API container:
  ```
  docker compose exec api sh -c "pip install -q pytest && python -m pytest"
  ```
- **Golden evaluation** for the two language-model features: 15 questions for the chat (compared by execution accuracy against reference SQL) and 11 emails for the extractor (counterparty, type, port, promise type, final time). Run `docker compose exec api python -m scripts.eval_golden`.
- **Physics is separate from AI.** Because the maths is pure code, it is tested independently of the model.

---

## Demo scope and what's next

Promise Ledger was built for a hackathon, so a few pieces are deliberately stand-ins that make the full flow demonstrable end to end:

- **Demo data.** The promise history (416 promises, 10 counterparties), vessels, routes and trips are generated with a fixed seed. Each counterparty has its own behaviour (reliable, chronically late at Rotterdam, erratic, very little history), which lets the prediction visibly find those patterns. Accuracy on real agents is the first thing to measure with real data.
- **Demo login and telemetry.** The login screen is a placeholder and the vessel feed is simulated; a real position feed plugs in through `TELEMETRY_FEED_URL`.
- **Wind is current conditions**, not yet a forecast for the time the ship reaches each segment.
- **Cost model.** A first-order cube-law fuel model with one currency unit; allowance prices are a setting, not a market feed, and not every EU ETS exemption is applied.
- **ML benchmark.** Trained on a public voyages dataset of short coastal routes with undocumented target units, so it is shown as a labelled benchmark and never drives a decision.
- **Prediction.** Matching is by exact counterparty, port and promise type, and the speed advice optimizes one predicted time.

**Next up**

- Bring the promise flow (list, predict, recommend, approve) into the web app and make approval trigger a downstream action
- Replace seeded history with a real agent's emails and measure against simply trusting the promise
- Optimize against both the median and the P80 so advice can say "arrive safely with 80% confidence"
- Feed weather and port congestion into the delay prediction; use forecast wind per segment
- Non-English emails and dates, and normalised port and agent names
- Live AIS, real authentication and roles, and a full global port list

---

## Sources

- Open-Meteo for wind data
- OpenStreetMap contributors for map tiles
- Port, seaport and bunker-price reference data as credited in `backend/seed.py` (Upply Global Seaport Open Data, IMF PortWatch, USDA Agricultural Transportation Open Data Platform)
- The voyages dataset in `backend/data/maritime_voyages.csv`
