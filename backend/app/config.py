from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # Βάση (το readonly URL χρησιμοποιείται ΜΟΝΟ από το text-to-SQL)
    database_url: str = "postgresql://postgres@localhost:5432/maritime_db"
    database_readonly_url: str = "postgresql://ledger_ro:ledger_ro@localhost:5432/maritime_db"

    # Το database.py των teammates χρησιμοποιεί σκέτο postgresql:// (psycopg2).
    # Εμείς τρέχουμε async, οπότε προσθέτουμε αυτόματα τον driver asyncpg.
    @field_validator("database_url", "database_readonly_url")
    @classmethod
    def _use_asyncpg(cls, v: str) -> str:
        return v.replace("postgresql://", "postgresql+asyncpg://", 1) if v.startswith("postgresql://") else v

    # Ollama
    ollama_url: str = "http://ollama:11434"
    ollama_model: str = "qwen2.5:7b"
    llm_timeout_s: float = 120.0

    # Οικονομικά (παραδοχές, όλα overridable ανά request ή μέσω env)
    fuel_price_usd_per_ton: float = 675.0  # μέσος όρος του εύρους 600-750 στο seed.py
    wait_cost_usd_per_hour: float = 900.0   # κόστος αναμονής στο αγκυροβόλιο
    late_cost_usd_per_hour: float = 1500.0  # penalty αν χαθεί το berth window
    min_speed_knots: float = 8.0

    # Μοντέλο καυσίμου: κατανάλωση (t/day) στη max ταχύτητα για rating=0 (baseline).
    # ΠΑΡΑΔΟΧΗ μέχρι να έχουμε πραγματικά δεδομένα ανά πλοίο.
    reference_tons_per_day_at_max: float = 35.0

    # Πρόβλεψη καθυστέρησης
    shrinkage_pseudo_obs: float = 5.0  # "βάρος" του prior σε ισοδύναμες παρατηρήσεις
    min_prior_samples: int = 5

    # Καιρός (Open-Meteo): πόσα σημεία της διαδρομής δειγματοληπτούνται (ένα batch request)
    weather_samples: int = 8
    weather_timeout_s: float = 5.0

    # Safety / Dark Fleet monitoring
    monitor_enabled: bool = True
    monitor_interval_s: float = 60.0
    eta_buffer_min_hours: float = 2.0        # safety buffer πάνω από το ETA = max(min, fraction * διάρκεια)
    eta_buffer_fraction: float = 0.10
    severe_overdue_multiplier: float = 2.0   # overdue > buffer * αυτό => critical (siren)
    ais_blackout_minutes: float = 90.0       # σιωπή AIS πάνω από αυτό => blackout
    dark_fleet_blackout_hours: float = 6.0   # blackout τόσο μακρύ => ύποπτο dark fleet
    route_deviation_nm: float = 50.0         # τελευταία γνωστή θέση τόσο μακριά από τη διαδρομή => ύποπτο
    max_speed_jump_factor: float = 1.5       # implied speed > max_speed * αυτό => AIS spoofing/anomaly
    arrival_radius_nm: float = 5.0
    alert_cooldown_minutes: float = 60.0     # δεν ξαναστέλνουμε ίδιο alert μέσα σε αυτό το διάστημα

    # Pushover (https://pushover.net/api) — κενά => οι ειδοποιήσεις απενεργοποιούνται (καταγράφονται μόνο)
    pushover_app_token: str = ""
    pushover_user_key: str = ""
    pushover_retry_s: int = 3               # priority 2: ξαναχτυπάει κάθε τόσα sec (min 30) ...
    pushover_expire_s: int = 3600            # ... μέχρι να γίνει acknowledge ή να περάσει αυτό (max 10800)
    pushover_timeout_s: float = 10.0

    # Gmail (IMAP, μόνο ανάγνωση). Κενά => το inbox sync απενεργοποιείται.
    # Χρειάζεται 2-Step Verification και app password (ΟΧΙ ο κανονικός κωδικός).
    gmail_address: str = ""
    gmail_app_password: str = ""
    gmail_imap_host: str = "imap.gmail.com"
    gmail_folder: str = "INBOX"        # ή όνομα label του Gmail, π.χ. "Ports"
    gmail_lookback_days: int = 14
    gmail_max_messages: int = 10

    # Text-to-SQL
    sql_row_limit: int = 200
    sql_timeout_ms: int = 5000


settings = Settings()
