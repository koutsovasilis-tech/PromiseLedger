from dataclasses import dataclass

from .fuel import fuel_tons


@dataclass(frozen=True)
class Voyage:
    distance_nm: float
    available_in_hours: float   # ώρες από τώρα μέχρι την προβλεπόμενη ελευθέρωση του berth (μπορεί να είναι <= 0)
    v_min: float
    v_max: float
    k: float                    # σταθερά νόμου κύβου

    def __post_init__(self):
        if not self.distance_nm > 0:
            raise ValueError("distance_nm must be > 0")
        if not (0 < self.v_min <= self.v_max):
            raise ValueError("need 0 < v_min <= v_max")
        if not self.k > 0:
            raise ValueError("k must be > 0")


@dataclass(frozen=True)
class CostParams:
    fuel_price_usd_per_ton: float
    wait_cost_usd_per_hour: float
    late_cost_usd_per_hour: float

    def __post_init__(self):
        if not self.fuel_price_usd_per_ton > 0:
            raise ValueError("fuel_price_usd_per_ton must be > 0")
        if self.wait_cost_usd_per_hour < 0 or self.late_cost_usd_per_hour < 0:
            raise ValueError("wait/late costs must be >= 0")


@dataclass(frozen=True)
class SpeedPlan:
    speed_knots: float
    eta_hours: float
    fuel_tons: float
    wait_hours: float
    late_hours: float
    fuel_cost_usd: float
    wait_cost_usd: float
    late_cost_usd: float

    @property
    def cost_usd(self) -> float:
        return self.fuel_cost_usd + self.wait_cost_usd + self.late_cost_usd


@dataclass(frozen=True)
class Optimization:
    best: SpeedPlan
    baseline: SpeedPlan
    feasible: bool  # False αν ούτε στη v_max προλαβαίνει το berth

    @property
    def fuel_saved_tons(self) -> float:      # αρνητικό αν η σύσταση καίει ΠΕΡΙΣΣΟΤΕΡΟ (π.χ. baseline πολύ αργό)
        return self.baseline.fuel_tons - self.best.fuel_tons

    @property
    def cost_saved_usd(self) -> float:
        return self.baseline.cost_usd - self.best.cost_usd


def evaluate(voyage: Voyage, costs: CostParams, speed_knots: float) -> SpeedPlan:
    eta = voyage.distance_nm / speed_knots
    fuel = fuel_tons(voyage.k, speed_knots, voyage.distance_nm)
    wait = max(0.0, voyage.available_in_hours - eta)
    late = max(0.0, eta - voyage.available_in_hours)
    return SpeedPlan(
        speed_knots=speed_knots, eta_hours=eta, fuel_tons=fuel, wait_hours=wait, late_hours=late,
        fuel_cost_usd=fuel * costs.fuel_price_usd_per_ton,
        wait_cost_usd=wait * costs.wait_cost_usd_per_hour,
        late_cost_usd=late * costs.late_cost_usd_per_hour,
    )


# Κόστος = καύσιμο + αναμονή (φτάνει νωρίς) + καθυστέρηση (φτάνει αργά), με ETA = D / V.
# Για V >= D/A (A = ώρες μέχρι το berth) όλα αυξάνονται με το V, άρα βέλτιστο το V = D/A.
# Για V < D/A μηδενίζουμε την παράγωγο: price*k*V*D/12 = late*D/V^2  =>  V = (12*late / (price*k))^(1/3)
def optimize(voyage: Voyage, costs: CostParams, baseline_speed_knots: float) -> Optimization:
    lo, hi = voyage.v_min, voyage.v_max
    clip = lambda v: min(hi, max(lo, v))  # noqa: E731

    candidates = [lo, hi]
    if voyage.available_in_hours > 0:
        candidates.append(clip(voyage.distance_nm / voyage.available_in_hours))  # just-in-time
    if costs.late_cost_usd_per_hour > 0:
        v_late = (12.0 * costs.late_cost_usd_per_hour / (costs.fuel_price_usd_per_ton * voyage.k)) ** (1 / 3)
        candidates.append(clip(v_late))                                          # αποδοχή καθυστέρησης

    best = min((evaluate(voyage, costs, v) for v in candidates), key=lambda p: p.cost_usd)
    feasible = voyage.available_in_hours > 0 and voyage.distance_nm / hi <= voyage.available_in_hours
    return Optimization(best=best, baseline=evaluate(voyage, costs, baseline_speed_knots), feasible=feasible)
