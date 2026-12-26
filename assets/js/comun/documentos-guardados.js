/* Ventana de documentos guardados (común a todos los módulos que guardan documentos): tabla con búsqueda, casillas
   para marcar varios o todos, «Ver» (visor de PDF de Fiscontable) y «Descargar» por documento, y descarga en ZIP
   de los marcados o de todos.
   Uso:
     Fiscontable.documentosGuardados({
       titulo, subtitulo,
       filtro: { etiqueta: "Ejercicio", opciones: [{valor, texto}], valor },        // opcional (un selector arriba)
       cargar: async function (valorFiltro) { return { nota, documentos: [{ id, celdas: [...], nombre, url }] }; },
       columnas: ["Mes", "Documento", …],
       zip: function (ids, valorFiltro) { return "url del ZIP"; },                   // opcional: si no, se arma aquí
       unidad: ["declaración", "declaraciones"],                                     // opcional: cómo se cuentan los renglones
       enviar: function (renglon) { Fiscontable.enviarCorreo({...}); }               // opcional: botón «Enviar por correo» por renglón
     })
   Un renglón puede juntar varios archivos (una declaración con su acuse, detalle y línea de captura):
     { id, celdas, docs: [{ id, etiqueta, nombre, url, titulo }] } → cada archivo sale como botón; las casillas y el ZIP
     usan todos sus archivos.
   19-nov-2026 (el dueño: «alguna opción para contraer los meses»):
     - agrupar: true → los renglones traen { grupo, grupoTitulo } (en orden) y salen bajo un encabezado plegable con
       cuántos tiene cada grupo; el primero abierto y los demás cerrados. Al buscar se abren todos.
     - una celda puede ser { texto, pastilla, etiqueta } → sale como pastilla corta (p. ej. Portal: nuevo / anterior).
   3-dic-2026 (pase 48 K, el dueño: filtros en «Declaraciones guardadas»), opcional:
     filtros: [{ clave, etiqueta, opciones: [{valor, texto}] | function (renglones) → [{valor, texto}] }]   selectores de aquí
       (el primero de cada uno, «Todos», con valor ""), junto al del ejercicio;
     aplicar: function (renglones, valores) → renglones   lo que se ve con esos valores ({clave: valor}); puede quitar renglones o
       archivos de un renglón. La tabla, la cuenta, la casilla de «todos» y los dos ZIP usan solo lo filtrado;
     cargar(…) puede regresar nota: function (renglonesFiltrados) → texto, para que el conteo de arriba también se filtre;
     zip(ids, valorFiltro, valores) recibe los valores, por si el servidor también filtra.
   3-dic-2026 (pase 49 S2, el dueño: «¿se puede mandar por correo una selección de varias o solo una por una?»), opcional:
     enviarVarios: function (renglones) → botón «Enviar por correo» en el pie: con renglones marcados, esos; sin marcar, todos los
       que se ven con los filtros (lo mismo que «Descargar todo»). Quien lo usa abre Fiscontable.enviarCorreo con sus archivos. */
(function () {
    "use strict";
    var esc = function (t) { return Fiscontable.escapar(t == null ? "" : String(t)); };
    var textoCelda = function (c) { return c && typeof c === "object" ? (c.texto == null ? "" : String(c.texto)) : (c == null ? "" : String(c)); };
    function pintarCelda(c) {
        // etiqueta: en el celular no hay encabezados de columna, así que la pastilla dice de qué es («Portal: Nuevo»)
        if (c && typeof c === "object" && c.pastilla) return '<span class="fc-docs-pastilla fc-docs-pastilla--' + esc(c.pastilla) + '"' +
            (c.etiqueta ? ' data-etiqueta="' + esc(c.etiqueta) + ': " title="' + esc(c.etiqueta + ": " + c.texto) + '"' : "") + ">" + esc(c.texto) + "</span>";
        return esc(textoCelda(c));
    }
    var E = {};

    function dialogo() {
        var d = document.getElementById("fc-docs");
        if (d) return d;
        d = document.createElement("dialog");
        d.id = "fc-docs";
        d.setAttribute("data-fc-solo-ver", "");     // una lista para ver y bajar: el aviso de versión nueva no la espera (barra.js)
        d.className = "fc-modal fc-modal--grande fc-modal--fija";
        d.innerHTML =
            '<div class="fc-modal__cabeza"><div><h2 data-d="titulo"></h2><p data-d="sub"></p></div><button type="button" class="fc-modal__cerrar" data-d="cerrar" aria-label="Cerrar">✕</button></div>' +
            '<div class="fc-modal__cuerpo">' +
            '  <div class="fc-docs-barra"><label class="fc-docs-filtro" data-d="filtro-caja" hidden><span data-d="filtro-etiqueta"></span><select data-d="filtro"></select></label>' +
            '    <span data-d="mas" style="display:contents"></span>' +
            '    <input type="search" data-d="buscar" placeholder="Buscar…"><span class="fc-docs-nota" data-d="nota"></span></div>' +
            '  <div class="fc-docs-tabla-caja"><table class="fc-docs-tabla"><thead data-d="cabeza"></thead><tbody data-d="filas"></tbody></table></div>' +
            '  <p class="fc-ic-error" data-d="error" hidden></p>' +
            "</div>" +
            '<div class="fc-modal__pie"><span class="fc-docs-cuenta" data-d="cuenta"></span>' +
            '  <button type="button" class="fc-btn fc-docs-correo" data-d="correo" hidden>' +
            '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>' +
            '<span data-d="correo-texto">Enviar por correo</span></button>' +
            '  <button type="button" class="fc-btn" data-d="zip-marcados" disabled>Descargar marcados (ZIP)</button>' +
            '  <button type="button" class="fc-btn fc-btn--principal" data-d="zip-todos">Descargar todo (ZIP)</button></div>';
        document.body.appendChild(d);
        var q = function (k) { return d.querySelector('[data-d="' + k + '"]'); };
        E.q = q;
        q("cerrar").addEventListener("click", function () { d.close(); });
        q("buscar").addEventListener("input", pintar);
        q("filtro").addEventListener("change", function () { cargar(this.value); });
        // 3-dic-2026 (pase 48 K): los filtros de aquí (Mes, Documento): no se vuelve a pedir nada, se filtra lo cargado
        q("mas").addEventListener("change", function (ev) {
            var sel = ev.target.closest("[data-filtro-local]"); if (!sel) return;
            E.valores[sel.dataset.filtroLocal] = sel.value;
            filtrar();
        });
        q("filas").addEventListener("change", function (ev) {
            var c = ev.target.closest("[data-sel]"); if (!c) return;
            if (c.checked) E.marcados[c.dataset.sel] = 1; else delete E.marcados[c.dataset.sel];
            contar();
        });
        d.querySelector("thead").addEventListener("change", function (ev) {
            if (!ev.target.matches("[data-todos]")) return;
            var v = ev.target.checked;
            visibles().forEach(function (x) { if (v) E.marcados[x.id] = 1; else delete E.marcados[x.id]; });
            pintar();
        });
        q("filas").addEventListener("click", function (ev) {
            var g = ev.target.closest("[data-grupo]");
            if (g) { if (E.cerrados[g.dataset.grupo]) delete E.cerrados[g.dataset.grupo]; else E.cerrados[g.dataset.grupo] = 1; pintar(); return; }
            var b = ev.target.closest("[data-accion]"); if (!b) return;
            var x = E.docs.filter(function (y) { return String(y.id) === b.dataset.id; })[0]; if (!x) return;
            if (b.dataset.accion === "enviar") { if (E.op.enviar) E.op.enviar(x); return; }
            var arch = archivos(x), uno = b.dataset.doc ? arch.filter(function (a) { return String(a.id) === b.dataset.doc; })[0] : arch[0];
            if (b.dataset.accion === "ver") Fiscontable.verPdf(uno.url, { titulo: uno.titulo || uno.nombre, nombre: uno.nombre });
            else if (arch.length > 1) zip(arch.map(function (a) { return String(a.id); }), b);
            else bajarUno(uno, b);
        });
        // 3-dic-2026 (pase 49 S2): los marcados o, si no hay, todo lo que se ve (con los filtros)
        q("correo").addEventListener("click", function () {
            if (!E.op.enviarVarios) return;
            var ids = Object.keys(E.marcados), filas = ids.length ? E.docs.filter(function (x) { return E.marcados[x.id]; }) : E.docs.slice();
            if (filas.length) E.op.enviarVarios(filas);
        });
        q("zip-marcados").addEventListener("click", function () { zip(idsDe(Object.keys(E.marcados)), this); });
        q("zip-todos").addEventListener("click", function () { zip(idsDe(E.docs.map(function (x) { return String(x.id); })), this); });
        return d;
    }

    // Los archivos de un renglón (él mismo, o los que junta) y los ids de archivo de varios renglones
    function archivos(x) { return x.docs && x.docs.length ? x.docs : [x]; }
    function idsDe(filas) {
        var out = [];
        filas.forEach(function (id) {
            var x = E.docs.filter(function (y) { return String(y.id) === String(id); })[0];
            if (x) archivos(x).forEach(function (a) { out.push(String(a.id)); });
        });
        return out;
    }
    function buscarArchivo(id) {
        for (var i = 0; i < E.docs.length; i++) {
            var a = archivos(E.docs[i]).filter(function (y) { return String(y.id) === String(id); })[0];
            if (a) return a;
        }
        return null;
    }

    async function cargar(valor) {
        E.filtroValor = valor; E.marcados = {};
        E.q("filas").innerHTML = '<tr><td colspan="99" class="fc-docs-vacio">Cargando…</td></tr>';
        E.q("error").hidden = true;
        var turno = E.turno = (E.turno || 0) + 1, r;          // dos años seguidos (u otra empresa): gana lo último pedido
        try {
            r = await E.op.cargar(valor);
            if (turno !== E.turno) return;
            E.todos = r.documentos || [];
            E.nota = r.nota || "";
        } catch (e) { if (turno !== E.turno) return; E.todos = []; E.nota = ""; E.q("error").textContent = e.message; E.q("error").hidden = false; }
        pintarFiltros();
        filtrar();
    }

    /* 3-dic-2026 (pase 48 K): E.todos = lo cargado del ejercicio; E.docs = lo que dejan ver los filtros de aquí (todo lo demás
       —tabla, marcados, cuenta, ZIP— trabaja sobre E.docs, como antes). Un valor que ya no existe en este ejercicio vuelve a «Todos». */
    function pintarFiltros() {
        var caja = E.q("mas"), fs = E.op.filtros || [];
        caja.innerHTML = fs.map(function (f) {
            var ops = typeof f.opciones === "function" ? f.opciones(E.todos) : (f.opciones || []);
            if (!ops.some(function (o) { return String(o.valor) === String(E.valores[f.clave] || ""); })) E.valores[f.clave] = "";
            return '<label class="fc-docs-filtro"><span>' + esc(f.etiqueta) + '</span><select data-filtro-local="' + esc(f.clave) + '">' +
                ops.map(function (o) { return '<option value="' + esc(o.valor) + '"' + (String(o.valor) === String(E.valores[f.clave] || "") ? " selected" : "") + ">" + esc(o.texto) + "</option>"; }).join("") +
                "</select></label>";
        }).join("");
    }
    function filtrar() {
        E.marcados = {};
        E.docs = E.op.aplicar ? E.op.aplicar(E.todos, E.valores) : E.todos;
        E.q("nota").textContent = typeof E.nota === "function" ? E.nota(E.docs) : E.nota;
        // Agrupados: abierto solo el primer grupo (el más reciente); los demás, cerrados
        E.cerrados = {};
        if (E.op.agrupar) E.docs.forEach(function (x, i) { if (i && x.grupo !== E.docs[0].grupo) E.cerrados[x.grupo] = 1; });
        pintar();
    }

    function visibles() {
        var b = (E.q("buscar").value || "").trim().toLowerCase();
        return E.docs.filter(function (x) { return !b || (x.celdas.map(textoCelda).join(" ") + " " + (x.grupoTitulo || "")).toLowerCase().indexOf(b) !== -1; });
    }

    function pintar() {
        var filas = visibles(), todos = filas.length && filas.every(function (x) { return E.marcados[x.id]; });
        E.q("cabeza").innerHTML = '<tr><th class="fc-docs-check"><input type="checkbox" data-todos title="Marcar todos"' + (todos ? " checked" : "") + "></th>" +
            E.op.columnas.map(function (c) { return "<th>" + esc(c) + "</th>"; }).join("") + '<th class="fc-docs-acc">' + (E.docs.some(function (x) { return x.docs; }) ? "Documentos" : "") + "</th></tr>";
        var buscando = !!(E.q("buscar").value || "").trim(), cuantos = {};
        if (E.op.agrupar) filas.forEach(function (x) { cuantos[x.grupo] = (cuantos[x.grupo] || 0) + 1; });
        var u = E.op.unidad || ["documento", "documentos"], previo = null;
        E.q("filas").innerHTML = filas.length ? filas.map(function (x) {
            var cabeza = "";
            if (E.op.agrupar && x.grupo !== previo) {
                previo = x.grupo;
                var abierto = buscando || !E.cerrados[x.grupo], n = cuantos[x.grupo];
                cabeza = '<tr class="fc-docs-grupo"><td colspan="99"><button type="button" class="fc-docs-grupo__btn" data-grupo="' + esc(x.grupo) + '" aria-expanded="' + abierto + '">' +
                    '<span class="fc-docs-grupo__flecha" aria-hidden="true"></span><b>' + esc(x.grupoTitulo || x.grupo) + '</b><span class="fc-docs-grupo__n">' + n + " " + (n === 1 ? u[0] : u[1]) + "</span></button></td></tr>";
            }
            if (E.op.agrupar && !buscando && E.cerrados[x.grupo]) return cabeza;
            return cabeza + '<tr><td class="fc-docs-check"><input type="checkbox" data-sel="' + esc(x.id) + '"' + (E.marcados[x.id] ? " checked" : "") + "></td>" +
                x.celdas.map(function (c, i) { return "<td" + (i === 0 ? ' class="fc-docs-principal"' : "") + ">" + pintarCelda(c) + "</td>"; }).join("") +
                '<td class="fc-docs-acc">' + (x.docs && x.docs.length
                    ? x.docs.map(function (a) { return '<button type="button" class="fc-docs-chip" data-accion="ver" data-id="' + esc(x.id) + '" data-doc="' + esc(a.id) + '" title="Ver ' + esc(a.etiqueta) + '">' + esc(a.etiqueta) + "</button>"; }).join("")
                    : '<button type="button" class="fc-docs-btn" data-accion="ver" data-id="' + esc(x.id) + '">' +
                      '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M2.5 12C4 7.5 7.7 5 12 5s8 2.5 9.5 7c-1.5 4.5-5.2 7-9.5 7s-8-2.5-9.5-7z"/><circle cx="12" cy="12" r="3"/></svg>Ver</button>') +
                (E.op.enviar ? '<button type="button" class="fc-docs-btn fc-docs-btn--icono" data-accion="enviar" data-id="' + esc(x.id) + '" title="Enviar por correo" aria-label="Enviar por correo">' +
                    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg></button>' : "") +
                '<button type="button" class="fc-docs-btn fc-docs-btn--icono" data-accion="bajar" data-id="' + esc(x.id) + '" title="' + (archivos(x).length > 1 ? "Descargar sus " + archivos(x).length + " documentos (ZIP)" : "Descargar") + '" aria-label="Descargar">' +
                '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg></button></td></tr>';
        }).join("") : '<tr><td colspan="99" class="fc-docs-vacio">' + (E.docs.length ? "Nada coincide con la búsqueda." : (E.todos || []).length ? "Nada coincide con el filtro." : "Todavía no hay documentos guardados aquí.") + "</td></tr>";
        contar();
    }

    function contar() {
        var n = Object.keys(E.marcados).length;
        var u = E.op.unidad || ["documento", "documentos"];
        E.q("cuenta").textContent = E.docs.length ? (n ? n + " marcado" + (n === 1 ? "" : "s") + " de " : "") + E.docs.length + " " + (E.docs.length === 1 ? u[0] : u[1]) : "";
        E.q("zip-marcados").disabled = !n;
        E.q("zip-marcados").textContent = n ? "Descargar " + n + " marcado" + (n === 1 ? "" : "s") + " (ZIP)" : "Descargar marcados (ZIP)";
        E.q("zip-todos").disabled = !E.docs.length;
        var c = E.q("correo");
        c.hidden = !E.op.enviarVarios;
        c.disabled = !E.docs.length;
        // Sin marcar, todo lo que se ve; con marcados, solo esos (el texto lo dice)
        E.q("correo-texto").textContent = n ? "Enviar " + n + " por correo" : "Enviar todo por correo";
        c.title = n ? "Mandar en un correo " + (n === 1 ? "el marcado" : "los " + n + " marcados") : "Mandar en un correo todo lo que se ve con los filtros";
        c.setAttribute("aria-label", E.q("correo-texto").textContent);
    }

    async function bajarUno(x, b) {
        b.disabled = true;
        try {
            var r = await fetch(x.url, { credentials: "include" });
            if (!r.ok) throw new Error(await Fiscontable.leerError(r));
            Fiscontable.guardarArchivo(await r.blob(), x.nombre);
        } catch (e) { E.q("error").textContent = e.message; E.q("error").hidden = false; }
        b.disabled = false;
    }

    function cargarJszip() {
        if (window.JSZip) return Promise.resolve(window.JSZip);
        return new Promise(function (ok, mal) {
            var s = document.createElement("script");
            s.src = "/assets/js/terceros/jszip.min.js";
            s.onload = function () { ok(window.JSZip); }; s.onerror = function () { mal(new Error("No se pudo preparar el ZIP.")); };
            document.head.appendChild(s);
        });
    }

    async function zip(ids, b) {
        if (!ids.length) return;
        var texto = b.textContent; b.disabled = true; b.textContent = "Preparando ZIP…";
        try {
            var blob, nombre = (E.op.nombreZip || "Documentos") + ".zip";
            if (E.op.zip) {
                var r = await fetch(E.op.zip(ids, E.filtroValor, E.valores), { credentials: "include" });
                if (!r.ok) throw new Error(await Fiscontable.leerError(r));
                var m = /filename="?([^";]+)"?/i.exec(r.headers.get("Content-Disposition") || "");
                if (m) nombre = m[1];
                blob = await r.blob();
            } else {
                var JSZip = await cargarJszip(), z = new JSZip(), usados = {};
                for (var i = 0; i < ids.length; i++) {
                    var x = buscarArchivo(ids[i]); if (!x) continue;
                    b.textContent = "Preparando ZIP… " + (i + 1) + "/" + ids.length;
                    var rr = await fetch(x.url, { credentials: "include" });
                    if (!rr.ok) continue;
                    var n = x.nombre; if (usados[n]) n = n.replace(/(\.[a-z0-9]+)?$/i, "_" + (++usados[n]) + "$1"); else usados[n] = 1;
                    z.file(n, await rr.blob());
                }
                blob = await z.generateAsync({ type: "blob" });
            }
            Fiscontable.guardarArchivo(blob, nombre);
        } catch (e) { E.q("error").textContent = e.message; E.q("error").hidden = false; }
        b.textContent = texto; contar();
    }

    Fiscontable.documentosGuardados = function (op) {
        var d = dialogo();
        E.op = op; E.docs = []; E.todos = []; E.marcados = {}; E.cerrados = {}; E.valores = {}; E.nota = "";
        E.q("titulo").textContent = op.titulo || "Documentos guardados";
        E.q("sub").textContent = op.subtitulo || "";
        E.q("buscar").value = "";
        E.q("mas").innerHTML = "";
        var f = op.filtro;
        E.q("filtro-caja").hidden = !f;
        if (f) {
            E.q("filtro-etiqueta").textContent = f.etiqueta;
            E.q("filtro").innerHTML = f.opciones.map(function (o) { return '<option value="' + esc(o.valor) + '"' + (String(o.valor) === String(f.valor) ? " selected" : "") + ">" + esc(o.texto) + "</option>"; }).join("");
        }
        d.showModal();
        cargar(f ? f.valor : null);
    };
})();
