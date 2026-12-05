/**
 * modulo-sat.js — lógica compartida entre Constancias (CSF) y Opinión (32-D).
 *
 * Los dos módulos eran archivos casi idénticos de ~1000 líneas, así que
 * cualquier arreglo había que hacerlo dos veces. Desde entonces la lógica
 * vive aquí una sola vez y cada página sólo declara su MODULO.
 *
 * Cambio de esta versión: el modo individual arranca con el paso
 * "¿Para quién?" (assets/js/comun/paso-cliente.js), igual que Declaraciones.
 * Antes se pedían .cer, .key, contraseña y RFC ANTES de saber si ese
 * contribuyente ya tenía e.firma guardada o un documento reciente. Con el
 * orden invertido, el caso más común -- cliente con e.firma guardada --
 * pasó de cuatro campos a un clic.
 *
 * Cada página declara, antes de cargar este archivo:
 *
 *   const MODULO = {
 *       slug: "constancia",       // para las URLs del backend
 *       tipo: "csf",              // tipo de documento en el caché
 *       permiso: "constancias",   // clave del permiso
 *       nombre: "Constancia",     // singular, para los mensajes
 *       archivo: "Constancia_SAT", // el PDF descargado: «RFC_Constancia_SAT_AAAA-MM-DD.pdf» (core/nombres.py)
 *       adicional: "Opinión de Cumplimiento (32-D)",  // el otro documento
 *   };
 *
 * 2-dic-2026 (pase 48 B): también con la CONTRASEÑA del SAT (CIEC) y captcha, para las empresas dadas de alta (backend
 * modulos/constancias_opinion/ciec.py): si no tiene e.firma guardada y sí contraseña, se ofrece de entrada; si tiene las
 * dos, «Con contraseña» queda como opción. En «Todos los clientes» entran también las que solo tienen contraseña: van en
 * fila y se enseña un captcha tras otro (assets/js/comun/captcha.js). Nunca en lo programado de la madrugada.
 *
 * 2-dic-2026 (pase 48 E, el dueño: «deshabilita masivo para ciec»): con contraseña es de una empresa a la vez. En «Todos
 * los clientes» las de solo contraseña salen sin poder marcarse («de una en una») y ya no se mandan en fila. Y («en
 * individual no la pares, solo dile que marca contraseña incorrecta»): si el SAT la rechaza, el aviso es corto y se vuelve a
 * la ficha de la contraseña para intentarlo otra vez al momento.
 *
 * 3-dic-2026 (pase 48 I, el dueño: «así, como en Descarga masiva»): en «Una empresa», el paso lleva arriba «Acceso al SAT»
 * con el selector «Contraseña | e.firma» de Descarga masiva (assets/js/comun/acceso-sat.js), también cuando ya hay
 * documento del mes guardado; «Solicitar … al SAT» y «Solicitar nueva al SAT» usan lo elegido. Se quitaron los botones
 * sueltos «Con contraseña», «¿No tienes su e.firma? Con contraseña» y «Mejor con la e.firma guardada» / «Con la e.firma».
 * Se recuerda por persona (acceso_constancia / acceso_opinion). Con contraseña sigue «Traer también la …».
 */
(function () {
    "use strict";

    var API = Fiscontable.API;
    var esc = Fiscontable.escapar;

    var elegido = null;          // {rfc, alias, esCliente, efirmaGuardada, cer?, nombreCert?}
    var autMsat = null;          // la casilla de la autorización del titular del formulario de la e.firma
    var paso = null;             // el paso "¿Para quién?" montado
    var puedeGuardarEfirma = true;   // false en la Demo (lo decide el servidor)
    var estado = null;           // lo que el servidor sabe de ese RFC
    var enCurso = {};            // RFC -> job_id, para no lanzar dos robots
    // 23-nov-2026 (auditoría web-1): un solo seguimiento por trabajo (job_id -> {rfc, nombre, intervalo, ancho, texto}).
    // Cada seguimiento sabe de qué empresa es y solo toca la pantalla si esa empresa es la que está elegida.
    var seguimientos = {};
    var sondeos = [];            // todos los temporizadores vivos de la página

    var archivosLote = [];
    var revisionLote = null;
    var forzarRegenerar = false;

    // 3-dic-2026 (pase 48 I): el selector «Contraseña | e.firma» del paso (uno por página; se mueve a cada vista)
    var acceso = window.FcAcceso ? FcAcceso.crear({ clave: MODULO.tipo === "csf" ? "acceso_constancia" : "acceso_opinion", alCambiar: alCambiarAcceso }) : null;
    var vistaActual = "";        // "cache" | "efirma" | "ciec" | "formulario" | "progreso"

    /* ================================================== utilidades */

    function $(id) { return document.getElementById(id); }

    function limpiarSondeos() {
        sondeos.forEach(clearInterval);
        sondeos = [];
        // Revisión 23-nov: sin temporizador ya no hay seguimiento. Si la página vuelve de la caché del navegador (Atrás), al
        // elegir la empresa se abre uno nuevo; si quedara anotado, «un solo seguimiento por trabajo» lo dejaría congelado.
        seguimientos = {};
    }
    window.addEventListener("pagehide", limpiarSondeos);

    function alerta(tipo, mensaje) {
        var caja = $("alerta");
        caja.hidden = false;
        caja.className = tipo === "error" ? "fc-aviso" : "fc-aviso fc-aviso--bien";
        caja.textContent = mensaje;
        caja.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
    function sinAlerta() { $("alerta").hidden = true; }

    async function leerError(resp) {
        if (!resp) return "No pudimos conectar con el servidor. Revisa tu conexión o si el túnel está activo.";
        if (resp.status === 401 || resp.status === 403) return "Tu sesión expiró. Recarga la página e intenta otra vez.";
        if (resp.status >= 500) {
            try {
                var d = await resp.json();
                var detalle = (d.detail || "").replace(/^Fallo en robot SAT:\s*/i, "");
                if (/dashboard|redirecciones|Generar Constancia|timeout/i.test(detalle)) {
                    return "El SAT no respondió a tiempo. Puede ser la contraseña de la e.firma o que su " +
                        "servicio esté saturado. Verifica los datos e intenta en unos minutos.";
                }
                return detalle ? "No se pudo completar: " + detalle : "Error inesperado en el servidor.";
            } catch (e) {
                // Sin respuesta propia del servidor (un corte del camino): nucleo.js dice si hay que revisar si se hizo
                return Fiscontable.leerError(resp);
            }
        }
        return Fiscontable.leerError(resp);         // 4xx: el servidor ya trae el motivo en palabras (cuota, plan…)
    }

    function fechaCorta(iso) {            // «20-nov-2026»
        var f = new Date(String(iso).length <= 19 ? iso + "Z" : iso);
        if (isNaN(f)) return "";
        return f.getDate() + "-" + ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"][f.getMonth()] + "-" + f.getFullYear();
    }
    function fechaLarga(iso) {
        var f = new Date(iso + "Z");
        if (isNaN(f)) return "";
        return f.toLocaleDateString("es-MX", { day: "numeric", month: "long", year: "numeric" });
    }

    // 2-dic-2026 (pase 48, el dueño: «quita lo de 32d, y pon opinion_sat, al igual en constancia sat»): el archivo se guarda
    // con el nombre que pone el servidor (core/nombres.documento); antes la página le ponía el suyo («32D_RFC.pdf», «CSF_RFC.pdf»).
    // nombreArchivo() es solo el de respaldo (sin cabecera) y el del visor: «RFC_Opinion_SAT_AAAA-MM-DD.pdf», con el día de México.
    function diaMx(iso) {
        var f = iso ? new Date(String(iso).replace(/Z?$/, "Z")) : new Date();
        if (isNaN(f)) f = new Date();
        return f.toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
    }
    function nombreArchivo(rfc, iso, cola) {
        return String(rfc || "").toUpperCase() + "_" + MODULO.archivo + "_" + diaMx(iso) + (cola || "") + ".pdf";
    }

    async function bajarBlob(url, nombre) {
        var resp = await fetch(API + url, { credentials: "include" });
        if (!resp.ok) throw resp;
        var m = /filename="?([^";]+)"?/i.exec(resp.headers.get("Content-Disposition") || "");
        Fiscontable.guardarArchivo(await resp.blob(), (m && m[1]) || nombre);
    }

    /* ============================== MODO INDIVIDUAL — paso 2 */

    function pintarPaso2(html) {
        verdeCabeza(null);                                       // (pase 49 D1) cada vista pone su botón verde, si lleva
        var caja = $("paso-dos");
        caja.innerHTML = html;
        caja.hidden = !html;
    }

    /* 4-dic-2026 (pase 49 D1, el dueño eligió la opción A de los temas 1b y 2): «Contraseña | e.firma» y el botón verde suben de la
       caja del trámite a la fila del título, a la derecha y juntos (antes, la fila propia «Acceso al SAT» arriba del paso y el
       botón dentro de la tarjeta). El verde es «Solicitar nueva al SAT» con la del mes a la vista o «Solicitar … al SAT» con la
       e.firma guardada; los formularios (e.firma a mano, contraseña) dejan su botón al final, como el pie de una ventana. El botón
       de la cabeza se cambia por uno nuevo en cada vista (sin escuchas viejas) y toma el id que la vista ya usaba. */
    function filaAcceso() { return ""; }
    function verdeCabeza(id, texto, titulo) {
        var viejo = document.querySelector("#cabeza-verde .fc-cabeza__btn--una");
        if (!viejo) return null;
        var b = viejo.cloneNode(false);
        b.id = id || "btn-cabeza";
        b.textContent = texto || "";
        b.title = titulo || "";
        b.hidden = !id;
        b.disabled = false;
        viejo.replaceWith(b);
        return b;
    }
    function conCiec() { return acceso ? acceso.valor() === "ciec" && puedeCiec() : false; }
    // La vista que toca con lo elegido (sin documento guardado a la vista)
    function vistaSegunAcceso() {
        if (conCiec()) vistaCiec();
        else if (estado && estado.efirma) vistaEfirmaGuardada();
        else vistaFormulario();
    }
    // Cada vista deja el selector como le toca (p. ej. si la contraseña falla se vuelve a su ficha con Contraseña prendido)
    function marcar(vista, valor) {
        vistaActual = "";
        if (acceso && valor) acceso.poner(valor);
        vistaActual = vista;
    }
    function alCambiarAcceso(valor, porClic) {
        if (!elegido || !estado || vistaActual === "progreso" || !vistaActual) return;
        sinAlerta();
        // Con el documento del mes a la vista no se cambia de vista: «Solicitar nueva al SAT» usará lo elegido
        if (vistaActual === "cache") return;
        if (estado.cache && valor === "efirma") { vistaCache(); return; }
        vistaSegunAcceso();
    }

    function esqueleto() {
        pintarPaso2(
            '<div class="ficha">' +
              '<div class="fc-esqueleto" style="height:15px;width:48%"></div>' +
              '<div class="fc-esqueleto" style="height:13px;width:72%;margin-top:11px"></div>' +
              '<div class="fc-esqueleto" style="height:44px;margin-top:18px"></div>' +
            "</div>");
    }

    /**
     * Averigua todo lo que el servidor ya sabe de este RFC antes de
     * pedirle nada al usuario: si hay un trabajo corriendo, si tiene
     * e.firma guardada, y si ya existe un documento reciente.
     */
    async function investigarRFC(rfc) {
        var info = { pendiente: null, efirma: false, ciec: false, cache: null, registrado: null, revision: null };

        try {
            var r1 = await fetch(API + "/api/trabajos/pendiente?rfc=" + encodeURIComponent(rfc) +
                "&tipo=" + MODULO.tipo, { credentials: "include" });
            if (r1.ok) {
                var p = await r1.json();
                if (p.existe) info.pendiente = p.job_id;
            }
        } catch (e) { /* no es bloqueante */ }

        try {
            var r2 = await fetch(API + "/api/clientes/" + encodeURIComponent(rfc) + "/efirma-estado",
                { credentials: "include" });
            if (r2.ok) { var e2 = await r2.json(); info.efirma = !!e2.efirma_guardada; info.ciec = !!e2.ciec_guardada; }
        } catch (e) { /* no es bloqueante */ }

        try {
            var r3 = await fetch(API + "/api/documentos/estado?rfc=" + encodeURIComponent(rfc) +
                "&tipo=" + MODULO.tipo, { credentials: "include" });
            if (r3.ok) {
                var d = await r3.json();
                if (d.existe) info.cache = d;
                info.revision = d.revision || null;        // 24-nov-2026: la revisión semanal, aunque no haya PDF guardado
            }
        } catch (e) { /* no es bloqueante */ }

        try {
            var r4 = await fetch(API + "/api/clientes/" + encodeURIComponent(rfc) + "/existe",
                { credentials: "include" });
            if (r4.ok) info.registrado = await r4.json();
        } catch (e) { /* no es bloqueante */ }

        return info;
    }

    async function alElegirCliente(quien) {
        elegido = quien;
        estado = null;               // lo de la empresa anterior ya no vale para esta (se llena abajo)
        vistaActual = "";
        sinAlerta();
        quitarAjenos();
        pintarEnCurso();
        esqueleto();

        var info = await investigarRFC(quien.rfc);
        if (acceso) await acceso.listo;                      // lo que la persona dejó escogido (a lo más 4 s)
        if (!elegido || elegido.rfc !== quien.rfc) return;   // cambió de RFC mientras consultábamos
        estado = info;
        // 3-dic-2026 (pase 48 I): caídas sin error: sin e.firma (ni guardada ni su .cer a la mano), Contraseña; sin dar de
        // alta, e.firma (Contraseña apagada con su porqué)
        if (acceso) acceso.empresa({ rfc: quien.rfc, efirma: !!(estado.efirma || quien.cer), alta: puedeCiec() });   // (M2) por empresa

        // Si ya se sigue un trabajo de esta empresa (se pidió y luego se cambió de empresa), se retoma ese mismo
        // seguimiento: no se abre otro (antes se abrían dos y el PDF se bajaba dos veces).
        var vivo = estado.pendiente || enCurso[quien.rfc];
        if (vivo) {
            vistaProgreso(seguimientos[vivo] ? "Sigue en proceso." : "Ya tenías un documento en proceso para este RFC. Retomamos el seguimiento.");
            vigilarTrabajo(vivo, quien);
            return;
        }
        if (estado.cache) { vistaCache(); return; }
        vistaSegunAcceso();
    }

    // 2-dic-2026 (pase 48 B): con contraseña solo las empresas dadas de alta (las demás: «Trámite de paso»)
    function puedeCiec() { return !!(estado && estado.registrado && estado.registrado.existe); }

    function alLimpiarCliente() {
        elegido = null;
        estado = null;
        vistaActual = "";
        sinAlerta();
        quitarAjenos();
        pintarEnCurso();
        pintarPaso2("");
    }

    // La caja «está en tu equipo» que dejó un trabajo es de la empresa de ese trabajo: al cambiar de empresa se quita
    function quitarAjenos() {
        document.querySelectorAll(".fc-en-pc").forEach(function (x) { x.remove(); });
    }

    function nombreDoc() { return MODULO.nombre.charAt(0).toUpperCase() + MODULO.nombre.slice(1); }

    /* Terminó (o falló) el documento de una empresa que ya no está en pantalla: no se toca la pantalla de la otra; queda
       un aviso arriba con su nombre y, si salió, con Ver y Descargar de ESE documento (23-nov-2026, auditoría web-1). */
    function avisoOtra(seg, bien, texto, jobId) {
        var lista = $("avisos-otras");
        if (!lista) {
            lista = document.createElement("div");
            lista.id = "avisos-otras";
            $("alerta").insertAdjacentElement("beforebegin", lista);
        }
        var caja = document.createElement("div");
        caja.className = bien ? "fc-aviso fc-aviso--bien" : "fc-aviso";
        caja.setAttribute("role", "status");
        caja.style.cssText = "margin:0 0 12px;display:flex;flex-wrap:wrap;gap:8px;align-items:center";
        caja.dataset.rfc = seg.rfc;
        var t = document.createElement("span");
        t.style.cssText = "flex:1 1 220px;min-width:0;overflow-wrap:anywhere";
        t.textContent = texto;
        caja.appendChild(t);
        var nombre = nombreArchivo(seg.rfc), ruta = "/api/trabajos/" + jobId + "/descargar";
        function boton(txt, fn) {
            var b = document.createElement("button");
            b.type = "button"; b.className = "ui-btn ui-btn--secundario ui-btn--32"; b.textContent = txt;
            b.addEventListener("click", function () { fn(b); });
            caja.appendChild(b);
            return b;
        }
        if (bien && jobId) {
            boton("Ver", function () { Fiscontable.verPdf(API + ruta, { titulo: nombreDoc() + " · " + seg.nombre, nombre: nombre }); });
            boton("Descargar", function (b) {
                b.disabled = true;
                bajarBlob(ruta, nombre).catch(function () { t.textContent = texto + " No se pudo descargar: búscalo en Mis descargas."; })
                    .finally(function () { b.disabled = false; });
            });
        }
        var x = boton("×", function () { caja.remove(); });
        x.className = "ui-btn ui-btn--terciario ui-btn--32"; x.setAttribute("aria-label", "Cerrar aviso");
        lista.appendChild(caja);
    }

    /* --- Estado A: ya existe un documento reciente --- */

    // Tono del sentido de la opinión: rojo si es negativa o no inscrito, ámbar si está en suspensión, verde lo demás
    function tonoSentido(r) { return !r ? "ok" : (r === "Negativa" || r === "No inscrito" ? "error" : (/suspensi/i.test(r) ? "aviso" : "ok")); }
    // ¿La revisión semanal es más nueva que el PDF guardado? (fechas ISO en UTC: se comparan como texto)
    function revisionManda(rev, generadoEn) {
        return !!(rev && rev.resultado && rev.revisada_en && (!generadoEn || String(rev.revisada_en).slice(0, 19) > String(generadoEn).slice(0, 19)));
    }

    function vistaCache() {
        // G-08: bloque de estado (no un anuncio): qué documento hay, de cuándo y qué hacer con él
        var rev = estado.cache.revision, ant = estado.cache.anterior;
        var res = estado.cache.resultado, tono = tonoSentido(res);
        var titulo = MODULO.nombre.charAt(0).toUpperCase() + MODULO.nombre.slice(1) + " del " + fechaLarga(estado.cache.generado_en);
        // 24-nov-2026 (auditoría sat_modulos-11): si la revisión semanal es más nueva que el PDF y encontró otro sentido, el
        // título y el color son los de la revisión (antes quedaba en verde «Positiva» y la revisión iba en letra chica)
        var contradice = revisionManda(rev, estado.cache.generado_en) && rev.resultado !== res;
        var detalle = contradice
            ? "El PDF guardado (del " + fechaLarga(estado.cache.generado_en) + ") " + (res ? "dice " + res.toLowerCase() : "no deja leer su sentido") +
              ", pero la revisión más reciente la encontró " + rev.resultado.toLowerCase() + ": pide una nueva antes de mandarla. "
            : (res === "Negativa" ? "El SAT la emitió en sentido negativo: ábrela para ver los motivos. " : "") +
              (rev && rev.resultado ? "Revisada en el SAT el " + fechaLarga(rev.revisada_en) + ": " + rev.resultado.toLowerCase() +
                 (rev.resultado === res ? ", sin cambios. " : ". ") : "");
        vistaActual = "cache";
        pintarPaso2(filaAcceso() + Fiscontable.bloqueEstado({
            icono: "documento", tono: contradice ? tonoSentido(rev.resultado) : tono,
            titulo: contradice ? "Revisada en el SAT el " + fechaLarga(rev.revisada_en) + " · " + rev.resultado : titulo + (res ? " · " + res : ""),
            detalle: detalle + (estado.cache.expira_en ? "Se conserva hasta el " + fechaLarga(estado.cache.expira_en) + "." : ""),
            // (pase 49 D1) «Solicitar nueva al SAT» es el botón verde de la cabeza: aquí ya no va (un solo verde por pantalla)
            acciones: (contradice
                ? [{ id: "btn-ver-cache", texto: "Ver la guardada" }, { id: "btn-cache", texto: "Descargar" }, { id: "btn-enviar-cache", texto: "Enviar por correo" }]
                : [{ id: "btn-ver-cache", texto: "Ver" }, { id: "btn-cache", texto: "Descargar" }, { id: "btn-enviar-cache", texto: "Enviar por correo" }])
                .concat(ant ? [{ id: "btn-anterior", texto: "La anterior (" + fechaLarga(ant.generado_en) + (ant.resultado ? " · " + ant.resultado : "") + ")" }] : [])
        }));
        // corto («Solicitar nueva», como en la propuesta para el celular) para que la fila del título quepa a 1280 con el menú lateral
        verdeCabeza("btn-nueva", "Solicitar nueva", "Solicitar nueva al SAT, con lo elegido en «Contraseña | e.firma»");
        if (ant) $("btn-anterior").addEventListener("click", function () {
            Fiscontable.verPdf(API + "/api/documentos/anterior?rfc=" + encodeURIComponent(elegido.rfc) + "&tipo=" + MODULO.tipo,
                { titulo: MODULO.nombre.charAt(0).toUpperCase() + MODULO.nombre.slice(1) + " anterior · " + elegido.rfc,
                  nombre: nombreArchivo(elegido.rfc, ant.generado_en, "_anterior") });
        });
        $("btn-enviar-cache").addEventListener("click", function () {
            Fiscontable.enviarCorreo({ titulo: "Enviar " + MODULO.nombre + " de " + (elegido.alias || elegido.rfc), ruta: "/api/documentos/enviar",
                                       datos: { rfc: elegido.rfc, tipo: MODULO.tipo } });
        });
        $("btn-ver-cache").addEventListener("click", function () {
            Fiscontable.verPdf(API + "/api/documentos/descargar?rfc=" + encodeURIComponent(elegido.rfc) + "&tipo=" + MODULO.tipo,
                { titulo: MODULO.nombre.charAt(0).toUpperCase() + MODULO.nombre.slice(1) + " · " + elegido.rfc, nombre: nombreArchivo(elegido.rfc, estado.cache.generado_en) });
        });

        $("btn-cache").addEventListener("click", async function () {
            var b = this;
            b.disabled = true;
            b.textContent = "Descargando…";
            try {
                await bajarBlob("/api/documentos/descargar?rfc=" + encodeURIComponent(elegido.rfc) +
                    "&tipo=" + MODULO.tipo, nombreArchivo(elegido.rfc, estado.cache.generado_en));
            } catch (resp) {
                alerta("error", "No se pudo descargar el documento guardado. Prueba pidiendo uno nuevo.");
            } finally {
                b.disabled = false;
                b.textContent = "Descargar";
            }
        });

        // 3-dic-2026 (pase 48 I): con lo elegido en «Contraseña | e.firma»
        $("btn-nueva").addEventListener("click", function () {
            if (conCiec()) vistaCiec();
            else if (estado.efirma) generarConEfirmaGuardada();
            else vistaFormulario();
        });
    }

    /* --- Estado B: e.firma guardada, sin documento reciente --- */

    function vistaEfirmaGuardada() {
        // 24-nov-2026: sin PDF guardado pero con revisión semanal, se dice lo que encontró la revisión (no «sin opinión»)
        var rev = estado && estado.revision && estado.revision.resultado ? estado.revision : null;
        // 26-nov-2026 (el dueño: el texto de relleno sobre el PDF y la e.firma guardada): lo concreto, en corto
        marcar("efirma", "efirma");
        pintarPaso2(filaAcceso() + Fiscontable.bloqueEstado({
            icono: "documento", tono: rev ? tonoSentido(rev.resultado) : "",
            titulo: rev ? MODULO.nombre + " " + rev.resultado.toLowerCase() + " · " + fechaCorta(rev.revisada_en) : "Sin " + MODULO.nombre.toLowerCase() + " del mes",
            detalle: rev ? "Revisada en el SAT; sin PDF guardado." : "Se pide al SAT con la e.firma guardada.",
            acciones: []
        }));
        // (pase 49 D1) en la cabeza: «Generar» si aún no hay la del mes (la propuesta del tema 2)
        verdeCabeza("btn-generar", "Generar", "Solicitar " + MODULO.nombre + " al SAT con la e.firma guardada");
        $("btn-generar").addEventListener("click", generarConEfirmaGuardada);
    }

    /* --- Estado D (2-dic-2026, pase 48 B): con la contraseña del SAT y captcha --- */

    /* 3-dic-2026 (pase 48 M2): «Guardarla para esta empresa» (apagada de fábrica; se guarda solo si el SAT la acepta) y el aviso
       cuando el SAT rechazó la guardada (se pide escribirla; la guardada solo va con «Usar la guardada»). Lo común vive en
       con-contrasena.js (FcConContrasena.estado / apartar / usarGuardada). */
    var ciecInfo = { rfc: "", rechazada: null, puedeGuardar: false };
    function escribirCiec(si) {
        if ($("ciec-guardada-nota")) $("ciec-guardada-nota").hidden = si || !!ciecInfo.rechazada;
        if ($("ciec-nota-guardada")) $("ciec-nota-guardada").hidden = !!ciecInfo.rechazada;
        if ($("campo-ciec")) $("campo-ciec").hidden = !si;
        if ($("caja-guardar-ciec")) { $("caja-guardar-ciec").hidden = !si || !ciecInfo.puedeGuardar; if (!si) $("chk-guardar-ciec").checked = false; }
    }
    async function revisarCiecGuardada(quien) {
        if (!window.FcConContrasena || !FcConContrasena.estado) return;
        var e = await FcConContrasena.estado(quien.rfc);
        if (!e || !elegido || elegido.rfc !== quien.rfc || vistaActual !== "ciec") return;
        ciecInfo = { rfc: quien.rfc, rechazada: e.rechazada || null, puedeGuardar: !!e.puede_guardar };
        if (e.rechazada && $("ciec-rechazada")) {
            $("ciec-rechazada-texto").textContent = e.aviso;
            $("ciec-rechazada").hidden = false;
            escribirCiec(true);
        } else {
            escribirCiec(!$("campo-ciec").hidden);
        }
    }

    function vistaCiec() {
        var guardada = !!(estado && estado.ciec);
        var enCabeza = !!document.querySelector("#cabeza-verde .fc-cabeza__btn--una");
        ciecInfo = { rfc: elegido ? elegido.rfc : "", rechazada: null, puedeGuardar: false };
        marcar("ciec", "ciec");
        pintarPaso2(filaAcceso() +
            '<div class="ficha fade-in">' +
              '<p class="ficha__nota" style="margin-bottom:14px">Con la contraseña del SAT: pide un captcha.' +
                (guardada ? '<span id="ciec-nota-guardada"> Se usará la contraseña guardada de este cliente.</span>' : "") + "</p>" +
              '<p class="fc-ciec-respaldo" id="ciec-rechazada" role="status" hidden style="margin:0 0 12px">' +
                '<span class="fc-ciec-respaldo__texto" id="ciec-rechazada-texto"></span>' +
                '<button type="button" class="pc-cambiar" id="btn-ciec-usar-guardada" style="padding:2px 8px">Usar la guardada</button></p>' +
              (guardada
                ? '<p class="pc-pista pc-pista--bien" id="ciec-guardada-nota">Contraseña guardada ' +
                    '<button type="button" class="pc-cambiar" id="btn-ciec-otra" style="margin-left:6px;padding:2px 8px">Escribir otra</button></p>'
                : "") +
              '<label class="campo" id="campo-ciec"' + (guardada ? " hidden" : "") + '>' +
                '<span class="campo__etiqueta">Contraseña del SAT (CIEC)</span>' +
                '<input type="password" id="ciec" autocomplete="new-password" class="campo__control"></label>' +
              '<label class="marca" id="caja-guardar-ciec" hidden style="margin:10px 0 14px;font-size:13px">' +
                '<input type="checkbox" id="chk-guardar-ciec"> Guardarla para esta empresa</label>' +
              (MODULO.adicional ?
                '<label class="interruptor"><input type="checkbox" id="chk-adicional-ciec">' +
                "<span><strong>Traer también la " + esc(MODULO.adicional) + "</strong>" +
                "<span>En la misma sesión del SAT.</span></span></label>" : "") +
              (enCabeza ? "" : '<button type="button" class="boton-principal" id="btn-generar-ciec">Solicitar ' + esc(MODULO.nombre) + " al SAT</button>") +
            "</div>");
        // 4-dic-2026 (revisión del pase 49 D1): con Contraseña el verde también va en la cabeza, junto a «Contraseña | e.firma» (antes
        // bajaba al final de la tarjeta y la cabeza se quedaba sin verde solo con este selector). Mismo texto que con la e.firma:
        // «Solicitar nueva» si ya hay la del mes, «Generar» si no. Enter en la contraseña también la pide.
        if (enCabeza) verdeCabeza("btn-generar-ciec", estado && estado.cache ? "Solicitar nueva" : "Generar",
            "Solicitar " + MODULO.nombre + " al SAT con la contraseña (pide captcha)");
        if ($("ciec")) $("ciec").addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); generarConCiec(); } });
        if ($("btn-ciec-otra")) $("btn-ciec-otra").addEventListener("click", function () {
            escribirCiec(true); $("ciec").focus();
        });
        $("btn-ciec-usar-guardada").addEventListener("click", async function () {
            var quien = elegido;
            if (!quien) return;
            try { await FcConContrasena.usarGuardada(quien.rfc); } catch (e) { alerta("error", e.message || "No se pudo."); return; }
            if (!elegido || elegido.rfc !== quien.rfc) return;
            ciecInfo.rechazada = null;
            $("ciec-rechazada").hidden = true;
            if ($("ciec")) $("ciec").value = "";
            escribirCiec(false);
        });
        $("btn-generar-ciec").addEventListener("click", generarConCiec);
        if (elegido) revisarCiecGuardada(elegido);
    }

    var trabajosCiec = {};       // 2-dic-2026 (pase 48 E): los trámites con contraseña (si fallan, se vuelve a esa ficha)

    async function generarConCiec() {
        sinAlerta();
        var quien = elegido;
        if (!quien || !estado) return;
        if (enCurso[quien.rfc]) { alerta("error", "Ya se está generando este documento. Espera a que termine."); return; }
        var escrita = $("ciec") && !$("campo-ciec").hidden ? $("ciec").value : "";
        var conGuardada = !escrita && estado.ciec && !(ciecInfo.rfc === quien.rfc && ciecInfo.rechazada);
        if (!escrita && !conGuardada) { alerta("error", "Escribe la contraseña del SAT (CIEC) de esta empresa."); return; }
        var guardar = !!escrita && $("caja-guardar-ciec") && !$("caja-guardar-ciec").hidden && $("chk-guardar-ciec").checked;
        var adicional = $("chk-adicional-ciec") ? $("chk-adicional-ciec").checked : false;
        var boton = $("btn-generar-ciec");
        if (!boton || boton.disabled) return;                // (revisión D1) Enter dos veces no arranca dos trámites
        var textoBoton = boton.textContent;
        boton.disabled = true; boton.textContent = "Arrancando…";
        var sigue = function () { return !!(elegido && elegido.rfc === quien.rfc); };
        if (acceso) acceso.usado();                          // (M2) esta empresa recuerda «Contraseña»
        try {
            // (M2) «Guardarla para esta empresa»: se aparta y se guarda solo si el SAT la acepta
            if (guardar) await FcConContrasena.apartar({ rfc: quien.rfc, nombre: quien.alias || quien.rfc, ciec: escrita });
            var resp = await fetch(API + "/api/ciec/tramite", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ rfcs: [quien.rfc], constancia: MODULO.tipo === "csf" || adicional, opinion: MODULO.tipo === "opinion" || adicional,
                                       ciec: escrita || null }) });
            if ($("ciec")) $("ciec").value = "";              // la contraseña no se queda en la pantalla
            if (!resp.ok) throw new Error(await leerError(resp));
            var datos = await resp.json(), job = datos.trabajos && datos.trabajos[0];
            if (!job) throw new Error("No se pudo empezar.");
            trabajosCiec[job.job_id] = 1;
            if (sigue()) vistaProgreso("Abriendo el SAT… en un momento te pide el captcha.");
            vigilarTrabajo(job.job_id, quien);
            if (window.FcCaptcha) FcCaptcha.vigilar([job.job_id]);
            Fiscontable.refrescarDescargas();
        } catch (e) {
            var msj = (e && e.message) || await leerError(null);
            if (sigue()) { alerta("error", msj); boton.disabled = false; boton.textContent = textoBoton; }
            else avisoOtra({ rfc: quien.rfc, nombre: quien.alias || quien.rfc }, false, "No se pudo pedir la " + MODULO.nombre + " de " + (quien.alias || quien.rfc) + ": " + msj);
        }
    }

    async function generarConEfirmaGuardada() {
        var quien = elegido;
        if (!quien) return;
        if (enCurso[quien.rfc]) {
            alerta("error", "Ya se está generando este documento. Espera a que termine.");
            return;
        }
        if (acceso) acceso.usado();                          // (M2) esta empresa recuerda «e.firma»
        sinAlerta();
        vistaProgreso("Arrancando…");
        // Mientras el servidor contesta se puede cambiar de empresa: lo que regrese es de «quien», no de la que esté en pantalla
        var sigue = function () { return !!(elegido && elegido.rfc === quien.rfc); };
        try {
            var resp = await fetch(API + "/api/clientes/" + encodeURIComponent(quien.rfc) +
                "/generar-" + MODULO.slug, { method: "POST", credentials: "include" });
            if (!resp.ok) {
                var msj = await leerError(resp);
                if (sigue()) { alerta("error", msj); vistaEfirmaGuardada(); }
                else avisoOtra({ rfc: quien.rfc, nombre: quien.alias || quien.rfc }, false, "No se pudo pedir la " + MODULO.nombre + " de " + (quien.alias || quien.rfc) + ": " + msj);
                return;
            }
            var datos = await resp.json();
            vigilarTrabajo(datos.job_id, quien);
            Fiscontable.refrescarDescargas();
        } catch (e) {
            var m = await leerError(null);
            if (sigue()) { alerta("error", m); vistaEfirmaGuardada(); }
            else avisoOtra({ rfc: quien.rfc, nombre: quien.alias || quien.rfc }, false, "No se pudo pedir la " + MODULO.nombre + " de " + (quien.alias || quien.rfc) + ": " + m);
        }
    }

    /* --- Estado C: hay que subir la e.firma --- */

    function vistaFormulario() {
        var registrado = estado && estado.registrado;
        var yaTieneGuardada = estado && estado.efirma;

        marcar("formulario", "efirma");
        pintarPaso2(filaAcceso() +
            '<div class="ficha fade-in">' +
              '<p class="ficha__nota" style="margin-bottom:14px">Su e.firma viaja cifrada y se borra del servidor al terminar.</p>' +

              (elegido.cer
                ? '<label class="campo"><span class="campo__etiqueta">Clave privada (.key)</span>' +
                    '<input type="file" id="key" accept=".key" class="campo__archivo"></label>' +
                  '<p class="pc-pista pc-pista--bien" id="pista-cer">Certificado: ' + esc(elegido.cer.name) +
                    ' <button type="button" class="pc-cambiar" id="btn-otro-cer" style="margin-left:6px;padding:2px 8px">Cambiar</button></p>'
                : '<div class="dos">' +
                    '<label class="campo"><span class="campo__etiqueta">Certificado (.cer)</span>' +
                      '<input type="file" id="cer" accept=".cer" class="campo__archivo"></label>' +
                    '<label class="campo"><span class="campo__etiqueta">Clave privada (.key)</span>' +
                      '<input type="file" id="key" accept=".key" class="campo__archivo"></label>' +
                  "</div>" +
                  '<p class="pc-pista" id="pista-cer"></p>') +

              '<label class="campo" style="margin-top:8px">' +
                '<span class="campo__etiqueta">Contraseña de la e.firma</span>' +
                '<span style="position:relative;display:block">' +
                  '<input type="password" id="password" autocomplete="new-password" class="campo__control" style="padding-right:44px">' +
                  '<button type="button" class="ojo" id="ver-password" aria-label="Mostrar contraseña">' +
                    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
                    '<path d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/><path d="M2.5 12C3.7 7.9 7.5 5 12 5s8.3 2.9 9.5 7c-1.2 4.1-5 7-9.5 7s-8.3-2.9-9.5-7z"/></svg>' +
                  "</button></span></label>" +

              (MODULO.adicional ?
                '<label class="interruptor"><input type="checkbox" id="chk-adicional">' +
                "<span><strong>Traer también la " + esc(MODULO.adicional) + "</strong>" +
                "<span>Se saca en la misma sesión, sin volver a pedir los datos.</span></span></label>" : "") +

              (yaTieneGuardada || !puedeGuardarEfirma ? "" :
                '<label class="interruptor"><input type="checkbox" id="chk-guardar">' +
                '<span><strong>Guardar esta e.firma</strong><span>' +
                (registrado && registrado.existe
                    ? "Queda cifrada en la ficha de " + esc(registrado.alias) + ", para no volver a subirla."
                    : "Queda cifrada y este RFC se da de alta en tu directorio.") +
                "</span></span></label>" +
                '<div class="campo" id="campo-alias" hidden style="margin-top:2px">' +
                  '<span class="campo__etiqueta">Nombre del cliente</span>' +
                  '<input type="text" id="alias" class="campo__control" placeholder="Ej. Constructora del Caribe" value="' +
                    esc(elegido.nombreCert || "") + '">' +
                "</div>") +

              '<div id="msat-autoriza" style="margin-top:12px"></div>' +
              '<button type="button" class="boton-principal" id="btn-generar">Generar ' + esc(MODULO.nombre) + "</button>" +
            "</div>");
        // 19-nov-2026: la casilla de la autorización del titular (se esconde si esa empresa ya la tiene)
        autMsat = window.FcAutorizacion ? window.FcAutorizacion.montar("msat-autoriza", { rfc: elegido.rfc }) : null;

        // 1-dic-2026 (el dueño, privacidad): el ojito dice su estado y la contraseña vuelve a ocultarse al elegir o cambiar un
        // archivo de la e.firma (este formulario se arma de nuevo, oculto, cada vez que se elige una empresa)
        var ponerOjo = function (ver) {
            var c = $("password"), b = $("ver-password");
            if (!c || !b) return;
            c.type = ver ? "text" : "password";
            b.setAttribute("aria-pressed", String(!!ver));
            b.setAttribute("aria-label", ver ? "Ocultar contraseña" : "Mostrar contraseña");
            b.title = ver ? "Ocultar contraseña" : "Mostrar contraseña";
        };
        ponerOjo(false);
        $("ver-password").addEventListener("click", function () { ponerOjo($("password").type === "password"); });
        ["cer", "key"].forEach(function (id) { if ($(id)) $(id).addEventListener("change", function () { ponerOjo(false); }); });

        // El RFC ya lo eligió el usuario en el paso 1, así que el .cer
        // ahora sirve para CONFIRMAR que corresponde. Antes el RFC salía
        // del certificado y una confusión de archivos era invisible.
        if ($("btn-otro-cer")) {
            $("btn-otro-cer").addEventListener("click", function () {
                if (paso) paso.reabrir();
            });
        }

        if ($("cer")) $("cer").addEventListener("change", async function (e) {
            var pista = $("pista-cer");
            var archivo = e.target.files[0];
            if (!archivo) { pista.textContent = ""; return; }

            pista.className = "pc-pista";
            pista.textContent = "Leyendo el certificado…";
            var rfcCert = await extraerRFCDeCertificado(archivo);

            if (!rfcCert) {
                pista.textContent = "No pudimos leer el RFC del certificado. Si estás seguro de que es el correcto, continúa.";
                return;
            }
            if (rfcCert !== elegido.rfc) {
                pista.className = "pc-pista pc-pista--mal";
                pista.textContent = "Cuidado: este certificado es de " + esc(rfcCert) +
                    " y elegiste " + esc(elegido.rfc) + ".";
                return;
            }
            pista.className = "pc-pista pc-pista--bien";
            pista.textContent = "El certificado corresponde a " + esc(rfcCert) + ".";
        });

        var chkGuardar = $("chk-guardar");
        if (chkGuardar) {
            chkGuardar.addEventListener("change", function () {
                var hacenFaltaDatos = this.checked && !(registrado && registrado.existe);
                $("campo-alias").hidden = !hacenFaltaDatos;
                if (hacenFaltaDatos) $("alias").focus();
            });
        }

        $("btn-generar").addEventListener("click", generarConFormulario);
    }

    async function generarConFormulario() {
        sinAlerta();
        var quien = elegido;
        if (!quien || !estado) return;
        if (enCurso[quien.rfc]) {
            alerta("error", "Ya se está generando este documento. Espera a que termine.");
            return;
        }
        if (acceso) acceso.usado();                          // (M2) esta empresa recuerda «e.firma»

        var cer = elegido.cer || ($("cer") && $("cer").files[0]);
        var key = $("key").files[0];
        var password = $("password").value;
        if (!cer || !key || !password) {
            alerta("error", "Faltan el .cer, el .key o la contraseña.");
            return;
        }
        if (autMsat && !autMsat.exigir()) {
            alerta("error", "Marca la casilla de la autorización del titular para usar su e.firma.");
            return;
        }

        var chkGuardar = $("chk-guardar");
        var quiereGuardar = !!(chkGuardar && chkGuardar.checked);
        var alias = $("alias") ? $("alias").value.trim() : "";
        var esNuevo = quiereGuardar && !(estado.registrado && estado.registrado.existe);

        if (esNuevo && !alias) {
            alerta("error", "Escribe el nombre del cliente para darlo de alta, o desactiva el guardado de la e.firma.");
            return;
        }

        var adicional = $("chk-adicional") ? $("chk-adicional").checked : false;

        var cuerpo = new FormData();
        cuerpo.append("rfc", quien.rfc);
        cuerpo.append("password", password);
        cuerpo.append("cer", cer);
        cuerpo.append("key", key);
        cuerpo.append("descargar_csf", MODULO.tipo === "csf" ? "true" : String(adicional));
        cuerpo.append("descargar_32d", MODULO.tipo === "opinion" ? "true" : String(adicional));
        cuerpo.append("guardar_efirma", String(quiereGuardar));
        cuerpo.append("autorizo", autMsat ? autMsat.valor() : "false");
        cuerpo.append("alias_cliente", alias);

        var boton = $("btn-generar");
        boton.disabled = true;
        boton.textContent = "Arrancando…";

        var sigue = function () { return !!(elegido && elegido.rfc === quien.rfc); };
        var fallo = function (msj) {
            if (!sigue()) {
                avisoOtra({ rfc: quien.rfc, nombre: quien.alias || quien.rfc }, false, "No se pudo pedir la " + MODULO.nombre + " de " + (quien.alias || quien.rfc) + ": " + msj);
                return;
            }
            alerta("error", msj);
            boton.disabled = false;
            boton.textContent = "Generar " + MODULO.nombre;
        };
        try {
            var resp = await fetch(API + "/api/" + MODULO.slug + "/iniciar",
                { method: "POST", credentials: "include", body: cuerpo });
            if (!resp.ok) { fallo(await leerError(resp)); return; }
            var datos = await resp.json();
            if (sigue()) vistaProgreso("Arrancando…");
            vigilarTrabajo(datos.job_id, quien);
            Fiscontable.refrescarDescargas();
        } catch (e) {
            fallo(await leerError(null));
        }
    }

    /* --- Progreso de un trabajo individual --- */

    function vistaProgreso(mensaje) {
        vistaActual = "progreso";
        pintarPaso2(
            '<div class="ficha fade-in">' +
              '<h2 class="ficha__titulo">En proceso</h2>' +
              '<p class="ficha__nota" id="progreso-texto">' + esc(mensaje) + "</p>" +
              '<div class="progress-track" style="margin-top:12px"><div class="progress-fill" id="progreso-fill" style="width:6%"></div></div>' +
              '<p class="ficha__nota" style="margin-top:10px">Puedes seguir trabajando: esto sigue corriendo ' +
              "y lo vas a encontrar en Mis descargas.</p>" +
            "</div>");
    }

    // La barra y el texto de avance de un seguimiento, solo si su empresa es la que está en pantalla
    function pintarAvance(seg) {
        if (!elegido || elegido.rfc !== seg.rfc) return;
        var fill = $("progreso-fill"), texto = $("progreso-texto");
        if (fill && seg.ancho) fill.style.width = seg.ancho + "%";
        if (texto && seg.texto) texto.textContent = seg.texto;
    }

    /* Sigue un trabajo hasta que termina. 23-nov-2026 (auditoría web-1): antes, al terminar, escribía en la pantalla que
       estuviera abierta: si la persona ya había cambiado a otra empresa, esa otra quedaba «generada hoy», con Ver, Descargar
       y Enviar apuntando a su documento viejo, y se bajaba el PDF de la primera. Ahora cada seguimiento sabe de qué empresa
       es («quien»): la pantalla solo se toca si esa empresa sigue elegida; si no, queda un aviso con el documento de ella.
       Un mismo trabajo se sigue una sola vez, aunque se vuelva a elegir la empresa. */
    function vigilarTrabajo(jobId, quien) {
        quien = quien || elegido;
        if (!quien || !jobId) return;
        var rfc = quien.rfc;
        enCurso[rfc] = jobId;
        if (seguimientos[jobId]) { pintarAvance(seguimientos[jobId]); return; }
        var seg = seguimientos[jobId] = { rfc: rfc, nombre: quien.alias || rfc, segundos: 0, ancho: 0, texto: "", ocupado: false };
        var aqui = function () { return !!(elegido && elegido.rfc === rfc); };
        var cerrar = function () {
            clearInterval(seg.intervalo);
            delete seguimientos[jobId];
            if (enCurso[rfc] === jobId) delete enCurso[rfc];
            pintarEnCurso();
        };

        async function vuelta() {
            seg.segundos += 2;
            var resp;
            try {
                resp = await fetch(API + "/api/trabajos/" + jobId, { credentials: "include" });
            } catch (e) {
                return;    // tropiezo de red: se reintenta en la siguiente vuelta
            }
            if (resp.status === 423) return;    // pantalla bloqueada: el trabajo sigue en el servidor; se pregunta al desbloquear
            if (!resp.ok) {
                cerrar();
                var msj = await leerError(resp);
                if (aqui()) { alerta("error", msj); vistaFormulario(); }
                else avisoOtra(seg, false, "No se pudo seguir la " + MODULO.nombre + " de " + seg.nombre + ": " + msj);
                return;
            }

            var t = await resp.json();

            if (t.estado === "procesando") {
                seg.ancho = Math.min(10 + seg.segundos * 2, 92);
                seg.texto = t.progreso || "Procesando… (" + seg.segundos + " s)";
                pintarAvance(seg);
                return;
            }

            cerrar();
            Fiscontable.refrescarDescargas();
            var nombreDescarga = t.nombre_descarga || nombreArchivo(rfc);

            if (t.estado !== "completado") {
                var error = t.mensaje_error || "No se pudo generar el documento.";
                // 2-dic-2026 (pase 48 E): con contraseña se regresa a su ficha, para volver a intentarlo al momento
                if (aqui()) { alerta("error", error); if (trabajosCiec[jobId] && puedeCiec()) vistaCiec(); else vistaFormulario(); }
                else avisoOtra(seg, false, "No salió la " + MODULO.nombre + " de " + seg.nombre + ": " + error);
                return;
            }
            if (!aqui()) {
                // Otra empresa en pantalla (o ninguna): no se baja solo ni se pinta; el aviso trae Ver y Descargar de ESTE
                avisoOtra(seg, true, "Ya está la " + MODULO.nombre + " de " + seg.nombre + ".", jobId);
                return;
            }

            seg.ancho = 100; pintarAvance(seg);
            quitarAjenos();
            if (t.en_pc && t.en_pc.rutas && t.en_pc.rutas.length) {
                // Lo hizo el agente: ya está en esa PC, no se baja otra vez
                alerta("bien", nombreDoc() + " disponible en tu equipo.");
                $("alerta").insertAdjacentElement("afterend", Fiscontable.cajaEnPc(t.en_pc, function (b) {
                    b.disabled = true;
                    bajarBlob("/api/trabajos/" + jobId + "/descargar", nombreDescarga).finally(function () { b.disabled = false; });
                }));
            } else {
                try {
                    await bajarBlob("/api/trabajos/" + jobId + "/descargar", nombreDescarga);
                    if (aqui()) alerta("bien", "Listo. El documento ya se descargó.");
                    else { avisoOtra(seg, true, "Ya está la " + MODULO.nombre + " de " + seg.nombre + " (ya se descargó).", jobId); return; }
                } catch (err) {
                    if (aqui()) alerta("error", "El documento se generó, pero no se pudo descargar automáticamente. Búscalo en Mis descargas.");
                    else { avisoOtra(seg, true, "Ya está la " + MODULO.nombre + " de " + seg.nombre + ".", jobId); return; }   // revisión 23-nov: que no se pierda el aviso
                }
            }
            await pintarRecienHecho(rfc);
        }

        seg.intervalo = setInterval(function () {
            if (seg.ocupado) return;           // la vuelta anterior no ha terminado: no se encima (bajaba el PDF dos veces)
            seg.ocupado = true;
            vuelta().catch(function () { /* se intenta en la siguiente vuelta */ }).finally(function () { seg.ocupado = false; });
        }, 2000);
        sondeos.push(seg.intervalo);
    }

    /* 24-nov-2026 (Alan): al volver a la página (F5), lo que esta persona pidió y sigue en proceso, de cualquier empresa, se
       vuelve a seguir y se dice con SU empresa («Sigue en proceso: constancia de …»); al terminar sale su aviso con Ver y
       Descargar de ESE documento (avisoOtra), o su pantalla si es la empresa elegida. */
    async function retomarEnCurso() {
        try {
            var r = await fetch(API + "/api/trabajos/en-curso?tipo=" + encodeURIComponent(MODULO.tipo), { credentials: "include" });
            if (!r.ok) return;
            var d = await r.json();
            (d.trabajos || []).forEach(function (t) {
                if (seguimientos[t.job_id]) return;
                vigilarTrabajo(t.job_id, { rfc: t.rfc, alias: t.alias && t.alias !== t.rfc ? t.alias : "" });
                if (seguimientos[t.job_id]) seguimientos[t.job_id].retomado = true;
            });
            // 2-dic-2026 (pase 48 B): si alguno va con contraseña (y espera su turno o su captcha), su captcha sale aquí
            if (window.FcCaptcha) FcCaptcha.vigilar((d.trabajos || []).map(function (t) { return t.job_id; }));
            pintarEnCurso();
        } catch (e) { /* no es bloqueante */ }
    }
    // Una línea con los retomados que no son de la empresa en pantalla (la de la pantalla ya muestra su avance)
    function pintarEnCurso() {
        var nombres = Object.keys(seguimientos).map(function (id) { return seguimientos[id]; })
            .filter(function (g) { return g.retomado && !(elegido && elegido.rfc === g.rfc); })
            .map(function (g) { return g.nombre; });
        var caja = $("en-curso-otras");
        if (!nombres.length) { if (caja) caja.remove(); return; }
        if (!caja) {
            caja = document.createElement("p");
            caja.id = "en-curso-otras"; caja.className = "ficha__nota"; caja.setAttribute("role", "status");
            caja.style.cssText = "margin:0 0 12px;overflow-wrap:anywhere";
            $("alerta").insertAdjacentElement("beforebegin", caja);
        }
        caja.textContent = "Sigue en proceso: " + MODULO.nombre.toLowerCase() + " de " + nombres.join(", ") + ". Te avisamos aquí al terminar.";
    }

    // El documento recién hecho, con lo que el servidor sabe de él (resultado, hasta cuándo se guarda). Sin respuesta, la fecha de hoy.
    async function pintarRecienHecho(rfc) {
        var nuevo = null;
        try {
            var r = await fetch(API + "/api/documentos/estado?rfc=" + encodeURIComponent(rfc) + "&tipo=" + MODULO.tipo, { credentials: "include" });
            if (r.ok) { var d = await r.json(); if (d.existe) nuevo = d; }
        } catch (e) { /* se pinta con lo mínimo */ }
        if (!elegido || elegido.rfc !== rfc || !estado) return;     // cambió de empresa mientras tanto: esa pantalla ya se pintó sola
        estado.cache = nuevo || { generado_en: new Date().toISOString().slice(0, 19) };
        vistaCache();
    }

    /* =================================== MODO MASIVO (por lote) */

    var esMovil = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
        window.matchMedia("(pointer: coarse)").matches;

    async function mostrarCuota() {
        try {
            var resp = await fetch(API + "/api/mi-cuota", { credentials: "include" });
            if (!resp.ok) return;
            var cuota = await resp.json();
            if (cuota.limite === null) return;

            var linea = $("linea-cuota");
            if (cuota.limite === 0) {
                linea.textContent = "Tu plan no incluye descargas masivas. Puedes sacar los documentos de uno en uno.";
                linea.hidden = false;
                return;
            }
            linea.textContent = cuota.disponibles === 0
                ? "Ya usaste los " + cuota.limite + " contribuyentes de hoy. El contador se reinicia mañana."
                : "Hoy te quedan " + cuota.disponibles + " de " + cuota.limite +
                  " contribuyentes. Los que ya tengas descargados no cuentan.";
            linea.hidden = false;
        } catch (e) { /* si no se puede consultar, no se dice nada */ }
    }

    // Lote que se cortó a la mitad (se reinició el servidor): aquí mismo se descarga lo que sí salió y se reanudan
    // los que faltan, sin volver a subir la carpeta ni gastar del contador lo que ya estaba hecho.
    async function mostrarCortados() {
        var caja = $("lotes-cortados");
        if (!caja) {
            caja = document.createElement("div");
            caja.id = "lotes-cortados";
            $("linea-cuota").insertAdjacentElement("afterend", caja);
        }
        var lotes = [];
        try {
            var resp = await fetch(API + "/api/procesos", { credentials: "include" });
            if (resp.ok) lotes = (await resp.json()).filter(function (p) {
                return p.clase === "lote" && p.tipo === MODULO.tipo && p.estado === "interrumpido" &&
                    (p.se_puede_reanudar || p.parcial);
            });
        } catch (e) { /* sin aviso */ }
        caja.innerHTML = lotes.map(function (p) {
            var faltan = Math.max((p.total || 0) - (p.exitosos || 0), 0);
            return '<div class="nota nota--alerta" style="margin-bottom:14px">' +
                "<p><strong>Un lote de " + (p.total || "varios") + " contribuyentes se cortó a la mitad</strong> " +
                "(se reinició el servidor). Ya salieron " + (p.exitosos || 0) + (faltan ? "; faltan " + faltan : "") + ".</p>" +
                (p.se_puede_reanudar ? "" : '<p style="margin-top:6px">Ya no se puede reanudar (pasaron más de 72 h). ' +
                    "Vuelve a subir el lote: lo que ya salió se aprovecha y no cuenta para el límite del día.</p>") +
                '<div class="botonera botonera--chica">' +
                (p.parcial ? '<button type="button" class="boton-secundario" data-cortado="bajar" data-id="' + esc(p.id) +
                    '" data-url="' + esc(p.url_descarga) + '">Bajar lo que salió (' + (p.exitosos || 0) + ")</button>" : "") +
                (p.se_puede_reanudar ? '<button type="button" class="boton-principal" data-cortado="reanudar" data-id="' + esc(p.id) +
                    '">Reanudar ' + (faltan ? "los " + faltan + " que faltan" : "el lote") + "</button>" : "") +
                '<button type="button" class="boton-secundario" data-cortado="quitar" data-id="' + esc(p.id) + '">Quitar aviso</button>' +
                "</div></div>";
        }).join("");
    }

    async function accionCortado(e) {
        var boton = e.target.closest("[data-cortado]");
        if (!boton) return;
        var accion = boton.dataset.cortado, id = boton.dataset.id, original = boton.textContent;
        sinAlerta();
        boton.disabled = true;
        try {
            if (accion === "bajar") {
                boton.textContent = "Bajando…";
                await bajarBlob(boton.dataset.url, "Lote_parcial.zip");
            } else if (accion === "reanudar") {
                boton.textContent = "Reanudando…";
                var resp = await fetch(API + "/api/lotes/" + id + "/reanudar", { method: "POST", credentials: "include" });
                if (!resp.ok) { alerta("error", await leerError(resp)); return; }
                mostrarCortados();                 // si había otro lote cortado, su aviso se queda
                alerta("bien", "Se reanudó el lote. Sigue donde se quedó; lo que ya salió no se vuelve a pedir al SAT.");
                vigilarLote(id, $("btn-masivo"), $("btn-masivo").textContent);
                $("btn-masivo").disabled = true;
                Fiscontable.refrescarDescargas();
                return;
            } else if (accion === "quitar") {
                if (!(await Fiscontable.preguntar("¿Quitar este lote? Ya no se podrá reanudar."))) return;
                await fetch(API + "/api/lotes/" + id + "/descartar", { method: "DELETE", credentials: "include" }).catch(function () {});
                await fetch(API + "/api/procesos/lote/" + id, { method: "DELETE", credentials: "include" });
                await mostrarCortados();
                Fiscontable.refrescarDescargas();
                return;
            }
        } catch (err) {
            alerta("error", err && err.status ? await leerError(err) : await leerError(null));
        } finally {
            boton.disabled = false;
            boton.textContent = original;
        }
    }

    function prepararDropzone() {
        var zona = $("dropzone");
        var input = $("folder_input");

        if (esMovil) {
            $("dropzone-titulo").textContent = "Toca para seleccionar los archivos";
            $("dropzone-subtitulo").textContent = "Elige el directorio.xlsx y todos los .cer/.key a la vez";
        } else {
            input.setAttribute("webkitdirectory", "");
            input.setAttribute("directory", "");
        }

        zona.addEventListener("click", function () { input.click(); });
        input.addEventListener("change", function (e) { validarCarpeta(Array.from(e.target.files)); });

        ["dragenter", "dragover", "dragleave", "drop"].forEach(function (evento) {
            zona.addEventListener(evento, function (e) { e.preventDefault(); e.stopPropagation(); });
        });
        ["dragenter", "dragover"].forEach(function (evento) {
            zona.addEventListener(evento, function () { zona.classList.add("dropzone--activa"); });
        });
        ["dragleave", "drop"].forEach(function (evento) {
            zona.addEventListener(evento, function () { zona.classList.remove("dropzone--activa"); });
        });

        zona.addEventListener("drop", async function (e) {
            var archivos = [];
            var items = e.dataTransfer.items;
            for (var i = 0; i < items.length; i++) {
                var entrada = items[i].webkitGetAsEntry();
                if (entrada) archivos = archivos.concat(await leerEntrada(entrada));
            }
            validarCarpeta(archivos);
        });
    }

    async function leerEntrada(entrada) {
        if (entrada.isFile) return [await new Promise(function (r) { entrada.file(r); })];
        if (!entrada.isDirectory) return [];
        var lector = entrada.createReader();
        var hijos = await new Promise(function (r) { lector.readEntries(r); });
        var archivos = [];
        for (var i = 0; i < hijos.length; i++) archivos = archivos.concat(await leerEntrada(hijos[i]));
        return archivos;
    }

    function validarCarpeta(archivos) {
        archivosLote = archivos.filter(function (f) {
            var n = f.name.toLowerCase();
            return n.endsWith(".cer") || n.endsWith(".key") || n.endsWith(".xlsx");
        });

        var excel = archivosLote.find(function (f) { return f.name.toLowerCase() === "directorio.xlsx"; });
        var panel = $("panel-validacion");
        var lista = $("lista-errores");
        var btn = $("btn-masivo");

        panel.hidden = false;
        lista.innerHTML = "";
        btn.disabled = true;

        if (!excel) {
            lista.innerHTML = "<li>No encontramos <strong>directorio.xlsx</strong> entre los archivos que elegiste.</li>";
            return;
        }

        lista.innerHTML = "<li>Revisando el Excel…</li>";

        var lector = new FileReader();
        lector.onload = function (e) {
            try {
                var filas = window.Fiscontable.leerXlsx(new Uint8Array(e.target.result));      // lector propio (comun/leer-xlsx.js)

                if (!filas.length) {
                    lista.innerHTML = "<li>El Excel no tiene ningún renglón que procesar.</li>";
                    return;
                }

                var nombres = archivosLote.map(function (f) { return f.name.toLowerCase(); });
                var faltantes = [];

                filas.forEach(function (fila, i) {
                    var rfc = fila.RFC ? String(fila.RFC).trim() : "Renglón " + (i + 2);
                    var cer = fila.Archivo_CER ? String(fila.Archivo_CER).trim().toLowerCase() : "";
                    var key = fila.Archivo_KEY ? String(fila.Archivo_KEY).trim().toLowerCase() : "";
                    if (cer && !cer.endsWith(".cer")) cer += ".cer";
                    if (key && !key.endsWith(".key")) key += ".key";

                    if (!cer || nombres.indexOf(cer) === -1) {
                        faltantes.push("<li><strong>" + esc(rfc) + "</strong>: falta el .cer (" +
                            esc(cer || "celda vacía") + ")</li>");
                    }
                    if (!key || nombres.indexOf(key) === -1) {
                        faltantes.push("<li><strong>" + esc(rfc) + "</strong>: falta el .key (" +
                            esc(key || "celda vacía") + ")</li>");
                    }
                });

                if (faltantes.length) {
                    lista.innerHTML = faltantes.join("");
                    return;
                }

                lista.innerHTML = '<li class="ok">Los ' + filas.length +
                    " renglones tienen sus archivos. Revisando contra el servidor…</li>";
                revisarLoteEnServidor();
            } catch (err) {
                lista.innerHTML = "<li>No se pudo leer el Excel. Verifica que no esté dañado.</li>";
            }
        };
        lector.readAsArrayBuffer(excel);
    }

    async function revisarLoteEnServidor() {
        var panel = $("panel-revision");
        var contenido = $("revision-contenido");
        panel.hidden = false;
        contenido.innerHTML = '<p class="ficha__nota">Revisando e.firmas y documentos existentes…</p>';

        var cuerpo = new FormData();
        archivosLote.forEach(function (f) { cuerpo.append("archivos_lote", f); });
        cuerpo.append("tipo_documento", MODULO.tipo);

        try {
            var resp = await fetch(API + "/api/lote/revisar",
                { method: "POST", credentials: "include", body: cuerpo });
            if (!resp.ok) {
                contenido.innerHTML = '<p class="ficha__nota">No se pudo revisar por adelantado. Puedes continuar de todos modos.</p>';
                $("btn-masivo").disabled = false;
                return;
            }
            revisionLote = await resp.json();
            await pintarRevision();
        } catch (e) {
            contenido.innerHTML = '<p class="ficha__nota">No se pudo revisar por adelantado. Puedes continuar de todos modos.</p>';
            $("btn-masivo").disabled = false;
        }
    }

    async function pintarRevision() {
        var r = revisionLote;
        var listos = r.listos.length, yaHay = r.ya_existentes.length, malos = r.con_problemas.length;

        var html = '<div class="sellos">' +
            '<span class="sello">' + r.total + " en el Excel</span>" +
            (listos ? '<span class="sello sello--bien">' + listos + " por generar</span>" : "") +
            (yaHay ? '<span class="sello sello--info">' + yaHay + " ya descargados</span>" : "") +
            (malos ? '<span class="sello sello--mal">' + malos + " con problemas</span>" : "") +
            "</div>";

        try {
            var resp = await fetch(API + "/api/mi-cuota", { credentials: "include" });
            if (resp.ok) {
                var cuota = await resp.json();
                if (cuota.limite !== null && listos > cuota.disponibles) {
                    html += '<div class="nota nota--alerta">Este lote pediría <strong>' + listos +
                        "</strong> documentos al SAT, pero hoy te quedan <strong>" + cuota.disponibles +
                        "</strong> de " + cuota.limite + ". Divídelo o continúa mañana.</div>";
                }
            }
        } catch (e) { /* sin aviso de cuota */ }

        if (malos) {
            if (bloqueados(r)) html += '<div class="nota nota--alerta"><strong>Así no se puede lanzar el lote:</strong> trae RFC que no están dados de alta ' +
                "(o que no son tuyos en el despacho). Quítalos del Excel o dalos de alta en Clientes, y vuelve a soltar la carpeta.</div>";
            html += '<div class="nota nota--alerta"><strong>Estos no se procesan hasta que los corrijas:</strong><ul>' +
                r.con_problemas.map(function (p) {
                    // rfc_excel (21-nov-2026): el de una empresa del despacho que no es tuya viene con esa llave (ver /api/lote/revisar)
                    return "<li>" + esc(p.rfc || p.rfc_excel || "") + " — " + esc(p.motivo) + "</li>";
                }).join("") + "</ul></div>";
        }

        if (yaHay) {
            html += '<div class="nota nota--info"><p><strong>' + yaHay +
                " de estos RFC ya tienen su documento</strong> de hace menos de " + r.dias_reutilizacion +
                " días. Puedes aprovecharlos y ahorrarte la espera, o pedir todo nuevo.</p>" +
                '<div class="opciones-lote">' +
                  '<label><input type="radio" name="modo-lote" value="reutilizar" checked> Aprovechar los que ya tengo</label>' +
                  '<label><input type="radio" name="modo-lote" value="forzar"> Pedir todos nuevos al SAT</label>' +
                "</div></div>";
        }

        $("revision-contenido").innerHTML = html;

        Array.prototype.forEach.call(document.getElementsByName("modo-lote"), function (radio) {
            radio.addEventListener("change", function () {
                forzarRegenerar = this.value === "forzar";
                actualizarBotonMasivo();
            });
        });

        actualizarBotonMasivo();
    }

    function bloqueados(r) { return (r.con_problemas || []).some(function (p) { return p.bloquea; }); }

    function actualizarBotonMasivo() {
        var btn = $("btn-masivo");
        var r = revisionLote;
        var programar = $("caja-programar-lote");
        if (!r) { btn.disabled = false; if (programar) programar.style.display = "none"; return; }

        if (bloqueados(r)) {          // 21-nov-2026 (auditoría M7): el servidor no arranca un lote con RFC sin dar de alta
            btn.disabled = true;
            btn.textContent = "Quita del Excel los RFC sin dar de alta";
            if (programar) programar.style.display = "none";
            return;
        }
        var cuantos = forzarRegenerar ? r.listos.length + r.ya_existentes.length : r.listos.length;
        // Programar el mismo lote para la madrugada: la carpeta viaja cifrada, no hace falta el directorio
        if (programar) {
            var P = window.Fiscontable.Programar;
            programar.style.display = cuantos === 0 || !P ? "none" : "flex";
            var noche = $("lote-noche");
            if (P && noche && (!noche.value || noche.value < P.nocheSiguiente())) { noche.value = P.nocheSiguiente(); noche.min = P.nocheSiguiente(); }
        }

        if (cuantos === 0 && r.ya_existentes.length && !forzarRegenerar) {
            btn.disabled = false;
            btn.textContent = "Descargar los " + r.ya_existentes.length + " que ya tengo";
            return;
        }
        if (cuantos === 0) {
            btn.disabled = true;
            btn.textContent = "No hay nada que procesar";
            return;
        }
        btn.disabled = false;
        btn.textContent = "Generar " + cuantos + " documento" + (cuantos === 1 ? "" : "s");
    }

    async function lanzarLote() {
        sinAlerta();
        var btn = $("btn-masivo");
        var original = btn.textContent;
        btn.disabled = true;
        btn.textContent = "Arrancando…";

        var cuerpo = new FormData();
        archivosLote.forEach(function (f) { cuerpo.append("archivos_lote", f); });
        cuerpo.append("forzar_regenerar", String(forzarRegenerar));

        try {
            var resp = await fetch(API + "/api/" + MODULO.slug + "/lote/iniciar",
                { method: "POST", credentials: "include", body: cuerpo });
            if (!resp.ok) {
                alerta("error", await leerError(resp));
                btn.disabled = false;
                btn.textContent = original;
                return;
            }
            var datos = await resp.json();
            vigilarLote(datos.lote_id, btn, original);
            Fiscontable.refrescarDescargas();
        } catch (e) {
            alerta("error", await leerError(null));
            btn.disabled = false;
            btn.textContent = original;
        }
    }

    async function programarLote() {
        sinAlerta();
        var btn = $("btn-masivo-programar"), original = btn.textContent;
        btn.disabled = true;
        btn.textContent = "Programando…";
        var cuerpo = new FormData();
        archivosLote.forEach(function (f) { cuerpo.append("archivos_lote", f); });
        cuerpo.append("modulo", MODULO.tipo);
        cuerpo.append("forzar_regenerar", String(forzarRegenerar));
        if ($("lote-noche") && $("lote-noche").value) cuerpo.append("noche", $("lote-noche").value);
        try {
            var resp = await fetch(API + "/api/programadas/lote", { method: "POST", credentials: "include", body: cuerpo });
            if (!resp.ok) { alerta("error", await leerError(resp)); return; }
            var p = await resp.json(), c = p.conteo || {};
            var arranque = new Date(p.arranque).toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" });
            var diaArranque = new Date(p.arranque).toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "long" });
            alerta("bien", "Lote programado para el " + diaArranque + " a las " + arranque + ": " + (c.pendiente || 0) +
                " por procesar" + (c.revisar ? ", " + c.revisar + " con e.firma por revisar" : "") +
                ". El resultado quedará en Mis descargas.");
            if (window.Fiscontable.Programar && window.Fiscontable.Programar.refrescar) window.Fiscontable.Programar.refrescar(p.id);
        } catch (e) {
            alerta("error", await leerError(null));
        } finally {
            btn.disabled = false;
            btn.textContent = original;
        }
    }

    function vigilarLote(loteId, btn, original) {
        $("progreso-masivo").hidden = false;

        var intervalo = setInterval(async function () {
            var resp;
            try {
                resp = await fetch(API + "/api/lotes/" + loteId, { credentials: "include" });
            } catch (e) {
                return;
            }
            if (!resp.ok) {
                clearInterval(intervalo);
                alerta("error", await leerError(resp));
                btn.disabled = false;
                btn.textContent = original;
                return;
            }

            var lote = await resp.json();

            if (lote.estado === "procesando") {
                var pct = lote.total > 0 ? Math.round((lote.procesados / lote.total) * 100) : 5;
                $("progreso-masivo-fill").style.width = Math.max(pct, 5) + "%";
                $("progreso-masivo-texto").textContent = lote.total > 0
                    ? "Procesando " + lote.procesados + " de " + lote.total +
                      (lote.rfc_actual ? " · " + lote.rfc_actual : "")
                    : "Preparando el lote…";
                return;
            }

            clearInterval(intervalo);
            btn.disabled = false;
            btn.textContent = original;
            Fiscontable.refrescarDescargas();

            if (lote.estado === "completado") {
                $("progreso-masivo-fill").style.width = "100%";
                $("progreso-masivo-texto").textContent = "Terminado.";
                try {
                    await bajarBlob("/api/lotes/" + loteId + "/descargar", lote.nombre_descarga || "Lote.zip");
                } catch (err) {
                    alerta("error", "El lote se generó, pero no se pudo descargar automáticamente. Búscalo en Mis descargas.");
                    return;
                }
                if (lote.fallidos && lote.fallidos.length) {
                    alerta("error", "Terminó con " + lote.exitosos + " de " + lote.total +
                        ". Abre Mis descargas para ver qué pasó con los " + lote.fallidos.length + " restantes.");
                } else {
                    alerta("bien", "Terminado: " + lote.exitosos + " de " + lote.total + " documentos.");
                }
            } else {
                $("progreso-masivo").hidden = true;
                alerta("error", lote.mensaje_error || "El lote no se pudo completar.");
            }
        }, 3000);

        sondeos.push(intervalo);
    }

    /* ================================= VARIOS A LA VEZ desde tus clientes (e.firma guardada, sin subir nada) */
    var CLI = { lista: [], marcados: {} };
    function plural(n) { var p = MODULO.tipo === "csf" ? ["constancia", "constancias"] : ["opinión", "opiniones"]; return n + " " + (n === 1 ? p[0] : p[1]); }
    async function prepararDesdeClientes() {
        var panel = $("panel-masivo"); if (!panel || $("msat-cli")) return;
        var caja = document.createElement("div");
        caja.className = "ficha msat-cli"; caja.id = "msat-cli";
        // 2-dic-2026 (pase 48 E, el dueño: «deshabilita masivo para ciec»): los de solo contraseña salen, pero no se marcan
        caja.innerHTML = '<h2 class="ficha__titulo" id="msat-cli-titulo">Todos tus clientes con e.firma guardada</h2>' +
            '<p class="ficha__nota" data-globo-en="#msat-cli-titulo" data-globo-nombre="Cómo funciona">Ya vienen marcados todos; quita los que no quieras. Se usa la e.firma guardada de cada uno. Con contraseña es de una en una, en «Una empresa».</p>' +
            '<div class="msat-cli__cuerpo"><p class="ficha__nota">Cargando tus clientes…</p></div>';
        var antes = panel.querySelector(".ficha");
        panel.insertBefore(caja, antes);
        if (Fiscontable.globos) Fiscontable.globos(caja);
        // «Todos los clientes» = los que tienen e.firma guardada. La carpeta (plantilla + .cer/.key) queda plegada abajo,
        // para quien no la tiene guardada; el avance del lote sigue afuera porque lo usan las dos formas.
        var plegado = document.createElement("details");
        plegado.className = "msat-carpeta"; plegado.id = "msat-carpeta";
        plegado.innerHTML = "<summary>Con una carpeta, para quien no tiene su e.firma guardada</summary>";
        panel.insertBefore(plegado, antes);
        var fin = $("caja-programar-lote"), nodo = antes;
        while (nodo) {
            var sig = nodo.nextElementSibling;
            plegado.appendChild(nodo);
            if (nodo === fin) break;
            nodo = sig;
        }
        try {
            var r = await fetch(API + "/api/clientes", { credentials: "include" });
            if (!r.ok) throw new Error(await leerError(r));
            // 2-dic-2026 (pase 48 B): también los que solo tienen la contraseña del SAT; (pase 48 E) salen sin poder marcarse
            CLI.lista = (await r.json()).filter(function (c) { return c.efirma_guardada || c.ciec_guardada; })
                .sort(function (a, b) { return (b.favorito ? 1 : 0) - (a.favorito ? 1 : 0) || (a.alias || a.rfc).localeCompare(b.alias || b.rfc, "es"); });
        } catch (e) { caja.querySelector(".msat-cli__cuerpo").innerHTML = '<p class="ficha__nota">' + esc(e.message) + "</p>"; return; }
        var pedidos = (Fiscontable.url("rfcs") || "").toUpperCase().split(",").filter(Boolean);     // desde Clientes: ?modo=masivo&rfcs=…
        pedidos.forEach(function (x) { if (CLI.lista.some(function (c) { return c.rfc === x && c.efirma_guardada; })) CLI.marcados[x] = 1; });
        // de entrada: todos los de e.firma (2-dic-2026, pase 48 E: los de solo contraseña no se marcan en lote)
        if (!pedidos.length) CLI.lista.forEach(function (c) { if (c.efirma_guardada) CLI.marcados[c.rfc] = 1; });
        if (!CLI.lista.length) $("msat-carpeta").open = true;
        pintarDesdeClientes();
        if (pedidos.length) caja.scrollIntoView({ block: "start" });
    }
    function pintarDesdeClientes() {
        var cuerpo = document.querySelector("#msat-cli .msat-cli__cuerpo");
        if (!CLI.lista.length) {
            cuerpo.innerHTML = '<p class="ficha__nota">Ninguno de tus clientes tiene e.firma ni contraseña guardada. Guárdalas en <a href="/clientes/">Clientes</a> y aquí podrás sacar las de todos con un clic.</p>';
            return;
        }
        var q = cuerpo.querySelector(".msat-cli__buscar");
        if (!q) {
            // 4-dic-2026 (pase 49, el dueño): el buscador común de las listas de empresas (assets/js/comun/buscar-empresas.js): por
            // nombre o RFC, sin acentos, «N de M», solo con más de 8; «Todos» marca solo las que se ven y las ocultas siguen marcadas
            cuerpo.innerHTML = '<div class="msat-cli__barra"><input type="search" class="ui-input msat-cli__buscar" placeholder="Buscar por nombre o RFC…" autocomplete="off" aria-label="Buscar empresa por nombre o RFC">' +
                '<label class="ui-check"><input type="checkbox" data-cli-todos> Todos</label></div>' +
                '<div class="msat-cli__lista"></div>' +
                '<div class="msat-cli__pie"><label class="ui-check"><input type="checkbox" class="msat-cli__forzar"> Pedirlos nuevos al SAT aunque ya los tenga</label>' +
                '<button type="button" class="ui-btn ui-btn--primario" id="btn-masivo-clientes" disabled>Marca a tus clientes</button></div>' +
                '<p class="msat-cli__aviso" hidden></p>';
            if (window.FcBuscarEmpresas) CLI.bus = FcBuscarEmpresas.poner(cuerpo.querySelector(".msat-cli__lista"), { entrada: cuerpo.querySelector(".msat-cli__buscar"),
                filas: ".msat-cli__item", casillas: "[data-cli]", todas: cuerpo.querySelector("[data-cli-todos]") });
            else cuerpo.querySelector(".msat-cli__buscar").addEventListener("input", pintarDesdeClientes);
            cuerpo.addEventListener("change", function (e) {
                if (e.target.matches("[data-cli]")) { if (e.target.checked) CLI.marcados[e.target.value] = 1; else delete CLI.marcados[e.target.value]; contarDesdeClientes(); }
                else if (e.target.matches("[data-cli-todos]")) {
                    visiblesClientes().forEach(function (c) { if (e.target.checked && c.efirma_guardada) CLI.marcados[c.rfc] = 1; else delete CLI.marcados[c.rfc]; });
                    pintarDesdeClientes();
                }
            });
            cuerpo.querySelector("#btn-masivo-clientes").addEventListener("click", lanzarDesdeClientes);
            cabezaSegunPestana($("panel-masivo").hidden ? "individual" : "masivo");     // (pase 49 D1) el verde, a la cabeza
        }
        var vis = CLI.bus ? CLI.lista : visiblesClientes();
        cuerpo.querySelector(".msat-cli__lista").innerHTML = vis.length ? vis.map(function (c) {
            // 2-dic-2026 (pase 48 E): la de solo contraseña no se marca en lote (con contraseña es de una en una)
            var soloCiec = !c.efirma_guardada;
            return '<label class="ui-check msat-cli__item' + (soloCiec ? " msat-cli__item--off" : "") + '"' + (soloCiec ? ' title="Con contraseña es de una en una: pídela en «Una empresa»."' : "") +
                '><input type="checkbox" data-cli value="' + esc(c.rfc) + '"' + (CLI.marcados[c.rfc] ? " checked" : "") + (soloCiec ? " disabled" : "") + ">" +
                "<span><b>" + esc(c.alias || c.razon_social || c.rfc) + "</b><small>" + esc(c.rfc) +
                (soloCiec ? ' · <span class="msat-cli__ciec">contraseña: de una en una</span>' : "") + "</small></span></label>";
        }).join("") : '<p class="ficha__nota">Ninguna empresa coincide.</p>';
        if (CLI.bus) CLI.bus.aplicar();
        pintarTodosClientes();
        contarDesdeClientes();
    }
    function pintarTodosClientes() {
        var t = document.querySelector("#msat-cli [data-cli-todos]");
        if (!t || CLI.bus) return;                     // con el buscador común, la pinta él (marcada, vacía o con rayita)
        var marcables = visiblesClientes().filter(function (c) { return c.efirma_guardada; });
        t.checked = marcables.length > 0 && marcables.every(function (c) { return CLI.marcados[c.rfc]; });
    }
    function visiblesClientes() {
        if (CLI.bus) {                                   // las que deja ver el buscador común
            var v = {};
            document.querySelectorAll("#msat-cli .msat-cli__item [data-cli]").forEach(function (c) { if (!FcBuscarEmpresas.fuera(c)) v[c.value] = 1; });
            return CLI.lista.filter(function (c) { return v[c.rfc]; });
        }
        var q = document.querySelector("#msat-cli .msat-cli__buscar"), t = q ? q.value.trim().toLowerCase() : "";
        return CLI.lista.filter(function (c) { return !t || [c.rfc, c.alias, c.razon_social].join(" ").toLowerCase().indexOf(t) !== -1; });
    }
    function contarDesdeClientes() {
        var n = Object.keys(CLI.marcados).length, b = $("btn-masivo-clientes");
        if (!b || b.dataset.ocupado) return;
        b.disabled = !n;
        b.textContent = n ? "Generar " + plural(n) : "Marca a tus clientes";
    }
    async function lanzarDesdeClientes() {
        sinAlerta();
        // 2-dic-2026 (pase 48 E, el dueño: «deshabilita masivo para ciec»): solo los de e.firma (antes, los de contraseña
        // iban aparte, en fila de captchas)
        var b = $("btn-masivo-clientes"), aviso = document.querySelector("#msat-cli .msat-cli__aviso");
        var conEfirma = {};
        CLI.lista.forEach(function (c) { if (c.efirma_guardada) conEfirma[c.rfc] = 1; });
        var rfcs = Object.keys(CLI.marcados).filter(function (x) { return conEfirma[x]; });
        if (!rfcs.length) return;
        var original = "Generar " + plural(rfcs.length);
        b.disabled = true; b.dataset.ocupado = "1"; b.textContent = "Arrancando…"; aviso.hidden = true; aviso.textContent = "";
        try {
            var r = await fetch(API + "/api/" + MODULO.slug + "/lote/guardadas", { method: "POST", credentials: "include",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ rfcs: rfcs, forzar_regenerar: !!document.querySelector("#msat-cli .msat-cli__forzar").checked }) });
            if (!r.ok) throw new Error(await leerError(r));
            var d = await r.json();
            if (d.sin_efirma && d.sin_efirma.length) {
                aviso.textContent = "No entraron " + d.sin_efirma.length + ": " + d.sin_efirma.map(function (x) { return x.rfc + " (" + x.motivo.replace(/\.$/, "") + ")"; }).join(" · ") + ".";
                aviso.hidden = false;
            }
            delete b.dataset.ocupado;
            vigilarLote(d.lote_id, b, original);
            Fiscontable.refrescarDescargas();
            $("progreso-masivo").scrollIntoView({ behavior: "smooth", block: "center" });
        } catch (e) {
            alerta("error", e.message || await leerError(null));
            delete b.dataset.ocupado; b.disabled = false; b.textContent = original;
        }
    }

    /* ======================== «Exportar guardadas (ZIP)» (3-dic-2026, pase 49 S2; backend modulos/constancias_opinion/exportar.py)
       El dueño: «todos los clientes, ZIP de todas» (docs/PLAN.md, mejoras del MVP, punto 4). Las ya guardadas, sin pedirlas al
       SAT: de todas tus empresas (las que puedes ver) o solo de la elegida arriba; «Descargar ZIP» o «Enviar por correo» (el
       mismo ZIP; desde el 4-dic, pase 49 W: si no cabe, el correo lleva un enlace que vale 7 días). Sin filtro de mes: cada
       empresa guarda una vigente. */
    var EXP = { dlg: null, info: null };
    function pluralDoc(n) { return MODULO.tipo === "csf" ? (n === 1 ? "constancia" : "constancias") : (n === 1 ? "opinión" : "opiniones"); }
    function diaCorto(d) {                // «2026-12-02» → «2-dic»
        var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || "");
        return m ? (+m[3]) + "-" + ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"][+m[2] - 1] : "";
    }
    function expQ(k) { return EXP.dlg.querySelector('[data-exp="' + k + '"]'); }
    function expAlcance() { var r = EXP.dlg.querySelector('input[name="exp-alcance"]:checked'); return r ? r.value : "todas"; }
    function expNota(texto, error) {
        var n = expQ("nota");
        n.textContent = texto || ""; n.classList.toggle("ui-ayuda--error", !!error);
        n.style.flexBasis = texto ? "100%" : "0";          // sin nota, los dos botones caben en un renglón
    }

    function armarExportar() {
        var d = document.createElement("dialog");
        d.className = "fc-modal fc-modal--chica";
        d.id = "exp-guardadas";
        d.setAttribute("aria-labelledby", "exp-titulo");
        d.innerHTML =
            '<div class="fc-modal__cabeza"><div><h2 id="exp-titulo">' + esc(MODULO.tipo === "csf" ? "Constancias guardadas" : "Opiniones guardadas") + "</h2>" +
            "<p>Las que ya tienes en Fiscontable, sin pedirlas otra vez al SAT.</p></div>" +
            '<button type="button" class="fc-modal__cerrar" data-exp="cerrar" aria-label="Cerrar">×</button></div>' +
            '<div class="fc-modal__cuerpo" style="display:flex;flex-direction:column;gap:16px">' +
            '<div role="radiogroup" aria-label="De qué empresas" style="display:flex;flex-direction:column;gap:14px">' +
            '<label class="ui-check" style="align-items:flex-start"><input type="radio" name="exp-alcance" value="todas" checked style="margin-top:2px">' +
            '<span><b>Todas tus empresas</b><br><span class="ui-ayuda" data-exp="todas"></span></span></label>' +
            '<label class="ui-check exp-una" data-exp="una-caja" style="align-items:flex-start"><input type="radio" name="exp-alcance" value="una" style="margin-top:2px">' +
            '<span><b data-exp="una-nombre"></b><br><span class="ui-ayuda" data-exp="una"></span></span></label></div>' +
            '<p class="ui-ayuda" data-exp="ejemplo" style="margin:0;overflow-wrap:anywhere"></p>' +
            "</div>" +
            '<div class="fc-modal__pie"><span class="ui-ayuda" data-exp="nota" role="status" style="flex:1 1 0;min-width:0;overflow-wrap:anywhere"></span>' +
            '<button type="button" class="ui-btn ui-btn--secundario ui-btn--36" data-exp="correo">Enviar por correo</button>' +
            '<button type="button" class="ui-btn ui-btn--primario ui-btn--36" data-exp="zip">Descargar ZIP</button></div>';
        document.body.appendChild(d);
        EXP.dlg = d;
        d.addEventListener("click", function (e) { if (e.target.closest('[data-exp="cerrar"]') || e.target === d) d.close(); });
        d.addEventListener("change", function () { expNota(""); });
        expQ("zip").addEventListener("click", bajarExportar);
        expQ("correo").addEventListener("click", function () {
            var una = expAlcance() === "una" && EXP.info && EXP.info.una, n = una ? 1 : (EXP.info ? EXP.info.empresas : 0);
            Fiscontable.enviarCorreo({
                titulo: una ? "Enviar " + MODULO.nombre.toLowerCase() + " de " + (una.alias || una.rfc) : "Enviar " + n + " " + pluralDoc(n) + " en ZIP",
                ruta: "/api/" + MODULO.slug + "/exportar/enviar",
                datos: una ? { alcance: "una", rfc: una.rfc } : { alcance: "todas" },
                enlaces: "/api/" + MODULO.slug + "/exportar/enlaces" });          // 4-dic-2026 (pase 49 CE): «Cortar enlace»
        });
    }

    async function abrirExportar() {
        if (!EXP.dlg) armarExportar();
        var d = EXP.dlg, rfc = elegido && elegido.rfc;
        expNota("Revisando lo guardado…");
        expQ("todas").textContent = ""; expQ("ejemplo").textContent = "";
        expQ("una-caja").style.display = "none";
        expQ("zip").disabled = expQ("correo").disabled = true;
        d.querySelector('input[value="todas"]').checked = true;
        if (!d.open) d.showModal();
        try {
            var r = await fetch(API + "/api/" + MODULO.slug + "/exportar" + (rfc ? "?rfc=" + encodeURIComponent(rfc) : ""), { credentials: "include" });
            if (!r.ok) throw new Error(await Fiscontable.leerError(r));
            EXP.info = await r.json();
        } catch (e) { EXP.info = null; expNota(e.message || "No se pudo revisar lo guardado.", true); return; }
        var i = EXP.info, n = i.empresas;
        expQ("todas").textContent = n ? n + " " + (n === 1 ? "empresa" : "empresas") + " · " +
            (i.desde === i.hasta ? "del " + diaCorto(i.desde) : "del " + diaCorto(i.desde) + " al " + diaCorto(i.hasta))
            : "Ninguna tiene " + pluralDoc(1) + " guardada.";
        d.querySelector('input[value="todas"]').disabled = !n;
        if (rfc) {
            expQ("una-caja").style.display = "";
            expQ("una-nombre").textContent = "Solo " + (elegido.alias || rfc);
            expQ("una").textContent = i.una ? rfc + " · del " + diaCorto(i.una.dia) : rfc + " · sin " + pluralDoc(1) + " guardada";
            d.querySelector('input[value="una"]').disabled = !i.una;
        }
        expQ("ejemplo").textContent = n ? "Un PDF por empresa, con su RFC y el día en que se sacó: " + (i.una ? i.una.rfc : "RFC") + "_" + MODULO.archivo + "_" +
            ((i.una && i.una.dia) || i.hasta) + ".pdf" : "Pídelas en «Una empresa» o «Todos los clientes» y aquí las juntas en un ZIP.";
        expQ("zip").disabled = expQ("correo").disabled = !n;
        expNota("");
    }

    async function bajarExportar() {
        var b = expQ("zip"), una = expAlcance() === "una" && EXP.info && EXP.info.una;
        b.disabled = true; b.textContent = "Preparando…"; expNota("");
        try {
            await bajarBlob("/api/" + MODULO.slug + "/exportar/zip?" + (una ? "alcance=una&rfc=" + encodeURIComponent(una.rfc) : "alcance=todas"),
                (una ? una.rfc + "_" : "") + (MODULO.tipo === "csf" ? (una ? "Constancia" : "Constancias") : (una ? "Opinion" : "Opiniones")) + "_SAT.zip");
            expNota("Listo: revisa tus descargas.");
        } catch (resp) {
            expNota(resp && resp.status ? await Fiscontable.leerError(resp) : "No se pudo preparar el ZIP.", true);
        } finally { b.disabled = false; b.textContent = "Descargar ZIP"; }
    }

    /* ================================================= pestañas */

    function cambiarPestana(modo) {
        ["individual", "masivo"].forEach(function (m) {
            var esta = m === modo;
            $("tab-" + m).classList.toggle("pestana--activa", esta);
            $("tab-" + m).setAttribute("aria-selected", String(esta));
            $("panel-" + m).hidden = !esta;
        });
        cabezaSegunPestana(modo);
        Fiscontable.url({ modo: modo === "masivo" ? "masivo" : null });     // con F5 se queda en la misma pestaña
        sinAlerta();
    }

    /* (pase 49 D1) En «Todas mis empresas» no salen «Cambiar empresa» ni «Contraseña | e.firma» (la lista trae sus casillas) y el
       botón verde es «Generar N …» de la lista de clientes, en el mismo sitio de la cabeza */
    function cabezaSegunPestana(modo) {
        var masivo = modo === "masivo", verde = $("cabeza-verde");
        var enlace = paso && paso.enlace ? paso.enlace() : null;
        if (enlace) enlace.mostrar(!masivo);
        if (acceso) acceso.el.hidden = masivo;
        var una = verde && verde.querySelector(".fc-cabeza__btn--una");
        if (una) una.style.display = masivo ? "none" : "";
        var bm = $("btn-masivo-clientes");
        if (bm && verde && bm.parentNode !== verde) { bm.classList.add("ui-btn--36", "fc-cabeza__btn"); verde.appendChild(bm); }
        if (bm) bm.hidden = !masivo;
    }
    function prepararCabeza() {
        if (acceso && $("cabeza-acceso")) $("cabeza-acceso").replaceWith(acceso.el);
        var mas = $("cabeza-mas");
        if (!mas) return;
        var btn = mas.querySelector(".mod-menu__btn"), lista = mas.querySelector(".mod-menu__lista");
        var cerrar = function () { lista.hidden = true; btn.setAttribute("aria-expanded", "false"); };
        btn.addEventListener("click", function (e) { e.stopPropagation(); lista.hidden = !lista.hidden; btn.setAttribute("aria-expanded", String(!lista.hidden)); });
        lista.addEventListener("click", function (e) { if (e.target.closest("button")) cerrar(); });
        document.addEventListener("click", function (e) { if (!mas.contains(e.target)) cerrar(); });
        document.addEventListener("keydown", function (e) { if (e.key === "Escape") cerrar(); });
    }

    /* ================================================= arranque */

    document.addEventListener("DOMContentLoaded", async function () {
        $("tab-individual").addEventListener("click", function () { cambiarPestana("individual"); });
        $("tab-masivo").addEventListener("click", function () { cambiarPestana("masivo"); });
        $("btn-masivo").addEventListener("click", lanzarLote);
        if ($("btn-masivo-programar")) $("btn-masivo-programar").addEventListener("click", programarLote);

        // Se comprueba el permiso antes de dejar que el usuario llene nada.
        if (!(await Fiscontable.exigirModulo(MODULO.permiso))) return;
        var p = await Fiscontable.perfil();
        puedeGuardarEfirma = !p || p.puede_guardar_efirma !== false;
        // 3-dic-2026 (pase 49 S2): «Exportar guardadas (ZIP)», en la cabeza del módulo (sirve en las dos pestañas)
        var bExp = document.querySelector("[data-exportar]");
        if (bExp) { bExp.hidden = false; bExp.addEventListener("click", abrirExportar); }

        prepararCabeza();
        paso = PasoCliente.montar({
            contenedor: "paso-cliente",
            enlace: "pc-enlace",             // (pase 49 D1) «Cambiar empresa ▾» en la fila del título
            alElegir: alElegirCliente,
            alLimpiar: alLimpiarCliente
        });
        cabezaSegunPestana(Fiscontable.url("modo") === "masivo" ? "masivo" : "individual");
        retomarEnCurso();            // 24-nov-2026: lo que sigue en proceso al volver a la página, con su empresa

        prepararDropzone();
        prepararDesdeClientes();
        mostrarCuota();
        mostrarCortados();
        $("panel-masivo").addEventListener("click", accionCortado);
        if (Fiscontable.url("modo") === "masivo") cambiarPestana("masivo");
    });
})();
