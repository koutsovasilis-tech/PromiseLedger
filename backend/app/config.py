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
    # Επιλογές διαδρομής (Eco / Budget / Fast): ΠΑΡΑΔΟΧΕΣ, όχι μετρήσεις
    operating_cost_usd_per_hour: float = 400.0   # πλήρωμα, ναύλωση, ασφάλιση κ.λπ. ανά ώρα ταξιδιού
    co2_tons_per_ton_fuel: float = 3.114         # συντελεστής εκπομπών για βαρύ ναυτιλιακό καύσιμο
    # Τιμή δικαιώματος εκπομπών EU ETS ανά t CO2, στο ίδιο νόμισμα με τα υπόλοιπα κόστη του μοντέλου.
    # ΠΑΡΑΔΟΧΗ: στην πράξη το EUA τιμολογείται σε ευρώ και η τιμή του κυμαίνεται.
    eua_price_per_ton: float = 75.0
    eco_speed_fraction: float = 0.6              # η eco επιλογή πλέει στο 60% της μέγιστης ταχύτητας
    min_speed_knots: float = 8.0

    # Μοντέλο καυσίμου (ΠΑΡΑΔΟΧΕΣ): κατανάλωση (t/day) στη max ταχύτητα ενός πλοίου με rating 0.
    reference_tons_per_day_at_max: float = 20.0
    # Το fuel_efficiency_rating είναι ήδη βαθμός -10 (σπάταλο) .. +10 (αποδοτικό).
    # Πόσο αλλάζει η κατανάλωση στα άκρα της κλίμακας (0.15 = ±15%).
    rating_effect: float = 0.15

    # Πρόβλεψη καθυστέρησης
    shrinkage_pseudo_obs: float = 5.0  # "βάρος" του prior σε ισοδύναμες παρατηρήσεις
    min_prior_samples: int = 5

    # Text-to-SQL
    sql_row_limit: int = 200
    sql_timeout_ms: int = 5000


settings = Settings()
