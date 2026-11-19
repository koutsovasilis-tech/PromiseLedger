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
9. [Tests](#tests)
10. [What is real and what is not](#what-is-real-and-what-is-not)
11. [Known limits and what we would do next](#known-limits-and-what-we-would-do-next)
12. [Sources](#sources)

---

## A worked example

An agent in Rotterdam emails that the berth will be free in ten days. The vessel is on the Piraeus to Rotterdam leg, 2,840.5 nautical miles, currently doing 18 knots.

At 18 knots the ship arrives after about 158 hours and then sits at anchor for roughly 82 hours waiting. Our model recommends 11.8 knots instead. It arrives when the berth is predicted to be ready, burns about 41 tonnes less fuel, and removes the waiting entirely.

Those figures come from our default cost assumptions (listed further down) and a synthetic history, so read them as a demonstration of the mechanism, not as a measured saving.

---

## What it does

### Reads promises from email

Paste an email into the panel, or connect a Gmail inbox. A local language model pulls out who is promising, which port, what kind of promise (berth, bunkers, ETA, pilot) and when. It only extracts text. Relative dates like "tomorrow" or "Tuesday" are resolved by ordinary code against the date the email was sent, so the same email always gives the same answer. Anything uncertain, such as a missing time, is flagged for review instead of guessed silently.

The Gmail option reads a mailbox over IMAP, read-only, and never marks anything as read. New emails go through the same extractor, and an email that has already been imported is skipped.

### Predicts when it will really happen

For each counterparty, port and promise type we keep the history of promised time against actual time. The prediction is the median delay plus a pessimistic P80, shown with how many past promises it rests on.

Some agents have only a handful of past promises. For those, the prediction borrows from everyone else at the same port, weighted so that one lucky or unlucky sample cannot dominate. As an agent builds a record, their own history takes over.

### Recommends a speed

Fuel burned per hour grows with the cube of speed, so per nautical mile it grows with the square. Racing to a berth that isn't ready is expensive, and so is waiting for it at anchor. The optimizer minimizes fuel cost plus waiting cost plus a penalty for arriving after the berth is gone. The answer is exact, not searched for: we solve it in closed form and test it against a brute-force sweep over thousands of speeds.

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

A separate trip planner routes a voyage between ports, reads wind along the route from Open-Meteo, and turns it into a speed penalty for each segment. ETA, fuel and CO2 are then estimated with that penalty applied. Fuel is predicted by an XGBoost model trained on a voyages dataset (`backend/data/maritime_voyages.csv`, 1,440 rows; retrain with `backend/scripts/train_xgboost.py`). If the model files are missing, the service falls back to a physics baseline.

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

Four containers run under Docker Compose: the React frontend, the FastAPI backend, PostgreSQL, and Ollama serving the language model.

The pure calculations (fuel physics, speed optimization, carbon cost, delay statistics, geometry, safety rules) live in modules with no database or web dependencies, which is what makes them testable on their own.

---

## Decisions we made on purpose

**The model reads, the code calculates.** A language model is good at turning an email into fields and unreliable at arithmetic. So it never computes a date, a cost or a speed. It outputs text fields under a fixed schema, and everything numeric is ordinary, repeatable code.

**The model runs on the machine.** Emails stay local. We use `qwen2.5:7b` through Ollama, so there is no per-request cost and it works offline once the model is downloaded.

**The chat cannot hurt the database.** Generated SQL is parsed and rejected unless it is a single SELECT on an allowed table, with a row limit. It then runs under a separate read-only database user with a statement timeout, and column permissions hide the stored raw email text from that user.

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
| GET | `/health` | Liveness |

---

## Tech stack

| Layer | What we used |
|---|---|
| Frontend | React, Vite, Tailwind CSS, lucide icons, Leaflet and MapLibre GL for the map |
| Backend | Python 3.12, FastAPI, SQLAlchemy (async), asyncpg, Pydantic |
| Database | PostgreSQL |
| Language model | `qwen2.5:7b` via Ollama, run locally with schema-constrained JSON output |
| Fuel ML | XGBoost with scikit-learn preprocessing |
| Routing and weather | `searoute`, Open-Meteo |
| Mail | IMAP (Python standard library) |
| Alerts | Pushover |
| SQL safety | sqlglot |
| Packaging | Docker Compose, one command to start everything |

---

## Data and assumptions

### The data is synthetic where it matters

The promise history (416 promises across 10 counterparties) is generated by a script with a fixed seed. Each counterparty was given its own behavior: one is reliable, one is chronically late at Rotterdam, one is erratic, one has only three records. The prediction finds those patterns, which shows the mechanism works. It says nothing about how accurate it would be on real agents. The same goes for the vessel list, the routes and the trips table.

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

You need Docker. The first start downloads the language model, about 5 GB, so allow some time and a decent connection.

```
docker compose up --build
```

Then:

| What | Where |
|---|---|
| App | http://localhost:5173 |
| API docs | http://localhost:8000/docs |

The database is created and filled automatically on a fresh volume. If you change the files in `backend/init_db`, remove the database volume first, because those scripts only run on an empty database.

Optional settings go in a `.env` file in the project root (see `.env.example`):

| Variable | Purpose |
|---|---|
| `GMAIL_ADDRESS`, `GMAIL_APP_PASSWORD` | Enables the inbox import. Use a dedicated mailbox, 2-Step Verification on, and an app password, never the normal password |
| `GMAIL_FOLDER` | A Gmail label to read instead of the whole inbox |
| `PUSHOVER_USER_KEY`, `PUSHOVER_APP_TOKEN` | Enables alert notifications. Empty means alerts are logged only |

To check a running system end to end:

```
docker compose exec api python smoke_test.py --write
docker compose exec api python smoke_test.py --write --llm
```

The second form also exercises the chat and the email extraction, which need the model to be ready and can take a few minutes.

---

## Tests

The calculation modules have their own tests:

```
docker compose exec api pytest
```

What they cover:

- the speed optimizer, checked against a brute-force sweep on hundreds of random cases
- the Eco, Budget and Fast options and the carbon cost, also checked against brute force
- delay statistics, including the sparse-history blending
- Gmail parsing and the inbox flow, run against a fake mail server
- SQL safety rules, route geometry, weather speed factors, safety rules and Pushover payloads

---

## What is real and what is not

We would rather say it than have a judge find it.

- The promise history, vessel list, routes and trips are generated data, as described above.
- The login screen is a stand-in. Any password is accepted and nothing is stored beyond the browser.
- Prediction quality on real counterparties is unknown. We have not measured it, because we have no real promise history.
- The EU ETS figures follow the rules as we read them, but we did not apply every exemption. In particular, some routes to small islands may be exempt, and we did not check whether Piraeus to Santorini is one of them.
- The cost model uses a first-order fuel law. It ignores cargo, hull fouling, currents and engine behavior at low load.

---

## Known limits and what we would do next

- Replace the synthetic history with a real one, even a few months of a single agent's emails, and measure the prediction against simply trusting the promise.
- Feed the weather and port-congestion signals into the delay prediction itself. Today weather affects trip ETA, but not the promise forecast.
- Optimize against both the median and the P80 arrival time, so the advice can say "arrive safely with 80% confidence".
- Understand non-English emails and dates. The date parser currently handles English only, and all times are treated as UTC.
- Normalize port and agent names. "Rotterdam" and "rotterdam" are currently different records.
- Show every imported promise in a persistent list, with predict and approve buttons on each.
- Real authentication and roles, so that only an authorized person can approve.

---

## Sources

- Open-Meteo for wind data
- OpenStreetMap contributors for map tiles
- Port, seaport and bunker-price reference data as credited in `backend/seed.py` (Upply Global Seaport Open Data, IMF PortWatch, USDA Agricultural Transportation Open Data Platform)
- The voyages dataset in `backend/data/maritime_voyages.csv` `[add source and licence]`
