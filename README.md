# 🌧️ Sistema de Inundaciones – Guía de instalación

Proyecto con **FastAPI + MongoDB + Leaflet (HTML/JS)**  
Permite registrar reportes de inundaciones, fugas de agua y coladeras tapadas con fotos, videos y ubicación en mapa.

---

## 🧰 Requisitos

- **Python 3.10+** → [https://www.python.org/downloads/](https://www.python.org/downloads/)
- **MongoDB Community Server** → [https://www.mongodb.com/try/download/community](https://www.mongodb.com/try/download/community)
- (Opcional) **Git** y **VSCode**

---

## ⚙️ Instalación del Backend

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate       # (Windows)
# o en mac/Linux
source .venv/bin/activate
```

Instalar dependencias:

```bash
pip install fastapi "uvicorn[standard]" pymongo python-multipart python-dotenv
```

Crear `.env` en la carpeta `backend`:

```
MONGO_URL=mongodb://localhost:27017
MONGO_DB=floodsys
UPLOAD_DIR=uploads
```

Ejecutar backend:

```bash
uvicorn app:app --reload --port 9000
```

Verificar:
- [http://127.0.0.1:9000/docs](http://127.0.0.1:9000/docs)
- [http://127.0.0.1:9000/api/health](http://127.0.0.1:9000/api/health)

---

## 💻 Frontend

Ir a la carpeta del frontend:

```bash
cd frontend
python -m http.server 8000
```

Abrir en el navegador:  
👉 [http://127.0.0.1:8000](http://127.0.0.1:8000)

---

## 🧪 Probar

1. Click en el mapa → se abre **Nuevo reporte**.  
2. Llenar datos y subir imágenes/videos.  
3. Publicar → aparece en **Reportes recientes**.  
4. Click en un reporte → se centra en el mapa y muestra detalles.

---

## 🚀 Comandos resumen

```bash
# Backend
cd backend
.venv\Scripts\activate
uvicorn app:app --reload --port 9000

# Frontend
cd frontend
python -m http.server 8000
```

---

## ⚠️ Errores comunes

| Problema | Solución |
|-----------|-----------|
| `ERR_CONNECTION_REFUSED` | Inicia el backend con `uvicorn app:app --port 9000` |
| CORS o `No Access-Control-Allow-Origin` | Abrir el front desde `http://127.0.0.1:8000` |
| 500 DB error | Asegurar que MongoDB esté iniciado |
| 404 en `/uploads/...` | Verifica que el backend tenga `app.mount("/uploads", StaticFiles(...))` |

---

## 🧩 Estructura del proyecto

```
project/
  backend/
    app.py
    db.py
    .env
  frontend/
    index.html
    styles.css
    script.js
```
