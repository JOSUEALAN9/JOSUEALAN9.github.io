/*
 * herramientas/buzon/buzon.js — Buzón Tributario de todas las empresas.
 *
 * "Todas mis empresas": lo que hay que atender en cada una (nuevos, cancelaciones por responder con
 * su fecha límite, notificaciones pendientes) y el estado de la última revisión; "Revisar ahora".
 * "Por empresa": comunicados (contenido completo, categoría, estado en el SAT y en Fiscontable),
 * solicitudes de cancelación (con el CFDI de tu biblioteca), notificaciones (pendientes sin abrir y
 * notificadas con sus PDF), archivados y el historial de revisiones.
 * 3-dic-2026 (pase 48 I, el dueño: «así, como en Descarga masiva»): en «Por empresa», el selector «Contraseña | e.firma»
 * (assets/js/comun/acceso-sat.js) en la cabecera de la empresa y «Revisar ahora» usa lo elegido (antes, un botón aparte
 * «Con contraseña»). Se recuerda por persona (acceso_buzon). «Todas mis empresas» sigue solo con e.firma.
 */
(function () {
    "use strict";
    var API = Fiscontable.API;
    var esc = Fiscontable.escapar;
    var $ = function (id) { return document.getElementById(id); };
    var E = { panel: null, vista: "todas", rfc: null, detalle: null, seccion: "comunicados", abierto: null, reloj: null, trabajo: null, ciecJob: null, elegidas: {}, bus: null };
    // 3-dic-2026 (pase 48 I): cómo entrar al SAT en «Revisar ahora» de una empresa
    E.acceso = window.FcAcceso ? FcAcceso.crear({ clave: "acceso_buzon", alCambiar: function () { pintarRevisarUna(); respaldoBuzon(); } }) : null;
    function conCiec() { return !!(E.acceso && E.acceso.valor() === "ciec"); }
    var URL_BUZON_SAT = "https://wwwmat.sat.gob.mx/personas/iniciar-sesion";
    var URL_CANCELACION_SAT = "https://portalcfdi.facturaelectronica.sat.gob.mx/";
    var PRIORIDAD = { 1: "alta", 2: "media", 3: "baja" };

    function m(v) { return Number(v || 0).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
    function fechaHora(iso) {
        if (!iso) return "";
        var d = new Date(iso.length > 10 && !/Z$/.test(iso) ? iso + "Z" : iso);
        return d.toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" }) + " " + d.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" });
    }
    function fechaLocal(iso) {          // fechas del SAT (hora de México, sin zona)
        if (!iso) return "";
        var d = new Date(iso.length === 10 ? iso + "T12:00:00" : iso);
        var t = d.toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" });
        return iso.length > 10 ? t + " " + iso.slice(11, 16) : t;
    }
    function diaSemana(iso) { return new Date(iso + "T12:00:00").toLocaleDateString("es-MX", { weekday: "short", day: "numeric", month: "short" }); }
    function hoy() { return new Date().toISOString().slice(0, 10); }
    function aviso(html, tipo) { if (window.Fiscontable && Fiscontable.avisoBien && Fiscontable.avisoBien($("aviso"), html, tipo === "ok" ? true : tipo ? false : undefined)) return; var a = $("aviso"); a.innerHTML = html || ""; a.className = "bz-aviso" + (tipo ? " bz-aviso--" + tipo : ""); a.hidden = !html; }

    async function api(ruta, metodo, cuerpo) {
        var r;
        try {
            r = await fetch(API + ruta, { method: metodo || "GET", credentials: "include",
                headers: cuerpo ? { "Content-Type": "application/json" } : undefined, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
        } catch (e) { r = null; }
        if (!r || !r.ok) throw new Error(await Fiscontable.leerError(r));
        return r.json();
    }

    // ------------------------------------------------------------------ arranque
    async function arrancar() {
        if (!(await Fiscontable.exigirModulo("buzon"))) return;
        Fiscontable.perfil().then(function (pf) { E.puedeCancelar = ((pf && pf.modulos_permitidos) || []).indexOf("cancelaciones") !== -1; });
        try { E.respaldo = !!((await Fiscontable.perfil()) || {}).modo_respaldo; } catch (e) { /* */ }
        await cargarPanel();
        var activa = null;
        try { activa = await Fiscontable.empresaActiva(); } catch (e) { /* sin empresa */ }
        var con = E.panel.empresas.filter(function (e) { return e.efirma; });
        E.rfc = (activa && E.panel.empresas.some(function (e) { return e.rfc === activa.rfc; })) ? activa.rfc : (con[0] || E.panel.empresas[0] || {}).rfc || null;
        var h = location.hash.replace("#", "");
        // 4-dic-2026 (revisión del pase 49 D1): #empresa=… solo si es una de las empresas que esta persona ve en el Buzón (si no, la
        // franja «Trabajando con…» diría un RFC ajeno); si no, la de siempre
        if (h.indexOf("empresa=") === 0) {
            var deHash = decodeURIComponent(h.slice(8)).toUpperCase();
            if (E.panel.empresas.some(function (e) { return e.rfc === deHash; })) E.rfc = deHash;
            verVista("empresa");
        }
        else if (h === "todas" || !activa || E.rfc !== activa.rfc) verVista("todas");
        else verVista("empresa");                 // M-07: entra directo en la empresa de la barra de arriba
        if (E.panel.trabajo && E.panel.trabajo.estado === "procesando") vigilarTrabajo(E.panel.trabajo.job_id);
    }

    async function cargarPanel() {
        try { E.panel = await api("/api/buzon"); } catch (e) { aviso(esc(e.message), "error"); return; }
        var sel = $("frecuencia");
        sel.innerHTML = Object.keys(E.panel.frecuencias).sort(function (a, b) { return (+a || 99) - (+b || 99); })
            .map(function (k) { return '<option value="' + k + '"' + (+k === E.panel.frecuencia ? " selected" : "") + ">" + esc(E.panel.frecuencias[k]) + "</option>"; }).join("");
        // 22-nov-2026 (auditoría despacho-4): vale para los buzones de todo el despacho; solo el titular la cambia
        sel.disabled = E.panel.puede_frecuencia === false;
        sel.title = sel.disabled ? (E.panel.motivo_frecuencia || "Lo decide el titular del despacho.") : "";
        $("caja-diagnostico").hidden = !E.panel.es_admin;
        pintarResumen();
        pintarEmpresas();
        pintarSelectorEmpresa();
        if (E.panel.es_admin) cargarDiagnosticos();
    }

    // 4-dic-2026 (pase 49 D1): en «Todas mis empresas» no salen «Cambiar empresa» ni «Contraseña | e.firma» (la tabla trae sus
    // casillas); el botón verde es el mismo sitio en las dos vistas: «Revisar ahora» o «Revisar ahora (3)» con las marcadas
    function cabezaVista(v) {
        if (E.sel) E.sel.mostrar(v === "empresa");
        if (E.acceso) E.acceso.el.hidden = v !== "empresa";
        $("btn-revisar-una").hidden = v !== "empresa";
        $("btn-revisar").hidden = v !== "todas";
    }

    function verVista(v) {
        E.vista = v;
        document.querySelectorAll("[data-vista]").forEach(function (b) { b.setAttribute("aria-selected", b.dataset.vista === v ? "true" : "false"); });
        $("vista-todas").hidden = v !== "todas";
        $("vista-empresa").hidden = v !== "empresa";
        cabezaVista(v);
        try { history.replaceState(null, "", v === "empresa" && E.rfc ? "#empresa=" + encodeURIComponent(E.rfc) : location.pathname); } catch (e) { /* */ }
        if (v === "empresa") cargarEmpresa();
    }

    // ------------------------------------------------------------------ todas mis empresas
    function pintarResumen() {
        var r = E.panel.resumen;
        var tarjetas = [
            // 19-nov-2026: con la fecha en que la más próxima se tiene por notificada si no se abre (arts. 134 fr. I y 17-K CFF)
            { n: r.pendientes, t: "Notificaciones pendientes", d: r.pendientes && r.limite_notificacion ? "Sin abrir en el SAT. Si no se abre, la más próxima se tiene por notificada el " + diaSemana(r.limite_notificacion) : "Sin abrir en el SAT", c: "roja" },
            { n: r.cancelaciones, t: "Cancelaciones por responder", d: "Dentro del plazo de 3 días hábiles", c: "ambar" },
            { n: r.por_atender, t: "Nuevos por ver", d: "Comunicados y notificaciones", c: "azul" },
            // 22-nov-2026 (auditoría sat_modulos-1 y -4): una revisión incompleta cuenta aquí; y las apagadas se dicen
            { n: r.errores, t: "Revisiones con error", d: [r.sin_efirma ? r.sin_efirma + " empresa(s) sin e.firma guardada" : "", r.apagadas ? r.apagadas + " con la revisión automática apagada" : ""].filter(Boolean).join(" · ") || (r.errores ? "Revisiones incompletas o que no se pudieron hacer" : "Todo se pudo revisar"), c: r.errores ? "roja" : "gris" }
        ];
        // 24-nov-2026 (auditoría de Fable, hallazgo 1): las que llegaron «Sin carpetas» y falta confirmar en el SAT (ámbar)
        if (r.por_confirmar) tarjetas.push({ n: r.por_confirmar, t: "Sin carpetas por confirmar", d: "El SAT no enseñó sus carpetas. Revísalas en el SAT y confírmalo en su renglón", c: "ambar" });
        $("resumen").innerHTML = tarjetas.map(function (x) {
            // 18-nov: la explicación de cada cifra sale al pasar el cursor; visible solo la que avisa de algo (empresas sin e.firma)
            var avisa = (x.t === "Revisiones con error" && (r.sin_efirma || r.apagadas)) || (x.t === "Notificaciones pendientes" && x.n && r.limite_notificacion) || x.t === "Sin carpetas por confirmar";
            return '<div class="bz-tarjeta bz-tarjeta--' + (x.n ? x.c : "gris") + '" title="' + esc(x.d) + '"><strong>' + x.n + "</strong><span>" + x.t + "</span>" + (avisa ? "<small>" + esc(x.d) + "</small>" : "") + "</div>";
        }).join("");
    }

    // 4-dic-2026 (pase 49, el dueño: el buscador común por nombre o RFC en toda lista de empresas): el texto lo filtra
    // assets/js/comun/buscar-empresas.js sobre lo pintado (sin acentos, «N de M»); aquí solo «Solo lo que hay que atender». Lo
    // elegido se guarda aparte (E.elegidas): antes, al buscar, las marcadas que dejaban de verse se desmarcaban
    function filtradas() {
        var solo = $("solo-atender").checked;
        return E.panel.empresas.filter(function (e) {
            return !solo || !!(e.nuevos || e.pendientes || e.cancelaciones || e.estado === "error" || e.por_confirmar);
        });
    }

    function estadoRevision(e) {
        if (!e.efirma) return '<span class="bz-sello bz-sello--gris">Sin e.firma</span><br><a class="bz-liga" href="/clientes/?editar=' + encodeURIComponent(e.rfc) + '">Guardarla en Mis clientes</a>';
        if (e.estado === "revisando") return '<span class="bz-sello bz-sello--azul">Revisando…</span>';
        var t = e.ultima_revision ? fechaHora(e.ultima_revision) : "Nunca";
        var sello = e.estado === "error" ? '<span class="bz-sello bz-sello--roja">' + (e.incompleta ? "Incompleta" : "Error") + "</span> " : e.estado === "ok" ? '<span class="bz-sello bz-sello--verde">OK</span> ' :
            e.por_confirmar ? '<span class="bz-sello bz-sello--ambar">Sin carpetas</span> ' : "";
        // 24-nov-2026 (auditoría de Fable, hallazgo 1): «Sin carpetas · confírmalo en el SAT» queda en ámbar hasta que el titular
        // (o el administrador) confirme en el SAT que esa empresa no tiene notificaciones; nunca se abre nada desde aquí
        var confirmar = e.por_confirmar ? '<br><small class="bz-tenue">Confírmalo en el SAT: entra a su Buzón y revisa «Mis notificaciones».</small>' +
            (E.panel.puede_apagar !== false ? '<br><button type="button" class="bz-liga" data-confirmar-vacia="' + esc(e.rfc) + '" data-nombre="' + esc(e.alias || e.rfc) +
                '">Confirmé en el SAT que no tiene notificaciones</button>' : '<br><small class="bz-tenue">Lo confirma el titular del despacho.</small>') :
            e.estado === "ok" && e.vacia_confirmo && (e.mensaje || "").indexOf("Sin notificaciones") !== -1 ?
                '<br><small class="bz-tenue">Sin notificaciones: lo confirmó ' + esc(e.vacia_confirmo) + (e.vacia_confirmo_en ? " el " + esc(fechaHora(e.vacia_confirmo_en)) : "") + " en el SAT</small>" : "";
        return sello + "<small>" + t + "</small>" + (e.estado === "error" && e.mensaje ? '<br><small class="bz-error">' + esc(e.mensaje) + "</small>" : "") + confirmar +
            (e.proxima && e.activo ? "<br><small>Próxima: " + (e.proxima === "esta noche" || e.proxima === "hoy" ? "hoy" : fechaLocal(e.proxima)) + "</small>" : "");
    }

    function pintarEmpresas() {
        var filas = filtradas();
        $("empresas").innerHTML = filas.length ? filas.map(function (e) {
            var canc = e.cancelaciones ? '<b class="bz-ambar">' + e.cancelaciones + "</b> · vence " + esc(diaSemana(e.limite_cancelacion)) : '<span class="bz-tenue">—</span>';
            return '<tr data-rfc="' + esc(e.rfc) + '"' + (e.efirma ? "" : ' class="bz-sin-efirma"') + ">" +
                '<td class="bz-check"><input type="checkbox" class="bz-elegir" value="' + esc(e.rfc) + '"' + (e.efirma ? (E.elegidas[e.rfc] ? " checked" : "") : " disabled") + ' aria-label="Elegir ' + esc(e.rfc) + '"></td>' +
                '<td><button type="button" class="bz-empresa-btn" data-abrir="' + esc(e.rfc) + '"><b>' + esc(e.alias || e.rfc) + "</b><small>" + esc(e.rfc) + "</small></button></td>" +
                '<td class="num">' + (e.nuevos ? '<span class="bz-cuenta">' + e.nuevos + "</span>" : '<span class="bz-tenue">0</span>') + "</td>" +
                "<td>" + canc + "</td>" +
                '<td class="num">' + (e.pendientes ? '<span class="bz-cuenta bz-cuenta--roja">' + e.pendientes + "</span>" +
                    (e.limite_notificacion ? '<small class="bz-limite" title="Si no se abre, se tiene por notificada ese día">hasta ' + esc(diaSemana(e.limite_notificacion)) + "</small>" : "")
                    : '<span class="bz-tenue">0</span>') + "</td>" +
                "<td>" + estadoRevision(e) + "</td>" +
                // 22-nov-2026 (sat_modulos-4): en un despacho solo el titular apaga la revisión de una empresa
                '<td><label class="bz-switch"' + (e.activo && e.efirma && E.panel.puede_apagar === false ? ' title="Solo el titular del despacho puede apagarla"' : "") +
                '><input type="checkbox" data-activo="' + esc(e.rfc) + '"' + (e.activo && e.efirma ? " checked" : "") +
                (!e.efirma || (e.activo && E.panel.puede_apagar === false) ? " disabled" : "") +
                ' aria-label="Revisión automática de ' + esc(e.alias || e.rfc) + '"><span></span></label></td>' +
                '<td><button type="button" class="bz-btn" data-abrir="' + esc(e.rfc) + '">Abrir</button></td></tr>';
        }).join("") : '<tr><td colspan="8" class="bz-vacio">' + (E.panel.empresas.length ? "Nada coincide con el filtro." : "Aún no tienes empresas en Mis clientes.") + "</td></tr>";
        if (E.bus) E.bus.aplicar();
        actualizarBotonRevisar();
    }

    function elegidas() {
        return ((E.panel && E.panel.empresas) || []).filter(function (e) { return e.efirma && E.elegidas[e.rfc]; }).map(function (e) { return e.rfc; });
    }
    function actualizarBotonRevisar() {
        var n = elegidas().length, b = $("btn-revisar");
        b.disabled = !n || !!E.trabajo;
        b.title = E.trabajo ? "Ya hay una revisión en curso" : (n ? "" : "Marca al menos una empresa");   // 22-nov-2026: dice por qué
        b.textContent = n ? "Revisar ahora (" + n + ")" : "Revisar ahora";
    }

    async function cargarDiagnosticos() {
        try {
            var r = await api("/api/admin/buzon/diagnosticos");
            $("caja-diagnosticos").hidden = !r.diagnosticos.length;
            $("diagnosticos").innerHTML = r.diagnosticos.slice(0, 15).map(function (d) {
                return '<li><button type="button" class="bz-liga" data-diag="' + esc(d.nombre) + '">' + esc(d.nombre) + "</button> <small>" +
                    d.archivos + " archivos · " + esc(d.pasos.join(", ")) + "</small></li>";
            }).join("");
        } catch (e) { /* no es admin o no hay */ }
    }

    // ------------------------------------------------------------------ revisar ahora
    async function revisar(rfcs) {
        try {
            var t = await api("/api/buzon/revisar", "POST", { rfcs: rfcs, diagnostico: $("con-diagnostico").checked });
            // 24-nov-2026 (sat_modulos-8): si alguna ya se estaba revisando (la pidió otra persona del despacho), se dice y
            // se sigue esa revisión; ya no sale «Ya hay una revisión del buzón en curso» por las empresas de los demás
            aviso(t.aviso ? esc(t.aviso) : "");
            vigilarTrabajo(t.job_id, t);
        } catch (e) { aviso(esc(e.message), "error"); }
    }

    function pintarTrabajo(t) {
        var r = t.renglones || [];
        var listos = r.filter(function (x) { return ["ok", "parcial", "sin_confirmar", "incompleta", "error", "cancelado"].indexOf(x.estado) !== -1; }).length;
        $("progreso").hidden = false;
        var abrir = t.tipo === "buzon_abrir";
        $("progreso-titulo").textContent = abrir ? (t.estado === "procesando" ? "Abriendo la notificación…" : "Apertura terminada")
            : (t.estado === "procesando" ? "Revisando el buzón…" : "Revisión terminada");
        $("progreso-cuenta").textContent = listos + " de " + r.length;
        var NOM = { en_fila: "En fila", revisando: abrir ? "Abriendo en el SAT…" : "Revisando…", ok: "Listo", parcial: "Listo con avisos", sin_confirmar: "Listo: confírmalo en el SAT", incompleta: "Incompleta", error: "Error", cancelado: "Detenido" };
        $("progreso-lista").innerHTML = r.map(function (x) {
            return '<li class="bz-progreso__' + esc(x.estado) + '"><b>' + esc(x.alias || x.rfc) + "</b>" + (x.folio ? " · folio <code>" + esc(x.folio) + "</code>" : "") + " " + esc(NOM[x.estado] || x.estado) +
                (x.mensaje ? " · <small>" + esc(x.mensaje) + "</small>" : "") + "</li>";
        }).join("") + (t.tiene_diagnostico && t.estado !== "procesando" ? '<li>El ZIP con el diagnóstico quedó en <button type="button" class="bz-liga" id="ver-descargas">Descargas</button>.</li>' : "");
    }

    function vigilarTrabajo(jobId, inicial) {
        E.trabajo = jobId;
        actualizarBotonRevisar();
        pintarRevisarUna();
        if (inicial) pintarTrabajo(inicial);
        clearInterval(E.reloj);
        E.reloj = setInterval(async function () {
            var t;
            try { t = await api("/api/buzon/trabajo?job_id=" + encodeURIComponent(jobId)); } catch (e) { return; }
            if (!t || !t.job_id) return;
            pintarTrabajo(t);
            if (t.estado !== "procesando") {
                clearInterval(E.reloj);
                E.trabajo = null;
                E.elegidas = {};                         // como antes: al terminar la revisión, la lista sale sin marcas
                pintarRevisarUna();
                await cargarPanel();
                if (E.vista === "empresa") cargarEmpresa();
            }
        }, 4000);
    }

    // ------------------------------------------------------------------ por empresa
    // 4-dic-2026 (pase 49 D1): ya no hay lista propia (repetía la empresa de la barra): «Cambiar empresa ▾» en la fila del título
    // (comun/cambiar-empresa.js), solo para este trabajo; si no es la de la barra, barra.js pone la franja «Trabajando con…»
    function pintarSelectorEmpresa() {
        if (!E.sel || !E.rfc) return;
        var e = E.panel.empresas.filter(function (x) { return x.rfc === E.rfc; })[0] || {};
        E.sel.poner(E.rfc, e.alias || E.rfc);
    }

    async function cargarEmpresa() {
        if (!E.rfc) { $("contenido").innerHTML = '<p class="bz-vacio">Agrega empresas en Mis clientes.</p>'; return; }
        pintarSelectorEmpresa();
        // (revisión del pase 49 D1) si mientras contesta se cambió de empresa, lo que llegue tarde no pinta otra empresa debajo de
        // la franja (ni deja sus folios para la que está a la vista)
        var pedida = E.rfc, detalle;
        // 7-dic-2026 (revisión de Fable, pase 49 D1): mientras contesta (o si falla), lo de la empresa anterior no se queda a la
        // vista debajo del nombre de la nueva (sus comunicados y notificaciones, con sus botones)
        if (E.detalle && E.detalle.empresa && E.detalle.empresa.rfc !== pedida) {
            $("pestanas").innerHTML = ""; $("tabla-bz").hidden = true; $("empresa-estado").innerHTML = "";
            $("contenido").innerHTML = '<p class="bz-vacio">Cargando…</p>';
        }
        try { detalle = await api("/api/buzon/empresas/" + encodeURIComponent(pedida)); }
        catch (e) { if (pedida === E.rfc) { aviso(esc(e.message), "error"); if ($("contenido").textContent === "Cargando…") $("contenido").innerHTML = '<p class="bz-vacio">No se pudo cargar esta empresa.</p>'; } return; }
        if (pedida !== E.rfc || E.vista !== "empresa") return;
        E.detalle = detalle;
        var e = E.detalle.empresa || {};
        $("empresa-estado").innerHTML = estadoRevision(e);
        // 3-dic-2026 (pase 48 I): sin e.firma guardada, Contraseña (sin error); todas las del Buzón están dadas de alta. Solo al
        // cambiar de empresa: al terminar una revisión no se le cambia lo que escogió
        if (E.acceso && E.accesoRfc !== E.rfc) { E.accesoRfc = E.rfc; E.acceso.empresa({ rfc: E.rfc, efirma: !!e.efirma, alta: true }); }   // (M2) por empresa
        pintarRevisarUna();
        pintarPestanas();
        pintarSeccion();
        respaldoBuzon();
    }

    // «Revisar ahora» de la empresa: con la e.firma guardada o con la contraseña (pide captcha), según el selector
    function pintarRevisarUna() {
        var b = $("btn-revisar-una"), e = (E.detalle && E.detalle.empresa) || {};
        if (conCiec()) {
            b.disabled = !!E.ciecJob;
            b.title = E.ciecJob ? "Ya hay una revisión con contraseña en curso" : "Con la contraseña del SAT: pide captcha. Solo se lee; nada se abre.";
            return;
        }
        b.disabled = !e.efirma || !!E.trabajo;
        // 22-nov-2026 (barrido de botones): deshabilitado, dice por qué
        b.title = !e.efirma ? "Primero guarda la e.firma de esta empresa en Clientes" : (E.trabajo ? "Ya hay una revisión en curso" : "");
    }

    // 2-dic-2026 (pase 48 D): CIEC de respaldo si la e.firma falla (el backend dice si se ofrece). 3-dic-2026 (pase 48 I): solo
    // con e.firma elegida; «Usar contraseña» cambia el selector a Contraseña y abre la misma ventana que «Revisar ahora»
    function respaldoBuzon() {
        var caja = $("buzon-respaldo");
        if (!window.FcConContrasena || !E.rfc || E.vista !== "empresa" || conCiec()) { caja.hidden = true; return; }
        var e = (E.detalle && E.detalle.empresa) || {};
        FcConContrasena.respaldo(caja, { rfc: E.rfc, tramite: "buzon", texto: e.estado === "error" ? e.mensaje : "",
            abrir: function (info) { if (E.acceso) E.acceso.poner("ciec"); revisarCiec(info); } }).then(function () { if (conCiec()) caja.hidden = true; });
    }

    // ------------------------------------------------------------------ 2-dic-2026 (pase 48 D): con contraseña
    async function ciecGuardada(rfc) {
        try {
            var r = await fetch(API + "/api/clientes/" + encodeURIComponent(rfc) + "/efirma-estado", { credentials: "include" });
            return r.ok ? !!(await r.json()).ciec_guardada : false;
        } catch (e) { return false; }
    }

    async function revisarCiec(info) {
        if (!E.rfc || !window.FcConContrasena) return;
        var rfc = E.rfc, emp = (E.panel.empresas.filter(function (x) { return x.rfc === rfc; })[0]) || {};
        var guardada = info ? !!info.ciec_guardada : await ciecGuardada(rfc);
        FcConContrasena.abrir({
            rfc: rfc, nombre: emp.alias || rfc, que: "Buzón: solo leer", guardada: guardada,
            nota: "El SAT pide un captcha. Se lee el Buzón y se bajan los PDF de las ya notificadas; ninguna se abre.",
            enviar: async function (ciec) {
                var r = await FcConContrasena.pedir("/api/buzon/revisar-ciec", { rfcs: [rfc], ciec: ciec });
                return (r.trabajos || []).map(function (t) { return t.job_id; });
            },
            alEmpezar: function (jobs) {
                aviso("Revisando el Buzón de " + esc(emp.alias || rfc) + " con la contraseña. Escribe el captcha cuando aparezca.", "ok");
                E.ciecJob = jobs[0] || null;
                pintarRevisarUna();
                vigilarCiec(jobs[0], rfc, emp.alias || rfc);
            }
        });
    }

    // 7-dic-2026 (revisión de Fable del pase 48): el resultado dice de qué empresa es (nombre): si la persona cambió de empresa
    // mientras corría, «Con contraseña. Sin notificaciones…» o «El SAT marcó contraseña incorrecta…» salían sin decir de cuál
    function vigilarCiec(jobId, rfc, nombre) {
        if (!jobId) return;
        var dicho = "", de = esc(nombre || rfc) + ": ";
        var reloj = setInterval(async function () {
            try {
                var t = await api("/api/trabajos/" + encodeURIComponent(jobId));
                if (t.estado === "procesando") {
                    // 2-dic-2026 (pase 48 H, el dueño: «no se rechazan, se ponen en fila»): si espera a otro trámite con
                    // contraseña de la misma persona, se dice (el texto del backend: core/fila.EN_FILA)
                    if (/^En fila/.test(t.progreso || "") && dicho !== t.progreso) { dicho = t.progreso; aviso(esc(t.progreso), "ok"); }
                    return;
                }
                clearInterval(reloj);
                // 14-dic-2026 (pase 53): con «Usar otra contraseña» este trámite se cancela y ya corre otro: no se suelta
                // el botón del nuevo
                if (E.ciecJob === jobId) { E.ciecJob = null; pintarRevisarUna(); }
                if (t.estado === "completado") aviso(de + esc(t.progreso || "Listo."), "ok");
                else if (t.estado !== "cancelado") { E.avisoCiec = true; aviso(de + esc(t.mensaje_error || "No se pudo revisar con la contraseña."), "error"); }
                await cargarPanel();
                if (E.vista === "empresa" && E.rfc === rfc) cargarEmpresa();
            } catch (e) { clearInterval(reloj); if (E.ciecJob === jobId) { E.ciecJob = null; pintarRevisarUna(); } }
        }, 3000);
    }

    // El SAT a veces manda dos comunicados iguales de la misma solicitud: se juntan por folio(s) y plazo
    function solicitudes() {
        var grupos = {};
        E.detalle.comunicados.forEach(function (c) {
            if (c.categoria !== "cancelacion" || c.archivado) return;
            var k = (c.datos.uuids || []).slice().sort().join(",") + "|" + (c.datos.limite || "") || ("id" + c.id);
            if (!grupos[k]) grupos[k] = Object.assign({}, c, { ids: [], avisos: 0 });
            grupos[k].ids.push(c.id); grupos[k].avisos++;
        });
        return Object.keys(grupos).map(function (k) { return grupos[k]; });
    }

    function conteos() {
        var c = E.detalle.comunicados, n = E.detalle.notificaciones, h = E.detalle.hoy;
        return {
            comunicados: c.filter(function (x) { return !x.archivado && !x.visto; }).length,
            // 4-dic-2026 (pase 49 Y1): la ya cancelada en el SAT no cuenta como por responder
            cancelaciones: solicitudes().filter(function (x) { return (x.datos.limite || "") >= h && !x.datos.cancelada; }).length,
            notificaciones: n.filter(function (x) { return x.estado === "pendiente"; }).length,
            notificaciones_nuevas: n.filter(function (x) { return x.estado === "notificado" && !x.visto; }).length,
            archivados: c.filter(function (x) { return x.archivado; }).length
        };
    }

    function pintarPestanas() {
        var k = conteos();
        var P = [
            ["comunicados", "Comunicados", k.comunicados, "azul"],
            ["cancelaciones", "Solicitudes de cancelación", k.cancelaciones, "ambar"],
            ["notificaciones", "Notificaciones", k.notificaciones || k.notificaciones_nuevas, k.notificaciones ? "roja" : "azul"],
            ["archivados", "Archivados", 0, ""],
            ["revisiones", "Revisiones", 0, ""]
        ];
        $("pestanas").innerHTML = P.map(function (p) {
            return '<button type="button" role="tab" data-seccion="' + p[0] + '" aria-selected="' + (E.seccion === p[0]) + '">' + p[1] +
                (p[2] ? ' <span class="bz-insignia bz-insignia--' + p[3] + '">' + p[2] + "</span>" : "") + "</button>";
        }).join("");
    }

    function pintarSeccion() {
        var s = E.seccion;
        var lista = s === "comunicados" || s === "archivados";
        $("tabla-bz").hidden = !lista;
        if (lista) {
            $("contenido").innerHTML = "";
            var t = tablaMensajes();
            var filas = E.detalle.comunicados.filter(function (c) { return s === "archivados" ? c.archivado : !c.archivado; });
            t.ponerDatos(filas.map(filaMensaje));
            if (!filas.length) t.mensaje(s === "archivados" ? "Sin archivados" : "Sin comunicados", s === "archivados" ? "No has archivado comunicados." : "Aún no hay comunicados. Pulsa Revisar ahora.");
            if (E.pnl && E.pnlAbierto) E.pnl.repintar();
            return;
        }
        if (s === "cancelaciones") $("contenido").innerHTML = cancelaciones();
        else if (s === "notificaciones") $("contenido").innerHTML = notificaciones();
        else $("contenido").innerHTML = revisiones();
    }

    /* El contenido como lo muestra el SAT: **negritas**, tablas (celdas separadas por tabulador),
       pasos numerados y viñetas; ligas clicables. Todo se escapa antes de dar formato. */
    function enLinea(t) {
        var h = esc(t).replace(/\*\*([^*]+?)\*\*/g, "<b>$1</b>").replace(/\*\*/g, "");
        h = h.replace(/^((?:Nombre|RFC|Folio|Remitente):.*)$/, "<b>$1</b>").replace(/^(Fundamento legal:)/, "<b>$1</b>");
        return h.replace(/https?:\/\/[^\s<]+/g, function (u) { return '<a href="' + u + '" target="_blank" rel="noopener noreferrer">' + u + "</a>"; });
    }

    // Texto guardado sin marcas (revisiones viejas o el SAT sin etiquetas): se reconstruye el formato del SAT
    // con reglas sencillas: tabla de "periodo  $importe", títulos en negritas y los pasos numerados.
    var IMPORTE = /^(.+?)\s+(-?\$\s?[\d,]+(?:\.\d{1,2})?)$/;
    function darFormato(lineas) {
        var out = [], i = 0, pasos = false;
        while (i < lineas.length) {
            var l = lineas[i].trim(), sig = (lineas[i + 1] || "").trim();
            if (!l) { i++; continue; }
            // Encabezado de tabla seguido de renglones con importe
            if (l.indexOf("$") === -1 && l.length < 90 && !/[:.]$/.test(l) && IMPORTE.test(sig) && l.indexOf(" ") > 0) {
                var corte = l.indexOf(" ");
                out.push(l.slice(0, corte) + "\t" + l.slice(corte + 1)); i++;
                while (i < lineas.length && IMPORTE.test(lineas[i].trim())) {
                    var mm = lineas[i].trim().match(IMPORTE); out.push(mm[1] + "\t" + mm[2]); i++;
                }
                continue;
            }
            if (pasos && (l.length > 260 || /^(Te |Fundamento|¡|Si requieres|En el SAT|Atentamente)/.test(l))) pasos = 0;
            if (pasos) { out.push(pasos + ". " + l); pasos++; i++; continue; }
            if (/^Pasos\b.*:$/i.test(l)) { pasos = 1; out.push("**" + l + "**"); i++; continue; }
            if ((out.length === 0 && /^Comunicado$/i.test(l)) || (/^Apreciable\b.*:$/.test(l) && l.length < 120) ||
                /^Fecha de corte\b/i.test(l) || /^¡.*!$/.test(l)) l = "**" + l + "**";
            out.push(l); i++;
        }
        return out;
    }

    function contenidoHtml(texto) {
        var lineas = String(texto || "").split("\n"), html = "", i = 0, m;
        if (!/[\t*]/.test(texto || "") && !lineas.some(function (x) { return /^\d{1,2}\.\s/.test(x); })) lineas = darFormato(lineas);
        while (i < lineas.length) {
            var l = lineas[i];
            if (l.indexOf("\t") !== -1) {
                var filas = [];
                while (i < lineas.length && lineas[i].indexOf("\t") !== -1) {
                    filas.push(lineas[i].replace(/\t+$/, "").split("\t"));
                    i++;
                }
                html += '<table class="bz-ctabla">' + filas.map(function (f, n) {
                    var celda = n === 0 ? "th" : "td";
                    return "<tr>" + f.map(function (c) { return "<" + celda + ">" + enLinea(c.trim()) + "</" + celda + ">"; }).join("") + "</tr>";
                }).join("") + "</table>";
                continue;
            }
            if (/^\d{1,2}\.\s+/.test(l) || /^•\s+/.test(l)) {
                var ordenada = /^\d/.test(l), items = [];
                while (i < lineas.length && (m = lineas[i].match(ordenada ? /^\d{1,2}\.\s+(.*)$/ : /^•\s+(.*)$/))) { items.push(m[1]); i++; }
                var t = ordenada ? "ol" : "ul";
                html += "<" + t + ' class="bz-clista">' + items.map(function (x) { return "<li>" + enLinea(x) + "</li>"; }).join("") + "</" + t + ">";
                continue;
            }
            html += "<p>" + enLinea(l) + "</p>";
            i++;
        }
        return html;
    }

    /* ---------- comunicados en la tabla estándar; el mensaje completo se lee en el panel lateral */
    var tBz = null;
    function satTexto(c) { return c.estado_sat === "leido" ? "Leído en el SAT" : c.estado_sat === "no_leido" ? "No leído en el SAT" : ""; }
    function filaMensaje(c) {
        return Object.assign({}, c, { nuevo_txt: c.visto ? "Visto" : "Nuevo", sat_txt: satTexto(c), texto: (c.contenido || "").slice(0, 4000) });
    }
    function tablaMensajes() {
        if (tBz) return tBz;
        tBz = FCTabla.estandar({
            contenedor: $("tabla-bz"), id: "buzon", claveFila: "id",
            catalogo: [
                { clave: "fecha", etiqueta: "Fecha", tipo: "fecha" }, { clave: "asunto", etiqueta: "Asunto", tipo: "texto" },
                { clave: "categoria_nombre", etiqueta: "Tipo", tipo: "texto" }, { clave: "sat_txt", etiqueta: "En el SAT", tipo: "texto" },
                { clave: "nuevo_txt", etiqueta: "Aquí", tipo: "texto" }, { clave: "folio", etiqueta: "Folio", tipo: "texto" }
            ],
            predeterminadas: ["fecha", "asunto", "categoria_nombre", "sat_txt", "nuevo_txt"],
            anchoClave: { asunto: 420, categoria_nombre: 190, sat_txt: 150, nuevo_txt: 90 },
            sellos: { nuevo_txt: { Nuevo: "verde" } },
            celda: function (c, x) {
                if (c.clave === "asunto") return '<span class="bz-asunto' + (x.visto ? "" : " bz-asunto--nuevo") + '" title="' + esc(x.asunto) + '">' + esc(x.asunto) + "</span>";
                if (c.clave === "categoria_nombre") return '<span class="bz-cat bz-cat--' + PRIORIDAD[x.prioridad] + '">' + esc(x.categoria_nombre) + "</span>";
                return null;
            },
            buscar: { texto: "Buscar asunto, folio o texto…", campos: ["asunto", "folio", "texto"] },
            filtros: [{ clave: "categoria_nombre", etiqueta: "Tipo" }, { clave: "sat_txt", etiqueta: "En el SAT" }],
            rapidos: { clave: "nuevo_txt", valores: [{ valor: "Nuevo", etiqueta: "Nuevos" }, { valor: "Visto", etiqueta: "Vistos" }] },
            exportar: { nombre: function () { return (E.rfc || "Buzon") + "_comunicados.xlsx"; }, hoja: "Comunicados" },
            vacio: { titulo: "Sin comunicados", texto: "" },
            alClic: function (x, lista) { verMensaje(x.id, lista.map(function (y) { return y.id; })); }
        });
        return tBz;
    }
    function verMensaje(id, ids) {
        E.pnlAbierto = true;
        E.pnl = Fiscontable.panel({
            titulo: "Comunicado", lista: ids, i: ids.indexOf(id),
            pintar: function (mid, cuerpo) {
                var c = E.detalle.comunicados.filter(function (x) { return x.id === mid; })[0];
                if (!c) { cuerpo.innerHTML = '<p class="xml-tenue">Ya no está en esta lista.</p>'; return; }
                if (!c.visto && !E.respaldo) { c.visto = true; marcar("/api/buzon/comunicados/visto", [c.id], 1); }
                cuerpo.innerHTML = "<h4>" + esc(c.asunto) + "</h4>" +
                    '<dl class="fc-panel__datos"><dt>Fecha</dt><dd>' + esc(fechaLocal(c.fecha)) + "</dd><dt>Tipo</dt><dd>" + esc(c.categoria_nombre) + "</dd>" +
                    (c.folio ? "<dt>Folio</dt><dd>" + esc(c.folio) + "</dd>" : "") + (satTexto(c) ? "<dt>En el SAT</dt><dd>" + esc(satTexto(c)) + "</dd>" : "") + "</dl>" +
                    (c.categoria === "cancelacion" ? tarjetaCancelacion(c, true) : "") +
                    (c.contenido ? '<div class="bz-texto">' + contenidoHtml(c.contenido) + "</div>"
                                 : '<p class="bz-nota">El SAT no mandó el texto en la lista. Ábrelo en el <a href="' + URL_BUZON_SAT + '" target="_blank" rel="noopener">Buzón del SAT</a>.</p>') +
                    '<div class="fc-panel__acciones"><button type="button" class="ui-btn ui-btn--secundario ui-btn--32" data-visto="' + c.id + '" data-valor="' + (c.visto ? 0 : 1) + '">' + (c.visto ? "Marcar como nuevo" : "Marcar como visto") + "</button>" +
                    '<button type="button" class="ui-btn ui-btn--secundario ui-btn--32" data-archivar="' + c.id + '" data-valor="' + (c.archivado ? 0 : 1) + '">' + (c.archivado ? "Sacar de archivados" : "Archivar") + "</button></div>";
                cuerpo.onclick = function (e) {
                    var b = e.target.closest("button"); if (!b) return;
                    if (b.dataset.visto) marcar("/api/buzon/comunicados/visto", [+b.dataset.visto], +b.dataset.valor);
                    else if (b.dataset.archivar) { E.pnlAbierto = false; E.pnl.cerrar(); marcar("/api/buzon/comunicados/archivar", [+b.dataset.archivar], +b.dataset.valor); }
                };
            }
        });
    }

    // Lo que ya se contestó de esa factura desde Fiscontable: antes del aviso (la volvieron a pedir) o después (ya quedó)
    function historialCancel(d) {
        var verbo = function (r) { return r.accion === "aceptar" ? "aceptaste" : "rechazaste"; };
        var antes = (d.antes || [])[(d.antes || []).length - 1], despues = (d.despues || [])[(d.despues || []).length - 1];
        if (despues) return '<p class="bz-historial bz-historial--ok">✓ Ya la ' + verbo(despues) + " el " + esc(fechaHora(despues.en)) + ". Puedes archivarla.</p>";
        if (antes) return '<p class="bz-historial">↻ <b>Es otra solicitud:</b> la ' + verbo(antes) + " el " + esc(fechaHora(antes.en)) +
            " y el emisor la volvió a pedir. Hay que responder de nuevo.</p>";
        return "";
    }

    // 4-dic-2026 (pase 49 Y1, el dueño): si el CFDI ya está cancelado en el SAT (se atendió fuera de Fiscontable o venció el
    // plazo), la solicitud sale «Cancelado» con la forma y el motivo (si el comunicado lo trae), no como pendiente. «Quedó en la
    // bitácora» y su botón solo si de verdad tiene su renglón (datos.en_bitacora; no la de hace más de 30 días)
    function textoCancelada(d) {
        return (d.forma || "Cancelada en el SAT") + (d.motivo ? " · motivo " + d.motivo : "");
    }

    function tarjetaCancelacion(c, dentro) {
        var d = c.datos || {}, h = E.detalle.hoy, cancelada = !!d.cancelada, vencida = !cancelada && d.limite && d.limite < h;
        var urg = !cancelada && !vencida && d.limite && (new Date(d.limite) - new Date(h)) / 864e5 <= 1;
        var cfdis = (d.cfdi || (d.uuids || []).map(function (u) { return { uuid: u }; })).map(function (x) {
            var info = x.en_biblioteca ? "En tu biblioteca: <b>$" + m(x.total) + "</b>" + (x.moneda && x.moneda !== "MXN" ? " " + esc(x.moneda) : "") + " · " + esc(fechaLocal(x.fecha)) +
                (x.estado_sat === "Cancelado" && !cancelada ? " · <b>Cancelado</b>" : "") +
                ' · <a class="bz-liga" target="_blank" rel="noopener" href="/herramientas/xml/detalle/?rfc=' + encodeURIComponent(E.rfc) + "&uuid=" + encodeURIComponent(x.uuid) + '">Ver CFDI</a>'
                : '<span class="bz-tenue">No está en tu biblioteca de XML</span>';
            return '<li><code>' + esc(x.uuid) + "</code><br><small>" + info + "</small></li>";
        }).join("");
        var plazo = cancelada ? '<span class="bz-sello bz-sello--gris">Cancelado</span>' :
            d.limite ? (vencida ? "Plazo vencido el " + esc(diaSemana(d.limite)) : "Responde a más tardar el <b>" + esc(diaSemana(d.limite)) + "</b>") : "";
        var pie = cancelada ? (historialCancel({ despues: d.despues }) || '<p class="bz-historial bz-historial--ok">✓ Ya está cancelada en el SAT: ' + esc(textoCancelada(d)) + "." + (d.en_bitacora ? " Quedó en la bitácora de Cancelaciones." : "") + "</p>") :
            historialCancel(d) + '<p class="bz-nota">Acepta o rechaza en el <a class="bz-liga" target="_blank" rel="noopener" href="' + URL_CANCELACION_SAT + '">portal de facturas del SAT</a> (Cancelación → solicitudes recibidas). Plazo: 3 días hábiles desde que la recibiste.</p>';
        return '<div class="bz-cancel' + (cancelada ? " bz-cancel--cancelada" : vencida ? " bz-cancel--vencida" : urg ? " bz-cancel--urgente" : "") + (dentro ? " bz-cancel--dentro" : "") + '">' +
            '<div class="bz-cancel__cabeza"><div><b>' + esc(d.emisor || "Emisor sin nombre") + "</b> pide cancelar " + ((d.uuids || []).length === 1 ? "una factura" : (d.uuids || []).length + " facturas") +
            '<br><small>Recibida el ' + esc(fechaLocal(c.fecha)) + (c.avisos > 1 ? " · el SAT te avisó " + c.avisos + " veces (es la misma solicitud)" : "") + "</small></div>" +
            '<div class="bz-cancel__plazo">' + plazo + "</div></div>" +
            (cfdis ? '<ul class="bz-uuids">' + cfdis + "</ul>" : "") + pie + "</div>";
    }

    function cancelaciones() {
        var lista = solicitudes();
        if (!lista.length) return '<p class="bz-vacio">No hay solicitudes de cancelación.</p>';
        var h = E.detalle.hoy, base = "/herramientas/xml/cancelaciones.html?rfc=" + encodeURIComponent(E.rfc || "");
        // las por responder primero; luego las de plazo vencido y al final las ya canceladas en el SAT
        var orden = function (x) { return x.datos.cancelada ? 2 : (x.datos.limite || "") < h ? 1 : 0; };
        lista.sort(function (a, b) { return orden(a) - orden(b) || (a.datos.limite || "").localeCompare(b.datos.limite || ""); });
        return lista.map(function (c) {
            var cancelada = !!c.datos.cancelada;
            return tarjetaCancelacion(c, false) +
                '<div class="bz-acciones bz-acciones--cancel">' + (E.puedeCancelar ? (cancelada ? (c.datos.en_bitacora ? '<a class="bz-btn" href="' + base + '&vista=historial">Ver en la bitácora →</a>' : "")
                    : '<a class="bz-btn bz-btn--si" href="' + base + '&vista=recibidas">Aceptar o rechazar en Cancelaciones →</a>') : "") +
                '<button type="button" class="bz-btn" data-archivar="' + c.ids.join(",") + '" data-valor="1">' + (cancelada ? "Archivar" : "Ya la respondí · archivar") + "</button></div>";
        }).join("");
    }

    // Fecha en que el SAT la da por notificada aunque no se abra (la calcula el servidor en días hábiles)
    function plazo(x) {
        if (!x.se_notifica_el) return '<small class="bz-tenue">—</small>';
        var dia = (E.detalle.hoy || hoy());
        if (x.se_notifica_el <= dia) return '<span class="bz-plazo bz-plazo--ya">' + esc(diaSemana(x.se_notifica_el)) + "</span>" +
            '<small class="bz-tenue bz-plazo__nota">Ya debe estar notificada; se confirma en la siguiente revisión</small>';
        return '<span class="bz-plazo">' + esc(diaSemana(x.se_notifica_el)) + '</span><small class="bz-tenue bz-plazo__nota">si no la abres antes' +
            (x.surte_efectos_el ? "; surte efectos el " + esc(diaSemana(x.surte_efectos_el)) : "") + " (aprox.)</small>";
    }

    function notificaciones() {
        var n = E.detalle.notificaciones, pend = n.filter(function (x) { return x.estado === "pendiente"; }), notif = n.filter(function (x) { return x.estado === "notificado"; });
        var puedeAbrir = !!(E.panel && E.panel.puede_abrir && E.detalle.empresa && E.detalle.empresa.efirma);
        var html = "";
        if (pend.length) {
            html += '<div class="bz-pendientes"><h3>Notificaciones pendientes (' + pend.length + ")</h3>" +
                // 19-nov-2026 (el dueño): cada una dice hasta cuándo puede abrirse antes de tenerse por notificada
                '<ul class="bz-plazos">' + pend.map(function (x) { return "<li>" + esc(x.aviso_texto || "Tienes una notificación del SAT sin abrir.") + "</li>"; }).join("") + "</ul>" +
                "<p><b>Las revisiones nunca las abren.</b> Si la abres con tu e.firma quedas notificado en ese momento y empiezan a correr los plazos. " +
                "Tienes tres días hábiles, contados desde el día siguiente al aviso; si no la abres, el SAT te tiene por notificado el cuarto (arts. 134 fr. I y 17-K del CFF). En ese momento se descargan automáticamente sus documentos.</p>" +
                '<div class="bz-tabla-caja"><table class="bz-tabla"><thead><tr><th>Folio</th><th>Autoridad</th><th>Acto</th><th>Aviso</th><th>Quedas notificado</th>' + (puedeAbrir ? "<th></th>" : "") + "</tr></thead><tbody>" +
                pend.map(function (x) {
                    var ap = x.apertura && x.apertura.estado === "error" ? '<span class="bz-apertura">Último intento de abrirla: ' + esc(x.apertura.mensaje) + "</span>" : "";
                    return "<tr><td><code>" + esc(x.folio) + "</code>" + ap + "</td><td>" + esc(x.autoridad) + "</td><td>" + esc(x.acto) + "</td><td>" + esc(fechaLocal(x.fecha_aviso)) + "</td><td>" + plazo(x) + "</td>" +
                        (puedeAbrir ? '<td><button type="button" class="bz-btn bz-btn--peligro" data-abrir-notif="' + x.id + '"' + (E.trabajo ? " disabled" : "") + ">Abrir y quedar notificado</button></td>" : "") + "</tr>";
                }).join("") +
                "</tbody></table></div><p>" + (puedeAbrir ? "Puedes abrirla desde aquí (el robot firma con la e.firma guardada) o " : "") +
                '<a class="bz-liga" target="_blank" rel="noopener" href="' + URL_BUZON_SAT + '">abrirla en el Buzón del SAT</a>' + (puedeAbrir ? "" : " y después pulsar Revisar ahora para que aquí aparezcan sus documentos") + ".</p></div>";
        }
        html += "<h3 class=\"bz-subtitulo\">Notificadas</h3>";
        if (!notif.length) return html + '<p class="bz-vacio">No hay notificaciones.</p>';
        var orden = function (docs) {                 // aviso, acto, sus anexos, acuse y lo demás
            var pos = function (k) { return k === "aviso" ? 0 : k === "acto" ? 1 : k.indexOf("anexo") === 0 ? 2 + (+k.slice(5) || 0) / 100 : k === "acuse" ? 3 : 4; };
            return docs.slice().sort(function (a, b) { return pos(a) - pos(b) || (a < b ? -1 : 1); });
        };
        return html + '<div class="bz-tabla-caja"><table class="bz-tabla"><thead><tr><th>Folio</th><th>Autoridad</th><th>Acto</th><th>Notificada</th><th>Documentos</th></tr></thead><tbody>' +
            notif.map(function (x) {
                var abierta = x.abierta_en ? '<span class="bz-abierta">Abierta desde Fiscontable el ' + esc(fechaHora(x.abierta_en)) + (x.abierta_por ? " por " + esc(x.abierta_por) : "") + "</span>" : "";
                return '<tr' + (x.visto ? "" : ' class="bz-fila-nueva"') + "><td><code>" + esc(x.folio) + "</code>" + (x.visto ? "" : ' <span class="bz-sello bz-sello--azul">Nueva</span>') + abierta + "</td><td>" + esc(x.autoridad) + "</td><td>" + esc(x.acto) + "</td>" +
                    "<td>" + esc(fechaLocal(x.fecha_notificacion)) + '</td><td><div class="bz-acciones">' +
                    (x.documentos.length ? orden(x.documentos).map(function (k) {
                        return '<button type="button" class="bz-btn' + (k === "acto" ? " bz-btn--si" : "") + '" data-doc="' + x.id + '" data-clave="' + esc(k) + '" data-folio="' + esc(x.folio) + '">' + esc(nombreDoc(k)) + "</button>";
                    }).join("") : '<small class="bz-tenue">Aún no se descargan: pulsa «Revisar ahora» (hasta 15 por revisión; también en la revisión programada)</small>') + "</div></td></tr>";
            }).join("") + "</tbody></table></div>";
    }

    function revisiones() {
        var r = E.detalle.revisiones;
        if (!r.length) return '<p class="bz-vacio">Esta empresa aún no se ha revisado.</p>';
        var ORIGEN = { manual: "Revisar ahora", madrugada: "Programada", abrir: "Abrir notificación" };
        // 1-dic-2026: lo que se revisó mientras atendía el servidor de respaldo llega como «relevo» o «… (VPS)»: se dice como lo
        // demás (nadie que no sea administrador lee de qué servidor fue)
        function origen(o) { o = String(o || ""); var b = o.replace(/\s*\(VPS\)$/, ""); return ORIGEN[b] || (/relevo|vps/i.test(o) ? ORIGEN.madrugada : o); }
        return '<div class="bz-tabla-caja"><table class="bz-tabla"><thead><tr><th>Cuándo</th><th>Cómo</th><th>Resultado</th><th class="num">Nuevos</th></tr></thead><tbody>' +
            r.map(function (x) {
                var s = x.estado === "ok" ? "verde" : x.estado === "parcial" || x.estado === "sin_confirmar" ? "ambar" : x.estado === "revisando" ? "azul" : "roja";
                var t = { ok: "OK", parcial: "Con avisos", sin_confirmar: "Sin carpetas", incompleta: "Incompleta", error: "Error", revisando: "Revisando" }[x.estado] || x.estado;
                return "<tr><td>" + esc(fechaHora(x.inicio)) + "</td><td>" + esc(origen(x.origen)) + '</td><td><span class="bz-sello bz-sello--' + s + '">' + t + "</span> <small>" + esc(x.mensaje || "") + '</small></td><td class="num">' + (x.nuevos || 0) + "</td></tr>";
            }).join("") + "</tbody></table></div>";
    }

    async function marcar(ruta, ids, valor) {
        try { await api(ruta, "POST", { ids: ids, valor: !!valor }); } catch (e) { aviso(esc(e.message), "error"); return; }
        var tabla = ruta.indexOf("notificaciones") !== -1 ? E.detalle.notificaciones : E.detalle.comunicados;
        var campo = ruta.indexOf("archivar") !== -1 ? "archivado" : "visto";
        tabla.forEach(function (x) { if (ids.indexOf(x.id) !== -1) x[campo] = !!valor; });
        pintarPestanas();
        pintarSeccion();
        refrescarConteoPanel();
    }

    async function refrescarConteoPanel() {
        try { E.panel = await api("/api/buzon"); pintarResumen(); pintarEmpresas(); pintarSelectorEmpresa(); } catch (e) { /* */ }
    }

    // Nombre de cada documento de una notificación (lo usan la tabla y el visor)
    var NOMBRES_DOC = { aviso: "Aviso", acto: "Acto administrativo", acuse: "Acuse", flujo1: "Documento 1", flujo2: "Documento 2", flujo3: "Documento 3" };
    function nombreDoc(k) { return NOMBRES_DOC[k] || (k.indexOf("anexo") === 0 ? "Anexo " + k.slice(5) : k); }

    async function bajarDocumento(b) {
        b.disabled = true;
        try {
            var r = await fetch(API + "/api/buzon/notificaciones/" + b.dataset.doc + "/" + b.dataset.clave, { credentials: "include" });
            if (!r.ok) throw new Error(await Fiscontable.leerError(r));
            var nom = { aviso: "Aviso", acto: "Acto", acuse: "Acuse", flujo1: "Documento_1", flujo2: "Documento_2", flujo3: "Documento_3" }[b.dataset.clave] || b.dataset.clave;
            // Se abre en el visor de Fiscontable; ahí mismo se descarga o se imprime
            Fiscontable.verPdf(await r.blob(), { titulo: nombreDoc(b.dataset.clave) + " · folio " + b.dataset.folio, nombre: E.rfc + "_" + b.dataset.folio.replace(/[^A-Za-z0-9]+/g, "_") + "_" + nom + ".pdf" });
            var n = E.detalle.notificaciones.filter(function (x) { return x.id === +b.dataset.doc; })[0];
            if (n && !n.visto) marcar("/api/buzon/notificaciones/visto", [n.id], 1);
        } catch (e) { aviso(esc(e.message), "error"); }
        b.disabled = false;
    }

    // ------------------------------------------------------------------ abrir una notificación pendiente
    function pedirApertura(id) {
        // 7-dic-2026 (revisión de Fable): solo una notificación de la empresa que está a la vista
        if (!E.detalle || (E.detalle.empresa || {}).rfc !== E.rfc) return;
        var x = E.detalle.notificaciones.filter(function (n) { return n.id === id; })[0];
        if (!x) return;
        E.porAbrir = x; E.porAbrirRfc = E.rfc;          // la empresa que dice la ventana, no la que haya al confirmar
        var emp = E.detalle.empresa || {};
        $("dlg-abrir-datos").innerHTML = "<dt>Empresa</dt><dd>" + esc((emp.alias || emp.rfc) + " — " + emp.rfc) + "</dd>" +
            "<dt>Folio</dt><dd><code>" + esc(x.folio) + "</code></dd><dt>Autoridad</dt><dd>" + esc(x.autoridad || "—") + "</dd>" +
            "<dt>Acto</dt><dd>" + esc(x.acto || "—") + "</dd><dt>Aviso</dt><dd>" + esc(fechaLocal(x.fecha_aviso) || "—") + "</dd>" +
            (x.surte_si_abre_hoy ? "<dt>Si la abres hoy</dt><dd><b>" + (x.notificada_si_abre_hoy && x.notificada_si_abre_hoy !== (E.detalle.hoy || hoy())
                ? "Hoy es inhábil: quedas notificado el " + esc(diaSemana(x.notificada_si_abre_hoy))
                : "Quedas notificado hoy") + " y surte efectos el " + esc(diaSemana(x.surte_si_abre_hoy)) + "</b> (siguiente día hábil, art. 135 CFF)</dd>" : "") +
            (x.se_notifica_el ? "<dt>Si no la abres</dt><dd>Quedas notificado el " + esc(diaSemana(x.se_notifica_el)) +
                (x.surte_efectos_el ? " y surte efectos el " + esc(diaSemana(x.surte_efectos_el)) : "") + " (aprox.)</dd>" : "");
        $("abrir-entiendo").checked = false;
        $("abrir-confirmar").disabled = true;
        $("abrir-diag-caja").hidden = !E.panel.es_admin;
        $("dlg-abrir").showModal();
    }

    async function abrirNotificacion() {
        var x = E.porAbrir;
        if (!x || !$("abrir-entiendo").checked) return;
        try {
            var t = await api("/api/buzon/notificaciones/abrir", "POST", { rfc: E.porAbrirRfc, folio: x.folio, entiendo: true,
                diagnostico: E.panel.es_admin && $("abrir-diag").checked });
            aviso("");
            vigilarTrabajo(t.job_id, t);
            pintarSeccion();
        } catch (e) { aviso(esc(e.message), "error"); }
    }

    async function bajarDiagnostico(nombre) {
        try {
            var r = await fetch(API + "/api/admin/buzon/diagnosticos/" + encodeURIComponent(nombre), { credentials: "include" });
            if (!r.ok) throw new Error(await Fiscontable.leerError(r));
            Fiscontable.guardarArchivo(await r.blob(), nombre + ".zip");
        } catch (e) { aviso(esc(e.message), "error"); }
    }

    // ------------------------------------------------------------------ eventos
    document.addEventListener("DOMContentLoaded", function () {
        document.querySelectorAll("[data-vista]").forEach(function (b) { b.addEventListener("click", function () { verVista(b.dataset.vista); }); });
        if (window.FcBuscarEmpresas) E.bus = FcBuscarEmpresas.poner($("empresas"), { entrada: $("buscar"), filas: "tr[data-rfc]", casillas: ".bz-elegir", todas: $("todas") });
        $("solo-atender").addEventListener("change", pintarEmpresas);
        $("todas").addEventListener("change", function () {              // (pase 49) solo las que se ven con la búsqueda
            var v = this.checked;
            document.querySelectorAll(".bz-elegir:not(:disabled)").forEach(function (c) {
                if (window.FcBuscarEmpresas && FcBuscarEmpresas.fuera(c)) return;
                c.checked = v; if (v) E.elegidas[c.value] = 1; else delete E.elegidas[c.value];
            });
            actualizarBotonRevisar();
        });
        $("frecuencia").addEventListener("change", async function () {
            try { await api("/api/buzon/ajustes", "PUT", { frecuencia: +this.value }); aviso("Listo: revisión automática " + esc(this.options[this.selectedIndex].text.toLowerCase()) + ".", "ok"); await cargarPanel(); }
            catch (e) { aviso(esc(e.message), "error"); }
        });
        $("tabla-empresas").addEventListener("change", async function (e) {
            if (e.target.classList.contains("bz-elegir")) { if (e.target.checked) E.elegidas[e.target.value] = 1; else delete E.elegidas[e.target.value]; actualizarBotonRevisar(); return; }
            var rfc = e.target.dataset.activo, sw = e.target;
            if (!rfc) return;
            if (!sw.checked) {
                // 22-nov-2026 (auditoría sat_modulos-4): apagarla deja de avisar sus notificaciones: se confirma y queda en la campana
                var emp = E.panel.empresas.filter(function (x) { return x.rfc === rfc; })[0] || {};
                var si = await Fiscontable.confirmar({ titulo: "¿Apagar la revisión automática?", peligro: true, si: "Apagar",
                    texto: (emp.alias || rfc) + " dejará de revisarse en la madrugada y no te avisaremos de sus notificaciones del SAT. Queda anotado y se avisa en la campana." });
                if (!si) { sw.checked = true; return; }
            }
            sw.disabled = true;
            try {
                await api("/api/buzon/empresas/" + encodeURIComponent(rfc), "PUT", { activo: sw.checked });
                aviso(sw.checked ? "Listo: la revisión automática quedó prendida." : "Listo: la revisión automática quedó apagada.", "ok");
                await cargarPanel();
            } catch (err) { aviso(esc(err.message), "error"); sw.checked = !sw.checked; sw.disabled = false; }
        });
        // 24-nov-2026 (auditoría de Fable, hallazgo 1): «Confirmé en el SAT que no tiene notificaciones» (en la tabla y en la empresa)
        document.addEventListener("click", async function (e) {
            var b = e.target.closest("[data-confirmar-vacia]");
            if (!b) return;
            var si = await Fiscontable.confirmar({ titulo: "¿Ya lo revisaste en el SAT?", si: "Sí, no tiene notificaciones",
                texto: "Márcalo solo si entraste al Buzón Tributario de " + b.dataset.nombre + " y en «Mis notificaciones» no hay ninguna (ni pendientes ni notificadas). " +
                    "Desde ahora, mientras el SAT siga mostrando la página igual, esta empresa sale en verde «Sin notificaciones». Queda anotado quién lo confirmó y cuándo." });
            if (!si) return;
            b.disabled = true;
            try {
                await api("/api/buzon/empresas/" + encodeURIComponent(b.dataset.confirmarVacia) + "/confirmar-sin-notificaciones", "POST", {});
                aviso("Listo: quedó confirmado. Si el SAT cambia la página, te lo volvemos a pedir.", "ok");
                await cargarPanel();
                if (E.vista === "empresa") cargarEmpresa();
            } catch (err) { aviso(esc(err.message), "error"); b.disabled = false; }
        });
        $("tabla-empresas").addEventListener("click", function (e) {
            // 23-nov-2026 (revisión sat42): en el celular no hay «pasar el cursor»: al tocar el interruptor bloqueado se dice por qué
            var bloqueado = e.target.closest(".bz-switch[title]");
            if (bloqueado && bloqueado.querySelector("input:disabled") && Fiscontable.avisar) { Fiscontable.avisar(bloqueado.title); return; }
            var b = e.target.closest("[data-abrir]");
            if (b) { if (b.dataset.abrir !== E.rfc) soltarProgreso(); E.rfc = b.dataset.abrir; E.seccion = "comunicados"; E.abierto = null; verVista("empresa"); }
        });
        $("btn-revisar").addEventListener("click", function () { revisar(elegidas()); });
        // 3-dic-2026 (pase 48 I): con lo elegido en «Contraseña | e.firma»
        if (E.acceso) $("buzon-acceso").replaceWith(E.acceso.el);
        $("btn-revisar-una").addEventListener("click", function () {
            if (!E.rfc) return;
            if (E.acceso) E.acceso.usado();             // 3-dic-2026 (pase 48 M2): esa empresa recuerda con qué se revisó
            if (conCiec()) revisarCiec(null); else revisar([E.rfc]);
        });
        $("progreso").addEventListener("click", function (e) { if (e.target.id === "ver-descargas" && Fiscontable.abrirDescargas) Fiscontable.abrirDescargas(); });
        $("diagnosticos").addEventListener("click", function (e) { var b = e.target.closest("[data-diag]"); if (b) bajarDiagnostico(b.dataset.diag); });
        // 3-dic-2026 (el dueño, en pruebas: cambió de empresa y seguía «Revisión terminada… Port And Destinations Listo»): el
        // resultado de una revisión YA TERMINADA se quita al cambiar de empresa (selector de aquí, barra de arriba y «Abrir» de la
        // tabla); mientras una sigue en curso, se queda a la vista
        // 7-dic-2026 (revisión de Fable): igual el motivo en rojo de una revisión CON CONTRASEÑA que ya terminó mal (E.avisoCiec)
        function soltarProgreso() {
            if (!E.trabajo) $("progreso").hidden = true;
            if (E.avisoCiec) { E.avisoCiec = false; aviso(""); }
        }
        if (window.FcEmpresa) E.sel = FcEmpresa.enlace({
            lugar: $("buzon-empresa"),
            // (revisión D1) con lo pendiente y lo nuevo de cada una, como decía la lista de antes
            lista: async function () { return ((E.panel && E.panel.empresas) || []).map(function (x) {
                return { rfc: x.rfc, alias: x.alias || x.rfc, nota: [x.pendientes ? x.pendientes + " pendiente(s)" : "", x.nuevos ? x.nuevos + " nuevo(s)" : ""].filter(Boolean).join(" · ") };
            }); },
            alElegir: function (c) {
                if (!c || !c.rfc || c.rfc === E.rfc) return;
                soltarProgreso();
                E.rfc = c.rfc; E.abierto = null; E.seccion = "comunicados";
                verVista("empresa");
            }
        });
        cabezaVista(E.vista);            // (sin verVista: no se toca el #empresa=… de la dirección antes de arrancar)
        window.addEventListener("fiscontable:empresa", function (ev) {
            if (ev.detail && ev.detail.rfc && ev.detail.rfc !== E.rfc && E.panel && E.panel.empresas.some(function (x) { return x.rfc === ev.detail.rfc; })) {
                soltarProgreso();
                E.rfc = ev.detail.rfc; if (E.vista === "empresa") cargarEmpresa();
            }
        });
        $("pestanas").addEventListener("click", function (e) {
            var b = e.target.closest("[data-seccion]");
            if (b) { E.seccion = b.dataset.seccion; pintarPestanas(); pintarSeccion(); }
        });
        $("btn-vistos").addEventListener("click", function () {
            var ids = E.detalle.comunicados.filter(function (c) { return !c.visto; }).map(function (c) { return c.id; });
            var nids = E.detalle.notificaciones.filter(function (n) { return n.estado === "notificado" && !n.visto; }).map(function (n) { return n.id; });
            if (ids.length) marcar("/api/buzon/comunicados/visto", ids, 1);
            if (nids.length) marcar("/api/buzon/notificaciones/visto", nids, 1);
            // 22-nov-2026 (barrido de botones): si ya estaba todo visto, el clic no hacía nada; ahora lo dice
            if (!ids.length && !nids.length) Fiscontable.toast("Ya está todo visto: no hay mensajes nuevos.");
        });
        $("contenido").addEventListener("click", function (e) {
            var b = e.target.closest("button");
            if (!b) return;
            if (b.dataset.abrirMsj) {
                var id = +b.dataset.abrirMsj;
                E.abierto = E.abierto === id ? null : id;
                var c = E.detalle.comunicados.filter(function (x) { return x.id === id; })[0];
                if (E.abierto && c && !c.visto && !E.respaldo) marcar("/api/buzon/comunicados/visto", [id], 1);
                else pintarSeccion();
            } else if (b.dataset.visto) marcar("/api/buzon/comunicados/visto", [+b.dataset.visto], +b.dataset.valor);
            else if (b.dataset.archivar) { E.abierto = null; marcar("/api/buzon/comunicados/archivar", b.dataset.archivar.split(",").map(Number), +b.dataset.valor); }
            else if (b.dataset.doc) bajarDocumento(b);
            else if (b.dataset.abrirNotif) pedirApertura(+b.dataset.abrirNotif);
        });
        $("abrir-entiendo").addEventListener("change", function () { $("abrir-confirmar").disabled = !this.checked; });
        $("abrir-cancelar").addEventListener("click", function () { $("dlg-abrir").close(); });
        $("form-abrir").addEventListener("submit", function () { if ($("abrir-entiendo").checked) abrirNotificacion(); });
        arrancar();
    });
})();
