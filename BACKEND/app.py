# backend/app.py
import os
import uuid
import json
from datetime import datetime
from typing import Optional, List

from fastapi import FastAPI, File, UploadFile, Form, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.responses import StreamingResponse
from pymongo import DESCENDING
from bson import ObjectId

from db import get_db  # asegúrate de tener esta función en db.py

# --------------------------------------------------
# Config / Constantes
# --------------------------------------------------
UPLOAD_DIR = os.getenv("UPLOAD_DIR", os.path.join(os.path.dirname(__file__), "uploads"))
os.makedirs(UPLOAD_DIR, exist_ok=True)

# Tipos de reporte permitidos
TYPES_ALLOWED = {"lluvia", "fuga", "coladera"}

app = FastAPI(title="Inundaciones API")

# CORS (ajusta orígenes en prod)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://127.0.0.1:8000",
        "http://localhost:8000",
        "http://127.0.0.1:5500",
        "http://localhost:5500",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Servir archivos subidos
app.mount("/uploads", StaticFiles(directory=UPLOAD_DIR), name="uploads")

# --------------------------------------------------
# Utilidades
# --------------------------------------------------
def parse_bool(v) -> bool:
    """
    Convierte strings de formularios a booleano.
    Acepta: "true", "1", "on", "yes" (case-insensitive)
    """
    if v is None:
        return False
    if isinstance(v, bool):
        return v
    return str(v).strip().lower() in {"true", "1", "on", "yes"}


def serialize_doc(d: dict) -> dict:
    """Convierte _id a string y datetimes a ISO 8601 y agrega defaults."""
    out = dict(d)
    if "_id" in out:
        out["id"] = str(out.pop("_id"))
    for k in ("createdAt", "updatedAt"):
        if isinstance(out.get(k), datetime):
            out[k] = out[k].isoformat() + "Z"
    # compatibilidad con registros antiguos
    out.setdefault("type", "lluvia")
    out.setdefault("details", {})
    return out


# Suscriptores SSE
_subscribers = []  # lista de asyncio.Queue

async def _sse_event_generator():
    from asyncio import Queue
    q = Queue()
    _subscribers.append(q)
    try:
        while True:
            data = await q.get()
            yield f"data: {data}\n\n"
    finally:
        _subscribers.remove(q)

async def _publish_event(payload: dict):
    msg = json.dumps(payload, ensure_ascii=False)
    for q in list(_subscribers):
        await q.put(msg)

# --------------------------------------------------
# Endpoints
# --------------------------------------------------
@app.get("/api/health")
async def health():
    return {"ok": True}

@app.post("/api/reports/cors-test")
async def cors_test():
    return {"ok": True, "message": "CORS funciona correctamente"}

@app.get("/api/reports")
async def list_reports(status: Optional[str] = None, limit: int = 50):
    db = get_db()
    if db is None:
        return []
    q = {}
    if status:
        q["status"] = status
    cur = db.reports.find(q).sort("createdAt", DESCENDING).limit(min(limit, 200))
    return [serialize_doc(d) for d in cur]

@app.get("/api/feed")
async def feed(limit: int = 50):
    db = get_db()
    if db is None:
        return []
    cur = (
        db.reports.find({"status": {"$ne": "descartado"}})
        .sort("createdAt", DESCENDING)
        .limit(min(limit, 200))
    )
    return [serialize_doc(d) for d in cur]

@app.get("/api/stream")
async def stream():
    return StreamingResponse(_sse_event_generator(), media_type="text/event-stream")

@app.post("/api/uploads")
async def upload_file(file: UploadFile = File(...)):
    ext = os.path.splitext(file.filename)[1]
    name = f"{uuid.uuid4().hex}{ext}"
    path = os.path.join(UPLOAD_DIR, name)
    with open(path, "wb") as f:
        f.write(await file.read())
    url = f"/uploads/{name}"
    return {"url": url}

# --------------------------------------------------
# Crear / Leer Reportes
# --------------------------------------------------
@app.post("/api/reports")
async def create_report(
    request: Request,
    # ubicación
    lat: float = Form(...),
    lng: float = Form(...),

    # TIPO (nuevo)
    type: str = Form(...),  # lluvia | fuga | coladera

    # comunes (nivel de severidad)
    level: str = Form(...),  # bajo | medio | alto

    # lluvia
    depth_cm: Optional[float] = Form(None),
    flow: Optional[str] = Form(None),

    # fuga
    fuga_origen: Optional[str] = Form(None),
    fuga_lps: Optional[float] = Form(None),

    # coladera
    coladera_obstruccion: Optional[str] = Form(None),
    coladera_severidad: Optional[str] = Form(None),

    # impactos
    impact_roads: Optional[str] = Form(None),
    impact_homes: Optional[str] = Form(None),
    impact_business: Optional[str] = Form(None),
    impact_transport: Optional[str] = Form(None),

    description: Optional[str] = Form(""),

    # archivos
    images: Optional[List[UploadFile]] = File(None),
    videos: Optional[List[UploadFile]] = File(None),
):
    # Validaciones
    type = (type or "").strip().lower()
    if type not in TYPES_ALLOWED:
        raise HTTPException(status_code=400, detail="Tipo inválido")

    if level not in {"bajo", "medio", "alto"}:
        raise HTTPException(status_code=400, detail="Nivel inválido")

    # Guardado de archivos
    async def save_files(files: Optional[List[UploadFile]], kind: str):
        out = []
        if not files:
            return out
        base = str(request.base_url).rstrip("/")  # URL base absoluta
        for f in files:
            ext = os.path.splitext(f.filename or "")[1]
            name = f"{uuid.uuid4().hex}{ext}"
            path = os.path.join(UPLOAD_DIR, name)
            with open(path, "wb") as h:
                h.write(await f.read())
            out.append({"kind": kind, "url": f"{base}/uploads/{name}"})
        return out

    media = []
    media += await save_files(images, "image")
    media += await save_files(videos, "video")

    # details por tipo
    details = {}
    if type == "lluvia":
        details = {
            "depth_cm": float(depth_cm) if depth_cm is not None else None,
            "flow": flow or None,
        }
    elif type == "fuga":
        details = {
            "origen": (fuga_origen or "").strip() or None,
            "lps": float(fuga_lps) if fuga_lps is not None else None,
        }
    elif type == "coladera":
        details = {
            "obstruccion": (coladera_obstruccion or "").strip() or None,
            "severidad": (coladera_severidad or "").strip() or None,
        }

    # Para compatibilidad con UI antigua:
    depth_for_root = details.get("depth_cm") if type == "lluvia" else None
    flow_for_root = details.get("flow") if type == "lluvia" else None

    now = datetime.utcnow()
    doc = {
        "type": type,
        "location": {"type": "Point", "coordinates": [float(lng), float(lat)]},
        "level": level,
        "depth_cm": depth_for_root,
        "flow": flow_for_root,
        "impact": {
            "roads": parse_bool(impact_roads),
            "homes": parse_bool(impact_homes),
            "business": parse_bool(impact_business),
            "transport": parse_bool(impact_transport),
        },
        "details": details,
        "description": (description or "").strip(),
        "media": media,
        "status": "pendiente",
        "createdBy": None,
        "createdAt": now,
        "updatedAt": now,
    }

    db = get_db()
    if db is None:
        # modo sin DB (debug)
        doc_out = serialize_doc(doc)
        await _publish_event({"type": "report:created", "payload": doc_out})
        return JSONResponse({"ok": True, "db": False, **doc_out})

    try:
        res = db.reports.insert_one(doc)
        doc["_id"] = res.inserted_id
        doc_out = serialize_doc(doc)
    except Exception as e:
        import traceback
        print("Mongo error:", e)
        print(traceback.format_exc())
        raise HTTPException(status_code=500, detail="DB error")

    # Notificación SSE
    try:
        await _publish_event({"type": "report:created", "payload": doc_out})
    except Exception:
        pass

    return JSONResponse({"ok": True, "db": True, **doc_out})


@app.get("/api/reports/{report_id}")
async def get_report(report_id: str):
    db = get_db()
    if db is None:
        raise HTTPException(status_code=404, detail="DB desactivada")

    try:
        _id = ObjectId(report_id)
    except Exception:
        raise HTTPException(status_code=400, detail="ID inválido")

    doc = db.reports.find_one({"_id": _id})
    if not doc:
        raise HTTPException(status_code=404, detail="No encontrado")

    return serialize_doc(doc)

