/**
 * exportar.js — «Exportar guardadas» de Declaraciones presentadas (7-dic-2026, pase 50; backend modulos/declaraciones/exportar.py).
 *
 * El dueño: «como el de Constancia/Opinión», pero eligiendo QUÉ EMPRESAS (buscador común, assets/js/comun/buscar-empresas.js),
 * QUÉ EJERCICIO Y MES o meses y QUÉ DOCUMENTO (detalle, pago, recibo, informativa de la DIOT), y UN ZIP con una carpeta por
 * empresa. La misma ventana que la de Constancia (assets/js/comun/modulo-sat.js, «Exportar guardadas»): fc-modal chica, título y
 * subtítulo, las opciones en el cuerpo y en el pie la nota, «Enviar por correo» y «Descargar ZIP». Vive en el menú «⋯» de la
 * cabecera (#cabeza-mas), junto a «Programar una vez», como en Constancia.
 *   · Solo lo ya guardado: nunca va al SAT. Las empresas son las que la persona puede ver; cada renglón dice cuántos documentos
 *     tiene con el filtro o «Sin documentos». De fábrica se marcan las que tienen algo; lo marcado se respeta al cambiar el filtro.
 *   · La que no tiene nada con ese filtro no rompe el ZIP: el pie lo cuenta («· 1 sin documentos») y el servidor la salta.
 *   · Por correo, el mismo ZIP (Fiscontable.enviarCorreo): si no cabe, el correo lleva un enlace de 7 días, con «Cortar enlace».
 */
(function () {
    "use strict";
    var API = Fiscontable.API, esc = Fiscontable.escapar;
    var MESES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
    var MESES_LARGOS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
    var TIPOS = [{ v: "1", t: "Detalle" }, { v: "2", t: "Pago" }, { v: "3", t: "Recibo" }, { v: "21", t: "Informativa (DIOT)" }];
    var X = { dlg: null, info: null, marcadas: null, bus: null, turno: 0 };

    function q(k) { return X.dlg.querySelector('[data-dx="' + k + '"]'); }
    function plural(n, uno, varios) { return n + " " + (n === 1 ? uno : varios); }
    function nota(texto, error) {
        var n = q("nota");
        n.textContent = texto || ""; n.classList.toggle("ui-ayuda--error", !!error);
        // 8-dic-2026 (el dueño: la ventana no cambia de tamaño): la nota siempre guarda su renglón arriba de los botones
        n.style.flexBasis = "100%";
    }

    function estilos() {
        if (document.getElementById("dx-estilos")) return;
        var s = document.createElement("style");
        s.id = "dx-estilos";
        s.textContent = [
            ".dx-campo{display:flex;flex-direction:column;gap:8px;min-width:0}",
            ".dx-etiqueta{font-size:13px;font-weight:700;color:var(--texto)}",
            ".dx-emp-barra{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;min-width:0}",
            ".dx-emp-barra .ui-input{flex:1 1 200px;min-width:0}",
            // 8-dic-2026, el dueño: la ventana no cambia de tamaño al buscar o marcar; la lista y los textos que cambian, con alto fijo
            ".dx-emps{border:1px solid var(--linea);border-radius:var(--radio-chico);height:184px;overflow:auto;min-width:0}",
            "@media (min-width:641px){#dx-exportar.fc-modal--fija{height:min(860px,calc(100vh - 48px))}}",      // (Fable) cabe todo en monitores altos
            "#dx-exportar [data-dx=\"ejemplo\"]{line-height:1.45;min-height:calc(2 * 1.45em)}",
            "#dx-exportar [data-dx=\"nota\"]{line-height:1.45;min-height:calc(2 * 1.45em);display:flex;align-items:center}",
            ".dx-emp{display:flex;align-items:center;gap:10px;padding:8px 12px;border-top:1px solid var(--linea);cursor:pointer;min-width:0}",
            ".dx-emp:first-child{border-top:0}",
            ".dx-emp input{width:16px;height:16px;accent-color:rgb(var(--ac-600));flex:none}",
            ".dx-emp__nombre{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;font-size:14px;line-height:1.3}",
            ".dx-emp__nombre b{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
            ".dx-emp__nombre small{font-size:12px;color:var(--texto-tenue);font-family:ui-monospace,monospace}",
            ".dx-emp__n{flex:none;font-size:12.5px;color:var(--texto-tenue);white-space:nowrap}",
            ".dx-emp__n--sin{color:rgb(var(--g-500))}",
            ".dx-fila{display:flex;flex-wrap:wrap;gap:16px 24px;min-width:0}",
            ".dx-fila>.dx-campo{flex:1 1 180px}",
            ".dx-meses{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:6px}",
            ".dx-meses .fc-chip{justify-content:center;padding:0 4px;min-width:0}",
            ".dx-tipos{display:flex;flex-wrap:wrap;gap:10px 18px}",
            ".dx-vacio{padding:12px;font-size:13.5px;color:var(--texto-tenue)}"
        ].join("\n");
        document.head.appendChild(s);
    }

    function armar() {
        estilos();
        var d = document.createElement("dialog");
        d.className = "fc-modal fc-modal--chica fc-modal--fija";      // 8-dic-2026: alto fijo; lo que no quepa se desplaza adentro
        d.id = "dx-exportar";
        d.setAttribute("aria-labelledby", "dx-titulo");
        d.innerHTML =
            '<div class="fc-modal__cabeza"><div><h2 id="dx-titulo">Declaraciones guardadas</h2>' +
            "<p>Las que ya tienes en Fiscontable, sin pedirlas otra vez al SAT. Un ZIP con una carpeta por empresa.</p></div>" +
            '<button type="button" class="fc-modal__cerrar" data-dx="cerrar" aria-label="Cerrar">×</button></div>' +
            '<div class="fc-modal__cuerpo" style="display:flex;flex-direction:column;gap:18px">' +
            '<div class="dx-campo"><span class="dx-etiqueta" id="dx-et-emp">Empresas</span>' +
            '<div class="dx-emp-barra"><input type="search" class="ui-input" data-dx="buscar" placeholder="Buscar por nombre o RFC…" autocomplete="off" aria-label="Buscar empresa por nombre o RFC">' +
            '<label class="ui-check" style="flex:none"><input type="checkbox" data-dx="todas"> Todas</label></div>' +
            '<div class="dx-emps" data-dx="empresas" role="group" aria-labelledby="dx-et-emp"><p class="dx-vacio">Revisando lo guardado…</p></div></div>' +
            '<div class="dx-fila"><label class="dx-campo" style="flex:0 1 140px"><span class="dx-etiqueta">Ejercicio</span>' +
            '<select class="ui-select" data-dx="ejercicio" aria-label="Ejercicio"></select></label>' +
            '<div class="dx-campo"><span class="dx-etiqueta">Documento</span><div class="dx-tipos" data-dx="tipos">' +
            TIPOS.map(function (t) { return '<label class="ui-check"><input type="checkbox" value="' + t.v + '" checked> ' + esc(t.t) + "</label>"; }).join("") +
            "</div></div></div>" +
            '<div class="dx-campo"><span class="dx-etiqueta" id="dx-et-mes">Mes <span class="ui-ayuda" data-dx="meses-texto" style="font-weight:400">· todo el ejercicio</span></span>' +
            '<div class="dx-meses fc-chips" data-dx="meses" role="group" aria-labelledby="dx-et-mes">' +
            MESES.map(function (m, i) { return '<button type="button" class="fc-chip" aria-pressed="false" value="' + (i + 1) + '" title="' + MESES_LARGOS[i] + '">' + m + "</button>"; }).join("") +
            "</div></div>" +
            '<p class="ui-ayuda" data-dx="ejemplo" style="margin:0;overflow-wrap:anywhere"></p>' +
            "</div>" +
            '<div class="fc-modal__pie"><span class="ui-ayuda" data-dx="nota" role="status" style="flex:1 1 100%;min-width:0;overflow-wrap:anywhere"></span>' +
            '<button type="button" class="ui-btn ui-btn--secundario ui-btn--36" data-dx="correo">Enviar por correo</button>' +
            '<button type="button" class="ui-btn ui-btn--primario ui-btn--36" data-dx="zip">Descargar ZIP</button></div>';
        document.body.appendChild(d);
        X.dlg = d;
        d.addEventListener("click", function (e) {
            if (e.target.closest('[data-dx="cerrar"]') || e.target === d) { d.close(); return; }
            var mes = e.target.closest('[data-dx="meses"] .fc-chip');
            if (mes) { mes.setAttribute("aria-pressed", String(mes.getAttribute("aria-pressed") !== "true")); pedir(); }
        });
        q("ejercicio").addEventListener("change", pedir);
        q("tipos").addEventListener("change", pedir);
        q("empresas").addEventListener("change", function (e) {
            var c = e.target.closest("[data-dx-emp]");
            if (!c) return;
            if (c.checked) X.marcadas[c.value] = 1; else delete X.marcadas[c.value];
            contar();
        });
        q("todas").addEventListener("change", function () {
            var si = this.checked;
            [].forEach.call(q("empresas").querySelectorAll("[data-dx-emp]"), function (c) {
                if (window.FcBuscarEmpresas && FcBuscarEmpresas.fuera(c)) return;          // buscando: solo las que se ven
                c.checked = si;
                if (si) X.marcadas[c.value] = 1; else delete X.marcadas[c.value];
            });
            contar();
        });
        if (window.FcBuscarEmpresas) X.bus = FcBuscarEmpresas.poner(q("empresas"), { entrada: q("buscar"), filas: "label.dx-emp",
            casillas: "[data-dx-emp]", todas: q("todas") });
        q("zip").addEventListener("click", bajar);
        q("correo").addEventListener("click", function () {
            var f = filtro(), r = resumen();
            Fiscontable.enviarCorreo({
                titulo: r.con === 1 && r.elegidas === 1 ? "Enviar declaraciones de " + r.nombreUna : "Enviar declaraciones de " + plural(r.con, "empresa", "empresas") + " en ZIP",
                ruta: "/api/declaraciones/exportar/enviar",
                datos: { rfcs: f.rfcs, ejercicio: f.ejercicio, meses: f.meses.map(Number), documentos: f.documentos.map(Number) },
                enlaces: "/api/declaraciones/enlaces" });            // como Constancia (pase 49 CE): «Cortar enlace»
        });
    }

    /* Revisión de Fable (pase 50): mientras no hay respuesta del servidor (X.info null: la primera vez, o si falló) Ejercicio, Mes y
       Documento quedan apagados; si no, un mes tocado antes de tiempo descartaba la respuesta de abrir() y el Ejercicio quedaba vacío. */
    function bloquearFiltro(si) {
        q("ejercicio").disabled = si;
        [].forEach.call(q("tipos").querySelectorAll("input"), function (c) { c.disabled = si; });
        [].forEach.call(q("meses").querySelectorAll(".fc-chip"), function (b) { b.disabled = si; });
    }

    function filtro() {
        var meses = [].filter.call(q("meses").querySelectorAll(".fc-chip"), function (b) { return b.getAttribute("aria-pressed") === "true"; })
            .map(function (b) { return b.value; });
        var tipos = [].filter.call(q("tipos").querySelectorAll("input"), function (c) { return c.checked; }).map(function (c) { return c.value; });
        var rfcs = (X.info ? X.info.empresas : []).filter(function (e) { return X.marcadas[e.rfc]; }).map(function (e) { return e.rfc; });
        return { ejercicio: q("ejercicio").value, meses: meses, documentos: tipos.length === TIPOS.length ? [] : tipos, tipos: tipos, rfcs: rfcs };
    }
    function consulta(f, conRfcs) {
        var p = ["ejercicio=" + encodeURIComponent(f.ejercicio || "")];
        if (f.meses.length) p.push("meses=" + f.meses.join(","));
        if (f.documentos.length) p.push("documentos=" + f.documentos.join(","));
        if (conRfcs) p.push("rfcs=" + encodeURIComponent(f.rfcs.join(",")));
        return p.join("&");
    }

    // Lo que suman las marcadas: documentos, cuántas con algo y cuántas sin documentos
    function resumen() {
        var r = { docs: 0, con: 0, sin: 0, elegidas: 0, nombreUna: "" };
        (X.info ? X.info.empresas : []).forEach(function (e) {
            if (!X.marcadas[e.rfc]) return;
            r.elegidas++;
            if (e.documentos) { r.docs += e.documentos; r.con++; r.nombreUna = e.alias || e.rfc; } else r.sin++;
        });
        return r;
    }
    function contar() {
        var f = filtro(), r = resumen(), listo = !!X.info;
        var sinTipo = !f.tipos.length;
        q("zip").disabled = q("correo").disabled = !listo || sinTipo || !r.docs;
        if (!listo) return;
        if (sinTipo) { nota("Marca al menos un documento.", true); return; }
        if (!r.elegidas) { nota("Marca al menos una empresa."); return; }
        if (!r.docs) { nota(r.elegidas === 1 ? "Esa empresa no tiene declaraciones guardadas con ese filtro." : "Ninguna de las marcadas tiene declaraciones guardadas con ese filtro.", true); return; }
        nota(plural(r.docs, "documento", "documentos") + " de " + plural(r.con, "empresa", "empresas") + (r.sin ? " · " + r.sin + " sin documentos" : ""));
    }

    function pintarEmpresas() {
        var lista = X.info ? X.info.empresas : [], caja = q("empresas");
        if (!lista.length) { caja.innerHTML = '<p class="dx-vacio">No tienes empresas en Clientes.</p>'; contar(); return; }
        caja.innerHTML = lista.map(function (e) {
            var n = e.documentos;
            return '<label class="dx-emp" data-buscar="' + esc((e.alias || "") + " " + e.rfc) + '"><input type="checkbox" data-dx-emp value="' + esc(e.rfc) + '"' +
                (X.marcadas[e.rfc] ? " checked" : "") + '><span class="dx-emp__nombre"><b>' + esc(e.alias || e.rfc) + "</b><small>" + esc(e.rfc) + "</small></span>" +
                '<span class="dx-emp__n' + (n ? "" : " dx-emp__n--sin") + '"' + (e.acceso ? "" : ' title="Todavía no se han descargado sus declaraciones con su e.firma"') + ">" +
                (n ? plural(n, "documento", "documentos") : "Sin documentos") + "</span></label>";
        }).join("");
        if (X.bus) X.bus.aplicar();
        contar();
    }
    function pintarFiltro() {
        var f = filtro(), ms = f.meses.map(Number);
        q("meses-texto").textContent = "· " + (!ms.length ? "todo el ejercicio" : ms.map(function (m) { return MESES_LARGOS[m - 1]; }).join(", ")
            .replace(/, ([^,]*)$/, " y $1"));
        var ej = f.ejercicio || "AAAA", m = ms.length ? ms[0] : 10, mes = MESES_LARGOS[m - 1];
        // 8-dic-2026, el dueño: la carpeta de cada empresa es la de Envíos por correo (su nombre corto; si dos se llaman igual,
        // «Nombre (RFC)»); antes «RFC_Nombre».
        q("ejemplo").textContent = "Una carpeta por empresa con su nombre corto, como en Envíos por correo, y adentro por ejercicio y mes: Nombre/" +
            ej + "/" + String(m).padStart(2, "0") + "_" + mes.charAt(0).toUpperCase() + mes.slice(1) + "/";
    }

    async function pedir() {
        var turno = ++X.turno, f = filtro(), habia = !!X.info;
        pintarFiltro();
        q("zip").disabled = q("correo").disabled = true;
        nota("Revisando lo guardado…");
        try {
            var r = await fetch(API + "/api/declaraciones/exportar?" + consulta(f, false), { credentials: "include" });
            if (!r.ok) throw new Error(await Fiscontable.leerError(r));
            var info = await r.json();
            if (turno !== X.turno) return;                       // otro filtro ya pidió después
            ponerEjercicios(info.ejercicios, info.ejercicio);    // respeta el elegido; lo llena si abrir() no alcanzó a hacerlo
            X.info = info;
            bloquearFiltro(false);
        } catch (e) {
            if (turno !== X.turno) return;
            // (revisión de Fable) si ya hubo una respuesta buena, el filtro sigue prendido: tocarlo otra vez es el reintento
            if (!habia) { X.info = null; bloquearFiltro(true); }
            nota((e.message || "No se pudo revisar lo guardado.") + (habia ? " Toca el filtro para intentar otra vez." : ""), true); return;
        }
        if (X.marcadas === null) {                               // la primera vez: las que tienen algo
            X.marcadas = {};
            X.info.empresas.forEach(function (e) { if (e.documentos) X.marcadas[e.rfc] = 1; });
        }
        pintarEmpresas();
    }

    // Los ejercicios que hay (y el año en curso); se queda el elegido si sigue en la lista
    function ponerEjercicios(lista, elegido) {
        var hoy = new Date().getFullYear(), anios = (lista || []).slice(), antes = q("ejercicio").value;
        if (anios.indexOf(String(hoy)) === -1) anios.push(String(hoy));
        anios.sort(function (a, b) { return b - a; });
        q("ejercicio").innerHTML = anios.map(function (a) { return '<option value="' + esc(a) + '">' + esc(a) + "</option>"; }).join("");
        q("ejercicio").value = antes && anios.indexOf(antes) !== -1 ? antes : (elegido || anios[0]);
    }

    /* Revisión de Fable (pase 50): cada apertura pide lo de fábrica con su turno (una respuesta vieja se descarta), refresca la
       lista de ejercicios y, si lo elegido no es lo de fábrica (otro año, meses o documentos), vuelve a contar con ese filtro. */
    async function abrir() {
        if (!X.dlg) armar();
        var d = X.dlg, turno = ++X.turno;
        if (!X.info) bloquearFiltro(true);
        if (!d.open) d.showModal();
        nota("Revisando lo guardado…");
        q("zip").disabled = q("correo").disabled = true;
        var info;
        try {
            var r = await fetch(API + "/api/declaraciones/exportar", { credentials: "include" });
            if (!r.ok) throw new Error(await Fiscontable.leerError(r));
            info = await r.json();
        } catch (e) {
            if (turno !== X.turno) return;
            X.info = null; bloquearFiltro(true); nota(e.message || "No se pudo revisar lo guardado.", true); return;
        }
        if (turno !== X.turno) return;                           // ya se pidió otra cosa después
        ponerEjercicios(info.ejercicios, info.ejercicio);
        bloquearFiltro(false);
        if (X.marcadas === null) {                               // la primera vez: las que tienen algo
            X.marcadas = {};
            info.empresas.forEach(function (e) { if (e.documentos) X.marcadas[e.rfc] = 1; });
        }
        var f = filtro();
        if (f.ejercicio !== info.ejercicio || f.meses.length || f.documentos.length) { pedir(); return; }
        X.info = info;
        pintarFiltro();
        pintarEmpresas();
    }

    async function bajar() {
        var b = q("zip"), f = filtro();
        b.disabled = true; b.textContent = "Preparando…"; nota("");
        try {
            var resp = await fetch(API + "/api/declaraciones/exportar/zip?" + consulta(f, true), { credentials: "include" });
            if (!resp.ok) throw new Error(await Fiscontable.leerError(resp));
            var m = /filename="?([^";]+)"?/i.exec(resp.headers.get("Content-Disposition") || "");
            var sin = +(resp.headers.get("X-Sin-Documentos") || 0);
            Fiscontable.guardarArchivo(await resp.blob(), (m && m[1]) || "Declaraciones.zip");
            nota("Listo: revisa tus descargas." + (sin ? " " + plural(sin, "empresa no llevó", "empresas no llevaron") + " nada: sin documentos con ese filtro." : ""));
        } catch (e) {
            nota(e.message || "No se pudo preparar el ZIP.", true);
        } finally { b.textContent = "Descargar ZIP"; contarSinNota(); }
    }
    function contarSinNota() {
        var r = resumen();
        q("zip").disabled = q("correo").disabled = !X.info || !filtro().tipos.length || !r.docs;
    }

    // El menú «⋯» de la cabecera (como Constancia: modulo-sat.js prepararCabeza)
    function prepararMenu() {
        var mas = document.getElementById("cabeza-mas");
        if (!mas) return;
        var btn = mas.querySelector(".mod-menu__btn"), lista = mas.querySelector(".mod-menu__lista");
        var cerrar = function () { lista.hidden = true; btn.setAttribute("aria-expanded", "false"); };
        btn.addEventListener("click", function (e) { e.stopPropagation(); lista.hidden = !lista.hidden; btn.setAttribute("aria-expanded", String(!lista.hidden)); });
        lista.addEventListener("click", function (e) { if (e.target.closest("button")) cerrar(); });
        document.addEventListener("click", function (e) { if (!mas.contains(e.target)) cerrar(); });
        document.addEventListener("keydown", function (e) { if (e.key === "Escape") cerrar(); });
        var b = mas.querySelector("[data-exportar]");
        if (b) { b.hidden = false; b.addEventListener("click", abrir); }
    }

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", prepararMenu);
    else prepararMenu();
    window.FcDeclaracionesExportar = { abrir: abrir };
})();
