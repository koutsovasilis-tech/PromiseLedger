from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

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