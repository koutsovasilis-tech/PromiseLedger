import logging

from app.config import settings
from optimizer import cube_law_k

log = logging.getLogger("uvicorn.error")


# ΠΑΡΑΔΟΧΗ: το fuel_efficiency_rating της βάσης είναι βαθμός από -10 (σπάταλο) έως +10 (αποδοτικό)
# και αλλάζει την κατανάλωση κατά ±rating_effect στα άκρα. Να αντικατασταθεί με πραγματικά δεδομένα
# κατανάλωσης, π.χ. στήλη design_consumption_tons_per_day στον πίνακα vessels.
def rating_score(fuel_efficiency_rating: float | None) -> float:
    if fuel_efficiency_rating is None:
        return 0.0
    score = float(fuel_efficiency_rating)
    if not -10.0 <= score <= 10.0:
        log.warning("fuel_efficiency_rating=%s είναι εκτός -10..10 (παλιά δεδομένα;). Τρέξε ξανά το seed.py.", score)
    return max(-10.0, min(10.0, score))


def vessel_k(max_speed_knots: float, fuel_efficiency_rating: int | None) -> float:
    score = rating_score(fuel_efficiency_rating)
    tons_per_day_at_max = settings.reference_tons_per_day_at_max * (1.0 - settings.rating_effect * score / 10.0)
    return cube_law_k(max_speed_knots, tons_per_day_at_max)
