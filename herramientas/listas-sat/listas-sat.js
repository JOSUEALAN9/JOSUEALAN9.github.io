/*
 * herramientas/listas-sat/listas-sat.js — Listas del SAT (como Mi Admin).
 *
 * De la empresa activa: sus CFDI cuyo proveedor o cliente aparece en alguna
 * lista del SAT. Pestaña "General" (con la columna "Encontrado en") y una
 * pestaña por lista, que solo aparece si tiene algo en el periodo. El
 * periodo funciona igual que en Administración de XML.
 *
 * Son pocos CFDI: se piden todos una vez y el periodo, las pestañas y la
 * búsqueda se aplican aquí.
 *
 * 2-dic-2026 (pase 48 G, el dueño: «que me las agrupe por proveedor, y su total por cada proveedor»): abre en «Por
 * proveedor» (un renglón por proveedor o cliente con Subtotal, IVA y Total en pesos; al picarlo se despliegan sus CFDI) y
 * se cambia a «Por CFDI» (la tabla de antes, con Subtotal e IVA). Los importes en pesos y si un CFDI suma los manda el
 * servidor con la regla de la hoja «Hallazgos» del Excel (modulos/listas_sat/excel.py); aquí solo se suman.
 */
(function () {
    "use strict";
    var API = Fiscontable.API;
    var esc = Fiscontable.escapar;
    var $ = function (id) { return document.getElementById(id); };
    var GRAVEDAD = { grave: "Grave", alerta: "Revisar", informativo: "Informativo" };
    var TIPO = { I: "Ingreso", E: "Egreso", P: "Pago", T: "Traslado", N: "Nómina" };
    var MAX_ACUSES = 300;

    var E = {
        empresa: null, periodoGeneral: null, contribuyentes: [], rfc: null, datos: null,
        P: null, porDia: {}, cargado: null,
        pestana: "", rol: "", informativos: false,
        filas: [], seleccion: new Set(),
        vista: "proveedor", abiertos: new Set()         // (pase 48 G) siempre abre «Por proveedor»; abiertos: los proveedores desplegados
    };

    async function api(ruta, opciones) {
        var resp = await fetch(API + ruta, Object.assign({ credentials: "include" }, opciones || {}));
        if (!resp.ok) throw new Error(await Fiscontable.leerError(resp));
        return resp;
    }
    async function apiJSON(ruta, opciones) { return (await api(ruta, opciones)).json(); }
    function postJSON(ruta, cuerpo) {
        return api(ruta, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
    }

    function aviso(texto, error) {
        if (window.Fiscontable && Fiscontable.avisoBien && Fiscontable.avisoBien($("aviso"), texto, error ? false : undefined, true)) return; 
        var a = $("aviso");
        a.textContent = texto || "";
        a.className = "ls-aviso" + (error ? " ls-aviso--error" : "");
        a.hidden = !texto;
    }

    function descargar(resp, porDefecto) {
        return resp.blob().then(function (blob) {
            var m = /filename="?([^";]+)"?/i.exec(resp.headers.get("Content-Disposition") || "");
            Fiscontable.guardarArchivo(blob, m ? m[1] : porDefecto);
        });
    }

    function dmy(iso) { return iso ? iso.slice(8, 10) + "/" + iso.slice(5, 7) + "/" + iso.slice(0, 4) : ""; }
    function dinero(v) { return Number(v || 0).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
    function hace(iso) {
        if (!iso) return "";
        var t = new Date(/([zZ]|[+-]\d\d:\d\d)$/.test(iso) ? iso : iso + "Z");
        var min = Math.round((Date.now() - t) / 60000);
        if (min < 60) return "hace " + Math.max(min, 1) + " min";
        var h = Math.round(min / 60);
        return h < 48 ? "hace " + h + " h" : "hace " + Math.round(h / 24) + " días";
    }

    function sello(h, corto) {
        var fecha = h.fecha ? " · " + (h.fecha_tipo || "") + " " + dmy(h.fecha) : "";
        return '<span class="ls-sello ls-sello--' + h.gravedad + '" title="' + esc(h.descripcion + ": " + h.situacion + fecha + " · " + GRAVEDAD[h.gravedad]) + '">' +
            esc(h.nombre_lista) + (corto ? "" : ": " + esc(h.situacion)) + "</span>";
    }

    // ------------------------------------------------------------ empresa
    async function iniciar() {
        if (!(await Fiscontable.exigirModulo("validador"))) return;
        E.P = FCPeriodoMeses.crear({ contenedor: $("periodo-ls"), alCambiar: function () { alCambiarPeriodo(); }, conBoton: true });
        prepararEventos();
        cargarEstado();
        E.empresa = await Fiscontable.empresaActiva();
        E.periodoGeneral = await Fiscontable.periodoActivo();
        try { E.contribuyentes = await apiJSON("/api/xml/contribuyentes"); } catch (e) { aviso(e.message, true); }
        var q = new URLSearchParams(location.search);
        if (q.get("empresa")) {
            E.pedido = { anio: q.get("anio") || "", meses: (q.get("meses") || "").split(",").filter(function (m) { return /^\d\d$/.test(m); }),
                         desde: q.get("desde") || "", hasta: q.get("hasta") || "" };
        }
        await abrirEmpresa(q.get("empresa") || (E.empresa && E.empresa.rfc));
        window.addEventListener("fiscontable:empresa", function (e) { E.empresa = e.detail; abrirEmpresa(e.detail && e.detail.rfc); });
        if (window.FCProgramacion) FCProgramacion.linea({ modulo: "listas", contenedor: $("linea-programa") });
        window.addEventListener("fiscontable:periodo", function (e) {
            E.periodoGeneral = e.detail;
            if (!E.rfc || !e.detail) return;
            E.P.poner({ anio: e.detail.slice(0, 4), meses: [e.detail.slice(5, 7)] });
            alCambiarPeriodo();
        });
    }

    function nombreDe(rfc) {
        if (E.empresa && E.empresa.rfc === rfc) return E.empresa.alias || rfc;
        var c = E.contribuyentes.find(function (x) { return x.rfc === rfc; });
        return (c && (c.alias || c.nombre)) || rfc;
    }

    function pintarEncabezado() {
        $("empresa-etiqueta").textContent = E.rfc ? "Empresa · " + E.rfc : "Empresa";
        $("empresa-titulo").textContent = E.rfc ? nombreDe(E.rfc) : "Elegir empresa";
        $("btn-empresa").classList.toggle("ctx-campo--vacio", !E.rfc);
    }

    function pintarMenuEmpresa() {
        var activa = E.empresa ? E.empresa.rfc : null;
        $("menu-empresa").innerHTML = '<div class="xml-otra__grupo">Empresas con XML</div>' +
            (E.contribuyentes.length ? E.contribuyentes.map(function (c) {
                return '<button type="button" data-rfc="' + esc(c.rfc) + '"' + (c.rfc === E.rfc ? ' class="xml-activa"' : "") + ">" +
                    esc(c.alias || c.nombre || c.rfc) + " <span>" + esc(c.rfc) + (c.rfc === activa ? " · empresa activa" : "") +
                    " · " + Number(c.total || 0).toLocaleString("es-MX") + " XML</span></button>";
            }).join("") : '<p class="xml-otra__nota">Todavía no hay XML cargados.</p>') +
            '<div class="xml-separador"></div><button type="button" data-ir="/herramientas/xml/">Agregar XML <span>En Administración de XML</span></button>';
    }

    async function elegirDelMenu(b) {
        $("menu-empresa").hidden = true;
        if (b.dataset.ir) { location.href = b.dataset.ir; return; }
        var rfc = b.dataset.rfc;
        var registrada = (await apiJSON("/api/clientes").catch(function () { return []; })).some(function (c) { return c.rfc === rfc; });
        if (registrada && (!E.empresa || E.empresa.rfc !== rfc)) await Fiscontable.elegirEmpresa(rfc);   // la barra avisa y se recarga automáticamente
        else abrirEmpresa(rfc);
    }

    async function abrirEmpresa(rfc) {
        E.rfc = rfc || null;
        E.datos = vacio(); E.cargado = null; limpiarSel(); E.pestana = ""; E.abiertos.clear(); if (t) { t.limpiar(); tp.limpiar(); }
        pintarEncabezado();
        var c = rfc && E.contribuyentes.find(function (x) { return x.rfc === rfc; });
        if (!c) { mostrarVacio(); return; }
        $("sin-empresa").hidden = true;
        $("contenido").hidden = false;
        // Los cuadros dicen cuántos XML hay por mes (sin abrirlos); los CFDI se leen solo del periodo elegido
        try { E.porDia = (await apiJSON("/api/listas-sat/conteos?rfc=" + encodeURIComponent(rfc))).xml_por_dia || {}; }
        catch (e) { E.porDia = {}; }
        if (E.rfc !== rfc) return;
        var porMes = {};
        Object.keys(E.porDia).forEach(function (d) { porMes[d.slice(0, 7)] = (porMes[d.slice(0, 7)] || 0) + E.porDia[d]; });
        E.P.conteos(porMes);
        var pedido = E.pedido; E.pedido = null;         // lo que mandó Administración de XML o Conciliación
        var actual = E.P.hayEleccion() ? E.P.estado() : null;      // al cambiar de empresa se queda el periodo que veías
        if (pedido && (pedido.desde || pedido.hasta || pedido.anio)) E.P.poner(pedido);
        else if (actual) E.P.poner(actual);
        else if (E.periodoGeneral) E.P.poner({ anio: E.periodoGeneral.slice(0, 4), meses: [E.periodoGeneral.slice(5, 7)] });
        else E.P.poner(null);
        alCambiarPeriodo();
    }

    function vacio() { return { cfdi: [], grupos: (E.datos && E.datos.grupos) || {}, cambios: [], revisados: 0 }; }

    function mostrarVacio() {
        $("contenido").hidden = true;
        var caja = $("sin-empresa");
        caja.hidden = false;
        caja.innerHTML = E.rfc
            ? '<p class="ctx-vacio__titulo">' + esc(nombreDe(E.rfc)) + " todavía no tiene XML</p><p>Las listas se cruzan contra sus XML: agrégalos en Administración de XML.</p>" +
              '<div class="ctx-vacio__acciones"><a class="xml-btn xml-btn--primario" href="/herramientas/xml/">Ir a Administración de XML</a>' +
              '<button type="button" class="xml-btn" data-abrir-rfc>Buscar un RFC suelto</button></div>'
            : '<p class="ctx-vacio__titulo">¿De qué empresa?</p><p>Elige una empresa para revisar a sus proveedores y clientes contra las listas del SAT, o busca un RFC suelto.</p>' +
              '<div class="ctx-vacio__acciones"><button type="button" class="xml-btn xml-btn--primario" data-elegir>Elegir empresa</button>' +
              '<button type="button" class="xml-btn" data-abrir-rfc>Buscar un RFC suelto</button></div>';
    }

    // ------------------------------------------------------------ periodo (el mismo de XML y Conciliación)
    function hayEleccion() { return E.P.hayEleccion(); }
    function enPeriodo(f) { return E.P.dentro(f.fecha); }
    function textoPeriodo() { return E.P.texto(); }

    // Lo que cuenta en el periodo: la pestaña y Emitidos/Recibidos, sin la búsqueda
    function base(f) {
        if (!E.informativos && !f._grave) return false;
        if (E.rol && f.rol !== E.rol) return false;
        return true;
    }
    function dePestana(f, p) { return !p || f.grupos.indexOf(p) !== -1; }

    /* Si lo elegido cabe en lo ya leído se filtra aquí; si no, se pide al servidor solo ese rango. */
    async function alCambiarPeriodo() {
        limpiarSel();
        if (!E.rfc) return;
        var r = E.P.rango();
        if (!hayEleccion()) { E.datos = vacio(); E.cargado = null; pintarTodo(); return; }
        var cabe = E.cargado && E.cargado.rfc === E.rfc && (r.desde || "0000") >= E.cargado.desde && (r.hasta || "9999") <= E.cargado.hasta;
        if (!cabe) {
            var rfc = E.rfc, pedido = { desde: r.desde || "", hasta: r.hasta || "" };
            $("resumen").textContent = "Revisando " + textoPeriodo() + " contra las listas…";
            var q = new URLSearchParams({ rfc: rfc });
            if (pedido.desde) q.set("desde", pedido.desde); if (pedido.hasta) q.set("hasta", pedido.hasta);
            var datos;
            try { datos = await apiJSON("/api/listas-sat/cfdi?" + q.toString()); }
            catch (e) { if (E.rfc === rfc) $("resumen").textContent = e.message; return; }
            var r2 = E.P.rango();
            if (E.rfc !== rfc || (r2.desde || "") !== pedido.desde || (r2.hasta || "") !== pedido.hasta) return;   // cambió mientras cargaba
            datos.cfdi.forEach(function (f) {
                f._grave = f.listas.some(function (h) { return h.gravedad !== "informativo"; });
                f._texto = [f.rfc, f.nombre, f.serie_folio, f.uuid].join(" ").toLowerCase();
            });
            E.datos = datos;
            E.cargado = { rfc: rfc, desde: datos.desde, hasta: datos.hasta };
        }
        pintarTodo();
    }

    function pintarTodo() { pintarPestanas(); aplicar(); }

    // ------------------------------------------------------------ pestañas
    // (pase 48 G) en «Por proveedor» los números cuentan proveedores o clientes; en «Por CFDI», CFDI
    function cuantos(lista) {
        if (E.vista !== "proveedor") return lista.length;
        return new Set(lista.map(function (f) { return f.rol + "|" + f.rfc; })).size;
    }
    function pintarPestanas() {
        var enP = E.datos.cfdi.filter(function (f) { return enPeriodo(f) && base(f); });
        var grupos = E.datos.grupos;
        var lista = [["", "General", cuantos(enP)]];
        Object.keys(grupos).forEach(function (g) {
            var n = cuantos(enP.filter(function (f) { return dePestana(f, g); }));
            if (n) lista.push([g, grupos[g], n]);                 // si no hay, la pestaña no aparece
        });
        if (!lista.some(function (p) { return p[0] === E.pestana; })) E.pestana = "";
        $("pestanas").innerHTML = lista.map(function (p) {
            return '<button type="button" role="tab" class="pestana' + (E.pestana === p[0] ? " pestana--activa" : "") + (p[0] ? " ls-pestana--lista" : "") +
                '" data-pestana="' + p[0] + '" aria-selected="' + (E.pestana === p[0]) + '">' + esc(p[1]) + '<span class="xml-cuenta">' + p[2] + "</span></button>";
        }).join("");
        var nR = cuantos(enP.filter(function (f) { return f.rol === "recibido"; })), nE = cuantos(enP.filter(function (f) { return f.rol === "emitido"; }));
        // (pase 48 G) cómo se ve: por proveedor o por CFDI (el mismo control que Emitidos/Recibidos, en la misma fila)
        $("roles").innerHTML = '<div class="ctx-segmento" role="group" aria-label="Cómo se ve">' +
            [["proveedor", "Por proveedor"], ["cfdi", "Por CFDI"]].map(function (v) {
                return '<button type="button" aria-pressed="' + (E.vista === v[0]) + '" data-vista="' + v[0] + '">' + v[1] + "</button>";
            }).join("") + "</div>" +
            '<div class="ctx-segmento" role="group" aria-label="Proveedores o clientes">' +
            [["", "Todos", nR + nE], ["recibido", "Recibidos · proveedores", nR], ["emitido", "Emitidos · clientes", nE]].map(function (r) {
            return '<button type="button" aria-pressed="' + (E.rol === r[0]) + '" data-rol="' + r[0] + '">' + r[1] + ' <span class="xml-cuenta">' + r[2] + "</span></button>";
        }).join("") + '</div><label class="ls-informativos" title="69-B desvirtuados y sentencias favorables: no son riesgo, pero puedes verlos">' +
            '<input type="checkbox" id="chk-informativos"' + (E.informativos ? " checked" : "") + "> Incluir desvirtuados</label>";
    }

    // ------------------------------------------------------------ tabla (estándar: buscador, filtros, columnas, vistas)
    var CATALOGO = [
        { clave: "fecha", etiqueta: "Fecha", tipo: "fecha" },
        { clave: "er", etiqueta: "E/R", tipo: "texto" },
        { clave: "tipo_txt", etiqueta: "Tipo", tipo: "texto" },
        { clave: "serie_folio", etiqueta: "Serie-Folio", tipo: "texto" },
        { clave: "rfc", etiqueta: "RFC contraparte", tipo: "texto" },
        { clave: "nombre", etiqueta: "Nombre", tipo: "texto" },
        { clave: "subtotal", etiqueta: "Subtotal", tipo: "moneda" },          // (pase 48 G)
        { clave: "iva", etiqueta: "IVA", tipo: "moneda" },
        { clave: "total", etiqueta: "Total", tipo: "moneda" },
        { clave: "moneda", etiqueta: "Moneda", tipo: "texto" },
        { clave: "estado_sat_txt", etiqueta: "Estado SAT", tipo: "texto" },
        { clave: "encontrado", etiqueta: "Encontrado en", tipo: "texto" },
        { clave: "publicacion", etiqueta: "Publicación", tipo: "texto" },
        { clave: "uuid", etiqueta: "UUID", tipo: "uuid" }
    ];
    // (pase 48 G) «Por proveedor»: un renglón por proveedor o cliente (y rol); al picarlo, abajo sus CFDI (filas hijas)
    var CATALOGO_PROV = [
        { clave: "nombre", etiqueta: "Proveedor o cliente", tipo: "texto" },
        { clave: "rfc", etiqueta: "RFC", tipo: "texto" },
        { clave: "er", etiqueta: "E/R", tipo: "texto" },
        { clave: "encontrado", etiqueta: "Listas y situación", tipo: "texto" },
        { clave: "n", etiqueta: "CFDI", tipo: "numero" },
        { clave: "subtotal", etiqueta: "Subtotal", tipo: "moneda" },
        { clave: "iva", etiqueta: "IVA", tipo: "moneda" },
        { clave: "total", etiqueta: "Total", tipo: "moneda" },
        { clave: "primera", etiqueta: "Primera", tipo: "fecha" },
        { clave: "ultima", etiqueta: "Última", tipo: "fecha" },
        { clave: "publicacion", etiqueta: "Publicación", tipo: "texto" }
    ];
    var IMPORTES = { subtotal: 1, iva: 1, total: 1 };
    var ORDEN_GRAVEDAD = { grave: 0, alerta: 1 };          // (revisión, 2-dic-2026) = el «_orden» de excel.hallazgos
    var t = null, tp = null;
    function activa() { return E.vista === "proveedor" ? tp : t; }
    function crearTabla() {
        crearTablaProveedor();
        t = FCTabla.estandar({
            contenedor: $("tabla-ls"), id: "listas", claveFila: "uuid",
            catalogo: CATALOGO,
            predeterminadas: ["fecha", "er", "tipo_txt", "serie_folio", "rfc", "nombre", "subtotal", "iva", "total", "estado_sat_txt", "encontrado"],
            anchoClave: { er: 86, tipo_txt: 86, serie_folio: 110, rfc: 132, nombre: 240, estado_sat_txt: 104, encontrado: 300, publicacion: 180 },
            sellos: { estado_sat_txt: { "Cancelado": "rojo", "Vigente": "verde" } },
            celda: function (c, f) {
                if (c.clave === "encontrado") return '<span class="ls-sellos ls-sellos--fila" title="Clic para ver el detalle del SAT">' + hitsDe(f).map(function (h) { return sello(h, false); }).join("") + "</span>";
                if (c.clave === "rfc") return '<span class="ls-rfc">' + esc(f.rfc) + "</span>";
                return null;
            },
            claseFila: function (f) { return f.estado_sat === "Cancelado" ? "ls-fila--cancelada" : ""; },
            ligaFila: function (f) { return Fiscontable.urlFactura ? Fiscontable.urlFactura(E.rfc, f.uuid) : ""; },     // E (23-nov-2026): el folio, enlace real
            buscar: { texto: "Buscar RFC, nombre, folio o UUID…", campos: ["rfc", "nombre", "serie_folio", "uuid"] },
            filtros: [{ clave: "tipo_txt", etiqueta: "Tipo" }, { clave: "estado_sat_txt", etiqueta: "Estado SAT" }, { clave: "nombre", etiqueta: "Nombre" }],
            vacio: { titulo: "Sin CFDI", texto: "" },
            // (pase 48 G) el pie suma en pesos con la regla del Excel (sin cancelados ni pagos; la nota de crédito resta)
            totalDe: function (f, clave) { return IMPORTES[clave] ? aporte(f, clave) : f[clave]; },
            alFiltrar: function (vis) { if (E.vista !== "cfdi") return; E.filas = vis; pintarPie(); pintarSeleccion(); },
            alSeleccionar: function (sel) { if (E.vista !== "cfdi") return; E.seleccion = sel; pintarSeleccion(); },
            alClic: function (f, lista, ev) {
                // Clic en los sellos = dónde aparece ese RFC; en el resto de la fila, el CFDI
                if (ev && ev.target.closest(".ls-sellos")) { verDetalleRfc(f.rfc); return; }
                Fiscontable.verCfdi(E.rfc, f.uuid, lista.map(function (x) { return x.uuid; }));
            }
        });
        E.seleccion = activa().tabla.seleccion;
    }

    // Lo que suma un CFDI en pesos (0 si no suma o si es moneda extranjera sin T.C.)
    function aporte(f, clave) { return f.suma && f.mxn ? (f.mxn[clave] || 0) : 0; }
    function centavos(v) { return Number((v || 0).toFixed(2)); }

    function crearTablaProveedor() {
        tp = FCTabla.estandar({
            contenedor: $("tabla-prov"), id: "listas_proveedor", claveFila: "uuid",
            catalogo: CATALOGO_PROV,
            // los importes antes de las listas: a 1280 se ven sin deslizar la tabla
            predeterminadas: ["nombre", "rfc", "er", "n", "subtotal", "iva", "total", "encontrado", "primera", "ultima"],
            anchoClave: { nombre: 230, rfc: 120, er: 86, encontrado: 260, n: 64, subtotal: 116, iva: 108, total: 116, publicacion: 180 },
            celda: celdaProveedor,
            claseFila: function (f) {
                if (!f._padre) return "ls-grupo" + (E.abiertos.has(f._clave) ? " ls-grupo--abierto" : "");
                return "ls-fila--hija" + (f.suma ? "" : " ls-fila--cancelada");
            },
            // el buscador y los filtros van sobre los CFDI; luego se juntan por proveedor
            buscar: { texto: "Buscar RFC, nombre, folio o UUID…", campos: ["rfc", "nombre", "serie_folio", "uuid"] },
            filtros: [{ clave: "tipo_txt", etiqueta: "Tipo" }, { clave: "estado_sat_txt", etiqueta: "Estado SAT" }, { clave: "nombre", etiqueta: "Nombre" }],
            armar: agrupar,
            vacio: { titulo: "Sin CFDI", texto: "" },
            alFiltrar: function (vis) { if (E.vista !== "proveedor") return; E.filas = vis; pintarPie(); pintarSeleccion(); },
            alSeleccionar: function (sel) { if (E.vista !== "proveedor") return; E.seleccion = sel; pintarSeleccion(); },
            alClic: function (f, lista, ev) {
                if (ev && ev.target.closest(".ls-sellos")) { if (!f._padre) verDetalleRfc(f.rfc); return; }
                if (f._padre) {                     // un CFDI desplegado: se abre, con sus hermanos para ir de uno a otro
                    Fiscontable.verCfdi(E.rfc, f.uuid, lista.filter(function (x) { return x._padre === f._padre; }).map(function (x) { return x.uuid; }));
                    return;
                }
                if (E.abiertos.has(f._clave)) E.abiertos.delete(f._clave); else E.abiertos.add(f._clave);
                tp.ponerDatos(tp.datos());
            }
        });
    }

    // Un renglón por proveedor o cliente (RFC y rol) con lo que suma en pesos lo filtrado; si está desplegado, abajo sus CFDI
    function agrupar(vis) {
        var por = {}, grupos = [];
        vis.forEach(function (f) {
            var k = f.rol + "|" + f.rfc, g = por[k];
            if (!g) {
                g = por[k] = { uuid: "g:" + k, _clave: k, rfc: f.rfc, nombre: f.nombre, rol: f.rol, er: f.er, cfdi: [], _hits: [],
                               n: 0, subtotal: 0, iva: 0, total: 0, primera: "", ultima: "", _orden: 2 };
                grupos.push(g);
            }
            if (!g.nombre && f.nombre) g.nombre = f.nombre;
            // (2-dic-2026, el dueño) la columna «CFDI» cuenta solo los que suman, como el Excel: ni cancelados ni complementos
            g.cfdi.push(f); if (f.suma) g.n++;
            hitsDe(f).forEach(function (h) {
                if (!g._hits.some(function (x) { return x.lista === h.lista && x.situacion === h.situacion; })) g._hits.push(h);
                g._orden = Math.min(g._orden, ORDEN_GRAVEDAD[h.gravedad] === undefined ? 2 : ORDEN_GRAVEDAD[h.gravedad]);
            });
            if (f.suma) {
                ["subtotal", "iva", "total"].forEach(function (c) { g[c] += aporte(f, c); });
                if (f.fecha && (!g.primera || f.fecha < g.primera)) g.primera = f.fecha;
                if (f.fecha && f.fecha > g.ultima) g.ultima = f.fecha;
            }
        });
        grupos.forEach(function (g) {
            g.subtotal = centavos(g.subtotal); g.iva = centavos(g.iva); g.total = centavos(g.total);
            g.encontrado = g._hits.map(function (h) { return h.nombre_lista + ": " + (h.situacion || ""); }).join(" · ");
            g.publicacion = g._hits.filter(function (h) { return h.fecha; }).map(function (h) { return (h.fecha_tipo || "") + " " + dmy(h.fecha); }).join(" · ");
        });
        // como la hoja «Hallazgos» (excel.hallazgos): primero lo grave, luego «Revisar», luego el importe más grande
        grupos.sort(function (a, b) { return (a._orden - b._orden) || (Math.abs(b.total) - Math.abs(a.total)) || (a.rfc < b.rfc ? -1 : 1); });
        var filas = [];
        grupos.forEach(function (g) {
            filas.push(g);
            if (!E.abiertos.has(g._clave)) return;
            g.cfdi.slice().sort(function (a, b) { return a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : 0; }).forEach(function (f) {
                var m = f.mxn || {};
                filas.push(Object.assign({}, f, { _padre: g.uuid, _cfdi: f, nombre: "", rfc: "", encontrado: "", publicacion: "", n: null,
                    primera: "", ultima: "", subtotal: f.mxn ? m.subtotal : null, iva: f.mxn ? m.iva : null, total: f.mxn ? m.total : null }));
            });
        });
        return filas;
    }

    function celdaProveedor(c, f) {
        if (f._padre) {
            if (c.clave === "nombre") {
                var x = f._cfdi, folio = esc(x.serie_folio || "Sin folio");
                var url = Fiscontable.urlFactura ? Fiscontable.urlFactura(E.rfc, x.uuid) : "";
                if (url && Fiscontable.ligaFactura) folio = Fiscontable.ligaFactura(url, folio);
                return '<span class="ls-hija" title="' + esc((x.suma ? "" : "No suma: ") + x.tipo_txt + " · " + x.estado_sat_txt) + '">' + esc(dmy(x.fecha)) + " · " + folio +
                    " · " + esc(x.estado_sat === "Cancelado" ? "Cancelado" : x.tipo_txt) + "</span>";       // (cancelado: lo que importa, sin cortarse)
            }
            if (IMPORTES[c.clave] && f._cfdi.sin_tc) return !f._cfdi.suma ? "" : '<span class="ls-sin-tc" title="Sin tipo de cambio en el XML: no se sumó">Sin T.C.</span>';
            return null;
        }
        if (c.clave === "nombre") return '<span class="ls-grupo__nombre" title="' + esc(f.nombre || f.rfc) + '"><span class="fc-docs-grupo__flecha" aria-hidden="true"></span><b>' + esc(f.nombre || f.rfc) + "</b></span>";
        if (c.clave === "encontrado") return '<span class="ls-sellos ls-sellos--fila" title="Clic para ver el detalle del SAT">' + f._hits.map(function (h) { return sello(h, false); }).join("") + "</span>";
        if (c.clave === "rfc") return '<span class="ls-rfc">' + esc(f.rfc) + "</span>";
        return null;
    }

    function limpiarSel() { if (t) { t.quitarSeleccion(); tp.quitarSeleccion(); } else E.seleccion.clear(); }

    function hitsDe(f) { return E.pestana ? f.listas.filter(function (h) { return h.grupo === E.pestana; }) : f.listas; }

    // Los campos que muestra la tabla dependen de la pestaña (General o una lista)
    function prepararFila(f) {
        var hs = hitsDe(f);
        f.er = f.rol === "emitido" ? "Emitido" : "Recibido";
        f.tipo_txt = TIPO[f.tipo] || f.tipo || "";
        f.estado_sat_txt = f.estado_sat || "Sin validar";
        f.encontrado = hs.map(function (h) { return h.nombre_lista + ": " + (h.situacion || ""); }).join(" · ");
        f.publicacion = hs.filter(function (h) { return h.fecha; }).map(function (h) { return (h.fecha_tipo || "") + " " + dmy(h.fecha); }).join(" · ");
        return f;
    }

    function aplicar() {
        var filas = E.datos.cfdi.filter(function (f) { return enPeriodo(f) && base(f) && dePestana(f, E.pestana); }).map(prepararFila);
        filas.sort(function (a, b) { return a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : 0; });
        pintarResumen();
        if (!t) crearTabla();
        $("tabla-prov").hidden = E.vista !== "proveedor";
        $("tabla-ls").hidden = E.vista === "proveedor";
        pintarAyuda();
        var ta = activa();
        E.seleccion = ta.tabla.seleccion;
        if (!filas.length) {
            ta.ponerDatos([]);
            ta.mensaje(!hayEleccion() ? "Elige el periodo" : !xmlEnPeriodo() ? "Sin XML de " + textoPeriodo() : "Sin coincidencias",
                      !hayEleccion() ? "Elige un año y al menos un mes (o un rango de fechas) para revisar sus CFDI."
                      : !xmlEnPeriodo() ? "Agrégalos en Administración de XML."
                      : "Ningún CFDI de " + textoPeriodo() + " es con proveedores o clientes en las listas.");
            return;
        }
        ta.ponerDatos(filas);
    }

    // Cuántos XML hay (de cualquier tipo, sin nómina) en el periodo elegido, estén o no en listas
    function xmlEnPeriodo() {
        var dias = E.porDia || {}, n = 0;
        Object.keys(dias).forEach(function (d) { if (enPeriodo({ fecha: d })) n += dias[d]; });
        return n;
    }

    function pintarResumen() {
        var d = E.datos;
        if (!hayEleccion()) { $("resumen").textContent = ""; return; }
        if (!xmlEnPeriodo()) {
            $("resumen").innerHTML = '<span class="ls-sin-xml">Sin XML de ' + esc(textoPeriodo()) + '. <a class="xml-enlace" href="/herramientas/xml/">Agrégalos en Administración de XML</a></span>';
            return;
        }
        var enP = d.cfdi.filter(function (f) { return enPeriodo(f) && f._grave; });
        var contrapartes = new Set(enP.map(function (f) { return f.rfc; }));
        $("resumen").innerHTML = !d.revisados ? "Todavía no hay XML para revisar."
            : enP.length ? "<strong>" + enP.length + " CFDI</strong> de " + textoPeriodo() + " son con <strong>" + contrapartes.size +
                (contrapartes.size === 1 ? " proveedor o cliente" : " proveedores o clientes") + "</strong> que aparecen en alguna lista del SAT."
            : '<span class="ls-limpio">✓ En ' + esc(textoPeriodo()) + " ningún proveedor o cliente aparece en las listas del SAT.</span>";
    }

    // (pase 48 G) abajo, lo que suma lo que está a la vista (filtros y buscador): Subtotal, IVA y Total en pesos, con la nota
    // del Excel; si algún CFDI que suma es de moneda extranjera sin T.C., el aviso corto del Excel
    function pintarPie() {
        var s = { subtotal: 0, iva: 0, total: 0 }, sinTc = false, por = {};
        E.filas.forEach(function (f) {
            // (revisión, 2-dic-2026) en «Por proveedor», la suma de cada proveedor ya redondeada a centavos, como el pie de la
            // tabla y la hoja «Hallazgos»: así no difieren por un centavo con dólares
            var d = E.vista === "proveedor" ? (por[f.rol + "|" + f.rfc] = por[f.rol + "|" + f.rfc] || { subtotal: 0, iva: 0, total: 0 }) : s;
            Object.keys(s).forEach(function (c) { d[c] += aporte(f, c); });
            if (f.suma && f.sin_tc) sinTc = true;
        });
        Object.keys(por).forEach(function (k) { Object.keys(s).forEach(function (c) { s[c] += centavos(por[k][c]); }); });
        var notas = (E.datos && E.datos.notas) || {};
        var n = E.filas.length.toLocaleString("es-MX") + " CFDI";
        if (E.vista === "proveedor") {
            // (el dueño, 2-dic) aquí los CFDI son los que suman, como la columna «CFDI»
            var p = cuantos(E.filas);
            n = E.filas.filter(function (f) { return f.suma; }).length.toLocaleString("es-MX") + " CFDI";
            n = p.toLocaleString("es-MX") + (p === 1 ? " proveedor o cliente · " : " proveedores o clientes · ") + n;
        }
        $("conteo-filas").textContent = n + " · Subtotal " + dinero(centavos(s.subtotal)) + " · IVA " + dinero(centavos(s.iva)) +
            " · Total " + dinero(centavos(s.total));
        $("nota-pesos").textContent = notas.pesos || "";
        if (sinTc && notas.sin_tc) {                    // (revisión) solo el aviso va en ámbar, no toda la línea
            var av = document.createElement("span");
            av.className = "ls-nota-pesos--aviso"; av.textContent = " " + notas.sin_tc;
            $("nota-pesos").appendChild(av);
        }
    }

    function pintarAyuda() {
        $("pie-ayuda").textContent = E.vista === "proveedor"
            ? "Clic en un proveedor para ver sus CFDI; en sus sellos, el detalle del SAT."
            : "Clic en los sellos de una fila para ver dónde aparece y el detalle del SAT; en el resto de la fila, para abrir el CFDI.";
    }

    function pintarSeleccion() {
        var n = E.seleccion.size, prov = E.vista === "proveedor";
        $("barra-seleccion").hidden = !n;
        $("texto-seleccion").textContent = n + (prov ? (n === 1 ? " proveedor o cliente seleccionado" : " proveedores o clientes seleccionados")
                                                     : (n === 1 ? " CFDI seleccionado" : " CFDI seleccionados"));
        var m = uuidsParaAcciones().length;
        $("acciones-alcance").textContent = n ? "Las acciones usan " + (prov ? "los " + m + " CFDI de lo seleccionado." : "los " + n + " seleccionados.")
            : m ? "Las acciones usan los " + m + " CFDI que ves." : "No hay CFDI en esta vista.";
        $("btn-excel").disabled = $("btn-acuse").disabled = !m;
        $("btn-excel-todas").disabled = !(hayEleccion() && xmlEnPeriodo());     // aunque no haya hallazgos: es la constancia
    }

    function uuidsParaAcciones() {
        if (E.vista === "proveedor") {         // (pase 48 G) los CFDI (filtrados) de los proveedores elegidos, o todos los que ves
            var sel = E.seleccion;
            return E.filas.filter(function (f) { return !sel.size || sel.has("g:" + f.rol + "|" + f.rfc); }).map(function (f) { return f.uuid; });
        }
        return E.seleccion.size ? Array.from(E.seleccion) : (t ? t.visibles() : E.filas).map(function (f) { return f.uuid; });
    }

    // ------------------------------------------------------------ acciones
    // 19-nov-2026: hojas «Hallazgos» (por proveedor) y «Facturas con hallazgo»; con «todas», también «Todas las facturas revisadas»
    async function exportarExcel(todas) {
        var b = $(todas ? "btn-excel-todas" : "btn-excel"), t = b.innerHTML;
        b.disabled = true; b.innerHTML = "<b>⏳</b>Generando…";
        try {
            var titulo = "CFDI con proveedores o clientes en listas del SAT" + (E.pestana ? " · " + E.datos.grupos[E.pestana] : "");
            var resp = await postJSON("/api/listas-sat/excel", { rfc: E.rfc, uuids: uuidsParaAcciones(), titulo: titulo, periodo: textoPeriodo(),
                desde: E.cargado.desde, hasta: E.cargado.hasta, todas: !!todas });
            await descargar(resp, E.rfc + "_Listas-SAT.xlsx");
        } catch (e) { aviso(e.message, true); }
        b.innerHTML = t; pintarSeleccion();
    }

    async function descargarAcuses() {
        var uuids = uuidsParaAcciones();
        if (uuids.length > MAX_ACUSES) { aviso("Saca hasta " + MAX_ACUSES + " acuses a la vez: selecciona o filtra menos (hay " + uuids.length + ").", true); return; }
        var b = $("btn-acuse"), t = b.innerHTML;
        b.disabled = true; b.innerHTML = "<b>⏳</b>Generando " + uuids.length + "…";
        try {
            var resp = uuids.length === 1
                ? await api("/api/xml/reporte-validacion?rfc=" + encodeURIComponent(E.rfc) + "&uuid=" + encodeURIComponent(uuids[0]))
                : await postJSON("/api/xml/reportes-validacion", { rfc: E.rfc, uuids: uuids });
            await descargar(resp, uuids.length === 1 ? "acuse_validacion.pdf" : "acuses_validacion.zip");
        } catch (e) { aviso(e.message, true); }
        b.innerHTML = t; pintarSeleccion();
    }

    // ------------------------------------------------------------ ventanas
    function abrirVentana(titulo, bloque) {
        $("ventana-titulo").textContent = titulo;
        $("bloque-rfc").hidden = bloque !== "rfc";
        $("bloque-cambios").hidden = bloque !== "cambios";
        $("ventana").hidden = false;
        if (bloque === "rfc") $("rfc-buscar").focus();
    }
    function cerrarVentana() { $("ventana").hidden = true; }

    function textoCambio(c) {
        if (!c.antes) return "entró a " + c.nombre_lista + " (" + c.despues + ")";
        if (!c.despues) return "salió de " + c.nombre_lista + " (era " + c.antes + ")";
        return "en " + c.nombre_lista + " pasó de " + c.antes + " a " + c.despues;
    }

    function abrirCambios() {
        var cambios = (E.datos && E.datos.cambios) || [];
        $("lista-cambios").innerHTML = cambios.length ? cambios.map(function (c) {
            return '<p class="ls-cambio"><time>' + esc(dmy(c.momento)) + "</time><strong>" + esc(c.nombre || c.rfc) +
                '</strong> <span class="ls-rfc">' + esc(c.rfc) + "</span> " + esc(textoCambio(c)) + "</p>";
        }).join("") : '<p class="ls-nota">Sin cambios en los proveedores y clientes de esta empresa.</p>';
        abrirVentana("Cambios recientes", "cambios");
    }

    // Detalle de cada lista donde aparece: lo que publica el SAT en su renglón (oficios, fechas, DOF, entidad…)
    var OMITIR = /^(no\.?|n[°º]\.?|#|num|número|rfc|nombre|nombre del contribuyente|razón social|razon social)$/i;
    function tarjetaHit(h) {
        var det = h.detalle || {};
        var filas = Object.keys(det).filter(function (k) { return !OMITIR.test(k.trim()) && String(det[k]).trim(); }).map(function (k) {
            var et = k.replace(/_/g, " ").trim();
            return "<dt>" + esc(et.charAt(0).toUpperCase() + et.slice(1)) + "</dt><dd>" + esc(det[k]) + "</dd>";
        }).join("");
        return '<div class="ls-hit ls-hit--' + esc(h.gravedad) + '"><div class="ls-hit__cab"><b>' + esc(h.nombre_lista) + "</b>" + sello(h, false).replace(esc(h.nombre_lista) + ": ", "") +
            '<span class="ls-hit__grav">' + esc(GRAVEDAD[h.gravedad] || "") + "</span></div>" +
            '<p class="ls-hit__desc">' + esc(h.descripcion || "") + (h.fecha ? " · " + esc((h.fecha_tipo || "Fecha") + " " + dmy(h.fecha)) : "") + "</p>" +
            (filas ? '<dl class="ls-hit__det">' + filas + "</dl>" : '<p class="ls-nota">El SAT no publica más datos en esta lista.</p>') + "</div>";
    }

    function pintarUno(r) {
        var n = Object.keys(r.fechas || {}).length;
        var html = !r.listas.length
            ? '<p class="ls-limpio">✓ ' + esc(r.rfc) + " no aparece en ninguna de las " + n + " listas descargadas.</p>"
            : '<p class="ls-item__nombre">' + esc(r.listas[0].nombre || r.rfc) + '</p><p class="ls-rfc">' + esc(r.rfc) + " · aparece en " + r.listas.length +
              (r.listas.length === 1 ? " lista" : " listas") + "</p>" + r.listas.map(tarjetaHit).join("");
        if (r.cambios && r.cambios.length) html += '<p class="ls-nota">Historial: ' + r.cambios.map(function (c) { return esc(dmy(c.momento) + " " + textoCambio(c)); }).join(" · ") + "</p>";
        return html;
    }

    async function buscarRfc(e, texto) {
        if (e) e.preventDefault();
        var t = (texto || $("rfc-buscar").value).trim();
        if (texto) $("rfc-buscar").value = texto;
        var caja = $("resultado-buscar");
        if (!t) { caja.innerHTML = '<p class="ls-nota">Escribe un RFC o un nombre.</p>'; return; }
        caja.innerHTML = '<p class="ls-nota">Buscando…</p>';
        try {
            var r = await apiJSON("/api/listas-sat/buscar?q=" + encodeURIComponent(t));
            if (r.modo === "rfc") { caja.innerHTML = pintarUno(r); return; }
            caja.innerHTML = !r.resultados.length
                ? '<p class="ls-limpio">✓ Nadie con «' + esc(r.q) + "» aparece en las listas descargadas.</p>"
                : '<p class="ls-nota">' + r.resultados.length + (r.mas ? "+ coincidencias (escribe más para afinar)" : r.resultados.length === 1 ? " coincidencia" : " coincidencias") + ". Elige una para ver el detalle:</p>" +
                  '<div class="ls-coinc">' + r.resultados.map(function (x) {
                      return '<button type="button" class="ls-coinc__fila" data-ver-rfc="' + esc(x.rfc) + '"><span><b>' + esc(x.nombre || x.rfc) + '</b><span class="ls-rfc">' + esc(x.rfc) + "</span></span>" +
                          '<span class="ls-sellos">' + x.listas.map(function (h) { return sello(h, true); }).join("") + "</span></button>";
                  }).join("") + "</div>";
        } catch (err) { caja.innerHTML = '<p class="ls-nota">' + esc(err.message) + "</p>"; }
    }

    // Desde la tabla: clic en los sellos de una fila = ver dónde aparece ese RFC (en vez de abrir el CFDI)
    function verDetalleRfc(rfc) { abrirVentana("¿Dónde aparece?", "rfc"); buscarRfc(null, rfc); }

    // ------------------------------------------------------------ actualización de las listas
    var antesDeBuscar = null;

    function resumenListas(e) {
        var fechas = e.listas.map(function (l) { return l.actualizado_al; }).filter(Boolean).sort();
        var revisadas = e.listas.map(function (l) { return l.revisada_en; }).filter(Boolean).sort();
        if (!revisadas.length) return "Las listas todavía no se descargan.";
        return "Listas al " + dmy(fechas[fechas.length - 1] || revisadas[revisadas.length - 1]) + " · revisadas " + hace(revisadas[0]);
    }

    // 19-nov-2026 (el dueño: «como la pantalla de bases de datos»): cada lista con su fecha y si está vigente
    var VIGENCIA_CLASE = { "Vigente": "ok", "Desactualizada": "vieja", "Sin descargar": "nada" };
    function pintarFechas(e) {
        function cuantas(estado) { return e.listas.filter(function (l) { return l.vigencia && l.vigencia.estado === estado; }).length; }
        var viejas = cuantas("Desactualizada"), nada = cuantas("Sin descargar"), partes = [];
        if (viejas) partes.push(viejas + (viejas === 1 ? " desactualizada" : " desactualizadas"));
        if (nada) partes.push(nada + " sin descargar");
        var b = $("btn-fechas");
        b.textContent = "Fecha de cada lista" + (partes.length ? " · " + partes.join(" · ") : "");
        b.classList.toggle("ls-fechas__aviso", partes.length > 0);
        $("lista-fechas").innerHTML = e.listas.map(function (l) {
            var v = l.vigencia || {}, clase = VIGENCIA_CLASE[v.estado] || "nada";
            return '<div class="ls-lista ls-lista--' + clase + '" title="' + esc(v.motivo || "") + '"><strong>' + esc(l.nombre) +
                '<span class="ls-vigencia ls-vigencia--' + clase + '">' + esc(v.estado || "") + "</span></strong>" +
                "<span>" + esc(l.descripcion || "") + "</span>" +
                "<span>" + (v.fecha ? (v.fecha_de === "archivo" ? "Publicada al " : "Cambió el ") + esc(dmy(v.fecha)) : "Sin fecha") + (v.revisada ? " · revisada " + esc(hace(v.revisada)) : "") + "</span>" +
                (v.estado !== "Vigente" && v.motivo ? "<em>" + esc(v.motivo) + "</em>" : "") + "</div>";
        }).join("");
    }

    async function cargarEstado() {
        try {
            var e = await apiJSON("/api/listas-sat/estado");
            $("texto-actualizacion").textContent = e.actualizando ? "Buscando actualizaciones en el SAT…" : resumenListas(e);
            pintarFechas(e);
            $("btn-buscar-act").disabled = e.actualizando;
            if (e.actualizando) { setTimeout(cargarEstado, 8000); return; }
            if (antesDeBuscar) {
                var cambiaron = e.listas.filter(function (l) { return l.cambiada_en && l.cambiada_en !== antesDeBuscar[l.lista]; });
                antesDeBuscar = null;
                aviso(cambiaron.length ? "Se actualizaron: " + cambiaron.map(function (l) { return l.nombre; }).join(", ") + "."
                                       : "Las listas ya estaban actualizadas: el SAT no ha publicado nada nuevo.");
                if (cambiaron.length && E.rfc) { E.cargado = null; alCambiarPeriodo(); }   // se vuelve a cruzar el mismo periodo
            }
        } catch (err) { $("texto-actualizacion").textContent = err.message; }
    }

    async function buscarActualizaciones() {
        var boton = $("btn-buscar-act");
        boton.disabled = true;
        try {
            var previo = await apiJSON("/api/listas-sat/estado");
            var r = await (await postJSON("/api/listas-sat/buscar-actualizaciones", {})).json();
            aviso(r.mensaje);
            if (r.estado === "al_dia") { boton.disabled = false; return; }
            antesDeBuscar = {};
            previo.listas.forEach(function (l) { antesDeBuscar[l.lista] = l.cambiada_en; });
            $("texto-actualizacion").textContent = "Buscando actualizaciones en el SAT…";
            setTimeout(cargarEstado, 4000);
        } catch (err) { aviso(err.message, true); boton.disabled = false; }
    }

    // ------------------------------------------------------------ eventos
    function prepararEventos() {
        $("btn-buscar-act").addEventListener("click", buscarActualizaciones);
        $("btn-empresa").addEventListener("click", function (e) {
            e.stopPropagation();
            var m = $("menu-empresa");
            if (m.hidden) pintarMenuEmpresa();
            m.hidden = !m.hidden;
        });
        $("menu-empresa").addEventListener("click", function (e) {
            e.stopPropagation();
            var b = e.target.closest("button"); if (b) elegirDelMenu(b);
        });
        document.addEventListener("click", function () { $("menu-empresa").hidden = true; });
        $("sin-empresa").addEventListener("click", function (e) {
            if (e.target.closest("[data-elegir]")) { e.stopPropagation(); pintarMenuEmpresa(); $("menu-empresa").hidden = false; }
            if (e.target.closest("[data-abrir-rfc]")) abrirVentana("Buscar un RFC", "rfc");
        });

        $("pestanas").addEventListener("click", function (e) {
            var b = e.target.closest("[data-pestana]"); if (!b) return;
            E.pestana = b.dataset.pestana; if (t) activa().quitarSeleccion(); pintarTodo();
        });
        $("roles").addEventListener("click", function (e) {
            var v = e.target.closest("[data-vista]");
            if (v) {                                 // (pase 48 G) Por proveedor / Por CFDI: lo filtrado se queda igual
                if (v.dataset.vista === E.vista) return;
                var antes = t ? activa().estadoFiltros() : null;
                if (t) activa().quitarSeleccion();
                E.vista = v.dataset.vista;
                if (antes) activa().ponerFiltros(antes);
                pintarTodo(); return;
            }
            var b = e.target.closest("[data-rol]"); if (!b) return;
            E.rol = b.dataset.rol; if (t) activa().quitarSeleccion(); pintarTodo();
        });
        $("roles").addEventListener("change", function (e) {
            if (e.target.id === "chk-informativos") { E.informativos = e.target.checked; pintarTodo(); }
        });
        $("btn-limpiar-sel").addEventListener("click", function () { if (t) activa().quitarSeleccion(); });

        $("btn-excel").addEventListener("click", function () { exportarExcel(false); });
        $("btn-excel-todas").addEventListener("click", function () { exportarExcel(true); });
        $("btn-fechas").addEventListener("click", function () {
            var p = $("panel-fechas"); p.hidden = !p.hidden;
            this.setAttribute("aria-expanded", String(!p.hidden));
        });
        $("btn-acuse").addEventListener("click", descargarAcuses);
        $("btn-rfc").addEventListener("click", function () { abrirVentana("Buscar un RFC", "rfc"); });
        $("btn-cambios").addEventListener("click", abrirCambios);
        $("form-buscar").addEventListener("submit", function (e) { buscarRfc(e); });
        $("resultado-buscar").addEventListener("click", function (e) {
            var b = e.target.closest("[data-ver-rfc]"); if (b) buscarRfc(null, b.dataset.verRfc);
        });
        $("ventana-cerrar").addEventListener("click", cerrarVentana);
        $("ventana").addEventListener("click", function (e) { if (e.target === this) cerrarVentana(); });
        document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !$("ventana").hidden) cerrarVentana(); });

        var rfc = new URLSearchParams(location.search).get("rfc");
        if (rfc) { abrirVentana("Buscar un RFC", "rfc"); buscarRfc(null, rfc); }
    }

    document.addEventListener("DOMContentLoaded", iniciar);
})();
