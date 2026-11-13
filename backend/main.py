from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
import psycopg2.extras
from database import get_db_connection

app = FastAPI()

# Επίτρεψε στο frontend να μιλάει με το backend
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],  # Η πόρτα του UI
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.get("/")
def read_root():
    return {"status": "Smart Maritime Operations Assistant API is running"}

@app.get("/vessels")
def get_vessels():
    try:
        conn = get_db_connection()
        cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
        cur.execute("SELECT * FROM vessels;")
        vessels = cur.fetchall()
        cur.close()
        conn.close()
        return {"success": True, "data": vessels}
    except Exception as e:
        return {"success": False, "error": str(e)}