"""Real-time voyage fuel prediction backed by the XGBoost model trained on the
real maritime CSV (see backend/scripts/train_xgboost.py).

* Loads the trained artifacts once at startup (``load()``).
* Maps live route-leg parameters + an Open-Meteo hourly forecast onto the
  feature schema the model was trained with (``feature_columns.json``).
* If the model has not been trained (or fails to load / predict), it falls back
  to a baseline physics calculation and never raises.

Notes on artifacts: ``voyage_xgb.json`` contains only the booster. The one-hot
encoder and imputers fitted at training time live in ``voyage_pipeline.joblib``,
so inference goes through that pipeline. ``voyage_xgb.json`` and
``feature_columns.json`` are both required for the model to count as trained.
"""
from __future__ import annotations

import json
import logging
import math
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable, Mapping, Optional, Sequence

import numpy as np
import pandas as pd

logger = logging.getLogger(__name__)

BACKEND = Path(__file__).resolve().parents[2]
MODEL_DIR = BACKEND / "models"
MODEL_JSON = MODEL_DIR / "voyage_xgb.json"
SCHEMA_JSON = MODEL_DIR / "feature_columns.json"
PIPELINE_JOBLIB = MODEL_DIR / "voyage_pipeline.joblib"

ENGINE_XGB = "xgboost_real_dataset"
ENGINE_BASELINE = "physics_baseline"

KMH_PER_KNOT = 1.852
MS_PER_KNOT = 0.514444

# Open-Meteo hourly variable -> internal weather key.
_WEATHER_SOURCES = {
    "wind_speed_10m": "wind_speed",
    "wind_direction_10m": "wind_direction",
    "wind_gusts_10m": "wind_gusts",
    "temperature_2m": "temperature_c",
    "relative_humidity_2m": "humidity",
    "pressure_msl": "pressure_hpa",
    "cloud_cover": "cloud_cover",
    "visibility": "visibility_m",
    "precipitation": "precipitation_mm",
    "wave_height": "wave_height_m",
    "wave_period": "wave_period_s",
    "wave_direction": "wave_direction",
    "swell_wave_height": "swell_height_m",
}


def _norm(name: Any) -> str:
    return re.sub(r"[^a-z0-9]+", "_", str(name).strip().lower()).strip("_")


def _is_number(value: Any) -> bool:
    return isinstance(value, (int, float, np.integer, np.floating)) and not isinstance(value, bool) \
        and math.isfinite(float(value))


# --------------------------------------------------------------------------- #
# Baseline physics (fallback)
# --------------------------------------------------------------------------- #
# Reference daily fuel burn (tonnes/day) at a reference speed (knots), cubic
# speed law. Replace `baseline_fn` in the constructor with your existing
# calculation if you have one.
_BASELINE_REFERENCE = {
    "tanker": (35.0, 13.0),
    "cargo": (30.0, 14.0),
    "container": (60.0, 18.0),
    "bulk": (28.0, 12.5),
    "trawler": (6.0, 9.0),
    "fishing": (6.0, 9.0),
    "service": (10.0, 10.0),
    "default": (25.0, 13.0),
}


def baseline_fuel_physics(leg: Mapping[str, Any], weather: Mapping[str, float]) -> float:
    """Cubic speed-law fuel estimate in tonnes, with a simple weather penalty."""
    distance_nm = float(leg.get("distance_nm") or 0.0)
    speed_kn = float(leg.get("speed_knots") or 0.0)
    if distance_nm <= 0 or speed_kn <= 0:
        return 0.0
    ship_type = _norm(leg.get("ship_type") or "")
    ref_daily, ref_speed = _BASELINE_REFERENCE["default"]
    for key, ref in _BASELINE_REFERENCE.items():
        if key != "default" and key in ship_type:
            ref_daily, ref_speed = ref
            break
    hours = distance_nm / speed_kn
    daily = ref_daily * (speed_kn / ref_speed) ** 3
    wind_kn = float(weather.get("wind_speed_kn", 0.0) or 0.0)
    wave_m = float(weather.get("wave_height_m", 0.0) or 0.0)
    penalty = 1.0 + 0.008 * wind_kn + 0.05 * wave_m
    return float(daily * hours / 24.0 * penalty)


# --------------------------------------------------------------------------- #
# Service
# --------------------------------------------------------------------------- #
class MLPredictionService:
    def __init__(self, model_dir: Path | None = None,
                 baseline_fn: Optional[Callable[[Mapping[str, Any], Mapping[str, float]], float]] = None):
        self.model_dir = Path(model_dir) if model_dir else MODEL_DIR
        self.baseline_fn = baseline_fn or baseline_fuel_physics
        self.pipeline = None
        self.schema: dict[str, Any] = {}
        self.categories: dict[str, set[str]] = {}
        self.active = False
        self.fallback_reason: Optional[str] = "model not loaded"

    # -- loading ----------------------------------------------------------- #
    def load(self) -> bool:
        """Load trained artifacts. Never raises; returns True when XGBoost is active."""
        self.pipeline, self.schema, self.categories, self.active = None, {}, {}, False
        model_json = self.model_dir / MODEL_JSON.name
        schema_json = self.model_dir / SCHEMA_JSON.name
        pipeline_path = self.model_dir / PIPELINE_JOBLIB.name

        missing = [p.name for p in (model_json, schema_json, pipeline_path) if not p.is_file()]
        if missing:
            self.fallback_reason = f"model artifacts not found ({', '.join(missing)}); run scripts/train_xgboost.py"
            logger.warning("XGBoost model unavailable, using physics baseline: %s", self.fallback_reason)
            return False
        try:
            import joblib

            schema = json.loads(schema_json.read_text())
            if not schema.get("feature_columns"):
                raise ValueError("feature_columns.json has no feature_columns")
            pipeline = joblib.load(pipeline_path)
            self.categories = self._read_categories(pipeline, schema)
            self.pipeline, self.schema, self.active = pipeline, schema, True
            self.fallback_reason = None
            logger.info("Loaded XGBoost voyage model (validation R²=%.4f)", self.validation_r2 or float("nan"))
        except Exception as exc:  # noqa: BLE001 - must never crash startup
            self.fallback_reason = f"model failed to load: {exc}"
            logger.exception("Failed to load XGBoost model; using physics baseline")
            self.pipeline, self.schema, self.categories, self.active = None, {}, {}, False
        return self.active

    @staticmethod
    def _read_categories(pipeline, schema) -> dict[str, set[str]]:
        cats: dict[str, set[str]] = {}
        try:
            enc = pipeline.named_steps["preprocess"].named_transformers_["categorical"].named_steps["onehot"]
            for col, values in zip(schema.get("categorical_columns", []), enc.categories_):
                cats[col] = {str(v) for v in values}
        except Exception:  # noqa: BLE001 - vocabulary is optional
            pass
        return cats

    # -- metadata ---------------------------------------------------------- #
    @property
    def validation_r2(self) -> Optional[float]:
        return (self.schema.get("validation_metrics") or {}).get("r2") if self.active else None

    def metadata(self) -> dict[str, Any]:
        """Fields to merge into API response metadata."""
        if not self.active:
            return {"prediction_engine": ENGINE_BASELINE, "fallback_reason": self.fallback_reason}
        metrics = self.schema.get("validation_metrics", {})
        return {
            "prediction_engine": ENGINE_XGB,
            "model_validation_r2": metrics.get("r2"),
            "model_validation_mae": metrics.get("mae"),
            "model_validation_rmse": metrics.get("rmse"),
            "model_target": self.schema.get("target_column"),
            "model_training_rows": self.schema.get("training_rows"),
            "model_source_csv": self.schema.get("source_csv"),
        }

    # -- weather ----------------------------------------------------------- #
    @staticmethod
    def _parse_time(value: Any) -> Optional[datetime]:
        if isinstance(value, datetime):
            dt = value
        else:
            try:
                dt = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
            except ValueError:
                return None
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)

    def summarize_weather(self, hourly: Optional[Mapping[str, Sequence[Any]]], start_time: Any = None,
                          duration_h: Optional[float] = None, wind_speed_unit: str = "kmh") -> dict[str, float]:
        """Average the Open-Meteo hourly forecast over the leg's time window.

        ``wind_speed_unit`` is the unit Open-Meteo returned (its default is km/h;
        'kn', 'ms' and 'mph' are also handled). Wind is exposed as ``wind_speed_kn``.
        """
        if not hourly or not hourly.get("time"):
            return {}
        times = [self._parse_time(t) for t in hourly["time"]]
        idx = list(range(len(times)))
        start = self._parse_time(start_time) if start_time else None
        if start is not None and all(t is not None for t in times):
            end = start + timedelta(hours=max(duration_h or 1.0, 1.0))
            window = [i for i, t in enumerate(times) if start - timedelta(hours=1) <= t <= end]
            idx = window or idx
        elif duration_h:
            idx = idx[: max(int(math.ceil(duration_h)), 1)]

        out: dict[str, float] = {}
        for source, key in _WEATHER_SOURCES.items():
            series = hourly.get(source)
            if not series:
                continue
            vals = [float(series[i]) for i in idx if i < len(series) and _is_number(series[i])]
            if not vals:
                continue
            if key.endswith("direction"):  # circular mean
                rad = np.radians(vals)
                out[key] = float(np.degrees(np.arctan2(np.mean(np.sin(rad)), np.mean(np.cos(rad)))) % 360)
            else:
                out[key] = float(np.mean(vals))

        unit = wind_speed_unit.lower().replace("/", "").replace("_", "")
        factor = {"kmh": 1 / KMH_PER_KNOT, "kn": 1.0, "ms": 1 / MS_PER_KNOT, "mph": 0.868976}.get(unit, 1 / KMH_PER_KNOT)
        for src in ("wind_speed", "wind_gusts"):
            if src in out:
                out[f"{src}_kn"] = out[src] * factor
        return out

    @staticmethod
    def _weather_label(weather: Mapping[str, float]) -> Optional[str]:
        wind, wave = weather.get("wind_speed_kn"), weather.get("wave_height_m")
        if wind is None and wave is None:
            return None
        wind, wave = wind or 0.0, wave or 0.0
        if wind >= 34 or wave >= 4.0:
            return "stormy"
        if wind >= 17 or wave >= 1.5:
            return "moderate"
        return "calm"

    # -- feature mapping ---------------------------------------------------- #
    def _feature_value(self, column: str, leg: Mapping[str, Any], ctx: Mapping[str, Any]) -> Any:
        """Map one trained feature column to a live value (NaN when unknown)."""
        key = _norm(column)
        tokens = set(key.split("_"))
        kmh = "kmh" in tokens or ("km" in tokens and "h" in tokens)
        ms = "ms" in tokens or ("m" in tokens and "s" in tokens)

        # explicit leg values always win
        for k, v in leg.items():
            if _norm(k) == key and v is not None:
                return v

        if "wind" in tokens and ("direction" in tokens or "dir" in tokens):
            return ctx.get("wind_direction", np.nan)
        if "wind" in tokens:
            kn = ctx.get("wind_speed_kn")
            if kn is None:
                return np.nan
            return kn * KMH_PER_KNOT if kmh else kn * MS_PER_KNOT if ms else kn
        if tokens & {"wave", "waves", "swell"}:
            return ctx.get("wave_height_m", np.nan)
        if tokens & {"temperature", "temp"}:
            return ctx.get("temperature_c", np.nan)
        if "humidity" in tokens:
            return ctx.get("humidity", np.nan)
        if "pressure" in tokens:
            return ctx.get("pressure_hpa", np.nan)
        if "cloud" in tokens:
            return ctx.get("cloud_cover", np.nan)
        if "visibility" in tokens:
            return ctx.get("visibility_m", np.nan)
        if tokens & {"precipitation", "rain"}:
            return ctx.get("precipitation_mm", np.nan)
        if "distance" in tokens:
            return ctx["distance_nm"] * KMH_PER_KNOT if "km" in tokens else ctx["distance_nm"]
        if "speed" in tokens:
            kn = ctx["speed_knots"]
            return kn * KMH_PER_KNOT if kmh else kn * MS_PER_KNOT if ms else kn
        if tokens & {"duration", "hours"}:
            return ctx["duration_h"]
        if "days" in tokens:
            return ctx["duration_h"] / 24.0
        if "weather" in tokens:
            label = self._weather_label(ctx)
            known = self.categories.get(column)
            if label and known:
                match = next((c for c in known if c.strip().lower() == label), None)
                return match if match is not None else np.nan
            return label if label and not known else np.nan
        if key in {"ship_type", "vessel_type", "type"} or ("type" in tokens and tokens & {"ship", "vessel"}):
            return leg.get("ship_type", np.nan)
        # engine_efficiency, fuel_type, route/month, etc. unknown -> imputed by the pipeline
        return np.nan

    def build_features(self, leg: Mapping[str, Any], weather: Mapping[str, float]) -> pd.DataFrame:
        distance = float(leg["distance_nm"])
        speed = float(leg["speed_knots"])
        ctx = dict(weather)
        ctx.update({"distance_nm": distance, "speed_knots": speed, "duration_h": distance / speed})
        columns = self.schema["feature_columns"]
        categorical = set(self.schema.get("categorical_columns", []))
        row: dict[str, Any] = {}
        for col in columns:
            value = self._feature_value(col, leg, ctx)
            if col in categorical:
                row[col] = value if isinstance(value, str) else (np.nan if value is None or
                           (isinstance(value, float) and math.isnan(value)) else str(value))
            else:
                try:
                    row[col] = float(value)
                except (TypeError, ValueError):
                    row[col] = np.nan
        frame = pd.DataFrame([row], columns=columns)
        for col in categorical:
            frame[col] = frame[col].astype(object)
        return frame

    # -- prediction --------------------------------------------------------- #
    def predict_leg(self, leg: Mapping[str, Any], hourly: Optional[Mapping[str, Sequence[Any]]] = None,
                    wind_speed_unit: str = "kmh") -> dict[str, Any]:
        """Predict fuel for one route leg.

        ``leg`` needs ``distance_nm`` and ``speed_knots``; optional: ``ship_type``,
        ``start_time`` (ISO string/datetime) and any trained column by name
        (e.g. ``engine_efficiency``). Returns ``fuel`` plus the engine used.
        """
        try:
            distance, speed = float(leg["distance_nm"]), float(leg["speed_knots"])
            if distance <= 0 or speed <= 0:
                raise ValueError("distance_nm and speed_knots must be positive")
        except (KeyError, TypeError, ValueError) as exc:
            logger.warning("Invalid leg input: %s", exc)
            return {"fuel": 0.0, "prediction_engine": ENGINE_BASELINE, "error": str(exc)}

        weather = self.summarize_weather(hourly, leg.get("start_time"), distance / speed, wind_speed_unit)
        if self.active:
            try:
                features = self.build_features(leg, weather)
                fuel = max(float(self.pipeline.predict(features)[0]), 0.0)
                return {"fuel": fuel, "prediction_engine": ENGINE_XGB, "duration_h": distance / speed,
                        "weather": weather}
            except Exception:  # noqa: BLE001 - degrade gracefully per request
                logger.exception("XGBoost inference failed; using physics baseline for this leg")
        fuel = float(self.baseline_fn(leg, weather))
        return {"fuel": fuel, "prediction_engine": ENGINE_BASELINE, "duration_h": distance / speed,
                "weather": weather}

    def predict_route(self, legs: Sequence[Mapping[str, Any]], hourly: Optional[Mapping[str, Sequence[Any]]] = None,
                      wind_speed_unit: str = "kmh") -> dict[str, Any]:
        """Predict every leg and return totals plus API metadata."""
        results = [self.predict_leg(leg, hourly, wind_speed_unit) for leg in legs]
        engines = {r["prediction_engine"] for r in results}
        meta = self.metadata()
        if self.active and engines != {ENGINE_XGB}:  # some leg fell back at runtime
            meta = {**meta, "prediction_engine": ENGINE_BASELINE if engines == {ENGINE_BASELINE} else "mixed"}
        return {"legs": results, "total_fuel": float(sum(r["fuel"] for r in results)), "metadata": meta}


_service: Optional[MLPredictionService] = None


def get_ml_prediction_service() -> MLPredictionService:
    """Process-wide singleton. Call once at startup so the model loads eagerly."""
    global _service
    if _service is None:
        _service = MLPredictionService()
        _service.load()
    return _service