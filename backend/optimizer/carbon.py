# Κάλυψη του EU ETS για ναυτιλία: 100% για πλόες μεταξύ λιμανιών της ΕΕ, 50% όταν ΜΟΝΟ το ένα άκρο
# είναι λιμάνι της ΕΕ, 0% όταν κανένα άκρο δεν είναι.
def eu_ets_scope_factor(origin_in_eu: bool, destination_in_eu: bool) -> float:
    if origin_in_eu and destination_in_eu:
        return 1.0
    if origin_in_eu or destination_in_eu:
        return 0.5
    return 0.0


def carbon_cost(co2_tons: float, scope_factor: float, eua_price_per_ton: float) -> float:
    return co2_tons * scope_factor * eua_price_per_ton


# Η συνάρτηση του έργου, διορθωμένη: σύνταξη, ορθογραφία (co2_emissions_tons) και ένα προαιρετικό
# scope_factor που υπερισχύει του is_intra_eu (π.χ. 0.0 για πλόα εκτός ΕΕ).
def calculate_total_voyage_cost(
    fuel_consumed_tons: float,
    fuel_unit_price_eur: float,
    co2_emissions_tons: float,
    is_intra_eu: bool = True,
    eua_price_per_ton: float = 75.0,
    scope_factor: float | None = None,
) -> float:
    fuel_cost = fuel_consumed_tons * fuel_unit_price_eur
    if scope_factor is None:
        scope_factor = 1.0 if is_intra_eu else 0.5
    total_cost = fuel_cost + carbon_cost(co2_emissions_tons, scope_factor, eua_price_per_ton)
    return round(total_cost, 2)
