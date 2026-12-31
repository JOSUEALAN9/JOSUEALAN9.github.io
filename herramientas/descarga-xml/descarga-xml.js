/**
 * descarga-xml.js — Descarga masiva de XML, con dos formas de bajar:
 *
 *   Web service del SAT   e.firma; el SAT prepara la solicitud por su cuenta
 *                         (minutos u horas) y no tiene límite de cantidad.
 *                         Un solo botón: "Descargar XML".
 *   Portal del SAT        contraseña (CIEC, con captcha que escribe el contador)
 *                         o e.firma; resultado al momento y con estado de
 *                         cancelación. "Buscar CFDI" (la lista) y
 *                         "Buscar y descargar" (baja solo lo que falta).
 *
 * El periodo se elige con atajos por mes (Desde / Hasta) y, si hace falta,
 * con días y horas exactos. Arranca en el periodo general de la barra.
 * Las solicitudes viven en un panel lateral que se actualiza automáticamente; si el
 * portal pide captcha, aparece una ventana para escribirlo.
 */
(function () {
    "use strict";
    var API = Fiscontable.API;
    var esc = Fiscontable.escapar;

    var NOMBRE_TIPO = { I: "Ingreso", E: "Egreso", T: "Traslado", N: "Nómina", P: "Pago" };
    var ACTIVOS = ["enviando", "en_sat", "descargando", "conectando", "captcha", "buscando"];
    var PATRON_RFC = /^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/;

    var E = {
        modo: "webservice", tipo: "emitidos", acceso: "ciec", accesoPref: "ciec", elegido: null, ciecOtra: false, puedeGuardar: false,
        periodoGeneral: null, periodoTocado: false,
        solicitudes: [], sondeo: null, captcha: { id: null, turno: null, enviado: false },
        abierta: null, detalle: null, tablas: {}, filas: [],
        sesion: { abierta: false, entrando: false }      // sesión abierta del portal (GET /portal/sesion)
    };

    var $ = function (id) { return document.getElementById(id); };

    /* ================================================================ utilidades */

    function alerta(mensaje) {
        var caja = $("alerta");
        caja.textContent = mensaje;
        caja.hidden = false;
        caja.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
    function sinAlerta() { $("alerta").hidden = true; }

    var relojToast = null;
    function toast(texto, accion, alPresionar) {
        var t = $("aviso-flotante");
        t.innerHTML = "<span>" + esc(texto) + "</span>" + (accion ? '<button type="button">' + esc(accion) + "</button>" : "");
        if (accion) t.querySelector("button").addEventListener("click", function () { t.hidden = true; alPresionar(); });
        t.hidden = false;
        clearTimeout(relojToast);
        relojToast = setTimeout(function () { t.hidden = true; }, 6000);
    }

    function dos(n) { return (n < 10 ? "0" : "") + n; }
    function isoLocal(f) {
        return f.getFullYear() + "-" + dos(f.getMonth() + 1) + "-" + dos(f.getDate()) + "T" +
            dos(f.getHours()) + ":" + dos(f.getMinutes()) + ":" + dos(f.getSeconds());
    }
    function leerFecha(valor) {
        if (!valor) return null;
        var f = new Date(valor.length === 16 ? valor + ":00" : valor);
        return isNaN(f) ? null : f;
    }
    function inicioMes(ym) { return new Date(+ym.slice(0, 4), +ym.slice(5, 7) - 1, 1, 0, 0, 0); }
    /* Último día del mes; si es el mes en curso (o uno que no ha terminado), HOY a las 23:59:59 (18-nov, el dueño: «la
       búsqueda sería a la fecha de hoy»). El servidor la recorta al momento en que se pide, porque el SAT no acepta
       fechas futuras. La descarga automática de la noche y el cuadre siguen con días completos (hasta ayer). */
    function finMes(ym) {
        var fin = new Date(+ym.slice(0, 4), +ym.slice(5, 7), 0, 23, 59, 59);
        var hoy = new Date(); hoy.setHours(23, 59, 59, 0);
        return fin > hoy ? hoy : fin;
    }
    function mesDe(f) { return f.getFullYear() + "-" + dos(f.getMonth() + 1); }
    function fechaBonita(iso, conHora) {
        if (!iso) return "";
        var s = String(iso).replace(" ", "T");
        var txt = s.slice(8, 10) + "/" + s.slice(5, 7) + "/" + s.slice(0, 4);
        return conHora && s.length > 10 ? txt + " " + s.slice(11, 19) : txt;
    }
    function cuandoFue(iso) {
        var f = new Date(iso + "Z");
        if (isNaN(f)) return "";
        var hoy = new Date();
        var hora = f.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" });
        if (f.toDateString() === hoy.toDateString()) return "hoy " + hora;
        return f.toLocaleDateString("es-MX", { day: "numeric", month: "short" }) + " " + hora;
    }
    function miles(n) { return Number(n || 0).toLocaleString("es-MX"); }
    function guardarLocal(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* nada */ } }
    function leerLocal(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }

    /* 2-dic-2026 (pase 48, el dueño): el método (Web service o Portal) y la entrada al portal (contraseña o e.firma) se
       recuerdan por PERSONA en el servidor (/api/descarga-xml/preferencias): en otra computadora o en el celular abre igual.
       El navegador guarda una copia que solo se usa si el servidor no contesta (o si la persona todavía no ha escogido
       nada desde este cambio). Solo se guarda lo que la persona escoge con un clic; los cambios que hace la pantalla sola
       (una empresa sin e.firma, «Descargar los que faltan», un enlace) no cambian lo que recuerda. */
    function guardarPreferencia(cambios) {
        Object.keys(cambios).forEach(function (k) { guardarLocal("descarga:" + k, cambios[k]); });
        fetch(API + "/api/descarga-xml/preferencias", { method: "PUT", credentials: "include",
            headers: { "Content-Type": "application/json" }, body: JSON.stringify(cambios) }).catch(function () { /* queda el respaldo */ });
    }
    async function leerPreferencias() {
        var p = null;
        // (revisión) si el servidor tarda, la pantalla no se queda esperando: a los 4 s abre con lo del navegador
        try {
            p = await Promise.race([api("/api/descarga-xml/preferencias"),
                                    new Promise(function (r) { setTimeout(function () { r(null); }, 4000); })]);
        } catch (e) { p = null; }
        return {
            modo: (p && p.modo) || (leerLocal("descarga:modo") === "portal" ? "portal" : "webservice"),
            acceso: (p && p.acceso) || (leerLocal("descarga:acceso") === "efirma" ? "efirma" : "ciec")
        };
    }
    /* Con «e.firma» recordada y una empresa sin e.firma (ni guardada ni su .cer a la mano), cae a contraseña sin error;
       con otra empresa que sí la tiene, regresa a e.firma. Con contraseña recordada se queda en contraseña. */
    function tieneEfirma(q) { return !!(q && (q.efirmaGuardada || q.cer)); }
    function accesoPara(q) { return E.accesoPref === "efirma" && !tieneEfirma(q) ? "ciec" : E.accesoPref; }

    async function api(ruta, opciones) {
        var r = await fetch(API + ruta, Object.assign({ credentials: "include" }, opciones || {}));
        if (!r.ok) throw new Error(await Fiscontable.leerError(r));
        return r.json();
    }

    /* ================================================================ modo y acceso */

    /* Web service 1.5: los XML de RECIBIDAS solo se pueden pedir vigentes (con "Todos" o "Cancelados" el SAT
       contesta "XML mal formado"). En el portal sí se pueden buscar todas. */
    function reglaEstado() {
        var soloVigentes = E.modo === "webservice" && E.tipo === "recibidos";
        var sel = $("estado");
        Array.prototype.forEach.call(sel.options, function (o) { o.disabled = soloVigentes && o.value !== "Vigente"; });
        if (soloVigentes) sel.value = "Vigente";
        sel.title = soloVigentes ? "El SAT solo entrega por web service los XML de recibidas vigentes" : "";
        // Con «Ambas» el estado elegido vale para las emitidas; las recibidas van como vigentes (regla del SAT)
        $("estado-nota").hidden = !(E.modo === "webservice" && (E.tipo === "recibidos" || (E.tipo === "ambos" && sel.value !== "Vigente")));
    }
    $("estado").addEventListener("change", reglaEstado);
    function etiquetaContraparte() {
        $("etq-contraparte").innerHTML = (E.tipo === "emitidos" ? "RFC receptor" : E.tipo === "recibidos" ? "RFC emisor" : "RFC contraparte") + ' <span class="dm-opcional">(opcional)</span>';
    }
    function pintarTipo() {
        document.querySelectorAll("#tipo button").forEach(function (x) { x.setAttribute("aria-pressed", x.dataset.tipo === E.tipo ? "true" : "false"); });
        etiquetaContraparte();
        reglaEstado();
    }

    function ponerModo(modo) {
        E.modo = modo;
        document.querySelectorAll(".dm-modo").forEach(function (b) {
            b.setAttribute("aria-selected", b.dataset.modo === modo ? "true" : "false");
        });
        var portal = modo === "portal";
        // «Ambas» es solo del web service (son dos solicitudes); el portal busca una cosa a la vez
        document.querySelector('#tipo [data-tipo="ambos"]').hidden = portal;
        if (portal && E.tipo === "ambos") { E.tipo = "emitidos"; pintarTipo(); }
        $("btn-buscar").hidden = !portal || !E.elegido;     // 8-dic-2026 (revisión de Fable): en «⋯», solo con empresa
        $("btn-descargar").textContent = portal ? "Buscar y descargar" : "Solicitar descarga";
        $("nota-modo").textContent = portal
            ? "Buscar CFDI trae la lista del portal con su estado; Buscar y descargar descarga únicamente los XML que todavía no están en tu biblioteca. El portal muestra 500 por búsqueda: si hay más, se parte el periodo solo."
            : "El SAT prepara cada solicitud por su cuenta: puede tardar de minutos a horas. No necesitas dejar esta página abierta; la ves abajo, en Solicitudes al SAT.";
        pintarAcceso();
        pintarResumen();
        reglaEstado();
        if (portal) cargarSesion();
    }

    function pintarAcceso() {
        var q = E.elegido;
        if (!q) return;
        var portal = E.modo === "portal";
        var conCiec = portal && E.acceso === "ciec";
        $("acceso-portal").hidden = !portal;
        document.querySelectorAll("#acceso-portal button").forEach(function (b) {
            b.setAttribute("aria-pressed", b.dataset.acceso === E.acceso ? "true" : "false");
        });
        $("campos-ciec").hidden = !conCiec;
        $("campos-efirma").hidden = conCiec;
        // e.firma: la guardada del cliente o los archivos
        $("nota-guardada").hidden = !q.efirmaGuardada;
        $("efirma-subir").hidden = !!q.efirmaGuardada;
        $("campo-cer").style.display = q.cer ? "none" : "";
        // Contraseña: la guardada o escribirla (y ofrecer guardarla si es cliente)
        var usaGuardada = q.ciecGuardada && !E.ciecOtra;
        $("nota-ciec-guardada").hidden = !usaGuardada;
        $("ciec-escribir").hidden = usaGuardada;
        $("caja-guardar-ciec").hidden = !(q.esCliente && E.puedeGuardar);
        // M-06: con el web service y la e.firma guardada no hay nada que pedir: el bloque solo aparece si falta algo
        $("paso-acceso").hidden = !portal && !!q.efirmaGuardada;
        // 19-nov-2026: la casilla de la autorización del titular, cuando se escribe o se sube algo de acceso
        if (window.FcAutorizacion) {
            if (!E.autDm) E.autDm = window.FcAutorizacion.montar("dm-autoriza");
            if (E.autDmRfc !== q.rfc) { E.autDmRfc = q.rfc; E.autDm.limpiar(); E.autDm.rfc(q.rfc); }
            $("dm-autoriza").hidden = conCiec ? usaGuardada : !!q.efirmaGuardada;
        }
        pintarSesion();
    }

    function autorizaDm(cuerpo) {        // solo si en esta búsqueda va una contraseña o una e.firma nueva
        if (!E.autDm || !(cuerpo.has("cer") || cuerpo.has("ciec"))) return true;
        $("dm-autoriza").hidden = false;
        if (!E.autDm.exigir()) { alerta("Marca la casilla de la autorización del titular para usar sus datos de acceso al SAT."); return false; }
        cuerpo.append("autorizo", E.autDm.valor());
        return true;
    }

    /* ================================================================ sesión del portal */
    // Como en Mi Admin: se entra una vez y las siguientes búsquedas del mismo RFC (emitidas o
    // recibidas) usan esa sesión, sin contraseña ni captcha, hasta "Cerrar sesión" o 10 min sin uso (3-dic-2026, pase 48 M2;
    // antes 13 y 30; mientras, el servidor la visita cada 4 min para que el SAT no la cierre). (A4) Si otra persona de la cuenta ya tiene abierta una sesión con esta empresa, el servidor la da como
    // «compartida»: tu búsqueda se atiende ahí (sin contraseña ni captcha) y «Cerrar sesión» no es tuyo.

    function sesionUsable() {
        var s = E.sesion;
        return E.modo === "portal" && !!E.elegido && !!s && s.abierta && s.rfc === E.elegido.rfc;
    }

    function pintarSesion() {
        var q = E.elegido, s = E.sesion || {}, caja = $("sesion-portal");
        var portal = E.modo === "portal" && !!q;
        var mia = portal && (s.abierta || s.entrando) && s.rfc === q.rfc;
        var otro = portal && s.abierta && s.rfc !== q.rfc && !s.compartida;
        caja.hidden = !(mia || otro);
        if (caja.hidden) return;
        caja.className = "dm-sesion" + (s.entrando ? " dm-sesion--entrando" : "") + (otro ? " dm-sesion--otro" : "");
        var como = s.acceso === "efirma" ? (s.sin_navegador ? "e.firma, sin navegador" : "e.firma") : "contraseña";
        var texto;
        // 16-nov: el aviso se leía como «alguien más está en tu cuenta». Es la entrada al portal del SAT de otra de tus empresas.
        // 17-nov (el dueño: «simplemente sesión iniciada en el SAT, sin detalles de más»). El detalle queda al pasar el cursor.
        var detalle = "";
        if (otro) {
            texto = "Sesión iniciada en el SAT con otra empresa (" + s.rfc + ").";
            detalle = "Es de tu búsqueda anterior. Al buscar con esta empresa, la sesión cambia sola.";
        } else if (s.compartida) {
            // 2-dic-2026 (pase 48 A4): la abrió otra persona de tu despacho con esta empresa; no se dice quién
            texto = s.entrando ? "Iniciando sesión en el SAT con esta empresa…" : "Sesión iniciada en el SAT con esta empresa.";
            detalle = "La abrió alguien de tu despacho; tu búsqueda la usa sin captcha. Se cierra tras 13 min sin uso.";
        } else if (s.entrando) texto = "Iniciando sesión en el SAT…";
        else {
            texto = "Sesión iniciada en el SAT.";
            detalle = "Acceso con " + como + " · " + s.rfc + (s.ocupada || s.cierra_en_min == null ? "" : " · se cierra en " + Math.max(1, s.cierra_en_min) + " min sin uso");
        }
        $("sesion-texto").textContent = texto;
        caja.title = detalle;
        $("sesion-cerrar").hidden = !s.abierta || !!s.compartida;
        if (mia && s.abierta) {                          // no hace falta volver a entrar
            $("acceso-portal").hidden = true;
            $("campos-ciec").hidden = true;
            $("campos-efirma").hidden = true;
        }
    }

    async function cargarSesion() {
        if (E.modo !== "portal") return;
        // (A4) con la empresa elegida: si alguien de tu despacho ya tiene abierta una sesión con ella, se usa esa
        var quien = E.elegido, sesion;
        try { sesion = await api("/api/descarga-xml/portal/sesion" + (quien ? "?rfc=" + encodeURIComponent(quien.rfc) : "")); }
        catch (e) { sesion = { abierta: false, entrando: false }; }
        if (E.elegido !== quien) return;
        E.sesion = sesion;
        pintarAcceso();
    }

    $("sesion-cerrar").addEventListener("click", async function () {
        var b = this;
        b.disabled = true;
        try {
            await api("/api/descarga-xml/portal/sesion/cerrar", { method: "POST" });
            E.sesion = { abierta: false, entrando: false };
            pintarAcceso();
            toast("Sesión del portal cerrada.");
            setTimeout(cargarSolicitudes, 3000);
        } catch (e) {
            alerta(e.message);
            cargarSesion();
        } finally {
            b.disabled = false;
        }
    });

    setInterval(function () { if (E.modo === "portal" && E.elegido && !document.hidden) cargarSesion(); }, 60000);

    document.querySelectorAll(".dm-modo").forEach(function (b) {
        b.addEventListener("click", function () {
            if (E.modo !== b.dataset.modo) guardarPreferencia({ modo: b.dataset.modo });
            ponerModo(b.dataset.modo);
        });
    });
    document.querySelectorAll("#acceso-portal button").forEach(function (b) {
        b.addEventListener("click", function () {
            E.acceso = E.accesoPref = b.dataset.acceso;
            guardarPreferencia({ acceso: E.acceso });
            pintarAcceso();
        });
    });
    $("ciec-otra").addEventListener("click", function () { E.ciecOtra = true; pintarAcceso(); $("ciec").focus(); });
    $("ciec-olvidar").addEventListener("click", async function () {
        if (!E.elegido || !(await Fiscontable.preguntar("¿Olvidar la contraseña guardada de " + (E.elegido.alias || E.elegido.rfc) + "?"))) return;
        try {
            await api("/api/descarga-xml/ciec/" + encodeURIComponent(E.elegido.rfc), { method: "DELETE" });
            E.elegido.ciecGuardada = false;
            E.ciecOtra = false;
            pintarAcceso();
            toast("Se olvidó la contraseña guardada.");
        } catch (e) { alerta(e.message); }
    });

    /* ================================================================ qué comprobantes */

    document.querySelectorAll("#tipo button").forEach(function (b) {
        b.addEventListener("click", function () { E.tipo = b.dataset.tipo; pintarTipo(); });
    });

    $("rfc-contraparte").addEventListener("input", function () { this.value = this.value.toUpperCase().replace(/\s/g, ""); });

    /* ---- Periodo: atajos Desde / Hasta por mes; los campos exactos son la verdad */

    function ponerRango(ini, fin) {
        $("inicio").value = isoLocal(ini);
        $("fin").value = isoLocal(fin);
        pintarResumen();
    }

    function rango() { return { inicio: leerFecha($("inicio").value), fin: leerFecha($("fin").value) }; }

    function pintarResumen() {
        var r = rango();
        ponerMesDeLaPagina();                    // 25-nov-2026: «Revisar contra el SAT ▾» sigue al mes de la página
        if (E.selDesde && r.inicio) E.selDesde.poner("m:" + mesDe(r.inicio));
        if (E.selHasta && r.fin) E.selHasta.poner("m:" + mesDe(r.fin));
        var p = $("resumen-rango"), caja = $("dm-periodo");
        if (!r.inicio || !r.fin) { caja.title = "Elige el periodo."; p.hidden = true; return; }
        caja.title = "Se pedirá del " + fechaBonita(isoLocal(r.inicio), true) + " al " + fechaBonita(isoLocal(r.fin), true) +
            (r.fin > new Date() ? " (hasta este momento; lo de hoy puede seguir llegando al SAT)" : "") + ".";
        var largo = E.modo === "portal" && (r.fin - r.inicio) / 86400000 > 366;
        p.textContent = largo ? "En el portal se busca hasta un año a la vez." : "";
        p.hidden = !largo;
    }

    function aplicarMes(ym) {
        var ini = inicioMes(ym), fin = finMes(ym);
        if (fin < ini) ini = inicioMes(mesDe(fin));      // hoy es día 1: el mes en curso aún no tiene días completos
        ponerRango(ini, fin);
    }

    ["inicio", "fin"].forEach(function (id) {
        $(id).addEventListener("change", function () { E.periodoTocado = true; pintarResumen(); });
    });
    $("btn-exacto").addEventListener("click", function () {
        var abierto = $("exacto").hidden;
        $("exacto").hidden = !abierto;
        this.setAttribute("aria-expanded", abierto ? "true" : "false");
        this.textContent = abierto ? "Ocultar días y horas" : "Días y horas exactos";
    });

    function prepararPeriodo() {
        E.selDesde = Fiscontable.selectorPeriodo({
            boton: $("btn-desde"), etiqueta: $("txt-desde"), general: E.periodoGeneral,
            alCambiar: function (v) {
                if (!v || v.indexOf("m:") !== 0) return;
                E.periodoTocado = true;
                aplicarMes(v.slice(2));            // elegir el inicio arma el mes completo
            }
        });
        E.selHasta = Fiscontable.selectorPeriodo({
            boton: $("btn-hasta"), etiqueta: $("txt-hasta"), general: E.periodoGeneral,
            alCambiar: function (v) {
                if (!v || v.indexOf("m:") !== 0) return;
                E.periodoTocado = true;
                var fin = finMes(v.slice(2)), ini = rango().inicio;
                if (!ini || ini > fin) ini = inicioMes(mesDe(fin));
                ponerRango(ini, fin);              // el final se estira hasta ese mes
            }
        });
        aplicarMes(E.periodoGeneral || mesDe(new Date()));
        window.addEventListener("fiscontable:periodo", function (ev) {
            E.periodoGeneral = ev.detail;
            E.selDesde.general(ev.detail);
            E.selHasta.general(ev.detail);
            if (!E.periodoTocado && ev.detail) aplicarMes(ev.detail);
        });
    }

    /* ================================================================ pasos */

    function alElegir(quien) {
        E.elegido = quien;
        E.ciecOtra = false;
        sinAlerta();
        // Solo el RFC (sin e.firma): se entra por el portal con contraseña y captcha
        if (!quien.cer && !quien.efirmaGuardada && !quien.esCliente && E.modo !== "portal") {
            ponerModo("portal");
        }
        E.acceso = accesoPara(quien);          // 2-dic-2026: la que recuerda la persona; sin e.firma, contraseña
        $("paso-acceso").hidden = false;
        $("paso-filtros").hidden = false;
        $("btn-descargar").hidden = false;       // 8-dic-2026: el verde de la cabecera sale cuando hay empresa
        $("btn-buscar").hidden = E.modo !== "portal";       // y «Buscar CFDI» de «⋯», con el portal
        pintarAcceso();
        cerrarResultados();
        E.solicitudes = [];
        pintarSolicitudes();
        cargarSolicitudes();
        cargarCuadre();
    }

    /* ================================================================ cuadre con la lista del SAT
       Cuántos CFDI tiene el SAT de esta empresa (vigentes y cancelados) y si ya están todos aquí. Sale de la revisión
       de madrugada (modulos/descarga_xml/cuadre.py); aquí solo se muestra.
       25-nov-2026 (el dueño: «que se oculte de default, pero que se pueda mostrar»): plegado de fábrica; el renglón cerrado
       dice lo esencial y se recuerda abierto o cerrado en este navegador. */
    var MESES_CORTOS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
    var MESES_LARGOS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
    function mesCorto(m) { var p = String(m || "").split("-"); return p.length === 2 ? MESES_CORTOS[parseInt(p[1], 10) - 1] + " " + p[0] : ""; }
    function mesLargo(m) { var p = String(m || "").split("-"); return p.length === 2 ? MESES_LARGOS[parseInt(p[1], 10) - 1] + " " + p[0] : ""; }
    var CLAVE_ABIERTO = "fc-dm-cuadre-abierto";

    async function cargarCuadre() {
        var caja = $("cuadre-sat"), q = E.elegido;
        caja.hidden = true; $("revisar-caja").hidden = true; ocultarRevision();
        detenerRevisar(); REV.rfc = null;
        if (!q || !q.esCliente) return;
        // 26-nov-2026 (el dueño, m2: «en Turismo no veo esa opción, ¿se ocultó el botón?»): «Revisar contra el SAT ▾» ya no espera
        // al cuadro de lo automático. Sale en toda empresa del directorio: la lista se pide al web service con su e.firma guardada,
        // tenga o no la descarga automática y sea cual sea el método de esta página; sin e.firma, el menú dice por qué no.
        prepararRevisar(q);
        var d;
        try { d = await api("/api/descarga-xml/cuadre/" + encodeURIComponent(q.rfc)); }
        catch (e) { return; }
        // el cuadro «Lo que tiene el SAT»: con la descarga automática, o si ya se revisó algún mes contra la lista
        if (!E.elegido || E.elegido.rfc !== q.rfc || !d || !(d.automatica || d.hay)) return;
        var html, resumen = '<b>Lo que tiene el SAT</b>';
        if (!d.hay) {
            resumen += ' <span class="dm-cuadre__det">· todavía no se compara (empieza sola, de madrugada)</span>';
            html = '<p class="dm-cuadre__nota">Todavía no se compara con la lista del SAT: empieza sola, de madrugada, cuando terminen de bajar sus XML.</p>';
        } else {
            var faltan = 0;
            html = '<p class="dm-cuadre__nota">Según la lista del SAT, de ' + esc(mesCorto(d.desde)) + " a " + esc(mesCorto(d.hasta)) +
                " · " + d.cuadrados + " de " + d.meses + " meses al día" + (d.ultima ? " · última revisión el " + parseInt(d.ultima.slice(8, 10), 10) + " de " + esc(mesCorto(d.ultima.slice(0, 7))) : "") + "</p>";
            html += '<div class="dm-cuadre__tarjetas">';
            (d.tipos || []).forEach(function (t) {
                var falta = t.por_llegar !== undefined ? t.por_llegar > 0 : t.faltaban > 0;          // 19-nov: lo que sigue por llegar (se vuelve a contar al bajar)
                // 24-nov-2026 (auditoría de Fable, decisión del dueño): vigentes que el SAT lista y no se pudieron bajar = «con faltantes» (no al día)
                // 1-dic-2026 (pase 47 D): también lo que falta «de más» (una revisión de antes dio por cancelados más de los que
                // la lista traía): eso sí es faltante. Los recibidos cancelados que el SAT no entrega no lo son (van al día).
                var deMas = t.de_mas || 0;
                var conFaltantes = !falta && (t.sin_bajar > 0 || deMas > 0);
                if (falta) faltan += t.por_llegar !== undefined ? t.por_llegar : t.faltaban;
                else if (conFaltantes) faltan += (t.sin_bajar || 0) + deMas;
                resumen += ' <span class="dm-cuadre__det">· ' + (t.tipo === "emitidos" ? "Emitidos " : "Recibidos ") + miles(t.en_sat) + "</span>";
                html += '<div class="dm-cuadre__t"><span class="dm-cuadre__et">' + (t.tipo === "emitidos" ? "Emitidos" : "Recibidos") + "</span>" +
                    '<span class="dm-cuadre__n">' + miles(t.en_sat) + " <small>en el SAT</small></span>" +
                    '<span class="dm-cuadre__det">' + miles(t.vigentes) + " vigentes · " + miles(t.cancelados) + " cancelados</span>" +
                    '<span class="dm-cuadre__estado' + (falta || conFaltantes ? " dm-cuadre__estado--falta" : "") + '">' +
                    (falta ? "Faltan " + miles(t.por_llegar !== undefined ? t.por_llegar : t.faltaban) + " por llegar: ya se pidieron al SAT" :
                        conFaltantes && !t.sin_bajar ? "Con faltantes: " + (deMas === 1 ? "falta 1 que la lista del SAT no daba por cancelado" : "faltan " + miles(deMas) + " que la lista del SAT no daba por cancelados") + "; vuelve a revisar ese mes contra el SAT" :
                        conFaltantes ? "Con faltantes: el SAT lista " + miles(t.sin_bajar) + " vigente" + (t.sin_bajar === 1 ? "" : "s") + " que no se " + (t.sin_bajar === 1 ? "pudo" : "pudieron") + " bajar" :   // revisión de Fable: en plural decía «pudo bajarron»; y el portal no siempre lo intentó
                        "Ya los tienes todos") + "</span>" +
                    (t.cancelados_sin_xml ? '<span class="dm-cuadre__det">' + miles(t.cancelados_sin_xml) + (t.cancelados_sin_xml === 1 ? " recibido cancelado no se puede bajar" : " recibidos cancelados no se pueden bajar") + " (no cuenta" + (t.cancelados_sin_xml === 1 ? "" : "n") + " como faltante" + (t.cancelados_sin_xml === 1 ? "" : "s") + ")</span>" : "") +
                    (t.cancelados_nuevos ? '<span class="dm-cuadre__det">' + miles(t.cancelados_nuevos) + " pasaron de vigente a cancelado</span>" : "") + "</div>";
            });
            html += "</div>";
            resumen += faltan ? ' <span class="dm-cuadre__estado dm-cuadre__estado--falta">· faltan ' + miles(faltan) + "</span>"
                : ' <span class="dm-cuadre__estado">· al día</span>';
        }
        $("cuadre-resumen").innerHTML = resumen;
        $("cuadre-cuerpo").innerHTML = html + htmlPortal(d);
        caja.open = leerLocal(CLAVE_ABIERTO) === "1";
        caja.hidden = false;
    }
    $("cuadre-sat").addEventListener("toggle", function () { guardarLocal(CLAVE_ABIERTO, this.open ? "1" : "0"); });

    /* 24-nov-2026 (a2bar, el dueño): el mes que no cuadró se barre solo por el portal de madrugada (y, si se prende, el mes en
       curso cada semana). Aquí la nota «revisado por el portal» de cada mes y, si sigue sin cuadrar, por qué.
       modulos/descarga_xml/barrido.para_panel */
    function htmlPortal(d) {
        var items = (d && d.portal) || [], fila = (d && d.portal_en_fila) || [];
        if (!items.length && !fila.length) return "";
        var nombre = function (t) { return t === "emitidos" ? "emitidos" : t === "recibidos" ? "recibidos" : "emitidos y recibidos"; };
        var html = '<div class="dm-portal">';
        if (fila.length) {
            var meses = {};
            fila.forEach(function (x) { (meses[x.mes] = meses[x.mes] || []).push(x.tipo); });
            html += '<div class="dm-portal__fila">Va por el portal en la siguiente madrugada: ' + Object.keys(meses).sort().reverse().map(function (m) {
                var tipos = meses[m]; return esc(mesCorto(m)) + " (" + esc(tipos.length > 1 ? nombre("ambos") : nombre(tipos[0])) + ")";
            }).join(", ") + ".</div>";
        }
        items.slice(0, 4).forEach(function (x) {
            var cifras = x.estado !== "ok" ? "no se pudo" + (x.sigue ? ": " + esc(x.sigue) : "") + ". Se vuelve a intentar sola otra madrugada"
                : "SAT: " + miles(x.total) + " · teníamos: " + miles(x.teniamos) + " · se bajaron: " + miles(x.bajados);
            html += '<div class="dm-portal__linea"><span class="dm-cuadre__et">Revisado por el portal</span> ' + esc(mesCorto(x.mes)) + " · " + esc(nombre(x.tipo)) +
                ' <span class="dm-cuadre__det">(' + esc(cuandoFue(x.en)) + (x.semanal ? ", revisión semanal" : "") + ")</span> — " + cifras +
                (x.estado === "ok" && x.sigue ? '<div class="dm-portal__sigue">Sigue sin cuadrar: ' + esc(x.sigue) + ".</div>" : "") + "</div>";
        });
        return html + "</div>";
    }

    /* ================================================================ «Revisar contra el SAT ▾» (24-nov-2026, a2xml)
       El cuadre de un mes al momento: la lista del SAT (web service) contra la biblioteca; lo que falte se pide solo. Si la
       lista tarda, se ofrece por el portal (cuenta y baja lo que falta). modulos/descarga_xml/cuadre.revisar_ahora.
       25-nov-2026 (el dueño: «solo me deja noviembre 2026»; «roba mucho espacio»): botón con menú en la cabecera, como
       «Descargar Excel ▾». Se elige cualquier mes desde enero de 2024 hasta el mes en curso (el servidor acepta cualquier mes
       ya empezado; antes la lista empezaba en el primer mes ya comparado y justo los nunca comparados no se podían revisar) y
       de fábrica viene el mes del selector «Desde» de la página. El resultado sale en un aviso corto bajo la cabecera. */
    var REV = { timer: null, rfc: null, desde: 0, mesTocado: false };
    var PRIMER_MES = 2024 * 12;                       // enero de 2024
    function mesesRevisables() {
        var hoy = new Date(), fin = hoy.getFullYear() * 12 + hoy.getMonth(), salida = [];
        for (var m = fin; m >= PRIMER_MES; m--) salida.push(Math.floor(m / 12) + "-" + String(m % 12 + 1).padStart(2, "0"));
        return salida;
    }
    function mesDeLaPagina() {
        var r = rango(), meses = mesesRevisables(), m = r.inicio ? mesDe(r.inicio) : (E.periodoGeneral || meses[0]);
        if (m > meses[0]) m = meses[0];
        if (m < meses[meses.length - 1]) m = meses[meses.length - 1];
        return m;
    }
    function ponerMesDeLaPagina() {
        var sel = $("revisar-mes");
        if (!sel || !REV || REV.mesTocado || !sel.options.length) return;
        var m = mesDeLaPagina();
        if (sel.value !== m) { sel.value = m; if (REV.rfc) { detenerRevisar(); REV.desde = Date.now(); verRevision(true, true); } }
    }
    function detenerRevisar() { if (REV.timer) clearTimeout(REV.timer); REV.timer = null; }
    function abrirMenuRevisar(abrir) {
        var lista = $("revisar-lista"), b = $("btn-revisar-menu");
        if (abrir && lista.hidden) ponerMesDeLaPagina();
        lista.hidden = !abrir; b.setAttribute("aria-expanded", String(!!abrir));
    }
    function prepararRevisar(q) {
        detenerRevisar();
        REV.rfc = q.rfc; REV.mesTocado = false;
        $("revisar-caja").hidden = false;
        $("revisar-con-efirma").hidden = !q.efirmaGuardada;
        $("revisar-sin-efirma").hidden = !!q.efirmaGuardada;
        $("revisar-ir-efirma").href = "/clientes/?editar=" + encodeURIComponent(q.rfc) + "&ficha=accesos";
        // 8-dic-2026: el botón del menú es «⋯» (Más) y conserva su título; el porqué va en el grupo de la revisión
        $("revisar-caja").title = q.efirmaGuardada ? "Pide al SAT la lista de un mes y la compara uno por uno con tu biblioteca"
            : "Requiere su e.firma guardada";
        if (!q.efirmaGuardada) { REV.rfc = null; return; }
        var sel = $("revisar-mes");
        sel.innerHTML = mesesRevisables().map(function (m) { return '<option value="' + m + '">' + esc(mesCorto(m)) + "</option>"; }).join("");
        sel.value = mesDeLaPagina();
        $("btn-revisar-portal").hidden = true;
        // revisión a2xml (24-nov-2026): si al abrir (o al cambiar de mes) ya va una revisión en camino, se sigue sola
        REV.desde = Date.now();
        verRevision(true, true);
    }
    (function () {
        var caja = $("revisar-caja");
        $("btn-revisar-menu").addEventListener("click", function (e) { e.stopPropagation(); abrirMenuRevisar($("revisar-lista").hidden); });
        $("btn-revisar").addEventListener("click", function () { abrirMenuRevisar(false); revisar("ws"); });
        $("btn-revisar-portal").addEventListener("click", function () { abrirMenuRevisar(false); revisar("portal"); });
        $("revisar-mes").addEventListener("change", function () { REV.mesTocado = true; detenerRevisar(); REV.desde = Date.now(); verRevision(true); });
        document.addEventListener("click", function (e) { if (!caja.contains(e.target)) abrirMenuRevisar(false); });
        document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !$("revisar-lista").hidden) { abrirMenuRevisar(false); $("btn-revisar-menu").focus(); } });
        $("revisar-res").addEventListener("click", function (e) {
            if (e.target.closest("[data-rev-cerrar]")) ocultarRevision();
            else if (e.target.closest("[data-rev-portal]")) revisar("portal");
        });
    })();
    function ocultarRevision() { var c = $("revisar-res"); if (c) { c.hidden = true; c.innerHTML = ""; } }

    /* Lo que faltaba y no se pide (25-nov-2026, el dueño: «faltaban 7 · se pidieron 0, ¿es correcto?»): en recibidos solo se
       piden los vigentes; un recibido cancelado está en la lista del SAT pero el SAT no entrega su XML. El servidor ya lo dice;
       aquí se enseña, en su propio renglón. Se usa la explicación que manda el servidor por tipo (cuadre.estado_mes,
       no_se_piden_texto) y, si no viene (un servidor de antes), la que trae su mensaje («(7 recibidos cancelados no se pueden
       bajar)»). */
    function explicacionFaltan(t) {
        if (t.no_se_piden_texto) return String(t.no_se_piden_texto).replace(/\.\s*$/, "");
        var m = /\(([^()]*cancelad[^()]*)\)/i.exec(String(t.mensaje || ""));
        if (!m) return "";
        var txt = m[1].trim().replace(/\.\s*$/, "");
        return txt.charAt(0).toUpperCase() + txt.slice(1) + (/SAT/.test(txt) ? "" : ": el SAT no entrega el XML de un recibido cancelado");
    }
    var NOMBRE_TIPO_REV = { emitidos: "Emitidos", recibidos: "Recibidos" };
    function pintarRevision(e, aviso, mes) {
        var caja = $("revisar-res");
        if (!caja) return false;
        var lineas = [], sigue = false, malo = false, todoBien = (e.tipos || []).length > 0;
        (e.tipos || []).forEach(function (t) {
            var nombre = "<b>" + NOMBRE_TIPO_REV[t.tipo] + "</b>", cifras = t.en_sat !== null && t.en_sat !== undefined;
            if (t.esperando) { lineas.push(nombre + ": pidiendo la lista al SAT… (puede tardar de minutos a horas; no necesitas dejar esta página abierta)"); sigue = true; todoBien = false; }
            else if (cifras) {
                var porque = t.faltaban > (t.se_pidieron || 0) ? explicacionFaltan(t) : "";
                lineas.push(nombre + " — SAT: " + miles(t.en_sat) + " · teníamos: " + miles(t.teniamos) + " · faltaban: " + miles(t.faltaban) +
                    " · se pidieron: " + miles(t.se_pidieron) + (t.por_llegar ? " · por llegar: " + miles(t.por_llegar) : "") +
                    (t.sin_bajar ? " · con faltantes: " + miles(t.sin_bajar) + " no se pudieron bajar" : "") +
                    (t.cuadrado_en ? ' <span class="dm-cuadre__det">(' + esc(cuandoFue(t.cuadrado_en)) + ")</span>" : "") +
                    (porque ? '<span class="dm-revisar-aviso__porque">' + esc(porque) + ".</span>" : "") +
                    (t.de_mas_texto ? '<span class="dm-revisar-aviso__porque">' + esc(t.de_mas_texto) + "</span>" : ""));
                if (t.por_llegar || t.sin_bajar || t.de_mas || (t.faltaban && !porque && t.faltaban > (t.se_pidieron || 0))) todoBien = false;
            } else if (t.estado !== "error") todoBien = false;
            // 25-nov-2026 (análisis de Fable): si el último pedido falló, se dice aunque ya haya cifras de una revisión anterior
            if (t.estado === "error") {
                lineas.push('<span class="dm-revisar__error">' + nombre + ": " + (cifras ? "la última revisión no salió" : "la lista del SAT no llegó") +
                    (t.mensaje ? ". " + esc(String(t.mensaje).replace(/\.\s*$/, "")) : "") + ".</span>");
                malo = true; todoBien = false;
            }
            var p = t.portal;
            if (p) {
                if (p.vivo) { lineas.push(nombre + " por el portal: buscando y bajando lo que falta…"); sigue = true; todoBien = false; }
                else if (p.total !== null && p.total !== undefined) {
                    lineas.push(nombre + " por el portal" + (p.de_madrugada ? " (de madrugada)" : "") + " — SAT: " + miles(p.total) + " · teníamos: " + miles(p.teniamos) + " · faltaban: " + miles(p.faltaban) +
                        " · se bajaron: " + miles(p.bajados) + (p.no_bajaron ? " · no se pudieron bajar: " + miles(p.no_bajaron) : ""));
                } else if (p.estado === "error" || p.estado === "cancelado") { lineas.push('<span class="dm-revisar__error">' + nombre + " por el portal: no se pudo. " + esc((p.mensaje || "").split(". ")[0]) + "</span>"); malo = true; }
            }
        });
        // el portal ya se pidió (va o terminó): no se vuelve a ofrecer
        var conPortal = (e.tipos || []).length && (e.tipos || []).every(function (t) { return t.portal; });
        var ofrecer = e.tarda && !conPortal;
        if (ofrecer) lineas.push("La lista del SAT está tardando. Si lo necesitas ya, hazlo por el portal: cuenta lo que tiene el SAT y baja solo lo que falte.");
        var bp = $("btn-revisar-portal");
        if (bp) bp.hidden = !ofrecer;
        if (!lineas.length) { if (!aviso) { ocultarRevision(); return false; } }
        caja.classList.toggle("fc-aviso--bien", todoBien && !malo && !sigue && !ofrecer);
        caja.innerHTML = '<div class="dm-revisar-aviso__texto"><div class="dm-revisar-aviso__titulo"><b>' + esc(mesLargo(mes || e.mes || "").replace(/^./, function (c) { return c.toUpperCase(); })) +
            "</b> contra la lista del SAT" + (aviso ? " · " + esc(aviso) : "") + "</div>" +
            lineas.map(function (l) { return "<div>" + l + "</div>"; }).join("") +
            (ofrecer ? '<div class="fc-aviso__acciones"><button type="button" class="fc-btn" data-rev-portal data-fc-cambia>Hacerlo por el portal</button></div>' : "") + "</div>" +
            '<button type="button" class="dm-revisar-aviso__cerrar" data-rev-cerrar aria-label="Cerrar el aviso">✕</button>';
        caja.hidden = false;
        return sigue;
    }
    async function verRevision(sondear, alAbrir) {
        var sel = $("revisar-mes"), rfc = REV.rfc;
        if (!sel || !rfc) return;
        var mes = sel.value, e;
        try { e = await api("/api/descarga-xml/cuadre/" + encodeURIComponent(rfc) + "/mes/" + mes); }
        catch (err) { return; }
        if (REV.rfc !== rfc || !$("revisar-mes") || $("revisar-mes").value !== mes) return;
        // al abrir la empresa solo se enseña si va una revisión en camino o acaba de salir una (no las cifras de siempre)
        var vivo = (e.tipos || []).some(function (t) { return t.esperando || (t.portal && t.portal.vivo); });
        if (alAbrir && !vivo) { ocultarRevision(); return; }
        var sigue = pintarRevision(e, "", mes);
        if (sondear && sigue && Date.now() - REV.desde < 30 * 60 * 1000) REV.timer = setTimeout(function () { verRevision(true); }, 5000);
    }
    async function revisar(via) {
        var b = via === "portal" ? $("btn-revisar-portal") : $("btn-revisar"), menu = $("btn-revisar-menu"), mes = $("revisar-mes").value, rfc = REV.rfc;
        detenerRevisar();
        b.disabled = true; menu.disabled = true; menu.classList.add("ui-btn--cargando");
        try {
            var r = await api("/api/descarga-xml/cuadre/" + encodeURIComponent(rfc) + "/mes/" + mes + "/revisar", {
                method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ via: via }) });
            if (REV.rfc !== rfc) return;
            var aviso = r.pedidas ? (via === "portal" ? "se pidió al portal del SAT" : "se pidió la lista al SAT")
                : r.ya_iban ? "ya iba en camino una revisión igual (no se pide dos veces)"
                : r.al_dia ? "se revisó hace unos minutos con el mismo corte: este es el resultado" : "";
            REV.desde = Date.now();
            if (pintarRevision(r.estado, aviso, mes)) REV.timer = setTimeout(function () { verRevision(true); }, 5000);
        } catch (err) {
            var caja = $("revisar-res");
            if (caja) {
                caja.classList.remove("fc-aviso--bien");
                caja.innerHTML = '<div class="dm-revisar-aviso__texto"><span class="dm-revisar__error">' + esc(err.message) + "</span></div>" +
                    '<button type="button" class="dm-revisar-aviso__cerrar" data-rev-cerrar aria-label="Cerrar el aviso">✕</button>';
                caja.hidden = false;
            }
        } finally { b.disabled = false; menu.disabled = false; menu.classList.remove("ui-btn--cargando"); }
    }

    function alLimpiar() {
        E.elegido = null;
        detenerRevisar(); REV.rfc = null;
        $("cuadre-sat").hidden = true; $("revisar-caja").hidden = true; ocultarRevision();
        $("paso-acceso").hidden = $("paso-filtros").hidden = $("seccion-solicitudes").hidden = true;
        $("btn-descargar").hidden = true;        // 8-dic-2026: el verde de la cabecera, solo con empresa
        // (revisión de Fable) y lo que va con él: «Contraseña | e.firma» no se queda solo en la cabecera, ni «Buscar CFDI» en «⋯»;
        // al elegir empresa, pintarAcceso y alElegir los vuelven a poner según el método
        $("acceso-portal").hidden = true;
        $("btn-buscar").hidden = true;
        cerrarResultados();
        detenerSondeo();
    }

    /* ================================================================ solicitar */

    function adjuntarEfirma(cuerpo) {
        if (E.elegido.efirmaGuardada) return true;
        var cer = E.elegido.cer || $("cer").files[0], key = $("key").files[0], pwd = $("password").value;
        if (!cer || !key || !pwd) { alerta("Faltan el .cer, el .key o la contraseña de la e.firma."); return false; }
        cuerpo.append("cer", cer);
        cuerpo.append("key", key);
        cuerpo.append("password", pwd);
        return true;
    }

    async function solicitar(modo, boton) {
        sinAlerta();
        if (!E.elegido) { alerta("Primero indica de quién son los comprobantes."); return; }
        var r = rango();
        if (!r.inicio || !r.fin) { alerta("Elige el periodo."); return; }
        if (r.inicio >= r.fin) { alerta("La fecha inicial debe ser anterior a la final."); return; }
        var contraparte = $("rfc-contraparte").value.trim();
        if (contraparte && !PATRON_RFC.test(contraparte)) {
            alerta("El RFC " + (E.tipo === "emitidos" ? "receptor" : "emisor") + " no tiene forma válida (12 o 13 caracteres).");
            return;
        }

        var retenciones = $("tipo-comprobante").value === "RET";
        if (retenciones && E.modo !== "webservice") { alerta("Las retenciones se piden solo por Web service."); return; }
        var tipos = E.tipo === "ambos" ? ["emitidos", "recibidos"] : [E.tipo];
        var cuerpos = [];
        for (var ti = 0; ti < tipos.length; ti++) {
        var cuerpo = new FormData();
        cuerpo.append("rfc", E.elegido.rfc);
        cuerpo.append("tipo", tipos[ti]);
        cuerpo.append("fecha_inicial", isoLocal(r.inicio));
        cuerpo.append("fecha_final", isoLocal(r.fin));
        cuerpo.append("rfc_contraparte", contraparte);
        // web service: las recibidas solo vigentes (con «Ambas», la de recibidas va así aunque elijas otro estado)
        cuerpo.append("estado", E.modo === "webservice" && tipos[ti] === "recibidos" ? "Vigente" : $("estado").value);
        cuerpo.append("tipo_comprobante", retenciones ? "" : $("tipo-comprobante").value);
        if (retenciones) cuerpo.append("comprobantes", "retenciones");

        var ruta;
        if (E.modo === "webservice") {
            ruta = "/api/descarga-xml/solicitar";
            cuerpo.append("modo", "cfdi");
            if (!adjuntarEfirma(cuerpo)) return;
            if (!autorizaDm(cuerpo)) return;
            cuerpos.push(cuerpo);
            continue;
        } else {
            ruta = "/api/descarga-xml/portal/solicitar";
            cuerpo.append("modo", modo);
            var conSesion = sesionUsable();
            cuerpo.append("acceso", conSesion ? E.sesion.acceso : E.acceso);
            if (conSesion) {
                /* la sesión abierta ya entró al portal: no se manda contraseña ni e.firma */
            } else if (E.acceso === "ciec") {
                if (!E.elegido.ciecGuardada || E.ciecOtra) {
                    var ciec = $("ciec").value;
                    if (!ciec) { alerta("Escribe la contraseña del SAT (CIEC) del contribuyente."); return; }
                    cuerpo.append("ciec", ciec);
                    if ($("guardar-ciec").checked && !$("caja-guardar-ciec").hidden) cuerpo.append("guardar_ciec", "true");
                }
            } else if (!adjuntarEfirma(cuerpo)) return;
            if (!autorizaDm(cuerpo)) return;
        }
        cuerpos.push(cuerpo);
        }

        var botones = [$("btn-buscar"), $("btn-descargar")], texto = boton.textContent;
        botones.forEach(function (b) { b.disabled = true; });
        boton.textContent = "Enviando…";
        try {
            var respuesta = null;
            for (var ci = 0; ci < cuerpos.length; ci++) {
                if (cuerpos.length > 1) boton.textContent = "Enviando " + (ci + 1) + " de " + cuerpos.length + "…";
                try {
                    respuesta = await api(ruta, { method: "POST", body: cuerpos[ci] });
                } catch (e) {
                    /* El SAT ya rechazó esa contraseña: no se manda sola (cada intento fallido cuenta para que el SAT bloquee la
                       cuenta). «Volver a comprobar» = un solo intento, con la advertencia. */
                    if (!/Volver a comprobar/.test(e.message || "") || ruta.indexOf("/portal/") < 0) throw e;
                    var otraVez = await Fiscontable.confirmar({ titulo: "Esta contraseña ya la rechazó el SAT",
                        texto: e.message + " ¿Hacer un solo intento con ella?", si: "Sí, un intento", no: "Escribir otra", peligro: true });
                    if (!otraVez) { $("ciec").focus(); return; }
                    cuerpos[ci].append("comprobar_ciec", "true");
                    respuesta = await api(ruta, { method: "POST", body: cuerpos[ci] });
                }
            }
            if (E.modo === "portal" && E.acceso === "ciec") $("ciec").value = "";
            await cargarSolicitudes();
            Fiscontable.refrescarDescargas();
            irASolicitudes();                 // la solicitud nueva queda a la vista en la tabla de abajo
            if (E.modo === "portal") cargarSesion();
            // 2-dic-2026 (pase 48): sin lugar en el servidor (o con tu otra búsqueda en curso) queda «En fila» y empieza sola
            // 2-dic-2026 (pase 48 A4): esa misma búsqueda ya iba en tu despacho: te unimos a ella (no se pide dos veces al SAT)
            toast(E.modo === "portal"
                ? (respuesta && respuesta.unido ? respuesta.aviso
                   : respuesta && respuesta.en_fila ? "Quedó en fila: empieza sola en cuanto haya lugar."
                   : conSesion ? "Buscando con la sesión abierta del portal…"
                   : E.acceso === "ciec" ? "Entrando al portal… en un momento te pide el captcha." : "Entrando al portal con la e.firma…")
                : cuerpos.length > 1 ? "Se enviaron dos solicitudes al SAT: emitidas y recibidas." : "Solicitud enviada al SAT.", "Ver solicitudes", irASolicitudes);
        } catch (e) {
            alerta(e.message || await Fiscontable.leerError(null));
            /* Revisión 24-nov-2026 (a2ses): la sesión del portal ahora se cierra sola al minuto de terminar. Si la pantalla
               todavía la creía abierta (y por eso no pidió la e.firma ni la contraseña), se vuelve a preguntar para que
               reaparezcan los campos en vez de quedarse sin forma de entrar hasta el siguiente refresco. */
            if (E.modo === "portal") cargarSesion();
        } finally {
            botones.forEach(function (b) { b.disabled = false; });
            boton.textContent = texto;
        }
    }

    $("btn-buscar").addEventListener("click", function () { solicitar("lista", this); });
    $("btn-descargar").addEventListener("click", function () { solicitar("cfdi", this); });

    /* ================================================================ solicitudes (panel lateral) */

    /* La tabla de solicitudes se puede ocultar y mostrar (se recuerda): oculta, queda una línea con las que van en curso */
    var solOculta = false;
    try { solOculta = localStorage.getItem("fc-dm-solicitudes-min") === "1"; } catch (e) { /* nada */ }
    function ponerSolOculta(v) {
        solOculta = v;
        $("tabla-solicitudes").hidden = v;
        $("sol-min").textContent = v ? "Mostrar" : "Ocultar"; $("sol-min").setAttribute("aria-expanded", String(!v));
        $("sol-resumen").hidden = !v;
        try { localStorage.setItem("fc-dm-solicitudes-min", v ? "1" : "0"); } catch (e) { /* nada */ }
    }
    $("sol-min").addEventListener("click", function () { ponerSolOculta(!solOculta); });
    ponerSolOculta(solOculta);
    function irASolicitudes() {
        $("seccion-solicitudes").hidden = false;
        if (solOculta) ponerSolOculta(false);
        $("seccion-solicitudes").scrollIntoView({ behavior: "smooth", block: "start" });
    }

    async function cargarSolicitudes() {
        if (!E.elegido) return;
        if (E.modo === "portal") cargarSesion();
        var rfc = E.elegido.rfc;
        try {
            var lista = await api("/api/descarga-xml/solicitudes?rfc=" + encodeURIComponent(rfc));
            if (!E.elegido || E.elegido.rfc !== rfc) return;       // cambió de contribuyente mientras tanto
            var antes = {};
            E.solicitudes.forEach(function (s) { antes[s.id] = s.estado; });
            E.solicitudes = lista;
            pintarSolicitudes();
            revisarCaptcha();
            revisarCiecGuardada();
            // Si la que estás viendo acaba de terminar, se recargan sus resultados.
            if (E.abierta && antes[E.abierta] && ACTIVOS.indexOf(antes[E.abierta]) >= 0) {
                var s = lista.find(function (x) { return x.id === E.abierta; });
                if (s && s.estado === "completado") verResultados(E.abierta);
            }
            // Avisa cuando algo termina mientras trabajas en otra cosa
            lista.forEach(function (s) {
                if (antes[s.id] && ACTIVOS.indexOf(antes[s.id]) >= 0 && s.estado === "completado") {
                    toast("Lista: " + descripcionCorta(s), "Ver resultados", function () { verResultados(s.id); });
                }
            });
            var activas = lista.filter(function (s) { return ACTIVOS.indexOf(s.estado) >= 0; });
            if (activas.length) iniciarSondeo(activas.some(function (s) { return s.origen === "portal"; }) ? 2500 : 5000);
            else detenerSondeo();
        } catch (e) {
            if (!E.elegido || E.elegido.rfc !== rfc) return;
            tablaSolicitudes().error(e.message, cargarSolicitudes);
        }
    }

    function iniciarSondeo(ms) {
        if (E.sondeo && E.sondeo.ms === ms) return;
        detenerSondeo();
        E.sondeo = { ms: ms, reloj: setInterval(cargarSolicitudes, ms) };
    }
    function detenerSondeo() {
        if (E.sondeo) clearInterval(E.sondeo.reloj);
        E.sondeo = null;
    }

    var EN_FILA = /^En (fila|cola)\b/;
    function enFila(t) { return String(t || "").replace(/\bEn cola\b/g, "En fila"); }
    /* 2-dic-2026 (pase 48): la búsqueda del portal que espera navegador dice «En fila», igual que las demás filas. Sin
       lugar (el dueño, 13-nov y 25-nov: la fila no muestra posición). */
    function enFilaAhora(s, detalle) { return s.estado === "conectando" && EN_FILA.test(detalle || ""); }
    function sello(s) {
        var m = {
            enviando: ["activo", "Enviando al SAT"], en_sat: ["activo", "El SAT la prepara"], descargando: ["activo", "Descargando"],
            conectando: ["activo", "Entrando al portal"], captcha: ["aviso", "Falta el captcha"], buscando: ["activo", "Buscando"],
            completado: ["bien", "Lista"], sin_datos: ["gris", "Sin comprobantes"], error: ["mal", "Error"], cancelado: ["gris", "Detenida"]
        }[s.estado] || ["gris", s.estado];
        // Formada detrás de otra búsqueda (17-nov): dice «En fila», no «Entrando al portal». 25-nov-2026 (el dueño): un solo
        // término, «En fila», con el color de «esperando»; las búsquedas guardadas de antes dicen «En cola»: también cuentan
        if (enFilaAhora(s, s.progreso || s.mensaje || "")) m = ["aviso", "En fila"];
        var giro = m[0] === "activo" ? '<span class="dm-giro"></span>' : "";
        return '<span class="dm-estado dm-estado--' + m[0] + '">' + giro + esc(m[1]) + "</span>";
    }

    function origenTexto(s) {
        if (s.origen !== "portal") return "Web service";
        return "Portal · " + ((s.filtros || {}).acceso === "efirma" ? "e.firma" : "contraseña");
    }

    function descripcionCorta(s) {
        var que = (s.filtros || {}).servicio === "retenciones" ? "retenciones" :
            s.origen === "portal" ? (s.modo === "lista" ? "lista" : "XML") : (s.modo === "metadata" ? "lista" : "XML");
        return (s.tipo === "emitidos" ? "Emitidas" : "Recibidas") + " · " + que + " · " +
            fechaBonita(s.fecha_inicial) + " a " + fechaBonita(s.fecha_final);
    }

    function descripcion(s) {
        var f = s.filtros || {}, extra = [];
        if (f.rfc_contraparte) extra.push((s.tipo === "emitidos" ? "receptor " : "emisor ") + f.rfc_contraparte);
        if (f.estado) extra.push(f.estado === "Vigente" ? "vigentes" : "cancelados");
        if (f.tipo_comprobante) extra.push(NOMBRE_TIPO[f.tipo_comprobante] || f.tipo_comprobante);
        return descripcionCorta(s) + (extra.length ? " · " + extra.join(", ") : "");
    }

    /* Solicitudes en la tabla estándar (estado, avance, fecha, cuántos XML); sus botones van en la última columna */
    var tSol = null;
    function tablaSolicitudes() {
        if (tSol) return tSol;
        tSol = FCTabla.estandar({
            contenedor: $("tabla-solicitudes"), id: "descargas_solicitudes", claveFila: "id",
            catalogo: [
                { clave: "creado_en", etiqueta: "Fecha", tipo: "fecha" }, { clave: "que", etiqueta: "Solicitud", tipo: "texto" },
                { clave: "origen_txt", etiqueta: "Por", tipo: "texto" }, { clave: "estado_txt", etiqueta: "Estado", tipo: "texto" },
                { clave: "avance", etiqueta: "Avance", tipo: "texto" }, { clave: "numero_cfdis", etiqueta: "XML", tipo: "numero" },
                { clave: "acciones", etiqueta: "", tipo: "texto" }
            ],
            predeterminadas: ["creado_en", "que", "origen_txt", "estado_txt", "avance", "numero_cfdis", "acciones"],
            anchoClave: { que: 290, origen_txt: 110, estado_txt: 150, avance: 210, numero_cfdis: 70, acciones: 200 },
            celda: function (c, x) {
                if (c.clave === "estado_txt") return sello(x);
                if (c.clave === "avance") return '<span title="' + esc(x.avance) + '">' + esc(x.avance) + "</span>";
                if (c.clave === "acciones") {
                    var a = "";
                    if (x.estado === "captcha" && x.tuya !== false) a += '<button type="button" class="ui-btn ui-btn--primario ui-btn--28" data-captcha="' + esc(x.id) + '">Escribir el captcha</button>';
                    if (x.estado === "completado") a += '<button type="button" class="ui-btn ui-btn--primario ui-btn--28" data-ver="' + esc(x.id) + '">Ver resultados</button>';
                    // 2-dic-2026 (pase 48 A4): la del portal la detiene solo quien la pidió (quien se unió a ella no la corta).
                    // (revisión) Solo las del portal: la solicitud del web service de alguien del despacho se sigue pudiendo
                    // detener como antes (el servidor solo lo impide en las del portal).
                    if (ACTIVOS.indexOf(x.estado) >= 0 && (x.tuya !== false || x.origen !== "portal")) a += '<button type="button" class="ui-btn ui-btn--terciario ui-btn--28" data-detener="' + esc(x.id) + '">Detener</button>';
                    return '<span class="dm-sol__acciones">' + a + "</span>";
                }
                return null;
            },
            claseFila: function (x) { return ACTIVOS.indexOf(x.estado) >= 0 ? "dm-sol--activa" : ""; },
            buscar: { texto: "Buscar…", campos: ["que", "avance", "estado_txt"] },
            rapidos: { clave: "grupo", valores: [{ valor: "curso", etiqueta: "En curso" }, { valor: "listas", etiqueta: "Listas" }, { valor: "otras", etiqueta: "Sin datos o con error" }] },
            vacio: { titulo: "Sin solicitudes", texto: "Todavía no hay solicitudes para este contribuyente." },
            alClic: function (x, lista, ev) { accionSolicitud(ev && ev.target.closest("button"), x); }
        });
        return tSol;
    }
    var ESTADO_TXT = { enviando: "Enviando al SAT", en_sat: "El SAT la prepara", descargando: "Descargando", conectando: "Entrando al portal",
                       captcha: "Falta el captcha", buscando: "Buscando", completado: "Lista", sin_datos: "Sin comprobantes", error: "Error", cancelado: "Detenida" };
    function pintarSolicitudes() {
        var activas = E.solicitudes.filter(function (s) { return ACTIVOS.indexOf(s.estado) >= 0; }).length;
        $("cajon-sub").textContent = E.elegido ? (E.elegido.alias || E.elegido.rfc) + " · " + E.elegido.rfc : "";
        $("sol-resumen").textContent = "· " + (activas ? activas + " en curso" : E.solicitudes.length + (E.solicitudes.length === 1 ? " solicitud" : " solicitudes"));
        $("seccion-solicitudes").hidden = !E.elegido;
        tablaSolicitudes().ponerDatos(E.solicitudes.map(function (s) {
            var activa = ACTIVOS.indexOf(s.estado) >= 0;
            var detalle = enFila(activa ? (s.progreso || s.mensaje || "") : (s.mensaje || ""));
            var enFilaYa = enFilaAhora(s, detalle);
            // 2-dic-2026 (pase 48 A4): como en Declaraciones, la que ya iba y a la que te uniste
            if (activa && s.unido) detalle = "Te uniste a esta búsqueda: la pidió alguien de tu despacho. " + detalle;
            if (s.estado === "descargando" && s.origen !== "portal" && s.paquetes) {
                detalle = "Paquete " + Math.min(s.paquetes_bajados + 1, s.paquetes) + " de " + s.paquetes + ". " + detalle;
            }
            return Object.assign({}, s, { que: descripcion(s), origen_txt: origenTexto(s), estado_txt: enFilaYa ? "En fila" : (ESTADO_TXT[s.estado] || s.estado), avance: detalle,
                                          grupo: activa ? "curso" : s.estado === "completado" ? "listas" : "otras" });
        }));
    }

    async function accionSolicitud(b, x) {
        if (!b) { if (x.estado === "completado") verResultados(x.id); return; }
        if (b.dataset.ver) { verResultados(b.dataset.ver); return; }
        if (b.dataset.captcha) {
            var s = E.solicitudes.find(function (y) { return y.id === b.dataset.captcha; });
            if (s) { E.captcha = { id: null, turno: null, enviado: false }; mostrarCaptcha(s); }
            return;
        }
        if (b.dataset.detener) {
            b.disabled = true;
            b.textContent = "Deteniendo…";
            await detener(b.dataset.detener);
        }
    }

    async function detener(id) {
        try {
            await api("/api/descarga-xml/solicitudes/" + encodeURIComponent(id) + "/cancelar", { method: "POST" });
        } catch (err) { alerta(err.message); }
        setTimeout(cargarSolicitudes, 1200);
    }

    /** Si una búsqueda del portal ya pasó el login y pidió guardar la contraseña, ya quedó guardada. */
    function revisarCiecGuardada() {
        if (!E.elegido || E.elegido.ciecGuardada) return;
        var ok = E.solicitudes.some(function (s) {
            return s.origen === "portal" && (s.filtros || {}).guardar_ciec &&
                ["buscando", "descargando", "completado", "sin_datos"].indexOf(s.estado) >= 0;
        });
        if (ok) { E.elegido.ciecGuardada = true; E.ciecOtra = false; pintarAcceso(); }
    }

    /* ================================================================ captcha */

    function revisarCaptcha() {
        // 2-dic-2026 (pase 48): cada persona tiene su sesión del portal; la ventana del captcha sale solo a quien la pidió
        var pendiente = E.solicitudes.find(function (s) { return s.estado === "captcha" && s.captcha && s.tuya !== false; });
        if (pendiente) { mostrarCaptcha(pendiente); return; }
        // (pase 48 L) mientras el portal trae «Otro captcha», la ventana se queda abierta
        if (E.captcha.id && FcCaptcha.abierta() && !FcCaptcha.esperandoOtro()) FcCaptcha.ocultar();
    }

    // 2-dic-2026 (pase 48 B): la ventana es la común (assets/js/comun/captcha.js), la misma de la constancia y la opinión con
    // contraseña; aquí queda lo propio de la Descarga masiva (el turno de cada captcha del portal y a dónde se manda).
    function mostrarCaptcha(s) {
        var turno = s.captcha_turno || s.captcha;           // cambia con cada captcha nuevo del portal
        if (E.captcha.id === s.id && E.captcha.turno === turno && FcCaptcha.abierta()) return;
        if (E.captcha.id === s.id && E.captcha.turno === turno && E.captcha.enviado) return;   // esperando al portal
        var otroIntento = E.captcha.id === s.id && E.captcha.enviado && E.captcha.turno !== turno;
        E.captcha = { id: s.id, turno: turno, enviado: false };
        var id = s.id;
        FcCaptcha.mostrar({
            imagen: s.captcha,
            sub: "El portal lo pide para entrar con la contraseña de " + s.rfc + ".",
            aviso: otroIntento ? "El anterior no coincidió. Escribe el de esta imagen." : "",
            detener: "Detener la búsqueda",
            enviar: async function (texto) {
                await api("/api/descarga-xml/solicitudes/" + encodeURIComponent(id) + "/captcha", {
                    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ texto: texto })
                });
                if (E.captcha.id === id) E.captcha.enviado = true;
                setTimeout(cargarSolicitudes, 1500);
            },
            alDetener: function () { return detener(id); },
            // 3-dic-2026 (pase 48 L): «Otro captcha»: el portal vuelve a abrir su entrada (sin mandar nada al SAT) y la imagen
            // nueva llega como un captcha nuevo de la misma búsqueda
            otro: s.captcha_otro ? async function () {
                await api("/api/descarga-xml/solicitudes/" + encodeURIComponent(id) + "/captcha/otro", { method: "POST" });
                setTimeout(cargarSolicitudes, 1500);
            } : null
        });
    }

    /* ================================================================ resultados */

    var CATALOGO = [
        { clave: "uuid", etiqueta: "UUID", tipo: "uuid" },
        { clave: "descargado", etiqueta: "Descargado", tipo: "texto" },
        { clave: "rfc_emisor", etiqueta: "RFC emisor", tipo: "texto" },
        { clave: "nombre_emisor", etiqueta: "Nombre emisor", tipo: "texto" },
        { clave: "rfc_receptor", etiqueta: "RFC receptor", tipo: "texto" },
        { clave: "nombre_receptor", etiqueta: "Nombre receptor", tipo: "texto" },
        { clave: "fecha_emision", etiqueta: "Fecha emisión", tipo: "fecha" },
        { clave: "fecha_certificacion", etiqueta: "Fecha certificación", tipo: "fecha" },
        { clave: "rfc_pac", etiqueta: "RFC PAC", tipo: "texto" },
        { clave: "total", etiqueta: "Total", tipo: "moneda" },
        { clave: "tipo_nombre", etiqueta: "Tipo", tipo: "texto" },
        { clave: "serie_folio", etiqueta: "Serie-folio", tipo: "texto" },
        { clave: "estatus_cancelacion", etiqueta: "Estatus cancelación", tipo: "texto" },
        { clave: "estado", etiqueta: "Estado", tipo: "texto" },
        { clave: "estatus_proceso", etiqueta: "Estatus proceso", tipo: "texto" },
        { clave: "fecha_solicitud_cancelacion", etiqueta: "Solicitud de cancelación", tipo: "fecha" },
        { clave: "fecha_cancelacion", etiqueta: "Fecha cancelación", tipo: "fecha" }
    ];
    // La misma "Lista Global" de Mi Admin XML para el portal; sin columnas vacías para el web service
    var PREDETERMINADAS = {
        portal: ["uuid", "descargado", "rfc_emisor", "nombre_emisor", "rfc_receptor", "nombre_receptor", "fecha_emision",
                 "fecha_certificacion", "rfc_pac", "total", "tipo_nombre", "estatus_cancelacion", "estado", "estatus_proceso",
                 "fecha_solicitud_cancelacion", "fecha_cancelacion"],
        ws: ["uuid", "descargado", "tipo_nombre", "rfc_emisor", "nombre_emisor", "rfc_receptor", "nombre_receptor",
             "fecha_emision", "fecha_certificacion", "total", "serie_folio"]
    };
    var SELLOS = { descargado: { "Sí": "verde", "No": "gris" }, estado: { Vigente: "verde", Cancelado: "rojo" } };

    function tablaDe(clave) {
        if (!E.tablas[clave]) {
            E.tablas[clave] = FCTabla.crear({
                caja: $(clave === "portal" ? "res-tabla-portal" : "res-tabla-ws"), id: "descarga-xml-" + clave,
                catalogo: CATALOGO, predeterminadas: PREDETERMINADAS[clave], sellos: SELLOS, claveFila: "uuid",
                claseFila: function (f) { return f.estado === "Cancelado" ? "fila-cancelada" : ""; },
                // 23-nov-2026 (decisión E): lo ya descargado lleva su folio como enlace real a la factura
                ligaFila: function (f) { return f.descargado === "Sí" && E.detalle && Fiscontable.urlFactura ? Fiscontable.urlFactura(E.detalle.rfc, f.uuid) : ""; },
                alClic: function (f) {
                    if (f.descargado !== "Sí" || !E.detalle) return;
                    window.open("/herramientas/xml/detalle/?rfc=" + encodeURIComponent(E.detalle.rfc) + "&uuid=" + encodeURIComponent(f.uuid), "_blank", "noopener");
                }
            });
            E.tablas[clave].iniciarColumnas(null);
        }
        return E.tablas[clave];
    }

    function cerrarResultados() {
        Fiscontable.url({ ver: null });
        E.abierta = null;
        E.detalle = null;
        $("resultados").hidden = true;
    }
    $("res-cerrar").addEventListener("click", cerrarResultados);

    async function verResultados(id) {
        sinAlerta();
        var quien = E.elegido, turno = E.turnoVer = (E.turnoVer || 0) + 1;
        try {
            var d = await api("/api/descarga-xml/solicitudes/" + encodeURIComponent(id));
            if (turno !== E.turnoVer || (quien && E.elegido !== quien)) return;         // ya pidió otra o cambió de empresa
            E.abierta = id;
            Fiscontable.url({ ver: id });               // con F5 se vuelve a abrir este resultado
            pintarResultados(d);
        } catch (e) { if (turno === E.turnoVer && (!quien || E.elegido === quien)) alerta(e.message); }
    }

    function cifra(valor, nombre, nota) {
        return '<div class="ctx-resumen__dato"><small>' + esc(nombre) + "</small><b>" + miles(valor) + "</b>" +
            (nota ? "<span>" + esc(nota) + "</span>" : "") + "</div>";
    }

    function pintarResultados(d) {
        E.detalle = d;
        var clave = d.origen === "portal" || d.modo === "metadata" ? "portal" : "ws";
        E.filas = (d.filas || []).map(function (f) {
            return Object.assign({}, f, { descargado: f.descargado ? "Sí" : "No", tipo_nombre: NOMBRE_TIPO[f.tipo] || f.tipo || "" });
        });
        var esLista = d.modo === "lista" || d.modo === "metadata";
        $("res-titulo").textContent = (esLista ? "Lista del SAT · " : "XML descargados · ") + (d.tipo === "emitidos" ? "emitidas" : "recibidas");
        $("res-sub").textContent = origenTexto(d) + " · " + d.rfc + " · " + fechaBonita(d.fecha_inicial, true) + " a " +
            fechaBonita(d.fecha_final, true) + (d.mensaje ? " · " + d.mensaje : "");

        var descargados = E.filas.filter(function (f) { return f.descargado === "Sí"; }).length;
        var faltan = E.filas.length - descargados;
        var ret = (d.filtros || {}).servicio === "retenciones";
        $("res-biblioteca").innerHTML = "<b>⇢</b>" + (ret ? "Abrir en Retenciones" : "Abrir en Administración de XML");
        $("res-biblioteca").dataset.ret = ret ? "1" : "";
        if (ret) $("res-titulo").textContent = "Retenciones · " + (d.tipo === "emitidos" ? "emitidas" : "recibidas");
        var html = ret ? cifra(d.numero_cfdis || 0, "Retenciones descargadas") : cifra(E.filas.length, "Total de CFDI");
        if (clave === "portal") {
            html += cifra(E.filas.filter(function (f) { return f.estado === "Vigente"; }).length, "Vigentes");
            html += cifra(E.filas.filter(function (f) { return f.estado === "Cancelado"; }).length, "Cancelados");
        }
        if (!ret) html += cifra(descargados, "En tu biblioteca") + cifra(faltan, "No descargados");
        $("res-cifras").innerHTML = html;

        $("res-faltantes").hidden = !(d.origen === "portal" && esLista && faltan > 0);
        $("res-bajar").hidden = !d.nombre_descarga;
        $("res-bajar").querySelector("span").textContent = /\.xlsx$/.test(d.nombre_descarga || "") ? "Descargar Excel" : "Descargar ZIP de XML";
        $("res-bajar").dataset.job = d.job_id;
        $("res-bajar").dataset.nombre = d.nombre_descarga || "";

        var recorte = $("res-recorte");
        recorte.hidden = !(d.total_filas > E.filas.length);
        recorte.textContent = recorte.hidden ? "" : "Se muestran " + miles(E.filas.length) + " de " + miles(d.total_filas) + ". El archivo descargable trae todos.";

        $("res-buscar").value = "";
        $("res-ver").value = "";
        $("res-tabla-ws").hidden = clave !== "ws";
        $("res-tabla-portal").hidden = clave !== "portal";
        $("resultados").hidden = false;
        E.tablaActual = tablaDe(clave);
        filtrarResultados();
        $("resultados").scrollIntoView({ behavior: "smooth", block: "start" });
    }

    function filtrarResultados() {
        if (!E.tablaActual) return;
        var q = $("res-buscar").value.trim().toUpperCase(), ver = $("res-ver").value;
        E.tablaActual.ponerFilas(E.filas.filter(function (f) {
            if (ver === "si" && f.descargado !== "Sí") return false;
            if (ver === "no" && f.descargado !== "No") return false;
            if ((ver === "Vigente" || ver === "Cancelado") && f.estado !== ver) return false;
            if (!q) return true;
            return [f.uuid, f.rfc_emisor, f.nombre_emisor, f.rfc_receptor, f.nombre_receptor].some(function (v) {
                return v && String(v).toUpperCase().indexOf(q) >= 0;
            });
        }));
    }
    $("res-buscar").addEventListener("input", filtrarResultados);
    $("res-ver").addEventListener("change", filtrarResultados);

    // "Descargar los que faltan": la misma búsqueda del portal, ahora bajando los XML
    $("res-faltantes").addEventListener("click", function () {
        var d = E.detalle;
        if (!d) return;
        ponerModo("portal");
        document.querySelector('#tipo button[data-tipo="' + d.tipo + '"]').click();
        ponerRango(new Date(d.fecha_inicial), new Date(d.fecha_final));
        E.periodoTocado = true;
        var f = d.filtros || {};
        $("rfc-contraparte").value = f.rfc_contraparte || "";
        $("estado").value = f.estado || "Todos";
        reglaEstado();
        $("tipo-comprobante").value = f.servicio === "retenciones" ? "RET" : (f.tipo_comprobante || "");
        if (f.acceso) { E.acceso = f.acceso; pintarAcceso(); }
        solicitar("cfdi", $("btn-descargar"));
    });

    // Administración de XML abre la empresa activa: si es un cliente, se fija antes de ir.
    $("res-biblioteca").addEventListener("click", async function () {
        this.disabled = true;
        try { if (E.elegido && E.elegido.esCliente) await Fiscontable.elegirEmpresa(E.elegido.rfc); } catch (e) { /* se abre igual */ }
        location.href = this.dataset.ret ? "/herramientas/retenciones/?rfc=" + encodeURIComponent((E.detalle || {}).rfc || "") : "/herramientas/xml/";
    });

    $("res-bajar").addEventListener("click", async function () {
        var boton = this, etiqueta = boton.querySelector("span"), texto = etiqueta.textContent;
        boton.disabled = true;
        etiqueta.textContent = "Descargando…";
        try {
            var r = await fetch(API + "/api/trabajos/" + encodeURIComponent(boton.dataset.job) + "/descargar", { credentials: "include" });
            if (!r.ok) { alerta(await Fiscontable.leerError(r)); return; }
            Fiscontable.guardarArchivo(await r.blob(), boton.dataset.nombre || "descarga_sat");
        } catch (e) {
            alerta("No se pudo descargar el archivo. Búscalo en Mis descargas.");
        } finally {
            boton.disabled = false;
            etiqueta.textContent = texto;
        }
    });

    window.addEventListener("pagehide", detenerSondeo);
    // Al regresar con "Atrás", el navegador puede restaurar la página tal cual: el botón no debe quedar apagado
    window.addEventListener("pageshow", function () { var b = $("res-biblioteca"); if (b) b.disabled = false; });

    /* Un enlace puede dejar elegido qué pedir (19-nov: «Pedir al SAT» de CFDI de retenciones): ?tipo=RET (o I, E, T, N, P) y
       ?lado=emitidos | recibidos | ambos. Las retenciones solo se piden por Web service: con tipo=RET se pone ese método. */
    function desdeEnlace() {
        var tipo = (Fiscontable.url("tipo") || "").toUpperCase(), lado = (Fiscontable.url("lado") || "").toLowerCase();
        var sel = $("tipo-comprobante");
        if (tipo && Array.prototype.some.call(sel.options, function (o) { return o.value === tipo; })) {
            if (tipo === "RET" && E.modo !== "webservice") ponerModo("webservice");
            sel.value = tipo;
        }
        if (["emitidos", "recibidos", "ambos"].indexOf(lado) >= 0 && !(lado === "ambos" && E.modo === "portal")) {
            E.tipo = lado;
            pintarTipo();
        }
        pintarResumen();
    }

    /* ================================================================ inicio */
    (async function () {
        if (!(await Fiscontable.exigirModulo("descarga_xml"))) return;
        var perfil = await Fiscontable.perfil();
        E.puedeGuardar = !!(perfil && perfil.puede_guardar_efirma);
        E.periodoGeneral = await Fiscontable.periodoActivo();
        var pref = await leerPreferencias();          // 2-dic-2026: lo que recuerda la persona (servidor; navegador de respaldo)
        E.acceso = E.accesoPref = pref.acceso;
        prepararPeriodo();
        ponerModo(pref.modo);
        desdeEnlace();
        // soloRfc: con contraseña y captcha (modo Portal) no hace falta su e.firma
        // 4-dic-2026 (pase 49 D1): «Cambiar empresa ▾» en la fila del título (enlace)
        PasoCliente.montar({ contenedor: "paso-cliente", alElegir: alElegir, alLimpiar: alLimpiar, soloRfc: true, enlace: "pc-enlace",
                             alRegistrar: function () { pintarAcceso(); } });
        if (Fiscontable.url("ver")) verResultados(Fiscontable.url("ver"));
        contarAutomaticas();
        if (Fiscontable.url("auto")) location.href = "/configuracion/?seccion=automatico&sub=xml";
    })();

    /* ================================================================ descarga automática
       Por empresa: activa o inactiva, qué (emitidos, recibidos o ambos) y cada cuánto. Cada cambio se guarda automáticamente. */
    var AUTO = { datos: null, hecho: {} };
    function diaCorto(iso) {
        if (!iso) return "";
        return new Date(iso.slice(0, 10) + "T12:00:00").toLocaleDateString("es-MX", { weekday: "short", day: "numeric", month: "short" });
    }
    async function cargarAutomatica() {
        var r = await fetch(API + "/api/descarga-xml/automatica", { credentials: "include" });
        if (!r.ok) throw new Error(await Fiscontable.leerError(r));
        AUTO.datos = await r.json();
        return AUTO.datos;
    }
    async function contarAutomaticas() {
        try {
            var d = await cargarAutomatica();
            var n = d.empresas.filter(function (e) { return e.activo && e.efirma_guardada; }).length;
            $("insignia-auto").textContent = n; $("insignia-auto").hidden = !n;
        } catch (e) { /* sin permiso o sin conexión: el botón queda sin número */ }
    }
    function filaAuto(e) {
        var d = AUTO.datos, ok = e.efirma_guardada;
        var opciones = function (mapa, actual) {
            return Object.keys(mapa).map(function (k) { return '<option value="' + k + '"' + (k === actual ? " selected" : "") + ">" + esc(mapa[k]) + "</option>"; }).join("");
        };
        var estado = !ok ? '<a class="dm-auto__falta" href="/clientes/?editar=' + encodeURIComponent(e.rfc) + '&ficha=accesos">Registrar e.firma</a>'
            : !e.activo ? '<span class="dm-auto__estado">Inactiva</span>'
            : '<span class="dm-auto__estado"><b>' + esc(diaCorto(e.proxima)) + "</b>" +
                (e.falta_historico ? '<small class="dm-auto__hist">Incluye desde ' + esc(Fiscontable.nombreMes(e.desde).toLowerCase()) + "</small>" : "") +
                (e.ultima ? "<small>Última: " + esc(diaCorto(e.ultima)) + "</small>" : "") + "</span>";
        var accion = ok ? '<button type="button" class="dm-auto__ahora" data-ahora title="Solicitar ahora el periodo programado">Descargar ahora</button>' : "";
        if (AUTO.hecho[e.rfc]) accion += '<span class="dm-auto__hecho">' + esc(AUTO.hecho[e.rfc]) + "</span>";
        var FRECUENCIA = { diaria: "Diaria", semanal: "Semanal", mensual: "Mensual" }, frecuencias = {};
        Object.keys(d.frecuencias).forEach(function (k) { frecuencias[k] = FRECUENCIA[k] || d.frecuencias[k]; });
        return '<tr data-rfc="' + esc(e.rfc) + '"><td><b>' + esc(e.alias) + '</b><span class="dm-auto__rfc">' + esc(e.rfc) + "</span></td>" +
            '<td><label class="dm-sw" title="' + (ok ? "Activar o desactivar" : "Primero registra su e.firma") + '"><input type="checkbox" data-auto="activo"' + (e.activo && ok ? " checked" : "") + (ok ? "" : " disabled") + "><span></span></label></td>" +
            '<td><select data-auto="tipo"' + (e.activo && ok ? "" : " disabled") + ">" + opciones(d.tipos, e.tipo) + "</select></td>" +
            '<td><select data-auto="frecuencia"' + (e.activo && ok ? "" : " disabled") + ">" + opciones(frecuencias, e.frecuencia) + "</select></td>" +
            '<td><select data-auto="desde" title="La primera descarga incluye desde ese mes"' + (e.activo && ok ? "" : " disabled") + ">" +
                Fiscontable.opcionesDesde(d.desde_minimo, d.mes_actual, e.desde || "") + "</select></td>" +
            "<td>" + estado + '</td><td class="dm-auto__accion">' + accion + "</td></tr>";
    }
    function pintarAutomatica() {
        var d = AUTO.datos;
        var q = ($("auto-buscar").value || "").trim().toLowerCase();
        var lista = d.empresas.filter(function (e) { return !q || (e.alias + " " + e.rfc).toLowerCase().indexOf(q) !== -1; });
        $("auto-filas").innerHTML = lista.length ? lista.map(filaAuto).join("")
 : '<tr><td colspan="7">' + (d.empresas.length ? "Ninguna coincide." : 'Todavía no tienes empresas. <a href="/clientes/?nuevo=1">Registrar empresa</a>') + "</td></tr>";
        // 24-nov-2026 (a2xml): cada noche, cada empresa desde lo último que le llegó completo (al menos los últimos 4 días)
        // 30-dic-2026: primero la lista del SAT y XML solo si falta algo (los primeros días del mes o si algo se atrasó, los de los últimos días)
        $("auto-nota").textContent = "Descarga programada de CFDI para las empresas con e.firma registrada. " + (d.lista_primero
            ? "Cada noche se revisa la lista del SAT del mes y se baja solo lo que falte. Los primeros días del mes, o si algo se atrasó, se piden los XML de los últimos 5 días."
            : "Cada noche se pide desde lo último que llegó completo (al menos los últimos 5 días; en una noche normal, del " + diaCorto(d.periodo_esta_noche.desde) + " al " + diaCorto(d.periodo_esta_noche.hasta) + ").");
        var activas = d.empresas.filter(function (e) { return e.activo && e.efirma_guardada; }).length;
        $("insignia-auto").textContent = activas; $("insignia-auto").hidden = !activas;
    }
    async function abrirAutomatica() {
        $("dlg-automatica").showModal();
        Fiscontable.url({ auto: "1" });
        try { await cargarAutomatica(); pintarAutomatica(); }
        catch (e) { $("auto-filas").innerHTML = '<tr><td colspan="7">' + esc(e.message) + "</td></tr>"; }
    }
    async function guardarAuto(rfc, cambios) {
        var e = AUTO.datos.empresas.filter(function (x) { return x.rfc === rfc; })[0];
        var cuerpo = { activo: e.activo, tipo: e.tipo, frecuencia: e.frecuencia, desde: e.desde || null };
        Object.assign(cuerpo, cambios);
        var r = await fetch(API + "/api/descarga-xml/automatica/" + encodeURIComponent(rfc), {
            method: "PUT", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo)
        });
        if (!r.ok) throw new Error(await Fiscontable.leerError(r));
        Object.assign(e, await r.json());
    }
    // 15-nov, el dueño: lo automático se configura en un solo lugar (Configuración › Lo automático); aquí solo se llega
    $("btn-automatica").addEventListener("click", function () { location.href = "/configuracion/?seccion=automatico&sub=xml"; });
    $("dlg-automatica").addEventListener("close", function () { Fiscontable.url({ auto: null }); });
    $("dlg-automatica").addEventListener("click", function (ev) { if (ev.target.closest("[data-cerrar-auto]")) $("dlg-automatica").close(); });
    $("auto-buscar").addEventListener("input", pintarAutomatica);
    // «Bajar ahora»: mismo periodo y tipo que la madrugada, en este momento (sigue en Solicitudes)
    $("auto-filas").addEventListener("click", async function (ev) {
        var b = ev.target.closest("[data-ahora]"); if (!b) return;
        var rfc = b.closest("tr").dataset.rfc;
        b.disabled = true; b.textContent = "Solicitando…";
        try {
            var r = await fetch(API + "/api/descarga-xml/automatica/" + encodeURIComponent(rfc) + "/ahora", { method: "POST", credentials: "include" });
            if (!r.ok) throw new Error(await Fiscontable.leerError(r));
            var d = await r.json();
            AUTO.hecho[rfc] = "Solicitado: " + diaCorto(d.desde) + " al " + diaCorto(d.hasta) + "." + (d.avisos.length ? " " + d.avisos.join(" ") : "");
            Fiscontable.refrescarDescargas();
            if (E.elegido && E.elegido.rfc === rfc) cargarSolicitudes();
            await cargarAutomatica();
        } catch (e) { AUTO.hecho[rfc] = e.message; }
        pintarAutomatica();
    });
    $("auto-filas").addEventListener("change", async function (ev) {
        var campo = ev.target.closest("[data-auto]"); if (!campo) return;
        var rfc = campo.closest("tr").dataset.rfc, cambio = {};
        cambio[campo.dataset.auto] = campo.type === "checkbox" ? campo.checked : campo.value;
        campo.disabled = true;
        try { await guardarAuto(rfc, cambio); } catch (e) { alerta(e.message); }
        pintarAutomatica();
    });
    $("auto-todas").addEventListener("click", async function () {
        var b = this, faltan = AUTO.datos ? AUTO.datos.empresas.filter(function (e) { return e.efirma_guardada && !e.activo; }) : [];
        if (!faltan.length) { b.textContent = "Todas activas"; setTimeout(function () { b.textContent = "Activar todas"; }, 1800); return; }
        b.disabled = true; b.textContent = "Activando…";
        for (var i = 0; i < faltan.length; i++) { try { await guardarAuto(faltan[i].rfc, { activo: true }); } catch (e) { alerta(e.message); break; } }
        b.disabled = false; b.textContent = "Activar todas";
        pintarAutomatica();
    });
})();
