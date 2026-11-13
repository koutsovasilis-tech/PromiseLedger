"""Adapter: μεταφράζει δεδομένα βάσης + config σε παραμέτρους για το καθαρό πακέτο `optimizer`."""
from app.config import settings
from optimizer import cube_law_k


def vessel_k(max_speed_knots: float, fuel_efficiency_rating: int | None) -> float:
    """ΠΑΡΑΔΟΧΗ: το fuel_efficiency_rating (0-100) κλιμακώνει μια βασική κατανάλωση στη max ταχύτητα
    (rating 100 → -50%, rating 0 → baseline). Να αντικατασταθεί με πραγματικά δεδομένα
    (π.χ. στήλη design_consumption_tons_per_day στον πίνακα vessels)."""
    rating = 50 if fuel_efficiency_rating is None else max(0, min(100, fuel_efficiency_rating))
    tons_per_day_at_max = settings.reference_tons_per_day_at_max * (1.0 - 0.5 * rating / 100.0)
    return cube_law_k(max_speed_knots, tons_per_day_at_max)
