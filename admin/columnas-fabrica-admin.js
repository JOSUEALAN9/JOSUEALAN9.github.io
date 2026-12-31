/*
 * admin/columnas-fabrica-admin.js — Sistema › Columnas de fábrica (solo el administrador del sistema).
 * 14-dic-2026 (pase 53, el dueño): las columnas de la vista «Fiscontable» de Conciliación y de cada pestaña de Administración
 * de XML, para todas las cuentas. Se elige la tabla, se ordenan las visibles (arrastrar o ↑ ↓), se agregan o quitan desde el
 * catálogo (agrupado y con buscador, como el panel «Columnas» de la tabla), «Guardar» y «Regresar a las de Fiscontable
 * original». Servidor: modulos/admin/columnas_fabrica.py (GET/PUT/DELETE /api/admin/columnas-fabrica).
 * Estilos: los del panel de columnas (herramientas/xml/xml.css: xml-lista, xml-grupo, xml-disp) y admin/columnas-fabrica-admin.css.
 */
(function () {
    "use strict";
    var API = Fiscontable.API, esc = Fiscontable.escapar;
    var caja = document.getElementById("columnas-fabrica-admin");
    if (!caja) return;

    var E = { tablas: [], tope: 60, clave: null, cols: [], ocupado: false };

    async function api(ruta, op) {
        var r = await fetch(API + ruta, Object.assign({ credentials: "include" }, op || {}));
        if (!r.ok) throw new Error(await Fiscontable.leerError(r));
        return r.json();
    }
    function tabla() { return E.tablas.find(function (t) { return t.clave === E.clave; }) || null; }
    function porClave(k) { var t = tabla(); return t ? t.catalogo.find(function (c) { return c.clave === k; }) : null; }
    function igual(a, b) { return a.join("|") === b.join("|"); }
    function conCambios() { var t = tabla(); return !!t && !igual(E.cols, t.vigentes); }
    function fecha(iso) {
        if (!iso) return "";
        var d = new Date(/Z|[+-]\d\d:?\d\d$/.test(iso) ? iso : iso + "Z");
        return isNaN(d) ? iso : d.toLocaleString("es-MX", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
    }

    function textoOpcion(t) { return t.donde + " · " + t.nombre + (t.cambiada ? " (cambiada)" : ""); }

    function armar() {
        caja.innerHTML =
            '<div class="ui-tarjeta cfa-cabeza">' +
                '<h3 class="cfa-titulo">Columnas de fábrica</h3>' +
                '<p class="cfa-nota">Son las de la vista «Fiscontable». Aplican a todas las cuentas que usan esa vista y a los envíos por correo con ella. ' +
                    "Las vistas guardadas de cada persona o despacho no cambian.</p>" +
                '<div class="cfa-elegir"><label class="ui-etiqueta" for="cfa-tabla">Tabla</label>' +
                    '<select id="cfa-tabla" class="ui-select cfa-select">' + E.tablas.map(function (t) {
                        return '<option value="' + esc(t.clave) + '">' + esc(textoOpcion(t)) + "</option>";
                    }).join("") + "</select>" +
                    '<span class="cfa-estado" id="cfa-estado"></span></div>' +
                '<p class="ui-aviso ui-aviso--aviso cfa-viejas" id="cfa-viejas" hidden></p>' +
            "</div>" +
            '<div class="cfa-cuerpo">' +
                '<section class="ui-tarjeta cfa-caja" aria-labelledby="cfa-t-vis">' +
                    '<div class="cfa-caja__cabeza"><h4 id="cfa-t-vis">Visibles <span class="cfa-n" id="cfa-n"></span></h4>' +
                    '<span class="cfa-tenue">Arrastra o usa ↑ ↓ para ordenar</span></div>' +
                    '<ol class="xml-lista cfa-lista" id="cfa-visibles"></ol>' +
                "</section>" +
                '<section class="ui-tarjeta cfa-caja" aria-labelledby="cfa-t-disp">' +
                    '<div class="cfa-caja__cabeza"><h4 id="cfa-t-disp">Disponibles</h4></div>' +
                    '<input type="search" class="ui-input cfa-buscar" id="cfa-buscar" placeholder="Buscar columna o grupo…" aria-label="Buscar columna">' +
                    '<div class="cfa-disp" id="cfa-disponibles"></div>' +
                "</section>" +
            "</div>" +
            '<div class="cfa-pie">' +
                '<button type="button" class="ui-btn ui-btn--primario" id="cfa-guardar" disabled>Guardar</button>' +
                '<button type="button" class="ui-btn ui-btn--terciario" id="cfa-descartar" hidden>Descartar cambios</button>' +
                '<button type="button" class="ui-btn ui-btn--secundario cfa-regresar" id="cfa-regresar" hidden>Regresar a las de Fiscontable original</button>' +
                '<span class="cfa-msj" id="cfa-msj" role="status"></span>' +
            "</div>";
        var $ = function (id) { return document.getElementById(id); };
        $("cfa-tabla").addEventListener("change", elegir);
        $("cfa-buscar").addEventListener("input", pintarDisponibles);
        $("cfa-disponibles").addEventListener("change", function (e) {
            var k = e.target.dataset && e.target.dataset.agregar;
            if (!k || E.cols.indexOf(k) !== -1) return;
            if (E.cols.length >= E.tope) { e.target.checked = false; mensaje("Son " + E.tope + " columnas como máximo.", true); return; }
            E.cols.push(k); pintarListas();
            enfocar("cfa-visibles", '[data-clave="' + k + '"] [data-quitar]');
        });
        var vis = $("cfa-visibles");
        vis.addEventListener("click", function (e) {
            var b = e.target.closest("button"); if (!b) return;
            var k = b.closest("li").dataset.clave, i = E.cols.indexOf(k);
            if (b.dataset.quitar !== undefined) {
                if (E.cols.length === 1) { mensaje("Deja al menos una columna.", true); return; }
                E.cols.splice(i, 1); pintarListas();
                var sig = E.cols[Math.min(i, E.cols.length - 1)];
                enfocar("cfa-visibles", '[data-clave="' + sig + '"] [data-quitar]');
            } else if (b.dataset.mover) {
                var j = i + (+b.dataset.mover);
                if (j < 0 || j >= E.cols.length) return;
                E.cols.splice(i, 1); E.cols.splice(j, 0, k); pintarListas();
                enfocar("cfa-visibles", '[data-clave="' + k + '"] [data-mover="' + b.dataset.mover + '"]');
            }
        });
        var arrastrada = null;
        vis.addEventListener("dragstart", function (e) { var li = e.target.closest("li"); if (li) { arrastrada = li.dataset.clave; e.dataTransfer.setData("text/plain", arrastrada); } });
        vis.addEventListener("dragover", function (e) {
            var li = e.target.closest("li"); if (!li || !arrastrada) return;
            e.preventDefault();
            vis.querySelectorAll(".xml-destino").forEach(function (x) { x.classList.remove("xml-destino"); });
            li.classList.add("xml-destino");
        });
        vis.addEventListener("dragend", function () { arrastrada = null; vis.querySelectorAll(".xml-destino").forEach(function (x) { x.classList.remove("xml-destino"); }); });
        vis.addEventListener("drop", function (e) {
            var li = e.target.closest("li"); if (!li || !arrastrada) return;
            e.preventDefault();
            var de = E.cols.indexOf(arrastrada), a = E.cols.indexOf(li.dataset.clave);
            if (de !== -1 && a !== -1 && de !== a) { E.cols.splice(de, 1); E.cols.splice(a, 0, arrastrada); }
            arrastrada = null; pintarListas();
        });
        $("cfa-guardar").addEventListener("click", guardar);
        $("cfa-descartar").addEventListener("click", function () { var t = tabla(); if (t) { E.cols = t.vigentes.slice(); pintarListas(); mensaje(""); } });
        $("cfa-regresar").addEventListener("click", regresar);
    }

    function enfocar(lista, sel) {
        var x = document.getElementById(lista).querySelector(sel);
        if (x) x.focus();
    }
    function mensaje(texto, mal) {
        var m = document.getElementById("cfa-msj");
        if (!m) return;
        m.textContent = texto || "";
        m.className = "cfa-msj" + (texto ? (mal ? " cfa-msj--mal" : " cfa-msj--ok") : "");
    }

    function pintarCabeza() {
        var t = tabla(), est = document.getElementById("cfa-estado"), viejas = document.getElementById("cfa-viejas");
        if (!t) return;
        est.textContent = t.cambiada ? "Cambiada" + (t.actualizado_por ? " por " + t.actualizado_por : "") + (t.actualizado_en ? " el " + fecha(t.actualizado_en) : "")
            : "Las de Fiscontable original";
        est.classList.toggle("cfa-estado--cambiada", !!t.cambiada);
        var n = (t.ya_no_existen || []).length;
        viejas.hidden = !n;
        viejas.textContent = n ? (n === 1 ? "Una columna guardada ya no existe y no se usa: " : n + " columnas guardadas ya no existen y no se usan: ") +
            t.ya_no_existen.join(", ") + ". Al guardar se quitan." : "";
        var sel = document.getElementById("cfa-tabla");
        Array.prototype.forEach.call(sel.options, function (o) {
            var x = E.tablas.find(function (y) { return y.clave === o.value; });
            if (x) o.textContent = textoOpcion(x);
        });
    }

    function pintarListas() {
        var t = tabla();
        if (!t) return;
        var codigo = new Set(t.codigo);
        document.getElementById("cfa-n").textContent = "(" + E.cols.length + ")";
        document.getElementById("cfa-visibles").innerHTML = E.cols.map(function (k, i) {
            var c = porClave(k) || { clave: k, etiqueta: k, grupo: "" };
            return '<li draggable="true" data-clave="' + esc(k) + '"><span class="xml-agarre" aria-hidden="true">⋮⋮</span>' +
                '<span class="cfa-col"><span class="cfa-col__nombre">' + esc(c.etiqueta) + "</span>" +
                '<span class="cfa-col__grupo">' + esc(c.grupo || "") +
                (c.condicional ? " · solo si el periodo la trae" : "") + (codigo.has(k) ? "" : " · agregada") + "</span></span>" +
                '<span class="cfa-col__botones">' +
                '<button type="button" data-mover="-1" title="Subir" aria-label="Subir ' + esc(c.etiqueta) + '"' + (i === 0 ? " disabled" : "") + ">↑</button>" +
                '<button type="button" data-mover="1" title="Bajar" aria-label="Bajar ' + esc(c.etiqueta) + '"' + (i === E.cols.length - 1 ? " disabled" : "") + ">↓</button>" +
                '<button type="button" data-quitar title="Quitar" aria-label="Quitar ' + esc(c.etiqueta) + '">×</button></span></li>';
        }).join("");
        pintarDisponibles();
        var cambios = conCambios();
        document.getElementById("cfa-guardar").disabled = !cambios || E.ocupado;
        document.getElementById("cfa-descartar").hidden = !cambios;
        document.getElementById("cfa-regresar").hidden = !t.cambiada;
    }

    function pintarDisponibles() {
        var t = tabla();
        if (!t) return;
        var q = document.getElementById("cfa-buscar").value.trim().toLowerCase(), vis = new Set(E.cols), grupos = {}, orden = [];
        t.catalogo.forEach(function (c) {
            if (vis.has(c.clave) || (q && (c.etiqueta + " " + c.grupo).toLowerCase().indexOf(q) === -1)) return;
            if (!grupos[c.grupo]) { grupos[c.grupo] = []; orden.push(c.grupo); }
            grupos[c.grupo].push(c);
        });
        document.getElementById("cfa-disponibles").innerHTML = orden.map(function (g) {
            return '<div class="xml-grupo">' + esc(g) + "</div>" + grupos[g].map(function (c) {
                return '<label class="xml-disp"><input type="checkbox" data-agregar="' + esc(c.clave) + '"> ' + esc(c.etiqueta) +
                    (c.condicional ? ' <span class="cfa-tenue">· si hay datos</span>' : "") + "</label>";
            }).join("");
        }).join("") || '<p class="cfa-vacio">' + (q ? "Ninguna columna coincide con la búsqueda." : "Ya están todas visibles.") + "</p>";
    }

    async function elegir() {
        var sel = document.getElementById("cfa-tabla"), nueva = sel.value;
        if (nueva === E.clave) return;
        if (conCambios()) {
            var t = tabla();
            if (!(await Fiscontable.preguntar("¿Descartar los cambios sin guardar de «" + t.nombre + "»?", { si: "Descartar" }))) { sel.value = E.clave; return; }
        }
        E.clave = nueva;
        try { localStorage.setItem("fc-admin-columnas", nueva); } catch (e) { /* nada */ }
        E.cols = tabla().vigentes.slice();
        document.getElementById("cfa-buscar").value = "";
        mensaje("");
        pintarCabeza(); pintarListas();
    }

    function ponerTabla(t) {
        E.tablas = E.tablas.map(function (x) { return x.clave === t.clave ? t : x; });
        if (t.clave === E.clave) E.cols = t.vigentes.slice();          // (revisión) lo que contestó el servidor es de SU tabla
        pintarCabeza(); pintarListas();
    }

    /* (revisión del 14-dic) Mientras el servidor guarda o regresa no se cambia de tabla ni se tocan las listas: la respuesta
       caía sobre la tabla que estuviera elegida en ese momento (las columnas de una, pintadas como de otra y con «Guardar»
       prendido), y lo movido a media petición se perdía sin aviso. */
    function ocupar(si) {
        E.ocupado = !!si;
        var sel = document.getElementById("cfa-tabla"), cuerpo = caja.querySelector(".cfa-cuerpo");
        if (sel) sel.disabled = E.ocupado;
        if (cuerpo) cuerpo.inert = E.ocupado;
        ["cfa-descartar", "cfa-regresar"].forEach(function (id) { var b = document.getElementById(id); if (b) b.disabled = E.ocupado; });
    }

    async function guardar() {
        var t = tabla(), b = document.getElementById("cfa-guardar");
        if (!t || !conCambios() || E.ocupado) return;
        ocupar(true); b.disabled = true; mensaje("Guardando…");
        try {
            var d = await api("/api/admin/columnas-fabrica/" + encodeURIComponent(t.clave),
                              { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ columnas: E.cols }) });
            ocupar(false);
            ponerTabla(d.tabla);
            mensaje(d.tabla.cambiada ? "Guardado. Las cuentas lo ven al abrir o actualizar la pantalla." : "Guardado: son las de Fiscontable original.");
        } catch (e) {
            ocupar(false); mensaje(e.message, true); pintarListas();
        }
    }

    async function regresar() {
        var t = tabla();
        if (!t || !t.cambiada || E.ocupado) return;
        if (!(await Fiscontable.preguntar("¿Regresar «" + t.nombre + "» a las de Fiscontable original? Todas las cuentas con la vista «Fiscontable» las verán así.",
                                          { si: "Regresar" }))) return;
        if (E.ocupado) return;
        ocupar(true); document.getElementById("cfa-guardar").disabled = true; mensaje("Regresando…");
        try {
            var d = await api("/api/admin/columnas-fabrica/" + encodeURIComponent(t.clave), { method: "DELETE" });
            ocupar(false);
            ponerTabla(d.tabla);
            mensaje("Regresó a las de Fiscontable original.");
        } catch (e) { ocupar(false); mensaje(e.message, true); pintarListas(); }
    }

    async function cargar() {
        caja.innerHTML = '<div class="ui-tarjeta"><span class="ui-skel" style="width:40%;height:18px"></span><span class="ui-skel" style="width:70%;margin-top:12px"></span></div>';
        var d;
        try { d = await api("/api/admin/columnas-fabrica"); }
        catch (e) {
            caja.innerHTML = '<p class="ui-aviso ui-aviso--error"><span></span> <button type="button" class="ui-btn ui-btn--secundario" data-reintentar>Reintentar</button></p>';
            caja.querySelector(".ui-aviso span").textContent = e.message;
            caja.querySelector("[data-reintentar]").addEventListener("click", cargar);
            return;
        }
        E.tablas = d.tablas || []; E.tope = d.tope || 60;
        if (!E.tablas.length) { caja.innerHTML = '<p class="ui-aviso">No hay tablas que se puedan cambiar.</p>'; return; }
        var guardada = null;
        try { guardada = localStorage.getItem("fc-admin-columnas"); } catch (e) { guardada = null; }
        E.clave = E.tablas.some(function (t) { return t.clave === guardada; }) ? guardada : E.tablas[0].clave;
        E.cols = tabla().vigentes.slice();
        armar();
        document.getElementById("cfa-tabla").value = E.clave;
        pintarCabeza(); pintarListas();
    }

    // Lo que no se guardó no se pierde sin avisar al salir de la página
    window.addEventListener("beforeunload", function (e) { if (conCambios()) { e.preventDefault(); e.returnValue = ""; } });

    var cargado = false, vigia = new MutationObserver(revisar);
    function revisar() {
        var panel = caja.closest("[data-subpanel]");
        if (!cargado && panel && !panel.hidden) { cargado = true; vigia.disconnect(); cargar(); }
    }
    vigia.observe(caja.closest("[data-subpanel]"), { attributes: true, attributeFilter: ["hidden"] });
    document.addEventListener("DOMContentLoaded", revisar);
    revisar();
})();
