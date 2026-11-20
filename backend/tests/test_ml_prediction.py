"""ML fuel benchmark: loading, domain guard, graceful fallback, feature preparation, trip-planner wiring.

The logic tests use a tiny scikit-learn pipeline with the SAME structure as the trained one (a "preprocess"
ColumnTransformer with "numeric" / "categorical" branches), so they run without xgboost. The tests on the real
shipped artifacts are skipped when xgboost is not installed.
"""
import json
import shutil
from datetime import datetime, timezone
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import pytest
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import GradientBoostingRegressor
from sklearn.impute import SimpleImputer
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder

from app.services import ml_prediction_service as mlps
from app.services.ml_prediction_service import MLPredictionService

REAL_MODEL_DIR = Path(mlps.MODEL_DIR)
SHIP_TYPES = ["Fishing Trawler", "Oil Service Boat", "Surfer Boat", "Tanker Ship"]
MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
          "November", "December"]
FEATURES = ["ship_type", "month", "distance", "fuel_type", "weather_conditions", "engine_efficiency"]
CATEGORICAL = ["ship_type", "month", "fuel_type", "weather_conditions"]
NUMERIC = ["distance", "engine_efficiency"]
DIST_MIN, DIST_MAX = 20.0, 500.0


def _toy_frame(n=240, seed=0):
    rng = np.random.default_rng(seed)
    df = pd.DataFrame({
        "ship_type": rng.choice(SHIP_TYPES, n), "month": rng.choice(MONTHS, n),
        "distance": rng.uniform(DIST_MIN, DIST_MAX, n), "fuel_type": rng.choice(["Diesel", "HFO"], n),
        "weather_conditions": rng.choice(["Calm", "Moderate", "Stormy"], n),
        "engine_efficiency": rng.uniform(70, 95, n)})
    factor = df.ship_type.map({t: 10.0 * (i + 1) for i, t in enumerate(SHIP_TYPES)})
    return df, df.distance * factor


def _write_toy_model(directory: Path, with_range=True) -> Path:
    directory.mkdir(parents=True, exist_ok=True)
    X, y = _toy_frame()
    pre = ColumnTransformer([
        ("numeric", Pipeline([("imputer", SimpleImputer(strategy="median"))]), NUMERIC),
        ("categorical", Pipeline([("imputer", SimpleImputer(strategy="most_frequent")),
                                  ("onehot", OneHotEncoder(handle_unknown="ignore"))]), CATEGORICAL)])
    pipe = Pipeline([("preprocess", pre), ("model", GradientBoostingRegressor(n_estimators=30, random_state=0))])
    pipe.fit(X, y)
    joblib.dump(pipe, directory / "voyage_pipeline.joblib")
    schema = {"feature_columns": FEATURES, "categorical_columns": CATEGORICAL, "numeric_columns": NUMERIC,
              "target_column": "fuel_consumption", "target_unit": "dataset_fuel_units",
              "training_rows": len(X), "validation_metrics": {"r2": 0.9}, "source_csv": "toy.csv"}
    if with_range:
        schema.update({"distance_column": "distance", "distance_min": DIST_MIN, "distance_max": DIST_MAX})
    (directory / "feature_columns.json").write_text(json.dumps(schema))
    return directory


@pytest.fixture
def toy_dir(tmp_path):
    return _write_toy_model(tmp_path / "models")


@pytest.fixture
def svc(toy_dir):
    s = MLPredictionService(toy_dir)
    assert s.load() is True
    return s


# ---------- (a) successful load and in-range prediction ----------
def test_loads_artifacts_and_predicts_inside_range(svc):
    assert svc.active and svc.fallback_reason is None
    r = svc.predict_leg({"distance_nm": 150.0, "ship_type": "Tanker Ship", "fuel_type": "HFO", "month": 7},
                        {"available": True, "wind_speed_kmh": 10.0})
    assert r["status"] == "ok" and r["engine"] == mlps.ENGINE_XGB
    assert r["predicted_fuel"] > 0 and r["unit"] == "dataset_fuel_units"
    assert r["inputs_used"]["month"] == "July" and r["inputs_used"]["ship_type"] == "Tanker Ship"
    assert r["training_distance_range"] == {"min": DIST_MIN, "max": DIST_MAX}


def test_boundaries_of_the_training_range_are_inside(svc):
    assert svc.predict_leg({"distance_nm": DIST_MIN})["status"] == "ok"
    assert svc.predict_leg({"distance_nm": DIST_MAX})["status"] == "ok"


def test_metadata_exposes_status_engine_and_range(svc):
    meta = svc.metadata()
    assert meta["status"] == "active" and meta["prediction_engine"] == mlps.ENGINE_XGB
    assert meta["training_distance_range"] == {"min": DIST_MIN, "max": DIST_MAX}
    assert meta["target_unit"] == "dataset_fuel_units"


def test_wind_kmh_is_converted_and_labels_the_weather(svc):
    calm = svc.predict_leg({"distance_nm": 100.0}, {"available": True, "wind_speed_kmh": 10.0})
    rough = svc.predict_leg({"distance_nm": 100.0}, {"available": True, "wind_speed_kmh": 42.0})  # 22.7 kn
    storm = svc.predict_leg({"distance_nm": 100.0}, {"available": True, "wind_speed_kmh": 70.0})  # 37.8 kn
    assert [x["inputs_used"]["weather_conditions"] for x in (calm, rough, storm)] == ["Calm", "Moderate", "Stormy"]
    assert all("weather_conditions" not in x["defaulted_features"] for x in (calm, rough, storm))


def test_missing_inputs_use_explicit_training_defaults_not_nan(svc):
    r = svc.predict_leg({"distance_nm": 100.0}, {"available": False})
    assert r["status"] == "ok"
    assert set(r["defaulted_features"]) >= {"ship_type", "fuel_type", "weather_conditions", "engine_efficiency"}
    assert all(v is not None for v in r["inputs_used"].values())  # nothing uncontrolled reaches the model
    assert r["inputs_used"]["engine_efficiency"] == svc.defaults["engine_efficiency"]
    assert "Defaulted" in r["message"]


def test_month_comes_from_the_trip_date(svc):
    r = svc.predict_leg({"distance_nm": 100.0, "date": datetime(2026, 3, 9, tzinfo=timezone.utc)})
    assert r["inputs_used"]["month"] == "March" and "month" not in r["defaulted_features"]


def test_unknown_explicit_category_is_refused_not_guessed(svc):
    r = svc.predict_leg({"distance_nm": 100.0, "ship_type": "Container Ship"})
    assert r["status"] == "unsupported_category" and r["predicted_fuel"] is None
    assert "Tanker Ship" in r["message"]
    assert svc.predict_leg({"distance_nm": 100.0, "month": 13})["status"] == "unsupported_category"
    assert svc.predict_leg({"distance_nm": 100.0, "ship_type": "tanker ship"})["status"] == "ok"  # case-insensitive


@pytest.mark.parametrize("bad", [None, 0, -5, "abc", float("nan"), float("inf"), True])
def test_invalid_distance(svc, bad):
    r = svc.predict_leg({"distance_nm": bad})
    assert r["status"] == "invalid_input" and r["predicted_fuel"] is None


# ---------- (b) domain guard ----------
def test_distance_above_training_max_returns_no_prediction(svc):
    r = svc.predict_leg({"distance_nm": DIST_MAX + 0.01, "ship_type": "Tanker Ship"})
    assert r["status"] == "out_of_training_range"
    assert r["predicted_fuel"] is None
    assert "outside the model's training range" in r["message"] and "cube-law" in r["message"]
    assert r["training_distance_range"] == {"min": DIST_MIN, "max": DIST_MAX}


def test_long_route_is_guarded_but_short_route_below_min_too(svc):
    assert svc.predict_leg({"distance_nm": 2840.5})["status"] == "out_of_training_range"
    assert svc.predict_leg({"distance_nm": DIST_MIN - 1})["status"] == "out_of_training_range"


# ---------- (c) graceful fallback ----------
def test_missing_model_files_fall_back_without_raising(tmp_path):
    s = MLPredictionService(tmp_path / "does-not-exist")
    assert s.load() is False and not s.active
    assert "not found" in s.fallback_reason and "train_xgboost" in s.fallback_reason
    r = s.predict_leg({"distance_nm": 100.0})
    assert r["status"] == "model_unavailable" and r["predicted_fuel"] is None and r["engine"] is None
    assert "ETA and cube-law fuel" in r["message"]
    meta = s.metadata()
    assert meta["status"] == "fallback" and meta["prediction_engine"] is None and meta["fallback_reason"]


def test_missing_pipeline_only(toy_dir):
    (toy_dir / "voyage_pipeline.joblib").unlink()
    s = MLPredictionService(toy_dir)
    assert s.load() is False and "voyage_pipeline.joblib" in s.fallback_reason


def test_corrupt_pipeline_falls_back(toy_dir):
    (toy_dir / "voyage_pipeline.joblib").write_bytes(b"not a pickle")
    s = MLPredictionService(toy_dir)
    assert s.load() is False and s.fallback_reason.startswith("model failed to load")
    assert s.predict_leg({"distance_nm": 100.0})["status"] == "model_unavailable"


def test_corrupt_schema_falls_back(toy_dir):
    (toy_dir / "feature_columns.json").write_text("{ nope")
    s = MLPredictionService(toy_dir)
    assert s.load() is False and s.predict_leg({"distance_nm": 100.0})["status"] == "model_unavailable"


def test_schema_without_distance_range_is_not_trusted(tmp_path):
    s = MLPredictionService(_write_toy_model(tmp_path / "old", with_range=False))
    assert s.load() is False
    assert "distance" in s.fallback_reason and "retrain" in s.fallback_reason
    assert s.predict_leg({"distance_nm": 100.0})["status"] == "model_unavailable"


def test_inference_error_is_reported_not_raised(svc):
    class Boom:
        def predict(self, _):
            raise RuntimeError("boom")

    svc.pipeline = Boom()
    r = svc.predict_leg({"distance_nm": 100.0})
    assert r["status"] == "inference_failed" and "boom" in r["message"] and r["predicted_fuel"] is None


def test_reload_after_failure_recovers(toy_dir):
    s = MLPredictionService(toy_dir)
    (toy_dir / "voyage_pipeline.joblib").rename(toy_dir / "moved")
    assert s.load() is False
    (toy_dir / "moved").rename(toy_dir / "voyage_pipeline.joblib")
    assert s.load() is True


# ---------- the shipped artifacts ----------
def test_shipped_schema_has_domain_and_unit():
    schema = json.loads((REAL_MODEL_DIR / "feature_columns.json").read_text())
    assert schema["distance_column"] in schema["feature_columns"]
    assert 0 < schema["distance_min"] < schema["distance_max"]
    assert schema["target_unit"] == "dataset_fuel_units"
    assert schema["target_column"] == "fuel_consumption" and "speed" not in " ".join(schema["feature_columns"])


def test_shipped_artifacts_load_and_predict_in_range():
    pytest.importorskip("xgboost")
    s = MLPredictionService(REAL_MODEL_DIR)
    assert s.load() is True, s.fallback_reason
    schema = s.schema
    inside = s.predict_leg({"distance_nm": (schema["distance_min"] + schema["distance_max"]) / 2,
                            "ship_type": "Tanker Ship", "fuel_type": "Diesel", "month": "June"},
                           {"available": True, "wind_speed_kmh": 25.0})
    assert inside["status"] == "ok" and inside["predicted_fuel"] > 0
    outside = s.predict_leg({"distance_nm": schema["distance_max"] + 1})
    assert outside["status"] == "out_of_training_range" and outside["predicted_fuel"] is None


def test_shipped_pipeline_columns_match_schema():
    pytest.importorskip("xgboost")
    s = MLPredictionService(REAL_MODEL_DIR)
    assert s.load() is True, s.fallback_reason
    assert list(s.pipeline.named_steps["preprocess"].feature_names_in_) == s.schema["feature_columns"]


# ---------- trip planner wiring (needs the app stack; skipped if it is not installed) ----------
def test_plan_trip_adds_benchmark_and_keeps_cube_law_untouched(monkeypatch, toy_dir):
    pytest.importorskip("searoute")
    pytest.importorskip("pydantic_settings")
    from app.services import trip_service as ts

    route = {"distance_nm": 300.0, "detour_active": False, "baseline_distance_nm": 300.0,
             "extra_distance_nm": 0.0, "blocked_chokepoints": [], "route_coordinates": [[0, 0], [1, 1]]}
    weather = {"available": True, "wind_speed_kmh": 42.0, "max_wind_speed_kmh": 50.0, "speed_factor": 0.9,
               "speed_penalty_pct": 10.0, "samples": []}
    monkeypatch.setattr(ts, "calculate_route", lambda *a, **k: route)
    monkeypatch.setattr(ts, "fetch_route_weather", lambda *a, **k: weather)

    active = MLPredictionService(toy_dir)
    active.load()
    monkeypatch.setattr(ts, "get_ml_prediction_service", lambda: active)
    with_ml = ts.plan_trip([0, 0], [1, 1], ship_type="Tanker Ship", fuel_type="HFO")

    inactive = MLPredictionService(toy_dir / "missing")
    inactive.load()
    monkeypatch.setattr(ts, "get_ml_prediction_service", lambda: inactive)
    without_ml = ts.plan_trip([0, 0], [1, 1])

    bench = with_ml["ml_fuel_benchmark"]
    assert bench["status"] == "ok" and bench["inputs_used"]["ship_type"] == "Tanker Ship"
    assert bench["inputs_used"]["weather_conditions"] == "Moderate"
    assert without_ml["ml_fuel_benchmark"]["status"] == "model_unavailable"
    assert with_ml["options"] == without_ml["options"]  # ETA / cube-law fuel do not depend on the ML service


def test_plan_trip_benchmark_for_long_route_is_out_of_range(monkeypatch, toy_dir):
    pytest.importorskip("searoute")
    pytest.importorskip("pydantic_settings")
    from app.services import trip_service as ts

    route = {"distance_nm": 2840.5, "detour_active": False, "baseline_distance_nm": 2840.5,
             "extra_distance_nm": 0.0, "blocked_chokepoints": [], "route_coordinates": [[0, 0], [1, 1]]}
    monkeypatch.setattr(ts, "calculate_route", lambda *a, **k: route)
    monkeypatch.setattr(ts, "fetch_route_weather", lambda *a, **k: {"available": False, "speed_factor": 1.0})
    svc = MLPredictionService(toy_dir)
    svc.load()
    monkeypatch.setattr(ts, "get_ml_prediction_service", lambda: svc)
    plan = ts.plan_trip([0, 0], [1, 1])
    assert plan["ml_fuel_benchmark"]["status"] == "out_of_training_range"
    assert plan["ml_fuel_benchmark"]["predicted_fuel"] is None
    assert plan["options"] and plan["options"][0]["eta_hours"] > 0
