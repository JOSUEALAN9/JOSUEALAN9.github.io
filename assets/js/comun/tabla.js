/**
 * tabla.js — La tabla de Fiscontable, reutilizable (sale de la de
 * Administración de XML). Requiere nucleo.js y los estilos de
 * herramientas/xml/xml.css (clases xml-tabla, xml-panel, xml-menu…).
 *
 *   var t = FCTabla.crear({
 *       caja: elemento .xml-tabla-caja (vacío; la tabla se dibuja dentro),
 *       id: "conc-emitidos",               // guarda en este navegador columnas y anchos
 *       catalogo: [{clave, etiqueta, tipo, grupo}], predeterminadas: [claves],
 *       sellos: {clave: {valor: "verde"|"ambar"|"rojo"|"gris"}},
 *       claveFila: "uuid", alClic: function (fila) {}, alSeleccionar: function (set) {},
 *       claseFila: function (fila) { return "" }, alCambiarColumnas: function () {},
 *       ligaFila: function (fila) { return "/herramientas/xml/detalle/?…" }   (opcional: el folio como enlace real)
 *   });
 *   t.ponerFilas(filas)    filas ya filtradas; el orden por columna lo hace la tabla
 *   t.filas()              las filas en el orden en que se ven
 *   t.columnas() / t.ponerColumnas([{clave, ancho}])
 *   t.ponerPredeterminadas([claves])  las de fábrica vigentes (pase 53: las cambia el administrador); lo que este navegador
 *                         recuerda guarda la huella de las de fábrica con que se armó («tabla:<id>:fab») para no confundir
 *                         «no movió nada» con «son suyas»
 *   t.orden()             {clave, dir} de la columna por la que se ordena (10-dic-2026, pase 52: el Excel de Retenciones sale igual)
 *   t.seleccion            Set con las claves seleccionadas
 *   t.abrirPanelColumnas()
 *   t.panelExtra()         la caja de abajo del panel de columnas (vacía y oculta), para que el módulo ponga lo suyo; con
 *                          o.alAbrirPanel(caja) se avisa al abrir el panel (1-dic-2026: «Hojas del reporte completo» de
 *                          Conciliación)
 *
 *   Filas hijas (2-dic-2026, pase 48 G: Listas del SAT «Por proveedor»): una fila con f._padre = la clave (claveFila) de otra
 *   va siempre debajo de ella (al ordenar por columna se ordenan las de arriba y cada una arrastra a sus hijas), sin casilla, y
 *   no cuenta en el pie (ni en «Total (n)» ni en las sumas). Opcional o.totalDe(fila, clave): lo que esa fila suma en el pie
 *   (si no, su valor tal cual).
 *
 *   FCTabla.menuVistas({boton, menu, etiqueta, tabla, listar, guardar, borrar})
 *       Menú "Vista ▾": la vista «Fiscontable» (la que viene puesta), vistas guardadas, ★ predeterminada.
 *       24-nov-2026 (decisión A.6 del dueño, 23-nov): nada se llama «de fábrica» en los menús de vistas.
 *
 * Desplazamiento virtual: solo se dibujan las filas visibles, así que
 * miles de registros no la traban. Todo dato de un XML se muestra como
 * texto (Fiscontable.escapar).
 */
(function () {
    "use strict";
    var esc = Fiscontable.escapar;
    var ANCHO_TIPO = { moneda: 124, numero: 96, fecha: 104, uuid: 130, texto: 160 };
    // 23-nov-2026, el dueño (decisión E): con la opción ligaFila(fila) → dirección del detalle, el folio (y la serie-folio
    // y el UUID) es un enlace real: Ctrl/Cmd+clic o clic medio abren la factura en otra pestaña (la regla vive en barra.js)
    var LIGADAS = { folio: 1, serie_folio: 1, uuid: 1 };
    var fmtMoneda = new Intl.NumberFormat("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    var fmtNumero = new Intl.NumberFormat("es-MX", { maximumFractionDigits: 4 });

    function guardarLocal(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* nada */ } }
    function leerLocal(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }

    function formato(c, v) {
        if (v === undefined || v === null || v === "") return "";
        if (c.tipo === "moneda") return fmtMoneda.format(v);
        if (c.tipo === "numero") return fmtNumero.format(v);
        if (c.tipo === "fecha") { var s = String(v); return s.length >= 10 ? s.slice(8, 10) + "/" + s.slice(5, 7) + "/" + s.slice(0, 4) : s; }
        return String(v);
    }

    function crear(o) {
        var caja = o.caja;
        var claveFila = o.claveFila || "uuid";
        var anchoClave = o.anchoClave || {};
        var T = { catalogo: o.catalogo, predeterminadas: o.predeterminadas, cols: [], datos: [], orden: { clave: null, dir: 1 },
                  seleccion: new Set(), altoFila: 35, ultimoInicio: -1, vista: "" };

        caja.innerHTML = '<table class="xml-tabla"><colgroup></colgroup><thead></thead><tbody></tbody><tfoot></tfoot></table>' +
            '<p class="xml-vacio xml-vacio--tabla" hidden>No hay registros con estos filtros.</p>';
        var tabla = caja.querySelector("table"), colgroup = caja.querySelector("colgroup"), thead = caja.querySelector("thead"),
            tbody = caja.querySelector("tbody"), tfoot = caja.querySelector("tfoot"), vacio = caja.querySelector(".xml-vacio");

        function colPorClave(k) { return T.catalogo.find(function (c) { return c.clave === k; }); }
        function anchoDefecto(c) { return anchoClave[c.clave] || ANCHO_TIPO[c.tipo] || 150; }
        function deFabrica() { return T.predeterminadas.filter(colPorClave).map(function (k) { return { clave: k, ancho: 0 }; }); }
        // 14-dic-2026 (pase 53): las de fábrica las puede cambiar el administrador para todas las cuentas. Junto a lo que este
        // navegador recuerda va la huella de las de fábrica con las que se armó («:fab»): así se sabe si la persona las movió.
        function firmaDe(cols) { return (cols || []).map(function (c) { return c && c.clave; }).join("|"); }
        function guardarCols() {
            guardarLocal("tabla:" + o.id + ":cols", T.cols); guardarLocal("tabla:" + o.id + ":vista", T.vista);
            guardarLocal("tabla:" + o.id + ":fab", firmaDe(deFabrica()));
            if (o.alCambiarColumnas) o.alCambiarColumnas();
        }
        /* Lo recordado en la vista «Fiscontable» que es idéntico a las de fábrica con que se armó (la persona no movió nada) y
           esas cambiaron: las nuevas, con los anchos que ya tenía. Si movió, quitó o agregó algo, se respeta lo suyo; lo de
           antes de esta versión (sin huella) también. */
        function alDiaConFabrica(local, vistaLocal) {
            var fab = leerLocal("tabla:" + o.id + ":fab");
            if (!Array.isArray(local) || typeof fab !== "string" || (vistaLocal && vistaLocal !== "Fiscontable")) return local;
            if (fab === firmaDe(deFabrica()) || firmaDe(local) !== fab) return local;
            var anchos = {};
            local.forEach(function (c) { if (c && c.clave) anchos[c.clave] = c.ancho || 0; });
            return deFabrica().map(function (c) { return { clave: c.clave, ancho: anchos[c.clave] || 0 }; });
        }

        function prepararColumnas(predeterminadaGuardada) {
            var local = leerLocal("tabla:" + o.id + ":cols");
            if (local) local = alDiaConFabrica(local, leerLocal("tabla:" + o.id + ":vista") || "");
            var cols = local || (predeterminadaGuardada && predeterminadaGuardada.columnas) || deFabrica();
            T.vista = local ? (leerLocal("tabla:" + o.id + ":vista") || "") : (predeterminadaGuardada ? predeterminadaGuardada.nombre : "");
            T.cols = cols.filter(function (c) { return colPorClave(c.clave); });
            if (!T.cols.length) T.cols = deFabrica();
        }

        function visibles() {
            return T.cols.map(function (x) {
                var c = colPorClave(x.clave);
                return c ? Object.assign({}, c, { ancho: x.ancho || anchoDefecto(c) }) : null;
            }).filter(Boolean);
        }

        function esHija(f) { return f._padre !== undefined && f._padre !== null; }
        function ordenar() {
            if (!T.orden.clave) return;
            var col = colPorClave(T.orden.clave) || {}, d = T.orden.dir, tipo = col.tipo, k = T.orden.clave;
            // 30-dic-2026: una columna puede ordenarse por otro dato de la fila, un número (ej. el semáforo: primero lo rojo)
            if (col.ordenPor) { k = col.ordenPor; tipo = "numero"; }
            function cmp(a, b) {
                var x = a[k], y = b[k];
                if (x == null || x === "") return 1;
                if (y == null || y === "") return -1;
                if (tipo === "moneda" || tipo === "numero") return (x - y) * d;
                return String(x).localeCompare(String(y), "es") * d;
            }
            if (!T.datos.some(esHija)) { T.datos.sort(cmp); return; }
            // (pase 48 G) se ordenan las de arriba; cada hija vuelve debajo de su fila, en su orden
            var hijas = {}, arriba = [];
            T.datos.forEach(function (f) { if (esHija(f)) (hijas[f._padre] = hijas[f._padre] || []).push(f); else arriba.push(f); });
            arriba.sort(cmp);
            T.datos = [];
            arriba.forEach(function (f) { T.datos.push(f); (hijas[f[claveFila]] || []).forEach(function (h) { T.datos.push(h); }); });
        }

        function celda(c, f, fija) {
            var estiloFija = fija ? ' style="left:36px"' : "";
            if (o.celda) {
                var propia = o.celda(c, f);
                if (propia !== undefined && propia !== null) return "<td" + (fija ? ' class="xml-fija xml-fija--ultima"' : "") + estiloFija + ">" + propia + "</td>";
            }
            var v = f[c.clave];
            if (c.clave === "alertas") {
                var n = v ? String(v).split("; ").length : 0;
                return "<td" + (fija ? ' class="xml-fija xml-fija--ultima"' : "") + estiloFija + (n ? ' title="' + esc(v) + '"' : "") + ">" +
                    (n ? '<span class="xml-alerta">⚠ ' + n + "</span> " + esc(String(v).split("; ")[0]) : "") + "</td>";
            }
            var clase = c.tipo === "moneda" || c.tipo === "numero" ? "xml-num" : (c.tipo === "uuid" ? "xml-uuid" : "");
            if (c.tipo === "moneda" && typeof v === "number" && v < -0.005) clase += " fc-negativo";
            if (fija) clase += " xml-fija xml-fija--ultima";
            var txt = formato(c, v);
            if (o.etiquetas && o.etiquetas[c.clave] && txt) txt = String(o.etiquetas[c.clave](v));     // 17-nov: el texto que se ve (el valor no cambia)
            var sello = o.sellos && o.sellos[c.clave] && o.sellos[c.clave][v];
            var html = sello ? '<span class="xml-sello xml-sello--' + sello + '">' + esc(txt) + "</span>" : esc(txt);
            if (o.ligaFila && LIGADAS[c.clave] && html && Fiscontable.ligaFactura) html = Fiscontable.ligaFactura(o.ligaFila(f), html);    // E (23-nov-2026)
            return "<td" + (clase ? ' class="' + clase.trim() + '"' : "") + estiloFija + (txt.length > 18 ? ' title="' + esc(txt) + '"' : "") + ">" + html + "</td>";
        }

        function contar() { var s = new Set(); T.datos.forEach(function (f) { if (!esHija(f)) s.add(f[claveFila]); }); return s.size; }

        function pintar() {
            var cols = visibles();
            colgroup.innerHTML = '<col style="width:36px">' + cols.map(function (c) { return '<col style="width:' + c.ancho + 'px">'; }).join("");
            tabla.style.width = (36 + cols.reduce(function (s, c) { return s + c.ancho; }, 0)) + "px";
            var todas = T.datos.length > 0 && T.datos.every(function (f) { return esHija(f) || T.seleccion.has(f[claveFila]); });
            thead.innerHTML = "<tr>" +
                '<th class="xml-check xml-fija" style="left:0"><input type="checkbox" data-todas' + (todas ? " checked" : "") + ' title="Seleccionar todo lo filtrado"></th>' +
                cols.map(function (c, i) {
                    var ord = T.orden.clave === c.clave ? (T.orden.dir > 0 ? "▲" : "▼") : "";
                    return '<th data-clave="' + esc(c.clave) + '" class="' + (c.tipo === "moneda" || c.tipo === "numero" ? "xml-num" : "") +
                        (i === 0 ? " xml-fija xml-fija--ultima" : "") + '"' + (i === 0 ? ' style="left:36px"' : "") +
                        ' title="' + esc(c.etiqueta + (c.grupo ? " · " + c.grupo : "")) + '"><span class="xml-th-txt" draggable="true">' + esc(c.etiqueta) +
                        '</span><span class="xml-orden">' + ord + '</span><span class="xml-asa" data-asa="' + esc(c.clave) + '"></span></th>';
                }).join("") + "</tr>";
            tfoot.innerHTML = T.datos.length ? "<tr>" + '<td class="xml-fija" style="left:0"></td>' + cols.map(function (c, i) {
                if (i === 0) return '<td class="xml-fija xml-fija--ultima" style="left:36px">Total (' + contar() + ")</td>";
                if (c.tipo !== "moneda" || c.sinTotal || c.sin_total) return "<td></td>";          // sin_total: así lo manda el servidor (precios, que no se suman)
                var s = 0;
                for (var j = 0; j < T.datos.length; j++) if (!esHija(T.datos[j])) s += (o.totalDe ? o.totalDe(T.datos[j], c.clave) : T.datos[j][c.clave]) || 0;
                return '<td class="xml-num' + (s < -0.005 ? " fc-negativo" : "") + '">' + fmtMoneda.format(s) + "</td>";
            }).join("") + "</tr>" : "";
            vacio.hidden = T.datos.length > 0;
            pintarFilas(true);
        }

        function pintarFilas(forzar) {
            var alto = T.altoFila;
            var n = Math.ceil((caja.clientHeight || 600) / alto) + 1;
            var inicio = Math.max(0, Math.floor(caja.scrollTop / alto) - 15);
            if (!forzar && Math.abs(inicio - T.ultimoInicio) < 8) return;
            T.ultimoInicio = inicio;
            var fin = Math.min(T.datos.length, inicio + n + 30);
            var cols = visibles();
            var h = [];
            if (inicio > 0) h.push('<tr aria-hidden="true" style="height:' + (inicio * alto) + 'px"><td colspan="' + (cols.length + 1) + '" style="padding:0;border:0"></td></tr>');
            for (var i = inicio; i < fin; i++) {
                var f = T.datos[i], hija = esHija(f), sel = !hija && T.seleccion.has(f[claveFila]);
                var extra = o.claseFila ? o.claseFila(f) : "";
                var clases = (sel ? "xml-sel " : "") + (extra || "");
                h.push('<tr data-i="' + i + '"' + (o.alClic ? ' tabindex="0"' : "") + (clases.trim() ? ' class="' + clases.trim() + '"' : "") + ">" +
                    '<td class="xml-check xml-fija" style="left:0">' + (hija ? "" : '<input type="checkbox" data-sel="' + i + '"' + (sel ? " checked" : "") + ">") + "</td>" +
                    cols.map(function (c, j) { return celda(c, f, j === 0); }).join("") + "</tr>");
            }
            if (fin < T.datos.length) h.push('<tr aria-hidden="true" style="height:' + ((T.datos.length - fin) * alto) + 'px"><td colspan="' + (cols.length + 1) + '" style="padding:0;border:0"></td></tr>');
            tbody.innerHTML = h.join("");
            var muestra = tbody.querySelector("tr[data-i]");
            if (muestra && muestra.offsetHeight && Math.abs(muestra.offsetHeight - T.altoFila) > 1) T.altoFila = muestra.offsetHeight;
        }

        function avisarSeleccion() { if (o.alSeleccionar) o.alSeleccionar(T.seleccion); }

        function moverColumna(de, a, despues) {
            var i = T.cols.findIndex(function (c) { return c.clave === de; });
            if (i < 0 || de === a) return;
            var item = T.cols.splice(i, 1)[0];
            var j = T.cols.findIndex(function (c) { return c.clave === a; });
            T.cols.splice(despues ? j + 1 : j, 0, item);
            guardarCols(); pintar(); if (!panel.hidden) pintarPanel();
        }

        /* ---------- encabezados: ordenar, arrastrar, ancho */
        var arrastrada = null;
        thead.addEventListener("dragstart", function (e) {
            var th = e.target.closest && e.target.closest("th[data-clave]");
            if (!th || !e.target.closest(".xml-th-txt")) return;
            arrastrada = th.dataset.clave; th.classList.add("xml-arrastrando");
            e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", arrastrada);
        });
        thead.addEventListener("dragover", function (e) {
            var th = e.target.closest("th[data-clave]");
            if (!th || !arrastrada) return;
            e.preventDefault();
            thead.querySelectorAll(".xml-destino").forEach(function (x) { x.classList.remove("xml-destino"); });
            th.classList.add("xml-destino");
        });
        thead.addEventListener("drop", function (e) {
            var th = e.target.closest("th[data-clave]");
            if (!th || !arrastrada) return;
            e.preventDefault();
            var r = th.getBoundingClientRect();
            moverColumna(arrastrada, th.dataset.clave, e.clientX > r.left + r.width / 2);
            arrastrada = null;
        });
        thead.addEventListener("dragend", function () {
            arrastrada = null;
            thead.querySelectorAll(".xml-arrastrando,.xml-destino").forEach(function (x) { x.classList.remove("xml-arrastrando", "xml-destino"); });
        });
        thead.addEventListener("mousedown", function (e) {
            var asa = e.target.closest("[data-asa]");
            if (!asa) return;
            e.preventDefault(); e.stopPropagation();
            var clave = asa.dataset.asa, th = asa.parentElement;
            var x0 = e.clientX, w0 = th.getBoundingClientRect().width;
            var col = colgroup.children[Array.prototype.indexOf.call(th.parentElement.children, th)];
            function mover(ev) {
                col.style.width = Math.max(60, Math.round(w0 + ev.clientX - x0)) + "px";
                tabla.style.width = Array.prototype.reduce.call(colgroup.children, function (s, c) { return s + parseInt(c.style.width, 10); }, 0) + "px";
            }
            function soltar() {
                document.removeEventListener("mousemove", mover); document.removeEventListener("mouseup", soltar);
                var x = T.cols.find(function (c) { return c.clave === clave; });
                if (x) x.ancho = parseInt(col.style.width, 10);
                guardarCols();
            }
            document.addEventListener("mousemove", mover); document.addEventListener("mouseup", soltar);
        });
        thead.addEventListener("click", function (e) {
            if (e.target.closest("[data-asa]")) return;
            if (e.target.matches("[data-todas]")) {
                var marcar = e.target.checked;
                T.datos.forEach(function (f) { if (esHija(f)) return; if (marcar) T.seleccion.add(f[claveFila]); else T.seleccion.delete(f[claveFila]); });
                pintarFilas(true); avisarSeleccion();
                return;
            }
            var th = e.target.closest("th[data-clave]");
            if (!th) return;
            var k = th.dataset.clave;
            T.orden = T.orden.clave === k ? { clave: k, dir: -T.orden.dir } : { clave: k, dir: 1 };
            ordenar(); pintar();
        });
        tbody.addEventListener("click", function (e) {
            var chk = e.target.closest("[data-sel]");
            if (chk) {
                var f = T.datos[+chk.dataset.sel];
                if (chk.checked) T.seleccion.add(f[claveFila]); else T.seleccion.delete(f[claveFila]);
                chk.closest("tr").classList.toggle("xml-sel", chk.checked);
                avisarSeleccion();
                return;
            }
            if (e.target.closest(".xml-check")) return;
            var tr = e.target.closest("tr[data-i]");
            if (tr && o.alClic) o.alClic(T.datos[+tr.dataset.i], e);
        });
        caja.addEventListener("scroll", function () { pintarFilas(false); }, { passive: true });
        window.addEventListener("resize", function () { pintarFilas(true); });

        /* ---------- panel de columnas (uno por tabla) */
        var panel = document.createElement("aside");
        panel.className = "xml-panel";
        panel.hidden = true;
        panel.innerHTML = '<div class="xml-panel__cabeza"><h3>Columnas</h3><button type="button" class="xml-enlace" data-cerrar>Cerrar</button></div>' +
            '<input type="search" placeholder="Buscar columna…" data-buscar>' +
            '<p class="xml-panel__sub">Visibles <span class="xml-tenue">(arrastra para ordenar)</span></p><ol class="xml-lista" data-visibles></ol>' +
            '<p class="xml-panel__sub">Disponibles</p><div class="fc-disponibles" data-disponibles></div>' +
            '<div class="fc-panel-extra" data-extra hidden></div>' +
            '<div class="xml-panel__pie"><button type="button" class="xml-enlace" data-fabrica>Regresar a la vista Fiscontable</button></div>';
        document.body.appendChild(panel);
        var pBuscar = panel.querySelector("[data-buscar]"), pVis = panel.querySelector("[data-visibles]"), pDisp = panel.querySelector("[data-disponibles]"),
            pExtra = panel.querySelector("[data-extra]");

        function pintarPanel() {
            var q = pBuscar.value.trim().toLowerCase();
            var visSet = new Set(T.cols.map(function (c) { return c.clave; }));
            pVis.innerHTML = T.cols.map(function (x) {
                var c = colPorClave(x.clave);
                if (!c || (q && c.etiqueta.toLowerCase().indexOf(q) === -1)) return "";
                return '<li draggable="true" data-clave="' + esc(c.clave) + '"><span class="xml-agarre">⋮⋮</span>' + esc(c.etiqueta) +
                    '<button type="button" data-ocultar="' + esc(c.clave) + '" title="Ocultar">×</button></li>';
            }).join("");
            var grupos = {};
            T.catalogo.forEach(function (c) {
                if (visSet.has(c.clave) || (q && (c.etiqueta + " " + c.grupo).toLowerCase().indexOf(q) === -1)) return;
                (grupos[c.grupo] = grupos[c.grupo] || []).push(c);
            });
            pDisp.innerHTML = Object.keys(grupos).map(function (g) {
                return '<div class="xml-grupo">' + esc(g) + "</div>" + grupos[g].map(function (c) {
                    return '<label class="xml-disp"><input type="checkbox" data-mostrar="' + esc(c.clave) + '"> ' + esc(c.etiqueta) + "</label>";
                }).join("");
            }).join("") || '<p class="xml-tenue" style="padding:10px">Ya están todas visibles.</p>';
        }
        panel.querySelector("[data-cerrar]").addEventListener("click", function () { panel.hidden = true; });
        pBuscar.addEventListener("input", pintarPanel);
        panel.querySelector("[data-fabrica]").addEventListener("click", function () { api.aplicarVista(null); });
        pDisp.addEventListener("change", function (e) {
            var k = e.target.dataset.mostrar; if (!k) return;
            T.cols.push({ clave: k, ancho: 0 }); guardarCols(); pintarPanel(); pintar();
        });
        var arrP = null;
        pVis.addEventListener("click", function (e) {
            var k = e.target.dataset.ocultar;
            if (!k || T.cols.length === 1) return;
            T.cols = T.cols.filter(function (c) { return c.clave !== k; }); guardarCols(); pintarPanel(); pintar();
        });
        pVis.addEventListener("dragstart", function (e) { var li = e.target.closest("li"); if (li) { arrP = li.dataset.clave; e.dataTransfer.setData("text/plain", arrP); } });
        pVis.addEventListener("dragover", function (e) {
            var li = e.target.closest("li"); if (!li || !arrP) return;
            e.preventDefault();
            pVis.querySelectorAll(".xml-destino").forEach(function (x) { x.classList.remove("xml-destino"); });
            li.classList.add("xml-destino");
        });
        pVis.addEventListener("drop", function (e) {
            var li = e.target.closest("li"); if (!li || !arrP) return;
            e.preventDefault(); moverColumna(arrP, li.dataset.clave, false); arrP = null;
        });
        document.addEventListener("keydown", function (e) { if (e.key === "Escape") panel.hidden = true; });

        var api = {
            seleccion: T.seleccion,
            iniciarColumnas: function (predeterminadaGuardada) { prepararColumnas(predeterminadaGuardada); },
            ponerFilas: function (filas) {
                T.datos = filas.slice();
                ordenar();
                var validas = new Set(T.datos.map(function (f) { return f[claveFila]; }));
                T.seleccion.forEach(function (k) { if (!validas.has(k)) T.seleccion.delete(k); });
                pintar(); avisarSeleccion();
            },
            repintarFilas: function () { pintarFilas(true); },
            filas: function () { return T.datos; },
            columnas: function () { return T.cols; },
            vistaActual: function () { return T.vista; },
            orden: function () { return { clave: T.orden.clave, dir: T.orden.dir }; },
            aplicarVista: function (vista) {
                T.cols = (vista ? vista.columnas : deFabrica()).filter(function (c) { return colPorClave(c.clave); });
                if (!T.cols.length) T.cols = deFabrica();
                T.vista = vista ? vista.nombre : "";
                guardarCols(); pintar(); if (!panel.hidden) pintarPanel();
            },
            marcarVista: function (nombre) { T.vista = nombre || ""; guardarCols(); },
            /* (pase 53) las de fábrica vigentes llegaron otra vez del servidor (p. ej. al cambiar de periodo): «Regresar a la
               vista Fiscontable» usa estas. Si la tabla estaba en «Fiscontable» sin mover nada, pasa a las nuevas; si no, se
               queda como está. true si cambió lo que se ve. */
            ponerPredeterminadas: function (lista) {
                var antes = firmaDe(deFabrica()), sinMover = (!T.vista || T.vista === "Fiscontable") && firmaDe(T.cols) === antes;
                T.predeterminadas = (lista || []).slice();
                if (!sinMover || firmaDe(deFabrica()) === antes || !deFabrica().length) return false;
                var anchos = {};
                T.cols.forEach(function (c) { anchos[c.clave] = c.ancho || 0; });
                T.cols = deFabrica().map(function (c) { return { clave: c.clave, ancho: anchos[c.clave] || 0 }; });
                guardarCols(); pintar(); if (!panel.hidden) pintarPanel();
                return true;
            },
            limpiarSeleccion: function () { T.seleccion.clear(); pintarFilas(true); pintar(); avisarSeleccion(); },
            abrirPanelColumnas: function () { panel.hidden = false; pintarPanel(); if (o.alAbrirPanel) o.alAbrirPanel(pExtra); },
            panelExtra: function () { return pExtra; },
            etiqueta: function (clave) { var c = colPorClave(clave); return c ? c.etiqueta : clave; },
            formato: formato
        };
        return api;
    }

    /* ---------- menú de vistas guardadas */
    function menuVistas(o) {
        var vistas = [];
        function actual() { var n = o.tabla.vistaActual(); return vistas.find(function (v) { return v.nombre === n; }) || null; }
        function item(accion, nombre, texto, clase) {
            return '<button type="button" data-accion="' + accion + '" data-nombre="' + esc(nombre) + '"' + (clase ? ' class="' + clase + '"' : "") + ">" + texto + "</button>";
        }
        function pintar() {
            var v = actual();
            o.etiqueta.textContent = "Vista: " + (v ? v.nombre : "Fiscontable");      // como en Conciliación («Vista: …»)
            o.etiqueta.title = o.etiqueta.textContent;          // si el nombre es largo se corta con «…» (common.css): aquí completo
            var h = [item("aplicar", "", "Fiscontable", !v ? "xml-activa" : "")];
            vistas.forEach(function (p) { h.push(item("aplicar", p.nombre, esc(p.nombre) + (p.predeterminada ? " ★" : ""), v && p.nombre === v.nombre ? "xml-activa" : "")); });
            h.push('<div class="xml-separador"></div>');
            if (v) h.push(item("guardar", v.nombre, "Guardar cambios en «" + esc(v.nombre) + "»"));
            h.push(item("nueva", "", "Guardar como vista nueva…"));
            if (v) h.push(item("pred", v.nombre, v.predeterminada ? "Ya no abrir siempre con esta vista" : "Abrir siempre con esta vista ★"));
            if (v) h.push(item("borrar", v.nombre, "Borrar «" + esc(v.nombre) + "»", "xml-peligro"));
            o.menu.innerHTML = h.join("");
        }
        async function recargar() { try { vistas = await o.listar(); } catch (e) { vistas = []; } pintar(); }
        o.menu.addEventListener("click", async function (e) {
            e.stopPropagation();
            var b = e.target.closest("[data-accion]"); if (!b) return;
            o.menu.hidden = true;
            var v = actual(), accion = b.dataset.accion;
            try {
                if (accion === "aplicar") o.tabla.aplicarVista(vistas.find(function (x) { return x.nombre === b.dataset.nombre; }) || null);
                else if (accion === "guardar" && v) { await o.guardar(v.nombre, v.predeterminada, o.tabla.columnas()); await recargar(); }
                else if (accion === "nueva") {
                    var n = prompt("Nombre de la vista nueva (por ejemplo: Cobranza del mes):", "");
                    if (!n || !n.trim()) return;
                    await o.guardar(n.trim().slice(0, 60), false, o.tabla.columnas());
                    o.tabla.marcarVista(n.trim().slice(0, 60)); await recargar();
                }
                else if (accion === "pred" && v) { await o.guardar(v.nombre, !v.predeterminada, v.columnas); await recargar(); }
                else if (accion === "borrar" && v) {
                    if (!(await Fiscontable.preguntar("¿Borrar la vista «" + v.nombre + "»?"))) return;
                    await o.borrar(v); await recargar(); o.tabla.aplicarVista(null);
                }
            } catch (err) { Fiscontable.aviso ? Fiscontable.aviso(err.message) : Fiscontable.avisar(err.message); }
            pintar();
        });
        return {
            recargar: recargar, pintar: pintar,
            predeterminada: function () { return vistas.find(function (v) { return v.predeterminada; }) || null; }
        };
    }

    /* ---------- tabla estándar (G-04): barra de herramientas + tabla + estados, en una pieza
       var t = FCTabla.estandar({
           contenedor: div vacío, id: "validador" (vistas guardadas en el servidor con este nombre),
           catalogo, predeterminadas, sellos, claveFila, celda, claseFila, alClic, alSeleccionar,  (como FCTabla.crear)
           buscar: { texto: "Buscar…", campos: ["uuid", "rfc"] },
           filtros: [{ clave, etiqueta, texto: function (v) {}, orden: [valores] }],   se eligen en "Filtros" y quedan como etiquetas
           rapidos: { clave, valores: [{ valor, etiqueta }] },          etiquetas con conteo arriba de la tabla
           exportar: { nombre: "Archivo.xlsx", hoja: "Datos", porValor: { clave, valores: [...] },
                       extras: [{ texto, accion(filas) }],     más opciones en el menú «Descargar ▾»
                       enBarra: false,                         sin botón: la página lo pone en su propio «Descargar» (t.exportar())
                       servidor: function () { return { ruta: "/api/…/excel/tabla", cuerpo: {…}, extra: fn(filas, cols) } },
                       totales: true },                        24-nov-2026 (decisión A, Avance 2): el Excel lo arma el servidor
                                                               (core/excel_tabla: encabezado de siempre y nombre de core/nombres)
                                                               con lo que se ve: columnas en su orden, filtros, búsqueda o solo lo
                                                               marcado; en la barra sale un solo botón «Descargar Excel»
           vacio: { titulo, texto }, extra: [elementos que van junto a los botones]
           armar: function (filtradas) { return filas },   2-dic-2026 (pase 48 G): el buscador y los filtros van sobre los datos
                                                           (los CFDI) y esto arma lo que se ve (un renglón por proveedor y, abajo,
                                                           sus hijas: ver «Filas hijas» arriba); alFiltrar recibe lo filtrado
           totalDe: function (fila, clave) { return número }   lo que suma esa fila en el pie (ver arriba)
       });
       t.cuentas(clave) → {valor: cuántas}   t.filtrarVarios({clave: valor|null})   (30-dic-2026: el semáforo de Inicio)
       En el catálogo, ordenPor: "otra clave" ordena esa columna por un número de la fila.
       t.ponerDatos(filas)  t.cargando()  t.error(mensaje, reintentar)  t.visibles()  t.filtrar(clave, valor)  t.tabla
       t.quitarSeleccion()   alClic(fila, filasVisibles, evento)   t.estadoFiltros() / t.ponerFiltros(x) (pase 48 G) */
    function estandar(o) {
        var raiz = o.contenedor;
        var F = { datos: [], buscar: "", filtros: {}, rapido: null };
        raiz.classList.add("fct");
        raiz.innerHTML =
            '<div class="xml-chips fct-rapidos" hidden></div>' +
            '<div class="xml-toolbar fct-barra">' +
                (o.buscar ? '<input type="search" class="fct-buscar" placeholder="' + esc(o.buscar.texto || "Buscar…") + '" aria-label="Buscar">' : "") +
                '<div class="xml-toolbar__der"><span class="fct-extra"></span>' +
                    (o.filtros && o.filtros.length ? '<div class="xml-menu"><button type="button" class="xml-btn" data-fct="filtros" aria-haspopup="true">Filtros<span class="xml-insignia" hidden></span></button>' +
                        '<div class="xml-menu__lista xml-menu__lista--filtros fct-menu-filtros" hidden></div></div>' : "") +
                    '<button type="button" class="xml-btn" data-fct="columnas">Columnas</button>' +
                    '<div class="xml-menu"><button type="button" class="xml-btn" data-fct="vistas" aria-haspopup="true"><span class="fct-vista">Vista: Fiscontable</span> ▾</button>' +
                        '<div class="xml-menu__lista fct-menu-vistas" hidden></div></div>' +
                    (o.exportar && o.exportar.enBarra !== false && o.exportar.servidor && !(o.exportar.extras || []).length
                        ? '<button type="button" class="xml-btn fct-excel-unico" data-fct="excel" disabled title="No hay renglones que descargar">Descargar Excel</button>' :
                     o.exportar && o.exportar.enBarra !== false ? '<div class="xml-menu"><button type="button" class="xml-btn" data-fct="descargar" aria-haspopup="true" disabled title="No hay renglones que descargar">Descargar ▾</button>' +
                        '<div class="xml-menu__lista fct-menu-descargar" hidden><button type="button" data-fct="excel">Excel de esta tabla</button>' +
                        ((o.exportar.extras || []).map(function (x, i) { return '<button type="button" data-fct-extra="' + i + '">' + esc(x.texto) + "</button>"; }).join("")) +
                        "</div></div>" : "") +
                "</div></div>" +
            '<div class="xml-filtros-activos fct-chips" hidden></div>' +
            '<div class="fct-estado" hidden></div>' +
            '<div class="xml-tabla-caja fct-caja"></div>';
        var q = function (sel) { return raiz.querySelector(sel); };
        var caja = q(".fct-caja"), estado = q(".fct-estado"), menuF = q(".fct-menu-filtros"), menuV = q(".fct-menu-vistas"), menuD = q(".fct-menu-descargar");
        (o.extra || []).forEach(function (el) { q(".fct-extra").appendChild(el); });

        var tabla = crear({
            caja: caja, id: o.id, catalogo: o.catalogo, predeterminadas: o.predeterminadas, sellos: o.sellos, etiquetas: o.etiquetas, anchoClave: o.anchoClave,
            claveFila: o.claveFila, celda: o.celda, claseFila: o.claseFila, alSeleccionar: o.alSeleccionar, ligaFila: o.ligaFila, totalDe: o.totalDe,
            alClic: o.alClic ? function (f, ev) { o.alClic(f, tabla.filas(), ev); } : null,
            alCambiarColumnas: function () { vistas.pintar(); }
        });
        var vistas = menuVistas({
            menu: menuV, etiqueta: q(".fct-vista"), tabla: tabla,
            listar: function () { return pedir("GET"); },
            guardar: function (nombre, pred, cols) { return pedir("PUT", { nombre: nombre, columnas: cols, predeterminada: !!pred }); },
            borrar: function (v) { return pedir("DELETE", null, v.id); }
        });
        async function pedir(metodo, cuerpo, idVista) {
            var r = await fetch(Fiscontable.API + "/api/vistas/" + encodeURIComponent(o.id) + (idVista ? "/" + idVista : ""), {
                method: metodo, credentials: "include",
                headers: cuerpo ? { "Content-Type": "application/json" } : {}, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
            if (!r.ok) throw new Error(await Fiscontable.leerError(r));
            return r.json();
        }
        tabla.iniciarColumnas(null);
        vistas.recargar().then(function () {
            var pred = vistas.predeterminada();
            if (pred && !leerLocal("tabla:" + o.id + ":cols")) tabla.aplicarVista(pred);
        });


        function textoValor(f, v) { return f.texto ? f.texto(v) : String(v); }
        function pasa(fila, excepto) {
            if (F.rapido !== null && o.rapidos && excepto !== "rapido" && String(fila[o.rapidos.clave]) !== F.rapido) return false;
            for (var k in F.filtros) if (k !== excepto && String(fila[k]) !== F.filtros[k]) return false;
            if (F.buscar && excepto !== "buscar") {
                var campos = (o.buscar && o.buscar.campos) || o.catalogo.map(function (c) { return c.clave; });
                var hay = campos.some(function (c) { return String(fila[c] == null ? "" : fila[c]).toLowerCase().indexOf(F.buscar) >= 0; });
                if (!hay) return false;
            }
            return true;
        }
        function visiblesAhora() { return F.datos.filter(function (f) { return pasa(f); }); }

        function pintarRapidos() {
            var cont = q(".fct-rapidos");
            if (!o.rapidos || !F.datos.length) { cont.hidden = true; return; }
            var base = F.datos.filter(function (f) { return pasa(f, "rapido"); });
            var h = ['<button type="button" class="xml-chip' + (F.rapido === null ? " xml-chip--activo" : "") + '" data-rapido="">Todos<span>' + base.length + "</span></button>"];
            o.rapidos.valores.forEach(function (r) {
                var n = base.filter(function (f) { return String(f[o.rapidos.clave]) === String(r.valor); }).length;
                if (!n && F.rapido !== String(r.valor)) return;
                h.push('<button type="button" class="xml-chip' + (F.rapido === String(r.valor) ? " xml-chip--activo" : "") + '" data-rapido="' + esc(r.valor) + '">' + esc(r.etiqueta) + "<span>" + n + "</span></button>");
            });
            cont.innerHTML = h.join(""); cont.hidden = false;
        }
        function pintarChips() {
            var cont = q(".fct-chips"), chips = [];
            Object.keys(F.filtros).forEach(function (k) {
                var f = (o.filtros || []).find(function (x) { return x.clave === k; }) || { etiqueta: k };
                chips.push('<span class="ui-chip">' + esc(f.etiqueta) + ": <b>" + esc(textoValor(f, F.filtros[k])) + '</b><button type="button" data-quitar="' + esc(k) + '" aria-label="Quitar filtro">×</button></span>');
            });
            if (chips.length > 1) chips.push('<button type="button" class="xml-enlace" data-quitar="*">Quitar todos</button>');
            cont.innerHTML = chips.join(""); cont.hidden = !chips.length;
            var ins = q("[data-fct=filtros] .xml-insignia");
            if (ins) { ins.hidden = !Object.keys(F.filtros).length; ins.textContent = Object.keys(F.filtros).length; }
        }
        function pintarMenuFiltros() {
            if (!menuF) return;
            menuF.innerHTML = o.filtros.map(function (f) {
                var cuenta = {};
                F.datos.forEach(function (fila) { if (!pasa(fila, f.clave)) return; var v = fila[f.clave]; if (v === "" || v == null) return; cuenta[v] = (cuenta[v] || 0) + 1; });
                var vals = Object.keys(cuenta).sort();
                if (f.orden) vals.sort(function (a, b) { return f.orden.indexOf(a) - f.orden.indexOf(b); });
                return '<label class="fct-filtro"><span>' + esc(f.etiqueta) + '</span><select class="ui-select" data-filtro="' + esc(f.clave) + '">' +
                    '<option value="">Todos</option>' + vals.map(function (v) {
                        return '<option value="' + esc(v) + '"' + (F.filtros[f.clave] === v ? " selected" : "") + ">" + esc(textoValor(f, v)) + " (" + cuenta[v] + ")</option>";
                    }).join("") + "</select></label>";
            }).join("") + (Object.keys(F.filtros).length      // 22-nov-2026 (barrido de botones): sin filtros puestos no hace nada; lo dice
                ? '<button type="button" class="xml-enlace" data-quitar="*">Quitar todos los filtros</button>'
                : '<button type="button" class="xml-enlace" data-quitar="*" disabled title="No hay filtros puestos">Quitar todos los filtros</button>');
        }
        function aplicar() {
            var vis = visiblesAhora();
            estado.hidden = true; caja.hidden = false;
            if (!F.datos.length && o.vacio) {
                estado.innerHTML = '<div class="ui-vacio">' + Fiscontable.icono("documento") + "<b>" + esc(o.vacio.titulo || "Sin datos") + "</b><span>" + esc(o.vacio.texto || "") + "</span></div>";
                estado.hidden = false; caja.hidden = true;
            }
            tabla.ponerFilas(o.armar ? o.armar(vis) : vis);       // (pase 48 G) o.armar: de lo filtrado, las filas que se ven (agrupadas)
            pintarRapidos(); pintarChips(); if (menuF && !menuF.hidden) pintarMenuFiltros();
            var bx = q("[data-fct=descargar]") || q(".fct-excel-unico");
            if (bx && !bx.dataset.ocupado) { bx.disabled = !vis.length; bx.title = vis.length ? "Como ves la tabla: sus columnas, tus filtros o lo marcado" : "No hay renglones que descargar"; }
            if (o.alFiltrar) o.alFiltrar(vis);
        }

        raiz.addEventListener("click", function (e) {
            var b = e.target.closest("[data-fct],[data-rapido],[data-quitar],[data-fct-extra]");
            if (!b) return;
            if (b.dataset.fctExtra !== undefined) { menuD.hidden = true; o.exportar.extras[+b.dataset.fctExtra].accion(tabla.filas()); return; }
            if (b.dataset.rapido !== undefined) { F.rapido = b.dataset.rapido === "" ? null : b.dataset.rapido; aplicar(); return; }
            if (b.dataset.quitar !== undefined) {
                if (b.dataset.quitar === "*") { F.filtros = {}; F.rapido = null; } else delete F.filtros[b.dataset.quitar];
                aplicar(); return;
            }
            var que = b.dataset.fct;
            if (que === "columnas") tabla.abrirPanelColumnas();
            else if (que === "filtros" || que === "vistas" || que === "descargar") {
                e.stopPropagation();
                var m = que === "filtros" ? menuF : que === "vistas" ? menuV : menuD, abrir = m.hidden;
                [menuF, menuV, menuD].forEach(function (x) { if (x) x.hidden = true; });
                if (abrir) { if (que === "filtros") pintarMenuFiltros(); else if (que === "vistas") vistas.pintar(); m.hidden = false; }
            } else if (que === "excel") { if (menuD) menuD.hidden = true; exportar(); }
        });
        if (menuF) {
            menuF.addEventListener("click", function (e) {
                e.stopPropagation();
                // 22-nov-2026 (barrido de botones): «Quitar todos los filtros» vive dentro de este menú y el stopPropagation de arriba
                // impedía que llegara al manejador general: con filtros puestos, el botón no hacía nada
                if (e.target.closest("[data-quitar]") && !e.target.closest("[data-quitar]").disabled) { F.filtros = {}; F.rapido = null; aplicar(); pintarMenuFiltros(); }
            });
            menuF.addEventListener("change", function (e) {
                var s = e.target.closest("[data-filtro]"); if (!s) return;
                if (s.value) F.filtros[s.dataset.filtro] = s.value; else delete F.filtros[s.dataset.filtro];
                aplicar(); pintarMenuFiltros();
            });
        }
        document.addEventListener("click", function (e) {
            [menuF, menuV, menuD].forEach(function (m) { if (m && !m.hidden && !m.parentNode.contains(e.target)) m.hidden = true; });
        });
        var bus = q(".fct-buscar"), tBus = null;
        if (bus) bus.addEventListener("input", function () {
            clearTimeout(tBus);
            tBus = setTimeout(function () { F.buscar = bus.value.trim().toLowerCase(); aplicar(); }, 150);
        });

        function columnasExcel() {
            return tabla.columnas().map(function (x) {
                var c = o.catalogo.find(function (k) { return k.clave === x.clave; });
                return c ? { titulo: c.etiqueta, clave: c.clave, tipo: c.tipo === "moneda" ? "moneda" : c.tipo === "fecha" ? "fecha" : "texto" } : null;
            }).filter(Boolean);
        }
        // 24-nov-2026 (decisión A, Avance 2): qué recortó la tabla, para que arriba del Excel lo diga
        function describirFiltros(marcadas) {
            if (marcadas) return "Solo " + (marcadas === 1 ? "el renglón marcado" : "los " + marcadas + " renglones marcados");
            var partes = [];
            if (F.rapido !== null && o.rapidos) {
                var r = o.rapidos.valores.find(function (v) { return String(v.valor) === F.rapido; });
                partes.push("Solo «" + (r ? r.etiqueta : F.rapido) + "»");
            }
            Object.keys(F.filtros).forEach(function (k) {
                var f = (o.filtros || []).find(function (x) { return x.clave === k; }) || { etiqueta: k };
                partes.push(f.etiqueta + ": " + textoValor(f, F.filtros[k]));
            });
            if (F.buscar) partes.push("búsqueda «" + F.buscar + "»");
            return partes.join(" · ");
        }
        function valorExcel(c, f) {
            var v = f[c.clave];
            if (v === undefined || v === null) return "";
            if (typeof v === "object") return "";
            if (typeof v === "boolean") return v ? "Sí" : "No";
            return v;
        }
        async function exportarServidor() {
            var x = o.exportar, meta = x.servidor() || {}, sel = tabla.seleccion, clave = o.claveFila || "uuid";
            var vis = tabla.filas().filter(function (f) { return !sel.size || sel.has(f[clave]); });
            var cols = tabla.columnas().map(function (k) { return o.catalogo.find(function (c) { return c.clave === k.clave; }); }).filter(Boolean);
            if (meta.extra) cols = cols.concat(meta.extra(vis, cols) || []);
            var cuerpo = Object.assign({}, meta.cuerpo || {}, {
                columnas: cols.map(function (c) { return { titulo: c.etiqueta, tipo: c.tipo || "texto" }; }),
                filas: vis.map(function (f) { return cols.map(function (c) { return valorExcel(c, f); }); }),
                hoja: typeof x.hoja === "function" ? x.hoja() : (x.hoja || ""), filtros: describirFiltros(sel.size ? vis.length : 0),
                vista: tabla.vistaActual() || "Fiscontable", totales: !!x.totales });
            var r = await fetch(Fiscontable.API + meta.ruta, { method: "POST", credentials: "include",
                headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
            if (!r.ok) throw new Error(await Fiscontable.leerError(r));
            var m = /filename="?([^";]+)"?/.exec(r.headers.get("Content-Disposition") || "");
            Fiscontable.guardarArchivo(await r.blob(), m ? m[1] : "Tabla.xlsx");
        }
        async function exportar() {
            var x = o.exportar;
            if (x.servidor) {
                var b = q(".fct-excel-unico"), texto = b && b.textContent;
                if (b) { b.disabled = true; b.dataset.ocupado = "1"; b.textContent = "Generando…"; }
                try { await exportarServidor(); }
                catch (err) { if (b) { Fiscontable.toast ? Fiscontable.toast(err.message) : Fiscontable.avisar(err.message); } else throw err; }
                finally { if (b) { delete b.dataset.ocupado; b.textContent = texto; b.disabled = !tabla.filas().length; } }
                return;
            }
            var vis = tabla.filas(), cols = columnasExcel();
            var hojas = [{ hoja: x.hoja || "Datos", columnas: cols, filas: vis }];
            if (x.porValor) x.porValor.valores.forEach(function (v) {
                var filas = vis.filter(function (f) { return String(f[x.porValor.clave]) === String(v); });
                if (filas.length) hojas.push({ hoja: String(v), columnas: cols, filas: filas });
            });
            Fiscontable.excel(typeof x.nombre === "function" ? x.nombre() : x.nombre, hojas)
                .catch(function (err) { Fiscontable.toast ? Fiscontable.toast(err.message) : Fiscontable.avisar(err.message); });
        }

        return {
            tabla: tabla,
            ponerDatos: function (filas) { F.datos = (filas || []).slice(); aplicar(); },
            datos: function () { return F.datos; },
            // 30-dic-2026: cuántas filas hay de cada valor con los DEMÁS filtros y la búsqueda puestos (lo mismo que dice «Filtros»)
            cuentas: function (clave) {
                var c = {}; F.datos.forEach(function (f) { if (pasa(f, clave)) c[f[clave]] = (c[f[clave]] || 0) + 1; }); return c;
            },
            // varios filtros de un jalón (clave: valor o null), sin repintar por cada uno; solo toca los que se mandan
            filtrarVarios: function (x) {
                Object.keys(x).forEach(function (k) { if (x[k] === null || x[k] === "") delete F.filtros[k]; else F.filtros[k] = String(x[k]); }); aplicar();
            },
            visibles: function () { return tabla.filas(); },
            filtrar: function (clave, valor) { if (valor === null || valor === "") delete F.filtros[clave]; else F.filtros[clave] = String(valor); aplicar(); },
            rapido: function (valor) { F.rapido = valor === null ? null : String(valor); aplicar(); },
            limpiar: function () { F.filtros = {}; F.rapido = null; F.buscar = ""; if (bus) bus.value = ""; },
            // 2-dic-2026 (pase 48 G): pasar la búsqueda y los filtros a otra tabla de la misma pantalla (sin repintar)
            estadoFiltros: function () { return { buscar: F.buscar, texto: bus ? bus.value : "", filtros: Object.assign({}, F.filtros), rapido: F.rapido }; },
            ponerFiltros: function (x) {
                x = x || {}; F.buscar = x.buscar || ""; F.rapido = x.rapido === undefined ? null : x.rapido;
                F.filtros = Object.assign({}, x.filtros || {}); if (bus) bus.value = x.texto || "";
            },
            exportar: function () { return exportar(); },
            quitarSeleccion: function () { tabla.seleccion.clear(); aplicar(); if (o.alSeleccionar) o.alSeleccionar(tabla.seleccion); },
            cargando: function (texto) {
                caja.hidden = true; estado.hidden = false;
                var filas = ""; for (var i = 0; i < 8; i++) filas += '<span class="ui-skel" style="width:' + (60 + (i * 37) % 40) + '%"></span>';
                estado.innerHTML = '<div class="fct-esqueleto" aria-busy="true">' + (texto ? '<p class="xml-tenue">' + esc(texto) + "</p>" : "") + filas + "</div>";
            },
            error: function (mensaje, reintentar) {
                caja.hidden = true; estado.hidden = false;
                estado.innerHTML = '<div class="ui-falla">' + Fiscontable.icono("alerta") + "<b>No se pudo cargar</b><span>" + esc(mensaje || "") + "</span>" +
                    (reintentar ? '<button type="button" class="ui-btn ui-btn--secundario ui-btn--32 fct-reintentar">Reintentar</button>' : "") + "</div>";
                var r = estado.querySelector(".fct-reintentar"); if (r) r.addEventListener("click", reintentar);
            },
            mensaje: function (titulo, texto) {
                caja.hidden = true; estado.hidden = false;
                estado.innerHTML = '<div class="ui-vacio">' + Fiscontable.icono("documento") + "<b>" + esc(titulo) + "</b><span>" + esc(texto || "") + "</span></div>";
            }
        };
    }

    window.FCTabla = { crear: crear, menuVistas: menuVistas, formato: formato, estandar: estandar };
})();
