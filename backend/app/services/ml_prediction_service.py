"""ML fuel benchmark: an XGBoost model trained on the voyages CSV (see scripts/train_xgboost.py).

What it is, and what it is not
  * It predicts ``fuel_consumption`` (the CSV target) from ship type, month, distance, fuel type, weather
    label and engine efficiency. It has NO speed input, so it cannot predict ETA and it does not react to the
    speed option chosen. It is therefore only a *benchmark* shown next to the cube-law figures; it never
    replaces them (see ``trip_service.plan_trip``).
  * The CSV does not document the unit of its target. Predictions are reported in ``dataset_fuel_units`` and
    are never converted to, or mixed with, the tonnes of the cube-law model.
  * Tree models extrapolate flat, so the service refuses to predict outside the training range of the
    distance feature (``distance_min`` / ``distance_max`` in ``feature_columns.json``). Routes much longer than
    the training data (e.g. Piraeus - Rotterdam) get ``status == "out_of_training_range"``.

Behaviour
  * ``load()`` runs once at startup (``main.py`` lifespan) and never raises. Missing, unreadable or
    inconsistent artifacts leave the service inactive; ``predict_leg`` then returns ``model_unavailable``.
  * ``predict_leg`` never raises either. It always returns a dict with a ``status``:
    ``ok`` | ``out_of_training_range`` | ``model_unavailable`` | ``invalid_input`` | ``unsupported_category``
    | ``inference_failed``. Only ``ok`` carries a ``predicted_fuel``.
  * Features the caller does not provide are filled with the training defaults (median / most frequent value
    the pipeline's imputers learned) and listed in ``defaulted_features``; no uncontrolled NaN reaches the
    model. A category that was explicitly provided but never seen in training is refused, not guessed.

The pipeline (``voyage_pipeline.joblib``) contains the fitted imputers, the one-hot encoder and the booster,
so inference goes through it. ``voyage_xgb.json`` is the same booster in XGBoost's portable format; it is not
needed at runtime.
"""
from __future__ import annotations

import calendar
import json
import logging
import math
from datetime import date, datetime
from pathlib import Path
from typing import Any, Mapping, Optional

import numpy as np
import pandas as pd

logger = logging.getLogger(__name__)

BACKEND = Path(__file__).resolve().parents[2]
MODEL_DIR = BACKEND / "models"
MODEL_JSON = MODEL_DIR / "voyage_xgb.json"
SCHEMA_JSON = MODEL_DIR / "feature_columns.json"
PIPELINE_JOBLIB = MODEL_DIR / "voyage_pipeline.joblib"

ENGINE_XGB = "xgboost_real_dataset"
DEFAULT_TARGET_UNIT = "dataset_fuel_units"

STATUS_OK = "ok"
STATUS_OUT_OF_RANGE = "out_of_training_range"
STATUS_UNAVAILABLE = "model_unavailable"
STATUS_INVALID = "invalid_input"
STATUS_UNSUPPORTED = "unsupported_category"
STATUS_INFERENCE_FAILED = "inference_failed"

KMH_PER_KNOT = 1.852


def _norm(name: Any) -> str:
    return "_".join("".join(ch if ch.isalnum() else " " for ch in str(name).strip().lower()).split())


def _finite(value: Any) -> Optional[float]:
    if isinstance(value, bool) or value is None:
        return None
    try:
        out = float(value)
    except (TypeError, ValueError):
        return None
    return out if math.isfinite(out) else None


class _Unsupported(Exception):
    """A category that was explicitly provided is not one the model was trained on."""

    def __init__(self, column: str, value: Any, known: set[str]):
        self.column, self.value, self.known = column, value, known
        super().__init__(f"{column}={value!r} is not a value seen in training; supported: {sorted(known)}")


class MLPredictionService:
    def __init__(self, model_dir: Path | None = None):
        self.model_dir = Path(model_dir) if model_dir else MODEL_DIR
        self.pipeline = None
        self.schema: dict[str, Any] = {}
        self.categories: dict[str, set[str]] = {}   # categorical column -> values seen in training
        self.defaults: dict[str, Any] = {}          # column -> training default (median / most frequent)
        self.active = False
        self.fallback_reason: Optional[str] = "model not loaded"

    # -- loading ----------------------------------------------------------- #
    def load(self) -> bool:
        """Load the trained artifacts. Never raises; returns True when the XGBoost model is active."""
        self.pipeline, self.schema, self.categories, self.defaults, self.active = None, {}, {}, {}, False
        schema_json = self.model_dir / SCHEMA_JSON.name
        pipeline_path = self.model_dir / PIPELINE_JOBLIB.name

        missing = [p.name for p in (schema_json, pipeline_path) if not p.is_file()]
        if missing:
            self.fallback_reason = f"model artifacts not found ({', '.join(missing)}); run scripts/train_xgboost.py"
            logger.warning("ML fuel benchmark inactive: %s", self.fallback_reason)
            return False
        try:
            import joblib

            schema = json.loads(schema_json.read_text())
            self._validate_schema(schema)
            pipeline = joblib.load(pipeline_path)
            categories, defaults = self._read_vocabulary(pipeline, schema)
            self.pipeline, self.schema, self.categories, self.defaults = pipeline, schema, categories, defaults
            self.active, self.fallback_reason = True, None
            logger.info("ML fuel benchmark active: XGBoost, validation R2=%s, training distance range %.1f-%.1f, unit=%s",
                        (schema.get("validation_metrics") or {}).get("r2"), schema["distance_min"],
                        schema["distance_max"], schema.get("target_unit", DEFAULT_TARGET_UNIT))
        except Exception as exc:  # noqa: BLE001 - must never crash startup
            self.pipeline, self.schema, self.categories, self.defaults, self.active = None, {}, {}, {}, False
            self.fallback_reason = f"model failed to load: {exc}"
            logger.exception("ML fuel benchmark inactive: model failed to load")
        return self.active

    @staticmethod
    def _validate_schema(schema: Mapping[str, Any]) -> None:
        columns = schema.get("feature_columns")
        if not columns:
            raise ValueError("feature_columns.json has no feature_columns")
        if schema.get("distance_column") not in columns:
            raise ValueError("feature_columns.json has no distance_column; retrain with scripts/train_xgboost.py")
        lo, hi = _finite(schema.get("distance_min")), _finite(schema.get("distance_max"))
        if lo is None or hi is None or lo > hi:
            raise ValueError("feature_columns.json has no valid distance_min/distance_max; "
                             "retrain with scripts/train_xgboost.py")

    @staticmethod
    def _read_vocabulary(pipeline, schema) -> tuple[dict[str, set[str]], dict[str, Any]]:
        """Categories seen in training and the imputers' fill values (= the explicit training defaults)."""
        cats: dict[str, set[str]] = {}
        defaults: dict[str, Any] = {}
        try:
            pre = pipeline.named_steps["preprocess"]
        except Exception:  # noqa: BLE001
            return cats, defaults
        try:
            branch = pre.named_transformers_["categorical"].named_steps
            for col, values, fill in zip(schema.get("categorical_columns", []), branch["onehot"].categories_,
                                         branch["imputer"].statistics_):
                cats[col] = {str(v) for v in values}
                defaults[col] = str(fill)
        except Exception:  # noqa: BLE001 - vocabulary is optional
            pass
        try:
            imputer = pre.named_transformers_["numeric"].named_steps["imputer"]
            for col, fill in zip(schema.get("numeric_columns", []), imputer.statistics_):
                defaults[col] = float(fill)
        except Exception:  # noqa: BLE001
            pass
        return cats, defaults

    # -- metadata ---------------------------------------------------------- #
    def metadata(self) -> dict[str, Any]:
        """Status block for /health and for API responses."""
        if not self.active:
            return {"status": "fallback", "prediction_engine": None, "fallback_reason": self.fallback_reason,
                    "target_unit": DEFAULT_TARGET_UNIT}
        metrics = self.schema.get("validation_metrics") or {}
        return {
            "status": "active",
            "prediction_engine": ENGINE_XGB,
            "fallback_reason": None,
            "model_target": self.schema.get("target_column"),
            "target_unit": self.schema.get("target_unit", DEFAULT_TARGET_UNIT),
            "training_distance_range": {"min": self.schema["distance_min"], "max": self.schema["distance_max"]},
            "model_training_rows": self.schema.get("training_rows"),
            "model_source_csv": self.schema.get("source_csv"),
            "model_validation_r2": metrics.get("r2"),
            "model_validation_mae": metrics.get("mae"),
            "model_validation_rmse": metrics.get("rmse"),
        }

    # -- feature preparation ------------------------------------------------ #
    @staticmethod
    def _weather_inputs(weather: Optional[Mapping[str, Any]]) -> dict[str, float]:
        """Accepts the dict produced by weather_service.fetch_route_weather (wind in km/h) directly."""
        if not weather or weather.get("available") is False:
            return {}
        out: dict[str, float] = {}
        kn = _finite(weather.get("wind_speed_kn"))
        if kn is None:
            kmh = _finite(weather.get("wind_speed_kmh"))
            kn = None if kmh is None else kmh / KMH_PER_KNOT
        if kn is not None:
            out["wind_speed_kn"] = kn
        wave = _finite(weather.get("wave_height_m"))
        if wave is not None:
            out["wave_height_m"] = wave
        return out

    @staticmethod
    def _weather_label(wx: Mapping[str, float]) -> Optional[str]:
        wind, wave = wx.get("wind_speed_kn"), wx.get("wave_height_m")
        if wind is None and wave is None:
            return None
        wind, wave = wind or 0.0, wave or 0.0
        if wind >= 34 or wave >= 4.0:
            return "stormy"
        if wind >= 17 or wave >= 1.5:
            return "moderate"
        return "calm"

    @staticmethod
    def _month_name(leg: Mapping[str, Any]) -> Optional[str]:
        """Month of the voyage from leg['month'] (name or 1-12) or leg['date'] / leg['start_time']."""
        raw = leg.get("month")
        if raw is None:
            when = leg.get("date") or leg.get("start_time")
            if isinstance(when, str):
                try:
                    when = datetime.fromisoformat(when.replace("Z", "+00:00"))
                except ValueError:
                    when = None
            if isinstance(when, (datetime, date)):
                return calendar.month_name[when.month]
            return None
        number = _finite(raw)
        if number is not None:
            return calendar.month_name[int(number)] if number == int(number) and 1 <= int(number) <= 12 else str(raw)
        return str(raw)

    def _match_category(self, column: str, value: Any, explicit: bool) -> Optional[str]:
        if value is None or (isinstance(value, float) and math.isnan(value)) or not str(value).strip():
            return None
        text = str(value).strip()
        known = self.categories.get(column)
        if not known:
            return text  # no vocabulary available: the encoder ignores unseen values
        for candidate in known:
            if candidate.lower() == text.lower():
                return candidate
        if explicit:
            raise _Unsupported(column, value, known)
        return None

    def build_features(self, leg: Mapping[str, Any], weather: Optional[Mapping[str, Any]] = None
                       ) -> tuple[pd.DataFrame, dict[str, Any], list[str]]:
        """One-row feature frame in the trained column order, the values used, and the defaulted columns."""
        wx = self._weather_inputs(weather)
        label = self._weather_label(wx)
        distance_col = self.schema["distance_column"]
        categorical = set(self.schema.get("categorical_columns", []))
        used: dict[str, Any] = {}
        defaulted: list[str] = []
        for col in self.schema["feature_columns"]:
            key = _norm(col)
            if col == distance_col:
                raw, derived = float(leg["distance_nm"]), False
            elif key == "month":
                raw, derived = self._month_name(leg), leg.get("month") is None
            elif key in {"ship_type", "vessel_type"}:
                raw, derived = leg.get("ship_type"), False
            elif key in {"weather_conditions", "weather", "weather_condition"}:
                raw, derived = label, True
            else:  # fuel_type, engine_efficiency, or a column added by a later retraining
                raw, derived = leg.get(col, leg.get(key)), False

            if col in categorical:
                value = self._match_category(col, raw, explicit=raw is not None and not derived)
            else:
                value = _finite(raw)
            if value is None:
                value = self.defaults.get(col, np.nan)
                defaulted.append(col)
            used[col] = value
        frame = pd.DataFrame([used], columns=self.schema["feature_columns"])
        for col in categorical:
            frame[col] = frame[col].astype(object)
        return frame, {k: (None if isinstance(v, float) and math.isnan(v) else v) for k, v in used.items()}, defaulted

    # -- prediction --------------------------------------------------------- #
    def _result(self, status: str, message: str, **extra: Any) -> dict[str, Any]:
        lo = self.schema.get("distance_min")
        hi = self.schema.get("distance_max")
        return {
            "status": status,
            "engine": ENGINE_XGB if self.active else None,
            "predicted_fuel": None,
            "unit": self.schema.get("target_unit", DEFAULT_TARGET_UNIT),
            "distance_nm": None,
            "training_distance_range": None if lo is None else {"min": lo, "max": hi},
            "inputs_used": {},
            "defaulted_features": [],
            "message": message,
            **extra,
        }

    def predict_leg(self, leg: Mapping[str, Any], weather: Optional[Mapping[str, Any]] = None) -> dict[str, Any]:
        """Fuel benchmark for one route. Never raises.

        ``leg``: ``distance_nm`` (required); optional ``ship_type``, ``fuel_type``, ``engine_efficiency`` and
        ``month`` (name or 1-12) or ``date``. ``weather``: the dict from ``weather_service.fetch_route_weather``
        (``wind_speed_kmh`` is converted to knots here); no hourly forecast is needed.
        """
        distance = _finite(leg.get("distance_nm"))
        if distance is None or distance <= 0:
            return self._result(STATUS_INVALID, "distance_nm must be a positive number.")
        base = {"distance_nm": distance}

        if not self.active:
            return self._result(STATUS_UNAVAILABLE,
                                f"ML fuel benchmark unavailable ({self.fallback_reason}). ETA and cube-law fuel "
                                "are computed as usual and are not affected.", **base)
        lo, hi = float(self.schema["distance_min"]), float(self.schema["distance_max"])
        if not lo <= distance <= hi:
            return self._result(
                STATUS_OUT_OF_RANGE,
                f"Route distance {distance:.1f} is outside the model's training range ({lo:.1f}-{hi:.1f}); tree "
                "models extrapolate flat, so no prediction is made. Use the cube-law figures.", **base)
        try:
            features, used, defaulted = self.build_features(leg, weather)
        except _Unsupported as exc:
            return self._result(STATUS_UNSUPPORTED, f"{exc}.", **base)
        except Exception as exc:  # noqa: BLE001
            logger.exception("ML fuel benchmark: feature preparation failed")
            return self._result(STATUS_INFERENCE_FAILED, f"Feature preparation failed: {exc}", **base)
        try:
            fuel = float(self.pipeline.predict(features)[0])
            if not math.isfinite(fuel):
                raise ValueError("model returned a non-finite value")
        except Exception as exc:  # noqa: BLE001 - degrade gracefully per request
            logger.exception("ML fuel benchmark: inference failed")
            return self._result(STATUS_INFERENCE_FAILED, f"Inference failed: {exc}", inputs_used=used,
                                defaulted_features=defaulted, **base)
        note = (f" Defaulted (not provided): {', '.join(defaulted)}." if defaulted else "")
        return self._result(
            STATUS_OK,
            "Historical fuel-consumption benchmark from an XGBoost model trained on a voyages dataset, in dataset "
            "fuel units (not tonnes). It does not use vessel speed and does not affect ETA or cube-law fuel."
            + note,
            predicted_fuel=max(fuel, 0.0), inputs_used=used, defaulted_features=defaulted, **base)


_service: Optional[MLPredictionService] = None


def get_ml_prediction_service() -> MLPredictionService:
    """Process-wide singleton, loaded eagerly in the app lifespan (and lazily here if nobody did)."""
    global _service
    if _service is None:
        _service = MLPredictionService()
        _service.load()
    return _service
