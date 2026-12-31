/*
 * herramientas/ret-facturas/ret-facturas.js — «Retenciones en facturas» (21-dic-2026).
 *
 * El papel de trabajo de lo retenido en facturas: lo que la empresa retuvo en facturas recibidas (a enterar, por renglón de la
 * declaración) y lo que le retuvieron sus clientes. Flujo de efectivo, con las reglas del papel de IVA. Empresa y periodo como el
 * papel de IVA (la empresa activa o elegir otra con XML, con el buscador común; los mismos cuadros de periodo). UNA barra de
 * pestañas: Declaración · Detalle · Debió retenerse · Bóveda · Alertas; lo de segundo nivel va en fichas (xml-chips).
 * Las columnas vienen del servidor (las mismas del Excel). La bóveda (marcas y cierres) solo se ofrece si el servidor la deja
 * escribir a esta persona (puede_escribir). Contrato: docs/prd/ret_facturas.md del backend.
 */
(function () {
    "use strict";
    var API = Fiscontable.API;
    var esc = Fiscontable.escapar;
    var $ = function (id) { return document.getElementById(id); };
    var MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
    var POR_PAGINA = 50;
    var PESTANAS = [["declaracion", "Declaración"], ["detalle", "Detalle"], ["revision", "Debió retenerse"], ["boveda", "Bóveda"], ["alertas", "Alertas"]];
    var CORTOS = { ret_servicios: "ISR servicios / RESICO", ret_arrendamiento: "ISR arrendamiento", ret_iva: "IVA retenciones" };
    var SUBS = [["meses", "Meses"], ["nomina", "Sueldos y asimilados"], ["cambios", "Cambios después del cierre"], ["pendientes", "Pendientes de pago"], ["por_cancelar", "Por cancelar"],
                ["marcas", "Marcas"], ["historial", "Historial"]];

    var E = { empresa: null, periodoGeneral: null, empresas: [], rfc: null, P: null, datos: null, perfil: null, nCarga: 0,
              tab: "declaracion", sub: "meses", pagina: 1, historial: null, nomina: null, abiertos: {}, decl: {},
              det: { lado: "recibidas", impuesto: "", tipo: "", texto: "", avisos: false, noCuentan: false },
              rev: { solo: true }, ale: { grav: "" }, dlg: null };

    async function api(ruta, opciones) {
        var r = await fetch(API + ruta, Object.assign({ credentials: "include" }, opciones || {}));
        if (!r.ok) { var e = new Error(await Fiscontable.leerError(r)); e.status = r.status; throw e; }
        return r;
    }
    async function apiJSON(ruta, opciones) { return (await api(ruta, opciones)).json(); }
    function avisar(t) { Fiscontable.aviso ? Fiscontable.aviso(t) : Fiscontable.avisar(t); }
    function m(v) { return v == null || v === "" ? "" : Number(v).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
    function p0(v) { return v == null || v === "" ? "" : Number(v).toLocaleString("es-MX", { maximumFractionDigits: 0 }); }
    function dmy(iso) { return iso && iso.length >= 10 ? iso.slice(8, 10) + "/" + iso.slice(5, 7) + "/" + iso.slice(0, 4) : (iso || ""); }
    function nomMes(ym) { return ym ? MESES[+ym.slice(5, 7) - 1] + " " + ym.slice(0, 4) : ""; }
    function may(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
    function plano(s) { return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(); }
    function punto(g) { return g ? '<span class="rf-punto rf-punto--' + esc(g) + '"></span>' : ""; }
    function puedeEscribir() { return !!(E.datos && E.datos.puede_escribir); }

    /* ------------------------------------------------------------ arranque */
    async function iniciar() {
        if (!(await Fiscontable.exigirModulo("iva"))) return;
        E.P = FCPeriodoMeses.crear({ contenedor: $("periodo-rf"), alCambiar: cargar, alAvisar: avisar, conBoton: true });
        eventos();
        E.perfil = await Fiscontable.perfil();
        $("btn-ret").hidden = !(E.perfil && (E.perfil.modulos_permitidos || []).indexOf("descarga_xml") !== -1);
        E.empresa = await Fiscontable.empresaActiva();
        E.periodoGeneral = await Fiscontable.periodoActivo();
        E.urlPeriodo = Fiscontable.periodoDeUrl();
        var t = Fiscontable.url("vista");
        if (PESTANAS.some(function (x) { return x[0] === t; })) E.tab = t;
        try { E.empresas = await apiJSON("/api/ret-facturas/empresas"); } catch (e) { avisar(e.message); }
        abrirEmpresa(E.empresa && E.empresa.rfc);
        window.addEventListener("fiscontable:empresa", function (e) { E.empresa = e.detail; abrirEmpresa(e.detail && e.detail.rfc); });
        window.addEventListener("fiscontable:periodo", function (e) {
            E.periodoGeneral = e.detail;
            if (!E.rfc || !e.detail) return;
            E.P.poner({ anio: e.detail.slice(0, 4), meses: [e.detail.slice(5, 7)] });
            cargar();
        });
    }

    function nombreDe(rfc) {
        if (E.empresa && E.empresa.rfc === rfc) return E.empresa.alias || rfc;
        var c = E.empresas.find(function (x) { return x.rfc === rfc; });
        return (c && c.nombre) || rfc;
    }

    function abrirEmpresa(rfc) {
        E.rfc = rfc || null; E.datos = null; E.historial = E.nomina = null; E.abiertos = {}; E.decl = {}; E.pagina = 1;
        cerrarMenus();
        $("empresa-etiqueta").textContent = E.rfc ? "Empresa · " + E.rfc : "Empresa";
        $("empresa-titulo").textContent = E.rfc ? nombreDe(E.rfc) : "Elegir empresa";
        var c = E.rfc && E.empresas.find(function (x) { return x.rfc === E.rfc; });
        if (!c) {
            $("contenido").hidden = true;
            var caja = $("sin-empresa"); caja.hidden = false;
            caja.innerHTML = E.rfc
                ? '<p class="ctx-vacio__titulo">' + esc(nombreDe(E.rfc)) + ' todavía no tiene XML</p><p>Este papel sale de sus XML: cárgalos en Administración de XML o con la Descarga masiva.</p>'
                : '<p class="ctx-vacio__titulo">¿De qué empresa?</p><p>Elige una empresa en la barra de arriba o aquí.</p>' +
                  '<div class="ctx-vacio__acciones"><button type="button" class="xml-btn xml-btn--primario" data-elegir>Elegir empresa</button></div>';
            return;
        }
        $("sin-empresa").hidden = true;
        $("contenido").hidden = false;
        E.P.conteos(c.periodos || {});
        var deUrl = E.urlPeriodo; E.urlPeriodo = null;
        var actual = E.P.hayEleccion() ? E.P.estado() : null;
        var mesAnterior = (function () { var d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return d.toISOString().slice(0, 7); })();
        var gen = E.periodoGeneral || mesAnterior;
        E.P.poner(deUrl || actual || { anio: gen.slice(0, 4), meses: [gen.slice(5, 7)] });
        pintarVacio("Calculando…");
        cargar();
    }

    function pintarMenu() {
        var menu = $("menu-empresa");
        menu.innerHTML = '<div class="xml-otra__grupo" data-grupo>Empresas con XML</div>' +
            (E.empresas.length ? E.empresas.map(function (c) {
                var n = Object.keys(c.periodos || {}).reduce(function (t, k) { return t + (c.periodos[k] || 0); }, 0);
                return '<button type="button" data-rfc="' + esc(c.rfc) + '" data-buscar="' + esc((c.nombre || "") + " " + c.rfc) + '"' +
                    (c.rfc === E.rfc ? ' class="xml-activa"' : "") + ">" + esc(c.nombre || c.rfc) + " <span>" + esc(c.rfc) + " · " +
                    n.toLocaleString("es-MX") + " XML</span></button>";
            }).join("") : '<p class="xml-otra__nota">Todavía no hay XML cargados.</p>');
        // El buscador común por nombre o RFC (regla del 4-dic): alto fijo mientras se busca, foco al abrir, Enter y flechas
        if (window.FcBuscarEmpresas) FcBuscarEmpresas.poner(menu, { dentro: true, filas: "button[data-rfc]", alFiltrar: function (b) {
            var g = menu.querySelector("[data-grupo]"); if (g) g.hidden = b.filtrando() && !b.visibles().length;
        } });
    }

    /* ------------------------------------------------------------ datos */
    function consulta() {
        var r = E.P.rango(), meses = E.P.meses();
        var q = new URLSearchParams({ rfc: E.rfc, desde: r.desde || "2000-01-01", hasta: r.hasta || new Date().toISOString().slice(0, 10) });
        if (meses) q.set("meses", meses.join(","));
        return q.toString();
    }

    async function cargar() {
        if (!E.rfc) return;
        var hay = E.P.hayEleccion();
        $("elige-periodo").hidden = hay;
        $("cuerpo").hidden = !hay;
        if (!hay) { E.datos = null; return; }
        var pedido = consulta(), rfc = E.rfc;
        Fiscontable.url(Fiscontable.periodoAUrl(E.P.estado(), E.P.porFechas()));
        var yo = ++E.nCarga;                                  // si cambias el periodo o la empresa mientras carga, gana el último
        $("rf-franja").innerHTML = "<span>Calculando…</span>";
        $("cuerpo").classList.add("rf-cargando");             // lo de antes, atenuado: en el celular la franja no se ve
        $("btn-excel").disabled = true;
        try {
            var datos = await apiJSON("/api/ret-facturas/papel?" + pedido);
            // lección 90: se pinta solo si lo cargado sigue siendo lo elegido (empresa y periodo)
            if (yo !== E.nCarga || E.rfc !== rfc || datos.rfc !== rfc || consulta() !== pedido) return;
            E.datos = datos; E.pedido = pedido; E.pagina = 1; E.historial = E.nomina = null;
        } catch (e) {
            if (yo !== E.nCarga) return;
            E.datos = null;
            $("cuerpo").classList.remove("rf-cargando");
            pintarVacio(e.message);
            $("rf-franja").innerHTML = "";
            return;
        }
        $("cuerpo").classList.remove("rf-cargando");
        $("btn-excel").disabled = false;
        pintar();
    }

    /* ------------------------------------------------------------ pintar */
    function pintarVacio(texto) {
        // Lección 7: el aviso se ve en TODAS las vistas y no queda nada de la empresa anterior (mismas medidas)
        $("rf-resumen").innerHTML = ["ISR a enterar", "IVA a enterar", "Total a declarar", "Te retuvieron"].map(function (x) { return '<div class="rf-cifra"><small>' + x + "</small><b>—</b></div>"; }).join("");
        pintarPestanas();
        $("rf-filtros").innerHTML = "";
        $("rf-panel").innerHTML = '<div class="rf-vacio">' + esc(texto || "") + "</div>";
        $("rf-pie").innerHTML = "";
    }

    function pintar() {
        if (!E.datos) return;
        pintarFranja();
        pintarResumen();
        pintarPestanas();
        pintarPanel();
    }

    /* 30-dic-2026 (el dueño: «lo siento muy grande y el detalle de abajo se ve poco»): las cuatro tarjetas pasan a una fila de cifras, como
       CFDI de Retenciones. Cada una abre lo suyo; el desglose por tipo está en Declaración. La alerta más grave va junto a las pestañas. */
    function pintarFranja() {
        var p = E.datos, c = p.conteo_alertas;
        var primera = p.alertas.find(function (a) { return a.gravedad === "rojo"; }) || p.alertas[0];
        $("rf-franja").innerHTML = primera ? '<button type="button" class="rf-franja__texto" data-ir="alertas" title="' + esc(primera.texto) + '">' + punto(primera.gravedad) +
            (c.rojo ? "<b>" + c.rojo + (c.rojo === 1 ? " roja" : " rojas") + "</b> · " : "") + esc(primera.texto) + "</button>" : "";
    }

    function cifra(op) {
        return '<button type="button" class="rf-cifra' + (op.clase ? " " + op.clase : "") + '" ' + op.abre + ' title="' + esc(op.titulo || "") + '"><small>' + op.nombre + "</small><b" +
            (op.id ? ' id="' + op.id + '"' : "") + (op.principal ? ' class="rf-grande"' : "") + ">" + op.valor + "</b></button>";
    }

    function pintarResumen() {
        var p = E.datos, r = p.resumen, rec = r.recibidas, emi = r.emitidas, b = p.boveda, cr = p.cfdi_retenciones;
        var fuera = b.meses.filter(function (x) { return x.falta_enterar > 0 && p.periodos.indexOf(x.mes) < 0; });
        var falta = fuera.reduce(function (s, x) { return s + x.falta_enterar; }, 0);
        var porDeclarar = b.meses.reduce(function (s, x) { return s + (x.por_declarar || 0); }, 0);
        var cancelar = b.por_cancelar.filter(function (x) { return !x.cancelada; }).length;
        var locales = r.locales.reduce(function (s, l) { return s + l.importe; }, 0);
        var ret = emi.isr.total + emi.iva.total;
        var lista = [
            { nombre: "ISR a enterar", valor: p0(rec.isr.a_declarar), principal: true, abre: 'data-ver-imp="ISR"', titulo: "ISR que retuviste en facturas: " + m(rec.isr.total) + ". A pesos, por concepto. Ver las facturas" },
            { nombre: "IVA a enterar", valor: p0(rec.iva.a_declarar), principal: true, abre: 'data-ver-imp="IVA"', titulo: "IVA que retuviste en facturas: " + m(rec.iva.total) + ". Ver las facturas" },
            { nombre: "Total a declarar", valor: p0(rec.a_declarar), principal: true, id: "rf-total", clase: "rf-cifra--total", abre: 'data-ir="declaracion"', titulo: "ISR e IVA de tus facturas, sin los CFDI de Retenciones. Ver la declaración" }
        ];
        if (r.por_clasificar) lista.push({ nombre: "Sin tipo: no se declara", valor: m(r.por_clasificar), clase: "rf-cifra--rojo", abre: 'data-ver-sin-tipo="1"', titulo: "Clasifícalas para poder declararlas" });
        if (cr && cr.error) lista.push({ nombre: "CFDI de Retenciones", valor: "Sin leer", clase: "rf-cifra--rojo", abre: 'data-ver-lado="retenciones"', titulo: cr.error });
        else if (cr && cr.filas.length) lista.push({ nombre: "CFDI de Retenciones (aparte)", valor: p0(cr.emitidas.a_declarar), abre: 'data-ver-lado="retenciones"',
            titulo: "Lo que retuviste con CFDI de Retenciones: ISR " + m(cr.emitidas.isr) + ", IVA " + m(cr.emitidas.iva) + ". No está en el total. " + cr.nota });
        lista.push({ nombre: "Te retuvieron", valor: m(ret), abre: 'data-ver-lado="emitidas"', titulo: "Tus clientes, en facturas: ISR " + m(emi.isr.total) + ", IVA " + m(emi.iva.total) + (locales ? ". Locales (aparte): " + m(locales) : "") });
        if (falta > 0) lista.push({ nombre: "Sin enterar de antes", valor: "$" + p0(falta) + " · " + fuera.length + (fuera.length === 1 ? " mes" : " meses"), clase: "rf-cifra--rojo", abre: 'data-ver-sub="meses"',
            titulo: "Meses anteriores al periodo sin cerrar y vencidos, o cerrados con algo que falta enterar" });
        if (porDeclarar) lista.push({ nombre: "Por declarar", valor: "$" + p0(porDeclarar), abre: 'data-ver-sub="meses"', titulo: "Meses abiertos: lo retenido que todavía no vence" });
        if (b.pendientes_pago.length) lista.push({ nombre: "PPD sin pagar", valor: String(b.pendientes_pago.length), abre: 'data-ver-sub="pendientes"', titulo: "Facturas PPD con retención todavía sin pagar (12 meses)" });
        if (cancelar) lista.push({ nombre: "Por cancelar, vigentes", valor: String(cancelar), clase: "rf-cifra--rojo", abre: 'data-ver-sub="por_cancelar"', titulo: "Marcadas «se va a cancelar» que siguen vigentes en el SAT" });
        $("rf-resumen").innerHTML = lista.map(cifra).join("");
    }

    function pintarPestanas() {
        var p = E.datos, rojas = p ? p.conteo_alertas.rojo : 0;
        $("pestanas").innerHTML = PESTANAS.map(function (x) {
            var on = E.tab === x[0];
            var n = x[0] === "alertas" && p ? '<span class="xml-cuenta' + (rojas ? " rf-cuenta--rojo" : "") + '">' + (rojas || p.alertas.length) + "</span>" : "";
            return '<button type="button" role="tab" class="pestana' + (on ? " pestana--activa" : "") + '" aria-selected="' + on + '" data-tab="' + x[0] + '">' + x[1] + n + "</button>";
        }).join("");
    }

    function pintarPanel() {
        cerrarMenus();
        if (!E.datos) return;
        var f = { declaracion: panelDeclaracion, detalle: panelDetalle, revision: panelRevision, boveda: panelBoveda, alertas: panelAlertas }[E.tab];
        f();
    }

    /* ---------------- tablas ---------------- */
    function celda(col, f) {
        var v = f[col.clave];
        if (col.tipo === "dinero") return '<td class="rf-num">' + m(v) + "</td>";
        if (col.tipo === "numero") return '<td class="rf-num">' + (typeof v === "number" ? p0(v) : esc(v == null ? "" : v)) + "</td>";
        if (col.tipo === "fecha") return "<td>" + esc(dmy(v)) + "</td>";
        if (col.tipo === "uuid") return v ? '<td><span class="rf-uuid" title="' + esc(v) + '">' + esc(String(v).slice(0, 8)) + "</span></td>" : "<td></td>";
        if (col.clave === "avisos" || col.clave === "alerta") return '<td class="rf-largo" title="' + esc(v) + '">' + punto(f.gravedad) + esc(v) + "</td>";
        if (col.clave === "resultado") return '<td class="rf-largo" title="' + esc(f.detalle) + '">' + punto(f.gravedad) + esc(v) + "</td>";
        if (col.clave === "nombre" || col.clave === "motivo" || col.clave === "nota" || col.clave === "detalle") return '<td class="rf-largo" title="' + esc(v) + '">' + esc(v) + "</td>";
        return "<td>" + esc(v == null ? "" : v) + "</td>";
    }

    function tabla(columnas, filas, op) {
        op = op || {};
        var conAcciones = !!op.acciones && puedeEscribir();
        var pag = paginar(filas);
        var cab = (conAcciones ? '<th aria-label="Acciones"></th>' : "") + columnas.map(function (c) {
            return "<th" + (c.tipo === "dinero" || c.tipo === "numero" ? ' class="rf-num"' : "") + ">" + esc(c.titulo) + "</th>";
        }).join("");
        var cuerpo = pag.filas.map(function (f) {
            return "<tr" + (f.cuenta === false ? ' class="rf-gris"' : "") + ">" +
                (conAcciones ? '<td><button type="button" class="rf-accion" data-menu="' + esc(f.uuid_factura || f.uuid) + '" aria-label="Marcar esta factura">⋯</button></td>' : "") +
                columnas.map(function (c) { return celda(c, f); }).join("") + "</tr>";
        }).join("");
        var pie = "";
        if (op.totales && filas.length) {
            pie = "<tfoot><tr>" + (conAcciones ? "<td></td>" : "") + columnas.map(function (c, i) {
                if (i === 0) return "<td>Total (" + (op.soloCuentan ? filas.filter(function (f) { return f.cuenta; }).length : filas.length) + ")</td>";
                if (c.tipo !== "dinero") return "<td></td>";
                var s = filas.reduce(function (a, f) { return a + (op.soloCuentan && !f.cuenta ? 0 : +f[c.clave] || 0); }, 0);
                return '<td class="rf-num">' + m(Math.round(s * 100) / 100) + "</td>";
            }).join("") + "</tr></tfoot>";
        }
        $("rf-panel").innerHTML = filas.length ? '<table class="rf-tabla"><thead><tr>' + cab + "</tr></thead><tbody>" + cuerpo + "</tbody>" + pie + "</table>"
            : '<div class="rf-vacio">' + esc(op.vacio || "Nada en este periodo.") + "</div>";
        pintarPie(filas.length, pag);
    }

    function paginar(filas) {
        var paginas = Math.max(1, Math.ceil(filas.length / POR_PAGINA));
        if (E.pagina > paginas) E.pagina = paginas;
        var desde = (E.pagina - 1) * POR_PAGINA;
        return { filas: filas.slice(desde, desde + POR_PAGINA), paginas: paginas, desde: desde };
    }

    function pintarPie(total, pag, texto) {
        var hasta = pag ? Math.min(total, pag.desde + POR_PAGINA) : total;
        $("rf-pie").innerHTML = "<span>" + (texto || (total ? (pag ? (pag.desde + 1) + "–" + hasta + " de " : "") + total.toLocaleString("es-MX") : "")) + "</span>" +
            (pag && pag.paginas > 1 ? '<span class="rf-pie__paginas"><button type="button" class="rf-accion" data-pagina="-1"' + (E.pagina <= 1 ? " disabled" : "") +
                ">‹ Anterior</button><span>" + E.pagina + " / " + pag.paginas + '</span><button type="button" class="rf-accion" data-pagina="1"' +
                (E.pagina >= pag.paginas ? " disabled" : "") + ">Siguiente ›</button></span>" : "");
    }

    /* ---------------- Declaración ---------------- */
    function etiquetaEstado(m_) {
        var g = { cerrado: "ok", declarado_acuse: "ok", cerrado_dif: "rojo", acuse_dif: "rojo", vencido: "rojo", acuse_sin_leer: "amarillo", abierto: "info" }[m_.estado] || "";
        return '<span class="rf-etiqueta' + (g ? " rf-etiqueta--" + g : "") + '">' + esc(m_.estado_texto) + "</span>";
    }

    /* Cerrar, reabrir o registrar complementaria: los mismos botones en Declaración y en la Bóveda (28-dic-2026); abren la misma ventana */
    function accionesMes(x, corto) {
        if (!puedeEscribir()) return "";
        if (x.cierre) return (x.estado === "cerrado_dif" ? '<button type="button" class="rf-accion" data-cerrar="' + x.mes + '" data-tipo="Complementaria">Registrar complementaria</button> ' : "") +
            '<button type="button" class="rf-accion" data-reabrir="' + x.cierre.id + '" data-mes="' + x.mes + '">Reabrir</button>';
        return x.mes < E.datos.hoy.slice(0, 7) ? '<button type="button" class="rf-accion" data-cerrar="' + x.mes + '" data-tipo="Normal">' + (corto ? "Cerrar el mes" : "Ya se declaró: cerrar el mes") + "</button>" : "";
    }

    function renglonesDecl(decl, conAcuse) {
        return decl.map(function (c) {
            return '<tr class="rf-concepto"><td>' + esc(c.concepto) + '</td><td class="rf-num">' + m(c.importe) + '</td><td class="rf-num">' + p0(c.a_declarar) + "</td>" +
                (conAcuse ? "<td>" + (c.en_acuse == null ? "" : c.en_acuse ? "Sí" : (c.a_declarar ? '<span class="rf-rojo">No</span>' : "—")) + "</td>" : "") + "</tr>" +
                c.renglones.map(function (rg) {
                    return '<tr class="rf-renglon"><td>' + esc(rg.renglon) + '</td><td class="rf-num">' + m(rg.importe) + '</td><td class="rf-num">' + p0(rg.a_declarar) + "</td>" + (conAcuse ? "<td></td>" : "") + "</tr>";
                }).join("");
        }).join("");
    }

    /* 30-dic-2026 (el dueño: «sí, en un renglón aparte»): lo retenido con CFDI de Retenciones va DESPUÉS del total de las facturas, con su
       propio total de las dos cosas juntas. No entra a «Total a declarar» ni a la Bóveda. */
    function tablaDecl(decl, total, aparte, conAcuse) {
        var mas = conAcuse ? "<td></td>" : "", fuera = aparte && aparte.emitidas.renglones.length ? aparte.emitidas : null;
        return '<table class="rf-tabla rf-decl"><thead><tr><th>Concepto · renglón de la declaración</th><th class="rf-num">Importe</th><th class="rf-num">A declarar (pesos)</th>' +
            (conAcuse ? "<th>En el acuse</th>" : "") + "</tr></thead><tbody>" + renglonesDecl(decl, conAcuse) + '</tbody><tfoot><tr><td>Total a declarar</td><td></td><td class="rf-num">' + p0(total) + "</td>" + mas + "</tr>" +
            (fuera ? '<tr class="rf-aparte"><td>CFDI de Retenciones que emitiste (aparte)</td><td class="rf-num">' + m(fuera.importe) + '</td><td class="rf-num">' + p0(fuera.a_declarar) + "</td>" + mas + "</tr>" +
                fuera.renglones.map(function (rg) {
                    return '<tr class="rf-aparte rf-renglon"><td>' + esc(rg.renglon) + '</td><td class="rf-num">' + m(rg.importe) + '</td><td class="rf-num">' + p0(rg.a_declarar) + "</td>" + mas + "</tr>";
                }).join("") + '<tr><td>Total con los CFDI de Retenciones</td><td></td><td class="rf-num">' + p0(aparte.total_con) + "</td>" + mas + "</tr>" : "") + "</tfoot></table>";
    }

    /* Todo el periodo junto (solo con varios meses): la suma de cada renglón de los meses, sin volver a redondear */
    function todoElPeriodo(meses) {
        function sumar(destino, arr, clave) {
            arr.forEach(function (x) {
                var y = destino.find(function (z) { return z[clave] === x[clave]; });
                if (!y) { y = Object.assign({}, x, { importe: 0, a_declarar: x.a_declarar == null ? null : 0 }); if (x.renglones) y.renglones = []; destino.push(y); }
                y.importe = Math.round((y.importe + x.importe) * 100) / 100; if (x.a_declarar != null) y.a_declarar += x.a_declarar;
                if (x.renglones) sumar(y.renglones, x.renglones, "tipo");
            });
        }
        var decl = [], total = 0, emi = { importe: 0, a_declarar: 0, renglones: [] };
        meses.forEach(function (x) {
            sumar(decl, x.declaracion, "clave"); total += x.total_a_declarar;
            if (!x.cfdi_ret) return;
            emi.importe += x.cfdi_ret.emitidas.importe; emi.a_declarar += x.cfdi_ret.emitidas.a_declarar;
            sumar(emi.renglones, x.cfdi_ret.emitidas.renglones, "renglon");
        });
        return { declaracion: decl, total: total, aparte: { emitidas: emi, total_con: total + emi.a_declarar } };
    }

    function panelDeclaracion() {
        var p = E.datos, varios = p.meses.length > 1;
        $("rf-filtros").innerHTML = "";
        // doblado, un mes sigue diciendo lo que hay que atender (lo sin tipo y las diferencias)
        function abierto(k) { return !varios || (E.decl[k] == null ? k === "todo" : E.decl[k]); }
        function titulo(k, texto) {
            return varios ? '<button type="button" class="rf-abre" data-abre-decl="' + k + '" aria-expanded="' + abierto(k) + '"><span aria-hidden="true">' + (abierto(k) ? "▾" : "▸") + "</span><strong>" + texto + "</strong></button>"
                : "<strong>" + texto + "</strong>";
        }
        var todo = varios ? todoElPeriodo(p.meses) : null;
        var retuvo = p.meses.some(function (x) { return x.total_a_declarar > 0; });
        $("rf-panel").innerHTML = (retuvo && p.obligacion_en_constancia === false ? '<p class="rf-aviso rf-aviso--amarillo">' + punto("amarillo") +
                "Su constancia no trae la obligación de enterar retenciones por servicios, arrendamiento o IVA, pero aquí hay por declarar. Revisa si hay que aumentarla en el SAT.</p>" : "") + (todo ? '<section class="rf-mes"><div class="rf-mes__cabeza">' + titulo("todo", "Todo el periodo") + "<small>" + p.meses.length + ' meses</small><b class="rf-mes__total">' + p0(todo.total) + "</b></div>" +
                (abierto("todo") ? tablaDecl(todo.declaracion, todo.total, todo.aparte, false) : "") + "</section>" : "") + p.meses.map(function (x) {
            var pc = x.por_clasificar.length ? '<p class="rf-aviso rf-aviso--rojo">' + punto("rojo") + "Sin tipo, no se puede declarar: " +
                x.por_clasificar.map(function (y) { return esc(y.nombre) + " " + m(y.importe); }).join(" · ") +
                ' <button type="button" class="rf-accion" data-ver-sin-tipo="1">Ver cuáles</button></p>' : "";
            var comp = x.comparacion && x.comparacion.conceptos.length ? '<p class="rf-aviso rf-aviso--amarillo">' +
                x.comparacion.conceptos.map(function (c) { return esc(c.concepto) + ": " + esc(c.texto); }).join("<br>") + "</p>" : "";
            var cierre = x.cierre ? "<small>" + esc(x.cierre.tipo) + (x.cierre.num_operacion ? " · operación " + esc(x.cierre.num_operacion) : "") +
                " · cerró " + esc(x.cierre.cerrado_por) + " el " + esc(dmy(x.cierre.cerrado_en)) + "</small>" :
                (x.acuse ? "<small>Acuse guardado" + (x.acuse.operacion ? " · operación " + esc(x.acuse.operacion) : "") + "</small>" : "");
            var cr = x.cfdi_ret, lista = function (arr) { return arr.length ? "<dl>" + arr.map(function (l) { return "<dt>" + esc(l.nombre) + "</dt><dd>" + m(l.importe) + "</dd>"; }).join("") + "</dl>" : "<p>Nada</p>"; };
            var teRet = x.emitidas.concat(!cr ? [] : [["ISR", cr.recibidas.isr], ["IVA", cr.recibidas.iva]].filter(function (y) { return y[1]; }).map(function (y) { return { nombre: y[0] + " en CFDI de Retenciones", importe: y[1] }; }));
            return '<section class="rf-mes"><div class="rf-mes__cabeza">' + titulo(x.mes, esc(may(x.nombre))) + "<small>vence " + esc(dmy(x.vence)) + "</small>" +
                etiquetaEstado(x) + cierre + '<span class="rf-mes__acciones">' + accionesMes(x, varios) + "</span>" + (varios ? '<b class="rf-mes__total">' + p0(x.total_a_declarar) + "</b>" : "") + "</div>" +
                pc + comp + (!abierto(x.mes) ? "" : tablaDecl(x.declaracion, x.total_a_declarar, cr, x.declaracion.some(function (c) { return c.en_acuse != null; })) +
                (cr && cr.nota ? '<p class="rf-nota rf-nota--ret">CFDI de Retenciones: ' + esc(cr.nota) + ' <button type="button" class="rf-accion" data-ver-lado="retenciones">Ver cuáles</button></p>' : "") +
                '<div class="rf-extra"><div><p class="rf-sub">Te retuvieron</p>' + lista(teRet) + "</div>" +
                '<div><p class="rf-sub">Cuadre con el papel de IVA</p><dl><dt>IVA retenido a enterar</dt><dd>' + m(x.cuadre_iva.recibidas_flujo) +
                "</dd><dt>IVA retenido por tus clientes</dt><dd>" + m(x.cuadre_iva.emitidas_flujo) + "</dd></dl></div>" +
                '<div><p class="rf-sub">Locales (otra declaración)</p>' + lista(x.locales) + "</div></div>") + "</section>";
        }).join("") + '<p class="rf-nota">Se declara el total de cada concepto redondeado a pesos (art. 20 CFF); los renglones van con centavos. Los nombres de los renglones son ' +
            "provisionales hasta copiarlos de la declaración. «Cuadre con el papel de IVA»: sin las marcas de la bóveda, es el mismo IVA retenido del papel de IVA, con centavos (sin redondear). " +
            "«En el acuse» dice qué conceptos trae el acuse guardado; cuánto se enteró de cada uno está en la Bóveda, que es solo de facturas: los CFDI de Retenciones no se comparan ahí.</p>";
        pintarPie(0, null, p.meses.length + (p.meses.length === 1 ? " mes" : " meses"));
    }

    /* ---------------- Detalle ---------------- */
    function filasDetalle() {
        var p = E.datos, d = E.det;
        var filas = d.lado === "retenciones" ? p.cfdi_retenciones.filas : d.lado === "emitidas" ? p.emitidas : (d.noCuentan ? p.no_cuentan : p.detalle);
        var q = plano(d.texto).trim();
        return filas.filter(function (f) {
            if (d.tipo === "_clasificar" && !f.por_clasificar) return false;
            if (d.tipo && d.tipo !== "_clasificar" && (d.lado === "retenciones" ? f.lado !== d.tipo : f.tipos.indexOf(d.tipo) < 0)) return false;
            if (d.impuesto === "ISR" && !f.isr_retenido) return false;
            if (d.impuesto === "IVA" && !f.iva_retenido) return false;
            if (d.avisos && !f.avisos) return false;
            if (q && plano([f.rfc, f.nombre, f.uuid, f.uuid_factura, f.serie_folio].join(" ")).indexOf(q) < 0) return false;
            return true;
        });
    }

    function panelDetalle() {
        var p = E.datos, d = E.det, cr = p.cfdi_retenciones, hayRet = cr && (cr.error || cr.filas.length);
        if (d.lado === "retenciones" && !hayRet) { d.lado = "recibidas"; d.tipo = ""; }      // otra empresa u otro periodo sin ellos
        var lados = [["recibidas", "Recibidas (a enterar)"], ["emitidas", "Emitidas (te retuvieron)"]].concat(hayRet ? [["retenciones", "CFDI de Retenciones"]] : []);
        var fichas = '<div class="xml-chips" role="group" aria-label="Lado">' + lados.map(function (l) {
            return '<button type="button" class="xml-chip' + (d.lado === l[0] ? " xml-chip--activo" : "") + '" aria-pressed="' + (d.lado === l[0]) + '" data-det-lado="' + l[0] + '">' + l[1] +
                (l[0] === "retenciones" && !cr.error ? "<span>" + cr.filas.length + "</span>" : "") + "</button>";
        }).join("") + "</div>";
        var impuesto = '<select data-det="impuesto" aria-label="Impuesto"><option value="">ISR e IVA</option><option value="ISR"' + (d.impuesto === "ISR" ? " selected" : "") +
            '>Solo ISR</option><option value="IVA"' + (d.impuesto === "IVA" ? " selected" : "") + ">Solo IVA</option></select>";
        var buscar = '<input type="search" data-det="texto" placeholder="RFC, nombre, UUID o folio" aria-label="Buscar" value="' + esc(d.texto) + '">';
        var avisos = '<label><input type="checkbox" data-det="avisos"' + (d.avisos ? " checked" : "") + "> Solo con avisos</label>";
        if (d.lado === "retenciones") {
            $("rf-filtros").innerHTML = fichas + (cr.error ? "" : impuesto + '<select data-det="tipo" aria-label="Quién retuvo"><option value="">Todas</option>' +
                [["emitida", "Tú (a enterar)"], ["recibida", "Te retuvieron"]].map(function (o) { return '<option value="' + o[0] + '"' + (d.tipo === o[0] ? " selected" : "") + ">" + o[1] + "</option>"; }).join("") +
                "</select>" + buscar + avisos);
            if (cr.error) { $("rf-panel").innerHTML = '<div class="rf-vacio">' + esc(cr.error) + "</div>"; pintarPie(0, null, " "); return; }
            tabla(cr.columnas, filasDetalle(), { totales: true, soloCuentan: true, vacio: "Nada con estos filtros." });
            $("rf-pie").insertAdjacentHTML("beforeend", "<span>En gris, las que no se suman (canceladas o que repiten una factura).</span>");
            return;
        }
        var nombres = d.lado === "emitidas" ? p.tipos_emitidas : p.tipos;
        var base = d.lado === "emitidas" ? p.emitidas : p.detalle.concat(p.no_cuentan);
        var tipos = {};
        base.forEach(function (f) { f.tipos.forEach(function (t) { tipos[t] = (tipos[t] || 0) + 1; }); });
        var sinTipo = base.filter(function (f) { return f.por_clasificar; }).length;
        // un tipo que ya no está en este periodo (o empresa) no se queda puesto sin verse
        if (d.tipo && !(d.tipo === "_clasificar" ? d.lado === "recibidas" && sinTipo : tipos[d.tipo])) d.tipo = "";
        $("rf-filtros").innerHTML = fichas + impuesto +
            '<select data-det="tipo" aria-label="Tipo"><option value="">Todos los tipos</option>' +
            (sinTipo && d.lado === "recibidas" ? '<option value="_clasificar"' + (d.tipo === "_clasificar" ? " selected" : "") + ">Sin tipo (" + sinTipo + ")</option>" : "") +
            Object.keys(nombres).filter(function (t) { return tipos[t]; }).map(function (t) {
                return '<option value="' + esc(t) + '"' + (d.tipo === t ? " selected" : "") + ">" + esc(nombres[t]) + " (" + tipos[t] + ")</option>";
            }).join("") + "</select>" +
            buscar + avisos +
            (d.lado === "recibidas" ? '<label><input type="checkbox" data-det="noCuentan"' + (d.noCuentan ? " checked" : "") + "> Las que no cuentan</label>" : "");
        var cols = d.lado === "emitidas" ? p.columnas[d.impuesto === "ISR" ? "emitidas_isr" : d.impuesto === "IVA" ? "emitidas_iva" : "emitidas"]
            : p.columnas[d.impuesto === "ISR" ? "detalle_isr" : d.impuesto === "IVA" ? "detalle_iva" : "detalle"];
        tabla(cols, filasDetalle(), { acciones: d.lado === "recibidas", totales: true, vacio: "Nada con estos filtros." });
    }

    /* ---------------- Debió retenerse ---------------- */
    function panelRevision() {
        var p = E.datos, r = E.rev;
        if (p.aviso_empresa) {
            $("rf-filtros").innerHTML = "";
            $("rf-panel").innerHTML = '<div class="rf-vacio">' + esc(p.aviso_empresa) + "</div>";
            pintarPie(0, null, "");
            return;
        }
        var con = p.revision.filter(function (f) { return f.gravedad; }).length;
        $("rf-filtros").innerHTML = '<label><input type="checkbox" data-rev="solo"' + (r.solo ? " checked" : "") + "> Solo con alertas (" + con + " de " + p.revision.length + ")</label>" +
            '<span class="xml-tenue">Compara lo retenido en cada factura recibida contra lo que debió retenerse, concepto por concepto (sin lo «no objeto»).</span>';
        tabla(p.columnas.revision, p.revision.filter(function (f) { return !r.solo || f.gravedad; }), { acciones: true, vacio: "Ninguna factura con alertas en este periodo." });
    }

    /* ---------------- Bóveda ---------------- */
    function panelBoveda() {
        var p = E.datos, b = p.boveda, escribe = puedeEscribir();
        var n = { meses: b.meses.length, cambios: b.cambios.length, pendientes: b.pendientes_pago.length, por_cancelar: b.por_cancelar.length, marcas: b.marcas.length };
        var opcionesInicio = (function () {
            var hoy = p.hoy.slice(0, 7), sal = [], y = +hoy.slice(0, 4), mm = +hoy.slice(5, 7);
            for (var i = 0; i < 24; i++) { var k = y + "-" + String(mm).padStart(2, "0"); sal.push(k); mm--; if (!mm) { mm = 12; y--; } }
            return '<option value="">Solo el periodo</option>' + sal.map(function (k) { return '<option value="' + k + '"' + (b.inicio === k ? " selected" : "") + ">" + may(nomMes(k)) + "</option>"; }).join("");
        })();
        $("rf-filtros").innerHTML = '<div class="xml-chips" role="group" aria-label="Qué ver de la bóveda">' + SUBS.map(function (s) {
            var on = E.sub === s[0];
            return '<button type="button" class="xml-chip' + (on ? " xml-chip--activo" : "") + '" aria-pressed="' + on + '" data-sub="' + s[0] + '">' + s[1] +
                (n[s[0]] != null ? "<span>" + n[s[0]] + "</span>" : "") + "</button>";
        }).join("") + "</div>" +
            (E.sub === "meses" ? '<label>Vigilar desde <select id="rf-inicio"' + (escribe ? "" : " disabled") + ">" + opcionesInicio + "</select></label>" : "");
        if (E.sub === "meses") {
            mesesBoveda(b);
            return;
        }
        if (E.sub === "nomina") return sueldosYAsimilados();
        if (E.sub === "cambios") return tabla(p.columnas.cambios, b.cambios, { vacio: "Ningún mes cerrado cambió después de su cierre." });
        if (E.sub === "pendientes") return tabla(p.columnas.pendientes, b.pendientes_pago, { acciones: true, totales: true, vacio: "Ninguna factura PPD con retención pendiente de pago (12 meses hacia atrás)." });
        if (E.sub === "por_cancelar") return tabla(p.columnas.por_cancelar, b.por_cancelar, { acciones: true, vacio: "Ninguna factura marcada «se va a cancelar»." });
        if (E.sub === "marcas") return tabla(p.columnas.marcas, b.marcas, { acciones: true, vacio: "Sin marcas." });
        if (E.sub === "historial") {
            if (!E.historial) {
                $("rf-panel").innerHTML = '<div class="rf-vacio">Cargando…</div>';
                var rfc = E.rfc;
                apiJSON("/api/ret-facturas/historial?rfc=" + encodeURIComponent(rfc)).then(function (h) {
                    if (E.rfc !== rfc || E.tab !== "boveda" || E.sub !== "historial") return;
                    E.historial = h.eventos; panelBoveda();
                }).catch(function (e) { if (E.rfc === rfc) $("rf-panel").innerHTML = '<div class="rf-vacio">' + esc(e.message) + "</div>"; });
                return;
            }
            return tabla([{ clave: "cuando_txt", titulo: "Cuándo", tipo: "texto" }, { clave: "quien", titulo: "Quién", tipo: "texto" }, { clave: "que", titulo: "Qué", tipo: "texto" },
                          { clave: "uuid", titulo: "UUID", tipo: "uuid" }, { clave: "nota", titulo: "Nota", tipo: "texto" }],
                E.historial.map(function (e) { return Object.assign({}, e, { cuando_txt: dmy(e.cuando) + " " + String(e.cuando || "").slice(11, 16) }); }), { vacio: "Nadie ha marcado ni cerrado nada todavía." });
        }
    }

    /* 28-dic-2026 (el dueño: «como el SAT, que dice total en CFDI, total enterado, diferencia»). Un mes por renglón; al abrirlo, sus conceptos.
       Sin acuse ni cierre, «Enterado» va con raya: no hay nada registrado. «Sin leer»: el acuse está, pero su importe no se pudo asegurar. */
    /* 29-dic-2026 (el dueño: «haz que la Bóveda avise de las PPD sin complemento»): se enteró de más y es justo la retención de una PPD que ese mes
       no cuenta aquí. Se dice cuál y por qué, y desde ahí se marca en qué mes se enteró. */
    function pistaPpd(x, y) {
        if (!(y.ppd || []).length) return "";
        return '<tr class="rf-pista"><td colspan="8"><div class="rf-pista__caja"><strong>' + esc(y.ppd_titulo) + "</strong>" + y.ppd.map(function (f) {
            return '<div class="rf-pista__fila"><span><b>' + esc(f.folio) + "</b> de " + esc(f.quien) + " · " + m(f.importe) + " · " + esc(f.porque) + "</span>" +
                (puedeEscribir() ? '<button type="button" class="rf-accion" data-enterada="' + esc(f.uuid) + '" data-mes="' + x.mes + '">Ya se enteró en ' + esc(nomMes(x.mes).split(" ")[0]) + "</button>" : "") + "</div>";
        }).join("") + "</div></td></tr>";
    }

    function mesesBoveda(b) {
        function dif(x, vencido) {
            if (x == null) return "";
            return Math.abs(x) > 1 ? '<span class="' + (x > 0 && vencido ? "rf-rojo" : "") + '">' + p0(x) + "</span>" : p0(x);
        }
        function enterado(v, hay) { return v == null ? "Sin leer" : hay ? p0(v) : "—"; }
        var filas = b.meses.slice().reverse();
        $("rf-panel").innerHTML = '<table class="rf-tabla rf-boveda"><thead><tr><th>Mes</th><th class="rf-num">Total en CFDI</th>' +
            '<th class="rf-num">Enterado</th><th class="rf-num">Diferencia</th><th>Estado</th><th>Vence</th><th>Cierre o acuse</th><th aria-label="Acciones"></th></tr></thead><tbody>' +
            filas.map(function (x) {
                var ab = !!E.abiertos[x.mes], con = x.contra.filter(function (y) { return y.cfdi || y.enterado || y.enterado == null; }), rojo = x.estado !== "abierto", ppd = x.contra.some(function (y) { return (y.ppd || []).length; });
                var de = x.cierre ? x.cierre.tipo + (x.cierre.num_operacion ? " · op. " + x.cierre.num_operacion : "") + " · " + x.cierre.cerrado_por
                    : x.acuse ? "Acuse" + (x.acuse.operacion ? " · op. " + x.acuse.operacion : "") : "";
                return "<tr><td>" + (con.length ? '<button type="button" class="rf-abre" data-abre="' + x.mes + '" aria-expanded="' + ab + '"><span aria-hidden="true">' + (ab ? "▾" : "▸") + "</span>" + esc(may(x.nombre)) + "</button>" : '<span class="rf-abre">' + esc(may(x.nombre)) + "</span>") +
                    '</td><td class="rf-num">' + p0(x.total_a_declarar) + '</td><td class="rf-num">' + enterado(x.enterado, x.registrado) + '</td><td class="rf-num">' + (ppd ? '<span title="Coincide con una factura PPD: abre el mes">' + punto("amarillo") + "</span>" : "") + dif(x.diferencia, rojo) +
                    "</td><td>" + etiquetaEstado(x) + (x.por_clasificar ? ' <span class="rf-rojo">+ ' + m(x.por_clasificar) + " sin tipo</span>" : "") +
                    (ppd ? ' <button type="button" class="rf-accion" data-abre="' + x.mes + '" data-pista>' + (ab ? "Ocultar PPD" : "Ver PPD") + "</button>" : "") + "</td><td>" + esc(dmy(x.vence)) + '</td><td class="rf-largo" title="' + esc(de) + '">' + esc(de) + "</td><td>" + accionesMes(x, true) + "</td></tr>" +
                    (ab ? con.map(function (y) {
                        return '<tr class="rf-renglon"><td>' + esc(CORTOS[y.clave] || y.concepto) + '</td><td class="rf-num">' + p0(y.cfdi) + '</td><td class="rf-num">' + enterado(y.enterado, x.registrado) + '</td><td class="rf-num">' + dif(y.diferencia, rojo) +
                            '</td><td colspan="4">' + (y.enterado == null ? "El acuse no se pudo leer" : y.fuente ? "Según " + (y.fuente === "Acuse" ? "el acuse" : "el cierre") : "") + "</td></tr>" + pistaPpd(x, y);
                    }).join("") : "");
            }).join("") + "</tbody></table>";
        pintarPie(filas.length, null);
    }

    /* Lo del visor de nómina del SAT que ya se leyó (Visores › Nómina): se pide al abrir la ficha, no con el papel. */
    function sueldosYAsimilados() {
        if (!E.nomina) {
            var rfc = E.rfc, datos = E.datos;
            $("rf-panel").innerHTML = '<div class="rf-vacio">Cargando…</div>'; pintarPie(0, null, " ");
            apiJSON("/api/ret-facturas/nomina?rfc=" + encodeURIComponent(rfc) + "&meses=" + datos.boveda.meses.map(function (x) { return x.mes; }).join(",")).then(function (n) {
                if (E.datos !== datos) return;                 // cambió de empresa o de periodo mientras llegaba (lección 331)
                E.nomina = n;
                if (E.tab === "boveda" && E.sub === "nomina") panelBoveda();
            }).catch(function (e) { if (E.datos === datos && E.tab === "boveda" && E.sub === "nomina") $("rf-panel").innerHTML = '<div class="rf-vacio">' + esc(e.message) + "</div>"; });
            return;
        }
        var n = E.nomina, visor = '<a class="xml-enlace" href="/herramientas/visores/?rfc=' + encodeURIComponent(E.rfc) + '">Visores › Nómina</a>';
        tabla(n.columnas, n.filas.map(function (f) { return Object.assign({}, f, { mes: may(nomMes(f.mes)) }); }), {
            vacio: n.sin_lectura.length ? "No hay recibos de nómina con ISR en estos meses y falta leer el visor del SAT." : "Sin ISR de sueldos ni de asimilados en estos meses." });
        var fechas = Object.keys(n.lecturas).map(function (a) { return a + ", leído el " + dmy(n.lecturas[a]); });
        $("rf-pie").insertAdjacentHTML("beforeend", "<span>" + (fechas.length ? "SAT: " + esc(fechas.join(" · ")) + ". " : "") +
            (n.sin_lectura.length ? "Falta leer " + esc(n.sin_lectura.join(" y ")) + " en " + visor : fechas.length ? "Para actualizarlo: " + visor : "") + "</span>");
    }

    /* ---------------- Alertas ---------------- */
    function panelAlertas() {
        var p = E.datos, g = E.ale.grav;
        $("rf-filtros").innerHTML = '<div class="xml-chips" role="group" aria-label="Gravedad">' + [["", "Todas"], ["rojo", "Rojas"], ["amarillo", "Amarillas"], ["info", "Informativas"]].map(function (x) {
            var n = x[0] ? p.conteo_alertas[x[0]] : p.alertas.length;
            return '<button type="button" class="xml-chip' + (g === x[0] ? " xml-chip--activo" : "") + '" aria-pressed="' + (g === x[0]) + '" data-grav="' + x[0] + '">' + x[1] + "<span>" + n + "</span></button>";
        }).join("") + "</div>";
        var lista = p.alertas.filter(function (a) { return !g || a.gravedad === g; });
        var pag = paginar(lista);
        $("rf-panel").innerHTML = lista.length ? '<ul class="rf-alertas">' + pag.filas.map(function (a) {
            return "<li>" + punto(a.gravedad) + '<span style="flex:1;min-width:0">' + esc(a.texto) + "</span>" + (a.mes ? "<small>" + esc(nomMes(a.mes)) + "</small>" : "") + "</li>";
        }).join("") + "</ul>" : '<div class="rf-vacio">Sin alertas.</div>';
        pintarPie(lista.length, pag);
    }

    /* ------------------------------------------------------------ bóveda: marcas y cierres */
    function cerrarMenus() {
        var x = document.querySelector(".rf-menu");
        if (x) x.remove();
    }

    function marcasDe(uuid) { return (E.datos.boveda.marcas || []).filter(function (x) { return x.uuid.toUpperCase() === String(uuid).toUpperCase(); }); }

    function abrirMenu(boton) {
        cerrarMenus();
        var uuid = boton.dataset.menu, ms = marcasDe(uuid);
        var f = (E.datos.detalle.concat(E.datos.no_cuentan)).find(function (x) { return x.uuid_factura === uuid; });
        var tiene = function (t) { return ms.some(function (x) { return x.tipo === t; }); };
        var ops = [];
        if (!tiene("enterada")) ops.push(["enterada", "Ya se enteró en un mes…"]);
        if (!tiene("cancelar")) ops.push(["cancelar", "Se va a cancelar"]);
        if (!tiene("no_aplica")) ops.push(["no_aplica", "No aplica (ya la revisé)"]);
        // (revisión de Fable, 21-dic-2026) también lo que el sistema ya clasificó: el tipo sale de la tasa, el régimen y las palabras
        // del concepto, y puede no ser el bueno (una renta que factura una 612); antes solo se ofrecía a lo «sin tipo»
        if (f || tiene("clasificacion")) ops.push(["clasificacion", f && f.por_clasificar ? "Clasificar el tipo…" : "Cambiar el tipo…"]);
        ms.forEach(function (x) { ops.push(["quitar:" + x.id, "Quitar «" + x.tipo_texto + "»"]); });
        var menu = document.createElement("div");
        menu.className = "rf-menu"; menu.setAttribute("role", "menu");
        menu.innerHTML = ops.map(function (o) { return '<button type="button" role="menuitem" data-op="' + esc(o[0]) + '" data-uuid="' + esc(uuid) + '">' + esc(o[1]) + "</button>"; }).join("");
        document.body.appendChild(menu);
        var r = boton.getBoundingClientRect();
        menu.style.top = (window.scrollY + r.bottom + 4) + "px";
        if (window.innerWidth > 640) menu.style.left = Math.max(12, window.scrollX + r.left) + "px";
        var primero = menu.querySelector("button"); if (primero) primero.focus();
    }

    function abrirDialogo(cfg) {
        var d = $("dlg-rf");
        E.dlg = cfg;
        $("rf-dlg-titulo").textContent = cfg.titulo;
        $("rf-dlg-sub").textContent = cfg.sub || "";
        $("rf-dlg-cuerpo").innerHTML = cfg.cuerpo;
        $("rf-dlg-error").textContent = "";
        $("rf-dlg-ok").textContent = cfg.boton || "Guardar";
        $("rf-dlg-ok").disabled = false;
        if (!d.open) d.showModal();
        var x = d.querySelector(".fc-modal__cuerpo select, .fc-modal__cuerpo input"); if (x) x.focus();
    }

    function opcionesMes(sel) {
        var hoy = E.datos.hoy.slice(0, 7), y = +hoy.slice(0, 4), mm = +hoy.slice(5, 7), sal = "";
        // un mes más viejo que la lista (una marca pedida desde la Bóveda) también se ofrece: si no, quedaba elegido el actual
        var viejo = y * 12 + mm - 24;
        if (sel && +sel.slice(0, 4) * 12 + +sel.slice(5, 7) <= viejo) sal = '<option value="' + sel + '" selected>' + may(nomMes(sel)) + "</option>";
        for (var i = 0; i < 24; i++) { var k = y + "-" + String(mm).padStart(2, "0"); sal += '<option value="' + k + '"' + (k === sel ? " selected" : "") + ">" + may(nomMes(k)) + "</option>"; mm--; if (!mm) { mm = 12; y--; } }
        return sal;
    }

    function dialogoMarca(op, uuid, mes) {
        var rfc = E.rfc, corto = String(uuid).slice(0, 8);
        if (op.indexOf("quitar:") === 0) {
            return enviar("DELETE", "/api/ret-facturas/marcas/" + encodeURIComponent(op.slice(7)) + "?rfc=" + encodeURIComponent(rfc), null, "Marca quitada.");
        }
        var nota = '<label>Nota (opcional)<textarea id="rf-nota" maxlength="300"></textarea></label>';
        if (op === "enterada") {
            abrirDialogo({ titulo: "Ya se enteró", sub: "Factura " + corto + ". Lo que falte de ella cuenta en ese mes y sus pagos después ya no.",
                cuerpo: '<label>Mes en que se enteró<select id="rf-periodo">' + opcionesMes(mes || E.datos.periodos[E.datos.periodos.length - 1]) + "</select></label>" + nota,
                enviar: function () { return { metodo: "POST", ruta: "/api/ret-facturas/marcas", cuerpo: { rfc: rfc, uuid: uuid, tipo: "enterada", periodo: $("rf-periodo").value, nota: $("rf-nota").value } }; } });
        } else if (op === "cancelar") {
            abrirDialogo({ titulo: "Se va a cancelar", sub: "Factura " + corto + ". Deja de contar y sale en rojo hasta que el SAT la tenga cancelada.", cuerpo: nota,
                enviar: function () { return { metodo: "POST", ruta: "/api/ret-facturas/marcas", cuerpo: { rfc: rfc, uuid: uuid, tipo: "cancelar", nota: $("rf-nota").value } }; } });
        } else if (op === "no_aplica") {
            abrirDialogo({ titulo: "No aplica", sub: "Factura " + corto + ". Calla sus alertas de «Debió retenerse».", cuerpo: nota,
                enviar: function () { return { metodo: "POST", ruta: "/api/ret-facturas/marcas", cuerpo: { rfc: rfc, uuid: uuid, tipo: "no_aplica", nota: $("rf-nota").value } }; } });
        } else if (op === "clasificacion") {
            var el = E.datos.tipos_elegibles, t = E.datos.tipos;
            var sel = function (imp) { return '<select id="rf-' + imp + '"><option value="">Sin cambiar</option>' + el[imp].map(function (k) { return '<option value="' + k + '">' + esc(t[k]) + "</option>"; }).join("") + "</select>"; };
            abrirDialogo({ titulo: "Clasificar el tipo", sub: "Factura " + corto + ". A qué renglón de la declaración va su retención.",
                cuerpo: "<label>ISR" + sel("ISR") + "</label><label>IVA" + sel("IVA") + "</label>" + nota,
                enviar: function () {
                    var v = {}; if ($("rf-ISR").value) v.ISR = $("rf-ISR").value; if ($("rf-IVA").value) v.IVA = $("rf-IVA").value;
                    return { metodo: "POST", ruta: "/api/ret-facturas/marcas", cuerpo: { rfc: rfc, uuid: uuid, tipo: "clasificacion", valor: v, nota: $("rf-nota").value } };
                } });
        }
    }

    function dialogoCierre(mes, tipo) {
        var rfc = E.rfc;
        abrirDialogo({ titulo: tipo === "Complementaria" ? "Registrar complementaria" : "Cerrar el mes", sub: may(nomMes(mes)) + ". Guarda lo que cuenta hoy: si después llega o se cancela algo, la bóveda avisa. No presenta nada.",
            boton: tipo === "Complementaria" ? "Registrar" : "Cerrar el mes",
            cuerpo: '<label>Número de operación del acuse<input id="rf-op" maxlength="40" inputmode="numeric" autocomplete="off"></label>' +
                '<label>Fecha de presentación<input id="rf-fecha" type="date"></label><label>Nota (opcional)<textarea id="rf-nota" maxlength="300"></textarea></label>',
            enviar: function () {
                return { metodo: "POST", ruta: "/api/ret-facturas/cierres", cuerpo: { rfc: rfc, mes: mes, tipo: tipo, reemplazar: tipo === "Complementaria",
                    num_operacion: $("rf-op").value, fecha_presentacion: $("rf-fecha").value || null, nota: $("rf-nota").value } };
            } });
    }

    async function enviar(metodo, ruta, cuerpo, listo) {
        var rfc = E.rfc;
        try {
            await api(ruta, { method: metodo, headers: cuerpo ? { "Content-Type": "application/json" } : {}, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
        } catch (e) {
            if (e.status === 409 && rfc === E.rfc) cargar();     // lo que se ve ya no era lo de ahora: se vuelve a pedir
            throw e;
        }
        if (rfc === E.rfc) { avisar(listo || "Listo."); cargar(); }
    }

    async function aceptarDialogo() {
        var cfg = E.dlg, b = $("rf-dlg-ok");
        if (!cfg || b.disabled) return;
        var x = cfg.enviar();
        if (x.cuerpo && x.cuerpo.tipo === "clasificacion" && !Object.keys(x.cuerpo.valor).length) { $("rf-dlg-error").textContent = "Elige el tipo de ISR o de IVA."; return; }
        b.disabled = true; $("rf-dlg-error").textContent = "";
        try {
            await enviar(x.metodo, x.ruta, x.cuerpo, "Guardado.");
            $("dlg-rf").close(); E.dlg = null;
        } catch (e) { $("rf-dlg-error").textContent = e.message; }
        b.disabled = false;
    }

    /* ------------------------------------------------------------ acciones */
    async function exportar() {
        var b = $("btn-excel"), t = b.innerHTML;
        if (!E.datos || b.disabled) return;
        b.disabled = true; b.innerHTML = "<b>⏳</b>Generando…";
        try {
            var resp = await api("/api/ret-facturas/excel?" + E.pedido);
            var mt = /filename="?([^";]+)"?/.exec(resp.headers.get("Content-Disposition") || "");
            Fiscontable.guardarArchivo(await resp.blob(), mt ? mt[1] : E.rfc + "_Retenciones-Facturas.xlsx");
        } catch (e) { avisar(e.message); }
        b.disabled = !E.datos; b.innerHTML = t;
    }

    function irA(tab) {
        E.tab = tab; E.pagina = 1;
        Fiscontable.url({ vista: tab });
        pintarPestanas(); pintarPanel();
    }

    function eventos() {
        // abrir primero y luego pintar: el buscador común pone el foco y fija el alto con el menú ya abierto
        $("btn-empresa").addEventListener("click", function (e) { e.stopPropagation(); var mn = $("menu-empresa"); if (mn.hidden) { mn.hidden = false; pintarMenu(); } else mn.hidden = true; });
        $("menu-empresa").addEventListener("click", async function (e) {
            e.stopPropagation();
            var b = e.target.closest("[data-rfc]"); if (!b) return;
            $("menu-empresa").hidden = true;
            var c = E.empresas.find(function (x) { return x.rfc === b.dataset.rfc; });
            if (c && c.registrado && (!E.empresa || E.empresa.rfc !== c.rfc)) await Fiscontable.elegirEmpresa(c.rfc);
            else abrirEmpresa(b.dataset.rfc);
        });
        document.addEventListener("click", function (e) {
            $("menu-empresa").hidden = true;
            if (!e.target.closest(".rf-menu") && !e.target.closest("[data-menu]")) cerrarMenus();
        });
        document.addEventListener("keydown", function (e) {
            if (e.key !== "Escape") return;
            if (document.querySelector(".rf-menu")) { cerrarMenus(); return; }
            if (!$("menu-empresa").hidden) $("menu-empresa").hidden = true;
        });
        $("sin-empresa").addEventListener("click", function (e) {
            if (e.target.closest("[data-elegir]")) { e.stopPropagation(); $("menu-empresa").hidden = false; pintarMenu(); }
        });
        $("pestanas").addEventListener("click", function (e) { var b = e.target.closest("[data-tab]"); if (b && E.datos) irA(b.dataset.tab); });
        document.querySelector(".rf-pagina").addEventListener("click", function (e) {
            var b = e.target.closest("[data-ir]"); if (b && E.datos) { irA(b.dataset.ir); return; }
            if (!E.datos) return;
            if ((b = e.target.closest("[data-pagina]"))) { E.pagina += +b.dataset.pagina; pintarPanel(); $("rf-panel").scrollTop = 0; return; }
            if ((b = e.target.closest("[data-det-lado]"))) { E.det.lado = b.dataset.detLado; E.det.tipo = ""; E.pagina = 1; pintarPanel(); return; }
            // las cifras de arriba abren lo suyo, sin los filtros de antes
            if ((b = e.target.closest("[data-ver-imp], [data-ver-lado]"))) {
                E.det = { lado: b.dataset.verLado || "recibidas", impuesto: b.dataset.verImp || "", tipo: "", texto: "", avisos: false, noCuentan: false }; irA("detalle"); return;
            }
            if ((b = e.target.closest("[data-ver-sub]"))) { E.sub = b.dataset.verSub; irA("boveda"); return; }
            if ((b = e.target.closest("[data-abre-decl]"))) {
                var cual = b.dataset.abreDecl; E.decl[cual] = b.getAttribute("aria-expanded") !== "true"; pintarPanel();
                b = document.querySelector('[data-abre-decl="' + cual + '"]'); if (b) b.focus({ preventScroll: true });
                return;
            }
            if ((b = e.target.closest("[data-abre]"))) {
                var mesAb = b.dataset.abre; E.abiertos[mesAb] = !E.abiertos[mesAb]; pintarPanel();
                b = document.querySelector('[data-abre="' + mesAb + '"]' + (b.hasAttribute("data-pista") ? "[data-pista]" : "")); if (b) b.focus({ preventScroll: true });
                return;
            }
            if ((b = e.target.closest("[data-sub]"))) { E.sub = b.dataset.sub; E.pagina = 1; pintarPanel(); return; }
            if ((b = e.target.closest("[data-grav]"))) { E.ale.grav = b.dataset.grav; E.pagina = 1; pintarPanel(); return; }
            if ((b = e.target.closest("[data-ver-sin-tipo]"))) { E.det = { lado: "recibidas", impuesto: "", tipo: "_clasificar", texto: "", avisos: false, noCuentan: false }; irA("detalle"); return; }
            if ((b = e.target.closest("[data-menu]"))) { e.stopPropagation(); abrirMenu(b); return; }
            if ((b = e.target.closest("[data-enterada]"))) { if (puedeEscribir()) dialogoMarca("enterada", b.dataset.enterada, b.dataset.mes); return; }
            if ((b = e.target.closest("[data-cerrar]"))) { if (puedeEscribir()) dialogoCierre(b.dataset.cerrar, b.dataset.tipo); return; }
            if ((b = e.target.closest("[data-reabrir]"))) {
                if (!puedeEscribir()) return;
                var mes = b.dataset.mes, id = b.dataset.reabrir;
                Promise.resolve(Fiscontable.preguntar ? Fiscontable.preguntar("¿Reabrir " + nomMes(mes) + "? El cierre queda en el historial.") : window.confirm("¿Reabrir " + nomMes(mes) + "?")).then(function (si) {
                    if (si) enviar("DELETE", "/api/ret-facturas/cierres/" + encodeURIComponent(id) + "?rfc=" + encodeURIComponent(E.rfc), null, "Mes reabierto.").catch(function (er) { avisar(er.message); });
                });
            }
        });
        document.addEventListener("click", function (e) {
            var b = e.target.closest(".rf-menu [data-op]"); if (!b) return;
            var op = b.dataset.op, uuid = b.dataset.uuid;
            cerrarMenus();
            var r = dialogoMarca(op, uuid);
            if (r && r.catch) r.catch(function (er) { avisar(er.message); });
        });
        $("rf-filtros").addEventListener("change", function (e) {
            var x = e.target;
            if (x.dataset.det) { E.det[x.dataset.det] = x.type === "checkbox" ? x.checked : x.value; E.pagina = 1; pintarPanel(); return; }
            if (x.dataset.rev) { E.rev.solo = x.checked; E.pagina = 1; pintarPanel(); return; }
            if (x.id === "rf-inicio" && puedeEscribir()) {
                x.disabled = true;
                enviar("PUT", "/api/ret-facturas/config", { rfc: E.rfc, inicio: x.value || null }, "Guardado: la bóveda vigila desde " + (x.value ? nomMes(x.value) : "el periodo") + ".")
                    .catch(function (er) { avisar(er.message); x.disabled = false; });
            }
        });
        var tBusca = null;
        $("rf-filtros").addEventListener("input", function (e) {
            if (e.target.dataset.det !== "texto") return;
            var v = e.target.value;
            clearTimeout(tBusca);
            tBusca = setTimeout(function () {
                E.det.texto = v; E.pagina = 1;
                var pos = e.target.selectionStart;
                pintarPanel();
                var nuevo = document.querySelector('[data-det="texto"]'); if (nuevo) { nuevo.focus(); try { nuevo.setSelectionRange(pos, pos); } catch (er) { /* nada */ } }
            }, 250);
        });
        $("btn-excel").addEventListener("click", exportar);
        $("btn-iva").addEventListener("click", function (e) {
            e.preventDefault();
            var q = new URLSearchParams();
            if (E.P && E.P.hayEleccion()) {
                var o = Fiscontable.periodoAUrl(E.P.estado(), E.P.porFechas());
                Object.keys(o).forEach(function (k) { if (o[k]) q.set(k, o[k]); });
            }
            location.href = "/herramientas/iva/" + (q.toString() ? "?" + q.toString() : "");
        });
        $("dlg-rf").addEventListener("click", function (e) { if (e.target.closest("[data-rf-cerrar]")) { $("dlg-rf").close(); E.dlg = null; } });
        $("rf-dlg-ok").addEventListener("click", aceptarDialogo);
    }

    document.addEventListener("DOMContentLoaded", iniciar);
})();
