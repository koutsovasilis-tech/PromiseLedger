import os
import psycopg2
from dotenv import load_dotenv

load_dotenv()

DATABASE_URL = os.getenv("DATABASE_URL", "postgresql://postgres@localhost:5432/maritime_db")

def get_db_connection():
    """Opens and returns a connection to the PostgreSQL database."""
    conn = psycopg2.connect(DATABASE_URL)
    return conn