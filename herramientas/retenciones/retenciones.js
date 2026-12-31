/*
 * herramientas/retenciones/retenciones.js — CFDI de Retenciones e información de pagos de una empresa: recibidas (lo que le
 * retuvieron: bancos, clientes que retienen ISR/IVA, dividendos) y emitidas (lo que ella retuvo).
 *
 * 10-dic-2026 (pase 52), el dueño: «CFDI de retenciones también sería un tipo administración de XML, con el mismo diseño, para
 * visualizar los xml de retenciones, agregar más columnas etc… el Excel igual se baja y todo, pero exclusivo a esos XML».
 * Es la página de antes (misma dirección y menú) con el diseño de Administración de XML:
 *   · periodo de cuadros (año, meses o fechas; comun/periodo-meses.js) y «Periodo por» fecha de expedición o periodo de la retención;
 *   · UNA barra de pestañas: Recibidas y Emitidas con su número y «Papel de trabajo» (dentro, el lado va en dos fichas); tabla de desplazamiento virtual (comun/tabla.js) con columnas a elegir, arrastrar y de
 *     ancho a mano; menú «Vista ▾» con las vistas guardadas en el servidor (/api/retenciones/vistas, el mismo servicio de XML);
 *   · buscador, filtros rápidos y «Más filtros» (estado SAT, clave de retención, impuesto, complemento, importe);
 *   · clic en un renglón: el detalle en el panel lateral (Fiscontable.panel) con su PDF;
 *   · «Descargar Excel» con las columnas que se ven (POST /api/retenciones/excel), ZIP de los XML, «Subir XML», «Pedir al SAT»;
 *   · los totales de siempre (las canceladas no suman) y «Papel de trabajo» (las rutas de antes: /{rfc}/papel y su Excel).
 * Se pide UNA vez la pestaña y el periodo (/api/retenciones/registros); buscar y filtrar pasa aquí, sin volver a pedir nada.
 * Permisos: el servidor responde 403 si la empresa no es de esta persona («Solo estas»); subir y compartir llevan data-fc-cambia
 * (en solo consulta se apagan solos, barra.js).
 * 16-dic-2026 (el dueño): «Confirmar» / «Cambiar» / «Deshacer» del impuesto deducido del tipo de pago (o que no coincide) en el
 * detalle, «Confirmar todas» por retenedor en el papel y «Confirmar las N deducidas» de lo que se ve; solo si el servidor lo
 * acepta (puede_decidir en /registros, /detalle y /papel). Rutas: POST /api/retenciones/impuesto y /api/retenciones/impuestos/confirmar.
 * 25-dic-2026 (el dueño): «Validar estado SAT» (POST /api/retenciones/validar; el avance, GET /api/retenciones/validacion).
 */
(function () {
    "use strict";
    var API = Fiscontable.API;
    var esc = Fiscontable.escapar;
    var $ = function (id) { return document.getElementById(id); };
    var Q = new URLSearchParams(location.search);

    var LADOS = [{ clave: "recibida", nombre: "Recibidas", api: "recibidas" }, { clave: "emitida", nombre: "Emitidas", api: "emitidas" }];
    var SELLOS = { estado_sat: { "Vigente": "verde", "Cancelada": "rojo", "Sin validar": "gris", "No aparece en el SAT": "ambar" } };
    var ANCHO = { estado_sat: 156, fecha_exp: 104, uuid: 130, emisor_nombre: 240, receptor_nombre: 240, desc_retenc: 230, cve_retenc: 88,
        periodo: 104, complementos: 180, impuestos_detalle: 320, cfdi_relacionados: 300, tipo_relacion: 200, emisor_rfc: 128, receptor_rfc: 128,
        emisor_regimen: 220, fecha_cancelacion: 124, estado_sat_en: 112, folio: 100, version: 72, anio: 64, mes: 60, ejercicio: 84,
        mes_ini: 84, mes_fin: 84, tipo_pago_ret: 200, receptor_nacionalidad: 120, lugar_exp: 100, no_cert_sat: 172, no_cert_emisor: 172 };
    var MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
    var CORTO = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
    var fm = new Intl.NumberFormat("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    var fn = new Intl.NumberFormat("es-MX", { maximumFractionDigits: 6 });

    var ladoUrl = (Q.get("lado") || "").toLowerCase();
    var E = {
        empresa: null, clientes: null, rfc: null, datos: null, cargado: null, filas: [], nCarga: 0, otro: null,
        lado: ladoUrl === "emitida" || ladoUrl === "emitidas" ? "emitida" : "recibida",
        ver: Q.get("ver") === "papel" ? "papel" : "lista",
        por: Q.get("por") === "periodo" ? "periodo" : "expedicion",
        busqueda: "", rapidos: {}, av: {}, tablas: {}, cats: { recibida: [], emitida: [] }, preds: { recibida: [], emitida: [] },
        vistas: [], inicial: {}, puedeCompartir: false, puedeProponer: false, enDespacho: false, catalogo: null, aplicando: false, nPapel: 0
    };

    /* ============================================================ utilidades */
    async function api(ruta, opciones) {
        var r;
        try { r = await fetch(API + ruta, Object.assign({ credentials: "include" }, opciones || {})); }
        catch (e) { throw new Error("No pudimos conectar con el servidor. Revisa tu conexión e intenta de nuevo."); }
        if (!r.ok) { var e = new Error(await Fiscontable.leerError(r)); e.estado = r.status; throw e; }
        return r;
    }
    async function apiJSON(ruta, opciones) { return (await api(ruta, opciones)).json(); }
    function enviarJSON(metodo, ruta, cuerpo) {
        return api(ruta, { method: metodo, headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
    }
    function avisar(texto) { if (Fiscontable.aviso) Fiscontable.aviso(texto); else Fiscontable.avisar(texto); }
    function listo(texto, cerca) { if (Fiscontable.listo) Fiscontable.listo(texto, cerca); else avisar(texto); }
    function nombreArchivo(resp, porDefecto) {
        var cd = resp.headers.get("Content-Disposition") || "";
        var u = cd.match(/filename\*=UTF-8''([^;]+)/i);
        if (u) { try { return decodeURIComponent(u[1]); } catch (e) { /* el otro */ } }
        var m = cd.match(/filename="?([^";]+)"?/);
        return m ? m[1] : porDefecto;
    }
    function guardarLocal(k, v) { try { localStorage.setItem("ret:" + k, JSON.stringify(v)); } catch (e) { /* nada */ } }
    function leerLocal(k) { try { return JSON.parse(localStorage.getItem("ret:" + k)); } catch (e) { return null; } }
    function dinero(v) { return fm.format(Number(v) || 0); }
    function fecha(s) { s = String(s || ""); return s.length >= 10 ? s.slice(8, 10) + "/" + s.slice(5, 7) + "/" + s.slice(0, 4) + (s.length > 10 && s.slice(11, 16) !== "00:00" ? " " + s.slice(11, 16) : "") : s; }
    function ladoApi(l) { return (l || E.lado) === "emitida" ? "emitidas" : "recibidas"; }
    function nombreLado(l) { return (l || E.lado) === "emitida" ? "Emitidas" : "Recibidas"; }
    function base() { return "/api/retenciones/" + encodeURIComponent(E.rfc); }
    // Clave con su descripción del catálogo del SAT («14 - Dividendos o utilidades distribuidas»)
    function conDesc(catalogo, clave) {
        if (clave === undefined || clave === null || clave === "") return "";
        var c = E.catalogo && E.catalogo.catalogos && E.catalogo.catalogos[catalogo];
        var d = c && c[String(clave)];
        return d ? clave + " - " + d : String(clave);
    }

    /* ============================================================ arranque */
    document.addEventListener("DOMContentLoaded", iniciar);

    async function iniciar() {
        if (!(await Fiscontable.exigirModulo("descarga_xml"))) return;
        E.P = FCPeriodoMeses.crear({ contenedor: $("periodo-ret"), alCambiar: alCambiarPeriodo, alAvisar: avisar, alcanza: periodoYaCargado });
        E.CARGA = Fiscontable.avisoCarga($("tabla-marco"), { atenuar: true, junto: $("acciones-alcance") });
        eventos();
        if (Fiscontable.ampliar) Fiscontable.ampliar({ en: ".xml-toolbar__der", quedan: [".xml-toolbar", "#filtros-activos", "#barra-seleccion", "#tabla-marco", ".xml-pie"] });
        var perfil = await Fiscontable.perfil();
        E.enDespacho = ((perfil && perfil.espacio) || {}).tipo === "despacho";
        apiJSON("/api/retenciones/catalogo").then(function (c) { E.catalogo = c; if (E.filas.length) pintarAvanzados(); }).catch(function () { E.catalogo = null; });
        await cargarVistas();
        E.empresa = await Fiscontable.empresaActiva();
        var pedida = (Q.get("rfc") || Q.get("empresa") || "").toUpperCase();
        E.rfc = pedida || (E.empresa && E.empresa.rfc) || null;
        if (Q.get("rfc") || Q.get("empresa")) Fiscontable.url({ rfc: null, empresa: null });
        E.urlPeriodo = Fiscontable.periodoDeUrl();
        E.periodoGeneral = await Fiscontable.periodoActivo();
        pintarVer();
        arrancarEmpresa();
        window.addEventListener("fiscontable:empresa", function (e) {
            E.empresa = e.detail; E.rfc = e.detail ? e.detail.rfc : null; E.clientes = null;
            arrancarEmpresa();
        });
        window.addEventListener("fiscontable:periodo", function (e) {
            E.periodoGeneral = e.detail;
            if (!E.rfc || !e.detail) return;
            E.P.poner({ anio: e.detail.slice(0, 4), meses: [e.detail.slice(5, 7)] });
            enlaces();
            cargar();
        });
    }

    function nombreEmpresa(rfc) {
        if (E.empresa && E.empresa.rfc === rfc) return E.empresa.alias || E.empresa.nombre || rfc;
        var c = (E.clientes || []).find(function (x) { return x.rfc === rfc; });
        return (c && (c.alias || c.razon_social || c.nombre)) || rfc;
    }

    function pintarEncabezado() {
        $("empresa-etiqueta").textContent = E.rfc ? "Empresa · " + E.rfc : "Empresa";
        $("empresa-titulo").textContent = E.rfc ? nombreEmpresa(E.rfc) : "Elegir empresa";
        $("btn-empresa").title = E.rfc ? "Cambiar de empresa" : "Elige de qué empresa son las retenciones";
        enlaces();
        // Llegó con ?rfc= de una empresa que no es la activa: su nombre sale de la lista de clientes (no se queda el RFC de título)
        if (E.rfc && E.clientes === null && !(E.empresa && E.empresa.rfc === E.rfc) && !E.pidiendoClientes) {
            E.pidiendoClientes = true;
            apiJSON("/api/clientes").then(function (c) { E.clientes = c || []; }).catch(function () { /* se queda el RFC */ })
                .then(function () { E.pidiendoClientes = false; if (E.clientes) $("empresa-titulo").textContent = E.rfc ? nombreEmpresa(E.rfc) : "Elegir empresa"; });
        }
    }

    function arrancarEmpresa() {
        E.datos = null; E.cargado = null; E.filas = []; E.papel = null; E.otro = null;
        E.nPapel++; $("papel").innerHTML = "";          // el papel de la empresa de antes no se queda a la vista
        E.busqueda = ""; $("buscar").value = ""; E.rapidos = {}; E.av = {};
        Object.keys(E.tablas).forEach(function (l) { E.tablas[l].limpiarSeleccion(); });
        pintarEncabezado();
        if (!E.rfc) { mostrarVacio(); return; }
        $("sin-empresa").hidden = true;
        $("contenido").hidden = false;
        var deUrl = E.urlPeriodo; E.urlPeriodo = null;
        var actual = E.P.hayEleccion() ? E.P.estado() : null;          // al cambiar de empresa se queda el periodo que veías
        E.P.poner(deUrl || actual || (E.periodoGeneral ? { anio: E.periodoGeneral.slice(0, 4), meses: [E.periodoGeneral.slice(5, 7)] } : null));
        cargar();
    }

    function mostrarVacio() {
        $("contenido").hidden = true;
        var caja = $("sin-empresa");
        caja.hidden = false;
        caja.innerHTML = '<p class="ctx-vacio__titulo">¿De qué empresa son las retenciones?</p>' +
            "<p>Elige una de tus empresas. Las retenciones llegan solas de la descarga masiva (Tipo «Retenciones») o puedes subir sus XML.</p>" +
            '<div class="ctx-vacio__acciones"><button type="button" class="xml-btn xml-btn--primario" data-elegir>Elegir empresa</button>' +
            '<a class="xml-btn" href="/clientes/">+ Registrar empresa</a></div>';
    }

    /* «Pedir al SAT» (19-nov, el dueño): Descarga masiva abre con «Retenciones e información de pagos» y el lado de la pestaña.
       «Administración de XML» abre con la misma empresa y periodo. */
    function enlaces() {
        var q = new URLSearchParams();
        if (E.rfc) q.set("rfc", E.rfc);
        q.set("tipo", "RET");
        q.set("lado", E.lado === "recibida" ? "recibidos" : "emitidos");
        $("btn-pedir").href = "/herramientas/descarga-xml/?" + q.toString();
        var x = new URLSearchParams();
        if (E.rfc) x.set("rfc", E.rfc);
        if (E.P && E.P.hayEleccion()) {
            var est = E.P.estado();
            if (E.P.porFechas()) { if (est.desde) x.set("desde", est.desde); if (est.hasta) x.set("hasta", est.hasta); }
            else { x.set("anio", est.anio); x.set("meses", est.meses.join(",")); }
        }
        $("btn-ir-xml").href = "/herramientas/xml/?" + x.toString();
    }

    /* ============================================================ empresa */
    async function pintarMenuEmpresa() {
        var menu = $("menu-empresa");
        if (E.clientes === null) {
            menu.innerHTML = '<p class="xml-otra__nota">Cargando…</p>';
            try { E.clientes = await apiJSON("/api/clientes"); } catch (e) { E.clientes = []; }
        }
        var activa = E.empresa ? E.empresa.rfc : null;
        menu.innerHTML = E.clientes.length ? '<div class="xml-otra__grupo" data-grupo>Tus empresas</div>' + E.clientes.map(function (c) {
            return '<button type="button" data-rfc="' + esc(c.rfc) + '" data-buscar="' + esc([c.alias, c.razon_social, c.rfc].filter(Boolean).join(" ")) + '"' +
                (c.rfc === E.rfc ? ' class="xml-activa"' : "") + ">" +
                esc(c.alias || c.razon_social || c.rfc) + " <span>" + esc(c.rfc) + (c.rfc === activa ? " · empresa activa" : "") + "</span></button>";
        }).join("") : '<p class="xml-otra__nota">Agrega primero tus clientes.</p>' +
            '<div class="xml-separador"></div><button type="button" data-ir="/clientes/">+ Registrar empresa</button>';
        // 15-dic-2026, el dueño: «ponle el buscador a los dos menús, como en administración»: el buscador común por nombre o RFC
        // (regla del 4-dic), con el alto fijo mientras se busca, el foco al abrir y Enter/flechas (modo menú de buscar-empresas.js)
        // (buscando sin ninguna que coincida, el título «Tus empresas» no se queda solo)
        if (window.FcBuscarEmpresas) FcBuscarEmpresas.poner(menu, { dentro: true, filas: "button[data-rfc]", alFiltrar: function (b) {
            var g = menu.querySelector("[data-grupo]"); if (g) g.hidden = b.filtrando() && !b.visibles().length;
        } });
    }
    async function elegirDelMenu(b) {
        $("menu-empresa").hidden = true;
        if (b.dataset.ir) { location.href = b.dataset.ir; return; }
        var rfc = b.dataset.rfc;
        if (!rfc || rfc === E.rfc) return;
        if (E.empresa && E.empresa.rfc === rfc) { E.rfc = rfc; arrancarEmpresa(); return; }     // «Volver a…» la activa
        try { await Fiscontable.elegirEmpresa(rfc); }                 // la barra avisa y la página se actualiza (fiscontable:empresa)
        catch (e) { avisar(e.message); }
    }

    /* ============================================================ periodo */
    function hayEleccion() { return E.P.hayEleccion(); }
    function rango() {
        if (!hayEleccion()) return { desde: "1900-01-01", hasta: "1900-01-01" };      // solo la forma (meses, años, columnas)
        var r = E.P.rango();
        return { desde: r.desde || "", hasta: r.hasta || "" };
    }
    // ¿Lo cargado (c: de la tabla o del otro lado) cubre lo elegido ahora? Entonces se afina aquí, sin volver a pedir nada.
    function cubre(c, lado) {
        var r = E.P.rango();
        return !!(c && c.hay && c.rfc === E.rfc && c.lado === lado && c.por === E.por && hayEleccion() &&
                  (!c.desde || (r.desde && r.desde >= c.desde)) && (!c.hasta || (r.hasta && r.hasta <= c.hasta)));
    }
    function periodoYaCargado() { return cubre(E.cargado, E.lado); }
    function alCambiarPeriodo() {
        Fiscontable.url(Fiscontable.periodoAUrl(E.P.estado(), E.P.porFechas()));
        enlaces();
        // (25-dic-2026, revisión) con la tabla en camino no se afina lo de antes: se quedaría sin lo que acaba de contestar el SAT y con los botones apagados
        if (periodoYaCargado() && !E.cargando) {
            E.nCarga++; pintarConteos(); pintarPestanas(); aplicar(); pintarAvanzados();
            if (E.ver === "papel") cargarPapel();
            avisarListo();
        }
        else cargar();
    }
    function textoPeriodo() { return hayEleccion() ? E.P.texto() : "ningún periodo"; }
    function periodoCorto() { var t = textoPeriodo(); return t.length > 34 ? "los meses elegidos" : t; }

    /* ¿La retención cae en lo elegido? El servidor ya trajo el rango que lo cubre; aquí se afina (meses sueltos). Por periodo de la
       retención entra si su ejercicio y MesIni–MesFin tocan lo elegido (como el servidor). */
    function mesesDe(f) {
        var fe = String(f.fecha_exp || "");
        if (E.por !== "periodo") return [fe.slice(0, 7)];
        var ej = String(f.ejercicio || "").slice(0, 4) || fe.slice(0, 4);
        // Igual que el servidor (almacen.periodo_de): un mes fuera de 1–12 se toma de la fecha de expedición
        var ini = parseInt(f.mes_ini, 10) || 0, fin = parseInt(f.mes_fin, 10) || 0;
        if (ini < 1 || ini > 12) ini = 0;
        if (fin < 1 || fin > 12 || fin < ini) fin = 0;
        if (!ini) { ini = parseInt(fe.slice(5, 7), 10) || 0; if (ini < 1 || ini > 12) ini = 1; fin = 0; }
        fin = fin || ini;
        var lista = [];
        for (var m = ini; m <= fin; m++) lista.push(ej + "-" + String(m).padStart(2, "0"));
        return lista;
    }
    function enPeriodo(f) {
        if (!hayEleccion()) return false;
        if (E.P.porFechas()) {
            var r = E.P.rango();
            if (E.por !== "periodo") { var fe = String(f.fecha_exp || "").slice(0, 10); return (!r.desde || fe >= r.desde) && (!r.hasta || fe <= r.hasta); }
            var ms = mesesDe(f), a = ms[0] + "-01", b = ms[ms.length - 1] + "-31";
            return (!r.hasta || a <= r.hasta) && (!r.desde || b >= r.desde);
        }
        var elegidos = E.P.meses() || [];
        return mesesDe(f).some(function (m) { return elegidos.indexOf(m) !== -1; });
    }

    /* Los números de los cuadros: cuántas hay por mes del lado que ves (el servidor los cuenta según «Periodo por») */
    function pintarConteos() {
        var m = {};
        ((E.datos && E.datos.meses) || []).forEach(function (x) { m[x.periodo] = x[E.lado] || 0; });
        E.P.conteos(m);
    }
    /* El número de cada pestaña es lo que esa pestaña enseña con lo elegido (lección 10; 15-dic-2026, el dueño aprobó el arreglo):
       el lado que ves se cuenta en su tabla. El otro, por fecha de expedición y meses, con las cuentas por mes del servidor (cada
       retención cae en un solo mes). Por periodo de la retención (una constancia anual toca varios meses: sumar meses contaría de
       más) o por fechas (el servidor contó el rango que se cargó, no el que se afinó después) se cuenta aquí, con la misma regla de
       la tabla, en las retenciones de ese lado: las de la última vez que se vio, si cubren lo elegido, o se piden por detrás.
       null = todavía no se sabe (no se pinta número, como en Administración de XML).
       Revisión del 15-dic-2026: (1) lo cargado solo se cuenta si cubre lo elegido: mientras llega otro año no se pinta la cuenta
       de las retenciones de antes con el periodo nuevo, y el lado que se deja no pierde su número mientras llega el otro;
       (2) si lo elegido es justo lo que se pidió (fechas iguales, o meses seguidos), la cuenta del otro lado ya vino del
       servidor con esa misma regla (`conteos`): no se pide otra vez todo ese lado solo para contarlo. */
    function cuentaLado(l) {
        var c = E.cargado;
        if (!E.datos || !c || !hayEleccion() || c.rfc !== E.rfc || c.por !== E.por) return null;
        if (c.lado === l && cubre(c, l)) return (E.datos.filas || []).filter(enPeriodo).length;
        var ms = E.P.meses();
        if (ms && E.por !== "periodo") {
            var porMes = {};
            (E.datos.meses || []).forEach(function (x) { porMes[x.periodo] = x[l] || 0; });
            return ms.reduce(function (t, p) { return t + (porMes[p] || 0); }, 0);
        }
        var r = E.P.rango();
        if (c.hay && c.lado !== l && E.datos.conteos && typeof E.datos.conteos[l] === "number" &&
            (r.desde || "") === c.desde && (r.hasta || "") === c.hasta && (E.P.porFechas() || E.P.seguidos())) return E.datos.conteos[l];
        var o = E.otro;
        if (cubre(o, l) && o.filas) return o.filas.filter(enPeriodo).length;
        pedirOtroLado(l);
        return null;
    }
    // Las retenciones del otro lado, con el mismo periodo y «Periodo por» que la tabla, solo para contar su pestaña
    function pedirOtroLado(l) {
        var c = E.cargado;
        // Solo con la tabla al día: si va a llegar otra (otro año a medio elegir, otra pestaña), se pediría un periodo que ya no es
        if (!periodoYaCargado() || c.lado === l) return;
        var o = E.otro;
        if (o && o.rfc === c.rfc && o.lado === l && o.por === c.por && o.desde === c.desde && o.hasta === c.hasta) return;   // ya se pidió (o falló)
        var pedido = { rfc: c.rfc, lado: l, por: c.por, hay: true, desde: c.desde, hasta: c.hasta, filas: null };
        E.otro = pedido;
        var q = "?rfc=" + encodeURIComponent(c.rfc) + "&lado=" + ladoApi(l) + (c.desde ? "&desde=" + c.desde : "") + (c.hasta ? "&hasta=" + c.hasta : "") +
            (c.por === "periodo" ? "&por=periodo" : "");
        apiJSON("/api/retenciones/registros" + q).then(function (d) {
            if (E.otro !== pedido) return;
            pedido.filas = d.filas || [];
            if (periodoYaCargado()) pintarPestanas();          // si la tabla va en camino (otro año, otra pestaña), ella las pinta al llegar
        }).catch(function () { /* sin número en esa pestaña; al abrirla se carga como siempre */ });
    }
    function pintarPestanas() {
        var papel = E.ver === "papel";
        $("pestanas").innerHTML = LADOS.map(function (l) {
            var n = cuentaLado(l.clave), on = !papel && l.clave === E.lado;
            return '<button type="button" role="tab" class="pestana' + (on ? " pestana--activa" : "") + '" aria-selected="' + on + '" data-lado="' + l.clave + '">' +
                l.nombre + (n === null || n === undefined ? "" : '<span class="xml-cuenta">' + n.toLocaleString("es-MX") + "</span>") + "</button>";
        }).join("") + '<button type="button" role="tab" class="pestana' + (papel ? " pestana--activa" : "") + '" aria-selected="' + papel +
            '" data-ver="papel" title="El resumen del año por mes y por quien retuvo">Papel de trabajo</button>';
        // En el papel de trabajo el lado se elige con dos fichas (no con otra barra de pestañas)
        var caja = $("papel-lado");
        caja.hidden = !papel;
        caja.innerHTML = papel ? LADOS.map(function (l) {
            var on = l.clave === E.lado;
            return '<button type="button" class="xml-chip' + (on ? " xml-chip--activo" : "") + '" aria-pressed="' + on + '" data-papel-lado="' + l.clave + '">' +
                (l.clave === "recibida" ? "Lo que le retuvieron" : "Lo que retuvo") + "</button>";
        }).join("") : "";
    }

    /* ============================================================ cargar */
    function mostrarCarga() { E.CARGA.mostrar(hayEleccion() ? "Cargando " + periodoCorto() + "…" : "Cargando…", "Sigue cargando… un periodo grande tarda un poco más."); }
    function avisarListo() {
        if (!hayEleccion()) { E.CARGA.quitar(); return; }
        E.CARGA.listo("Actualizado · " + periodoCorto() + " · " + E.filas.length.toLocaleString("es-MX") + " retención(es)");
    }
    function estado(tipo, titulo, texto, reintentar) {
        var caja = $("rt-estado");
        if (!tipo) { caja.hidden = true; caja.innerHTML = ""; return; }
        caja.hidden = false;
        if (tipo === "cargando") {
            var filas = ""; for (var i = 0; i < 8; i++) filas += '<span class="ui-skel" style="width:' + (60 + (i * 37) % 40) + '%"></span>';
            caja.innerHTML = '<div class="fct-esqueleto" aria-busy="true"><p class="xml-tenue">' + esc(titulo || "Cargando…") + "</p>" + filas + "</div>";
        } else if (tipo === "error") {
            caja.innerHTML = '<div class="ui-falla">' + Fiscontable.icono("alerta") + "<b>" + esc(titulo || "No se pudo cargar") + "</b><span>" + esc(texto || "") + "</span>" +
                (reintentar ? '<button type="button" class="ui-btn ui-btn--secundario ui-btn--32" data-reintentar>Reintentar</button>' : "") + "</div>";
            var b = caja.querySelector("[data-reintentar]"); if (b) b.addEventListener("click", reintentar);
        }
        cajaTabla();
    }
    function cajaTabla() {
        var est = !$("rt-estado").hidden;
        LADOS.forEach(function (l) { $("caja-" + l.clave).hidden = est || l.clave !== E.lado || !E.tablas[l.clave]; });
    }

    async function cargar() {
        if (!E.rfc) return;
        var lado = E.lado, rfc = E.rfc, por = E.por, hay = hayEleccion(), r = rango();
        var yo = ++E.nCarga;
        $("conteo-filas").textContent = "Cargando…";
        clearTimeout(VAL.reloj);
        E.cargando = true; pintarNotaDeducidas(); pintarValidacion();           // la cuenta del botón «Confirmar» espera a la lista nueva (lección 32)
        mostrarCarga();
        if (!E.tablas[lado] || !E.cargado || E.cargado.rfc !== rfc) estado("cargando", hay ? "Cargando las retenciones de " + periodoCorto() + "…" : "Cargando…");
        var q = "?rfc=" + encodeURIComponent(rfc) + "&lado=" + ladoApi(lado) + (r.desde ? "&desde=" + r.desde : "") + (r.hasta ? "&hasta=" + r.hasta : "") +
            (por === "periodo" ? "&por=periodo" : "");
        var d;
        try { d = await apiJSON("/api/retenciones/registros" + q); }
        catch (e) {
            if (yo !== E.nCarga) return;
            E.cargando = false;
            E.CARGA.quitar();
            $("conteo-filas").textContent = "No se pudo cargar.";
            E.datos = null; E.cargado = null; E.filas = [];
            sinAcceso(e.estado === 403);           // «Solo estas» u otra cuenta: no se ofrece lo que el servidor niega
            var titulo = e.estado === 403 ? "No tienes acceso a esta empresa" : "No se pudieron cargar las retenciones";
            // Con «Papel de trabajo» abierto la tabla está escondida: el aviso va también ahí (y no se queda el papel de antes)
            E.nPapel++; E.papel = null;
            $("papel").innerHTML = '<div class="ui-falla">' + Fiscontable.icono("alerta") + "<b>" + esc(titulo) + "</b><span>" + esc(e.message) + "</span>" +
                (e.estado === 403 ? "" : '<button type="button" class="ui-btn ui-btn--secundario ui-btn--32" data-reintentar-carga>Reintentar</button>') + "</div>";
            if (E.ver === "papel") { $("cifras").innerHTML = ""; notaEstado(0); }
            pintarPestanas(); pintarCifras(); pintarFiltrosActivos(); pintarAlcance();
            estado("error", titulo, e.message, function () { cargar(); });
            return;
        }
        if (yo !== E.nCarga || rfc !== E.rfc || lado !== E.lado) return;
        E.cargando = false;
        sinAcceso(false);
        // Al cambiar de pestaña, lo del lado que se deja sirve para contar su número sin volver a pedirlo
        var antes = E.cargado;
        if (E.datos && antes && antes.hay && antes.lado !== lado && antes.rfc === rfc && antes.por === por)
            E.otro = Object.assign({}, antes, { filas: E.datos.filas || [] });
        E.datos = d;
        E.cargado = { rfc: rfc, lado: lado, por: por, hay: hay, desde: hay ? r.desde : "", hasta: hay ? r.hasta : "" };
        Fiscontable.url(Fiscontable.periodoAUrl(E.P.estado(), E.P.porFechas()));
        estado(null);
        prepararTabla(lado, d);
        pintarVistas();
        pintarConteos();
        pintarPestanas();
        pintarRapidos();
        aplicar();
        avisarListo();
        if (E.ver === "papel") cargarPapel();
        vigilarValidacion();
    }

    /* Sin acceso a la empresa (403): sin «Subir XML», «Pedir al SAT» ni la barra de la tabla; vuelven al cargar una que sí */
    function sinAcceso(si) {
        $("btn-subir").hidden = si;
        // «Pedir al SAT» es un enlace: en solo consulta no se ofrece (allá no podría pedir nada)
        $("btn-pedir").hidden = si || !!(Fiscontable.soloConsulta && Fiscontable.soloConsulta());
        $("contenido").classList.toggle("rt-sin-acceso", si);
    }

    /* ============================================================ tabla y columnas */
    function claveVista(l) { return "vista:" + (l || E.lado); }
    function columnasLimpias(cols, l) {
        var cat = E.cats[l || E.lado], vistas = {};
        return (cols || []).map(function (c) { return typeof c === "string" ? { clave: c, ancho: 0 } : { clave: c.clave, ancho: c.ancho || 0 }; })
            .filter(function (c) { if (vistas[c.clave] || !cat.some(function (x) { return x.clave === c.clave; })) return false; vistas[c.clave] = 1; return true; });
    }
    function firma(cols) { return (cols || []).map(function (c) { return c.clave; }).join(","); }
    function vistaGuardada(id, l) { return (E.vistas || []).find(function (v) { return v.id === id && v.lado === ladoApi(l); }) || null; }
    function inicialDe(l) {
        var x = (E.inicial || {})[ladoApi(l)];
        return typeof x === "number" && vistaGuardada(x, l) ? { tipo: "guardada", id: x } : { tipo: "fiscontable" };
    }
    function selActual(l) {
        l = l || E.lado;
        var local = leerLocal(claveVista(l));
        var s = local && local.sel ? local.sel : inicialDe(l);
        if (s.tipo === "guardada" && !vistaGuardada(s.id, l)) s = { tipo: "fiscontable" };
        return s;
    }
    function columnasDeVista(s, l) {
        l = l || E.lado;
        if (s.tipo === "guardada") { var v = vistaGuardada(s.id, l); if (v) { var c = columnasLimpias(v.columnas, l); if (c.length) return c; } }
        return columnasLimpias(E.preds[l], l);
    }
    function nombreVistaActual() {
        var s = selActual();
        return s.tipo === "guardada" ? ((vistaGuardada(s.id) || {}).nombre || "Fiscontable") : "Fiscontable";
    }
    function conCambios(l) {
        l = l || E.lado;
        var t = E.tablas[l];
        if (!t) return false;
        return firma(t.columnas()) !== firma(columnasDeVista(selActual(l), l));
    }
    /* Pone en la tabla las columnas de la vista elegida (o lo acomodado sin guardar, si hay); el catálogo cambia con el periodo
       (las columnas por tipo de pago solo existen si los datos las traen) */
    function ponerColumnas(l) {
        var t = E.tablas[l]; if (!t) return;
        var local = leerLocal(claveVista(l)), s = selActual(l);
        var cols = local && local.cols && local.sel && JSON.stringify(local.sel) === JSON.stringify(s) ? columnasLimpias(local.cols, l) : [];
        if (!cols.length) cols = columnasDeVista(s, l);
        E.aplicando = true;
        t.aplicarVista({ nombre: s.tipo === "guardada" ? "v" + s.id : "fiscontable", columnas: cols });
        E.aplicando = false;
    }
    function prepararTabla(l, d) {
        var cat = E.cats[l], pred = E.preds[l];
        cat.length = 0; (d.columnas || []).forEach(function (c) { cat.push(c); });
        pred.length = 0; (d.vista_fabrica || []).forEach(function (k) { pred.push(k); });
        if (!E.tablas[l]) {
            E.tablas[l] = FCTabla.crear({
                caja: $("caja-" + l), id: "ret-" + l, catalogo: cat, predeterminadas: pred, sellos: SELLOS, anchoClave: ANCHO, claveFila: "uuid",
                claseFila: function (f) { return f._cancelada ? "fila-cancelada" : ""; },
                totalDe: function (f, k) { return f._cancelada ? 0 : f[k]; },
                alClic: function (f) { abrirDetalle(f); },
                alSeleccionar: function () { pintarSeleccion(); },
                alCambiarColumnas: function () { cambiaronColumnas(l); }
            });
            E.tablas[l].iniciarColumnas(null);
        }
        ponerColumnas(l);
        cajaTabla();
    }
    function cambiaronColumnas(l) {
        if (E.aplicando) return;
        var t = E.tablas[l];
        // «Regresar a la vista Fiscontable» del panel de columnas deja la tabla sin nombre de vista
        var sel = t.vistaActual() === "" ? { tipo: "fiscontable" } : selActual(l);
        guardarLocal(claveVista(l), { sel: sel, cols: null });          // primero la vista: conCambios() compara contra ella
        guardarLocal(claveVista(l), { sel: sel, cols: conCambios(l) ? t.columnas() : null });
        if (l === E.lado) pintarVistas();
    }
    function tabla() { return E.tablas[E.lado]; }

    /* ============================================================ filtrar */
    var RAPIDOS = [["canceladas", "Canceladas"], ["sinvalidar", "Sin validar"], ["noaparece", "No aparece en el SAT"], ["complemento", "Con complemento"],
                   ["relacionados", "Con relacionados"], ["extranjero", "Receptor extranjero"],
                   // 16-dic-2026: las que tienen un impuesto por confirmar (deducido del tipo de pago o que no coincide con él)
                   ["deducido", "Impuesto deducido"], ["nocoincide", "Impuesto que no coincide"]];
    var PRUEBA = {
        canceladas: function (f) { return !!f._cancelada; },
        sinvalidar: function (f) { return (f.estado_sat || "Sin validar") === "Sin validar"; },
        noaparece: function (f) { return f.estado_sat === "No aparece en el SAT"; },
        complemento: function (f) { return !!f.complementos; },
        relacionados: function (f) { return !!f.cfdi_relacionados; },
        extranjero: function (f) { return f.receptor_nacionalidad === "Extranjero"; },
        deducido: function (f) { return (Number(f._deducidas) || 0) > 0; },
        nocoincide: function (f) { return (Number(f._no_coincide) || 0) > 0; }
    };
    var IMPUESTOS = { isr: ["ISR", "isr_retenido"], iva: ["IVA", "iva_retenido"], ieps: ["IEPS", "ieps_retenido"] };
    function nombresConocidos() {
        var c = (E.catalogo && E.catalogo.complementos) || {};
        return Object.keys(c).map(function (k) { return c[k].nombre; });
    }
    function tieneComplemento(f, clave) {
        var lista = String(f.complementos || "").split(", ").filter(Boolean);
        if (clave === "otros") { var conocidos = nombresConocidos(); return lista.some(function (n) { return conocidos.indexOf(n) === -1; }); }
        var x = ((E.datos && E.datos.complementos) || []).find(function (c) { return c.clave === clave; });
        return !!x && lista.indexOf(x.nombre) !== -1;
    }
    var AV = {
        estado: { etiqueta: "Estado SAT", pasa: function (f, v) { return (f.estado_sat || "Sin validar") === v; } },
        clave: { etiqueta: "Clave de retención", pasa: function (f, v) { return String(f.cve_retenc || "") === v; }, texto: function (v) { return conDescClave(v); } },
        impuesto: { etiqueta: "Impuesto retenido", pasa: function (f, v) { return (Number(f[IMPUESTOS[v][1]]) || 0) > 0; }, texto: function (v) { return IMPUESTOS[v] ? IMPUESTOS[v][0] : v; } },
        complemento: { etiqueta: "Complemento", pasa: tieneComplemento, texto: function (v) { return nombreComplemento(v); } },
        min: { etiqueta: "Total retenido desde", pasa: function (f, v) { return (Number(f.monto_retenido) || 0) >= Number(v); }, texto: function (v) { return "$" + dinero(v); } },
        max: { etiqueta: "Total retenido hasta", pasa: function (f, v) { return (Number(f.monto_retenido) || 0) <= Number(v); }, texto: function (v) { return "$" + dinero(v); } }
    };
    function conDescClave(v) {
        var x = ((E.datos && E.datos.claves) || []).find(function (c) { return c.clave === v; });
        return x && x.descripcion ? v + " - " + x.descripcion : conDesc("cve_retenc", v);
    }
    function nombreComplemento(v) {
        var x = ((E.datos && E.datos.complementos) || []).find(function (c) { return c.clave === v; });
        return x ? x.nombre : v === "otros" ? "Otros complementos" : v;
    }
    function textoBusqueda(f) {
        if (f._q === undefined) {
            f._q = [f.uuid, f.folio, f.emisor_rfc, f.emisor_nombre, f.receptor_rfc, f.receptor_nombre, f.receptor_num_reg_id, f.cve_retenc,
                    f.desc_retenc, f.complementos, f.periodo].filter(Boolean).join(" ").toLowerCase();
        }
        return f._q;
    }
    function filtrosActivos() {
        return Object.keys(E.rapidos).filter(function (k) { return E.rapidos[k]; }).length +
            Object.keys(E.av).filter(function (k) { return E.av[k] !== "" && E.av[k] !== undefined && E.av[k] !== null; }).length;
    }
    function filasPeriodo() { return E.datos && E.cargado && E.cargado.lado === E.lado ? (E.datos.filas || []).filter(enPeriodo) : []; }
    function aplicar() {
        var filas = filasPeriodo(), q = E.busqueda.trim().toLowerCase(), partes = q ? q.split(/\s+/) : [];
        var rap = Object.keys(E.rapidos).filter(function (k) { return E.rapidos[k]; });
        var av = Object.keys(E.av).filter(function (k) { return E.av[k] !== "" && E.av[k] !== undefined && E.av[k] !== null; });
        E.filas = filas.filter(function (f) {
            for (var i = 0; i < rap.length; i++) if (!PRUEBA[rap[i]](f)) return false;
            for (var j = 0; j < av.length; j++) if (!AV[av[j]].pasa(f, E.av[av[j]])) return false;
            if (partes.length) { var t = textoBusqueda(f); for (var k = 0; k < partes.length; k++) if (t.indexOf(partes[k]) === -1) return false; }
            return true;
        });
        var t = tabla();
        if (t) {
            t.ponerFilas(E.filas);
            var vacio = $("caja-" + E.lado).querySelector(".xml-vacio");
            if (vacio) vacio.textContent = mensajeVacio(filas.length);
        }
        $("conteo-filas").textContent = E.filas.length.toLocaleString("es-MX") + " retención(es)";
        pintarCifras();
        pintarFiltrosActivos();
        pintarAlcance();
        pintarSeleccion();
    }
    function mensajeVacio(delPeriodo) {
        if (!hayEleccion()) return "Elige un año y al menos un mes (o un rango de fechas) para ver las retenciones.";
        if (delPeriodo) return "No hay retenciones con estos filtros.";
        var anio = E.P.estado().anio, con = [];
        if (anio && !E.P.porFechas()) {
            ((E.datos && E.datos.meses) || []).forEach(function (x) { if (x.periodo.slice(0, 4) === anio && x[E.lado]) con.push(x.periodo.slice(5, 7)); });
            con.sort();
        }
        return "No hay retenciones " + nombreLado().toLowerCase() + " en " + textoPeriodo() + "." +
            (con.length ? " En " + anio + " sí hay en: " + con.map(function (m) { return CORTO[+m - 1]; }).join(", ") + "." : "") +
            " Pídelas al SAT (Descarga masiva, Tipo «Retenciones») o sube sus XML.";
    }

    function pintarRapidos() {
        $("rapidos").innerHTML = RAPIDOS.map(function (r) {
            return '<button type="button" class="xml-chip' + (E.rapidos[r[0]] ? " xml-chip--activo" : "") + '" data-rapido="' + r[0] + '" aria-pressed="' + !!E.rapidos[r[0]] + '">' + r[1] + "</button>";
        }).join("");
        var n = filtrosActivos();
        $("cuenta-filtros").hidden = !n;
        $("cuenta-filtros").textContent = n;
        $("btn-filtros").classList.toggle("xml-btn--activo", n > 0);
        $("quitar-filtros").disabled = !n && E.por === "expedicion";
        pintarAvanzados();
    }
    function opcion(valor, texto, actual) { return '<option value="' + esc(valor) + '"' + (actual === valor ? " selected" : "") + ">" + esc(texto) + "</option>"; }
    function pintarAvanzados() {
        var d = E.datos || {}, filas = filasPeriodo(), h = [];
        h.push('<label>Periodo por<select data-por>' + opcion("expedicion", "Fecha de expedición", E.por) + opcion("periodo", "Periodo de la retención", E.por) + "</select></label>");
        var estados = {}; filas.forEach(function (f) { estados[f.estado_sat || "Sin validar"] = 1; });
        h.push('<label>Estado SAT<select data-av="estado"><option value="">Todos</option>' +
            ["Vigente", "Cancelada", "Sin validar", "No aparece en el SAT"].filter(function (v) { return estados[v] || E.av.estado === v; })
                .map(function (v) { return opcion(v, v, E.av.estado); }).join("") + "</select></label>");
        // Clave y complemento: cuántas hay en lo que enseña la tabla con el periodo elegido (lección 10; 15-dic-2026, el dueño). Se
        // cuentan aquí con la misma regla del filtro: si se afinan los meses o las fechas sin volver a cargar, la lista del
        // servidor sigue siendo la de todo lo cargado. Como «Estado SAT», solo las que hay (o la elegida, aunque quede en 0).
        h.push('<label>Clave de retención<select data-av="clave"><option value="">Todas</option>' + opcionesContadas(d.claves, "clave", filas, function (c) {
            return c.descripcion ? c.clave + " - " + c.descripcion : conDescClave(c.clave);
        }) + "</select></label>");
        h.push('<label>Impuesto retenido<select data-av="impuesto"><option value="">Todos</option>' + Object.keys(IMPUESTOS).map(function (k) {
            return opcion(k, IMPUESTOS[k][0], E.av.impuesto);
        }).join("") + "</select></label>");
        h.push('<label>Complemento<select data-av="complemento"><option value="">Todos</option>' + opcionesContadas(d.complementos, "complemento", filas, function (c) {
            return c.nombre || nombreComplemento(c.clave);
        }) + "</select></label>");
        h.push('<label>Total retenido desde<input type="number" step="0.01" data-av="min" placeholder="0.00" value="' + esc(E.av.min || "") + '"></label>');
        h.push('<label>hasta<input type="number" step="0.01" data-av="max" placeholder="sin tope" value="' + esc(E.av.max || "") + '"></label>');
        $("avanzados").innerHTML = h.join("");
    }
    function opcionesContadas(lista, k, filas, nombre) {
        var elegido = E.av[k], vistas = Object.create(null);          // sin los nombres propios de un objeto («constructor»)
        var todas = (lista || []).filter(function (c) { return c.clave !== ""; });          // sin clave: su valor vacío sería otro «Todas»
        if (elegido && !todas.some(function (c) { return c.clave === elegido; })) todas.push({ clave: elegido });
        return todas.map(function (c) {
            if (vistas[c.clave]) return "";
            vistas[c.clave] = 1;
            var n = filas.filter(function (f) { return AV[k].pasa(f, c.clave); }).length;
            return n || c.clave === elegido ? opcion(c.clave, nombre(c) + " (" + n.toLocaleString("es-MX") + ")", elegido) : "";
        }).join("");
    }
    function pintarFiltrosActivos() {
        var chips = [];
        RAPIDOS.forEach(function (r) { if (E.rapidos[r[0]]) chips.push(["r:" + r[0], r[1]]); });
        Object.keys(E.av).forEach(function (k) {
            var v = E.av[k]; if (v === "" || v === undefined || v === null) return;
            chips.push(["a:" + k, AV[k].etiqueta + ": " + (AV[k].texto ? AV[k].texto(v) : v)]);
        });
        if (E.por === "periodo") chips.push(["p:por", "Periodo por: periodo de la retención"]);
        var caja = $("filtros-activos");
        caja.hidden = !chips.length;
        caja.innerHTML = chips.map(function (c) {
            return '<span class="ui-chip">' + esc(c[1]) + '<button type="button" data-quitar-filtro="' + esc(c[0]) + '" aria-label="Quitar filtro ' + esc(c[1]) + '">×</button></span>';
        }).join("") + (chips.length > 1 ? '<button type="button" class="xml-enlace" data-quitar-filtro="*">Quitar todos</button>' : "");
    }
    function quitarFiltro(k) {
        if (k === "*") { E.rapidos = {}; E.av = {}; if (E.por !== "expedicion") { cambiarPor("expedicion"); pintarRapidos(); return; } }
        else if (k === "p:por") { cambiarPor("expedicion"); pintarRapidos(); return; }
        else if (k.slice(0, 2) === "r:") delete E.rapidos[k.slice(2)];
        else delete E.av[k.slice(2)];
        pintarRapidos(); aplicar();
    }
    function cambiarPor(por) {
        if (E.por === por) return;
        E.por = por;
        Fiscontable.url({ por: por === "periodo" ? "periodo" : null });
        cargar();
    }

    /* ============================================================ totales */
    function cifra(t, v, clase) { return '<div class="rt-cifra' + (clase ? " " + clase : "") + '"><small>' + t + "</small><b>" + v + "</b></div>"; }
    function pintarCifras() {
        pintarNotaDeducidas();
        if (E.ver === "papel") return;
        if (!E.datos || !hayEleccion()) { $("cifras").innerHTML = ""; notaEstado(0); return; }
        var t = { cantidad: 0, canceladas: 0, sin_validar: 0, no_aparecen: 0, monto_operacion: 0, isr_retenido: 0, iva_retenido: 0, ieps_retenido: 0, monto_retenido: 0 };
        E.filas.forEach(function (f) {
            if (f._cancelada) { t.canceladas++; return; }
            t.cantidad++;
            if (f.estado_sat === "No aparece en el SAT") t.no_aparecen++;          // ya se validó: el SAT no la tiene
            else if (f.estado_sat !== "Vigente") t.sin_validar++;
            ["monto_operacion", "isr_retenido", "iva_retenido", "ieps_retenido", "monto_retenido"].forEach(function (k) { t[k] += Number(f[k]) || 0; });
        });
        // 23-nov-2026 (auditoría descarga_xml-6): las canceladas ante el SAT no suman; se ven tachadas
        $("cifras").innerHTML = cifra("Comprobantes", t.cantidad.toLocaleString("es-MX")) + cifra("Monto de operación", "$" + dinero(t.monto_operacion)) +
            cifra("ISR retenido", "$" + dinero(t.isr_retenido)) + cifra("IVA retenido", "$" + dinero(t.iva_retenido)) +
            (t.ieps_retenido ? cifra("IEPS retenido", "$" + dinero(t.ieps_retenido)) : "") +
            cifra("Total retenido", "$" + dinero(t.monto_retenido), "rt-cifra--total") +
            (t.canceladas ? cifra("Canceladas (no suman)", t.canceladas.toLocaleString("es-MX"), "rt-cifra--tenue") : "");
        notaEstado(t.sin_validar, t.no_aparecen);
    }
    /* 16-dic-2026: cuántas de las que se ven traen un impuesto deducido del tipo de pago (o que no coincide con él) sin confirmar
       (la misma regla que el filtro «Impuesto deducido»: lección 10) y «Confirmar las N» (solo confirma; con la cuenta que se ve:
       si ya no son esas, el servidor no hace nada). Solo a quien el servidor se lo acepta (puede_decidir). */
    function pendientesQueSeVen() { return E.filas.filter(function (f) { return (Number(f._deducidas) || 0) > 0; }); }
    function pintarNotaDeducidas() {
        var p = $("nota-deducidas"), b = $("btn-confirmar-deducidas");
        var lista = E.ver === "papel" || !E.datos || !hayEleccion() ? [] : pendientesQueSeVen();
        var noc = E.ver === "papel" || !E.datos || !hayEleccion() ? 0 : E.filas.filter(function (f) { return (Number(f._no_coincide) || 0) > 0; }).length;
        p.hidden = !lista.length && !noc;
        $("nota-deducidas-texto").textContent = (lista.length ? lista.length.toLocaleString("es-MX") + " retención(es) con un impuesto deducido del tipo de pago" : "") +
            (lista.length && noc ? " y " + noc.toLocaleString("es-MX") + " con uno que no coincide con su tipo de pago" : "") +
            (!lista.length && noc ? noc.toLocaleString("es-MX") + " retención(es) con un impuesto que no coincide con su tipo de pago" : "") +
            (lista.length || noc ? (E.datos && E.datos.puede_decidir ? ". Ábrelas para confirmar o cambiar el impuesto." : ". Ábrelas para ver cuál es.") : "");
        b.hidden = !lista.length || !(E.datos && E.datos.puede_decidir);
        b.textContent = lista.length === 1 ? "Confirmar la deducida" : "Confirmar las " + lista.length.toLocaleString("es-MX") + " deducidas";
        b.dataset.n = String(lista.length);
        b.disabled = !!E.cargando || !!E.confirmando;
    }
    async function confirmarQueSeVen() {
        var b = $("btn-confirmar-deducidas");
        if (b.disabled || !E.rfc) return;
        var lista = pendientesQueSeVen(), n = lista.length, rfc = E.rfc, lado = E.lado;
        if (!n || String(n) !== b.dataset.n) return;
        var ok = await Fiscontable.confirmar({ titulo: n === 1 ? "¿Confirmar el impuesto deducido de 1 retención?" : "¿Confirmar el impuesto deducido de " + n.toLocaleString("es-MX") + " retenciones?",
            texto: "Se queda el impuesto que se dedujo de su tipo de pago y la marca se quita de la tabla, el Excel y el papel de trabajo (el PDF sigue diciendo lo del XML). " +
                "Nada se manda al SAT. Puedes deshacerlo en el detalle de cada una.", si: n === 1 ? "Confirmar" : "Confirmar las " + n.toLocaleString("es-MX") });
        if (!ok || rfc !== E.rfc || lado !== E.lado || E.cargando) return;
        // La cuenta viaja con la acción: si entre tanto cambió lo que se ve, no se confirma otra cosa
        if (pendientesQueSeVen().length !== n) { avisar("Lo que ves cambió mientras confirmabas: revisa la cuenta y vuelve a intentar."); return; }
        E.confirmando = true; pintarNotaDeducidas();
        try {
            var r = await (await enviarJSON("POST", "/api/retenciones/impuestos/confirmar",
                { rfc: rfc, lado: ladoApi(lado), uuids: lista.map(function (f) { return f.uuid; }), esperadas: n })).json();
            listo("Listo: " + (r.retenciones === 1 ? "1 retención confirmada." : (r.retenciones || n).toLocaleString("es-MX") + " retenciones confirmadas."));
        } catch (e) { avisar(e.message); }
        finally { E.confirmando = false; pintarNotaDeducidas(); }          // si entre tanto se cambió de empresa, el botón no se queda apagado
        trasDecidir(rfc);
    }
    /* ============================================================ validar ante el SAT
       25-dic-2026 (el dueño: «no me aparece validar, el botón para hacerlo»). El estado lo trae la lista del SAT (23-nov-2026): la pide la
       madrugada o, ya, este botón, para lo que se ve o lo marcado. El SAT tarda de minutos a horas: la nota dice a qué hora se pidió (el
       servidor lo recuerda: al recargar sigue ahí) y, al llegar, la tabla se vuelve a pedir sola. */
    var VAL = { reloj: null, n: 0, sin: 0, noap: 0, pidiendo: false };
    /* El SAT contestó y aun así quedaron sin validar (29-dic-2026): se dice, no se queda callado */
    function noDijo(u) { return u && u.estado === "completado" && u.resumen ? Math.max(u.resumen.sin_validar || 0, u.resumen.sin_entender || 0) : 0; }
    function validacion() { return (E.datos && E.datos.validacion) || { pendientes: [], ultima: null, sin_efirma: false }; }
    function enFechas(f, p) { var d = String(f.fecha_exp || "").slice(0, 10); return d >= p.desde && d <= p.hasta; }
    // Lo que validaría el botón: lo marcado o lo que se ve, sin las canceladas (en el SAT no se «descancelan»)
    function porValidar() {
        var u = new Set(uuidsParaAcciones());
        return ((E.datos && E.datos.filas) || []).filter(function (f) { return u.has(f.uuid) && !f._cancelada; });
    }
    function cuando(iso) {
        var d = new Date(iso), h = d.getHours() + ":" + String(d.getMinutes()).padStart(2, "0");
        return (d.toDateString() === new Date().toDateString() ? "" : "el " + String(d.getDate()).padStart(2, "0") + "/" + String(d.getMonth() + 1).padStart(2, "0") + " ") + "a las " + h;
    }
    function notaEstado(sin, noap) { VAL.sin = sin || 0; VAL.noap = noap || 0; pintarValidacion(); }
    function pintarValidacion() {
        var p = $("nota-estado"), b = $("btn-validar"), v = validacion(), papel = E.ver === "papel", c = E.cargado;
        var hay = !!E.datos && hayEleccion() && !!c && c.rfc === E.rfc && c.lado === E.lado;          // lo cargado es de lo que se ve
        var puede = !!(E.datos && E.datos.puede_decidir), toca = hay ? porValidar() : [];
        // El botón: solo a quien el servidor se lo acepta; apagado si no hay nada que validar o si lo que se ve ya va en camino
        b.hidden = E.datos ? !puede : $("contenido").classList.contains("rt-sin-acceso") || !!(Fiscontable.soloConsulta && Fiscontable.soloConsulta());
        var enCamino = !papel && toca.length && v.pendientes.some(function (x) { return !x.repite_en && toca.every(function (f) { return enFechas(f, x); }); });
        b.disabled = !hay || !!E.cargando || VAL.pidiendo || !!enCamino || (papel ? !(E.papel && (E.papel.periodos || []).length) : !toca.length);
        b.title = enCamino ? "Ya se lo pedimos al SAT" : "Consulta en el SAT si están vigentes o canceladas";
        if (E.cargando && E.datos && !hay) return;          // va en camino la otra pestaña: la nota cambia al llegar, junto con la tabla
        // La nota: lo pedido que toca algo de lo que se ve; si no salió, por qué; y lo que falta validar
        var anio = Number(anioPapel());          // las del año del papel se expiden ese año o el siguiente (las constancias anuales)
        var deAqui = function (x) { return papel ? x.hasta >= anio + "-01-01" && x.desde <= (anio + 1) + "-12-31" : E.filas.some(function (f) { return !f._cancelada && enFechas(f, x); }); };
        var va = hay && v.pendientes.filter(deAqui)[0], u = hay && !va && v.ultima && (v.ultima.estado !== "completado" || noDijo(v.ultima)) && v.ultima.estado !== "cancelado" && deAqui(v.ultima) ? v.ultima : null;
        var n = hay ? VAL.sin : 0, m = hay ? VAL.noap : 0, partes = [];
        if (va && va.repite_en) partes.push(esc("El SAT no contestó " + cuando(va.pedida_en) + ". Se lo volvemos a pedir solos " + cuando(va.repite_en) + "."));
        else if (va) partes.push(esc("Se lo pedimos al SAT " + cuando(va.pedida_en) + ". Puede tardar; aquí se actualiza solo."));
        else {
            if (u) partes.push(esc(noDijo(u) ? "El SAT contestó " + cuando(u.pedida_en) + ", pero su lista no dice si " + (noDijo(u) === 1 ? "una está vigente o cancelada." : noDijo(u).toLocaleString("es-MX") + " están vigentes o canceladas.")
                : u.estado === "sin_datos" ? "Se lo pedimos al SAT " + cuando(u.pedida_en) + " y no encontró retenciones de esas fechas."
                : "Se lo pedimos al SAT " + cuando(u.pedida_en) + " y no salió: " + String(u.mensaje || "el SAT no contestó").replace(/[.\s]*$/, "") + "."));
            if (n) partes.push(n.toLocaleString("es-MX") + " sin validar ante el SAT." + (v.sin_efirma
                ? !puede ? " Falta guardar su e.firma." : ' Para validar' + (n === 1 ? "la" : "las") + ', <a href="/clientes/?editar=' + encodeURIComponent(E.rfc || "") + '&ficha=accesos">guarda su e.firma</a>.'
                : u ? "" : n === 1 ? " Se valida sola de madrugada." : " Se validan solas de madrugada."));
        }
        if (m) partes.push(m.toLocaleString("es-MX") + (m === 1 ? " no aparece en el SAT." : " no aparecen en el SAT."));
        p.hidden = !partes.length;
        p.classList.toggle("rt-nota--sat", !!va);
        var html = (va ? '<span class="xml-giro" aria-hidden="true"></span>' : "") + "<span>" + partes.join(" ") + "</span>";
        if (p.dataset.html !== html) { p.dataset.html = html; p.innerHTML = html; }          // solo si cambió: no reinicia el giro ni quita el foco
    }
    async function pedirValidacion() {
        var b = $("btn-validar");
        if (b.disabled || !E.rfc || !E.datos) return;
        var rfc = E.rfc, lado = E.lado, cuerpo = { rfc: rfc, lado: ladoApi(lado) };
        if (E.ver === "papel") { cuerpo.anio = String(anioPapel()); cuerpo.por = "periodo"; }
        else cuerpo.uuids = porValidar().map(function (f) { return f.uuid; });
        VAL.pidiendo = true; pintarValidacion();
        try {
            var r = await (await enviarJSON("POST", "/api/retenciones/validar", cuerpo)).json();
            if (rfc !== E.rfc || lado !== E.lado || !E.datos) return;
            E.datos.validacion = r.validacion;
            if (r.estado === "al_dia") listo("Ya están al día: se acaban de validar.");
            else listo("Se lo pedimos al SAT. Puede tardar.");
            vigilarValidacion();
        } catch (e) { avisar(e.message); }
        finally { VAL.pidiendo = false; pintarValidacion(); }
    }
    /* Pregunta al servidor mientras haya algo pedido: seguido al principio, con calma después. Con la pestaña de fondo no pregunta; al
       volver, sí. Una falla se reintenta sin decir nada. */
    function vigilarValidacion() {
        clearTimeout(VAL.reloj);
        var pend = validacion().pendientes;
        if (!E.rfc || !pend.length || document.hidden) return;
        var min = (Date.now() - new Date(pend[0].pedida_en).getTime()) / 60000;
        VAL.reloj = setTimeout(preguntarValidacion, min < 10 ? 15000 : min < 60 ? 60000 : 180000);
    }
    async function preguntarValidacion() {
        clearTimeout(VAL.reloj);
        var rfc = E.rfc, lado = E.lado, yo = ++VAL.n, antes = validacion().pendientes, v;
        if (!rfc || !antes.length || document.hidden) return;
        try { v = await apiJSON("/api/retenciones/validacion?rfc=" + encodeURIComponent(rfc) + "&lado=" + ladoApi(lado)); }
        catch (e) { if (yo === VAL.n) vigilarValidacion(); return; }
        // Otra empresa, otra pestaña o la tabla en camino: lo que llegue con ella ya trae su estado
        if (yo !== VAL.n || rfc !== E.rfc || lado !== E.lado || !E.datos || E.cargando) return;
        E.datos.validacion = v;
        var siguen = v.pendientes.map(function (x) { return x.id; });
        var termino = antes.filter(function (x) { return siguen.indexOf(x.id) === -1; });
        if (!termino.length) { pintarValidacion(); vigilarValidacion(); return; }
        var u = v.ultima, r = u && u.estado === "completado" && termino.some(function (x) { return x.id === u.id || x.de === u.id; }) && !v.pendientes.some(function (x) { return x.de === u.id; }) && u.resumen;
        if (r) {
            var dice = [[r.vigentes, "vigente", "vigentes"], [r.canceladas, "cancelada", "canceladas"], [r.no_aparecen, "no aparece", "no aparecen"],
                         [r.sin_validar, "sigue sin validar", "siguen sin validar"]]
                .filter(function (x) { return x[0]; }).map(function (x) { return x[0].toLocaleString("es-MX") + " " + (x[0] === 1 ? x[1] : x[2]); }).join(", ");
            listo("El SAT contestó" + (dice ? ": " + dice : "") + ".");
        }
        trasDecidir(rfc);          // la tabla (y el papel de trabajo), ya con su estado; al llegar se sigue preguntando si queda algo
    }

    /* ============================================================ selección y alcance */
    function uuidsParaAcciones() {
        var t = tabla();
        if (t && t.seleccion.size) return Array.from(t.seleccion);
        return E.filas.map(function (f) { return f.uuid; });
    }
    function pintarAlcance() {
        var t = tabla(), sel = t ? t.seleccion.size : 0, n = uuidsParaAcciones().length;
        var papel = E.ver === "papel";
        pintarValidacion();
        $("acciones-alcance").textContent = papel ? "Papel de trabajo de " + anioPapel() + "." : !n ? "No hay retenciones en la tabla."
            : sel ? (n === 1 ? "Sobre la seleccionada." : "Sobre las " + n.toLocaleString("es-MX") + " seleccionadas.")
            : (n === 1 ? "Sobre la retención que ves." : "Sobre las " + n.toLocaleString("es-MX") + " retenciones que ves.");
        $("btn-zip").disabled = papel || !n;
        $("btn-zip").hidden = papel;
        $("btn-excel").disabled = papel ? !(E.papel && E.papel.periodos && E.papel.periodos.length) : !E.datos || !hayEleccion();
        $("btn-excel").title = papel ? "El papel de trabajo de " + anioPapel() + " con sus tablas (por mes, por " + (E.lado === "recibida" ? "retenedor" : "receptor") + " y canceladas)"
            : "Como ves la tabla: la vista «" + nombreVistaActual() + "» y tus filtros (o lo marcado con la casilla)";
    }
    function pintarSeleccion() {
        var t = tabla(), n = t ? t.seleccion.size : 0;
        $("barra-seleccion").hidden = n === 0 || E.ver === "papel";
        var ocultas = 0;
        if (n) { var vistas = new Set(E.filas.map(function (f) { return f.uuid; })); t.seleccion.forEach(function (u) { if (!vistas.has(u)) ocultas++; }); }
        $("texto-seleccion").textContent = n + (n === 1 ? " retención seleccionada" : " retenciones seleccionadas") +
            (ocultas ? " · " + ocultas + (ocultas === 1 ? " no se ve" : " no se ven") + " con estos filtros" : "");
        pintarAlcance();
    }

    /* ============================================================ vistas guardadas («Vista ▾», como Administración de XML) */
    async function cargarVistas() {
        try {
            var d = await apiJSON("/api/retenciones/vistas?con_estado=1");
            E.vistas = d.vistas || []; E.inicial = d.inicial || {}; E.puedeCompartir = !!d.puede_compartir; E.puedeProponer = !!d.puede_proponer;
        } catch (e) { E.vistas = []; E.inicial = {}; E.puedeCompartir = false; E.puedeProponer = false; }
    }
    function pintarVistas() {
        var s = selActual(), cambios = conCambios(), v = s.tipo === "guardada" ? vistaGuardada(s.id) : null, la = ladoApi();
        $("nombre-vista").textContent = nombreVistaActual();
        $("vista-sin-guardar").hidden = !cambios;
        $("btn-vistas").title = "Vista: " + nombreVistaActual() + (cambios ? " · tiene cambios sin guardar" : "") + ". Fiscontable o tus vistas guardadas";
        function item(accion, valor, texto, clase, titulo) {
            return '<button type="button" role="menuitem" data-accion="' + accion + '" data-valor="' + esc(String(valor)) + '"' + (clase ? ' class="' + clase + '"' : "") +
                (titulo ? ' title="' + esc(titulo) + '"' : "") + ">" + texto + "</button>";
        }
        var activa = function (t, id) { return s.tipo === t && (t !== "guardada" || s.id === id) ? "xml-activa" : ""; };
        var h = [];
        if (cambios) {
            h.push('<p class="xml-menu__titulo">Cambios sin guardar</p>');
            if (v && v.puede_cambiar) h.push(item("guardar", v.id, "Guardar cambios en «" + esc(v.nombre) + "»", "xml-menu__principal"));
            h.push(item("nueva", "", "Guardar como vista nueva…", v && v.puede_cambiar ? "" : "xml-menu__principal"));
            h.push(item("deshacer", "", "Deshacer mis cambios"));
            h.push('<div class="xml-separador"></div>');
        }
        h.push(item("base", "fiscontable", "Fiscontable", activa("fiscontable"), "Nuestro diseño: las columnas con datos de esta pestaña"));
        var mias = E.vistas.filter(function (x) { return x.lado === la && (!x.compartida || !E.enDespacho); });
        var desp = E.enDespacho ? E.vistas.filter(function (x) { return x.lado === la && x.compartida; }) : [];
        if (mias.length) {
            h.push('<p class="xml-menu__titulo">Mis vistas</p>');
            mias.forEach(function (x) { h.push(item("vista", x.id, esc(x.nombre) + (E.inicial[la] === x.id ? " ★" : ""), activa("guardada", x.id))); });
        }
        if (desp.length) {
            h.push('<p class="xml-menu__titulo">Del despacho</p>');
            desp.forEach(function (x) { h.push(item("vista", x.id, esc(x.nombre) + (E.inicial[la] === x.id ? " ★" : ""), activa("guardada", x.id))); });
        }
        h.push('<div class="xml-separador"></div>');
        if (!cambios) h.push(item("nueva", "", "Guardar como vista nueva…"));
        if (v && v.puede_cambiar) h.push(item("renombrar", v.id, "Cambiar nombre…"));
        var actual = s.tipo === "guardada" ? s.id : "fiscontable";
        if ((E.inicial[la] || "fiscontable") !== actual) h.push(item("inicial", actual, "Abrir siempre con esta vista ★"));
        // Compartir pide escritura en el servidor: en solo consulta no se ofrece
        if (v && E.puedeCompartir && E.enDespacho && (v.mia || v.compartida) && !Fiscontable.soloConsulta()) h.push(item("compartir", v.id, v.compartida ? "Dejar de compartir con el despacho" : "Compartir con el despacho"));
        if (v && v.mia && !v.compartida && E.puedeProponer && E.enDespacho) {
            h.push(v.propuesta === "pendiente" ? '<p class="xml-menu__nota" role="note">Propuesta al despacho: falta que el titular la apruebe.</p>'
                : item("proponer", v.id, "Proponer al despacho…", "", "Le llega al titular en su campana; si la aprueba, la ve todo el despacho"));
        }
        if (v && v.puede_cambiar) h.push(item("borrar", v.id, "Borrar «" + esc(v.nombre) + "»", "xml-peligro"));
        $("menu-vistas").innerHTML = h.join("");
        pintarAlcance();
    }
    function elegirVista(s) {
        guardarLocal(claveVista(), { sel: s, cols: null });
        ponerColumnas(E.lado);
        pintarVistas();
    }
    async function guardarVista(cuerpo) {
        try {
            var r = await (await enviarJSON("PUT", "/api/retenciones/vistas", Object.assign({ lado: ladoApi(), columnas: tabla().columnas() }, cuerpo))).json();
            await cargarVistas();
            guardarLocal(claveVista(), { sel: { tipo: "guardada", id: r.vista.id }, cols: null });
            ponerColumnas(E.lado);
            pintarVistas();
            listo("Vista «" + r.vista.nombre + "» guardada" + (r.vista.compartida ? " y compartida con el despacho." : "."), $("btn-vistas"));
            return true;
        } catch (e) { avisar(e.message); return false; }
    }
    var RESERVADOS = { "fiscontable": 1, "formato 2": 1, "formato2": 1, "vista de fábrica": 1, "vista de fabrica": 1 };
    function mismoNombre(a, b) { return String(a || "").replace(/\s+/g, " ").trim().toLowerCase() === String(b || "").replace(/\s+/g, " ").trim().toLowerCase(); }
    function preguntarNombreVista(o) {
        o = o || {};
        var dlg = $("dlg-vista"), renombrar = !!o.vista;
        $("dlg-vista-titulo").textContent = renombrar ? "Cambiar nombre" : "Guardar como vista nueva";
        $("vista-dlg-ok").textContent = renombrar ? "Cambiar nombre" : "Guardar vista";
        $("vista-nombre").value = o.nombre || "";
        $("vista-error").textContent = "";
        $("vista-compartir-caja").hidden = renombrar || !(E.puedeCompartir && E.enDespacho) || !!Fiscontable.soloConsulta();
        $("vista-compartir").checked = false;
        $("dlg-vista-sub").textContent = renombrar ? "Solo cambia el nombre de «" + o.vista.nombre + "»; sus columnas guardadas quedan igual."
            : "Con las columnas que ves ahora, en su orden (" + tabla().columnas().length + "), para " + nombreLado() + ". «Fiscontable» no cambia.";
        function error(texto) { $("vista-error").textContent = texto; $("vista-nombre").focus(); }
        return new Promise(function (resolver) {
            var hecho = false;
            function terminar(valor) { if (hecho) return; hecho = true; dlg.removeEventListener("click", clic); dlg.removeEventListener("close", cerro); if (dlg.open) dlg.close(); resolver(valor); }
            function clic(e) {
                var b = e.target.closest("[data-vista-dlg]"); if (!b) return;
                if (b.dataset.vistaDlg !== "ok") return terminar(null);
                var n = $("vista-nombre").value.replace(/\s+/g, " ").trim().slice(0, 60);
                if (!n) return error("Escribe el nombre de la vista.");
                if (RESERVADOS[n.toLowerCase()]) return error("«" + n + "» es el nombre de la vista de base; elige otro.");
                var otra = (E.vistas || []).find(function (x) { return x.lado === ladoApi() && mismoNombre(x.nombre, n) && (!renombrar || x.id !== o.vista.id); });
                var compartida = !$("vista-compartir-caja").hidden && $("vista-compartir").checked;
                if (otra && renombrar) return error("Ya hay una vista «" + otra.nombre + "» en esta pestaña; elige otro nombre.");
                if (otra && !otra.puede_cambiar) return error("«" + otra.nombre + "» es una vista del despacho y solo el titular la cambia; elige otro nombre.");
                terminar({ nombre: n, compartida: compartida, reemplazar: otra || null });
            }
            function cerro() { terminar(null); }
            dlg.addEventListener("click", clic);
            dlg.addEventListener("close", cerro);
            $("vista-nombre").onkeydown = function (e) { if (e.key === "Enter") { e.preventDefault(); dlg.querySelector('[data-vista-dlg="ok"]').click(); } };
            dlg.showModal();
            setTimeout(function () { $("vista-nombre").focus(); }, 30);
        });
    }
    async function guardarComoNueva(nombre) {
        await cargarVistas();
        var r = await preguntarNombreVista({ nombre: nombre });
        if (!r) return;
        if (r.reemplazar) {
            var x = r.reemplazar;
            var si = await Fiscontable.confirmar({ titulo: "¿La reemplazo?", si: "Reemplazar", no: "Elegir otro nombre",
                texto: (x.compartida ? "Ya hay una vista del despacho «" : "Ya tienes una vista «") + x.nombre + "» en esta pestaña. Sus columnas cambian por las que ves ahora (" +
                    tabla().columnas().length + ")" + (x.compartida ? " y así la verán todos en el despacho." : ".") });
            if (!si) return guardarComoNueva(r.nombre);
            return guardarVista({ id: x.id, nombre: x.nombre, compartida: r.compartida ? true : null });
        }
        return guardarVista({ nombre: r.nombre, compartida: r.compartida || null, nueva: true });
    }
    async function accionVista(accion, valor) {
        $("menu-vistas").hidden = true;
        $("btn-vistas").setAttribute("aria-expanded", "false");
        var s = selActual(), v = s.tipo === "guardada" ? vistaGuardada(s.id) : null;
        if (accion === "base") return elegirVista({ tipo: "fiscontable" });
        if (accion === "vista") return elegirVista({ tipo: "guardada", id: +valor });
        if (accion === "deshacer") return elegirVista(s);
        if (accion === "nueva") return guardarComoNueva("");
        if (accion === "guardar" && v) return guardarVista({ id: v.id, nombre: v.nombre });
        try {
            if (accion === "renombrar" && v) {
                var r = await preguntarNombreVista({ nombre: v.nombre, vista: v });
                if (!r || r.nombre === v.nombre) return;
                await enviarJSON("PUT", "/api/retenciones/vistas", { lado: ladoApi(), id: v.id, nombre: r.nombre, columnas: v.columnas });
                await cargarVistas(); pintarVistas();
                listo("La vista ahora se llama «" + r.nombre + "».", $("btn-vistas"));
            } else if (accion === "inicial") {
                await enviarJSON("PUT", "/api/retenciones/vistas/inicial", { lado: ladoApi(), vista: String(valor) });
                E.inicial[ladoApi()] = /^\d+$/.test(String(valor)) ? +valor : String(valor);
                pintarVistas();
                listo(nombreLado() + " abrirá siempre con «" + nombreVistaActual() + "».", $("btn-vistas"));
            } else if (accion === "compartir" && v) {
                await enviarJSON("POST", "/api/retenciones/vistas/" + v.id + "/compartir", { compartida: !v.compartida });
                await cargarVistas(); pintarVistas();
                listo(v.compartida ? "«" + v.nombre + "» ya no se comparte; queda como tuya." : "«" + v.nombre + "» ya la ve todo el despacho.", $("btn-vistas"));
            } else if (accion === "proponer" && v) {
                var cambios = conCambios();
                var ok = await Fiscontable.confirmar({ titulo: "Proponer «" + v.nombre + "» al despacho", si: cambios ? "Guardar y proponer" : "Proponer",
                    texto: (cambios ? "Primero se guardan tus cambios en «" + v.nombre + "». " : "") + "Le llega al titular en su campana. Si la aprueba, " +
                        "la verán todos en su menú «Vista» y desde entonces solo el titular la cambia." });
                if (!ok) return;
                if (cambios && !(await guardarVista({ id: v.id, nombre: v.nombre }))) return;
                var p = await (await api("/api/retenciones/vistas/" + v.id + "/proponer", { method: "POST" })).json();
                await cargarVistas(); pintarVistas();
                listo(p.mensaje || "Se la propusiste al titular.", $("btn-vistas"));
            } else if (accion === "borrar" && v) {
                if (!(await Fiscontable.preguntar("¿Borrar la vista «" + v.nombre + "»?" + (v.compartida ? " Es del despacho: dejarán de verla todos." : "")))) return;
                await api("/api/retenciones/vistas/" + v.id, { method: "DELETE" });
                await cargarVistas();
                elegirVista({ tipo: "fiscontable" });
            }
        } catch (e) { avisar(e.message); }
    }

    /* ============================================================ detalle (panel lateral) */
    function abrirDetalle(f) {
        var lista = (tabla() ? tabla().filas() : E.filas).slice();
        var i = Math.max(0, lista.indexOf(f));
        Fiscontable.panel({ titulo: "Retención", lista: lista, i: i, pintar: pintarDetalle });
    }
    function dato(etq, val) { return val === null || val === undefined || val === "" ? "" : '<div class="det-dato"><span>' + esc(etq) + "</span><strong>" + esc(val) + "</strong></div>"; }
    function sello(txt, tono) { return '<span class="xml-sello xml-sello--' + tono + '">' + esc(txt) + "</span>"; }
    var PEDIDO = { uuid: null, n: 0 };
    // otra: al repintar después de confirmar o cambiar (sin el esqueleto de «Cargando…» y quedándose donde estaba)
    async function pintarDetalle(fila, cuerpo, otra) {
        var uuid = fila.uuid, rfc = otra ? otra.rfc : E.rfc, yo = ++PEDIDO.n;
        PEDIDO.uuid = uuid;
        if (!otra) cuerpo.innerHTML = '<div class="rt-det"><div class="rt-det__cargando" aria-busy="true"><p class="xml-tenue">Cargando la retención…</p>' +
            '<span class="ui-skel" style="width:70%"></span><span class="ui-skel" style="width:90%"></span><span class="ui-skel" style="width:55%"></span></div></div>';
        var d;
        try { d = await apiJSON("/api/retenciones/detalle?rfc=" + encodeURIComponent(rfc) + "&uuid=" + encodeURIComponent(uuid)); }
        catch (e) {
            if (yo !== PEDIDO.n) return;
            cuerpo.innerHTML = '<div class="rt-det"><div class="ui-falla">' + Fiscontable.icono("alerta") + "<b>No se pudo abrir la retención</b><span>" + esc(e.message) + "</span></div></div>";
            return;
        }
        if (yo !== PEDIDO.n) return;
        var arriba = otra ? cuerpo.scrollTop : 0;
        cuerpo.innerHTML = '<div class="rt-det">' + htmlDetalle(d, rfc) + "</div>";
        if (otra) cuerpo.scrollTop = arriba;
        var bx = cuerpo.querySelector("[data-bajar-xml]");
        if (bx) bx.addEventListener("click", function () { bajar(base() + "/xml/" + encodeURIComponent(uuid), uuid + ".xml", bx); });
        var raiz = cuerpo.querySelector(".rt-det");
        raiz.addEventListener("click", function (e) { clicImpuesto(e, d, rfc, fila, cuerpo, raiz); });
    }

    /* ---- Confirmar o cambiar el impuesto deducido (16-dic-2026, el dueño: «¿hay manera de confirmar o cambiar lo deducido?
       Para que no salga esa marca»). Junto a cada impuesto deducido del tipo de pago, o que no coincide con él: «Confirmar» (se
       queda) y «Cambiar» (ISR, IVA o IEPS); lo decidido dice quién y cuándo, con «Deshacer». Solo a quien el servidor se lo va a
       aceptar (d.puede_decidir: no en solo consulta, «Ver como» ni la cuenta de revisión). Nada va al SAT. */
    var NOMBRE_IMP = { "001": "ISR", "002": "IVA", "003": "IEPS" };
    function cuandoCorto(iso) {
        var f = new Date(iso);
        if (isNaN(f.getTime())) return "";
        return f.toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" }) + ", " +
            f.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" });
    }
    function htmlDecision(i, idx, puede) {
        var dec = i.decision, por = i.decidir;
        if (dec) {
            var que = dec.accion === "cambiar" ? "Cambiado a " + (NOMBRE_IMP[i.impuesto] || i.nombre || i.impuesto) : "Confirmado";
            var cuando = dec.cuando ? cuandoCorto(dec.cuando) : "";
            return '<span class="rt-imp-dec" data-imp-decision="' + esc(dec.accion) + '">' + esc(que + (dec.quien ? " por " + dec.quien : "") + (cuando ? " el " + cuando : "")) +
                (puede ? ' <button type="button" class="xml-enlace rt-imp-dec__deshacer" data-imp-accion="deshacer" data-imp-i="' + idx + '">Deshacer</button>' : "") + "</span>";
        }
        if (!por) return "";
        var h = por.xml_cambio ? '<span class="rt-det__imp-nota" data-imp-xml-cambio>Su XML cambió desde que se confirmó: revísalo otra vez.</span>' : "";
        if (!puede) return h;
        return h + '<span class="rt-imp-acc" data-imp-acciones="' + idx + '">' + botonesImpuesto(i, idx) + "</span>";
    }
    function botonesImpuesto(i, idx) {
        var nombre = NOMBRE_IMP[i.impuesto] || i.nombre || "";
        // 16-dic-2026 (el dueño: «el PDF siempre el del XML»): lo dice también aquí, junto a «Ver PDF», no solo en «Confirmar todas»
        var titulo = (i.decidir.marca === "deducido" ? "Se queda " + nombre + " y la marca se quita"
            : "Vale el del XML (" + nombre + ") y el aviso se quita") + " de la tabla, el Excel y el papel de trabajo; el PDF sigue diciendo lo del XML";
        return '<button type="button" class="ui-btn ui-btn--secundario ui-btn--28" data-imp-accion="confirmar" data-imp-i="' + idx + '" title="' + esc(titulo) + '">Confirmar</button>' +
            '<button type="button" class="ui-btn ui-btn--terciario ui-btn--28" data-imp-accion="cambiar" data-imp-i="' + idx + '" title="Elegir ISR, IVA o IEPS (el PDF sigue diciendo lo del XML)">Cambiar</button>';
    }
    function opcionesCambiar(i, idx) {
        var del = i.decidir.del_tipo_pago, noCoincide = i.decidir.marca === "no_coincide";
        return '<span class="rt-imp-acc__a">Cambiar a</span>' + ["001", "002", "003"].filter(function (k) { return k !== i.impuesto; }).map(function (k) {
            var cola = noCoincide && k === del ? " (tipo de pago)" : "";
            return '<button type="button" class="ui-btn ui-btn--secundario ui-btn--28" data-imp-accion="elegir" data-imp-a="' + k + '" data-imp-i="' + idx + '"' +
                (cola ? ' title="El impuesto que dice su tipo de pago"' : "") + ">" + NOMBRE_IMP[k] + cola + "</button>";
        }).join("") + '<button type="button" class="xml-enlace" data-imp-accion="volver" data-imp-i="' + idx + '">Cancelar</button>';
    }
    async function clicImpuesto(e, d, rfc, fila, cuerpo, raiz) {
        var b = e.target.closest("[data-imp-accion]");
        if (!b || b.disabled) return;
        var idx = Number(b.dataset.impI), i = ((d.retencion || {}).impuestos || [])[idx], accion = b.dataset.impAccion;
        if (!i) return;
        var caja = raiz.querySelector('[data-imp-acciones="' + idx + '"]');
        if (accion === "cambiar" && caja) { caja.innerHTML = opcionesCambiar(i, idx); var p = caja.querySelector("button"); if (p) p.focus(); return; }
        if (accion === "volver" && caja) { caja.innerHTML = botonesImpuesto(i, idx); var c = caja.querySelector("button"); if (c) c.focus(); return; }
        var info = i.decision || i.decidir;
        if (!info) return;
        var cuerpoPet = { rfc: rfc, uuid: (d.retencion || {}).uuid || fila.uuid, indice: idx, huella: info.huella,
            accion: accion === "elegir" ? "cambiar" : accion };
        if (accion === "elegir") cuerpoPet.impuesto = b.dataset.impA;
        // Mientras va la petición, nada más del detalle decide (lección 88): los demás botones también se apagan
        var botones = [].slice.call(raiz.querySelectorAll("[data-imp-accion]"));
        botones.forEach(function (x) { x.disabled = true; });
        b.classList.add("ui-btn--cargando");
        try {
            await enviarJSON("POST", "/api/retenciones/impuesto", cuerpoPet);
        } catch (err) {
            avisar(err.message);
            // lo que vio ya no es lo que hay: se vuelve a pedir, pero solo si el panel sigue en ESA retención (si ya pasó a otra con
            // las flechas, esta respuesta no le pinta encima la de antes: lección 90)
            if (err.estado === 409) { if (PEDIDO.uuid === cuerpoPet.uuid && raiz.isConnected) pintarDetalle(fila, cuerpo, { rfc: rfc }); trasDecidir(rfc); }
            else { botones.forEach(function (x) { x.disabled = false; }); b.classList.remove("ui-btn--cargando"); }
            return;
        }
        var nombre = NOMBRE_IMP[cuerpoPet.impuesto || i.impuesto] || i.nombre || "";
        listo(cuerpoPet.accion === "deshacer" ? "Listo: regresó a como se leyó del XML." : cuerpoPet.accion === "cambiar"
            ? "Listo: ahora cuenta como " + nombre + "." : "Listo: se queda " + nombre + ".");
        if (PEDIDO.uuid === cuerpoPet.uuid && raiz.isConnected) pintarDetalle(fila, cuerpo, { rfc: rfc });
        trasDecidir(rfc);
    }
    // La tabla, sus totales y el papel de trabajo se vuelven a pedir: suman con lo elegido y ya no cuentan la marca
    function trasDecidir(rfc) {
        if (rfc !== E.rfc) return;
        E.otro = null;
        cargar();
    }
    function htmlDetalle(d, rfc) {
        var r = d.retencion || {}, f = d.fila || {}, h = [];
        var tono = { "Vigente": "verde", "Cancelada": "rojo", "Sin validar": "gris", "No aparece en el SAT": "ambar" }[d.estado_sat] || "gris";
        var pdf = API + "/api/retenciones/pdf?rfc=" + encodeURIComponent(rfc) + "&uuid=" + encodeURIComponent(r.uuid || f.uuid) + "&ver=1";
        h.push('<div class="det-cabeza"><div><h1 class="rt-det__titulo">' + esc(conDesc("cve_retenc", r.cve_retenc) || "Retención") + "</h1>" +
            (r.desc_retenc ? '<div class="det-linea">' + esc(r.desc_retenc) + "</div>" : "") +
            '<div class="det-uuid">' + esc(r.uuid || f.uuid) + '</div><div class="det-sellos">' + sello("Retenciones " + (r.version || ""), "gris") +
            sello(d.lado === "emitida" ? "Emitida" : "Recibida", "gris") + sello(d.estado_sat + (d.fecha_cancelacion ? " · " + fecha(d.fecha_cancelacion).slice(0, 10) : ""), tono) + "</div></div>" +
            '<div class="det-acciones"><a class="xml-btn xml-btn--primario" data-ver-pdf target="_blank" rel="noopener" title="Representación impresa, en otra pestaña" href="' + esc(pdf) + '">Ver PDF</a>' +
            '<button type="button" class="xml-btn" data-bajar-xml>Descargar XML</button></div></div>');
        if (d.estado_sat === "Cancelada") h.push('<div class="det-tarjeta det-alertas"><h2>Cancelada ante el SAT</h2><ul><li>No suma en los totales, el Excel ni el papel de trabajo.</li></ul></div>');
        var nac = r.nacionalidad === "Extranjero";
        h.push('<div class="det-partes">' +
            '<div class="det-parte"><h3>Retenedor</h3><div class="det-nombre">' + esc(r.nombre_emisor || "") + '</div><div class="det-rfc">' + esc(r.rfc_emisor || "") + "</div>" +
            (f.emisor_regimen ? '<div class="det-linea">Régimen: ' + esc(f.emisor_regimen) + "</div>" : "") +
            (r.curp_emisor ? '<div class="det-linea">CURP ' + esc(r.curp_emisor) + "</div>" : "") + "</div>" +
            '<div class="det-parte"><h3>Receptor' + (nac ? " · extranjero" : "") + '</h3><div class="det-nombre">' + esc(r.nombre_receptor || "") + "</div>" +
            '<div class="det-rfc">' + esc(nac ? (r.num_reg_id_receptor || r.rfc_receptor || "") : (r.rfc_receptor || "")) + "</div>" +
            (nac ? '<div class="det-linea">Núm. de registro fiscal</div>' : "") +
            (r.curp_receptor ? '<div class="det-linea">CURP ' + esc(r.curp_receptor) + "</div>" : "") +
            (r.cp_receptor ? '<div class="det-linea">C.P. ' + esc(r.cp_receptor) + "</div>" : "") + "</div></div>");
        h.push('<div class="det-tarjeta"><h2>Retención</h2><div class="det-datos">' +
            dato("Fecha de expedición", fecha(r.fecha_exp)) + dato("Periodo", f.periodo) + dato("Ejercicio", r.ejercicio) +
            dato("Mes inicial", r.mes_ini) + dato("Mes final", r.mes_fin) + dato("Folio interno", r.folio) + dato("Lugar de expedición", r.lugar_exp) +
            dato("Fecha de timbrado", fecha(r.fecha_timbrado || (r.timbre || {}).fecha)) + dato("Complementos", f.complementos) + "</div></div>");
        // Totales e impuestos retenidos
        var imps = r.impuestos || [];
        h.push('<div class="det-tarjeta"><h2>Totales</h2><table class="det-suma"><tbody>' +
            [["Monto de la operación", r.monto_operacion], ["Gravado", r.monto_gravado], ["Exento", r.monto_exento],
             ["Utilidad bimestral", r.utilidad_bimestral], ["ISR correspondiente", r.isr_correspondiente]].filter(function (x) { return x[1] !== undefined && x[1] !== null; })
                .map(function (x) { return "<tr><td>" + esc(x[0]) + "</td><td>$" + dinero(x[1]) + "</td></tr>"; }).join("") +
            '<tr class="det-gran"><td>Total retenido</td><td>$' + dinero(r.monto_retenido) + "</td></tr></tbody></table></div>");
        if (imps.length) {
            h.push('<div class="det-tarjeta"><h2>Impuestos retenidos</h2><div class="det-scroll"><table class="det-tabla"><thead><tr><th>Impuesto</th><th class="num">Base</th><th>Tipo de pago</th><th class="num">Monto</th></tr></thead><tbody>' +
                imps.map(function (i, k) {
                    // 15-dic-2026 (pase 53): el impuesto que el XML no traía y se dedujo de su tipo de pago, y el que no cuadra con él
                    var nota = (i.impuesto_origen === "tipo_pago" ? '<span class="rt-det__imp-nota" data-imp-deducido>deducido del tipo de pago</span>' : "") +
                        (i.aviso ? '<span class="rt-det__imp-nota rt-det__imp-nota--aviso" data-imp-aviso>' + esc(i.aviso) + "</span>" : "") +
                        htmlDecision(i, k, !!d.puede_decidir);          // 16-dic-2026: confirmar, cambiar o deshacer
                    return "<tr><td>" + esc(i.nombre || conDesc("impuesto", i.impuesto)) + nota + '</td><td class="num">' + (i.base === null || i.base === undefined ? "—" : "$" + dinero(i.base)) +
                        "</td><td>" + esc(i.tipo_pago_desc ? (i.tipo_pago && i.tipo_pago !== i.tipo_pago_desc ? i.tipo_pago + " - " : "") + i.tipo_pago_desc : (i.tipo_pago || "")) +
                        '</td><td class="num">$' + dinero(i.monto) + "</td></tr>";
                }).join("") + "</tbody></table></div></div>");
        }
        Object.keys(r.complementos || {}).forEach(function (k) { h.push(htmlComplemento(k, r.complementos[k])); });
        (r.otros_complementos || []).forEach(function (c) {
            var at = c.atributos || {};
            h.push('<div class="det-tarjeta"><h2>' + esc(c.nombre || "Complemento") + '</h2><div class="det-datos">' +
                Object.keys(at).map(function (a) { return dato(a, at[a]); }).join("") + "</div>" +
                (c.nodos || []).map(function (n) {
                    var an = n.atributos || {};
                    return '<p class="rt-det__nodo">' + esc(n.nombre || "") + '</p><div class="det-datos">' + Object.keys(an).map(function (a) { return dato(a, an[a]); }).join("") + "</div>";
                }).join("") + "</div>");
        });
        var rel = d.relacionados || [], por = d.relacionado_por || [];
        if (rel.length || por.length) {
            var item = function (x) {
                return '<li><span class="rt-det__uuid">' + esc(x.uuid) + "</span> " + (x.encontrado
                    ? '<span class="xml-tenue">' + esc(fecha(x.fecha_exp).slice(0, 10)) + " · " + esc(x.contraparte || "") + " · $" + dinero(x.monto_retenido) + "</span>"
                    : '<span class="xml-tenue">(no está en esta empresa)</span>') + "</li>";
            };
            h.push('<div class="det-tarjeta"><h2>Retenciones relacionadas</h2>' +
                (rel.length ? "<ul>" + rel.map(function (x) { return item(x).replace("<li>", "<li>" + esc(x.tipo_relacion ? x.tipo_relacion + (x.tipo_relacion_desc ? " - " + x.tipo_relacion_desc : "") + ": " : "")); }).join("") + "</ul>" : "") +
                (por.length ? '<p class="rt-det__nodo">Otras que hacen referencia a esta</p><ul>' + por.map(item).join("") + "</ul>" : "") + "</div>");
        }
        var tim = r.timbre || {};
        h.push('<div class="det-tarjeta"><h2>Timbre</h2><div class="det-datos">' + dato("Versión", tim.version) + dato("Fecha", fecha(tim.fecha)) +
            dato("RFC del PAC", tim.rfc_pac) + dato("Certificado SAT", tim.no_cert_sat) + dato("Certificado del retenedor", r.no_certificado) +
            dato("Estado SAT", d.estado_sat) + dato("Validado el", fecha(d.estado_sat_en)) + "</div></div>");
        return h.join("");
    }
    /* Un complemento con sus campos (catálogo del servidor): lo que no se repite, como datos; lo que se repite (servicios,
       aportaciones, conceptos), en tabla */
    function nodos(raiz, ruta) {
        var lista = [raiz];
        (ruta ? ruta.split("/") : []).forEach(function (seg) {
            var nombre = seg.replace("[]", ""), sig = [];
            lista.forEach(function (n) {
                var x = n && n[nombre];
                if (Array.isArray(x)) sig = sig.concat(x); else if (x && typeof x === "object") sig.push(x);
            });
            lista = sig;
        });
        return lista;
    }
    // Los nodos que se repiten, con su nombre en español (los demás van como datos, sin título: sus etiquetas ya dicen qué son)
    var NODOS = { DetallesDelServicio: "Servicios", AportacionesODepositos: "Aportaciones o depósitos",
        ImpuestosTrasladadosdelServicio: "Impuestos trasladados del servicio", ContribucionGubernamental: "Contribución gubernamental",
        ComisionDelServicio: "Comisión del servicio" };
    function valorCampo(c, v) {
        if (v === undefined || v === null || v === "") return "";
        if (c.catalogo) return conDesc(c.catalogo, v);
        if (c.tipo === "moneda") return "$" + dinero(v);
        if (c.tipo === "numero") return isNaN(Number(v)) ? String(v) : fn.format(Number(v));
        if (c.tipo === "fecha") return fecha(v);
        return String(v);
    }
    function htmlComplemento(clave, comp) {
        var def = E.catalogo && E.catalogo.complementos && E.catalogo.complementos[clave];
        if (!def) {
            return '<div class="det-tarjeta"><h2>' + esc(clave) + '</h2><div class="det-datos">' + Object.keys(comp || {}).filter(function (k) { return typeof comp[k] !== "object"; })
                .map(function (k) { return dato(k, comp[k]); }).join("") + "</div></div>";
        }
        var porRuta = {}, orden = [];
        def.campos.forEach(function (c) { if (!porRuta[c.nodo]) { porRuta[c.nodo] = []; orden.push(c.nodo); } porRuta[c.nodo].push(c); });
        var h = ['<div class="det-tarjeta"><h2>' + esc(def.nombre) + "</h2>"];
        orden.forEach(function (ruta) {
            var campos = porRuta[ruta], lista = nodos(comp, ruta);
            if (!lista.length) return;
            var ultimo = ruta.split("/").pop().replace("[]", ""), titulo = NODOS[ultimo] || ultimo.replace(/([a-z])([A-Z])/g, "$1 $2");
            if (ruta.indexOf("[]") === -1 && lista.length === 1) {          // un objeto (IntegracIngresos, Beneficiario…): sus datos
                var datos = campos.map(function (c) { return dato(c.etiqueta, valorCampo(c, lista[0][c.atributo])); }).join("");
                if (datos) h.push('<div class="det-datos rt-det__grupo">' + datos + "</div>");
                return;
            }
            var usados = campos.filter(function (c) { return lista.some(function (n) { return n[c.atributo] !== undefined && n[c.atributo] !== ""; }); });
            if (!usados.length) return;
            h.push('<p class="rt-det__nodo">' + esc(titulo) + " (" + lista.length + ')</p><div class="det-scroll"><table class="det-tabla"><thead><tr>' +
                usados.map(function (c) { return "<th" + (c.tipo === "moneda" || c.tipo === "numero" ? ' class="num"' : "") + ">" + esc(c.etiqueta) + "</th>"; }).join("") + "</tr></thead><tbody>" +
                lista.map(function (n) {
                    return "<tr>" + usados.map(function (c) { return "<td" + (c.tipo === "moneda" || c.tipo === "numero" ? ' class="num"' : "") + ">" + esc(valorCampo(c, n[c.atributo])) + "</td>"; }).join("") + "</tr>";
                }).join("") + "</tbody></table></div>");
        });
        h.push("</div>");
        return h.join("");
    }

    /* ============================================================ descargas */
    async function bajar(ruta, nombre, boton, opciones) {
        var html = boton.innerHTML;
        boton.disabled = true;
        boton.innerHTML = boton.classList.contains("mod-accion") ? "<b>⏳</b>Preparando…" : "Descargando…";
        try {
            var r = await api(ruta, opciones);
            Fiscontable.guardarArchivo(await r.blob(), nombreArchivo(r, nombre));
        } catch (e) { avisar(e.message); }
        finally { boton.disabled = false; boton.innerHTML = html; }
    }
    function filtrado() { return !!(E.busqueda.trim() || filtrosActivos()); }
    function cuerpoPantalla() {
        var r = rango(), t = tabla(), sel = t ? t.seleccion.size : 0;
        var cuerpo = { rfc: E.rfc, lado: ladoApi(), desde: r.desde || null, hasta: r.hasta || null, por: E.por };
        // Lo que se ve: lo marcado, o lo filtrado (o meses sueltos); sin nada de eso, el periodo completo
        var sueltos = !E.P.porFechas() && E.P.seguidos && !E.P.seguidos();
        cuerpo.uuids = sel ? Array.from(t.seleccion) : (filtrado() || sueltos) ? E.filas.map(function (f) { return f.uuid; }) : null;
        if (sel) cuerpo.marcadas = sel;
        return cuerpo;
    }
    async function descargarExcel() {
        var boton = $("btn-excel");
        if (boton.disabled) return;
        if (E.ver === "papel") return bajar(base() + "/papel/excel?lado=" + E.lado + "&anio=" + anioPapel(), E.rfc + "_Papel-Retenciones.xlsx", boton);
        if (!E.rfc || !hayEleccion()) return avisar("Elige empresa y periodo para descargar el Excel.");
        var cuerpo = cuerpoPantalla(), t = tabla(), orden = t.orden ? t.orden() : { clave: null };
        cuerpo.columnas = t.columnas().map(function (c) { return c.clave; });
        cuerpo.vista_nombre = nombreVistaActual();
        if (orden.clave) { cuerpo.orden_clave = orden.clave; cuerpo.orden_dir = orden.dir; }
        return bajar("/api/retenciones/excel", E.rfc + "_Retenciones.xlsx", boton,
                     { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
    }
    async function descargarZip() {
        var boton = $("btn-zip");
        if (boton.disabled) return;
        var cuerpo = cuerpoPantalla();
        if (!cuerpo.uuids) cuerpo.uuids = E.filas.map(function (f) { return f.uuid; });
        if (!cuerpo.uuids.length) return avisar("No hay retenciones en lo que ves.");
        return bajar("/api/retenciones/zip", E.rfc + "_Retenciones.zip", boton,
                     { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
    }

    /* ============================================================ subir */
    async function subir(archivos) {
        if (!archivos.length || !E.rfc) return;
        var fd = new FormData();
        [].forEach.call(archivos, function (a) { fd.append("archivos", a); });
        var boton = $("btn-subir"), html = boton.innerHTML;
        boton.disabled = true; boton.textContent = "Subiendo " + archivos.length + "…";
        try {
            var r = await (await api(base() + "/subir", { method: "POST", body: fd })).json();
            var texto = (r.nuevas || 0) + " nueva(s)" + (r.duplicadas ? ", " + r.duplicadas + " ya estaban" : "") +
                (r.ajenas ? ", " + r.ajenas + " de otra empresa" : "") + (r.rechazadas ? ", " + r.rechazadas + " no son retenciones" : "") + ".";
            if (r.nuevas) listo("Ya quedó: " + texto + " Las ves en la tabla si caen en el periodo elegido.", $("btn-subir")); else avisar(texto);
            E.cargado = null; E.otro = null;           // lo subido puede ser del otro lado: su número se vuelve a contar
            await cargar();
        } catch (e) { avisar(e.message); }
        finally { boton.disabled = false; boton.innerHTML = html; $("subir").value = ""; }
    }

    /* ============================================================ papel de trabajo (por mes y por quien retuvo; 15-nov) */
    function anioPapel() {
        var est = E.P ? E.P.estado() : {};
        return est.anio || (est.desde || est.hasta || "").slice(0, 4) || String(new Date().getFullYear());
    }
    function pintarVer() {
        pintarPestanas();
        $("papel").hidden = E.ver !== "papel";
        $("vista-lista").hidden = E.ver === "papel";
        pintarNotaDeducidas();
        Fiscontable.url({ ver: E.ver === "papel" ? "papel" : null });
    }
    function cambiarVer(ver) {
        if (ver === E.ver) return;
        E.ver = ver;
        pintarVer();
        if (ver === "papel") { if (E.datos) cargarPapel(); }        // sin datos (no cargó o sin acceso) queda el aviso de la carga
        else { pintarCifras(); pintarSeleccion(); if (tabla()) tabla().repintarFilas(); }
        pintarAlcance();
    }
    async function cargarPapel() {
        if (!E.rfc) return;
        var anio = anioPapel(), lado = E.lado, yo = ++E.nPapel;
        $("papel").innerHTML = '<div class="fct-esqueleto" aria-busy="true"><p class="xml-tenue">Armando el papel de trabajo de ' + esc(anio) + "…</p>" +
            '<span class="ui-skel" style="width:80%"></span><span class="ui-skel" style="width:65%"></span><span class="ui-skel" style="width:90%"></span></div>';
        $("cifras").innerHTML = "";
        notaEstado(0);
        E.papel = null; pintarAlcance();
        var p;
        try { p = await apiJSON(base() + "/papel?lado=" + lado + "&anio=" + anio); }
        catch (e) {
            if (yo !== E.nPapel) return;
            $("papel").innerHTML = '<div class="ui-falla">' + Fiscontable.icono("alerta") + "<b>No se pudo armar el papel de trabajo</b><span>" + esc(e.message) + "</span>" +
                '<button type="button" class="ui-btn ui-btn--secundario ui-btn--32" data-reintentar-papel>Reintentar</button></div>';
            return;
        }
        if (yo !== E.nPapel || E.ver !== "papel" || lado !== E.lado) return;
        E.papel = p;
        pintarPapel(p);
        pintarAlcance();
    }
    function pintarPapel(p) {
        var m = dinero, t = p.total || {}, canc = p.canceladas || [];
        $("cifras").innerHTML = cifra("Año", esc(p.anio)) + cifra("ISR retenido", "$" + m(t.isr_retenido)) + cifra("IVA retenido", "$" + m(t.iva_retenido)) +
            (t.ieps_retenido ? cifra("IEPS retenido", "$" + m(t.ieps_retenido)) : "") + cifra("Total retenido", "$" + m(t.monto_retenido), "rt-cifra--total") +
            (canc.length ? cifra("Canceladas (no suman)", canc.length.toLocaleString("es-MX"), "rt-cifra--tenue") : "");
        notaEstado((p.sin_validar || 0) - (p.no_aparecen || 0), p.no_aparecen);
        var quien = E.lado === "recibida" ? "Retenedor" : "Receptor";
        if (!(p.periodos || []).length) {
            $("papel").innerHTML = '<div class="ui-vacio">' + Fiscontable.icono("documento") + "<b>Sin retenciones " + nombreLado().toLowerCase() + " en " + esc(p.anio) + "</b>" +
                "<span>Actívalas de noche en Configuración › Lo automático, pídelas en Descarga masiva (Tipo «Retenciones») o sube sus XML.</span></div>";
            return;
        }
        var num = function (g) { return '<td class="xml-num">' + m(g.monto_operacion) + '</td><td class="xml-num">' + m(g.isr_retenido) + '</td><td class="xml-num">' +
            m(g.iva_retenido) + '</td><td class="xml-num">' + m(g.ieps_retenido) + '</td><td class="xml-num"><b>' + m(g.monto_retenido) + "</b></td>"; };
        var cab = '<th class="xml-num">Operación</th><th class="xml-num">ISR</th><th class="xml-num">IVA</th><th class="xml-num">IEPS</th><th class="xml-num">Total retenido</th>';
        var plural = quien === "Retenedor" ? "retenedores" : "receptores";
        // 15-dic-2026 (revisión del pase 53): el papel suma el impuesto deducido del tipo de pago; lo dice arriba y en cada renglón
        var nDed = Number(p.deducidas) || 0, nNoc = Number(p.no_coinciden) || 0;
        var notaImp = (nDed ? nDed.toLocaleString("es-MX") + " retención(es) con un impuesto deducido del tipo de pago (su XML no dice el impuesto). " : "") +
            (nNoc ? nNoc.toLocaleString("es-MX") + " retención(es) con un impuesto que no coincide con su tipo de pago. " : "");
        var ded = function (g, extra) {
            var n = Number(g.deducidas) || 0;
            return n ? ' <span class="rt-sub rt-papel__ded" data-papel-deducidas>' + n.toLocaleString("es-MX") + " con impuesto deducido del tipo de pago" + (extra || "") + "</span>" : "";
        };
        $("papel").innerHTML = '<h2 id="rt-papel-titulo">Por mes · ' + esc(p.anio) + "</h2>" +
            '<p class="rt-papel__nota" data-globo-en="#rt-papel-titulo" data-globo-nombre="Para qué sirve el papel de trabajo">' + (E.lado === "recibida"
                ? "Lo que le retuvieron a la empresa, para acreditarlo en la declaración del mes y en la anual."
                : "Lo que la empresa retuvo a terceros, para enterarlo en la declaración del mes.") + " Toca un mes para ver el detalle por " + quien.toLowerCase() + ". Es el año del periodo elegido.</p>" +
            (notaImp ? '<p class="rt-papel__nota rt-papel__nota--imp" data-papel-nota-imp>' + esc(notaImp) + (p.puede_decidir && nDed
                ? "Confírmalas en el renglón de su " + quien.toLowerCase() + " («Confirmar todas») o ábrelas en Comprobantes para cambiar el impuesto.</p>"
                : "Ábrelas en Comprobantes para ver cuál es.</p>") : "") +
            '<div class="rt-papel__caja"><table><thead><tr><th>Periodo</th><th>' + quien + "es y CFDI</th>" + cab + "</tr></thead><tbody>" +
            p.periodos.map(function (per) {
                return '<tr data-per="' + esc(per.clave) + '" aria-expanded="false" tabindex="0"><td><b>' + esc(per.nombre) + "</b></td><td>" + per.filas.length + " " +
                    (per.filas.length === 1 ? quien.toLowerCase() : plural) + " · " + per.totales.cantidad + " CFDI</td>" + num(per.totales) + "</tr>" +
                    per.filas.map(function (g) {
                        return '<tr class="rt-papel__det" data-de="' + esc(per.clave) + '" hidden><td>' + esc(g.nombre) + ' <span class="rt-sub">' + esc(g.rfc) +
                            "</span></td><td>" + esc(g.concepto || ("Clave " + g.clave)) + " · " + g.cantidad + ded(g) + "</td>" + num(g) + "</tr>";
                    }).join("");
            }).join("") + "</tbody><tfoot><tr><td>Total del año</td><td>" + t.cantidad + " CFDI</td>" + num(t) + "</tr></tfoot></table></div>" +
            "<h2>Por " + quien.toLowerCase() + " en el año</h2>" +
            '<div class="rt-papel__caja"><table><thead><tr><th>' + quien + "</th><th>Concepto</th>" + cab + "</tr></thead><tbody>" +
            (p.por_retenedor || []).map(function (g, k) {
                // 16-dic-2026: «Confirmar todas» de ese retenedor (solo confirma; con su cuenta: si ya no son esas, no se hace nada)
                var conf = p.puede_decidir && Number(g.deducidas) > 0 && g.rfc
                    ? ' <button type="button" class="xml-enlace rt-papel__conf" data-confirmar-ret="' + k + '" title="Se queda el impuesto que se dedujo de su tipo de pago">Confirmar todas</button>' : "";
                return "<tr><td>" + esc(g.nombre) + ' <span class="rt-sub">' + esc(g.rfc) + "</span></td><td>" + esc(g.concepto || ("Clave " + g.clave)) + " · " + g.cantidad + ded(g, conf) + "</td>" + num(g) + "</tr>";
            }).join("") + "</tbody></table></div>" +
            (canc.length ? '<h2>Canceladas ante el SAT · no suman</h2><div class="rt-papel__caja"><table><thead><tr><th>Periodo</th><th>' + quien +
                "</th><th>Expedida</th><th>Cancelada</th>" + cab + "</tr></thead><tbody>" + canc.map(function (c) {
                    return '<tr class="rt-fila--cancelada"><td>' + esc(c.periodo) + "</td><td>" + esc(c.nombre || c.rfc) + ' <span class="rt-sub">' + esc(c.rfc) +
                        "</span></td><td>" + esc(fecha(c.fecha_exp).slice(0, 10)) + "</td><td>" + esc(c.fecha_cancelacion ? fecha(c.fecha_cancelacion).slice(0, 10) : "—") + "</td>" + num(c) + "</tr>";
                }).join("") + "</tbody></table></div>" : "");
        if (Fiscontable.globos) Fiscontable.globos($("papel"));
    }
    async function confirmarRetenedor(b) {
        var p = E.papel, g = p && (p.por_retenedor || [])[Number(b.dataset.confirmarRet)];
        if (!g || b.disabled || !E.rfc) return;
        var n = Number(g.deducidas) || 0, rfc = E.rfc, lado = E.lado, yo = E.nPapel, quien = E.lado === "recibida" ? "retenedor" : "receptor";
        var ok = await Fiscontable.confirmar({ titulo: "¿Confirmar el impuesto deducido de " + (n === 1 ? "1 retención" : n.toLocaleString("es-MX") + " retenciones") + "?",
            texto: "De " + (g.nombre || g.rfc) + " (" + g.rfc + ") en " + p.anio + ". Se queda el impuesto que se dedujo de su tipo de pago y la marca se quita " +
                "del papel de trabajo, el Excel y la tabla (el PDF sigue diciendo lo del XML). Nada se manda al SAT. Puedes deshacerlo en el detalle de cada una.",
            si: n === 1 ? "Confirmar" : "Confirmar las " + n.toLocaleString("es-MX") });
        if (!ok || yo !== E.nPapel || rfc !== E.rfc || lado !== E.lado) return;          // el papel cambió mientras tanto: no se aplica a otro
        // Mientras va la petición, ningún «Confirmar todas» del papel decide (lección 88)
        var todos = [].slice.call($("papel").querySelectorAll("[data-confirmar-ret]"));
        todos.forEach(function (x) { x.disabled = true; });
        try {
            var r = await (await enviarJSON("POST", "/api/retenciones/impuestos/confirmar", { rfc: rfc, lado: ladoApi(lado), contraparte: g.rfc,
                clave: g.clave || "", anio: String(p.anio), esperadas: n })).json();
            var m = r.retenciones || n;
            listo("Listo: " + (m === 1 ? "1 retención de este " + quien + " confirmada." : m.toLocaleString("es-MX") + " retenciones de este " + quien + " confirmadas."));
        } catch (e) {
            avisar(e.message);
            // 409: la cuenta del botón ya no es la de ahora; el papel se vuelve a pedir (si no, el mismo botón fallaría siempre)
            if (e.estado === 409) trasDecidir(rfc); else todos.forEach(function (x) { x.disabled = false; });
            return;
        }
        trasDecidir(rfc);
    }
    function abrirMes(ev) {
        var tr = ev.target.closest("tr[data-per]");
        if (!tr) return;
        var abierto = tr.getAttribute("aria-expanded") !== "true";
        tr.setAttribute("aria-expanded", String(abierto));
        [].forEach.call($("papel").querySelectorAll('tr[data-de="' + tr.dataset.per + '"]'), function (x) { x.hidden = !abierto; });
    }

    /* ============================================================ eventos */
    function cerrarMenus(excepto) {
        ["menu-vistas", "menu-filtros", "menu-empresa"].forEach(function (id) { if (id !== excepto) $(id).hidden = true; });
        $("btn-vistas").setAttribute("aria-expanded", String(excepto === "menu-vistas" && !$("menu-vistas").hidden));
    }
    function cambiarLado(l) {
        if (l === E.lado) return;
        E.lado = l;
        Fiscontable.url({ lado: l === "emitida" ? "emitida" : null });
        E.rapidos = {}; E.av = {}; E.filas = [];
        enlaces();
        pintarPestanas();
        cajaTabla();
        pintarVistas();
        cargar();                       // con «Papel de trabajo» abierto, al llegar arma el del otro lado
    }
    function eventos() {
        // Una sola barra: Recibidas y Emitidas abren la tabla de ese lado; «Papel de trabajo», el resumen del lado que veías
        $("pestanas").addEventListener("click", function (e) {
            var b = e.target.closest("[data-lado], [data-ver]"); if (!b) return;
            if (b.dataset.ver) { cambiarVer(b.dataset.ver); return; }
            cambiarVer("lista");
            cambiarLado(b.dataset.lado);
        });
        $("papel-lado").addEventListener("click", function (e) { var b = e.target.closest("[data-papel-lado]"); if (b) cambiarLado(b.dataset.papelLado); });
        $("btn-empresa").addEventListener("click", function (e) {
            e.stopPropagation(); cerrarMenus("menu-empresa");
            $("menu-empresa").hidden = !$("menu-empresa").hidden;
            if (!$("menu-empresa").hidden) pintarMenuEmpresa();
        });
        $("menu-empresa").addEventListener("click", function (e) { e.stopPropagation(); var b = e.target.closest("button[data-rfc], button[data-ir]"); if (b) elegirDelMenu(b); });
        $("sin-empresa").addEventListener("click", function (e) {
            if (e.target.closest("[data-elegir]")) { e.stopPropagation(); cerrarMenus("menu-empresa"); $("menu-empresa").hidden = false; pintarMenuEmpresa(); }
        });
        var espera = null;
        $("buscar").addEventListener("input", function () {
            clearTimeout(espera);
            var v = this.value;
            espera = setTimeout(function () { E.busqueda = v; aplicar(); }, 150);
        });
        $("btn-filtros").addEventListener("click", function (e) {
            e.stopPropagation(); cerrarMenus("menu-filtros");
            $("menu-filtros").hidden = !$("menu-filtros").hidden;
            if (!$("menu-filtros").hidden) pintarAvanzados();
        });
        $("menu-filtros").addEventListener("click", function (e) {
            e.stopPropagation();
            var r = e.target.closest("[data-rapido]");
            if (r) { E.rapidos[r.dataset.rapido] = !E.rapidos[r.dataset.rapido]; pintarRapidos(); aplicar(); return; }
            if (e.target.id === "quitar-filtros") { quitarFiltro("*"); }
        });
        $("menu-filtros").addEventListener("change", function (e) {
            if (e.target.matches("[data-por]")) { cambiarPor(e.target.value); pintarRapidos(); pintarFiltrosActivos(); return; }
            var k = e.target.dataset.av; if (!k) return;
            E.av[k] = e.target.value;
            pintarRapidos(); aplicar();
        });
        $("filtros-activos").addEventListener("click", function (e) { var b = e.target.closest("[data-quitar-filtro]"); if (b) quitarFiltro(b.dataset.quitarFiltro); });
        $("btn-columnas").addEventListener("click", function () { if (tabla()) tabla().abrirPanelColumnas(); });
        $("btn-vistas").addEventListener("click", function (e) {
            e.stopPropagation(); cerrarMenus("menu-vistas");
            $("menu-vistas").hidden = !$("menu-vistas").hidden;
            $("btn-vistas").setAttribute("aria-expanded", String(!$("menu-vistas").hidden));
            if (!$("menu-vistas").hidden) pintarVistas();
        });
        $("menu-vistas").addEventListener("click", function (e) {
            e.stopPropagation();
            var b = e.target.closest("[data-accion]");
            if (b) accionVista(b.dataset.accion, b.dataset.valor);
        });
        document.addEventListener("click", function (e) { if (!e.target.closest(".xml-menu")) cerrarMenus(null); });
        document.addEventListener("keydown", function (e) {
            if (e.key !== "Escape") return;
            // (15-dic-2026) Esc desde el buscador o una empresa del menú: el foco regresa a «Empresa ▾» (no se pierde en la página)
            var enMenu = $("menu-empresa").contains(document.activeElement);
            cerrarMenus(null);
            if (enMenu) $("btn-empresa").focus();
        });
        $("btn-limpiar-sel").addEventListener("click", function () { if (tabla()) tabla().limpiarSeleccion(); pintarSeleccion(); });
        $("btn-excel").addEventListener("click", descargarExcel);
        $("btn-confirmar-deducidas").addEventListener("click", confirmarQueSeVen);
        $("btn-validar").addEventListener("click", pedirValidacion);
        document.addEventListener("visibilitychange", function () { if (document.hidden) clearTimeout(VAL.reloj); else preguntarValidacion(); });
        $("btn-zip").addEventListener("click", descargarZip);
        $("btn-subir").addEventListener("click", function () { if (!this.disabled) $("subir").click(); });
        $("subir").addEventListener("change", function () { subir(this.files); });
        $("papel").addEventListener("click", function (e) {
            if (e.target.closest("[data-reintentar-carga]")) { cargar(); return; }
            if (e.target.closest("[data-reintentar-papel]")) { cargarPapel(); return; }
            var cr = e.target.closest("[data-confirmar-ret]");
            if (cr) { confirmarRetenedor(cr); return; }
            abrirMes(e);
        });
        $("papel").addEventListener("keydown", function (e) { if ((e.key === "Enter" || e.key === " ") && e.target.closest("tr[data-per]")) { e.preventDefault(); abrirMes(e); } });
    }
})();
