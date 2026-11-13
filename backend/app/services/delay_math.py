import numpy as np


def weighted_quantile(values, weights, q: float) -> float:
    v = np.asarray(values, float)
    w = np.asarray(weights, float)
    order = np.argsort(v)
    v, w = v[order], w[order]
    cum = (np.cumsum(w) - 0.5 * w) / w.sum()
    return float(np.interp(q, cum, v))


# Shrinkage: οι δικές μας παρατηρήσεις έχουν βάρος 1 η καθεμία, ενώ το prior μετράει συνολικά
# σαν k "εικονικές" παρατηρήσεις, κατανεμημένες ισόποσα στα δείγματά του.
def combine(own: list[float], prior: list[float], k: float) -> tuple[float, float]:
    values = list(own) + list(prior)
    weights = [1.0] * len(own) + ([k / len(prior)] * len(prior) if prior else [])
    return weighted_quantile(values, weights, 0.5), weighted_quantile(values, weights, 0.8)
