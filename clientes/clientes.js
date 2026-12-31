/**
 * clientes.js — código de clientes/ (antes vivía dentro del HTML).
 */
const API_URL = Fiscontable.API;          // la dirección vive solo en assets/js/nucleo.js
const esc = Fiscontable.escapar;          // todo texto del servidor pasa por aquí antes de ir al HTML
let clientesCache = [];
let soloLectura = false;
let puedeGuardarEfirma = true;   // en la Demo no se guardan e.firmas (lo decide el servidor)
let sinConexion = false;
let espacioCli = null;           // despacho: {tipo: "personal"|"despacho", despacho: {...}, puede_cambiar} o null
let conIsn = false;              // el usuario tiene el módulo ISN: se muestran las obligaciones
let conXml = false;              // tiene Descarga masiva de XML: pestaña "Descarga de XML" en la ficha
let conFacturar = false;         // tiene Facturar: en Accesos va su sello digital (CSD), régimen y C.P.
let factCfg = null;              // /api/facturacion/config: catálogos y cómo va cada empresa para facturar
let xmlAuto = null;              // configuración de la descarga automática (todas sus empresas)
let obligaciones = {};           // {rfc: {obligacion, zona, completos}}

document.addEventListener("DOMContentLoaded", inicializar);
document.addEventListener("change", (e) => {
    if (e.target && e.target.id === "obl-isn") pintarDetalleIsn(obligaciones[rfcEnEdicion] || {});
    if (e.target && e.target.id === "nuevo-obl-isn") document.getElementById("nuevo-obl-zona").classList.toggle("hidden", !e.target.checked);
});
document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { cerrarModalNuevoCliente(); cerrarModalEditar(); }
});

async function inicializar() {
    sinConexion = false;
    document.getElementById("banner-sin-conexion").classList.add("hidden");

    const perfilOk = await verificarPerfil();
    if (!perfilOk) {
        marcarSinConexion();
        return;
    }
    await cargarClientes();
    abrirDesdeUrl();
}

/* Accesos directos desde la barra: /clientes/?editar=RFC abre su ficha; ?nuevo=1 abre el alta */
function abrirDesdeUrl() {
    const q = new URLSearchParams(location.search);
    const rfc = (q.get("editar") || "").toUpperCase();
    if (rfc && (clientesCache || []).some(c => c.rfc === rfc)) {
        const campo = q.get("campo");
        if (campo === "ciec" || campo === "efirma") abrirAcceso(rfc, campo); else abrirModalEditar(rfc, q.get("ficha"));
    }
    else if (q.get("nuevo")) abrirModalNuevoCliente();
}

async function reintentar() {
    const boton = document.getElementById("btn-reintentar");
    boton.disabled = true;
    boton.textContent = "Reintentando...";
    await inicializar();
    boton.disabled = false;
    boton.textContent = "Reintentar";
}

function marcarSinConexion(mensaje) {
    sinConexion = true;
    document.getElementById("banner-sin-conexion-texto").textContent =
        mensaje || "No pudimos conectar con el servidor. Puede que tu sesión haya expirado o que el servidor no esté disponible en este momento.";
    document.getElementById("banner-sin-conexion").classList.remove("hidden");

    // No ofrecemos acciones que sabemos que van a fallar: es peor
    // dejar que llene el formulario completo para rebotarlo al final.
    const btnAgregar = document.getElementById("btn-agregar-cliente");
    btnAgregar.disabled = true;
    btnAgregar.classList.add("opacity-40", "cursor-not-allowed");
    btnAgregar.title = "No disponible sin conexión al servidor";

    document.getElementById("estado-vacio").classList.add("hidden");
    document.getElementById("lista-clientes").innerHTML = "";
}

async function verificarPerfil() {
    try {
        const resp = await fetch(`${API_URL}/api/mi-perfil`, { credentials: "include" });

        if (resp.status === 401 || resp.status === 403) {
            marcarSinConexion("Tu sesión con el servidor expiró. Reconéctala para continuar.");
            return false;
        }
        if (!resp.ok) return false;

        const perfil = await resp.json();
        soloLectura = perfil.solo_lectura;
        conIsn = (perfil.modulos_permitidos || []).indexOf("isn") !== -1;
        conXml = (perfil.modulos_permitidos || []).indexOf("descarga_xml") !== -1;
        conFacturar = (perfil.modulos_permitidos || []).indexOf("facturacion") !== -1;
        puedeGuardarEfirma = perfil.puede_guardar_efirma !== false;
        espacioCli = perfil.viendo_como ? null : (perfil.espacio || null);

        const btnAgregar = document.getElementById("btn-agregar-cliente");
        btnAgregar.disabled = false;
        btnAgregar.classList.remove("opacity-40", "cursor-not-allowed");
        btnAgregar.title = "";

        if (soloLectura) {
            // Con una invitación pendiente a un despacho no «venció»: lo que toca es aceptarla (aviso de la barra)
            // 22-nov-2026 (auditoría despacho-1): «Tu acceso venció» solo si de verdad venció; con «Solo consulta», sin Agente o en
            // «Ver como» el letrero de arriba (barra) ya dice el motivo real
            document.getElementById("banner-solo-lectura").classList.toggle("hidden", !!(perfil.despacho && perfil.despacho.invitacion && !perfil.viendo_como) ||
                perfil.vigente !== false || !!perfil.sin_agente || !!perfil.despacho_suspendido);
            btnAgregar.classList.add("hidden");
        } else {
            document.getElementById("banner-solo-lectura").classList.add("hidden");
            btnAgregar.classList.remove("hidden");
        }
        return true;
    } catch (error) {
        return false;
    }
}

/* ---------------------------------------------------------------- alta de empresa
   Con su e.firma: el RFC, el nombre y la vigencia salen del .cer (se leen aquí, en el navegador).
   Sin e.firma: se escribe el RFC. El tipo de sociedad se adivina del nombre; la CIEC es opcional. */
let altaCer = null;                 // {rfc, nombre, vigenteHasta, vencido}

const SUFIJOS = [
    [/,?\s*S\.?\s*A\.?\s*P\.?\s*I\.?\s*DE\s*C\.?\s*V\.?$/i, "S.A.P.I. de C.V."],
    [/,?\s*S\.?\s*A\.?\s*S\.?\s*DE\s*C\.?\s*V\.?$/i, "S.A.S. de C.V."],
    [/,?\s*S\.?\s*C\.?\s*DE\s*R\.?\s*L\.?\s*DE\s*C\.?\s*V\.?$/i, "S.C. de R.L. de C.V."],
    [/,?\s*S\.?\s*DE\s*R\.?\s*L\.?\s*DE\s*C\.?\s*V\.?$/i, "S. de R.L. de C.V."],
    [/,?\s*S\.?\s*DE\s*R\.?\s*L\.?$/i, "S. de R.L."],
    [/,?\s*S\.?\s*A\.?\s*DE\s*C\.?\s*V\.?$/i, "S.A. de C.V."],
    [/,?\s*S\.?\s*A\.?\s*S\.?$/i, "S.A.S."],
    [/,?\s*S\.\s*C\.?$|,?\s+SC$/i, "S.C."],
    [/,?\s*A\.\s*C\.?$|,?\s+AC$/i, "A.C."],
    [/,?\s*S\.\s*A\.?$|,?\s+SA$/i, "S.A."],
];
function separarTipo(nombre) {
    nombre = (nombre || "").trim();
    for (const [re, tipo] of SUFIJOS) if (re.test(nombre)) return { nombre: nombre.replace(re, "").trim(), tipo };
    return { nombre, tipo: "" };
}

/* Pestañas del alta (las mismas que la ficha): Datos generales · Accesos · Obligaciones */
function ponerFichaAlta(nombre) {
    if (nombre === "obligaciones" && document.getElementById("alta-tab-obligaciones").hidden) nombre = "general";
    if (nombre === "facturar" && document.getElementById("alta-tab-facturar").hidden) nombre = "general";
    document.querySelectorAll("[data-alta-ficha][role=tab]").forEach(b => b.setAttribute("aria-selected", String(b.dataset.altaFicha === nombre)));
    document.querySelectorAll("[data-alta-panel]").forEach(p => { p.hidden = p.dataset.altaPanel !== nombre; });
    ocultarContrasenas("modal-nuevo-cliente");
}

/* Con un .cer bueno el RFC queda fijo (sale del certificado); sin él, se escribe */
function rfcDesdeCer(d) {
    const campo = document.getElementById("input-rfc");
    campo.readOnly = !!d;
    campo.classList.toggle("bg-slate-50", !!d);
    if (d) campo.value = d.rfc;
    document.getElementById("alta-pista-efirma").hidden = !!d;
    document.getElementById("alta-punto-accesos").hidden = !d || d.vencido;
    const nombre = document.getElementById("input-alias").value.trim();
    document.getElementById("alta-titulo").textContent = nombre || "Registrar empresa";
    document.getElementById("alta-inicial").textContent = nombre ? nombre.charAt(0).toUpperCase() : "+";
    document.getElementById("alta-sub").textContent = d ? `${d.rfc} · tomado de su e.firma` : "Con su e.firma no escribes el RFC: sale del certificado.";
}

function errorAlta(texto) {
    const p = document.getElementById("alta-error");
    p.textContent = texto; p.hidden = !texto;
}

async function alElegirCer() {
    const archivo = document.getElementById("alta-cer").files[0];
    const info = document.getElementById("alta-cer-info");
    altaCer = null; errorAlta("");
    if (!archivo) { info.hidden = true; rfcDesdeCer(null); return; }
    const d = window.leerCertificado ? await leerCertificado(archivo) : null;
    info.hidden = false;
    if (!d || !d.rfc) {
        info.className = "alta-info alta-info--mal";
        info.textContent = "No se pudo leer ese archivo. Elige el certificado (.cer) de la e.firma, no el .key.";
        rfcDesdeCer(null);
        return;
    }
    altaCer = d;
    revisarEnDespacho(d.rfc);
    const hasta = d.vigenteHasta ? d.vigenteHasta.toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" }) : "";
    info.className = "alta-info" + (d.vencido ? " alta-info--mal" : "");
    info.textContent = d.vencido ? `RFC ${d.rfc} · esta e.firma venció el ${hasta}: hay que renovarla en el SAT.`
        : `✓ RFC ${d.rfc}${d.nombre ? " · " + d.nombre : ""} · vigente hasta ${hasta}`;
    const nombre = document.getElementById("input-alias"), tipo = document.getElementById("input-tipo");
    const sep = separarTipo(d.nombre);
    if (!nombre.value.trim() && sep.nombre) nombre.value = sep.nombre;
    if (!tipo.value) tipo.value = d.rfc.length === 13 ? "Persona física" : sep.tipo;
    rfcDesdeCer(d);
    if (!document.getElementById("alta-key").files[0]) document.getElementById("alta-key").focus();
    else document.getElementById("alta-password").focus();
}

function abrirModalNuevoCliente() {
    if (sinConexion || soloLectura) return;
    ocultarContrasenas("modal-nuevo-cliente");
    document.getElementById("alta-tab-obligaciones").hidden = !conIsn;
    document.getElementById("alta-tab-facturar").hidden = !conFacturar || !puedeGuardarEfirma;
    if (conFacturar && puedeGuardarEfirma) { llenarRegimenesAlta(); pintarManifiestoAlta(); }
    document.getElementById("nuevo-obl-zona").classList.add("hidden");
    document.getElementById("alta-nota-demo").hidden = puedeGuardarEfirma;
    document.getElementById("alta-ciec-caja").hidden = !puedeGuardarEfirma;
    document.getElementById("alta-cer-info").hidden = true;
    altaCer = null;
    errorAlta("");
    rfcDesdeCer(null);
    if (autAlta) autAlta.limpiar();
    verAutorizaAlta();
    ponerFichaAlta("general");
    pintarEspacioAlta();
    avisoDespacho(null);
    document.getElementById("modal-nuevo-cliente").classList.add("modal-active");
}

/* ---------------------------------------------------------------- despacho (Mi espacio / Despacho)
   Al registrar se dice dónde queda; si ya está en el despacho, se avisa (pedir acceso en vez de duplicarla).
   En el despacho, quien no puede registrar empresas manda una solicitud al titular. */
function soloSolicitud() {
    const e = espacioCli;
    return !!(e && e.tipo === "despacho" && !e.despacho.propia && !e.despacho.agregar);
}
function pintarEspacioAlta() {
    const caja = document.getElementById("alta-espacio"), boton = document.getElementById("btn-guardar-cliente");
    const e = espacioCli;
    boton.textContent = soloSolicitud() ? "Mandar solicitud al titular" : "Registrar empresa";
    if (!e || e.despacho.propia) { caja.hidden = true; return; }
    const enDespacho = e.tipo === "despacho";
    caja.className = "alta-espacio" + (enDespacho ? " alta-espacio--despacho" : "");
    caja.innerHTML = "<span>" + (enDespacho ? `Se guardará en el despacho <b>${esc(e.despacho.nombre)}</b>.` : "Se guardará en <b>Mi espacio</b> (solo tú la ves).") + "</span>" +
        (e.puede_cambiar ? ` <button type="button" data-alta-espacio="${enDespacho ? "personal" : "despacho"}">${enDespacho ? "¿Es tuya? Regístrala en Mi espacio" : "¿Es del despacho? Regístrala ahí"}</button>` : "") +
        (soloSolicitud() ? "<small>En el despacho, registrar empresas lo autoriza el titular: le mandamos una solicitud. Su e.firma la subes cuando la acepte.</small>" : "");
    caja.hidden = false;
}
async function cambiarEspacioSinAlta(clave) {
    await cambiarEspacioAlta(clave, "/clientes/");
}
async function cambiarEspacioAlta(clave, destino) {
    try {
        const r = await fetch(`${API_URL}/api/mi-perfil/espacio`, { method: "PUT", credentials: "include",
            headers: { "Content-Type": "application/json" }, body: JSON.stringify({ espacio: clave }) });
        if (!r.ok) throw new Error(await Fiscontable.leerError(r));
        try { sessionStorage.setItem("fc-espacio-cambio", clave); } catch (x) { /* nada */ }
        location.href = destino || "/clientes/?nuevo=1";
    } catch (x) { errorAlta(x.message); }
}
let despachoRevisado = "";
async function revisarEnDespacho(rfc) {
    if (!espacioCli || espacioCli.despacho.propia || !RFC_VALIDO.test(rfc || "") || rfc === despachoRevisado) return;
    despachoRevisado = rfc;
    try {
        const r = await fetch(`${API_URL}/api/despacho/existe/${encodeURIComponent(rfc)}`, { credentials: "include" });
        if (!r.ok) return;
        const d = await r.json();
        if (rfc !== despachoRevisado || !d.existe) { if (rfc === despachoRevisado) avisoDespacho(null); return; }
        const nombre = esc(d.alias || rfc), enDespacho = espacioCli.tipo === "despacho";
        if (d.tengo_acceso && !enDespacho)
            avisoDespacho(`<b>${nombre}</b> ya está en el despacho y la tienes ahí. <button type="button" data-alta-espacio="despacho" data-sin-alta="1">Ir al despacho</button>. Si también la quieres en Mi espacio, continúa.`);
        else if (d.solicitud_pendiente)
            avisoDespacho(`<b>${nombre}</b> ya está en el despacho. Ya pediste acceso; recibirás un aviso cuando respondan.`);
        else if (!d.tengo_acceso)
            avisoDespacho(`<b>${nombre}</b> ya está en el despacho${enDespacho ? ", pero no la tienes asignada" : ""}. <button type="button" data-pedir-acceso="${esc(rfc)}">Pedir acceso</button>` +
                (enDespacho ? "" : " en lugar de duplicarla. Si de todos modos la quieres en Mi espacio, continúa."));
    } catch (x) { /* sin red: no pasa nada */ }
}
function avisoDespacho(html) {
    const caja = document.getElementById("alta-despacho-aviso");
    if (!html) { caja.hidden = true; caja.innerHTML = ""; despachoRevisado = html === null ? "" : despachoRevisado; return; }
    caja.innerHTML = html; caja.hidden = false;
}
async function pedirAccesoDespacho(rfc, boton) {
    boton.disabled = true;
    try {
        const r = await fetch(`${API_URL}/api/despacho/solicitudes`, { method: "POST", credentials: "include",
            headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tipo: "acceso", rfc }) });
        if (!r.ok) throw new Error(await Fiscontable.leerError(r));
        const d = await r.json();
        avisoDespacho(d.estado === "aceptada" ? "Listo: ya tienes acceso. Está en el despacho." : "Listo: le avisamos al titular. Te llega un aviso cuando responda.");
    } catch (x) { boton.disabled = false; errorAlta(x.message); }
}
async function mandarSolicitudAlta(rfc, alias) {
    const r = await fetch(`${API_URL}/api/despacho/solicitudes`, { method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tipo: "alta", rfc, alias, tipo_sociedad: document.getElementById("input-tipo").value }) });
    if (!r.ok) throw new Error(await Fiscontable.leerError(r));
    cerrarModalNuevoCliente();
    mostrarAlerta("success", `Le mandamos la solicitud al titular para registrar ${alias} (${rfc}) en el despacho. Cuando la acepte aparecerá aquí; entonces sube su e.firma.`);
}
async function pasarAlDespacho(rfc) {
    const c = (clientesCache || []).find(x => x.rfc === rfc), e = espacioCli;
    if (!c || !e) return;
    const directo = e.despacho.agregar;
    const ok = await Fiscontable.confirmar({ titulo: `¿Pasar ${c.alias} al despacho «${e.despacho.nombre}»?`, si: directo ? "Pasar al despacho" : "Mandar solicitud",
        texto: directo ? "Pasa con todo su historial (XML, documentos, Buzón, facturas) y deja de estar en Mi espacio. El equipo la verá según sus permisos."
                       : "Le mandamos una solicitud al titular. Cuando la acepte, pasa con todo su historial y deja de estar en Mi espacio." });
    if (!ok) return;
    try {
        const r = await fetch(`${API_URL}/api/despacho/pasar`, { method: "POST", credentials: "include",
            headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rfcs: [rfc] }) });
        if (!r.ok) throw new Error(await Fiscontable.leerError(r));
        const res = (await r.json()).resultados[0];
        if (!res.ok) throw new Error(res.motivo);
        mostrarAlerta("success", res.pasada ? `${c.alias} ya está en el despacho, con todo su historial.` : `Listo: le mandamos la solicitud al titular para pasar ${c.alias} al despacho.`);
        if (res.pasada) await cargarClientes();
    } catch (x) { mostrarAlerta("error", x.message); }
}
/* La casilla de la autorización del titular en el alta (19-nov-2026, el dueño): aparece en cuanto hay e.firma, contraseña del
   SAT o sellos, y sin marcarla no se registra (el servidor tampoco guarda nada sin ella). */
let autAlta = null;
function credencialesAlta() {
    const v = id => document.getElementById(id);
    return !!((v("alta-cer") && v("alta-cer").files[0]) || (v("alta-ciec") && v("alta-ciec").value.trim()) ||
              (v("alta-csd-cer") && v("alta-csd-cer").files[0]));
}
function verAutorizaAlta() {
    const caja = document.getElementById("alta-autoriza");
    if (!caja || !window.FcAutorizacion) return;
    if (!autAlta) autAlta = FcAutorizacion.montar(caja, { siempre: true });
    caja.hidden = !(puedeGuardarEfirma && credencialesAlta());
}
document.addEventListener("DOMContentLoaded", () => {
    const f = document.getElementById("form-nuevo-cliente");
    if (f) { f.addEventListener("input", verAutorizaAlta); f.addEventListener("change", verAutorizaAlta); }
});

/* En la ficha (Accesos): una sola casilla para la e.firma, la contraseña y los sellos. Si la empresa ya está confirmada no
   se ve; si ya tenía accesos guardados de antes, sale el aviso amable con «Confirmar» (una sola vez). */
function pintarAutorizaFicha(cliente) {
    const caja = document.getElementById("editar-autoriza");
    if (!caja || !window.FcAutorizacion) return;
    caja.hidden = true; caja.innerHTML = "";
    if (!puedeGuardarEfirma || !cliente || cliente.autorizada) return;
    if (cliente.autorizacion_pendiente) {
        FcAutorizacion.franja(caja, { rfc: cliente.rfc, nombre: cliente.alias, origen: "ficha", alConfirmar: () => {
            cliente.autorizada = true; cliente.autorizacion_pendiente = false;
            mostrarAlerta("success", "Listo: quedó la constancia de que el titular de " + cliente.alias + " te autorizó.");
        } });
        return;
    }
    caja.innerHTML = FcAutorizacion.casilla();
    caja.hidden = false;
}
function autorizaFicha() {
    const c = clientesCache.find(x => x.rfc === rfcEnEdicion);
    if (!puedeGuardarEfirma || (c && c.autorizada)) return true;
    const caja = document.getElementById("editar-autoriza"), casilla = caja && caja.querySelector("[data-autoriza]");
    if (casilla && casilla.checked) return true;
    if (caja) {
        ponerFicha("accesos");
        caja.hidden = false;
        const m = caja.querySelector("[data-autoriza-caja]"); if (m) { m.classList.add("fc-autoriza--falta"); const e = m.querySelector("[data-autoriza-error]"); if (e) e.hidden = false; }
        caja.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
    return false;
}

/* 1-dic-2026 (el dueño, privacidad): al dar «ver» (el ojito) en una contraseña, el campo se quedaba VISIBLE para la siguiente
   empresa: el botón alternaba password/texto y nadie lo regresaba (form.reset() borra el valor, no el tipo). Ahora cada
   contraseña vuelve a estar oculta, y su ojito a «Mostrar contraseña», cada vez que su ventana se abre o se cierra (por
   cualquier camino: ✕, Esc, guardar), al cambiar de pestaña dentro de ella, al elegir o cambiar un archivo (.cer, .key) y al
   guardar. Vale para la e.firma, la contraseña del SAT (CIEC) y el sello digital, en el alta y en la ficha. */
function ponerOjo(ojo, ver) {
    const c = document.getElementById(ojo.dataset.ojo);
    if (!c) return;
    c.type = ver ? "text" : "password";
    ojo.setAttribute("aria-pressed", String(!!ver));
    ojo.setAttribute("aria-label", ver ? "Ocultar contraseña" : "Mostrar contraseña");
    ojo.title = ver ? "Ocultar contraseña" : "Mostrar contraseña";
}
function ocultarContrasenas(raiz) {
    ((typeof raiz === "string" ? document.getElementById(raiz) : raiz) || document).querySelectorAll("[data-ojo]").forEach(o => ponerOjo(o, false));
}
document.addEventListener("DOMContentLoaded", () => {
    ["modal-nuevo-cliente", "modal-editar-cliente"].forEach(id => {
        const m = document.getElementById(id);
        if (!m) return;
        ocultarContrasenas(m);
        // se abre o se cierra (también con Esc, que le quita la clase desde barra.js)
        if (window.MutationObserver) {
            let abierta = m.classList.contains("modal-active");
            new MutationObserver(() => {
                const ahora = m.classList.contains("modal-active");
                if (ahora !== abierta) { abierta = ahora; ocultarContrasenas(m); }
            }).observe(m, { attributes: true, attributeFilter: ["class"] });
        }
        // se elige o se cambia un archivo de la e.firma o del sello
        m.addEventListener("change", (e) => { if (e.target && e.target.type === "file") ocultarContrasenas(m); });
    });
});

function cerrarModalNuevoCliente() {
    document.getElementById("modal-nuevo-cliente").classList.remove("modal-active");
    document.getElementById("form-nuevo-cliente").reset();
    ocultarContrasenas("modal-nuevo-cliente");
    const zA = document.getElementById("alta-zona-efirma"); if (zA && zA._pintar) zA._pintar();
    errorAlta("");
}

document.addEventListener("click", (e) => {
    const m = e.target.closest("[data-alta-ficha]");
    if (m) { ponerFichaAlta(m.dataset.altaFicha); return; }
    const ojo = e.target.closest("[data-ojo]");
    if (ojo) { const c = document.getElementById(ojo.dataset.ojo); if (c) ponerOjo(ojo, c.type === "password"); }
});
document.addEventListener("DOMContentLoaded", () => {
    document.getElementById("alta-cer").addEventListener("change", alElegirCer);
    // En cuanto corriges algo, el aviso de abajo se quita
    ["input", "change"].forEach(ev => document.getElementById("form-nuevo-cliente").addEventListener(ev, (e) => { if (e.target.id !== "alta-cer") errorAlta(""); }));
    document.getElementById("input-alias").addEventListener("input", () => rfcDesdeCer(altaCer && !altaCer.vencido ? altaCer : null));
    document.getElementById("input-alias").addEventListener("blur", (e) => {
        // Si escribieron "Constructora XYZ SA de CV", el tipo se separa automáticamente
        const sep = separarTipo(e.target.value), tipo = document.getElementById("input-tipo");
        if (sep.tipo) { tipo.value = sep.tipo; e.target.value = sep.nombre; }
    });
    document.getElementById("input-rfc").addEventListener("input", (e) => {
        const tipo = document.getElementById("input-tipo");
        if (e.target.value.trim().length === 13 && !tipo.value) tipo.value = "Persona física";
        revisarEnDespacho(e.target.value.trim().toUpperCase().replace(/[\s-]/g, ""));
    });
    document.getElementById("modal-nuevo-cliente").addEventListener("click", (e) => {
        const b = e.target.closest("[data-alta-espacio]");
        if (b) { e.preventDefault(); if (b.dataset.sinAlta) cambiarEspacioSinAlta(b.dataset.altaEspacio); else cambiarEspacioAlta(b.dataset.altaEspacio); return; }
        const p = e.target.closest("[data-pedir-acceso]");
        if (p) { e.preventDefault(); pedirAccesoDespacho(p.dataset.pedirAcceso, p); }
    });
});

function mostrarAlerta(tipo, mensaje) {
    const container = document.getElementById("alert-container");
    const alertBox = document.getElementById("alert-message");
    container.classList.remove("hidden");
    alertBox.className = tipo === "error"
        ? "p-4 rounded-lg text-sm font-semibold flex items-start gap-2 bg-amber-50 text-amber-800 border border-amber-200"
        : "p-4 rounded-lg text-sm font-semibold flex items-start gap-2 bg-green-50 text-green-700 border border-green-200";
    alertBox.innerHTML = `<span>${esc(mensaje)}</span>`;
    setTimeout(() => container.classList.add("hidden"), 4000);
}

async function interpretarError(response) {
    if (!response) return "No pudimos conectar con el servidor. Verifica tu conexión, intenta de nuevo más tarde o contacta al administrador.";
    if (response.status === 401) return "Tu sesión de acceso expiró. Recarga la página e inicia sesión de nuevo.";
    if (response.status === 403) {            // 16-nov: el servidor dice por qué no se puede (PIN, plan, solo lectura, Agente…)
        try { const d = await response.json(); if (d && typeof d.detail === "string" && d.detail) return d.detail; } catch { /* sin detalle */ }
        return "No tienes permiso para hacer esto. Si acabas de iniciar sesión en otra pestaña, recarga la página.";
    }
    if (response.status === 409) return "Ya tienes un cliente registrado con ese RFC.";
    try {
        const data = await response.json();
        return data.detail || "Ocurrió un error inesperado.";
    } catch {
        return "Ocurrió un error inesperado.";
    }
}

async function cargarClientes() {
    try {
        const resp = await fetch(`${API_URL}/api/clientes`, { credentials: "include" });
        if (!resp.ok) {
            marcarSinConexion(await interpretarError(resp));
            return;
        }
        clientesCache = await resp.json();
        await cargarObligaciones();
        renderizarClientes();
        pintarTraspasos();
    } catch (error) {
        marcarSinConexion();
    }
}

// Otros impuestos estatales de Quintana Roo (módulo Impuestos estatales): clave, nombre largo, nombre corto
const ESTATALES = [["ish", "Impuesto al hospedaje", "Hospedaje"], ["ish_inf", "Informativa del hospedaje", "ISH informativa"],
                   ["prof", "Ejercicio de profesiones", "Profesiones"], ["alc", "Venta de bebidas alcohólicas", "Alcohol"]];
let obligacionesEst = {};

async function cargarObligaciones() {
    if (!conIsn) { obligaciones = {}; obligacionesEst = {}; return; }
    try {
        const r = await fetch(`${API_URL}/api/isn/obligaciones`, { credentials: "include" });
        obligaciones = r.ok ? await r.json() : {};
    } catch (e) { obligaciones = {}; }
    try {
        const r = await fetch(`${API_URL}/api/estatales/obligaciones`, { credentials: "include" });
        obligacionesEst = r.ok ? await r.json() : {};
    } catch (e) { obligacionesEst = {}; }
}
function estatalesDe(rfc) { return ESTATALES.filter(([k]) => obligacionesEst[rfc] && obligacionesEst[rfc][k]); }

function tieneIsn(rfc) { const o = obligaciones[rfc]; return !!(o && o.obligacion); }

function badgeDocumento(cliente, tipo, etiqueta) {
    const doc = cliente.documentos.find(d => d.tipo === tipo);
    if (doc) {
        return `<span class="text-xs font-bold px-2 py-1 rounded-full bg-green-100 text-green-700">${etiqueta} ✓</span>`;
    }
    // Placeholder neutral -- aquí es donde en Fase 3 vivirá el
    // semáforo real (vigente / por vencer / vencido), no solo
    // "existe / no existe".
    return `<span class="text-xs font-semibold px-2 py-1 rounded-full bg-gray-100 text-gray-400">${etiqueta} —</span>`;
}

/* ---------------------------------------------------------------- buscar, filtrar y vista
   El filtro y la búsqueda quedan en la dirección (F5 / enlace), la vista (tarjetas o lista) en este navegador. */
const tieneDoc = (c, tipo) => (c.documentos || []).some(d => d.tipo === tipo);
const FILTROS = [
    ["", "Todos", () => true],
    ["sin-efirma", "Sin e.firma", c => !c.efirma_guardada],
    ["sin-ciec", "Sin contraseña SAT", c => !c.ciec_guardada],
    ["sin-constancia", "Sin constancia del mes", c => !tieneDoc(c, "csf")],
    ["sin-opinion", "Sin opinión del mes", c => !tieneDoc(c, "opinion")],
    ["con-efirma", "Con e.firma", c => !!c.efirma_guardada],
    ["revocada", "e.firma revocada o detenida", c => !!(c.efirma_bloqueo || c.efirma_detenida)],
];
let filtroCli = Fiscontable.url("filtro") || "";
let busquedaCli = Fiscontable.url("q") || "";
let vistaCli = (() => { try { return localStorage.getItem("clientes:vista2") || "lista"; } catch (e) { return "lista"; } })();   // M-02: lista por defecto

function sinAcentos(t) { return String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""); }

function clientesVisibles() {
    const f = (FILTROS.find(x => x[0] === filtroCli) || FILTROS[0])[2], q = sinAcentos(busquedaCli.trim());
    return clientesCache.filter(c => f(c) && (!q || sinAcentos(c.alias + " " + c.rfc + " " + (c.razon_social || "")).includes(q)))
        .sort((a, b) => (b.favorito ? 1 : 0) - (a.favorito ? 1 : 0));          // favoritas arriba (el resto, como vienen: por nombre)
}

/* M-02: avatar con iniciales (color estable por RFC), indicadores con ícono y tooltip, menú ⋯ con las acciones */
const TONOS_AVATAR = ["ac", "in", "ok", "av", "g"];
function avatar(c) {
    const palabras = String(c.alias || c.rfc).replace(/\b(S\.?A\.?|DE|C\.?V\.?|S\.?C\.?|R\.?L\.?|SAPI|SAS)\b/gi, " ").trim().split(/\s+/).filter(Boolean);
    const ini = ((palabras[0] || "?")[0] + ((palabras[1] || "")[0] || "")).toUpperCase();
    let h = 0; for (const ch of c.rfc) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    if (c.logo) return `<span class="cli-avatar cli-avatar--logo" data-logo="${esc(c.rfc)}" aria-hidden="true">${esc(ini)}</span>`;
    return `<span class="cli-avatar cli-avatar--${TONOS_AVATAR[h % TONOS_AVATAR.length]}" aria-hidden="true">${esc(ini)}</span>`;
}
/* Logos: se piden con la sesión (fetch) y se guardan como blob en esta página; si no carga, quedan las iniciales */
const LOGOS = new Map();
function logoDe(rfc) {
    if (!LOGOS.has(rfc)) LOGOS.set(rfc, fetch(`${API_URL}/api/clientes/${encodeURIComponent(rfc)}/logo`, { credentials: "include" })
        .then(r => r.ok ? r.blob() : null).then(b => b ? URL.createObjectURL(b) : null).catch(() => null));
    return LOGOS.get(rfc);
}
function pintarLogos(raiz) {
    (raiz || document).querySelectorAll("[data-logo]").forEach(el => {
        if (el.querySelector("img")) return;
        logoDe(el.dataset.logo).then(url => { if (url && !el.querySelector("img")) { const i = new Image(); i.alt = ""; i.src = url; el.appendChild(i); } });
    });
}
function olvidarLogo(rfc) { const p = LOGOS.get(rfc); LOGOS.delete(rfc); if (p) p.then(u => u && URL.revokeObjectURL(u)); }
function pintarLogoFicha(cliente) {
    const v = document.getElementById("editar-logo-vista");
    v.innerHTML = esc((cliente.alias || cliente.rfc).charAt(0).toUpperCase());
    v.removeAttribute("data-logo");
    if (cliente.logo) { v.dataset.logo = cliente.rfc; pintarLogos(v.parentNode); }
    document.getElementById("editar-logo-quitar").hidden = !cliente.logo;
}
async function cambiarLogo(archivo) {
    const c = clientesCache.find(x => x.rfc === rfcEnEdicion); if (!c) return;
    try {
        let r;
        if (archivo) {
            const fd = new FormData(); fd.append("logo", archivo);
            r = await fetch(`${API_URL}/api/clientes/${encodeURIComponent(c.rfc)}/logo`, { method: "POST", credentials: "include", body: fd });
        } else {
            r = await fetch(`${API_URL}/api/clientes/${encodeURIComponent(c.rfc)}/logo`, { method: "DELETE", credentials: "include" });
        }
        if (!r.ok) throw new Error(await Fiscontable.leerError(r));
        c.logo = !!archivo;
        olvidarLogo(c.rfc);
        window.dispatchEvent(new CustomEvent("fiscontable:logo", { detail: { rfc: c.rfc, logo: c.logo } }));      // la barra: «¿En qué empresa trabajas?» olvida el de antes
        pintarLogoFicha(c);
        renderizarClientes();
        Fiscontable.toast(archivo ? "Logo guardado." : "Logo quitado.");
    } catch (e) { Fiscontable.toast(e.message); }
}
document.addEventListener("DOMContentLoaded", () => {
    document.getElementById("editar-logo").addEventListener("change", e => { const f = e.target.files[0]; e.target.value = ""; if (f) cambiarLogo(f); });
    document.getElementById("editar-logo-quitar").addEventListener("click", () => cambiarLogo(null));
});
/* 23-nov-2026 (el dueño: «cuando le doy a CIEC no me lleva directo a configurar eso»): los indicadores de e.firma y CIEC son
   botones que abren la ficha de ESA empresa en «Accesos» con el campo listo para escribir (enfocarAcceso). Antes eran texto
   y el clic abría la ficha en «Datos generales». En solo consulta siguen siendo texto (no hay ficha que editar). */
function indicadores(c) {
    const ir = !soloLectura && !sinConexion;
    const ind = (ok, nombre, si, no, acceso) => {
        const t = nombre + ": " + (ok ? si : no);
        return acceso && ir
            ? `<button type="button" class="cli-ind cli-ind--btn ${ok ? "cli-ind--ok" : "cli-ind--falta"}" data-ir-acceso="${acceso}" data-rfc="${esc(c.rfc)}" title="${esc(t + " · " + (ok ? "clic para cambiarla" : "clic para capturarla"))}" aria-label="${esc(t + ". Abrir para " + (ok ? "cambiarla" : "capturarla"))}">${esc(nombre)}</button>`
            : `<span class="cli-ind ${ok ? "cli-ind--ok" : "cli-ind--falta"}" title="${esc(t)}" aria-label="${esc(t)}">${esc(nombre)}</span>`;
    };
    const efirma = c.efirma_bloqueo
        ? (ir ? `<button type="button" class="cli-ind cli-ind--btn cli-ind--mal" data-ir-acceso="efirma" data-rfc="${esc(c.rfc)}" title="e.firma revocada según el SAT: no se usa en ningún trámite · clic para ver o subir otra" aria-label="e.firma revocada según el SAT. Abrir para subir otra">e.firma revocada</button>`
              : `<span class="cli-ind cli-ind--mal" title="e.firma revocada según el SAT: no se usa en ningún trámite" aria-label="e.firma revocada según el SAT">e.firma revocada</span>`)
        // 18-dic-2026: detenida (el SAT volvió a rechazar el acceso): lo automático no la usa hasta la nueva o «Intentar de nuevo»
        // (revisión) con solo un trámite detenido (el SAT la acepta en lo demás) se dice eso, no «e.firma detenida»
        : c.efirma_detenida && serviciosDetenidos(c).length
        ? (ir ? `<button type="button" class="cli-ind cli-ind--btn cli-ind--mal" data-ir-acceso="efirma" data-rfc="${esc(c.rfc)}" title="El SAT rechaza la e.firma en ${esc(serviciosDetenidos(c).join(", "))}: solo ese trámite automático está detenido · clic para intentar de nuevo" aria-label="Trámite detenido: ${esc(serviciosDetenidos(c).join(", "))}. Abrir para intentar de nuevo">Trámite detenido</button>`
              : `<span class="cli-ind cli-ind--mal" title="El SAT rechaza la e.firma en ${esc(serviciosDetenidos(c).join(", "))}: solo ese trámite automático está detenido" aria-label="Trámite detenido: ${esc(serviciosDetenidos(c).join(", "))}">Trámite detenido</span>`)
        : c.efirma_detenida
        ? (ir ? `<button type="button" class="cli-ind cli-ind--btn cli-ind--mal" data-ir-acceso="efirma" data-rfc="${esc(c.rfc)}" title="e.firma detenida: el SAT volvió a rechazar el acceso; lo automático no la usa · clic para intentar de nuevo o subir otra" aria-label="e.firma detenida. Abrir para intentar de nuevo o subir otra">e.firma detenida</button>`
              : `<span class="cli-ind cli-ind--mal" title="e.firma detenida: el SAT volvió a rechazar el acceso; lo automático no la usa" aria-label="e.firma detenida">e.firma detenida</span>`)
        : ind(c.efirma_guardada, "e.firma", "guardada", "falta", puedeGuardarEfirma ? "efirma" : "");
    // En la Demo la caja de la CIEC no se enseña (pintarCiec): ahí sigue como texto, igual que la e.firma
    return efirma + ind(c.ciec_guardada, "CIEC", "guardada", "sin guardar", puedeGuardarEfirma ? "ciec" : "") +
        ind(tieneDoc(c, "csf"), "CSF", "constancia del mes", "sin constancia del mes") + ind(tieneDoc(c, "opinion"), "32-D", "opinión del mes", "sin opinión del mes");
}
function obligacionesTexto(c) {
    const o = estatalesDe(c.rfc).map(([, , corto]) => corto);
    if (tieneIsn(c.rfc)) o.unshift("ISN");
    return o.join(" · ");
}
function menuAcciones(c) {
    const r = encodeURIComponent(c.rfc), a = encodeURIComponent(c.alias);
    // 3-dic-2026 (pase 48 K): «Declaraciones presentadas» es el nombre del módulo
    const enlaces = [["Constancia", `/herramientas/constancias/?rfc=${r}&cliente=${a}`], ["Opinión 32-D", `/herramientas/opinion/?rfc=${r}&cliente=${a}`],
        ["Declaraciones presentadas", `/herramientas/declaraciones/?rfc=${r}&cliente=${a}`], ["Descargar XML", `/herramientas/descarga-xml/?rfc=${r}&cliente=${a}`]];
    if (tieneIsn(c.rfc)) enlaces.push(["ISN", `/herramientas/isn/?empresa=${r}`]);
    estatalesDe(c.rfc).forEach(([k, , corto]) => enlaces.push([corto, `/herramientas/isn/estatal.html?i=${k}&empresa=${r}`]));
    return `<div class="xml-menu cli-mas"><button type="button" class="ui-icono-btn" data-mas="${esc(c.rfc)}" aria-haspopup="true" aria-label="Acciones de ${esc(c.alias)}" title="Acciones">⋯</button>
        <div class="xml-menu__lista" hidden>
            ${soloLectura ? "" : `<button type="button" data-accion="editar" data-rfc="${esc(c.rfc)}">Abrir ficha</button>`}
            <button type="button" data-accion="trabajar" data-rfc="${esc(c.rfc)}">Trabajar con esta empresa</button>
            <div class="xml-separador"></div>
            ${enlaces.map(([t, h]) => `<a href="${h}">${esc(t)}</a>`).join("")}
            ${soloLectura ? "" : `<div class="xml-separador"></div>
            ${c.efirma_guardada ? `<button type="button" data-accion="olvidar" data-rfc="${esc(c.rfc)}">Olvidar la e.firma</button>` : ""}
            ${espacioCli && espacioCli.tipo === "personal" ? `<button type="button" data-accion="pasar" data-rfc="${esc(c.rfc)}">Pasar al despacho</button>` : ""}
            <button type="button" data-accion="entregar" data-rfc="${esc(c.rfc)}">Entregar a otra cuenta</button>
            <button type="button" data-accion="quitar" data-rfc="${esc(c.rfc)}" class="xml-peligro">Quitar del directorio</button>
            <button type="button" data-accion="borrar-todo" data-rfc="${esc(c.rfc)}" class="xml-peligro">Borrar todo, con su historial</button>`}
        </div></div>`;
}
function estrella(c) {
    return `<button type="button" class="cli-estrella${c.favorito ? " cli-estrella--si" : ""}" data-estrella="${esc(c.rfc)}" aria-pressed="${!!c.favorito}" title="${c.favorito ? "Quitar de favoritas" : "Marcar como favorita"}">★</button>`;
}
async function alternarFavorita(rfc) {
    const c = clientesCache.find(x => x.rfc === rfc); if (!c) return;
    try {
        const r = await fetch(`${API_URL}/api/clientes/${encodeURIComponent(rfc)}/favorito`, { method: "PUT", credentials: "include",
            headers: { "Content-Type": "application/json" }, body: JSON.stringify({ favorito: !c.favorito }) });
        if (!r.ok) throw new Error(await Fiscontable.leerError(r));
        c.favorito = !c.favorito; renderizarClientes();
        window.dispatchEvent(new CustomEvent("fiscontable:favoritos"));
    } catch (e) { mostrarAlerta("error", e.message); }
}
/* El menú «⋯» de cada fila se coloca respecto a la ventana (16-nov, el dueño: en la última fila quedaba cortado por el borde
   de la tabla y no se veían las opciones): abre hacia abajo si cabe; si no, hacia arriba; nunca se sale de la pantalla. */
function colocarMenuFila(boton, m) {
    m.style.position = "fixed"; m.style.right = "auto"; m.style.left = "0px"; m.style.top = "0px"; m.style.maxHeight = ""; m.style.overflowY = "";
    const r = boton.getBoundingClientRect(), alto = m.offsetHeight, ancho = m.offsetWidth, margen = 8;
    const barra = document.querySelector(".fc-barra");
    const techo = Math.max(margen, barra ? barra.getBoundingClientRect().bottom + 4 : margen);      // nunca debajo de la barra de arriba
    const abajo = window.innerHeight - margen - (r.bottom + 6), arriba = (r.top - 6) - techo;
    let y;
    if (alto <= abajo) y = r.bottom + 6;
    else if (alto <= arriba) y = r.top - 6 - alto;
    else {                                                   // no cabe entero en ningún lado: el más amplio, con su propia barra
        const cabe = Math.max(abajo, arriba, 120);
        m.style.maxHeight = cabe + "px"; m.style.overflowY = "auto";
        y = abajo >= arriba ? r.bottom + 6 : Math.max(techo, r.top - 6 - cabe);
    }
    m.style.top = y + "px";
    m.style.left = Math.max(margen, Math.min(r.right - ancho, window.innerWidth - ancho - margen)) + "px";
}
function cerrarMenusFila() { document.querySelectorAll(".cli-mas .xml-menu__lista").forEach(m => { m.hidden = true; }); }
window.addEventListener("scroll", function (e) { if (!(e.target.closest && e.target.closest(".xml-menu__lista"))) cerrarMenusFila(); }, true);
window.addEventListener("resize", cerrarMenusFila);
document.addEventListener("click", async e => {
    const est = e.target.closest("[data-estrella]");
    if (est) { e.stopPropagation(); alternarFavorita(est.dataset.estrella); return; }
    const mas = e.target.closest("[data-mas]");
    document.querySelectorAll(".cli-mas .xml-menu__lista").forEach(m => { if (!mas || m.parentNode !== mas.parentNode) m.hidden = true; });
    if (mas) { e.stopPropagation(); const m = mas.parentNode.querySelector(".xml-menu__lista"); m.hidden = !m.hidden; if (!m.hidden) colocarMenuFila(mas, m); return; }
    const acc = e.target.closest(".cli-mas [data-accion]");
    if (acc) {
        e.stopPropagation();
        const rfc = acc.dataset.rfc;
        if (acc.dataset.accion === "editar") abrirModalEditar(rfc);
        else if (acc.dataset.accion === "olvidar") olvidarEfirma(rfc);
        else if (acc.dataset.accion === "quitar") eliminarCliente(rfc);
        else if (acc.dataset.accion === "pasar") pasarAlDespacho(rfc);
        else if (acc.dataset.accion === "entregar") entregarEmpresa(rfc);
        else if (acc.dataset.accion === "borrar-todo") borrarTodo(rfc);
        else if (acc.dataset.accion === "trabajar") { try { await Fiscontable.elegirEmpresa(rfc); Fiscontable.toast("Trabajando con " + rfc + "."); } catch (x) { mostrarAlerta("error", x.message); } }
        return;
    }
    const acceso = e.target.closest("[data-ir-acceso]");
    if (acceso) { e.stopPropagation(); abrirAcceso(acceso.dataset.rfc, acceso.dataset.irAcceso); return; }
    const tarjeta = e.target.closest("[data-ficha]");
    if (tarjeta && !e.target.closest("a,button") && !soloLectura) abrirModalEditar(tarjeta.dataset.ficha);
});

function pintarHerramientas() {
    const caja = document.getElementById("cli-herramientas");
    caja.hidden = clientesCache.length === 0;
    document.getElementById("cli-filtros").innerHTML = FILTROS.map(([clave, texto, fn]) =>
        `<button type="button" class="cli-filtro${clave === filtroCli ? " cli-filtro--activo" : ""}" data-filtro="${clave}">${esc(texto)}<b>${clientesCache.filter(fn).length}</b></button>`).join("");
    document.querySelectorAll("[data-vista]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.vista === vistaCli)));
    const buscar = document.getElementById("cli-buscar");
    if (buscar.value !== busquedaCli) buscar.value = busquedaCli;
}

document.addEventListener("DOMContentLoaded", () => {
    document.getElementById("cli-filtros").addEventListener("click", e => {
        const b = e.target.closest("[data-filtro]"); if (!b) return;
        filtroCli = b.dataset.filtro; Fiscontable.url({ filtro: filtroCli || null }); renderizarClientes();
    });
    document.querySelector(".cli-vista").addEventListener("click", e => {
        const b = e.target.closest("[data-vista]"); if (!b) return;
        vistaCli = b.dataset.vista;
        try { localStorage.setItem("clientes:vista2", vistaCli); } catch (err) { /* sin almacenamiento */ }
        renderizarClientes();
    });
    // «Sacar de los que ves»: lleva a Constancia u Opinión, pestaña Masivo, con esos clientes ya marcados
    const varios = document.getElementById("cli-varios");
    varios.addEventListener("click", e => {
        e.stopPropagation();
        const lista = varios.querySelector(".xml-menu__lista");
        if (e.target.closest("[data-varios]")) {
            const con = clientesVisibles().filter(c => c.efirma_guardada), sin = clientesVisibles().length - con.length;
            document.getElementById("cli-varios-nota").textContent = con.length
                ? `${con.length} con e.firma guardada${sin ? ` (${sin} sin e.firma no entran)` : ""}.` : "Ninguno de los que ves tiene e.firma guardada.";
            varios.querySelectorAll("[data-varios-ir]").forEach(b => { b.disabled = !con.length; });
            lista.hidden = !lista.hidden;
            return;
        }
        const ir = e.target.closest("[data-varios-ir]"); if (!ir) return;
        const rfcs = clientesVisibles().filter(c => c.efirma_guardada).map(c => c.rfc);
        if (rfcs.length) location.href = `/herramientas/${ir.dataset.variosIr}/?modo=masivo&rfcs=${encodeURIComponent(rfcs.join(","))}`;
    });
    document.addEventListener("click", () => { varios.querySelector(".xml-menu__lista").hidden = true; });
    document.getElementById("cli-buscar").addEventListener("input", e => {
        busquedaCli = e.target.value; Fiscontable.url({ q: busquedaCli.trim() || null }); renderizarClientes();
    });
});

function filaLista(c) {
    const ob = obligacionesTexto(c);
    return `<tr data-ficha="${esc(c.rfc)}" tabindex="0">
        <td><span class="cli-celda-nombre">${estrella(c)}${avatar(c)}<span class="cli-nombre"><b title="${esc(c.alias)}">${esc(c.alias)}</b><small class="cli-rfc">${esc(c.rfc)}${c.tipo_sociedad ? " · " + esc(c.tipo_sociedad) : ""}</small></span></span></td>
        <td><span class="cli-inds">${indicadores(c)}</span></td>
        <td class="cli-obl">${esc(ob)}</td>
        <td class="cli-celda-mas">${!c.efirma_guardada && puedeGuardarEfirma && !soloLectura ? `<button type="button" class="ui-btn ui-btn--terciario ui-btn--28" data-rfc="${esc(c.rfc)}" data-fc-clic="abrirAccesosDeFila" data-fc-solo>Subir e.firma</button>` : ""}${menuAcciones(c)}</td></tr>`;
}

function renderizarClientes() {
    const contenedor = document.getElementById("lista-clientes");
    const estadoVacio = document.getElementById("estado-vacio");
    const sinRes = document.getElementById("cli-sin-resultados");

    pintarHerramientas();
    if (clientesCache.length === 0) {
        contenedor.innerHTML = "";
        sinRes.hidden = true;
        estadoVacio.classList.remove("hidden");
        return;
    }
    estadoVacio.classList.add("hidden");

    const visibles = clientesVisibles();
    sinRes.hidden = visibles.length > 0;
    if (!visibles.length) {
        const f = FILTROS.find(x => x[0] === filtroCli);
        sinRes.textContent = busquedaCli.trim() ? "Ninguna empresa coincide con la búsqueda." : `Ninguna empresa en «${f ? f[1] : ""}». ✓`;
    }
    if (vistaCli === "lista") {
        contenedor.className = "";
        contenedor.innerHTML = visibles.length ? `<table class="cli-tabla"><thead><tr><th>Empresa</th><th>Accesos y documentos</th><th>Obligaciones</th><th></th></tr></thead>
            <tbody>${visibles.map(filaLista).join("")}</tbody></table>` : "";
        pintarLogos(contenedor);
        return;
    }
    // Tarjetas compactas: sin botones; clic abre la ficha y las acciones van en ⋯
    contenedor.className = "cli-tarjetas";
    contenedor.innerHTML = visibles.map(c => `<div class="cli-tarjeta" data-ficha="${esc(c.rfc)}" tabindex="0">
        <div class="cli-tarjeta__cabeza">${avatar(c)}<span class="cli-nombre"><b title="${esc(c.alias)}">${esc(c.alias)}</b><small class="cli-rfc">${esc(c.rfc)}</small></span>${estrella(c)}${menuAcciones(c)}</div>
        <span class="cli-inds">${indicadores(c)}</span>
        ${obligacionesTexto(c) ? `<small class="cli-obl">${esc(obligacionesTexto(c))}</small>` : ""}
    </div>`).join("");
    pintarLogos(contenedor);
}

const RFC_VALIDO = /^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/;

async function crearCliente(e) {
    e.preventDefault();
    errorAlta("");
    const alias = document.getElementById("input-alias").value.trim();
    const datos = new FormData();
    let rfc = "";
    // Lo que se puede revisar aquí se revisa aquí: el aviso sale abajo y te lleva a la pestaña donde se arregla
    const aviso = (pestana, texto, campo) => { ponerFichaAlta(pestana); errorAlta(texto); if (campo) document.getElementById(campo).focus(); };
    const cer = document.getElementById("alta-cer").files[0];
    const conEfirma = !!cer;
    if (conEfirma) {
        const key = document.getElementById("alta-key").files[0];
        const password = document.getElementById("alta-password").value;
        if (!altaCer) return aviso("accesos", "Ese archivo no es un certificado (.cer) válido. Quítalo o elige el correcto.");
        if (altaCer.vencido) return aviso("accesos", "Esa e.firma ya venció. Quítala y regístrala solo con el RFC; sube la nueva cuando la renueven.");
        if (!key) return aviso("accesos", "Falta la clave privada (.key) de la e.firma.");
        if (!/\.key$/i.test(key.name)) return aviso("accesos", "La clave privada debe ser el archivo .key (elegiste " + key.name + ").");
        if (!password) return aviso("accesos", "Falta la contraseña de la e.firma.", "alta-password");
        rfc = altaCer.rfc;
        datos.append("cer", cer); datos.append("key", key); datos.append("password", password);
    } else {
        rfc = document.getElementById("input-rfc").value.trim().toUpperCase().replace(/[\s-]/g, "");
        if (!rfc) return aviso("general", "Escribe su RFC, o sube su e.firma en Accesos y se obtiene automáticamente.", "input-rfc");
        if (!RFC_VALIDO.test(rfc)) return aviso("general", "Ese RFC no tiene la forma correcta: 12 caracteres para empresas (ABC010101AB1) o 13 para personas físicas.", "input-rfc");
        datos.append("rfc", rfc);
    }
    if (!alias) return aviso("general", "Escribe el nombre de la empresa (como la quieres ver en el sistema).", "input-alias");
    if ((clientesCache || []).some(c => c.rfc === rfc)) return aviso("general", `Ya tienes registrada esa empresa (${rfc}).`);
    if (soloSolicitud()) {
        try { await mandarSolicitudAlta(rfc, alias); } catch (x) { aviso("general", x.message); }
        return;
    }
    const fac = datosFacturarAlta();
    if (fac.error) return aviso("facturar", fac.error, fac.campo);
    verAutorizaAlta();
    if (puedeGuardarEfirma && credencialesAlta() && autAlta && !autAlta.exigir()) return;      // la casilla dice qué falta
    datos.append("autorizo", autAlta ? autAlta.valor() : "false");
    datos.append("nombre", alias);
    datos.append("tipo_sociedad", document.getElementById("input-tipo").value);
    const ciec = (document.getElementById("alta-ciec") || {}).value || "";
    if (ciec.trim()) datos.append("ciec", ciec.trim());

    const boton = document.getElementById("btn-guardar-cliente");
    const originalTexto = boton.textContent;
    boton.disabled = true;
    boton.textContent = conEfirma ? "Revisando la e.firma…" : "Registrando…";

    try {
        const resp = await fetch(`${API_URL}/api/clientes/registrar`, { method: "POST", credentials: "include", body: datos });
        if (!resp.ok) {
            const msg = await interpretarError(resp);
            ponerFichaAlta(/e\.firma|\.key|\.cer|certificado|contraseña/i.test(msg) ? "accesos" : "general");
            errorAlta(msg);
            return;
        }
        const r = await resp.json();
        rfc = r.rfc;
        // Obligaciones marcadas en el alta
        let extra = "";
        if (conIsn && document.getElementById("nuevo-obl-isn").checked) {
            const r = await fetch(`${API_URL}/api/isn/obligacion`, {
                method: "PUT", credentials: "include", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ rfc, activa: true, zona: document.getElementById("nuevo-obl-zona").value, nombre: alias })
            });
            extra = r.ok ? " Con ISN Quintana Roo: llena sus datos o sube su último acuse desde su ficha."
                         : " No se pudo guardar la obligación de ISN: márcala desde su ficha.";
        }
        const est = conIsn ? Array.from(document.querySelectorAll("[data-nuevo-est]:checked")).map(c => c.dataset.nuevoEst) : [];
        let fallaron = 0;
        for (const k of est) {
            try {
                const re = await fetch(`${API_URL}/api/estatales/${k}/obligacion`, {
                    method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rfcs: [rfc], activa: true })
                });
                if (!re.ok) fallaron++;
            } catch (err) { fallaron++; }
        }
        if (est.length) extra += fallaron ? " No se pudieron guardar todas sus obligaciones estatales: márcalas desde su ficha."
                                          : " Con " + est.map(k => ESTATALES.find(x => x[0] === k)[2].toLowerCase()).join(", ") + ": sube su último acuse desde su ficha y se llenan sus datos.";
        if (fac.hay) extra += await guardarFacturarAlta(rfc, fac);
        cerrarModalNuevoCliente();
        const partes = [`${alias} quedó registrada (${rfc})`];
        if (r.efirma_guardada) partes.push("con su e.firma guardada");
        if (r.ciec_guardada) partes.push("y su contraseña del SAT");
        mostrarAlerta("success", partes.join(" ") + "." + (r.avisos && r.avisos.length ? " " + r.avisos.join(" ") : "") + extra);
        await cargarClientes();
        if (r.automatico && r.automatico.length) ofrecerDescargaAhora(rfc, alias, r.automatico);
        // Si no había empresa activa, la recién registrada queda como activa
        try { const p = await Fiscontable.perfil(); if (p && !p.empresa_activa) await Fiscontable.elegirEmpresa(rfc); } catch (err) { /* no pasa nada */ }
        // Se queda abierta su ficha para seguir configurándola (accesos, obligaciones, XML automáticos, facturación)
        abrirModalEditar(rfc, "general");
        // Con su e.firma guardada se trae su constancia del SAT de una vez (domicilio, régimen y obligaciones)
        const nuevo = clientesCache.find(x => x.rfc === rfc);
        if (nuevo && nuevo.efirma_guardada && !(nuevo.domicilio && nuevo.domicilio.calle)) descargarConstanciaSat(rfc);
    } catch (error) {
        mostrarAlerta("error", await interpretarError(null));
    } finally {
        boton.disabled = false;
        boton.textContent = originalTexto;
    }
}

/* Pestaña «Facturar» del alta: régimen, C.P., sello digital y manifiesto. Todo opcional; se guarda después de
   registrar la empresa con los mismos servicios que Facturar (que revisan el sello y el PDF). */
async function cargarFactCfg() {
    if (factCfg) return factCfg;
    const r = await fetch(`${API_URL}/api/facturacion/config`, { credentials: "include" });
    if (!r.ok) throw new Error(await Fiscontable.leerError(r));
    factCfg = await r.json();
    return factCfg;
}

async function llenarRegimenesAlta() {
    const sel = document.getElementById("alta-regimen");
    if (sel.options.length > 1) return;
    try {
        const reg = (await cargarFactCfg()).catalogos.regimenes;
        sel.innerHTML = '<option value="">Elige…</option>' + Object.keys(reg).map(k => `<option value="${esc(k)}">${esc(k + " · " + reg[k])}</option>`).join("");
    } catch (e) { /* sin catálogo: se llena en Facturar */ }
}

/* 24-nov-2026, el dueño («Luna Soft, que ya no sea necesario»): el manifiesto del PAC solo es obligatorio si el administrador
   prendió «Exigir el manifiesto del PAC para timbrar» (apagado de fábrica; lo manda /api/facturacion/config). Opcional: la caja
   va plegada con «Opcional: algunos PAC lo piden…» y se puede abrir para subirlo. Exigido: abierta y fija, como antes.
   Un servidor sin el dato: como antes (exigido). */
const MAN_OPCIONAL = "Opcional: algunos PAC lo piden. Hoy no es necesario para timbrar.";
function pintarCajaManifiesto(caja, exige, texto, como, textoExigido, plegar) {
    caja.classList.toggle("cli-man--exigido", exige);
    if (exige) caja.open = true;
    else if (plegar || caja.dataset.exigido === "1") caja.open = false;     // otra empresa, o se acaba de apagar: plegada
    caja.dataset.exigido = exige ? "1" : "0";
    texto.textContent = exige ? textoExigido : MAN_OPCIONAL;
    como.hidden = exige;                                          // exigido, el «cómo» ya va en la cabeza (como antes)
}
document.addEventListener("click", e => {                         // exigido no se pliega
    if (e.target.closest(".cli-man--exigido > .cli-man__cabeza")) e.preventDefault();
});

async function pintarManifiestoAlta() {
    let exige = false;
    try { exige = (await cargarFactCfg()).exigir_manifiesto !== false; } catch (e) { exige = false; }     // sin la configuración: plegada
    pintarCajaManifiesto(document.getElementById("alta-man-caja"), exige, document.getElementById("alta-man-texto"), document.getElementById("alta-man-como"),
        "Sin él no se puede timbrar. Se firma una vez con la e.firma de la empresa en Facturar › Configuración › Manifiesto («Firmar con ICA», el PAC de MultiFacturas). Si ya tienes el acuse en PDF, súbelo aquí.", true);
}

function datosFacturarAlta() {
    if (document.getElementById("alta-tab-facturar").hidden) return { hay: false };
    const v = id => document.getElementById(id);
    const d = { regimen: v("alta-regimen").value, cp: v("alta-cp").value.trim(), cer: v("alta-csd-cer").files[0],
                key: v("alta-csd-key").files[0], pass: v("alta-csd-pass").value, pdf: v("alta-man-pdf").files[0] };
    if (d.cp && !/^\d{5}$/.test(d.cp)) return { error: "El código postal son 5 dígitos (el de su constancia de situación fiscal).", campo: "alta-cp" };
    const algoDelSello = d.cer || d.key || d.pass;
    if (algoDelSello && (!d.cer || !d.key || !d.pass)) return { error: "Para el sello digital elige el .cer, el .key y escribe su contraseña (o déjalo vacío y súbelo después).", campo: d.pass ? null : "alta-csd-pass" };
    if (d.cer && !/\.cer$/i.test(d.cer.name)) return { error: "El certificado del sello debe ser un archivo .cer." };
    if (d.key && !/\.key$/i.test(d.key.name)) return { error: "La llave del sello debe ser un archivo .key." };
    d.hay = !!(d.regimen || d.cp || algoDelSello || d.pdf);
    return d;
}

async function guardarFacturarAlta(rfc, d) {
    const fallas = [], hecho = [];
    const pedir = async (ruta, opciones) => {
        const r = await fetch(`${API_URL}${ruta}`, Object.assign({ credentials: "include" }, opciones));
        if (!r.ok) throw new Error(await Fiscontable.leerError(r));
        return r.json();
    };
    const base = `/api/facturacion/emisores/${encodeURIComponent(rfc)}`;
    if (d.regimen || d.cp) {
        try { await pedir(base, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ regimen: d.regimen || null, cp: d.cp || null }) }); hecho.push("régimen y C.P."); }
        catch (e) { fallas.push("régimen y C.P.: " + e.message); }
    }
    if (d.cer) {
        const c = new FormData(); c.append("cer", d.cer); c.append("key", d.key); c.append("password", d.pass);
        c.append("autorizo", autAlta ? autAlta.valor() : "false");
        try { await pedir(base + "/csd", { method: "POST", body: c }); hecho.push("sello digital"); }
        catch (e) { fallas.push("sello digital: " + e.message); }
    }
    if (d.pdf) {
        const c = new FormData(); c.append("pac", "ica"); c.append("pdf", d.pdf);
        try { await pedir(`/api/facturacion/manifiesto/${encodeURIComponent(rfc)}`, { method: "POST", body: c }); hecho.push("manifiesto"); }
        catch (e) { fallas.push("manifiesto: " + e.message); }
    }
    factCfg = null;                              // que Facturar y la ficha vuelvan a leer cómo quedó
    return (hecho.length ? " Para facturar quedó guardado: " + hecho.join(", ") + "." : "") +
           (fallas.length ? " No se guardó — " + fallas.join(" · ") + " Corrígelo en su ficha → Accesos." : "");
}

/* Manifiesto en la ficha (Accesos) */
async function pintarManifiestoFicha(cliente, plegar = true) {
    const caja = document.getElementById("editar-man");
    caja.hidden = !conFacturar || !puedeGuardarEfirma;
    if (caja.hidden) return;
    if (plegar && !caja.classList.contains("cli-man--exigido")) caja.open = false;     // 24-nov-2026: cada ficha empieza plegada
    document.getElementById("man-pdf").value = "";
    document.getElementById("editar-mensaje-man").classList.add("hidden");
    const badge = document.getElementById("editar-estado-man");
    badge.textContent = "Revisando…";
    badge.className = "text-xs font-bold px-2 py-1 rounded-full flex-none bg-gray-100 text-gray-500";
    let m;
    try {
        const r = await fetch(`${API_URL}/api/facturacion/manifiesto/${encodeURIComponent(cliente.rfc)}`, { credentials: "include" });
        if (!r.ok) throw new Error(await Fiscontable.leerError(r));
        m = await r.json();
    } catch (e) { badge.textContent = ""; caja.open = true; mensajeMan(false, e.message); return; }
    if (rfcEnEdicion !== cliente.rfc) return;
    const g = (m.pacs[0] || {}).guardado, exige = m.exigir_manifiesto !== false;
    pintarCajaManifiesto(caja, exige, document.getElementById("man-ficha-texto"), document.getElementById("man-ficha-como"),
        "Sin él no se puede timbrar. Se firma una vez con la e.firma de la empresa en Facturar › Configuración › Manifiesto («Firmar con ICA»). Si ya tienes el acuse en PDF, súbelo aquí.", plegar);
    badge.textContent = g ? "Firmado" : exige ? "Falta" : "Opcional";
    badge.className = "text-xs font-bold px-2 py-1 rounded-full flex-none " + (g ? "bg-violet-100 text-violet-700" : exige ? "bg-amber-100 text-amber-800" : "bg-gray-100 text-gray-600");
    const t = document.getElementById("man-guardado-texto");
    t.classList.toggle("hidden", !g);
    t.textContent = g ? "✓ " + [g.folio, g.firmado_en ? "firmado el " + fechaCorta(g.firmado_en) : "", g.revision && g.revision.nombre ? "por " + g.revision.nombre : "",
        !g.hay_pdf && g.revision && g.revision.acuse_pendiente ? "acuse pendiente (pídelo en Facturar › Configuración › Manifiesto)" : ""].filter(Boolean).join(" · ") : "";
    document.getElementById("man-etiqueta").textContent = g ? "Reemplazar con otro PDF" : "Acuse del manifiesto de ICA (PDF)";
}

function mensajeMan(ok, texto) {
    const p = document.getElementById("editar-mensaje-man");
    p.textContent = texto; p.className = "text-xs mt-2 font-semibold " + (ok ? "text-emerald-700" : "text-red-600");
}

async function subirManifiestoFicha() {
    const rfc = rfcEnEdicion, pdf = document.getElementById("man-pdf").files[0];
    if (!rfc) return;
    if (!pdf) { mensajeMan(false, "Elige el PDF del acuse del manifiesto de ICA."); return; }
    const b = document.getElementById("btn-subir-man");
    b.disabled = true; b.textContent = "Revisando…";
    try {
        const c = new FormData(); c.append("pac", "ica"); c.append("pdf", pdf);
        const r = await fetch(`${API_URL}/api/facturacion/manifiesto/${encodeURIComponent(rfc)}`, { method: "POST", credentials: "include", body: c });
        if (!r.ok) throw new Error(await Fiscontable.leerError(r));
        const d = await r.json();
        factCfg = null;
        await pintarManifiestoFicha(clientesCache.find(c => c.rfc === rfc) || { rfc }, false);
        mensajeMan(true, "✓ Manifiesto revisado y guardado" + (d.revision && d.revision.folio ? " (" + d.revision.folio + ")" : "") + (d.exigir_manifiesto !== false ? ". Ya puede timbrar." : "."));
    } catch (e) { mensajeMan(false, e.message); }
    b.disabled = false; b.textContent = "Subir y revisar";
}

let rfcEnEdicion = null;

/* ---------------------------------------------------------------- ficha del cliente (pestañas)
   Datos generales · Accesos (e.firma y contraseña del SAT) · Obligaciones. ?editar=RFC&ficha=accesos abre directo. */
let fichaActual = "general";
const FICHAS = ["general", "accesos", "avisos", "receptores", "xml", "obligaciones"];
function ponerFicha(nombre) {
    ocultarContrasenas("modal-editar-cliente");
    if (FICHAS.indexOf(nombre) === -1) nombre = "general";
    if (nombre === "obligaciones" && document.getElementById("tab-obligaciones").hidden) nombre = "general";
    if (nombre === "xml" && document.getElementById("tab-xml").hidden) nombre = "general";
    if (nombre === "receptores" && document.getElementById("tab-receptores").hidden) nombre = "general";
    fichaActual = nombre;
    document.querySelectorAll(".ficha-tabs [data-ficha]").forEach(b => {
        const si = b.dataset.ficha === nombre;
        b.setAttribute("aria-selected", String(si)); b.tabIndex = si ? 0 : -1;
    });
    document.querySelectorAll("#modal-editar-cliente [data-panel]").forEach(p => { p.hidden = p.dataset.panel !== nombre; });
    if (nombre === "avisos" && rfcEnEdicion) {
        if (avisosFicha.rfc === rfcEnEdicion && avisosFicha.datos) pintarAvisosFicha(avisosFicha.datos);
        else cargarAvisosFicha(rfcEnEdicion);
    }
}

/* ---------------------------------------------------------------- pestaña «Avisos» (25-nov-2026, paquete avi)
   Todo lo de esta empresa, lo urgente arriba, con las mismas reglas de la campana e Inicio (core/avisos_reglas.py en el
   servidor) y solo si la persona tiene la empresa en el espacio en que está. Lo demás va por grupo (Buzón, CFDI…), 20 a la
   vez: nada de una lista infinita. 25-nov-2026 (el dueño): este es el ÚNICO lugar de los avisos de una empresa; los chips de Inicio
   y «Una empresa…» de la campana traen aquí. */
let avisosFicha = { rfc: null, datos: null, grupo: "", mas: 20, elegidos: new Set(), atendiendo: false };
async function cargarAvisosFicha(rfc, soloPunto) {
    const caja = document.getElementById("ficha-avisos");
    if (!soloPunto) caja.innerHTML = '<span class="ui-skel" style="width:70%"></span>';
    try {
        const r = await fetch(`${API_URL}/api/actividad/empresa?rfc=${encodeURIComponent(rfc)}`, { credentials: "include" });
        if (!r.ok) throw new Error(await interpretarError(r));
        const d = await r.json();
        if (rfcEnEdicion !== rfc) return;
        avisosFicha = { rfc, datos: d, grupo: avisosFicha.rfc === rfc ? avisosFicha.grupo : "", mas: 20, elegidos: new Set() };
        document.getElementById("ficha-aviso-avisos").hidden = !d.urgentes.length;
        if (!soloPunto || fichaActual === "avisos") pintarAvisosFicha(d);
    } catch (e) {
        if (!soloPunto) caja.innerHTML = `<div class="ui-falla"><b>No se pudieron leer sus avisos</b><span>${esc(e.message)}</span></div>`;
    }
}
function haceFicha(iso) {
    const f = new Date(String(iso).length <= 19 ? iso + "Z" : iso);
    return f.toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" }) + " · " + f.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" });
}
function pintarAvisosFicha(d) {
    const caja = document.getElementById("ficha-avisos");
    const nombres = Object.fromEntries(d.grupos.map(g => [g.clave, g.nombre]));
    const cuenta = {};
    d.avisos.forEach(a => { cuenta[a.grupo] = (cuenta[a.grupo] || 0) + 1; });
    const lista = d.avisos.filter(a => !avisosFicha.grupo || a.grupo === avisosFicha.grupo);
    const enlace = (x, dentro, clase) => x.enlace && x.enlace.charAt(0) === "/" ? `<a${clase ? ` class="${clase}"` : ""} href="${esc(x.enlace)}">${dentro}</a>`
        : `<div${clase ? ` class="${clase}"` : ""}>${dentro}</div>`;
    // 26-nov-2026 (el dueño, tercera vuelta: «lo del botón y el check le quitó mucho espacio… solo un botón y que yo seleccione»):
    // como en la campana, los renglones van sin casilla ni botón; arriba, junto al contador, «Atender…» entra al modo de selección
    // (casilla en los que se pueden dar por atendidos; el encabezado cambia a «Ya los atendí (n)» · «Todos» · «Cancelar»). Un solo
    // PIN para el grupo si alguno lo pide. También los proveedores o clientes en listas del SAT (su llave es «listas:EMPRESA:RFC»)
    // y, desde el 2-dic-2026, los XML que el SAT no encuentra («noencontrado:EMPRESA:huella»).
    const atendibles = atendiblesFicha();
    const modo = avisosFicha.atendiendo && atendibles.length > 0;
    if (!modo) avisosFicha.atendiendo = false;
    caja.innerHTML =
        (d.urgentes.length ? `<section class="cli-av-urgente" aria-label="Requiere atención">` +
            (modo ? `<p class="cli-av-urgente__titulo cli-av-urgente__titulo--elegir" id="ficha-av-acciones">${htmlAccionesFicha(atendibles)}</p>`
                : `<p class="cli-av-urgente__titulo"><span>Requiere atención · ${d.urgentes.length}</span>` +
                  (atendibles.length ? `<button type="button" class="cli-av-texto" data-av-atendiendo="1" title="Elegir los que ya atendiste: se quitan de aquí para todo el despacho">Atender…</button>` : "") + `</p>`) +
            d.urgentes.map(x => {
                const titulo = String(x.titulo).replace(" · " + (x.alias || d.alias), "");
                const dentro = `<b>${esc(titulo)}</b>${x.detalle ? `<span>${esc(x.detalle)}</span>` : ""}`;
                // 25-nov-2026 (el dueño, avi-2): lo urgente que es un hecho se queda hasta que se resuelve o alguien lo da por atendido
                const llave = llaveFicha(x);
                if (!(modo && llave)) return enlace(x, dentro);
                return `<label class="cli-av-urg-caja cli-av-urg-caja--elegir"><input type="checkbox" data-av-elegir="${esc(llave)}"` +
                    `${avisosFicha.elegidos.has(llave) ? " checked" : ""}><div>${dentro}</div></label>`;
            }).join("") + "</section>"
            : `<p class="cli-av-tranquilo">Nada requiere atención en esta empresa.</p>`) +
        `<div class="cli-av-cabeza"><div class="cli-av-grupos" role="group" aria-label="Grupo de avisos">` +
            `<button type="button" data-av-grupo="" aria-pressed="${!avisosFicha.grupo}">Todos · ${d.avisos.length}</button>` +
            d.grupos.map(g => `<button type="button" data-av-grupo="${esc(g.clave)}" aria-pressed="${avisosFicha.grupo === g.clave}"${cuenta[g.clave] ? "" : " disabled"}>` +
                `${esc(g.nombre)}${cuenta[g.clave] ? " · " + cuenta[g.clave] : ""}</button>`).join("") +
        `</div></div>` +
        (lista.length ? `<div class="cli-av-lista">` + lista.slice(0, avisosFicha.mas).map(a => enlace(a,
            ((a.urgente && !a.leida) || a.por_atender ? "<em>Requiere atención</em>" : "") + `<b>${esc(a.titulo)}</b>` +
            (a.detalle ? `<span>${esc(a.detalle).replace(/\n/g, "<br>")}</span>` : "") +
            (a.motivo && !a.urgente ? `<span>${esc(a.motivo)}</span>` : "") +
            (a.atendido ? `<span class="cli-av-atendido">Lo atendió ${esc(a.atendido.por)} · ${esc(haceFicha(a.atendido.en))}</span>` : "") +
            `<small>${esc(nombres[a.grupo] || "")} · ${esc(haceFicha(a.creada))}</small>`, (a.urgente && !a.leida) || a.por_atender ? "cli-av--urgente" : "")).join("") + "</div>" +
            (lista.length > avisosFicha.mas ? `<button type="button" class="ui-btn ui-btn--secundario ui-btn--32 cli-av-mas" data-av-mas>Ver ${Math.min(20, lista.length - avisosFicha.mas)} más</button>` : "")
            : `<p class="cli-av-tranquilo">Sin avisos${avisosFicha.grupo ? " de " + esc(nombres[avisosFicha.grupo]) : ""} de esta empresa.</p>`);
}
function llaveFicha(x) { return x && x.atender ? (x.aviso_id ? String(x.aviso_id) : String(x.atender.clave || "")) : ""; }
function htmlAccionesFicha(atendibles) {
    const elegidos = atendibles.filter(x => avisosFicha.elegidos.has(llaveFicha(x)));
    return `<button type="button" class="ui-btn ui-btn--primario ui-btn--28" data-av-atender-varios${elegidos.length ? "" : " disabled"}>Ya los atendí (${elegidos.length})</button>` +
        `<button type="button" class="cli-av-texto" data-av-elegir-todos>${elegidos.length === atendibles.length ? "Ninguno" : "Todos"}</button>` +
        `<button type="button" class="cli-av-texto cli-av-texto--fin" data-av-atendiendo="0">Cancelar</button>`;
}
function atendiblesFicha() {
    return Fiscontable.atenderAvisos ? ((avisosFicha.datos || {}).urgentes || []).filter(x => !!llaveFicha(x)) : [];
}
document.addEventListener("change", (e) => {
    const c = e.target.closest && e.target.closest("#ficha-avisos [data-av-elegir]");
    if (!c) return;
    const id = c.dataset.avElegir;
    if (c.checked) avisosFicha.elegidos.add(id); else avisosFicha.elegidos.delete(id);
    const pie = document.getElementById("ficha-av-acciones");
    if (pie) pie.innerHTML = htmlAccionesFicha(atendiblesFicha());
});
// «Ya los atendí (n)» desde la ficha, con los elegidos: lo mismo que en la campana (Fiscontable.atenderAvisos; un solo PIN si
// alguno es de un mes cerrado o declarado)
async function atenderVariosFicha(b) {
    const cuales = atendiblesFicha().filter(x => avisosFicha.elegidos.has(llaveFicha(x)));
    if (!cuales.length) return;
    b.disabled = true;
    try {
        const r = await Fiscontable.atenderAvisos(cuales.map(llaveFicha), { pin: cuales.some(x => x.atender.pin),
            titulos: cuales.map(x => String(x.titulo).replace(" · " + (x.alias || avisosFicha.datos.alias), "")) });
        if (!r) { b.disabled = false; return; }
        Fiscontable.toast(cuales.length === 1 ? "Atendido: ya no sale en «Requiere atención»." : "Atendidos: ya no salen en «Requiere atención».", document.getElementById("ficha-avisos"));
    } catch (err) { Fiscontable.aviso(err.message); }            // (26-nov) un error no va en el aviso verde
    cargarAvisosFicha(avisosFicha.rfc);                     // (todo o nada) si uno ya no estaba, se vuelve a leer
}
document.addEventListener("click", (e) => {
    const caja = document.getElementById("ficha-avisos");
    if (!caja || !caja.contains(e.target) || !avisosFicha.datos) return;
    const modoAt = e.target.closest("[data-av-atendiendo]");
    if (modoAt) {                                           // «Atender…» / «Cancelar»: entra o sale del modo de selección
        avisosFicha.atendiendo = modoAt.dataset.avAtendiendo === "1"; avisosFicha.elegidos.clear();
        pintarAvisosFicha(avisosFicha.datos);
        return;
    }
    if (e.target.closest(".cli-av-urg-caja--elegir")) return;          // el renglón marca su casilla (no abre el aviso)
    const varios = e.target.closest("[data-av-atender-varios]");
    if (varios && !varios.disabled) { e.preventDefault(); atenderVariosFicha(varios); return; }
    if (e.target.closest("[data-av-elegir-todos]")) {
        const todos = atendiblesFicha(), ya = todos.every(x => avisosFicha.elegidos.has(llaveFicha(x)));
        avisosFicha.elegidos.clear();
        if (!ya) todos.forEach(x => avisosFicha.elegidos.add(llaveFicha(x)));
        pintarAvisosFicha(avisosFicha.datos);
        return;
    }
    const g = e.target.closest("[data-av-grupo]");
    if (g) { avisosFicha.grupo = g.dataset.avGrupo; avisosFicha.mas = 20; pintarAvisosFicha(avisosFicha.datos); return; }
    if (e.target.closest("[data-av-mas]")) { avisosFicha.mas += 20; pintarAvisosFicha(avisosFicha.datos); }
});

function pintarEfirmaFicha(cliente, conservarMensaje) {
    const badge = document.getElementById("editar-estado-efirma");
    const guardada = !!cliente.efirma_guardada;
    badge.textContent = !puedeGuardarEfirma ? "No disponible en la prueba" : guardada ? "Guardada" : "No guardada";
    badge.className = "text-xs font-bold px-2 py-1 rounded-full flex-none " + (guardada ? "bg-violet-100 text-violet-700" : "bg-gray-100 text-gray-500");
    // Guardada: solo su estado y «Reemplazar»; el formulario aparece al pedirlo
    const cuando = cliente.efirma_guardada_en ? new Date(cliente.efirma_guardada_en + "Z").toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" }) : "";
    document.getElementById("efirma-guardada").hidden = !guardada || !puedeGuardarEfirma;
    document.getElementById("efirma-guardada-texto").textContent = "✓ Lista para los trámites" + (cuando ? " · guardada el " + cuando : "");
    pintarBloqueoEfirma(cliente);
    document.getElementById("editar-efirma-form").classList.toggle("hidden", guardada || !puedeGuardarEfirma);
    document.getElementById("btn-olvidar-efirma").classList.toggle("hidden", !guardada);
    document.getElementById("btn-guardar-efirma").textContent = guardada ? "Guardar la nueva e.firma" : "Guardar e.firma";
    if (!conservarMensaje) { ocultarMensajeEfirma(); document.getElementById("editar-efirma-ok").hidden = true; }
}

/* e.firma revocada según el SAT (core/efirma_bloqueo.py en el servidor): no se usa en ningún trámite hasta que suban otra
   o «Volver a comprobar» (una vez por hora, con confirmación) encuentre que el SAT sí la acepta. */
function serviciosDetenidos(cliente) {
    const d = cliente && cliente.efirma_detenida;
    return (d && Array.isArray(d.servicios) ? d.servicios : []).filter(Boolean);
}

function pintarBloqueoEfirma(cliente) {
    const caja = document.getElementById("efirma-bloqueo"), b = cliente.efirma_bloqueo, d = !b && cliente.efirma_detenida;
    caja.hidden = !(b || d) || !cliente.efirma_guardada;
    document.getElementById("efirma-bloqueo-msg").hidden = true;
    if (caja.hidden) return;
    document.getElementById("efirma-bloqueo-listo").hidden = true;
    const badge = document.getElementById("editar-estado-efirma");
    badge.className = "text-xs font-bold px-2 py-1 rounded-full flex-none efirma-bloqueo__badge";
    const btn = document.getElementById("btn-comprobar-efirma"), intentar = document.getElementById("btn-intentar-efirma");
    if (d) {
        /* 18-dic-2026: el SAT volvió a rechazar el acceso después de la pausa de 24 h (core/efirma_bloqueo en el servidor): lo
           automático no la usa hasta que suban la nueva o «Intentar de nuevo» (un solo intento, con confirmación) entre. */
        const soloServicio = serviciosDetenidos(cliente).length > 0;
        badge.textContent = soloServicio ? "Un trámite detenido" : "Detenida";
        document.getElementById("efirma-guardada-texto").textContent = soloServicio
            ? "Solo ese trámite automático está detenido; lo demás sigue."
            : "Lo automático no la usa hasta que subas la nueva o el SAT la acepte.";
        document.getElementById("efirma-bloqueo-texto").textContent = d.mensaje;
        btn.hidden = true;
        intentar.hidden = soloLectura;
        intentar.disabled = false;
        document.getElementById("efirma-bloqueo-cuando").textContent = "";
        return;
    }
    intentar.hidden = true;
    badge.textContent = "Revocada según el SAT";
    document.getElementById("efirma-guardada-texto").textContent = "No se usa en ningún trámite hasta que subas la nueva.";
    document.getElementById("efirma-bloqueo-texto").textContent = b.mensaje;
    btn.hidden = soloLectura;
    btn.disabled = !b.puede_comprobar;
    btn.title = b.puede_comprobar ? "Pregunta otra vez al SAT por esta e.firma" : b.cuando;
    document.getElementById("efirma-bloqueo-cuando").textContent = b.puede_comprobar ? "" : b.cuando;
}

function mensajeBloqueo(tipo, texto) {
    const p = document.getElementById(tipo === "ok" ? "efirma-bloqueo-listo" : "efirma-bloqueo-msg");
    if (tipo === "ok") document.getElementById("efirma-bloqueo-msg").hidden = true;
    p.textContent = texto;
    p.hidden = false;
}

async function comprobarEfirma() {
    const rfc = rfcEnEdicion, btn = document.getElementById("btn-comprobar-efirma");
    const si = await Fiscontable.confirmar({
        titulo: "¿Volver a comprobar esta e.firma?",
        texto: "Le preguntaremos otra vez al SAT por las tres vías (validación de certificados, Web Service y portal). Si alguna la acepta, se quita el bloqueo y se vuelve a usar en todos los trámites. Solo se puede una vez por hora y tarda hasta un minuto.",
        si: "Sí, volver a comprobar" });
    if (!si) return;
    btn.disabled = true;
    const texto = btn.textContent;
    btn.textContent = "Preguntando al SAT…";
    try {
        const resp = await fetch(`${API_URL}/api/clientes/${encodeURIComponent(rfc)}/efirma/comprobar`, { method: "POST", credentials: "include" });
        if (!resp.ok) throw new Error(await interpretarError(resp));
        const r = await resp.json();
        await cargarClientes();
        const c = clientesCache.find(x => x.rfc === rfc);
        if (c && rfcEnEdicion === rfc) { pintarEfirmaFicha(c, true); pintarResumenFicha(c); }
        mensajeBloqueo(r.quitado ? "ok" : "error", r.mensaje);
    } catch (e) {
        mensajeBloqueo("error", e.message);
        btn.disabled = false;
    } finally {
        btn.textContent = texto;
    }
}

async function intentarEfirma() {
    const rfc = rfcEnEdicion, btn = document.getElementById("btn-intentar-efirma");
    const soloServicio = serviciosDetenidos(clientesCache.find(x => x.rfc === rfc)).length > 0;
    const si = await Fiscontable.confirmar({
        titulo: "¿Intentar de nuevo con esta e.firma?",
        texto: soloServicio
            ? "Esta madrugada se hace un solo intento de ese trámite. Si el SAT lo vuelve a rechazar, sigue detenido y se prueba otra vez en una semana."
            : "Se hace un solo intento al SAT ahora. Si entra, todo lo automático de esta empresa se reanuda. Si el SAT la vuelve a rechazar, sigue detenida (y hay que esperar 30 minutos para otro intento).",
        si: "Sí, intentar de nuevo" });
    if (!si) return;
    btn.disabled = true;
    const texto = btn.textContent;
    btn.textContent = "Preguntando al SAT…";
    try {
        const resp = await fetch(`${API_URL}/api/clientes/${encodeURIComponent(rfc)}/efirma/intentar`, { method: "POST", credentials: "include" });
        // (409 = el SAT la volvió a rechazar: aquí no es «ya tienes ese RFC»; el servidor dice qué pasó)
        if (!resp.ok) throw new Error(await Fiscontable.leerError(resp));
        const r = await resp.json();
        await cargarClientes();
        const c = clientesCache.find(x => x.rfc === rfc);
        if (c && rfcEnEdicion === rfc) { pintarEfirmaFicha(c, true); pintarResumenFicha(c); }
        mensajeBloqueo("ok", r.mensaje);
    } catch (e) {
        mensajeBloqueo("error", e.message);
        btn.disabled = false;
    } finally {
        btn.textContent = texto;
    }
}

function pintarResumenFicha(cliente) {
    const r = encodeURIComponent(cliente.rfc);
    const chip = (ok, si, no, accion) => `<button type="button" class="ficha-chip ${ok ? "ficha-chip--ok" : "ficha-chip--falta"}" ${accion}>${ok ? "✓ " + si : no}</button>`;
    document.getElementById("editar-resumen").innerHTML =
        (cliente.efirma_bloqueo ? `<button type="button" class="ficha-chip ficha-chip--mal" data-ir-ficha="accesos">e.firma revocada</button>`
            : cliente.efirma_detenida ? `<button type="button" class="ficha-chip ficha-chip--mal" data-ir-ficha="accesos">${serviciosDetenidos(cliente).length ? "Trámite detenido" : "e.firma detenida"}</button>`
            : chip(cliente.efirma_guardada, "e.firma", "Falta su e.firma", 'data-ir-ficha="accesos" data-enfocar="efirma"')) +
        chip(cliente.ciec_guardada, "Contraseña SAT", "Sin contraseña SAT", 'data-ir-ficha="accesos" data-enfocar="ciec"') +
        chip(!!(cliente.domicilio && cliente.domicilio.calle), "Domicilio fiscal", "Falta domicilio fiscal", 'data-ir-ficha="general"') +
        chip(tieneDoc(cliente, "csf"), "Constancia del mes", "Sin constancia del mes", `data-ir-pagina="/herramientas/constancias/?rfc=${r}"`) +
        chip(tieneDoc(cliente, "opinion"), "Opinión del mes", "Sin opinión del mes", `data-ir-pagina="/herramientas/opinion/?rfc=${r}"`);
    document.getElementById("ficha-aviso-accesos").hidden = !!cliente.efirma_guardada || !puedeGuardarEfirma;
}


/* Sucursales (lugares de expedición): C.P. desde los que factura. La predeterminada (★) es la que propone Facturar. */
let sucDatos = null;
async function sucApi(ruta, metodo) {
    const r = await fetch(`${API_URL}/api/clientes/${encodeURIComponent(rfcEnEdicion)}/sucursales${ruta || ""}`, { method: metodo || "GET", credentials: "include",
        headers: { "Content-Type": "application/json" }, body: metodo === "PUT" ? JSON.stringify(sucApi.cuerpo) : undefined });
    if (!r.ok) throw new Error(await Fiscontable.leerError(r));
    return r.json();
}
function sucMensaje(texto, mal) {
    const m = document.getElementById("suc-msj");
    m.hidden = !texto; m.textContent = texto || ""; m.className = "text-xs " + (mal ? "text-red-600 font-semibold" : "text-slate-500");
}
function pintarSucursales(d) {
    sucDatos = d;
    const pred = d.predeterminado, fila = (cp, nombre, esFiscal) =>
        `<li class="suc-fila"><button type="button" class="suc-estrella${pred === cp ? " suc-estrella--si" : ""}" data-suc-pred="${esFiscal ? "fiscal" : esc(cp)}" title="${pred === cp ? "Predeterminada" : "Usar como predeterminada"}" aria-pressed="${pred === cp}">★</button>` +
        `<b>${esc(cp)}</b><span>${esc(nombre)}</span>` + (esFiscal ? "" : `<button type="button" class="suc-quitar" data-suc-quitar="${esc(cp)}" aria-label="Quitar">✕</button>`) + "</li>";
    document.getElementById("suc-lista").innerHTML =
        (d.cp_fiscal ? fila(d.cp_fiscal, "Domicilio fiscal", true) : '<li class="suc-fila"><span>Sin C.P. fiscal: se toma de su constancia.</span></li>') +
        d.sucursales.filter(x => x.cp !== d.cp_fiscal).map(x => fila(x.cp, x.nombre || "Sucursal", false)).join("");
}
async function cargarSucursales(rfc) {
    document.getElementById("suc-propuestas").hidden = true; sucMensaje("");
    document.getElementById("suc-lista").innerHTML = "";
    try { const d = await sucApi(); if (rfcEnEdicion === rfc) pintarSucursales(d); } catch (e) { sucMensaje(e.message, true); }
}
async function agregarSucursal(cp, nombre) {
    sucApi.cuerpo = { cp, nombre };
    pintarSucursales(await sucApi("", "PUT"));
}
document.addEventListener("DOMContentLoaded", () => {
    const form = document.getElementById("suc-form"); if (!form) return;
    form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const cp = document.getElementById("suc-cp").value.trim(), nombre = document.getElementById("suc-nombre").value.trim();
        if (!/^\d{5}$/.test(cp)) return sucMensaje("El código postal debe tener 5 dígitos.", true);
        try { await agregarSucursal(cp, nombre); form.reset(); sucMensaje(""); } catch (x) { sucMensaje(x.message, true); }
    });
    document.getElementById("suc-lista").addEventListener("click", async (e) => {
        const p = e.target.closest("[data-suc-pred]"), q = e.target.closest("[data-suc-quitar]");
        try {
            if (p) pintarSucursales(await sucApi("/" + encodeURIComponent(p.dataset.sucPred) + "/predeterminada", "POST"));
            if (q) pintarSucursales(await sucApi("/" + encodeURIComponent(q.dataset.sucQuitar), "DELETE"));
        } catch (x) { sucMensaje(x.message, true); }
    });
    document.getElementById("suc-xml").addEventListener("click", async () => {
        const caja = document.getElementById("suc-propuestas");
        sucMensaje("Leyendo sus XML emitidos…");
        try {
            const d = await sucApi("/desde-xml");
            const nuevas = d.lugares.filter(x => !x.registrada && !x.fiscal);
            sucMensaje(d.lugares.length ? "" : `Sin XML emitidos en ${d.anio}.`);
            caja.hidden = !nuevas.length;
            caja.innerHTML = nuevas.length ? nuevas.map(x => `<button type="button" class="suc-propuesta" data-suc-cp="${esc(x.cp)}">+ ${esc(x.cp)} <small>${x.xml.toLocaleString("es-MX")} XML</small></button>`).join("") : "";
            if (d.lugares.length && !nuevas.length) sucMensaje(`Los C.P. de sus XML de ${d.anio} ya están registrados.`);
        } catch (x) { sucMensaje(x.message, true); }
    });
    document.getElementById("suc-propuestas").addEventListener("click", async (e) => {
        const b = e.target.closest("[data-suc-cp]"); if (!b) return;
        try { await agregarSucursal(b.dataset.sucCp, ""); b.remove(); if (!document.querySelector("#suc-propuestas [data-suc-cp]")) document.getElementById("suc-propuestas").hidden = true; }
        catch (x) { sucMensaje(x.message, true); }
    });
});

/* Domicilio fiscal y régimen: salen de su constancia de situación fiscal (cada vez que se sube o se descarga una) */
function pintarDatosFiscales(cliente) {
    const dom = cliente.domicilio, regs = cliente.regimenes || [];
    document.getElementById("editar-dato-regimen").textContent = regs.length ? regs.join(", ") : "—";
    const caja = document.getElementById("editar-dato-domicilio");
    if (dom && (dom.calle || dom.colonia || dom.municipio)) {
        const linea1 = [dom.calle, dom.num_ext && "No. " + dom.num_ext, dom.num_int && "Int. " + dom.num_int].filter(Boolean).join(" ");
        const linea2 = [dom.colonia && "Col. " + dom.colonia, dom.localidad && dom.localidad !== dom.municipio ? dom.localidad : ""].filter(Boolean).join(", ");
        const linea3 = [dom.municipio, dom.estado, dom.cp && "C.P. " + dom.cp].filter(Boolean).join(", ");
        caja.textContent = [linea1, linea2, linea3].filter(Boolean).join("\n");
        caja.style.whiteSpace = "pre-line";
    } else {
        caja.style.whiteSpace = "";
        if (domicilioEnCurso[cliente.rfc]) { caja.innerHTML = '<span class="dom-cargando"><i></i>Obteniendo su constancia del SAT…</span>'; return; }
        caja.innerHTML = '<span class="dom-falta">Pendiente</span>' +
            (cliente.efirma_guardada && puedeGuardarEfirma ? '<button type="button" class="dom-accion" data-dom="sat">Descargar del SAT</button>'
                : !soloLectura ? '<button type="button" class="dom-accion" data-dom="sat-una">Descargar del SAT</button>' : "") +
            '<label class="dom-accion">Subir constancia<input type="file" accept="application/pdf,.pdf" data-dom="pdf" hidden></label>';
        // Si ya tiene una constancia guardada, se lee sola (sin ir al SAT)
        const conCsf = (cliente.documentos || []).some(d => d.tipo === "csf");
        if (conCsf && !domicilioLeido[cliente.rfc]) { domicilioLeido[cliente.rfc] = true; leerDomicilio(cliente.rfc, null); }
    }
}

/* Domicilio fiscal: de la constancia guardada, de un PDF que se suba o descargándola del SAT con su e.firma guardada.
   Todo sin salir de la ficha: mientras tanto, «Obteniendo su constancia del SAT…». */
const domicilioEnCurso = {}, domicilioLeido = {};
async function refrescarFiscales(rfc) {
    await cargarClientes();
    const c = clientesCache.find(x => x.rfc === rfc);
    if (c && rfcEnEdicion === rfc) { pintarDatosFiscales(c); pintarResumenFicha(c); pintarObligaciones(c); if (typeof cargarSucursales === "function") cargarSucursales(rfc); }
    return c;
}
function avisoDomicilio(rfc, texto) {
    if (rfcEnEdicion !== rfc) return;
    const caja = document.getElementById("editar-dato-domicilio");
    caja.insertAdjacentHTML("beforeend", '<small class="dom-error">' + esc(texto) + "</small>");
}
async function leerDomicilio(rfc, archivo) {
    const fd = new FormData(); if (archivo) fd.append("archivo", archivo);
    const r = await fetch(`${API_URL}/api/clientes/${encodeURIComponent(rfc)}/obligaciones-fed`, { method: "POST", credentials: "include", body: fd });
    if (!r.ok) throw new Error(await Fiscontable.leerError(r));
    return refrescarFiscales(rfc);
}
async function descargarConstanciaSat(rfc, unaVez) {
    if (domicilioEnCurso[rfc]) return;
    domicilioEnCurso[rfc] = true;
    const c0 = clientesCache.find(x => x.rfc === rfc); if (c0 && rfcEnEdicion === rfc) pintarDatosFiscales(c0);
    try {
        // unaVez: e.firma adjunta solo para esta consulta (la demo no guarda e.firmas); si no, la guardada
        const r = unaVez ? await fetch(`${API_URL}/api/opinion/iniciar`, { method: "POST", credentials: "include", body: unaVez })
            : await fetch(`${API_URL}/api/clientes/${encodeURIComponent(rfc)}/generar-constancia`, { method: "POST", credentials: "include" });
        if (r.status === 409) { delete domicilioEnCurso[rfc]; await leerDomicilio(rfc, null); return; }   // ya tenía una reciente
        if (!r.ok) throw new Error(await Fiscontable.leerError(r));
        const { job_id } = await r.json();
        for (let i = 0; i < 120; i++) {                       // hasta 6 minutos
            await new Promise(ok => setTimeout(ok, 3000));
            const t = await (await fetch(`${API_URL}/api/trabajos/${encodeURIComponent(job_id)}`, { credentials: "include" })).json();
            if (t.estado === "procesando") continue;
            delete domicilioEnCurso[rfc];
            if (t.estado !== "completado") throw new Error(t.mensaje_error || "El SAT no entregó la constancia.");
            Fiscontable.refrescarDescargas();
            await refrescarFiscales(rfc);
            return;
        }
        throw new Error("El SAT tarda más de lo normal: la constancia quedará en Mis descargas.");
    } catch (e) {
        delete domicilioEnCurso[rfc];
        const c = clientesCache.find(x => x.rfc === rfc); if (c && rfcEnEdicion === rfc) pintarDatosFiscales(c);
        avisoDomicilio(rfc, e.message);
    }
}
document.addEventListener("click", (e) => {
    const b = e.target.closest('[data-dom="sat"]'); if (!b || !rfcEnEdicion) return;
    descargarConstanciaSat(rfcEnEdicion);
});
// Sin e.firma guardada (o en la demo, que no las guarda): se adjunta ahí mismo solo para esta consulta
document.addEventListener("click", (e) => {
    const b = e.target.closest('[data-dom="sat-una"]'); if (!b || !rfcEnEdicion) return;
    const caja = document.getElementById("editar-dato-domicilio");
    if (caja.querySelector(".dom-unavez")) return;
    caja.insertAdjacentHTML("beforeend", `<form class="dom-unavez" novalidate>
        <label>Certificado (.cer)<input type="file" accept=".cer" name="cer" required></label>
        <label>Llave privada (.key)<input type="file" accept=".key" name="key" required></label>
        <label>Contraseña de la e.firma<input type="password" name="password" autocomplete="off" required></label>
        ${(clientesCache.find(x => x.rfc === rfcEnEdicion) || {}).autorizada || !window.FcAutorizacion ? "" : FcAutorizacion.casilla()}
        <div><button type="submit" class="ui-btn ui-btn--primario ui-btn--32">Descargar</button>
        <button type="button" class="ui-btn ui-btn--terciario ui-btn--32" data-dom="cancelar-una">Cancelar</button></div>
        <small>La e.firma se usa solo para esta consulta y no se guarda.</small></form>`);
});
document.addEventListener("click", (e) => {
    const b = e.target.closest('[data-dom="cancelar-una"]'); if (b) b.closest(".dom-unavez").remove();
});
document.addEventListener("submit", (e) => {
    const f = e.target.closest(".dom-unavez"); if (!f || !rfcEnEdicion) return;
    e.preventDefault();
    if (!f.cer.files[0] || !f.key.files[0] || !f.password.value) { avisoDomicilio(rfcEnEdicion, "Adjunta el .cer, el .key y escribe la contraseña."); return; }
    const casilla = f.querySelector("[data-autoriza]");
    if (casilla && !casilla.checked) {
        const m = casilla.closest("[data-autoriza-caja]"); m.classList.add("fc-autoriza--falta"); m.querySelector("[data-autoriza-error]").hidden = false; return;
    }
    const fd = new FormData();
    if (casilla) fd.append("autorizo", "true");
    fd.append("rfc", rfcEnEdicion); fd.append("password", f.password.value);
    fd.append("cer", f.cer.files[0]); fd.append("key", f.key.files[0]);
    fd.append("descargar_csf", "true"); fd.append("guardar_efirma", "false");
    descargarConstanciaSat(rfcEnEdicion, fd);
});
document.addEventListener("change", async (e) => {
    const f = e.target.closest('[data-dom="pdf"]'); if (!f || !f.files[0] || !rfcEnEdicion) return;
    const rfc = rfcEnEdicion, caja = document.getElementById("editar-dato-domicilio");
    caja.innerHTML = '<span class="dom-cargando"><i></i>Leyendo la constancia…</span>';
    try { await leerDomicilio(rfc, f.files[0]); }
    catch (x) { const c = clientesCache.find(y => y.rfc === rfc); if (c) pintarDatosFiscales(c); avisoDomicilio(rfc, x.message); }
});

/* 23-nov-2026 (barrido de botones): la ficha no es un <dialog> (nucleo.js devuelve el foco solo a esos). Al cerrarla con su ✕,
   con Esc (barra.js le quita .modal-active) o por código, el foco vuelve al botón que la abrió: «Editar», «CIEC», «e.firma»… */
let abridorFicha = null, vigiaFicha = false;
function vigilarCierreFicha() {
    const m = document.getElementById("modal-editar-cliente");
    if (vigiaFicha || !m || !window.MutationObserver) return;
    vigiaFicha = true;
    let abierta = m.classList.contains("modal-active");
    new MutationObserver(() => {
        const ahora = m.classList.contains("modal-active");
        if (abierta && !ahora) {
            const volver = abridorFicha, a = document.activeElement;
            abridorFicha = null;
            if (volver && volver.isConnected && (!a || a === document.body || m.contains(a))) {
                try { volver.focus({ preventScroll: true }); } catch (e) { /* sin foco */ }
            }
        }
        abierta = ahora;
    }).observe(m, { attributes: true, attributeFilter: ["class"] });
}

function abrirModalEditar(rfc, ficha) {
    if (sinConexion || soloLectura) return;
    const cliente = clientesCache.find(c => c.rfc === rfc);
    if (!cliente) return;
    vigilarCierreFicha();
    const modalFicha = document.getElementById("modal-editar-cliente");
    if (modalFicha && !modalFicha.classList.contains("modal-active")) {
        const a = document.activeElement;
        abridorFicha = a && a !== document.body && !modalFicha.contains(a) ? a : null;
    }

    rfcEnEdicion = rfc;
    document.getElementById("editar-titulo").textContent = cliente.alias;
    document.getElementById("editar-inicial").textContent = (cliente.alias || rfc).charAt(0).toUpperCase();
    pintarLogoFicha(cliente);
    document.getElementById("editar-rfc").textContent = rfc + (cliente.tipo_sociedad ? " · " + cliente.tipo_sociedad : "");
    document.getElementById("editar-alias").value = cliente.alias;
    // Sin tipo y con RFC de 13 caracteres: casi seguro es persona física (se propone; se guarda con «Guardar»)
    document.getElementById("editar-tipo").value = cliente.tipo_sociedad || (rfc.length === 13 ? "Persona física" : "");
    document.getElementById("editar-correo").value = cliente.correo_cliente || "";
    document.getElementById("editar-dato-rfc").textContent = rfc;
    document.getElementById("editar-dato-razon").textContent = cliente.razon_social || cliente.alias;
    pintarDatosFiscales(cliente);
    cargarSucursales(cliente.rfc);
    document.getElementById("editar-dato-alta").textContent = cliente.creado_en ? new Date(cliente.creado_en + "Z").toLocaleDateString("es-MX", { day: "numeric", month: "long", year: "numeric" }) : "—";
    pintarCiec(cliente);
    pintarCsd(cliente);
    pintarAutorizaFicha(cliente);
    pintarManifiestoFicha(cliente);
    pintarReceptores(cliente);
    document.getElementById("editar-cer").value = "";
    document.getElementById("editar-key").value = "";
    document.getElementById("editar-password").value = "";
    ocultarContrasenas("modal-editar-cliente");
    const zE = document.getElementById("editar-zona-efirma"); if (zE && zE._pintar) zE._pintar();
    pintarEfirmaFicha(cliente);
    pintarResumenFicha(cliente);
    pintarObligaciones(cliente);
    pintarXmlAuto(cliente);
    avisosFicha = { rfc: null, datos: null, grupo: "", mas: 20, elegidos: new Set(), atendiendo: false };
    document.getElementById("ficha-aviso-avisos").hidden = true;
    ponerFicha(ficha || "general");
    if (ficha !== "avisos") cargarAvisosFicha(rfc, true);      // el punto rojo de la pestaña si hay algo urgente
    document.getElementById("modal-editar-cliente").classList.add("modal-active");
}

document.addEventListener("click", (e) => {
    // Solo las pestañas de la ficha (las filas y tarjetas de clientes también llevan data-ficha, con su RFC)
    const t = e.target.closest(".ficha-tabs [data-ficha]");
    if (t) { ponerFicha(t.dataset.ficha); return; }
    // 14-dic-2026 (auditoría de seguridad): estos dos botones llevaban el código en el propio botón (onclick); así la web no
    // puede prohibir el código en línea en su política de contenido. Ahora llevan a dónde van y aquí se atiende el clic.
    const pagina = e.target.closest("[data-ir-pagina]");
    if (pagina) { location.href = pagina.dataset.irPagina; return; }
    const ir = e.target.closest("[data-ir-ficha]");
    if (ir) { ponerFicha(ir.dataset.irFicha); if (ir.dataset.enfocar) enfocarAcceso(ir.dataset.enfocar); return; }
    if (e.target.closest("#btn-reemplazar-efirma")) {
        document.getElementById("efirma-guardada").hidden = true;
        document.getElementById("editar-efirma-ok").hidden = true;
        document.getElementById("editar-efirma-form").classList.remove("hidden");
        document.getElementById("editar-cer").focus();
        return;
    }
    if (e.target.closest("#btn-reemplazar-csd")) {
        document.getElementById("csd-guardado").classList.add("hidden");
        document.getElementById("csd-form").classList.remove("hidden");
        document.getElementById("csd-cer").focus();
        return;
    }
    const irFacturar = e.target.closest("#csd-ir-facturar");
    if (irFacturar && rfcEnEdicion) {
        // Facturar trabaja con la empresa del selector de arriba: primero se elige esta
        e.preventDefault();
        const destino = irFacturar.href;
        Promise.resolve(Fiscontable.elegirEmpresa && Fiscontable.elegirEmpresa(rfcEnEdicion)).finally(() => { location.href = destino; });
        return;
    }
    if (e.target.closest("#btn-quitar-cliente") && rfcEnEdicion) {
        const rfc = rfcEnEdicion;
        cerrarModalEditar();
        eliminarCliente(rfc);
    }
});

/* Descarga automática de sus XML: desde qué mes, qué y cada cuánto. El mes más antiguo lo fija el admin. */
const fechaCorta = (iso) => new Date(iso + "T12:00:00").toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" });
async function pintarXmlAuto(cliente) {
    document.getElementById("tab-xml").hidden = !conXml;
    if (!conXml) return;
    document.getElementById("xml-mensaje").classList.add("hidden");
    try {
        const r = await fetch(`${API_URL}/api/descarga-xml/automatica`, { credentials: "include" });
        if (!r.ok) throw new Error(await Fiscontable.leerError(r));
        xmlAuto = await r.json();
    } catch (e) {
        document.getElementById("xml-explica").textContent = e.message;
        return;
    }
    if (rfcEnEdicion !== cliente.rfc) return;
    const cfg = xmlAuto.empresas.find(x => x.rfc === cliente.rfc) || { activo: false, tipo: "ambos", frecuencia: "diaria" };
    const opciones = (mapa, actual) => Object.keys(mapa).map(k => `<option value="${k}"${k === actual ? " selected" : ""}>${esc(mapa[k])}</option>`).join("");
    document.getElementById("xml-tipo").innerHTML = opciones(xmlAuto.tipos, cfg.tipo);
    document.getElementById("xml-frecuencia").innerHTML = opciones(xmlAuto.frecuencias, cfg.frecuencia);
    document.getElementById("xml-desde").innerHTML = Fiscontable.opcionesDesde(xmlAuto.desde_minimo, xmlAuto.mes_actual, cfg.desde || "");
    document.getElementById("xml-correo").innerHTML = opciones(xmlAuto.correo || { "": "No" }, cfg.correo || "");
    document.getElementById("xml-correo-nota").textContent = cliente.correo_cliente
        ? "Un enlace seguro con sus XML y PDF del periodo, a " + cliente.correo_cliente + "."
        : "Primero escribe su correo en Datos generales.";
    document.getElementById("xml-correo").disabled = !cliente.correo_cliente && !cfg.correo;
    document.getElementById("xml-retenciones").checked = !!cfg.retenciones;
    document.getElementById("xml-activo").checked = !!cfg.activo && !!cliente.efirma_guardada;
    document.getElementById("xml-activo").disabled = !cliente.efirma_guardada;
    document.getElementById("xml-activo").title = cliente.efirma_guardada ? "" : "Primero guarda su e.firma en la pestaña Accesos";   // 22-nov-2026: deshabilitado, dice por qué
    document.getElementById("xml-sin-efirma").hidden = !!cliente.efirma_guardada;
    explicarXmlAuto(cfg);
}

function explicarXmlAuto(cfg) {
    const p = document.getElementById("xml-explica");
    if (!cfg || !cfg.activo) {
        p.textContent = "Inactiva. Al activarla, elige desde qué mes: la primera vez descarga todo desde ahí hasta ayer y después sigue al día.";
        return;
    }
    const partes = [];
    if (cfg.proxima && cfg.periodo) partes.push(`Próxima: ${fechaCorta(cfg.proxima)}, del ${fechaCorta(cfg.periodo.desde)} al ${fechaCorta(cfg.periodo.hasta)}.`);
    if (cfg.falta_historico) partes.push(`Esa vez descarga todo desde ${Fiscontable.nombreMes(cfg.desde).toLowerCase()}; después, solo lo reciente.`);
    else if (cfg.desde) partes.push(`Ya está bajado desde ${Fiscontable.nombreMes(cfg.desde).toLowerCase()}; sigue al día.`);
    if (cfg.ultima) partes.push(`Última: ${fechaCorta(cfg.ultima)}.`);
    p.textContent = partes.join(" ");
}

async function guardarXmlAuto() {
    if (!rfcEnEdicion) return;
    const boton = document.getElementById("btn-guardar-xml"), msj = document.getElementById("xml-mensaje");
    boton.disabled = true;
    try {
        const r = await fetch(`${API_URL}/api/descarga-xml/automatica/${encodeURIComponent(rfcEnEdicion)}`, {
            method: "PUT", credentials: "include", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                activo: document.getElementById("xml-activo").checked,
                tipo: document.getElementById("xml-tipo").value,
                frecuencia: document.getElementById("xml-frecuencia").value,
                desde: document.getElementById("xml-desde").value || null,
                correo: document.getElementById("xml-correo").value,
                retenciones: document.getElementById("xml-retenciones").checked
            })
        });
        if (!r.ok) throw new Error(await Fiscontable.leerError(r));
        const cfg = await r.json();
        explicarXmlAuto(cfg);
        msj.textContent = "Guardado.";
        msj.className = "text-xs text-emerald-700 font-semibold";
    } catch (e) {
        msj.textContent = e.message;
        msj.className = "text-xs text-red-600 font-semibold";
    }
    boton.disabled = false;
}

/* Obligaciones (hoy ISN de Quintana Roo): al activarla, la empresa aparece en ISN lista para llenar sus datos. */
/* Obligaciones federales (de su constancia): las ve cualquiera; las estatales solo con el módulo */
const PERIODO_FED = { mensual: "Mensual", bimestral: "Bimestral", anual: "Anual", otra: "" };
function pintarListaFed(d) {
    const lista = d && d.lista, caja = document.getElementById("fed-lista");
    document.getElementById("fed-fecha").textContent = d && d.leidas_en ? "· leídas el " + fechaCorta(d.leidas_en.slice(0, 10)) : "";
    caja.innerHTML = lista && lista.length ? lista.map(o => `
        <div class="flex items-start gap-2 text-sm border border-gray-200 rounded-lg px-3 py-2">
            <span class="text-[11px] font-bold px-2 py-0.5 rounded-full flex-none ${o.periodo === "mensual" ? "bg-violet-100 text-violet-700" : "bg-gray-100 text-gray-600"}">${esc(PERIODO_FED[o.periodo] || "Otra")}</span>
            <span class="min-w-0"><b class="font-semibold text-slate-800">${esc(o.descripcion)}</b>${o.vencimiento ? `<br><span class="text-xs text-slate-500">${esc(o.vencimiento)}</span>` : ""}</span>
        </div>`).join("")
        : lista ? `<p class="text-xs text-slate-500">Su constancia no tiene obligaciones vigentes: el cierre del mes no le pide declaración.</p>`
        : `<p class="text-xs text-slate-400">Todavía no se leen. Se leen solas con su próxima constancia, o usa los botones de arriba.</p>`;
}
async function cargarFed(rfc) {
    try {
        const r = await fetch(`${API_URL}/api/clientes/${encodeURIComponent(rfc)}/obligaciones-fed`, { credentials: "include" });
        if (r.ok && rfcEnEdicion === rfc) pintarListaFed(await r.json());
    } catch (e) { /* sin conexión: se queda vacío */ }
}
async function leerFed(archivo) {
    const msj = document.getElementById("fed-mensaje"), rfc = rfcEnEdicion, fd = new FormData();
    if (archivo) fd.append("archivo", archivo);
    msj.className = "text-xs text-slate-500"; msj.textContent = "Leyendo la constancia…";
    try {
        const r = await fetch(`${API_URL}/api/clientes/${encodeURIComponent(rfc)}/obligaciones-fed`, { method: "POST", credentials: "include", body: fd });
        if (!r.ok) throw new Error(await Fiscontable.leerError(r));
        const d = await r.json();
        pintarListaFed(d);
        msj.className = "text-xs text-emerald-700 font-semibold";
        msj.textContent = d.lista.length ? `✓ ${d.lista.length} obligaciones vigentes.` : "✓ Su constancia no tiene obligaciones (no le toca declaración mensual).";
        // La misma constancia trae su domicilio fiscal y régimen: se refresca su ficha
        await cargarClientes();
        const c = clientesCache.find(x => x.rfc === rfc); if (c && rfcEnEdicion === rfc) pintarDatosFiscales(c);
    } catch (e) { msj.className = "text-xs text-red-600 font-semibold"; msj.textContent = e.message; }
}
document.addEventListener("DOMContentLoaded", () => {
    const leer = document.getElementById("btn-fed-leer"), subir = document.getElementById("fed-subir");
    if (leer) leer.addEventListener("click", () => leerFed(null));
    if (subir) subir.addEventListener("change", () => { if (subir.files[0]) leerFed(subir.files[0]); subir.value = ""; });
});

function pintarObligaciones(cliente) {
    pintarListaFed(null);
    document.getElementById("fed-mensaje").className = "text-xs hidden";
    cargarFed(cliente.rfc);
    const caja = document.getElementById("editar-obligaciones");
    caja.classList.toggle("hidden", !conIsn);
    document.getElementById("tab-obligaciones").hidden = false;
    if (!conIsn) return;
    const o = obligaciones[cliente.rfc] || {};
    document.getElementById("obl-isn").checked = !!o.obligacion;
    document.getElementById("obl-zona").value = o.zona || "general";
    document.getElementById("obl-mensaje").classList.add("hidden");
    const r = encodeURIComponent(cliente.rfc);
    document.getElementById("obl-isn-datos").href = `/herramientas/isn/?empresa=${r}&abrir=datos`;
    document.getElementById("obl-isn-acuse").href = `/herramientas/isn/?empresa=${r}&abrir=acuse`;
    document.getElementById("obl-isn-descargar").href = `/herramientas/isn/?empresa=${r}&abrir=descargar`;
    pintarDetalleIsn(o);
    pintarEstatales(cliente.rfc);
}

function pintarEstatales(rfc) {
    const r = encodeURIComponent(rfc), act = obligacionesEst[rfc] || {};
    document.getElementById("obl-estatales").innerHTML = ESTATALES.map(([k, largo]) => {
        const o = act[k], url = `/herramientas/isn/estatal.html?i=${k}&empresa=${r}&abrir=`;
        const estado = !o ? "" : o.completos ? '<span class="text-emerald-700">✓ Datos completos.</span>'
                                             : '<span class="text-amber-700">Faltan datos: sube el último acuse y se llenan automáticamente.</span>';
        return `<div><label class="flex items-center gap-2 text-sm font-semibold text-slate-700">
                <input type="checkbox" data-obl-est="${k}" class="w-4 h-4 accent-violet-600"${o ? " checked" : ""}> ${largo}</label>
            ${o ? `<div class="ml-6 mt-1 text-xs font-semibold flex flex-wrap" style="gap:4px 14px">${estado}
                <a class="text-violet-700 underline" href="${url}acuse">Subir el último acuse</a>
                <a class="text-violet-700 underline" href="${url}descargar">Descargarlo del portal</a>
                <a class="text-violet-700 underline" href="${url}datos">Datos de la declaración</a></div>` : ""}</div>`;
    }).join("");
}

function pintarDetalleIsn(o) {
    const activa = document.getElementById("obl-isn").checked;
    document.getElementById("obl-isn-detalle").classList.toggle("hidden", !activa);
    const estado = document.getElementById("obl-isn-estado");
    if (!o.obligacion) {
        estado.textContent = "Al guardar, llena sus datos (domicilio, giro, firma y sucursales): con el último acuse se llenan automáticamente.";
        estado.className = "text-xs text-slate-500";
    } else if (o.completos) {
        estado.textContent = "✓ Datos de la declaración completos.";
        estado.className = "text-xs font-semibold text-emerald-700";
    } else {
        estado.textContent = "Faltan datos de la declaración: llénalos o sube el último acuse.";
        estado.className = "text-xs font-semibold text-amber-700";
    }
}

async function guardarObligaciones() {
    if (!rfcEnEdicion) return;
    const boton = document.getElementById("btn-guardar-obligaciones");
    const msj = document.getElementById("obl-mensaje");
    const cliente = clientesCache.find(c => c.rfc === rfcEnEdicion) || {};
    const activa = document.getElementById("obl-isn").checked;
    const antes = obligaciones[rfcEnEdicion];
    const antesEst = obligacionesEst[rfcEnEdicion] || {};
    const cambiosEst = Array.from(document.querySelectorAll("[data-obl-est]")).filter(c => c.checked !== !!antesEst[c.dataset.oblEst]);
    const cambiaIsn = true;          // 31-dic-2026: «no le toca» también se guarda (si no, Inicio lo seguía preguntando a quien timbra nómina)
    boton.disabled = true;
    try {
        if (cambiaIsn) {
            const r = await fetch(`${API_URL}/api/isn/obligacion`, {
                method: "PUT", credentials: "include", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ rfc: rfcEnEdicion, activa: activa, zona: document.getElementById("obl-zona").value, nombre: cliente.alias || null })
            });
            if (!r.ok) throw new Error(await Fiscontable.leerError(r));
        }
        for (const c of cambiosEst) {
            const r = await fetch(`${API_URL}/api/estatales/${c.dataset.oblEst}/obligacion`, {
                method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ rfcs: [rfcEnEdicion], activa: c.checked })
            });
            if (!r.ok) throw new Error(await Fiscontable.leerError(r));
        }
        await cargarObligaciones();
        renderizarClientes();
        const o = obligaciones[rfcEnEdicion] || {};
        pintarDetalleIsn(o);
        pintarEstatales(rfcEnEdicion);
        const nuevasEst = cambiosEst.filter(c => c.checked).length;
        msj.textContent = "Guardado." + ((activa && !o.completos) || nuevasEst ? " Para llenar sus datos, sube el último acuse (enlaces de arriba)." : "");
        msj.className = "text-xs mt-2 text-emerald-700 font-semibold";
    } catch (e) {
        msj.textContent = e.message;
        msj.className = "text-xs mt-2 text-red-600 font-semibold";
    }
    boton.disabled = false;
}

/* Contraseña del SAT (CIEC) en la ficha */
function pintarCiec(cliente) {
    const caja = document.getElementById("editar-ciec");
    caja.classList.toggle("hidden", !puedeGuardarEfirma);
    const badge = document.getElementById("editar-estado-ciec");
    badge.textContent = cliente.ciec_guardada ? "Guardada" : "No guardada";
    badge.className = "text-xs font-bold px-2 py-1 rounded-full flex-none " + (cliente.ciec_guardada ? "bg-violet-100 text-violet-700" : "bg-gray-100 text-gray-500");
    document.getElementById("btn-olvidar-ciec").classList.toggle("hidden", !cliente.ciec_guardada);
    document.getElementById("btn-guardar-ciec").textContent = cliente.ciec_guardada ? "Cambiar" : "Guardar";
    const campo = document.querySelector("#editar-ciec input"); if (campo) campo.value = "";
    ocultarContrasenas(caja);
    document.getElementById("editar-mensaje-ciec").classList.add("hidden");
}

function mensajeCiec(ok, texto) {
    const p = document.getElementById("editar-mensaje-ciec");
    p.textContent = texto; p.className = "text-xs mt-2 font-semibold " + (ok ? "text-emerald-700" : "text-red-600");
}

async function guardarCiec() {
    const campo = document.querySelector("#editar-ciec input");
    if (!campo.value.trim()) { mensajeCiec(false, "Escribe la contraseña del SAT."); campo.focus(); return; }
    if (!autorizaFicha()) { mensajeCiec(false, "Marca arriba la casilla de la autorización del titular."); return; }
    const b = document.getElementById("btn-guardar-ciec"); b.disabled = true;
    try {
        const r = await fetch(`${API_URL}/api/clientes/${encodeURIComponent(rfcEnEdicion)}/ciec`, {
            method: "PUT", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ciec: campo.value.trim(), autorizo: true })
        });
        if (!r.ok) throw new Error(await interpretarError(r));
        await cargarClientes();
        pintarCiec(clientesCache.find(c => c.rfc === rfcEnEdicion) || { ciec_guardada: true });
        pintarAutorizaFicha(clientesCache.find(c => c.rfc === rfcEnEdicion));
        mensajeCiec(true, "✓ Contraseña guardada (cifrada).");
    } catch (e) { mensajeCiec(false, e.message); }
    b.disabled = false;
}

async function olvidarCiec() {
    if (!(await Fiscontable.confirmar({ titulo: "¿Olvidar la contraseña del SAT?", texto: "Se borra la contraseña guardada de " + rfcEnEdicion + ". La puedes volver a escribir en cualquier momento.", si: "Olvidar", peligro: true }))) return;
    try {
        const r = await fetch(`${API_URL}/api/clientes/${encodeURIComponent(rfcEnEdicion)}/ciec`, { method: "DELETE", credentials: "include" });
        if (!r.ok) throw new Error(await interpretarError(r));
        await cargarClientes();
        pintarCiec(clientesCache.find(c => c.rfc === rfcEnEdicion) || { ciec_guardada: false });
        mensajeCiec(true, "Contraseña olvidada.");
    } catch (e) { mensajeCiec(false, e.message); }
}

/* Sello digital (CSD), régimen y C.P. para facturar: lo mismo que Facturar › Configuración, a la mano en la ficha */
async function pintarCsd(cliente) {
    const caja = document.getElementById("editar-csd");
    caja.hidden = !conFacturar || !puedeGuardarEfirma;
    if (caja.hidden) return;
    ["csd-cer", "csd-key", "csd-pass"].forEach(id => { document.getElementById(id).value = ""; });
    ocultarContrasenas(caja);
    document.getElementById("editar-mensaje-csd").classList.add("hidden");
    const badge = document.getElementById("editar-estado-csd");
    badge.textContent = "Revisando…";
    badge.className = "text-xs font-bold px-2 py-1 rounded-full flex-none bg-gray-100 text-gray-500";
    try {
        if (!factCfg) {
            const r = await fetch(`${API_URL}/api/facturacion/config`, { credentials: "include" });
            if (!r.ok) throw new Error(await Fiscontable.leerError(r));
            factCfg = await r.json();
        }
    } catch (e) {
        badge.textContent = "";
        mensajeCsd(false, e.message);
        return;
    }
    if (rfcEnEdicion !== cliente.rfc) return;
    const em = factCfg.empresas.find(x => x.rfc === cliente.rfc) || { csd: null };
    const regimenes = factCfg.catalogos.regimenes;
    document.getElementById("csd-regimen").innerHTML = '<option value="">Elige…</option>' + Object.keys(regimenes)
        .map(k => `<option value="${esc(k)}"${k === em.regimen ? " selected" : ""}>${esc(k + " · " + regimenes[k])}</option>`).join("");
    document.getElementById("csd-cp").value = em.cp || "";
    const vencido = em.csd && em.csd.vence && em.csd.vence < new Date().toISOString().slice(0, 10);
    badge.textContent = !em.csd ? "No guardado" : vencido ? "Vencido" : "Guardado";
    badge.className = "text-xs font-bold px-2 py-1 rounded-full flex-none " +
        (!em.csd ? "bg-gray-100 text-gray-500" : vencido ? "bg-red-100 text-red-700" : "bg-violet-100 text-violet-700");
    document.getElementById("csd-guardado").classList.toggle("hidden", !em.csd);
    document.getElementById("csd-guardado-texto").textContent = em.csd
        ? "✓ Certificado " + (em.csd.no || "") + (em.csd.vence ? (vencido ? " · venció el " : " · vence el ") + fechaCorta(em.csd.vence) : "") : "";
    document.getElementById("csd-form").classList.toggle("hidden", !!em.csd);
    document.getElementById("btn-quitar-csd").hidden = !em.csd;
}

/* Receptores: a quién le factura esta empresa (los mismos que se eligen en Facturar) */
let receptoresFicha = [];
let editandoReceptor = null;
async function pintarReceptores(cliente) {
    const tab = document.getElementById("tab-receptores");
    tab.hidden = !conFacturar;
    document.getElementById("form-receptor").hidden = true;
    document.getElementById("rec-buscar").value = "";
    if (!conFacturar) return;
    const lista = document.getElementById("lista-receptores-ficha");
    lista.innerHTML = '<p class="text-xs text-slate-400">Cargando…</p>';
    try {
        if (!factCfg) {
            const r = await fetch(`${API_URL}/api/facturacion/config`, { credentials: "include" });
            if (!r.ok) throw new Error(await Fiscontable.leerError(r));
            factCfg = await r.json();
        }
        const r = await fetch(`${API_URL}/api/facturacion/receptores?rfc=${encodeURIComponent(cliente.rfc)}`, { credentials: "include" });
        if (!r.ok) throw new Error(await Fiscontable.leerError(r));
        receptoresFicha = await r.json();
    } catch (e) { lista.innerHTML = `<p class="text-xs text-red-600">${esc(e.message)}</p>`; return; }
    if (rfcEnEdicion !== cliente.rfc) return;
    const opc = (mapa, vacio) => `<option value="">${vacio}</option>` + Object.keys(mapa).map(k => `<option value="${esc(k)}">${esc(k + " · " + mapa[k])}</option>`).join("");
    document.getElementById("rec-regimen").innerHTML = opc(factCfg.catalogos.regimenes, "Elige…");
    document.getElementById("rec-uso").innerHTML = opc(factCfg.catalogos.usos, "Sin definir");
    document.getElementById("rec-pais").innerHTML = opc(factCfg.catalogos.paises || {}, "Elige…");
    listarReceptores();
}

function listarReceptores() {
    const q = sinAcentos(document.getElementById("rec-buscar").value.trim());
    const cat = factCfg ? factCfg.catalogos.regimenes : {};
    const filas = receptoresFicha.filter(r => !q || sinAcentos(r.nombre + " " + r.rfc).includes(q));
    document.getElementById("lista-receptores-ficha").innerHTML = filas.length ? filas.map(r => `
        <div class="ficha-caja flex items-center gap-3" style="padding:10px 12px">
            <div class="min-w-0 flex-1"><p class="text-sm font-bold text-slate-800 truncate">${esc(r.nombre)}</p>
                <p class="text-xs text-slate-500"><span class="font-mono">${esc(r.rfc)}</span>${r.residencia ? " · " + esc(r.residencia + " " + (r.num_reg_id || "")) : ""}${r.cp ? " · C.P. " + esc(r.cp) : ""}${r.regimen ? " · " + esc(r.regimen + " " + (cat[r.regimen] || "")) : ""}${r.correo ? " · " + esc(r.correo) : ""}${r.telefono ? " · WhatsApp " + esc(r.telefono) : ""}</p></div>
            <button type="button" class="text-xs font-bold text-violet-700 hover:underline" data-rec-editar="${esc(r.clave || r.rfc)}">Editar</button>
            <button type="button" class="text-xs font-bold text-red-600 hover:underline" data-rec-quitar="${esc(r.clave || r.rfc)}">Quitar</button>
        </div>`).join("") : `<p class="text-xs text-slate-400 text-center py-4">${receptoresFicha.length ? "Nada coincide." : "Todavía no hay clientes. Agrégalos aquí o se guardan solos al timbrar."}</p>`;
}

function verRecExtranjero() {
    const ext = document.getElementById("rec-rfc").value.trim().toUpperCase() === "XEXX010101000";
    document.querySelectorAll(".rec-ext").forEach(x => { x.hidden = !ext; });
}

function abrirFormReceptor(r) {
    editandoReceptor = r ? (r.clave || r.rfc) : null;
    document.getElementById("form-receptor-titulo").textContent = r ? "Editar cliente" : "Nuevo cliente";
    document.getElementById("rec-rfc").value = r ? r.rfc : "";
    document.getElementById("rec-rfc").disabled = !!r;
    document.getElementById("rec-nombre").value = r ? r.nombre : "";
    document.getElementById("rec-cp").value = r && r.cp || "";
    document.getElementById("rec-regimen").value = r && r.regimen || "";
    document.getElementById("rec-uso").value = r && r.uso || "";
    document.getElementById("rec-correo").value = r && r.correo || "";
    document.getElementById("rec-telefono").value = r && r.telefono || "";
    document.getElementById("rec-pais").value = r && r.residencia || "";
    document.getElementById("rec-taxid").value = r && r.num_reg_id || "";
    verRecExtranjero();
    document.getElementById("rec-mensaje").classList.add("hidden");
    document.getElementById("form-receptor").hidden = false;
    document.getElementById(r ? "rec-nombre" : "rec-rfc").focus();
}

function mensajeReceptor(ok, texto) {
    const p = document.getElementById("rec-mensaje");
    p.textContent = texto; p.className = "text-xs font-semibold " + (ok ? "text-emerald-700" : "text-red-600");
}

async function guardarReceptor() {
    const val = id => document.getElementById(id).value.trim();
    try {
        const r = await fetch(`${API_URL}/api/facturacion/receptores`, {
            method: "PUT", credentials: "include", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ rfc_emisor: rfcEnEdicion, rfc: val("rec-rfc").toUpperCase(), nombre: val("rec-nombre"), cp: val("rec-cp") || null,
                                   regimen: val("rec-regimen") || null, uso: val("rec-uso") || null, correo: val("rec-correo") || null,
                                   telefono: val("rec-telefono") || null, residencia: val("rec-pais") || null, num_reg_id: val("rec-taxid") || null })
        });
        if (!r.ok) throw new Error(await Fiscontable.leerError(r));
        const guardado = await r.json();
        receptoresFicha = receptoresFicha.filter(x => (x.clave || x.rfc) !== guardado.clave).concat([guardado]).sort((a, b) => a.nombre.localeCompare(b.nombre));
        document.getElementById("form-receptor").hidden = true;
        listarReceptores();
    } catch (e) { mensajeReceptor(false, e.message); }
}

async function leerConstanciaReceptor(archivo) {
    if (!archivo) return;
    mensajeReceptor(true, "Leyendo la constancia…");
    try {
        const cuerpo = new FormData(); cuerpo.append("archivo", archivo);
        const r = await fetch(`${API_URL}/api/facturacion/leer-constancia`, { method: "POST", credentials: "include", body: cuerpo });
        if (!r.ok) throw new Error(await Fiscontable.leerError(r));
        const d = await r.json();
        if (!editandoReceptor) document.getElementById("rec-rfc").value = d.rfc;
        else if (d.rfc !== editandoReceptor) throw new Error(`Esa constancia es de ${d.rfc}, no de ${editandoReceptor}.`);
        if (d.nombre) document.getElementById("rec-nombre").value = d.nombre;
        if (d.cp) document.getElementById("rec-cp").value = d.cp;
        if (d.regimenes.length) document.getElementById("rec-regimen").value = d.regimenes[0];
        mensajeReceptor(true, d.regimenes.length > 1 ? `✓ Leída. Tiene varios regímenes (${d.regimenes.join(", ")}): elige el que le corresponda.` : "✓ Leída: revisa y guarda.");
    } catch (e) { mensajeReceptor(false, e.message); }
    document.getElementById("rec-constancia").value = "";
}

async function quitarReceptor(rfc) {
    if (!(await Fiscontable.confirmar({ titulo: "¿Quitar a " + rfc.split(":")[0] + " de sus receptores?", si: "Quitar", peligro: true }))) return;
    try {
        const r = await fetch(`${API_URL}/api/facturacion/receptores/${encodeURIComponent(rfcEnEdicion)}/${encodeURIComponent(rfc)}`, { method: "DELETE", credentials: "include" });
        if (!r.ok) throw new Error(await Fiscontable.leerError(r));
        receptoresFicha = receptoresFicha.filter(x => (x.clave || x.rfc) !== rfc);
        listarReceptores();
    } catch (e) { Fiscontable.avisar(e.message); }
}

document.addEventListener("click", (e) => {
    if (e.target.closest("#btn-nuevo-receptor")) { abrirFormReceptor(null); return; }
    if (e.target.closest("#btn-importar-receptores")) {
        const rfc = rfcEnEdicion, nombre = document.getElementById("editar-titulo").textContent;
        Fiscontable.importarClientes({ rfc, nombre, alTerminar: () => { const c = { rfc }; if (rfcEnEdicion === rfc) pintarReceptores(c); } });
        return;
    }
    if (e.target.closest("#btn-cancelar-receptor")) { document.getElementById("form-receptor").hidden = true; return; }
    if (e.target.closest("#btn-guardar-receptor")) { guardarReceptor(); return; }
    const ed = e.target.closest("[data-rec-editar]");
    if (ed) { abrirFormReceptor(receptoresFicha.find(x => (x.clave || x.rfc) === ed.dataset.recEditar)); return; }
    const qu = e.target.closest("[data-rec-quitar]");
    if (qu) quitarReceptor(qu.dataset.recQuitar);
});
document.addEventListener("input", (e) => {
    if (e.target && e.target.id === "rec-buscar") listarReceptores();
    if (e.target && e.target.id === "rec-rfc") verRecExtranjero();
});
document.addEventListener("change", (e) => { if (e.target && e.target.id === "rec-constancia") leerConstanciaReceptor(e.target.files[0]); });

function mensajeCsd(ok, texto) {
    const p = document.getElementById("editar-mensaje-csd");
    p.textContent = texto;
    p.className = "text-xs mb-2 font-semibold " + (ok ? "text-emerald-700" : "text-red-600");
}

function ponerEmisor(nuevo) {
    if (factCfg) factCfg.empresas = factCfg.empresas.map(x => x.rfc === nuevo.rfc ? nuevo : x);
}

async function guardarFacturacion() {
    const rfc = rfcEnEdicion;
    if (!rfc || !factCfg) return;
    const em = factCfg.empresas.find(x => x.rfc === rfc) || {};
    const regimen = document.getElementById("csd-regimen").value, cp = document.getElementById("csd-cp").value.trim();
    const cer = document.getElementById("csd-cer").files[0], key = document.getElementById("csd-key").files[0];
    const pass = document.getElementById("csd-pass").value;
    const conArchivos = !!(cer || key || pass);
    if (cp && !/^\d{5}$/.test(cp)) { mensajeCsd(false, "El código postal son 5 dígitos (el de su constancia de situación fiscal)."); return; }
    if (conArchivos && (!cer || !key || !pass)) { mensajeCsd(false, "Para el sello elige el .cer, el .key y escribe su contraseña."); return; }
    const cambioDatos = (regimen || null) !== (em.regimen || null) || (cp || null) !== (em.cp || null);
    if (!cambioDatos && !conArchivos) { mensajeCsd(false, "No hay cambios que guardar."); return; }
    if (conArchivos && !autorizaFicha()) { mensajeCsd(false, "Marca arriba la casilla de la autorización del titular."); return; }
    const b = document.getElementById("btn-guardar-csd");
    b.disabled = true; b.textContent = conArchivos ? "Revisando el sello…" : "Guardando…";
    try {
        if (cambioDatos) {
            const r = await fetch(`${API_URL}/api/facturacion/emisores/${encodeURIComponent(rfc)}`, {
                method: "PUT", credentials: "include", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ regimen: regimen || null, cp: cp || null })
            });
            if (!r.ok) throw new Error(await Fiscontable.leerError(r));
            ponerEmisor(await r.json());
        }
        if (conArchivos) {
            const cuerpo = new FormData();
            cuerpo.append("cer", cer); cuerpo.append("key", key); cuerpo.append("password", pass); cuerpo.append("autorizo", "true");
            const r = await fetch(`${API_URL}/api/facturacion/emisores/${encodeURIComponent(rfc)}/csd`, { method: "POST", credentials: "include", body: cuerpo });
            if (!r.ok) throw new Error(await Fiscontable.leerError(r));
            ponerEmisor(await r.json());
            const cl = clientesCache.find(c => c.rfc === rfc);
            if (cl) { cl.autorizada = true; cl.autorizacion_pendiente = false; pintarAutorizaFicha(cl); }
        }
        await pintarCsd(clientesCache.find(c => c.rfc === rfc) || { rfc: rfc });
        const ahora = factCfg.empresas.find(x => x.rfc === rfc) || {};
        mensajeCsd(true, (conArchivos ? "✓ Sello guardado (cifrado)." : "✓ Guardado.") +
            (ahora.faltan && ahora.faltan.length ? " Para facturar falta: " + ahora.faltan.join(", ") + "." : " Ya puede facturar."));
    } catch (e) { mensajeCsd(false, e.message); }
    b.disabled = false; b.textContent = "Guardar";
}

async function quitarCsd() {
    const rfc = rfcEnEdicion;
    if (!rfc || !(await Fiscontable.confirmar({ titulo: "¿Quitar el sello digital (CSD)?", texto: "Esta empresa ya no podrá facturar hasta que subas otro.", si: "Quitar el sello", peligro: true, escribir: rfc }))) return;
    try {
        const r = await fetch(`${API_URL}/api/facturacion/emisores/${encodeURIComponent(rfc)}/csd`, { method: "DELETE", credentials: "include" });
        if (!r.ok) throw new Error(await Fiscontable.leerError(r));
        factCfg = null;                  // se vuelve a pedir para que diga bien lo que falta
        await pintarCsd(clientesCache.find(c => c.rfc === rfc) || { rfc: rfc });
        mensajeCsd(true, "Sello quitado.");
    } catch (e) { mensajeCsd(false, e.message); }
}

function cerrarModalEditar() {
    document.getElementById("modal-editar-cliente").classList.remove("modal-active");
    ocultarContrasenas("modal-editar-cliente");
    rfcEnEdicion = null;
}

function toggleEditarPassword() {
    const ojo = document.querySelector('[data-ojo="editar-password"]'), campo = document.getElementById("editar-password");
    if (ojo) ponerOjo(ojo, campo.type === "password"); else campo.type = campo.type === "password" ? "text" : "password";
}

function mostrarMensajeEfirma(tipo, texto) {
    const p = document.getElementById("editar-mensaje-efirma");
    p.textContent = texto;
    p.className = tipo === "error"
        ? "text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2.5"
        : "text-xs text-green-700 bg-green-50 border border-green-200 rounded-lg p-2.5";
    p.classList.remove("hidden");
}

function ocultarMensajeEfirma() {
    document.getElementById("editar-mensaje-efirma").classList.add("hidden");
}

async function guardarAlias() {
    const boton = document.getElementById("btn-guardar-alias");
    const alias = document.getElementById("editar-alias").value.trim();
    if (!alias) { mostrarAlerta("error", "El nombre no puede quedar vacío."); return; }

    const textoOriginal = boton.textContent;
    boton.disabled = true;
    boton.textContent = "...";
    try {
        const resp = await fetch(`${API_URL}/api/clientes/${encodeURIComponent(rfcEnEdicion)}`, {
            method: "PUT",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ alias, tipo_sociedad: document.getElementById("editar-tipo").value, correo_cliente: document.getElementById("editar-correo").value.trim() }),
        });
        if (!resp.ok) { mostrarAlerta("error", await interpretarError(resp)); return; }
        mostrarAlerta("success", "Nombre actualizado.");
        await cargarClientes();
        const c = clientesCache.find(x => x.rfc === rfcEnEdicion);
        if (c) {
            document.getElementById("editar-titulo").textContent = c.alias;
            document.getElementById("editar-rfc").textContent = c.rfc + (c.tipo_sociedad ? " · " + c.tipo_sociedad : "");
            document.getElementById("editar-dato-razon").textContent = c.razon_social || c.alias;
        }
    } catch (error) {
        mostrarAlerta("error", "No se pudo conectar con el servidor.");
    } finally {
        boton.disabled = false;
        boton.textContent = textoOriginal;
    }
}

async function guardarEfirma() {
    const cer = document.getElementById("editar-cer").files[0];
    const key = document.getElementById("editar-key").files[0];
    const password = document.getElementById("editar-password").value;

    if (!cer || !key || !password) {
        mostrarMensajeEfirma("error", "Necesitamos el .cer, el .key y la contraseña para guardarla.");
        return;
    }
    if (!autorizaFicha()) { mostrarMensajeEfirma("error", "Marca arriba la casilla de la autorización del titular."); return; }
    ocultarMensajeEfirma();

    const boton = document.getElementById("btn-guardar-efirma");
    const textoOriginal = boton.textContent;
    boton.disabled = true;
    boton.textContent = "Verificando...";

    const formData = new FormData();
    formData.append("cer", cer);
    formData.append("key", key);
    formData.append("password", password);
    formData.append("autorizo", "true");             // autorizaFicha() ya revisó la casilla (o la empresa ya la tenía)

    try {
        const yaTenia = !!(clientesCache.find(x => x.rfc === rfcEnEdicion) || {}).efirma_guardada;
        const subir = (c) => fetch(`${API_URL}/api/clientes/${encodeURIComponent(rfcEnEdicion)}/efirma`, {
            method: "POST", credentials: "include", body: formData, headers: c ? { "X-Confirmacion": c } : undefined,
        });
        let resp = null;
        if (yaTenia) {                                   // cambiar una e.firma guardada pide el PIN (14-nov)
            const hecho = await conPin("cambiar_efirma", { titulo: "Cambiar la e.firma de " + rfcEnEdicion, boton: "Guardar la nueva",
                resumen: '<p class="fc-identidad__aviso">La e.firma nueva reemplaza a la que estaba guardada.</p>' },
                async (c) => { resp = await subir(c); return resp; });
            if (!hecho) return;
        } else {
            resp = await subir(null);
            if (!resp.ok) {
                mostrarMensajeEfirma("error", await interpretarError(resp));
                return;
            }
        }
        const datos = await resp.json();
        // 8-dic-2026 (el dueño): al renovar, solo «e.firma renovada.», sin la ventana de lo automático (lo que ya tenía sigue igual).
        // Si al renovar se encendió algo que no tenía (p. ej. estaba revocada y no entró al encendido), se dice en la misma línea.
        const renovada = typeof datos.renovada === "boolean" ? datos.renovada : yaTenia;
        const nuevo = Array.isArray(datos.nuevo) ? datos.nuevo : [];
        let confirmacion = renovada ? "e.firma renovada." : "e.firma guardada correctamente.";
        if (renovada && nuevo.length) confirmacion += " Además, Fiscontable ya se encarga de " + nuevo.join(", ").replace(/, ([^,]*)$/, " y $1") + ".";
        if (datos.validado === false) confirmacion += " (No pudimos verificar todo por adelantado; se comprobará al usarla.)";
        // 8-dic-2026: fuera del formulario (al guardar, el formulario se oculta y el aviso de adentro no se veía)
        const okEf = document.getElementById("editar-efirma-ok"); okEf.textContent = confirmacion; okEf.hidden = false;
        document.getElementById("editar-password").value = "";
        ocultarContrasenas("modal-editar-cliente");
        if (!renovada && datos.automatico && datos.automatico.length) ofrecerDescargaAhora(rfcEnEdicion, (clientesCache.find(c => c.rfc === rfcEnEdicion) || {}).alias, datos.automatico);
        await cargarClientes();
        const actualizado = clientesCache.find(c => c.rfc === rfcEnEdicion);
        if (actualizado) abrirModalEditarSinLimpiarMensaje(actualizado);
    } catch (error) {
        mostrarMensajeEfirma("error", "No se pudo conectar con el servidor.");
    } finally {
        boton.disabled = false;
        boton.textContent = textoOriginal;
    }
}

function abrirModalEditarSinLimpiarMensaje(cliente) {
    pintarEfirmaFicha(cliente, true);
    pintarResumenFicha(cliente);
    pintarAutorizaFicha(cliente);
}

/* Lo delicado se confirma con el PIN en una sola ventana (14-nov): hacer(confirmacion) hace la petición con la cabecera
   X-Confirmacion y lanza un Error con el mensaje del servidor si no salió (la ventana lo muestra y sigue abierta). */
function conPin(accion, op, hacer) {
    return Fiscontable.confirmarIdentidad(accion, async function (c) {
        const resp = await hacer(JSON.stringify(c));
        if (!resp.ok) throw new Error(await interpretarError(resp));
        return resp;
    }, op);
}
const AVISO_EFIRMA = "Lo programado con ella (constancia, opinión, XML, buzón) deja de salir hasta que la vuelvas a subir.";

async function olvidarEfirmaDesdeModal() {
    try {
        const hecho = await conPin("cambiar_efirma", { titulo: "Olvidar la e.firma de " + rfcEnEdicion, boton: "Olvidar la e.firma", peligro: true,
            resumen: '<p class="fc-identidad__aviso">' + AVISO_EFIRMA + "</p>" },
            (c) => fetch(`${API_URL}/api/clientes/${encodeURIComponent(rfcEnEdicion)}/efirma`, { method: "DELETE", credentials: "include", headers: { "X-Confirmacion": c } }));
        if (!hecho) return;
        document.getElementById("editar-efirma-ok").hidden = true;      // («e.firma renovada.» ya no aplica)
        mostrarMensajeEfirma("exito", "e.firma eliminada.");
        await cargarClientes();
        const c = clientesCache.find(x => x.rfc === rfcEnEdicion);
        if (c) abrirModalEditarSinLimpiarMensaje(c);
    } catch (error) {
        mostrarMensajeEfirma("error", "No se pudo conectar con el servidor.");
    }
}

async function olvidarEfirma(rfc) {
    try {
        const hecho = await conPin("cambiar_efirma", { titulo: "Olvidar la e.firma de " + rfc, boton: "Olvidar la e.firma", peligro: true,
            resumen: '<p class="fc-identidad__aviso">' + AVISO_EFIRMA + "</p>" },
            (c) => fetch(`${API_URL}/api/clientes/${encodeURIComponent(rfc)}/efirma`, { method: "DELETE", credentials: "include", headers: { "X-Confirmacion": c } }));
        if (!hecho) return;
        mostrarAlerta("success", "e.firma eliminada de este cliente.");
        await cargarClientes();
    } catch (error) {
        mostrarAlerta("error", "No se pudo conectar con el servidor.");
    }
}

async function eliminarCliente(rfc) {
    try {
        const hecho = await conPin("borrar_empresa", { titulo: "Quitar a " + rfc + " de tus clientes", boton: "Quitar cliente", peligro: true,
            resumen: '<p class="fc-identidad__aviso">No borra los documentos ya generados; solo lo saca de tu directorio y de sus programaciones. ' +
                'Su sello digital (CSD) se borra y, si tenía timbres, regresan a los de tu cuenta.</p>' },
            (c) => fetch(`${API_URL}/api/clientes/${encodeURIComponent(rfc)}`, { method: "DELETE", credentials: "include", headers: { "X-Confirmacion": c } }));
        if (!hecho) return;
        await cargarClientes();
    } catch (error) {
        mostrarAlerta("error", await interpretarError(null));
    }
}


/* Alta y ficha: zona para soltar el .cer y el .key juntos (FCZona). Llena los campos de siempre, así que la
   validación, la lectura del RFC y el guardado siguen igual. «Elegir por separado» muestra los dos campos. */
function prepararZonaEfirma(pref) {
    const caja = document.getElementById(pref + "-zona-efirma");
    if (!caja || !window.FCZona) { if (caja) caja.nextElementSibling.hidden = false; return; }
    const cer = document.getElementById(pref + "-cer"), key = document.getElementById(pref + "-key");
    const campos = caja.nextElementSibling;
    const z = FCZona.crear(caja, {
        acepta: ".cer,.key", varios: true, titulo: "Suelta aquí el .cer y el .key", detalle: "o haz clic para elegirlos (los dos a la vez)",
        alElegir: (archivos) => {
            const poner = (input, f) => { const dt = new DataTransfer(); dt.items.add(f); input.files = dt.files; input.dispatchEvent(new Event("change", { bubbles: true })); };
            const c = archivos.find(f => /\.cer$/i.test(f.name)), k = archivos.find(f => /\.key$/i.test(f.name));
            if (c) poner(cer, c);
            if (k) poner(key, k);
            pintar();
        }
    });
    const pintar = () => {
        const c = cer.files[0], k = key.files[0];
        z.estado(c && k ? "ok" : c || k ? "" : "", c || k ? (c ? "✓ " + c.name : "Falta el .cer") + " · " + (k ? "✓ " + k.name : "falta el .key") : "");
    };
    [cer, key].forEach(i => i.addEventListener("change", pintar));
    const otra = document.createElement("button");
    otra.type = "button"; otra.className = "zona-efirma-separado"; otra.textContent = "Elegir por separado";
    otra.addEventListener("click", () => { campos.hidden = !campos.hidden; otra.textContent = campos.hidden ? "Elegir por separado" : "Ocultar los campos"; });
    caja.appendChild(otra);
    // Al limpiar el formulario (value = "") la línea de estado también se limpia
    caja._pintar = pintar;
}
document.addEventListener("DOMContentLoaded", () => { prepararZonaEfirma("alta"); prepararZonaEfirma("editar"); });

/* ---------------------------------------------------------------- Leer constancias (varias a la vez) */
document.addEventListener("DOMContentLoaded", () => {
    const b = document.getElementById("btn-constancias"), dlg = document.getElementById("dlg-constancias");
    if (!b || !dlg) return;
    let zona = null;
    const estados = { alta: "Alta nueva", actualizado: "Actualizado", omitido: "Omitido", error: "No se pudo" };
    async function leer(archivos) {
        const fd = new FormData();
        archivos.forEach(f => fd.append("archivos", f));
        fd.append("alta", document.getElementById("cs-alta").checked ? "true" : "false");
        zona.estado("", "Leyendo " + archivos.length + " constancia(s)…");
        try {
            const r = await fetch(`${API_URL}/api/clientes/constancias`, { method: "POST", credentials: "include", body: fd });
            if (!r.ok) throw new Error(await Fiscontable.leerError(r));
            const d = await r.json(), s = d.resumen;
            zona.estado("ok", `✓ ${s.actualizado} actualizado(s), ${s.alta} alta(s) nueva(s)` + (s.omitido ? `, ${s.omitido} omitido(s)` : "") + (s.error ? `, ${s.error} con error` : "") + ".");
            document.getElementById("cs-resultado").innerHTML = '<table class="cf-tabla" style="width:100%"><tbody>' + d.resultados.map(x =>
                `<tr><td><b>${esc(x.nombre || x.archivo)}</b><br><small class="xml-tenue">${esc((x.rfc || "") + (x.tipo ? " · " + (x.tipo === "csf" ? "constancia" : "opinión") : "") + (x.fecha ? " del " + x.fecha.split("-").reverse().join("/") : ""))}</small></td>` +
                `<td>${esc(estados[x.estado] || x.estado)}${x.mensaje ? `<br><small class="xml-tenue">${esc(x.mensaje)}</small>` : ""}</td>` +
                `<td style="text-align:right">${x.obligaciones != null ? (x.mensuales ? x.mensuales + " mensuales" : "sin declaración mensual") : ""}</td></tr>`).join("") + "</tbody></table>";
            await cargarClientes();
        } catch (e) { zona.estado("error", e.message); }
    }
    b.addEventListener("click", () => {
        if (!zona) zona = FCZona.crear(document.getElementById("cs-zona"), { acepta: ".pdf", varios: true, titulo: "Suelta aquí las constancias y opiniones (PDF)", detalle: "o haz clic para elegirlas; hasta 300 a la vez", alElegir: leer });
        document.getElementById("cs-resultado").innerHTML = ""; zona.estado("", "");
        dlg.showModal();
    });
    dlg.addEventListener("click", e => { if (e.target.closest("[data-cerrar]") || e.target === dlg) dlg.close(); });
});


/* ---------------------------------------------------------------- traspasos (15-nov)
   Entregar una empresa a otra cuenta (PIN y código; la otra persona la acepta con su PIN), recibir las que te entregan,
   pasar todas las de Mi espacio al despacho en un clic y borrar todo de una empresa (PIN y su RFC escrito). */
async function apiJson(ruta, cuerpo) {
    const r = await fetch(`${API_URL}${ruta}`, { method: cuerpo ? "POST" : "GET", credentials: "include",
        headers: cuerpo ? { "Content-Type": "application/json" } : undefined, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
    if (!r.ok) throw new Error(await interpretarError(r));
    return r.json();
}
const campoDialogo = (id) => { const x = document.querySelector("dialog.fc-identidad[open] #" + id); return x ? x.value.trim() : ""; };

/* 20-nov-2026 (caso real del dueño: «no aparece algo de que se está migrando»): la misma caja muestra el avance de una entrega
   aceptada («Recibiendo 3 empresa(s) de …» con «2 de 3 listas»), se vuelve a preguntar sola cada pocos segundos mientras
   corre y desaparece al terminar (con un aviso de que ya llegaron). Si algo no pasó, queda una caja con «Ver qué pasó»
   (el estado de cada empresa en el plan de la migración) hasta que la ocultes o pasen 7 días. */
const ENT_SONDEO_MS = 4000, ENT_DIAS_FALLA = 7, LLAVE_ENT_OCULTAS = "fc:entregas-ocultas";
const entOcultas = () => { try { return JSON.parse(localStorage.getItem(LLAVE_ENT_OCULTAS) || "[]"); } catch (x) { return []; } };
function entOcultar(id) { try { localStorage.setItem(LLAVE_ENT_OCULTAS, JSON.stringify(entOcultas().concat(id).slice(-50))); } catch (x) { /* sin almacenamiento */ } }
const entCorriendo = new Set();

function cajaAvance(x, recibida) {
    const a = x.avance, n = a.total, hechas = a.listas + a.fallas, pct = n ? Math.round(hechas * 100 / n) : 0;
    const quien = recibida ? `de <b>${esc(x.quien)}</b>` : `a <b>${esc(x.destino)}</b>`;
    return `<div class="cli-traspaso cli-traspaso--curso" data-ent-curso="${x.id}"><span>` +
        `<span class="cli-traspaso__titulo">${recibida ? "Recibiendo" : "Entregando"} ${n} empresa(s) ${quien}… <b>(${hechas} de ${n} listas)</b></span>` +
        `<span class="cli-traspaso__barra" role="progressbar" aria-valuemin="0" aria-valuemax="${n}" aria-valuenow="${hechas}"><i style="width:${Math.max(pct, 4)}%"></i></span>` +
        `<small>Puede tardar unos minutos: pasa todo su historial (XML, documentos, Buzón, facturas). Quedan en ${esc(a.donde)}. Puedes seguir trabajando; te avisamos en la campana al terminar.</small>` +
        `</span></div>`;
}
function cajaFalla(x, recibida) {
    const a = x.avance, mal = a.empresas.filter(m => m.estado !== "ok"), n = a.total;
    const titulo = a.estado === "detenida" ? `Se detuvo el paso de las empresas ${recibida ? "de" : "que entregaste a"} ${esc(recibida ? x.quien : x.destino)}`
        : (a.listas ? `Pasaron ${a.listas} de ${n} empresas; ${mal.length} no` : `No se pudieron pasar las empresas ${recibida ? "de " + esc(x.quien) : "que entregaste a " + esc(x.destino)}`);
    const sigue = recibida ? `Las que no pasaron siguen en la cuenta de ${esc(x.quien)}: no se movió nada de ellas y te las puede volver a entregar.`
        : "Las que no pasaron siguen en tu cuenta: puedes volver a entregarlas.";
    return `<div class="cli-traspaso cli-traspaso--mal" data-ent-falla="${x.id}"><span><span class="cli-traspaso__titulo"><b>${titulo}</b></span>` +
        `<details class="cli-traspaso__detalle"><summary>Ver qué pasó</summary><ul>` +
        a.empresas.map(m => `<li><b>${esc(m.nombre)}</b> <span>${esc(m.rfc)}</span> — ${esc(m.estado === "pendiente" ? (a.estado === "detenida" ? "No alcanzó a pasar" : "En espera") : m.texto)}` +
            `${m.mensaje ? ": " + esc(m.mensaje) : ""}</li>`).join("") + `</ul><small>${sigue}</small></details></span>` +
        `<span class="cli-traspaso__acc"><button type="button" class="ui-btn ui-btn--secundario ui-btn--32" data-ent-ocultar="${x.id}">Ocultar</button></span></div>`;
}
const entReciente = (a) => !a.terminada || (Date.now() - new Date(a.terminada + "Z")) < ENT_DIAS_FALLA * 864e5;

async function pintarTraspasos() {
    const caja = document.getElementById("cli-traspasos");
    if (!caja || soloLectura) return;
    let d = { recibidas: [], enviadas: [], mis_cuentas: [] };
    try { d = await apiJson("/api/empresas/entregas"); } catch (x) { /* sin entregas */ }
    const pend = (d.recibidas || []).filter(e => e.estado === "pendiente");
    const e = espacioCli, personales = e && e.tipo === "personal" && e.despacho && !e.despacho.propia ? (clientesCache || []) : [];
    // 24-nov-2026 (auditoría del 21-nov, M6): con Mi espacio apagado, las empresas que la persona tenía en su cuenta personal
    // (de antes de entrar al despacho) no se veían en ningún lado. En Clientes del despacho se avisa y se ofrece traerlas.
    let mias = null;
    if (e && e.tipo === "despacho") {
        try { mias = await apiJson("/api/despacho/mis-empresas"); } catch (x) { mias = null; }
    }
    const traer = mias && (mias.empresas || []).length ? mias : null;
    // revisión a2bajo (24-nov-2026): las que ya pidió esperan al titular; el botón solo pide las que faltan
    const porPedir = traer ? traer.empresas.filter(x => !x.pendiente) : [];
    const ocultas = entOcultas(), todas = [...(d.recibidas || []).map(x => [x, true]), ...(d.enviadas || []).map(x => [x, false])];
    const vistas = new Set(), curso = [], fallas = [];
    todas.forEach(([x, rec]) => {
        if (!x.avance || vistas.has(x.id)) return;
        vistas.add(x.id);
        if (x.avance.estado === "en_curso") curso.push([x, rec]);
        else if ((x.avance.fallas || x.avance.estado === "detenida") && entReciente(x.avance) && !ocultas.includes(x.id)) fallas.push([x, rec]);
    });
    // Las que estaban pasando en esta página y ya terminaron: aviso y la lista de empresas al día
    const ahora = new Set(curso.map(([x]) => x.id));
    const acabaron = [...entCorriendo].filter(id => !ahora.has(id));
    entCorriendo.clear(); ahora.forEach(id => entCorriendo.add(id));
    const noPuede = d.no_puede_recibir;
    caja.innerHTML = curso.map(([x, rec]) => cajaAvance(x, rec)).join("") + pend.map(x => `<div class="cli-traspaso"><span><b>${esc(x.quien)}</b> te quiere entregar ${x.empresas.length} empresa(s): ` +
            `${esc(x.nombres.map(n => n.nombre).join(", "))}${x.nota ? ` <i>«${esc(x.nota)}»</i>` : ""}` +
            `<small>${noPuede ? esc(noPuede) : "Nada se mueve hasta que la aceptes con tu PIN."}</small></span>` +
            `<span class="cli-traspaso__acc">${noPuede ? "" : `<button type="button" class="ui-btn ui-btn--primario ui-btn--32" data-ent-aceptar="${x.id}">Ver y aceptar</button>`}` +
            `<button type="button" class="ui-btn ui-btn--secundario ui-btn--32" data-ent-rechazar="${x.id}">Rechazar</button></span></div>`).join("") +
        fallas.map(([x, rec]) => cajaFalla(x, rec)).join("") +
        (personales.length ? `<div class="cli-traspaso cli-traspaso--suave"><span>Tienes ${personales.length} empresa(s) en <b>Mi espacio</b>. ` +
            `¿Son del despacho «${esc(e.despacho.nombre)}»?</span><span class="cli-traspaso__acc"><button type="button" class="ui-btn ui-btn--secundario ui-btn--32" data-pasar-todas>` +
            `${e.despacho.agregar ? "Pasar todas al despacho" : "Pedir pasarlas al despacho"}</button></span></div>` : "") +
        (traer ? `<div class="cli-traspaso cli-traspaso--suave"><span>Tienes ${traer.empresas.length} empresa(s) en tu cuenta personal que aquí no se ven: ` +
            `<b>${esc(traer.empresas.slice(0, 3).map(x => x.alias).join(", "))}</b>${traer.empresas.length > 3 ? ` y ${traer.empresas.length - 3} más` : ""}.` +
            `<small>Son de cuando usabas Fiscontable con tu correo. ${!porPedir.length ? "Ya le pediste al titular que las traiga; falta que acepte."
                : traer.directo ? "Tráelas al despacho con todo su historial." : "Pídele al titular que las traiga al despacho con todo su historial."}</small></span>` +
            (porPedir.length ? `<span class="cli-traspaso__acc"><button type="button" class="ui-btn ui-btn--secundario ui-btn--32" data-traer-personales>` +
            `${traer.directo ? "Traerlas al despacho" : "Pedir traerlas"}</button></span>` : "") + `</div>` : "");
    caja.hidden = !caja.innerHTML;
    caja._entregas = d;
    caja._mias = traer;
    clearTimeout(caja._sondeo);
    if (curso.length) caja._sondeo = setTimeout(pintarTraspasos, ENT_SONDEO_MS);
    if (acabaron.length) {
        const x = todas.map(([t]) => t).find(t => t.id === acabaron[0]);
        const a = x && x.avance;
        if (a && !a.fallas && a.estado !== "detenida") mostrarAlerta("success", `Ya llegaron las empresas: ${a.empresas.map(m => m.nombre).join(", ")}.`);
        else if (a) mostrarAlerta("error", "No pasaron todas las empresas. Abre «Ver qué pasó» para saber por qué.");
        cargarClientes();
    }
    if (/[?&]entregas=1\b/.test(location.search) && !caja._abierta) {
        caja._abierta = true;
        if (pend.length && !noPuede) aceptarEntrega(pend[0].id);
        else if (!caja.hidden) caja.scrollIntoView({ block: "start", behavior: "smooth" });
    }
}
document.addEventListener("click", (ev) => {
    const a = ev.target.closest("[data-ent-aceptar]"), r = ev.target.closest("[data-ent-rechazar]"), p = ev.target.closest("[data-pasar-todas]");
    const o = ev.target.closest("[data-ent-ocultar]");
    if (o) { entOcultar(+o.dataset.entOcultar); pintarTraspasos(); return; }
    if (ev.target.closest("[data-traer-personales]")) { traerPersonales(); return; }
    if (a) aceptarEntrega(+a.dataset.entAceptar);
    else if (r) rechazarEntrega(+r.dataset.entRechazar);
    else if (p) pasarTodas();
});

async function entregarEmpresa(rfc) {
    const c = (clientesCache || []).find(x => x.rfc === rfc) || { alias: rfc };
    const destinoBien = () => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(campoDialogo("ent-destino"));
    /* 23-nov-2026 (el dueño: la entregó a otra cuenta suya que no es titular en su despacho; «no me dejó, está bien, pero me lo
       debió decir desde el principio»): en cuanto se escribe el correo se pregunta al servidor si ese destino puede recibirla
       (GET /api/empresas/entregar/revisar, solo lee, las mismas reglas que al final) y se dice el motivo debajo del campo.
       «Continuar» no deja pasar a pedir el PIN si no puede. Si la revisión no contesta, no se detiene: el servidor valida al final. */
    // La caja del motivo se ve desde el principio (con una ayuda): si apareciera al salir del campo, empujaría la casilla
    // de abajo justo cuando la persona le da clic (revisión del 23-nov)
    const AYUDA_REVISION = "Al escribir el correo te decimos aquí si esa cuenta puede recibirla.";
    let revision = null, turno = 0, espera = null;
    async function revisarDestino() {
        const valor = campoDialogo("ent-destino").toLowerCase(), caja = document.querySelector("dialog.fc-identidad[open] #ent-revision");
        if (!caja) return null;
        // El turno sube también al regresar a un correo ya revisado: así una revisión de otro correo que llegue tarde no
        // pinta su motivo debajo de este (revisión del 23-nov)
        const mio = ++turno;
        if (!destinoBien()) { revision = null; caja.className = "cli-ent-revision"; caja.textContent = AYUDA_REVISION; return null; }
        let r = revision && revision.valor === valor && revision.puede !== null ? revision : null;   // si no contestó, se vuelve a preguntar
        if (!r) {
            caja.className = "cli-ent-revision"; caja.textContent = "Revisando si esa cuenta puede recibirla…";
            try {
                const d = await apiJson(`/api/empresas/entregar/revisar?destino=${encodeURIComponent(valor)}&empresas=${encodeURIComponent(rfc)}`);
                r = { valor, puede: !!d.puede, texto: d.puede ? d.mensaje : d.motivo };
            } catch (x) { r = { valor, puede: null, texto: "" }; }
            if (mio !== turno) return revision;          // ya escribieron otra cosa: vale la revisión más nueva
            revision = r;
        }
        const campo = document.querySelector("dialog.fc-identidad[open] #ent-destino");
        if (campo) campo.setAttribute("aria-invalid", r.puede === false ? "true" : "false");
        if (r.puede === null) { caja.className = "cli-ent-revision"; caja.textContent = AYUDA_REVISION; return r; }
        caja.className = "cli-ent-revision " + (r.puede ? "cli-ent-revision--bien" : "cli-ent-revision--mal");
        caja.textContent = r.texto || (r.puede ? "Esa cuenta puede recibirla." : "Esa cuenta no puede recibirla.");
        return r;
    }
    const pendiente = Fiscontable.confirmarIdentidad("entregar_empresas", async (conf) => {
        if (!destinoBien()) throw new Error("Escribe el correo de la cuenta que la recibe.");
        await apiJson("/api/empresas/entregar", { empresas: [rfc], destino: campoDialogo("ent-destino"), nota: campoDialogo("ent-nota"), confirmacion: conf });
    }, { titulo: "Entregar " + (c.alias || rfc) + " a otra cuenta", boton: "Entregar",
         // 16-nov (el dueño): el código sale hasta que ya está el correo de destino y se confirmó que sale de esta cuenta
         validar: async () => {
             if (!destinoBien()) throw new Error("Escribe el correo de la cuenta que la recibe.");
             const rev = await revisarDestino();
             if (rev && rev.puede === false) throw new Error("Esa cuenta no puede recibirla (el motivo está debajo del correo). Escribe otro correo para seguir.");
             const si = document.getElementById("ent-seguro");
             if (!si || !si.checked) throw new Error("Marca la casilla para confirmar que la empresa saldrá de tu cuenta.");
         },
         resumen: '<p class="fc-identidad__aviso">Pasa con todo su historial (XML, documentos, Buzón, facturas) cuando la otra persona la acepte con su PIN. Hasta entonces no se mueve nada.</p>' +
            '<div class="ui-campo"><label class="ui-etiqueta" for="ent-destino">Correo de la cuenta que la recibe</label><input class="ui-input" id="ent-destino" type="email" autocomplete="off" placeholder="contador@despacho.mx" aria-describedby="ent-revision">' +
            '<p class="cli-ent-revision" id="ent-revision" role="status" aria-live="polite">Al escribir el correo te decimos aquí si esa cuenta puede recibirla.</p></div>' +
            '<label class="ui-campo"><span class="ui-etiqueta">Nota para quien la recibe (opcional)</span><input class="ui-input" id="ent-nota" maxlength="200" placeholder="Ya es tu cliente desde noviembre"></label>' +
            '<label class="ui-check"><input type="checkbox" id="ent-seguro"> Entiendo que ' + esc(c.alias || rfc) + " saldrá de mi cuenta cuando la acepten.</label>" });
    const campo = document.querySelector("dialog.fc-identidad[open] #ent-destino");
    if (campo) {
        campo.addEventListener("input", () => { clearTimeout(espera); espera = setTimeout(revisarDestino, 500); });
        campo.addEventListener("change", () => { clearTimeout(espera); revisarDestino(); });
        campo.addEventListener("blur", () => { clearTimeout(espera); revisarDestino(); });
    }
    const hecho = await pendiente;
    clearTimeout(espera);
    if (hecho) { mostrarAlerta("success", `Listo: ${c.alias || rfc} se entrega cuando la otra persona la acepte.`); pintarTraspasos(); }
}

// «¿Dónde las recibes?» de la ventana de recibir empresas: al cambiar de cuenta, el renglón de abajo dice dónde quedarán
// (14-dic-2026, auditoría de seguridad: antes iba como código en el propio selector, onchange)
document.addEventListener("change", (e) => {
    const sel = e.target;
    if (!sel || sel.id !== "ent-cuenta" || sel.tagName !== "SELECT") return;
    const dlg = sel.closest("dialog"), quedan = dlg && dlg.querySelector("#ent-quedan"), op = sel.selectedOptions[0];
    if (quedan && op) quedan.innerHTML = op.dataset.quedan || "";
});

async function aceptarEntrega(id) {
    const d = (document.getElementById("cli-traspasos")._entregas) || await apiJson("/api/empresas/entregas");
    const x = (d.recibidas || []).find(e => e.id === id);
    if (!x) return;
    const cuentas = d.mis_cuentas || [];
    if (!cuentas.length) { mostrarAlerta("error", d.no_puede_recibir || "Ahora no puedes recibir empresas."); return; }
    // 20-nov-2026: a dónde quedan, dicho antes del PIN; el despacho va primero (el servidor lo ordena) y sale elegido
    const quedan = (c) => `Quedarán <b>${esc(c.quedan || ("en " + c.nombre))}</b>.`;
    let res = null;
    const hecho = await Fiscontable.confirmarIdentidad("aceptar_entrega", async (conf) => {
        res = await apiJson(`/api/empresas/entregas/${id}/aceptar`, { cuenta_destino: campoDialogo("ent-cuenta"), confirmacion: conf });
    }, { titulo: "Recibir " + x.empresas.length + " empresa(s) de " + x.quien, boton: "Recibir",
         resumen: Fiscontable.resumenPresentacion({ aviso: "Pasan con todo su historial:", filas: x.nombres.map(n => ({ nombre: n.nombre, detalle: n.rfc })),
                                                    pie: "Nada se mueve hasta que escribas tu PIN. Puede tardar unos minutos: pasa todo su historial." }) +
            (cuentas.length > 1 ? '<label class="ui-campo"><span class="ui-etiqueta">¿Dónde las recibes?</span><select class="ui-input" id="ent-cuenta">' +
                cuentas.map((c, i) => `<option value="${esc(c.cuenta)}"${i ? "" : " selected"} data-quedan="${esc(quedan(c))}">${esc(c.nombre)}</option>`).join("") + "</select></label>"
                : `<input type="hidden" id="ent-cuenta" value="${esc(cuentas[0].cuenta)}">`) +
            `<p class="fc-identidad__aviso cli-ent-quedan" id="ent-quedan">${quedan(cuentas[0])}</p>` });
    if (hecho) {
        mostrarAlerta("success", `Listo: las empresas se están pasando con todo su historial y quedarán ${(res && res.quedan) || "en tu cuenta"}. Puede tardar unos minutos; aquí ves el avance.`);
        pintarTraspasos();
    }
}

async function rechazarEntrega(id) {
    if (!(await Fiscontable.confirmar({ titulo: "¿Rechazar la entrega?", texto: "Las empresas se quedan en la cuenta de quien te las quería entregar.", si: "Rechazar" }))) return;
    try { await apiJson(`/api/empresas/entregas/${id}/rechazar`, {}); pintarTraspasos(); }
    catch (x) { mostrarAlerta("error", x.message); }
}

async function pasarTodas() {
    const e = espacioCli, todas = (clientesCache || []).map(c => c.rfc);
    if (!e || !todas.length) return;
    const directo = e.despacho.agregar;
    if (!(await Fiscontable.confirmar({ titulo: `¿Pasar tus ${todas.length} empresas al despacho «${e.despacho.nombre}»?`, si: directo ? "Pasar todas" : "Mandar las solicitudes",
        texto: directo ? "Pasan con todo su historial (XML, documentos, Buzón, facturas) y dejan de estar en Mi espacio. El equipo las verá según sus permisos."
                       : "Le mandamos una solicitud al titular por cada una. Cuando las acepte, pasan con todo su historial." }))) return;
    try {
        const r = await apiJson("/api/despacho/pasar", { rfcs: todas });
        const ok = r.resultados.filter(x => x.ok), mal = r.resultados.filter(x => !x.ok);
        mostrarAlerta(mal.length ? "error" : "success", (ok.length ? (directo ? `${ok.length} empresa(s) ya están en el despacho.` : `Mandamos ${ok.length} solicitud(es) al titular.`) : "") +
            (mal.length ? " No pasaron: " + mal.map(x => x.rfc + " (" + x.motivo + ")").join(", ") : ""));
        await cargarClientes(); pintarTraspasos();
    } catch (x) { mostrarAlerta("error", x.message); }
}

// 24-nov-2026 (auditoría del 21-nov, M6): traer al despacho las empresas de la cuenta personal (Mi espacio apagado).
// Quien puede agregar empresas al despacho las pasa directo; los demás mandan una solicitud por cada una al titular.
async function traerPersonales() {
    const r = (document.getElementById("cli-traspasos") || {})._mias;
    const lista = ((r && r.empresas) || []).filter(x => !x.pendiente), directo = r && r.directo;
    if (!lista.length) return;
    if (!(await Fiscontable.confirmar({ titulo: `¿Traer ${lista.length} empresa(s) de tu cuenta personal al despacho «${r.despacho}»?`,
        si: directo ? "Traerlas" : "Mandar las solicitudes",
        texto: (directo ? "Pasan con todo su historial (XML, documentos, Buzón, facturas) y dejan de estar en tu cuenta personal. El equipo las verá según sus permisos."
                        : "Le mandamos al titular una solicitud por cada una. Cuando las acepte, pasan con todo su historial.") +
               " Empresas: " + lista.map(x => x.alias + " (" + x.rfc + ")").join(", ") + "." }))) return;
    try {
        const x = await apiJson("/api/despacho/pasar", { rfcs: lista.map(e => e.rfc) });
        const bien = x.resultados.filter(y => y.ok), mal = x.resultados.filter(y => !y.ok);
        mostrarAlerta(mal.length ? "error" : "success", (bien.length ? (x.directo ? `${bien.length} empresa(s) ya están en el despacho.` : `Mandamos ${bien.length} solicitud(es) al titular.`) : "") +
            (mal.length ? " No pasaron: " + mal.map(y => y.rfc + " (" + y.motivo + ")").join(", ") : ""));
        await cargarClientes(); pintarTraspasos();
    } catch (x) { mostrarAlerta("error", x.message); }
}

async function borrarTodo(rfc) {
    const c = (clientesCache || []).find(x => x.rfc === rfc) || { alias: rfc };
    const hecho = await Fiscontable.confirmarIdentidad("borrar_todo_empresa", async (conf) => {
        if (campoDialogo("bt-rfc").toUpperCase() !== rfc) throw new Error("Escribe el RFC " + rfc + " para confirmar.");
        await apiJson(`/api/empresas/${encodeURIComponent(rfc)}/borrar-todo`, { rfc_escrito: campoDialogo("bt-rfc"), confirmacion: conf });
    }, { titulo: "Borrar todo de " + (c.alias || rfc), boton: "Borrar todo", peligro: true,
         resumen: '<p class="fc-identidad__aviso">Se borra la empresa y <b>todo su historial</b>: XML, documentos, retenciones, Buzón, declaraciones, facturas y sus archivos. ' +
            "Si tenía timbres, regresan a los de tu cuenta. <b>No se puede deshacer.</b> Si solo quieres sacarla de tu directorio, usa «Quitar del directorio».</p>" +
            '<label class="ui-campo"><span class="ui-etiqueta">Escribe su RFC para confirmar</span><input class="ui-input" id="bt-rfc" autocomplete="off" placeholder="' + esc(rfc) + '"></label>' });
    if (hecho) { mostrarAlerta("success", `Se borró ${c.alias || rfc} con todo su historial.`); await cargarClientes(); }
}


/* Empresa con e.firma = automática (15-nov): se dice qué quedó encendido para la madrugada y se ofrece bajar ya. */
async function ofrecerDescargaAhora(rfc, alias, automatico) {
    const lista = automatico.join(", ").replace(/, ([^,]*)$/, " y $1");
    const xml = automatico.some(a => a.indexOf("XML") >= 0);
    // 16-nov (el dueño): decir qué periodo se baja de fábrica y dejar cambiarlo ahí mismo (antes: «Descargar ahora»)
    const ir = await Fiscontable.confirmar({ titulo: `${alias || rfc} ya quedó automática`,
        texto: `Fiscontable ya se encarga de ${lista}. No tienes que hacer nada más.` +
            (xml ? " Las descargas inician en automático: el mes en curso se pide en este momento y lo anterior, de madrugada." : "") +
            " Puedes cambiar estos ajustes cuando quieras en Configuración › Lo automático" + (xml ? ", o aquí mismo en su ficha › Descarga de XML." : "."),
        si: xml ? "Ver o cambiar el periodo" : "Entendido", no: "Listo", solo: !xml });
    if (ir && xml) { await cargarClientes(); abrirModalEditar(rfc, "xml"); }
}


/* Abre la ficha de esa empresa en «Accesos» con el campo de la CIEC (o de la e.firma) listo para escribir (23-nov-2026). */
function abrirAcceso(rfc, campo) {
    abrirModalEditar(rfc, "accesos");
    if (rfcEnEdicion === rfc) enfocarAcceso(campo);
}
function enfocarAcceso(campo) {
    const caja = document.getElementById(campo === "ciec" ? "editar-ciec" : "editar-efirma");
    let el = null;
    if (campo === "ciec") el = document.getElementById("editar-ciec-valor");
    else {
        const form = document.getElementById("editar-efirma-form"), reemplazar = document.getElementById("btn-reemplazar-efirma");
        const zona = document.getElementById("editar-zona-efirma");          // la zona para soltar el .cer y el .key (FCZona)
        const enZona = zona && zona.querySelector('[tabindex]:not([tabindex="-1"]), button, [role="button"]');
        el = form && !form.classList.contains("hidden") ? (enZona || document.getElementById("editar-cer"))
            : (reemplazar && !reemplazar.closest("[hidden]") ? reemplazar : null);
    }
    // Después de pintar la ficha (la ventana acaba de abrir): que se vea el campo y quede listo para escribir
    requestAnimationFrame(() => {
        const ver = caja || el;
        if (ver) ver.scrollIntoView({ block: "center", behavior: "auto" });
        if (el) { try { el.focus({ preventScroll: true }); } catch (x) { el.focus(); } }
        if (caja) { caja.classList.remove("ficha-caja--resaltar"); void caja.offsetWidth; caja.classList.add("ficha-caja--resaltar"); }
    });
}

// Antes iba en línea en el botón de la fila (17-nov: las páginas ya no llevan código en línea)
function abrirAccesosDeFila() { abrirAcceso(this.dataset.rfc, "efirma"); }
