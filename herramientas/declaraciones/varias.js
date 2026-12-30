/**
 * varias.js — «Traer de varias empresas» (30-dic-2026, pase 53; backend modulos/declaraciones/varias.py).
 *
 * El dueño: «buscar declaraciones masivas… que busque y los descargue, para no bajar una empresa por empresa»; «no de todas literal
 * sino las que faltan, o seleccionar yo cuáles». Vive en el menú «⋯» de la cabecera; también se abre con ?varias=AAAA-MM (el enlace
 * de Avance por cliente).
 *   · La ventana: el mes, qué traer (Nuevo, Anterior, DIOT) y las empresas con lo que le falta a cada una. Se marcan solas las que
 *     faltan (con esos filtros) mientras nadie toque la lista; «Las que faltan» las vuelve a marcar.
 *   · «Traer ahora»: se piden una tras otra en el servidor; se puede cerrar la página. De cada empresa, solo lo que le falta.
 *   · La tarjeta de la página: cuántas van, cuál va, «Detener», «Ver detalle» (cada empresa y cómo quedó) y, al terminar, «Descargar ZIP».
 */
(function () {
    "use strict";
    var API = Fiscontable.API, esc = Fiscontable.escapar;
    var MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
    var V = { dlg: null, info: null, marcadas: {}, tocada: false, bus: null, turno: 0, lote: null, reloj: null, det: null };
    var ESTADO = { pendiente: ["En fila", "aviso"], reintentar: ["Se intenta otra vez", "aviso"], en_curso: ["Buscando", "info"], lista: ["Listo", "ok"], no_esta: ["No está en el SAT", "aviso"], sin_saber: ["No se pudo saber", "aviso"],
                   error: ["No salió", "error"], revisar: ["Revisar", "error"], cancelada: ["Detenida", ""] };

    function q(k) { return V.dlg.querySelector('[data-dv="' + k + '"]'); }
    function plural(n, uno, varios) { return n + " " + (n === 1 ? uno : varios); }
    function mayus(t) { return t.charAt(0).toUpperCase() + t.slice(1); }
    async function api(ruta, op) {
        var r = await fetch(API + ruta, Object.assign({ credentials: "include" }, op || {}));
        if (!r.ok) throw new Error(await Fiscontable.leerError(r));
        return r.json();
    }

    function estilos() {
        if (document.getElementById("dv-estilos")) return;
        var s = document.createElement("style");
        s.id = "dv-estilos";
        s.textContent = [
            ".dv-campo{display:flex;flex-direction:column;gap:8px;min-width:0}",
            ".dv-etiqueta{font-size:13px;font-weight:700;color:var(--texto)}",
            ".dv-fila{display:flex;flex-wrap:wrap;gap:16px 28px;min-width:0}",
            ".dv-traer{display:flex;flex-wrap:wrap;gap:10px 18px;min-height:40px;align-items:center}",
            ".dv-barra{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;min-width:0}",
            ".dv-barra .ui-input{flex:1 1 220px;min-width:0}",
            ".dv-enlace{background:none;border:0;padding:4px 0;color:var(--acento);font:inherit;font-size:13.5px;font-weight:600;cursor:pointer;text-decoration:underline;white-space:nowrap}",
            ".dv-emps{border:1px solid var(--linea);border-radius:var(--radio-chico);height:300px;overflow:auto;min-width:0;overscroll-behavior:contain}",
            ".dv-emp{display:flex;align-items:center;gap:10px;padding:8px 12px;border-top:1px solid var(--linea);cursor:pointer;min-width:0}",
            ".dv-emp:first-child{border-top:0}.dv-emp--no{cursor:default;opacity:.65}",
            ".dv-emp input{width:16px;height:16px;accent-color:rgb(var(--ac-600));flex:none}",
            ".dv-emp__nombre{flex:1 1 180px;min-width:0;display:flex;flex-direction:column;font-size:14px;line-height:1.3}",
            ".dv-emp__nombre b{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
            ".dv-emp__nombre small{font-size:12px;color:var(--texto-tenue);font-family:ui-monospace,monospace}",
            ".dv-emp__falta{flex:0 1 auto;text-align:right;font-size:12.5px;color:var(--texto-tenue);line-height:1.35;overflow-wrap:anywhere}",
            ".dv-vacio{padding:12px;font-size:13.5px;color:var(--texto-tenue)}",
            "#dv-ventana [data-dv=nota]{line-height:1.45;min-height:1.45em}",
            // la tarjeta de la página
            ".dv-tarjeta{border:1px solid var(--linea);border-radius:var(--radio-chico);background:rgb(var(--g-0));padding:14px 16px;margin:0 0 16px;display:flex;flex-wrap:wrap;gap:10px 16px;align-items:center}",
            ".dv-tarjeta__texto{flex:1 1 260px;min-width:0;font-size:13.5px;color:var(--texto-tenue);line-height:1.45;overflow-wrap:anywhere}",
            ".dv-tarjeta__texto strong{display:block;color:var(--texto);font-size:14.5px}",
            ".dv-tarjeta__barra{flex:1 1 100%;height:6px;border-radius:999px;background:rgb(var(--g-100));overflow:hidden}",
            ".dv-tarjeta__barra i{display:block;height:100%;background:rgb(var(--ac-600));border-radius:999px;transition:width .4s}",
            ".dv-tarjeta__botones{display:flex;flex-wrap:wrap;gap:14px;align-items:center}",
            ".dv-det{display:flex;flex-direction:column}",
            ".dv-det div{display:flex;flex-wrap:wrap;gap:4px 12px;align-items:center;padding:10px 12px;border-top:1px solid var(--linea);font-size:13.5px;min-width:0}",
            ".dv-det div:first-child{border-top:0}",
            ".dv-det b{flex:1 1 200px;min-width:0;font-weight:600;overflow-wrap:anywhere}.dv-det small{flex:1 1 100%;color:var(--texto-tenue);font-size:12.5px;overflow-wrap:anywhere}",
            "@media (max-width:640px){.dv-emps{height:44vh}.dv-emp{flex-wrap:wrap}.dv-emp__falta{flex:1 1 100%;text-align:left;padding-left:26px}}"
        ].join("\n");
        document.head.appendChild(s);
    }

    /* ------------------------------------------------------------ la ventana */
    function mesesHtml() {
        var f = new Date(), h = "", ult = new Date(f.getFullYear(), f.getMonth() - 1, 1);
        for (var i = 0; i < 14; i++) {
            var m = new Date(f.getFullYear(), f.getMonth() - i, 1), v = m.getFullYear() + "-" + String(m.getMonth() + 1).padStart(2, "0");
            h += '<option value="' + v + '"' + (m.getTime() === ult.getTime() ? " selected" : "") + ">" + mayus(MESES[m.getMonth()]) + " " + m.getFullYear() + (i ? "" : " (en curso)") + "</option>";
        }
        return h;
    }

    function armar() {
        estilos();
        var d = document.createElement("dialog");
        d.className = "fc-modal fc-modal--fija";
        d.id = "dv-ventana";
        d.setAttribute("aria-labelledby", "dv-titulo");
        d.innerHTML =
            '<div class="fc-modal__cabeza"><div><h2 id="dv-titulo">Traer de varias empresas</h2>' +
            "<p>Se buscan ahora en el SAT, una empresa tras otra. Puedes cerrar la página.</p></div>" +
            '<button type="button" class="fc-modal__cerrar" data-dv="cerrar" aria-label="Cerrar">×</button></div>' +
            '<div class="fc-modal__cuerpo" style="display:flex;flex-direction:column;gap:18px">' +
            '<div class="dv-fila"><label class="dv-campo" style="flex:0 1 230px"><span class="dv-etiqueta">Mes</span>' +
            '<select class="ui-select" data-dv="mes">' + mesesHtml() + "</select></label>" +
            '<div class="dv-campo"><span class="dv-etiqueta">Qué traer</span><div class="dv-traer" data-dv="traer">' +
            [["nuevo", "Nuevo"], ["antiguo", "Anterior"], ["diot", "DIOT"]].map(function (t) {
                return '<label class="ui-check"><input type="checkbox" value="' + t[0] + '" checked> ' + t[1] + "</label>";
            }).join("") + "</div></div></div>" +
            '<div class="dv-campo"><span class="dv-etiqueta" id="dv-et-emp">Empresas</span>' +
            '<div class="dv-barra"><input type="search" class="ui-input" data-dv="buscar" placeholder="Buscar por nombre o RFC…" autocomplete="off" aria-label="Buscar empresa por nombre o RFC">' +
            '<button type="button" class="dv-enlace" data-dv="faltan">Las que faltan</button>' +
            '<label class="ui-check" style="flex:none"><input type="checkbox" data-dv="todas"> Todas</label></div>' +
            '<div class="dv-emps" data-dv="empresas" role="group" aria-labelledby="dv-et-emp"><p class="dv-vacio">Revisando qué falta…</p></div></div></div>' +
            '<div class="fc-modal__pie"><span class="ui-ayuda" data-dv="nota" role="status" style="flex:1 1 220px;min-width:0;overflow-wrap:anywhere"></span>' +
            '<button type="button" class="ui-btn ui-btn--secundario ui-btn--36" data-dv="cancelar">Cancelar</button>' +
            '<button type="button" class="ui-btn ui-btn--primario ui-btn--36" data-dv="pedir" disabled>Traer ahora</button></div>';
        document.body.appendChild(d);
        V.dlg = d;
        d.addEventListener("click", function (e) {
            if (e.target.closest('[data-dv="cerrar"],[data-dv="cancelar"]') || e.target === d) d.close();
        });
        q("mes").addEventListener("change", cargar);
        q("traer").addEventListener("change", function () { if (!V.tocada) marcarFaltan(); pintar(); });
        q("faltan").addEventListener("click", function () { V.tocada = false; marcarFaltan(); pintar(); });
        q("empresas").addEventListener("change", function (e) {
            var c = e.target.closest("[data-dv-emp]");
            if (!c) return;
            V.tocada = true;
            if (c.checked) V.marcadas[c.value] = 1; else delete V.marcadas[c.value];
            contar();
        });
        q("todas").addEventListener("change", function () {
            var si = this.checked;
            V.tocada = true;
            [].forEach.call(q("empresas").querySelectorAll("[data-dv-emp]"), function (c) {
                if (c.disabled || (window.FcBuscarEmpresas && FcBuscarEmpresas.fuera(c))) return;      // buscando: solo las que se ven
                c.checked = si;
                if (si) V.marcadas[c.value] = 1; else delete V.marcadas[c.value];
            });
            contar();
        });
        if (window.FcBuscarEmpresas) V.bus = FcBuscarEmpresas.poner(q("empresas"), { entrada: q("buscar"), filas: "label.dv-emp",
            casillas: "[data-dv-emp]:not(:disabled)", todas: q("todas") });
        q("pedir").addEventListener("click", pedir);
    }

    function traer() {
        return [].filter.call(q("traer").querySelectorAll("input"), function (c) { return c.checked; }).map(function (c) { return c.value; });
    }
    // Lo que le falta a esa empresa de lo que se pidió traer
    function falta(e) {
        var t = traer(), van = [];
        if ((t.indexOf("nuevo") >= 0 || t.indexOf("antiguo") >= 0) && e.falta_decl) van.push(e.decl.nota === "Falta el pago" ? "Falta el pago" : "Falta la declaración");
        if (t.indexOf("diot") >= 0 && e.falta_diot) van.push(e.diot.estado === "falta" ? "Falta la DIOT" : "DIOT sin revisar");
        return van;
    }
    function marcarFaltan() {
        V.marcadas = {};
        (V.info ? V.info.empresas : []).forEach(function (e) { if (e.efirma && falta(e).length) V.marcadas[e.rfc] = 1; });
    }
    function nota(t, error) { var n = q("nota"); n.textContent = t || ""; n.classList.toggle("ui-ayuda--error", !!error); }

    function contar() {
        var lista = V.info ? V.info.empresas : [], n = lista.filter(function (e) { return V.marcadas[e.rfc]; }).length, t = traer();
        q("pedir").disabled = !V.info || !n || !t.length;
        if (V.bus) V.bus.aplicar();
        if (!V.info) return;
        if (!t.length) return nota("Marca qué traer.", true);
        if (!n) return nota(lista.some(function (e) { return e.efirma && falta(e).length; }) ? "Marca al menos una empresa." : "De ese mes no falta nada. Si quieres buscar de todos modos, marca las empresas.");
        nota(plural(n, "empresa", "empresas") + ". De cada una se busca solo lo que le falta.");
    }
    function pintar() {
        var lista = V.info ? V.info.empresas : [], caja = q("empresas");
        if (!lista.length) { caja.innerHTML = '<p class="dv-vacio">No tienes empresas en Clientes.</p>'; contar(); return; }
        // primero las que les falta algo
        lista = lista.slice().sort(function (a, b) { return (falta(b).length > 0) - (falta(a).length > 0); });
        caja.innerHTML = lista.map(function (e) {
            var f = falta(e);
            return '<label class="dv-emp' + (e.efirma ? "" : " dv-emp--no") + '" data-buscar="' + esc(e.alias + " " + e.rfc) + '"><input type="checkbox" data-dv-emp value="' + esc(e.rfc) + '"' +
                (e.efirma ? (V.marcadas[e.rfc] ? " checked" : "") : " disabled") + '><span class="dv-emp__nombre"><b>' + esc(e.alias) + "</b><small>" + esc(e.rfc) + "</small></span>" +
                '<span class="dv-emp__falta"' + (e.diot && f.length ? ' title="' + esc(e.diot.nota) + '"' : "") + ">" + esc(e.efirma ? (f.join(" · ") || "Completa") : "Sin e.firma guardada") + "</span></label>";
        }).join("");
        contar();
    }
    async function cargar() {
        var turno = ++V.turno, p = q("mes").value.split("-");
        V.info = null; V.tocada = false;
        q("pedir").disabled = true;
        q("empresas").innerHTML = '<p class="dv-vacio">Revisando qué falta…</p>';
        nota("");
        try {
            var r = await api("/api/declaraciones/varias/faltan?ejercicio=" + p[0] + "&mes=" + (+p[1]));
            if (turno !== V.turno) return;
            V.info = r;
        } catch (e) { if (turno === V.turno) { q("empresas").innerHTML = '<p class="dv-vacio">No se pudo revisar qué falta.</p>'; nota(e.message, true); } return; }
        marcarFaltan();
        pintar();
    }
    function abrir(mes) {
        if (!V.dlg) armar();
        if (typeof mes === "string" && q("mes").querySelector('option[value="' + mes + '"]')) q("mes").value = mes;
        if (!V.dlg.open) V.dlg.showModal();
        cargar();
    }
    async function pedir() {
        var b = q("pedir"), p = q("mes").value.split("-");
        b.disabled = true; b.textContent = "Pidiendo…";
        try {
            var r = await api("/api/declaraciones/varias", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
                rfcs: V.info.empresas.filter(function (e) { return V.marcadas[e.rfc]; }).map(function (e) { return e.rfc; }), ejercicio: +p[0], mes: +p[1], traer: traer() }) });
            V.dlg.close();
            recibir(r);
        } catch (e) { nota(e.message, true); }
        finally { b.textContent = "Traer ahora"; b.disabled = false; }
    }

    /* ------------------------------------------------------------ la tarjeta */
    var caja = document.getElementById("varias-empresas");
    function vista() { try { return localStorage.getItem("decl:varias-vista"); } catch (e) { return null; } }
    function que(t) { return t === "diot" ? "DIOT" : "declaración"; }

    function recibir(r) {
        var antes = V.lote;
        V.lote = r && r.lote;
        clearTimeout(V.reloj);
        if (V.lote && !V.lote.terminado) V.reloj = setTimeout(preguntar, 5000);
        if (V.lote && V.lote.terminado && antes && antes.id === V.lote.id && !antes.terminado)      // acaba de terminar: lo guardado de la empresa elegida
            window.dispatchEvent(new CustomEvent("fiscontable:declaraciones-guardadas"));
        pintarTarjeta();
        if (V.det && V.det.open) pintarDetalle();
    }
    async function preguntar() {
        if (document.hidden) { V.reloj = setTimeout(preguntar, 5000); return; }
        try { recibir(await api("/api/declaraciones/varias")); } catch (e) { V.reloj = setTimeout(preguntar, 15000); }
    }
    function pintarTarjeta() {
        var l = V.lote;
        if (!caja) return;
        if (!l || (l.terminado && vista() === l.id)) { caja.innerHTML = ""; return; }
        estilos();
        var mal = l.mal;
        var texto = !l.terminado ? l.hechas + " de " + plural(l.total, "empresa", "empresas") + (l.va ? " · va " + l.va.empresa + " (" + que(l.va.que) + ")" : l.detenido ? " · deteniendo…" : "")
            : l.detenido ? "La detuviste. Lo que ya se bajó está guardado: " + l.bien + " de " + plural(l.total, "empresa", "empresas") + "."
            : "Terminó: " + l.bien + " de " + plural(l.total, "empresa", "empresas") + (l.sin ? ". " + plural(l.sin, "sigue", "siguen") + " sin lo de ese mes en el SAT" : "") + (mal ? ". " + plural(mal, "no salió", "no salieron") + ": mira por qué en el detalle." : ".");
        caja.innerHTML = '<div class="dv-tarjeta"><div class="dv-tarjeta__texto" role="status"><strong>' + mayus(MESES[l.mes - 1]) + " " + l.ejercicio + " · varias empresas</strong>" + esc(texto) + "</div>" +
            '<div class="dv-tarjeta__botones"><button type="button" class="dv-enlace" data-dv-t="detalle">Ver detalle</button>' +
            (l.terminado ? (l.bien ? '<button type="button" class="dv-enlace" data-dv-t="zip">Descargar ZIP</button>' : "") + '<button type="button" class="dv-enlace" data-dv-t="quitar">Quitar</button>'
                : l.detenido || !l.puede_detener ? "" : '<button type="button" class="dv-enlace" data-dv-t="detener">Detener</button>') + "</div>" +
            (l.terminado ? "" : '<div class="dv-tarjeta__barra"><i style="width:' + Math.max(3, Math.round(100 * l.hechas / l.total)) + '%"></i></div>') + "</div>";
    }
    function pintarDetalle() {
        var l = V.lote;
        if (!V.det) {
            V.det = document.createElement("dialog");
            V.det.className = "fc-modal fc-modal--fija";
            V.det.id = "dv-detalle";
            V.det.setAttribute("aria-labelledby", "dv-det-titulo");
            V.det.innerHTML = '<div class="fc-modal__cabeza"><div><h2 id="dv-det-titulo"></h2><p></p></div><button type="button" class="fc-modal__cerrar" data-dv="cerrar" aria-label="Cerrar">×</button></div>' +
                '<div class="fc-modal__cuerpo"><div class="dv-det"></div></div>';
            document.body.appendChild(V.det);
            V.det.addEventListener("click", function (e) { if (e.target.closest('[data-dv="cerrar"]') || e.target === V.det) V.det.close(); });
        }
        V.det.querySelector("h2").textContent = mayus(MESES[l.mes - 1]) + " " + l.ejercicio;
        V.det.querySelector(".fc-modal__cabeza p").textContent = l.hechas + " de " + plural(l.total, "empresa", "empresas");
        V.det.querySelector(".dv-det").innerHTML = l.tareas.map(function (t) {
            var e = ESTADO[t.estado] || [t.estado, ""];
            return "<div><b>" + esc(t.empresa) + '</b><span style="color:var(--texto-tenue)">' + (t.que === "diot" ? "DIOT" : "Declaración") + '</span><span class="ui-estado' + (e[1] ? " ui-estado--" + e[1] : "") + '">' + e[0] + "</span>" +
                (t.mensaje ? "<small>" + esc(t.mensaje) + "</small>" : "") + "</div>";
        }).join("");
    }
    if (caja) caja.addEventListener("click", async function (e) {
        var b = e.target.closest("[data-dv-t]"), l = V.lote;
        if (!b || !l) return;
        var a = b.dataset.dvT;
        if (a === "detalle") { pintarDetalle(); V.det.showModal(); }
        if (a === "quitar") { try { localStorage.setItem("decl:varias-vista", l.id); } catch (x) { /* nada */ } caja.innerHTML = ""; }
        if (a === "detener") {
            if (!(await Fiscontable.preguntar("¿Detener la búsqueda? Lo que ya se bajó se queda."))) return;
            try { recibir(await api("/api/declaraciones/varias/" + encodeURIComponent(l.id) + "/detener", { method: "POST" })); } catch (x) { Fiscontable.avisar(x.message); }
        }
        if (a === "zip") {
            b.disabled = true; b.textContent = "Preparando…";
            try {
                var rfcs = l.tareas.map(function (t) { return t.rfc; }).filter(function (x, i, t) { return t.indexOf(x) === i; });
                var r = await fetch(API + "/api/declaraciones/exportar/zip?rfcs=" + encodeURIComponent(rfcs.join(",")) + "&ejercicio=" + l.ejercicio + "&meses=" + l.mes, { credentials: "include" });
                if (!r.ok) throw new Error(await Fiscontable.leerError(r));
                var m = /filename="?([^";]+)"?/i.exec(r.headers.get("Content-Disposition") || "");
                Fiscontable.guardarArchivo(await r.blob(), (m && m[1]) || "Declaraciones.zip");
            } catch (x) { Fiscontable.avisar(x.message); }
            finally { b.disabled = false; b.textContent = "Descargar ZIP"; }
        }
    });

    [].forEach.call(document.querySelectorAll("[data-varias]"), function (b) { b.addEventListener("click", function () { abrir(); }); });
    api("/api/declaraciones/varias").then(recibir).catch(function () { /* sin sesión o sin permiso: no se muestra */ });
    var pedido = new URLSearchParams(location.search).get("varias");
    if (pedido) abrir(pedido);
    window.FcDeclaracionesVarias = { abrir: abrir };
})();
