# backend/db.py
import os
from typing import Optional
from pymongo import MongoClient, ASCENDING
from pymongo.errors import ConnectionFailure, ServerSelectionTimeoutError

MONGO_URL = os.getenv("MONGO_URL", "mongodb://127.0.0.1:27017")
DB_NAME   = os.getenv("MONGO_DB", "floodsys")

# Si pones USE_DB=0, no intentará conectar
USE_DB = os.getenv("USE_DB", "1") == "1"

_client: Optional[MongoClient] = None
_db = None
_initialized = False

def _init_indices(db):
    # Crea índices de forma idempotente
    reports = db["reports"]
    reports.create_index([("location", "2dsphere")])
    reports.create_index([("createdAt", ASCENDING)])
    reports.create_index([("status", ASCENDING), ("createdAt", ASCENDING)])

def _connect():
    """Intenta conectar y crear índices. No lanza excepción si falla; deja _db=None."""
    global _client, _db, _initialized
    if _initialized:
        return
    _initialized = True

    if not USE_DB:
        # DB desactivada por variable de entorno
        return

    try:
        _client = MongoClient(
            MONGO_URL,
            serverSelectionTimeoutMS=2000,  # 2s para fallar rápido si no hay Mongo
        )
        # Fuerza un ping para verificar conexión
        _client.admin.command("ping")
        _db = _client[DB_NAME]
        _init_indices(_db)
    except (ConnectionFailure, ServerSelectionTimeoutError) as e:
        # No revientes la app si Mongo está caído
        print(f"[DB] No se pudo conectar a Mongo ({MONGO_URL}): {e}")
        _client = None
        _db = None

def get_db():
    """Devuelve la DB o None si no disponible."""
    _connect()
    return _db
