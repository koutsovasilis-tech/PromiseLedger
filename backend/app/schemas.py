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


# ---------- Safety monitoring ----------
class VoyageCreate(BaseModel):
    vessel_id: int
    origin: list[float] = Field(min_length=2, max_length=2)       # [lon, lat]
    destination: list[float] = Field(min_length=2, max_length=2)  # [lon, lat]
    active_blockages: list[str] = []
    option: Literal["STANDARD", "ECO-FRIENDLY", "BUDGET-OPTIMIZED"] = "STANDARD"
    departed_at: datetime | None = None  # default: now


class PositionReport(BaseModel):
    lon: float = Field(ge=-180, le=180)
    lat: float = Field(ge=-90, le=90)
    timestamp: datetime | None = None  # time of the AIS fix; default: now