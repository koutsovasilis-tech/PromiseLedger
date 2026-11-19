"""Train a voyage fuel-consumption model from the real maritime CSV only.

Usage: python backend/scripts/train_xgboost.py [path/to/maritime_voyages.csv]
No synthetic rows or generated labels are created.
"""
import argparse
import json
import re
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.impute import SimpleImputer
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder
from xgboost import XGBRegressor

BACKEND = Path(__file__).resolve().parents[1]
DEFAULT_CSV = BACKEND / "data" / "maritime_voyages.csv"
MODEL_DIR = BACKEND / "models"
TARGET_ALIASES = ("fuel_consumption", "fuel_consumption_tons", "fuel_consumed",
                  "fuel_consumption_tonnes", "fuel_consumption_mt", "fuel_used",
                  "fuel_tons", "fuel")
# Identifier-like columns are matched on whole name tokens (so "humidity" is not
# mistaken for an "id" column). CO2 / emissions columns are dropped because they
# are derived from fuel burn and would leak the target.
DROP_TOKENS = {"id", "uuid", "name", "date", "timestamp", "co2", "emission", "emissions"}
DROP_SUBSTRINGS = ("voyage_number",)
# Unit of the target column in the CSV is unknown (source/licence not documented). Until it is confirmed,
# predictions are reported in these opaque "dataset fuel units" and are never converted to tonnes.
TARGET_UNIT = "dataset_fuel_units"


def _normalize(name) -> str:
    return re.sub(r"[^a-z0-9]+", "_", str(name).strip().lower()).strip("_")


def _should_drop(name) -> bool:
    key = _normalize(name)
    return bool(set(key.split("_")) & DROP_TOKENS) or any(s in key for s in DROP_SUBSTRINGS)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("csv", nargs="?", type=Path, default=DEFAULT_CSV)
    args = parser.parse_args()
    if not args.csv.is_file():
        raise SystemExit(f"Real dataset not found: {args.csv}. Place it at {DEFAULT_CSV}; no synthetic data is generated.")
    df = pd.read_csv(args.csv)
    if df.empty:
        raise SystemExit("The maritime CSV contains no rows.")
    normalized = {_normalize(c): c for c in df.columns}
    target = next((normalized[a] for a in TARGET_ALIASES if a in normalized), None)
    if target is None:
        target = next((c for key, c in normalized.items()
                       if "fuel" in key and any(token in key for token in ("consum", "used", "burn"))), None)
    if target is None:
        raise SystemExit(f"Could not identify fuel-consumption target. Columns found: {list(df.columns)}")
    y = pd.to_numeric(df[target], errors="coerce")
    X = df.drop(columns=[target]).copy()
    # Drop identifiers, target-leaking columns and columns that are entirely empty.
    drop = [c for c in X if X[c].isna().all() or _should_drop(c)]
    X = X.drop(columns=drop)
    valid = y.notna() & (y >= 0)
    X, y = X.loc[valid], y.loc[valid]
    if len(X) < 10:
        raise SystemExit(f"Need at least 10 valid real observations; found {len(X)}.")
    categorical = X.select_dtypes(include=["object", "category", "bool"]).columns.tolist()
    numeric = [c for c in X.columns if c not in categorical]
    for c in numeric:
        X[c] = pd.to_numeric(X[c], errors="coerce")
    transformers = []
    if numeric:
        transformers.append(("numeric", Pipeline([("imputer", SimpleImputer(strategy="median"))]), numeric))
    if categorical:
        transformers.append(("categorical", Pipeline([
            ("imputer", SimpleImputer(strategy="most_frequent")),
            ("onehot", OneHotEncoder(handle_unknown="ignore"))
        ]), categorical))
    if not transformers:
        raise SystemExit("No usable feature columns remain after preprocessing.")
    preprocess = ColumnTransformer(transformers)
    model = XGBRegressor(n_estimators=500, max_depth=5, learning_rate=0.04,
                         subsample=0.85, colsample_bytree=0.85, objective="reg:squarederror",
                         random_state=42, n_jobs=-1)
    pipeline = Pipeline([("preprocess", preprocess), ("model", model)])
    X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42)
    pipeline.fit(X_train, y_train)
    predictions = pipeline.predict(X_test)
    metrics = {"mae": float(mean_absolute_error(y_test, predictions)),
               "rmse": float(np.sqrt(mean_squared_error(y_test, predictions))),
               "r2": float(r2_score(y_test, predictions))}
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    joblib.dump(pipeline, MODEL_DIR / "voyage_pipeline.joblib")
    pipeline.named_steps["model"].save_model(MODEL_DIR / "voyage_xgb.json")
    distance_col = next((c for c in numeric if _normalize(c) == "distance"), None)
    if distance_col is None:
        raise SystemExit("No numeric 'distance' feature found: the runtime domain guard needs its training range.")
    schema = {"feature_columns": list(X.columns), "categorical_columns": categorical,
              "numeric_columns": numeric, "target_column": str(target),
              # Training-domain of the distance feature (training split only). Tree models extrapolate flat,
              # so the runtime refuses to predict outside [distance_min, distance_max].
              "distance_column": str(distance_col),
              "distance_min": float(X_train[distance_col].min()),
              "distance_max": float(X_train[distance_col].max()),
              # The CSV does not document the unit of the target (it is NOT tonnes: mean ~4,800 for ~150
              # distance units). Kept explicit so nobody mixes it with the cube-law tonnes.
              "target_unit": TARGET_UNIT,
              "dropped_columns": [str(c) for c in drop],
              "training_rows": int(len(X_train)), "validation_rows": int(len(X_test)),
              "validation_metrics": metrics, "source_csv": str(args.csv.name)}
    (MODEL_DIR / "feature_columns.json").write_text(json.dumps(schema, indent=2))
    print(f"Validation MAE: {metrics['mae']:.4f}")
    print(f"Validation RMSE: {metrics['rmse']:.4f}")
    print(f"Validation R²: {metrics['r2']:.4f}")
    print(f"Saved model and feature schema to {MODEL_DIR}")


if __name__ == "__main__":
    main()