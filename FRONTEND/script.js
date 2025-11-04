// =======================
// Configuración
// =======================
const API = "http://127.0.0.1:9000"; // FastAPI

let map = null;
let markers = [];

// =======================
// Utilidades DOM / página
// =======================
const $ = (q) => document.querySelector(q);

function lockPage() {
  document.body.style.overflow = "hidden";
  const mapEl = $("#map");
  if (mapEl) mapEl.style.pointerEvents = "none";
}
function unlockPage() {
  document.body.style.overflow = "";
  const mapEl = $("#map");
  if (mapEl) mapEl.style.pointerEvents = "auto";
}

// Mostrar/ocultar modales (solo un modal visible a la vez)
function showModal(el){
  // cierra otros
  hideModal($("#modal"));
  hideModal($("#reportModal"));
  if (!el) return;
  el.style.display = "flex";   // importante: flex para centrar
  lockPage();
}
function hideModal(el){
  if (!el) return;
  el.style.display = "none";
  // si no queda ningún modal visible, desbloquea
  const anyOpen = Array.from(document.querySelectorAll(".modal"))
                       .some(m => m.style.display !== "none");
  if (!anyOpen) unlockPage();
}

// Atajos
function openCreateModal(){ showModal($("#modal")); }
function closeCreateModal(){ hideModal($("#modal")); }
function openViewModal(){ showModal($("#reportModal")); }
function closeViewModal(){ hideModal($("#reportModal")); }

// Eventos de botones de los modales (se registran ya mismo; el ?. evita error si aún no existen)
$("#closeModal")?.addEventListener("click", closeCreateModal);
$("#closeReportModal")?.addEventListener("click", closeViewModal);
// Botón "Nuevo reporte"
$("#newReportBtn")?.addEventListener("click", () => {
  // si no has clicado en el mapa, usa el centro actual
  const c = map?.getCenter();
  if (c) {
    $("#lat").value = c.lat.toFixed(6);
    $("#lng").value = c.lng.toFixed(6);
  }
  openCreateModal();
});

// =======================
// Helpers de UI
// =======================
function timeAgo(iso){
  if (!iso) return "";
  const diff = Date.now() - new Date(iso).getTime();
  const s = Math.floor(diff/1000); if(s<60) return `hace ${s}s`;
  const m = Math.floor(s/60); if(m<60) return `hace ${m}m`;
  const h = Math.floor(m/60); if(h<24) return `hace ${h}h`;
  const d = Math.floor(h/24); return `hace ${d}d`;
}
function badge(level){ return `badge ${level || "bajo"}`; }

// Rutas de media: acepta absoluta o relativa
function mediaSrc(url){
  if (!url) return "";
  if (/^https?:\/\//i.test(url)) return url;   // absoluta
  if (url.startsWith("/")) return API + url;   // /uploads/...
  return API + "/" + url;
}

// =======================
// Inicialización
// =======================
window.addEventListener("load", () => {
  // Leaflet cargado
  if (typeof L === "undefined") {
    console.error("Leaflet no está cargado. Revisa el <script> y el <link> de Leaflet.");
    return;
  }

  // Mapa
  const mapEl = document.getElementById("map");
  mapEl.style.height = "65vh";
  map = L.map("map").setView([20.523, -100.815], 13);

  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: "&copy; OpenStreetMap contributors",
    maxZoom: 19
  }).addTo(map);

  setTimeout(() => map.invalidateSize(), 200); // por si el contenedor cambió de tamaño

  // Clic en mapa → abrir modal y rellenar lat/lng
  map.on("click", (e) => {
    const { lat, lng } = e.latlng;
    $("#lat").value = lat.toFixed(6);
    $("#lng").value = lng.toFixed(6);
    openCreateModal();
  });

  // Envío del reporte
  $("#submitBtn").onclick = onSubmitReport;

  // Cargar feed + marcadores
  loadFeed();

  // SSE para nuevos reportes
  startSSE();
});

// =======================
// API: Feed y marcadores
// =======================
async function loadFeed(){
  try {
    const res = await fetch(`${API}/api/feed`);
    if (!res.ok) throw new Error(`GET /api/feed -> ${res.status}`);
    const data = await res.json();
    renderFeed(data);
    renderMarkers(data);
  } catch (err) {
    console.error("loadFeed error:", err);
    renderFeed([]);
    renderMarkers([]);
    const count = document.getElementById("feedCount");
    if (count) count.textContent = "API no disponible";
  }
}

function renderFeed(list){
  const feed  = document.getElementById("feed");
  const count = document.getElementById("feedCount");
  const arr   = Array.isArray(list) ? list : [];

  feed.innerHTML = "";
  count.textContent = `${arr.length} reporte(s)`;

  arr.forEach(r => {
    const li = document.createElement("li");
    li.innerHTML = `
      <div class="feed-top">
        <span class="${badge(r.level)}">${(r.level || "BAJO").toUpperCase()}</span>
        <span class="small">${timeAgo(r.createdAt)}</span>
      </div>
      <div>${r.description || '<span class="small">Sin descripción</span>'}</div>
    `;

    li.onclick = async () => {
      console.log("[feed] click en reporte:", r.id);

      // mover mapa
      const lat = r.location?.coordinates?.[1];
      const lng = r.location?.coordinates?.[0];
      if (typeof lat === "number" && typeof lng === "number") {
        map.flyTo([lat, lng], 16);
      }

      // pedir detalle y abrir modal
      try {
        const url = `${API}/api/reports/${r.id}`;
        console.log("[feed] pidiendo detalle:", url);
        const res = await fetch(url);
        console.log("[feed] status detalle:", res.status);
        if (!res.ok) throw new Error("Error al cargar el reporte");
        const fullReport = await res.json();
        console.log("[feed] detalle recibido:", fullReport);
        openReportModal(fullReport);
      } catch (err) {
        console.error("[feed] error detalle:", err);
        alert("No se pudo abrir el detalle del reporte.");
      }
    };

    feed.appendChild(li);
  });
}

function renderMarkers(list){
  try{
    // limpia previos
    markers.forEach(m => m.remove());
    markers = [];
    const arr = Array.isArray(list) ? list : [];
    arr.forEach(r => {
      const lat = r.location?.coordinates?.[1];
      const lng = r.location?.coordinates?.[0];
      if (typeof lat !== "number" || typeof lng !== "number") return;
      const mk = L.marker([lat, lng])
        .addTo(map)
        .on("click", async () => {
          try{
            const res = await fetch(`${API}/api/reports/${r.id}`);
            if(!res.ok) throw new Error("detalle no disponible");
            const full = await res.json();
            openReportModal(full);
          }catch(e){
            console.error("marker click detalle:", e);
          }
        })
        .bindPopup(
          `<b>${(r.level || "").toUpperCase()}</b><br>${
            r.description || "Sin descripción"
          }<br><span class='small'>${
            r.createdAt ? new Date(r.createdAt).toLocaleString() : ""
          }</span>`
        );
      markers.push(mk);
    });
  }catch(e){
    console.error("renderMarkers error:", e);
  }
}

// =======================
// API: crear reporte
// =======================
async function onSubmitReport(){
  const lat = $("#lat").value;
  const lng = $("#lng").value;
  const level = $("#level").value;
  const depth = $("#depth").value;
  const flow = $("#flow").value;
  const impact_roads = $("#impact_roads").checked;
  const impact_homes = $("#impact_homes").checked;
  const impact_business = $("#impact_business").checked;
  const impact_transport = $("#impact_transport").checked;
  const description = $("#description").value;
  const images = $("#images").files;
  const videos = $("#videos").files;

  if (!lat || !lng) { alert("Selecciona una ubicación en el mapa."); return; }

  const fd = new FormData();
  fd.append("lat", lat);
  fd.append("lng", lng);
  fd.append("level", level);
  if (depth) fd.append("depth_cm", depth);
  if (flow) fd.append("flow", flow);
  // llegan como "true"/"false"; parse_bool del backend los entiende
  fd.append("impact_roads", impact_roads);
  fd.append("impact_homes", impact_homes);
  fd.append("impact_business", impact_business);
  fd.append("impact_transport", impact_transport);
  fd.append("description", description);
  for(const f of images) fd.append("images", f);
  for(const f of videos) fd.append("videos", f);

  try{
    const res = await fetch(`${API}/api/reports`, { method: "POST", body: fd });
    if(!res.ok){
      const t = await res.text();
      throw new Error(`POST /api/reports -> ${res.status} ${t}`);
    }
    await res.json();
    closeCreateModal();
    await loadFeed(); // refresca feed y marcadores
  }catch(err){
    console.error("create report error:", err);
    alert("No se pudo crear el reporte. Revisa la consola.");
  }
}

// =======================
// Modal: ver reporte
// =======================
function openReportModal(report) {
  const m = document.getElementById("reportModal");
  const title = document.getElementById("reportModalTitle");
  const body = document.getElementById("reportModalBody");

  title.textContent = `Nivel: ${String(report.level || '').toUpperCase()}`;

  const mediaHtml = (report.media || []).map(mm =>
    mm.kind === "image"
      ? `<img src="${mediaSrc(mm.url)}" alt="foto" style="width:100%;border-radius:8px;margin-bottom:8px">`
      : `<video controls style="width:100%;border-radius:8px;margin-bottom:8px">
           <source src="${mediaSrc(mm.url)}">
         </video>`
  ).join("");

  body.innerHTML = `
    <div style="margin-bottom:8px;color:#666;font-size:12px">
      ${report.createdAt ? new Date(report.createdAt).toLocaleString() : ""}
    </div>
    <p style="margin:8px 0">${report.description || "Sin descripción"}</p>

    <div style="font-size:14px;margin:12px 0">
      <div><b>Lat:</b> ${report.location?.coordinates?.[1]?.toFixed?.(6) ?? "—"}</div>
      <div><b>Lng:</b> ${report.location?.coordinates?.[0]?.toFixed?.(6) ?? "—"}</div>
      ${report.depth_cm ? `<div><b>Profundidad:</b> ${report.depth_cm} cm</div>` : ""}
      ${report.flow ? `<div><b>Flujo:</b> ${report.flow}</div>` : ""}
      <div style="margin-top:6px"><b>Impacto:</b>
        <ul style="padding-left:18px; margin:6px 0">
          ${report.impact?.roads ? "<li>Vías</li>" : ""}
          ${report.impact?.homes ? "<li>Viviendas</li>" : ""}
          ${report.impact?.business ? "<li>Comercios</li>" : ""}
          ${report.impact?.transport ? "<li>Transporte</li>" : ""}
          ${!(report.impact?.roads || report.impact?.homes || report.impact?.business || report.impact?.transport) ? "<li>No especificado</li>" : ""}
        </ul>
      </div>
    </div>

    ${mediaHtml || "<p style='color:#777;font-size:14px'>Sin adjuntos</p>"}
  `;

  // aseguramos que el de crear esté cerrado y abrimos este
  closeCreateModal();
  openViewModal();
}

// =======================
// SSE: tiempo real
// =======================
function startSSE(){
  try{
    const es = new EventSource(`${API}/api/stream`);
    es.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === "report:created") loadFeed();
      } catch(e){ /* ignore */ }
    };
    es.onerror = () => {
      console.log("SSE desconectado; reintentando…");
      setTimeout(startSSE, 2000);
    };
  }catch(e){
    console.warn("SSE no disponible en este navegador:", e);
  }
}
