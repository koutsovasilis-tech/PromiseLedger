from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field

PromiseType = Literal["berth", "bunkers", "eta", "pilot", "other"]
CounterpartyType = Literal["agent", "supplier", "terminal"]


# ---------- Extraction ----------
class ExtractedPromise(BaseModel):
    """Αυτό είναι το schema που επιστρέφει το LLM. ΔΕΝ περιέχει τελική ώρα:
    οι σχετικές εκφράσεις ('Tuesday') λύνονται από κώδικα."""
    counterparty_name: str
    counterparty_type: CounterpartyType
    port: str
    promise_type: PromiseType
    date_text: str | None = Field(None, description="Η έκφραση ημερομηνίας όπως γράφτηκε, ή null")
    time_text: str | None = Field(None, description="Η ώρα όπως γράφτηκε (π.χ. 06:00), ή null")
    confidence: float = Field(ge=0, le=1)


class ExtractRequest(BaseModel):
    email_text: str = Field(min_length=10)
    sent_at: datetime | None = None  # αν λείπει, χρησιμοποιείται η τρέχουσα ώρα (UTC)


class PromiseOut(BaseModel):
    promise_id: int
    counterparty_id: int
    counterparty_name: str
    counterparty_type: CounterpartyType
    port: str
    promise_type: PromiseType
    promised_time: datetime
    confidence: float
    needs_review: bool
    review_reasons: list[str]


class OutcomeRequest(BaseModel):
    actual_time: datetime


# ---------- Prediction ----------
class PredictionOut(BaseModel):
    promise_id: int
    promised_time: datetime
    predicted_time: datetime          # promised + median delay
    p80_time: datetime                # promised + P80 delay
    median_delay_hours: float
    p80_delay_hours: float
    n_own_samples: int
    n_prior_samples: int
    basis: str


# ---------- Optimization ----------
class OptimizeRequest(BaseModel):
    vessel_id: int
    route_id: int
    current_speed_knots: float = Field(gt=0)
    distance_remaining_nm: float | None = Field(None, gt=0)  # default: routes.distance_nm
    now: datetime | None = None
    fuel_price_usd_per_ton: float | None = None


class OptimizeOut(BaseModel):
    recommendation_id: int
    status: str
    baseline_speed_knots: float
    recommended_speed_knots: float
    predicted_berth_time: datetime
    eta_at_recommended: datetime
    baseline_fuel_tons: float
    recommended_fuel_tons: float
    fuel_saved_tons: float
    cost_saved_usd: float
    feasible: bool
    assumptions: dict[str, Any]


class DecisionRequest(BaseModel):
    decided_by: str = Field(min_length=1)
    note: str | None = None


# ---------- Chat ----------
class ChatRequest(BaseModel):
    question: str = Field(min_length=3)


class ChatOut(BaseModel):
    answer: str
    sql: str | None
    rows: list[dict[str, Any]]
    row_count: int

class ScoreboardOut(BaseModel):
    total_completed_trips: int
    on_time_count: int
    delayed_count: int
    avg_delay_hours: float
    accuracy_percentage: float

class PromiseOutcomeResponse(BaseModel):
    status: str
    promise_id: int
    actual_time: datetime


# ---------- Trip planning ----------
class TripPlanRequest(BaseModel):
    origin: list[float] = Field(min_length=2, max_length=2)       # [lon, lat]
    destination: list[float] = Field(min_length=2, max_length=2)  # [lon, lat]
    active_blockages: list[str] = []                              # e.g. ["hormuz", "suez"]
    max_speed_knots: float = Field(20.0, gt=0)
    fuel_efficiency_rating: int | None = None
    fuel_price_usd_per_ton: float | None = Field(None, gt=0)
    time_cost_usd_per_hour: float | None = Field(None, ge=0)
    # Only used by the ML fuel benchmark (never by ETA / cube-law fuel). Optional: when missing, the benchmark
    # falls back to the training defaults and lists them in `defaulted_features`.
    ship_type: str | None = Field(None, description="One of the training ship types, e.g. 'Tanker Ship'")
    fuel_type: str | None = Field(None, description="Training fuel type: 'Diesel' or 'HFO'")


MLBenchmarkStatus = Literal["ok", "out_of_training_range", "model_unavailable", "invalid_input",
                            "unsupported_category", "inference_failed"]


class MLFuelBenchmark(BaseModel):
    """Optional `ml_fuel_benchmark` field of the trip plan. Informational: it never feeds ETA or fuel_tons.
    `predicted_fuel` is only set when status == 'ok', in `unit` (NOT tonnes: the dataset unit is undocumented)."""
    status: MLBenchmarkStatus
    engine: str | None = None
    predicted_fuel: float | None = None
    unit: str = "dataset_fuel_units"
    distance_nm: float | None = None
    training_distance_range: dict[str, float] | None = None
    inputs_used: dict[str, Any] = {}
    defaulted_features: list[str] = []
    message: str = ""


# ---------- Safety monitoring ----------
class VoyageCreate(BaseModel):
    vessel_id: int
    origin: list[float] = Field(min_length=2, max_length=2)       # [lon, lat]
    destination: list[float] = Field(min_length=2, max_length=2)  # [lon, lat]
    active_blockages: list[str] = []
    option: Literal["STANDARD", "FASTEST", "ECO-FRIENDLY", "BUDGET-OPTIMIZED"] = "STANDARD"
    departed_at: datetime | None = None  # default: now


class PositionReport(BaseModel):
    lon: float = Field(ge=-180, le=180)
    lat: float = Field(ge=-90, le=90)
    timestamp: datetime | None = None  # time of the AIS fix; default: now

# ---------- Live telemetry ----------
class WindSample(BaseModel):
    lon: float = Field(ge=-180, le=180)
    lat: float = Field(ge=-90, le=90)
    wind_speed_kmh: float = Field(ge=0)


class TelemetrySessionCreate(BaseModel):
    """Start a live-telemetry session along an already planned route (the one returned by POST /trips/plan)."""
    route_coordinates: list[list[float]] = Field(min_length=2)    # [[lon, lat], ...]
    speed_knots: float = Field(gt=0)                              # engine speed of the chosen option
    max_speed_knots: float = Field(20.0, gt=0)
    fuel_efficiency_rating: int | None = Field(None, ge=0, le=100)
    fuel_price_usd_per_ton: float | None = Field(None, gt=0)
    time_cost_usd_per_hour: float | None = Field(None, ge=0)
    vessel_name: str = "M/V Blue Star 1"
    weather_samples: list[WindSample] = []                        # plan.weather.samples: wind is interpolated from them
    time_scale: float | None = Field(None, gt=0, le=100000)       # simulated s per real s; default settings.telemetry_time_scale
    feed_id: str | None = None                                    # e.g. MMSI; used only when TELEMETRY_FEED_URL is set


class TelemetryControl(BaseModel):
    """Demo controls. Every field is optional; only the ones sent are applied."""
    time_scale: float | None = Field(None, gt=0, le=100000)
    speed_knots: float | None = Field(None, gt=0)
    storm: bool | None = None
    restart: bool = False


class TelemetryOut(BaseModel):
    session_id: str
    seq: int
    source: Literal["simulation", "feed"]
    feed_error: str | None = None
    vessel_name: str
    status: Literal["ON_COURSE", "WEATHER_DELAY", "ARRIVED"]
    reported_at: datetime                 # server clock when this snapshot was produced
    sim_time: datetime                    # simulated voyage clock (== reported_at when the source is a real feed)
    position: list[float]                 # [lon, lat]
    heading_deg: float                    # course over ground, 0..360 clockwise from north
    speed_knots: float                    # speed through water (engine setting)
    sog_knots: float                      # speed over ground (after wind losses)
    fuel_burn_tons_per_day: float
    fuel_used_tons: float
    fuel_cost_used_usd: float
    total_distance_nm: float
    distance_covered_nm: float
    distance_remaining_nm: float
    progress_pct: float
    off_route_nm: float | None = None     # feed only: cross-track distance from the planned route
    eta_at: datetime | None = None
    eta_hours_remaining: float | None = None
    planned_eta_hours: float
    delay_hours: float                    # projected arrival minus planned arrival
    projected_total_cost_usd: float
    wind_kmh: float
    speed_factor: float
    storm_active: bool
    time_scale: float