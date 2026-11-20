from app.config import settings
from optimizer import cube_law_k


def rating_score(fuel_efficiency_rating: float | None) -> float:
    if fuel_efficiency_rating is None:
        return 0.0
    score = float(fuel_efficiency_rating)
    # Το νέο UI & telemetry στέλνουν 0..100, ενώ η βάση (seed_core.sql) χρησιμοποιεί -10..+10.
    if score > 10.0:
        score = (min(100.0, score) - 50.0) / 5.0
    return max(-10.0, min(10.0, score))


def vessel_k(max_speed_knots: float, fuel_efficiency_rating: int | None) -> float:
    score = rating_score(fuel_efficiency_rating)
    tons_per_day_at_max = settings.reference_tons_per_day_at_max * (1.0 - settings.rating_effect * score / 10.0)
    return cube_law_k(max_speed_knots, tons_per_day_at_max)