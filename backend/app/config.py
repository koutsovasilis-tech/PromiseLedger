from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # Βάση (το readonly URL χρησιμοποιείται ΜΟΝΟ από το text-to-SQL)
    database_url: str = "postgresql://postgres@localhost:5432/maritime_db"
    database_readonly_url: str = "postgresql://ledger_ro:ledger_ro@localhost:5432/maritime_db"

    @field_validator("database_url", "database_readonly_url")
    @classmethod
    def _use_asyncpg(cls, v: str) -> str:
        return v.replace("postgresql://", "postgresql+asyncpg://", 1) if v.startswith("postgresql://") else v

    # Διευθύνσεις του frontend που επιτρέπονται από τον browser (χωρισμένες με κόμμα)
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    # Ollama
    ollama_url: str = "http://ollama:11434"
    ollama_model: str = "qwen2.5:7b"
    llm_timeout_s: float = 120.0

    # Οικονομικά & EU ETS
    fuel_price_usd_per_ton: float = 675.0
    wait_cost_usd_per_hour: float = 900.0
    late_cost_usd_per_hour: float = 1500.0
    operating_cost_usd_per_hour: float = 400.0
    co2_tons_per_ton_fuel: float = 3.114
    eua_price_per_ton: float = 75.0
    eco_speed_fraction: float = 0.6
    min_speed_knots: float = 8.0

    # Μοντέλο καυσίμου
    reference_tons_per_day_at_max: float = 20.0
    rating_effect: float = 0.15

    # Πρόβλεψη καθυστέρησης
    shrinkage_pseudo_obs: float = 5.0
    min_prior_samples: int = 5

    # Καιρός (Open-Meteo)
    weather_samples: int = 8
    weather_timeout_s: float = 5.0

    # Safety / Dark Fleet monitoring
    monitor_enabled: bool = True
    monitor_interval_s: float = 60.0
    eta_buffer_min_hours: float = 2.0
    eta_buffer_fraction: float = 0.10
    severe_overdue_multiplier: float = 2.0
    ais_blackout_minutes: float = 90.0
    dark_fleet_blackout_hours: float = 6.0
    route_deviation_nm: float = 50.0
    max_speed_jump_factor: float = 1.5
    arrival_radius_nm: float = 5.0
    alert_cooldown_minutes: float = 60.0

    # Pushover
    pushover_app_token: str = ""
    pushover_user_key: str = ""
    pushover_retry_s: int = 30
    pushover_expire_s: int = 3600
    pushover_timeout_s: float = 10.0

    # Gmail (IMAP, μόνο ανάγνωση)
    gmail_address: str = ""
    gmail_app_password: str = ""
    gmail_imap_host: str = "imap.gmail.com"
    gmail_folder: str = "INBOX"
    gmail_lookback_days: int = 14
    gmail_max_messages: int = 10

    # Live telemetry (demo simulation + optional real feed)
    telemetry_time_scale: float = 3600.0
    telemetry_max_tick_s: float = 5.0
    telemetry_session_ttl_s: float = 7200.0
    telemetry_max_sessions: int = 50
    telemetry_storm_wind_kmh: float = 70.0
    telemetry_feed_url: str = ""
    telemetry_feed_api_key: str = ""
    telemetry_feed_timeout_s: float = 3.0

    # Text-to-SQL
    sql_row_limit: int = 200
    sql_timeout_ms: int = 5000


settings = Settings()
