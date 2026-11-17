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


@dataclass(frozen=True)
class TripPlan:
    speed_knots: float
    hours: float
    fuel_tons: float
    fuel_cost_usd: float
    time_cost_usd: float

    @property
    def total_cost_usd(self) -> float:
        return self.fuel_cost_usd + self.time_cost_usd


def trip_plan(distance_nm: float, k: float, speed_knots: float, fuel_price: float, hourly_cost: float) -> TripPlan:
    hours = distance_nm / speed_knots
    fuel = fuel_tons(k, speed_knots, distance_nm)
    return TripPlan(speed_knots, hours, fuel, fuel * fuel_price, hours * hourly_cost)


# Συνολικό κόστος = καύσιμο + ώρες * ωριαίο λειτουργικό κόστος. Παράγωγος μηδέν:
# price*k*V*D/12 = hourly*D/V^2  =>  V = (12*hourly / (price*k))^(1/3), περιορισμένο στα όρια.
def budget_speed(k: float, v_min: float, v_max: float, fuel_price: float, hourly_cost: float) -> float:
    if hourly_cost <= 0:
        return v_min
    v = (12.0 * hourly_cost / (fuel_price * k)) ** (1 / 3)
    return min(v_max, max(v_min, v))


# fast = μέγιστη ταχύτητα. budget = φθηνότερη συνολικά. eco = slow steaming (eco_fraction της
# μέγιστης), αλλά ποτέ ταχύτερη από το budget, ώστε να ισχύει πάντα eco <= budget <= fast.
def route_options(distance_nm: float, k: float, v_min: float, v_max: float, fuel_price: float,
                  hourly_cost: float, eco_fraction: float = 0.6,
                  carbon_per_ton_fuel: float = 0.0) -> dict[str, TripPlan]:
    if not distance_nm > 0:
        raise ValueError("distance_nm must be > 0")
    if not (0 < v_min <= v_max):
        raise ValueError("need 0 < v_min <= v_max")
    if not k > 0 or not fuel_price > 0:
        raise ValueError("k and fuel_price must be > 0")
    if hourly_cost < 0:
        raise ValueError("hourly_cost must be >= 0")
    if not (0 < eco_fraction <= 1):
        raise ValueError("eco_fraction must be in (0, 1]")
    if carbon_per_ton_fuel < 0:
        raise ValueError("carbon_per_ton_fuel must be >= 0")
    # Το κόστος άνθρακα είναι ανάλογο του καυσίμου, άρα μπαίνει στην "ενεργή" τιμή καυσίμου του Budget.
    # Τα TripPlan κρατούν καύσιμο και χρόνο, και ο άνθρακας προστίθεται από τον καλούντα.
    budget = budget_speed(k, v_min, v_max, fuel_price + carbon_per_ton_fuel, hourly_cost)
    eco = min(budget, max(v_min, eco_fraction * v_max))
    speeds = {"eco": eco, "budget": budget, "fast": v_max}
    return {name: trip_plan(distance_nm, k, v, fuel_price, hourly_cost) for name, v in speeds.items()}
