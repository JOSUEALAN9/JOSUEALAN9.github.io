/**
 * duplicados.js — Posibles facturas duplicadas de Administración de XML (18-nov-2026).
 *
 *   XMLDuplicados.abrir({ rfc, lado, desde, hasta, periodo })          lado: "emitidos" | "recibidos" | "nomina"
 * Lista los grupos de facturas (emitidas o recibidas) que parecen la misma timbrada dos veces y deja decidir cada uno:
 * «Es duplicado» (y cuál sobra) o «No lo es». Lo decidido se guarda en el servidor y no se vuelve a preguntar; cuando la
 * que sobra queda cancelada ante el SAT, el grupo se resuelve solo.
 * Con lado "nomina" (18-nov, el dueño: «me va a decir duplicado y esta es la diferencia») son recibos de nómina del mismo
 * trabajador, fecha de pago, periodo e importes; arriba dice cuánto ISR retenido sobra por mes, que es lo que el SAT
 * ve como «diferencia por pagar».
 * 1-dic-2026 (pase 47, el dueño): (a) cada posible duplicado por revisar tiene su casilla: se eligen varios (o «todas las
 * de este proveedor») y «No son duplicadas» los marca de un jalón; (b) APRENDE: marcar una factura «no es duplicado» deja una
 * regla de la empresa (mismo proveedor o cliente, mismos conceptos, mismo total y moneda) y lo que la cumple deja de
 * avisarse; «Reglas de no duplicadas» (abajo, en el pie) las enlista y deja borrar una. Nada de esto cambia algo fiscal.
 */
(function () {
    "use strict";
    var API = Fiscontable.API, esc = Fiscontable.escapar;
    var $ = function (id) { return document.getElementById(id); };
    var fmt = new Intl.NumberFormat("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    var D = { ctx: null, datos: null, sel: new Set(), vista: "grupos", reglas: null, nota: "" };

    async function post(ruta, cuerpo) {
        var resp;
        try {
            resp = await fetch(API + ruta, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
        } catch (e) { throw new Error("No pudimos conectar con el servidor. Revisa tu conexión e intenta de nuevo."); }
        if (!resp.ok) throw new Error(await Fiscontable.leerError(resp));
        return resp.json();
    }
    async function pedir(ruta, metodo) {
        var resp;
        try { resp = await fetch(API + ruta, { method: metodo || "GET", credentials: "include" }); }
        catch (e) { throw new Error("No pudimos conectar con el servidor. Revisa tu conexión e intenta de nuevo."); }
        if (!resp.ok) throw new Error(await Fiscontable.leerError(resp));
        return resp.json();
    }
    function fecha(iso) { var s = String(iso || ""); return s.length >= 10 ? s.slice(8, 10) + "/" + s.slice(5, 7) + "/" + s.slice(0, 4) + (s.length > 11 ? " " + s.slice(11, 16) : "") : ""; }
    function nomina() { return D.ctx.lado === "nomina"; }
    function emitidas() { return D.ctx.lado === "emitidos" || nomina(); }        // los recibos de nómina los timbra la empresa: los cancela ella
    function mesTxt(n) { return n ? n.charAt(0).toUpperCase() + n.slice(1) : ""; }
    function contraparte() { return nomina() ? "trabajador" : emitidas() ? "cliente" : "proveedor"; }
    function delMismo(g) { return D.datos.pendientes.filter(function (x) { return x.contraparte_rfc === g.contraparte_rfc; }); }
    function urlVer(uuid) {
        return Fiscontable.urlFactura ? Fiscontable.urlFactura(D.ctx.rfc, uuid)
            : "/herramientas/xml/detalle/?rfc=" + encodeURIComponent(D.ctx.rfc) + "&uuid=" + encodeURIComponent(uuid);
    }

    function tarjeta(g, estado) {
        var quien = nomina() ? "Trabajador" : emitidas() ? "Cliente" : "Proveedor";
        var filas = g.facturas.map(function (f, i) {
            var sobra = estado === "duplicado" ? g.sobra === f.uuid : i === g.facturas.length - 1;      // de fábrica sobra la última
            return "<tr" + (estado === "duplicado" && g.sobra === f.uuid ? ' class="xd-sobra"' : "") + ">" +
                (estado === "pendiente" ? '<td class="xd-radio"><input type="radio" name="sobra-' + esc(g.id) + '" value="' + esc(f.uuid) + '"' + (sobra ? " checked" : "") +
                    ' aria-label="Esta es la que sobra"></td>' : '<td class="xd-radio">' + (estado === "duplicado" && sobra ? '<span class="xd-etq xd-etq--sobra">Sobra</span>' : "") + "</td>") +
                "<td>" + esc(fecha(f.fecha)) + "</td><td>" + esc(f.serie_folio || "—") + "</td>" +
                '<td class="xd-concepto" title="' + esc(f.concepto || "") + '">' + esc(f.concepto || "") + (f.conceptos > 1 ? " <small>+" + (f.conceptos - 1) + " más</small>" : "") + "</td>" +
                (nomina() ? '<td class="xd-num">' + (f.neto == null ? "" : "$" + fmt.format(f.neto)) + "</td>" : "<td>" + esc(f.metodo_pago || "") + "</td>") + "<td>" + esc(f.estado_sat) + "</td>" +
                // 23-nov-2026 (decisión E): «Ver» abre la factura en otra pestaña (el diálogo tapaba el mini detalle)
                '<td><a class="xml-enlace" data-ver="' + esc(f.uuid) + '" href="' + esc(urlVer(f.uuid)) + '" target="_blank" rel="noopener" title="Abrir en otra pestaña · ' + esc(f.uuid) + '">Ver</a></td></tr>';
        }).join("");
        var pie, mismos = estado === "pendiente" ? delMismo(g).length : 0;
        if (estado === "pendiente") {
            pie = '<span class="xd-ayuda">Marca cuál sobra y decide:' +
                (mismos > 1 ? ' <button type="button" class="xml-enlace" data-sel-mismo title="Palomea los ' + mismos + " posibles duplicados de este " + contraparte() +
                    '">Seleccionar ' + (nomina() ? "todos los" : "todas las") + " de este " + contraparte() + " (" + mismos + ")</button>" : "") + "</span>" +
                '<button type="button" class="xml-btn" data-decidir="no">No es duplicado</button>' +
                '<button type="button" class="xml-btn xml-btn--primario" data-decidir="duplicado">Es duplicado</button>';
        } else if (estado === "duplicado") {
            pie = '<span class="xd-ayuda">' + (emitidas()
                    ? "Falta cancelar " + (nomina() ? "el" : "la") + " que sobra. Al quedar cancelad" + (nomina() ? "o" : "a") + " ante el SAT, este aviso se quita solo."
                    : "Pide a tu proveedor que cancele la que sobra. Al quedar cancelada ante el SAT, este aviso se quita solo.") + "</span>" +
                (emitidas() ? '<a class="xml-btn" href="/herramientas/xml/cancelaciones.html?rfc=' + encodeURIComponent(D.ctx.rfc) + '" target="_blank" rel="noopener">Ir a Cancelaciones</a>'
                            : '<button type="button" class="xml-btn" data-copiar>Copiar datos para el proveedor</button>') +
                '<button type="button" class="xml-enlace" data-decidir="">Deshacer</button>';
        } else if (g.por_regla) {
            // No se marcó a mano: cumple una regla de «no duplicadas» (mismo proveedor o cliente, conceptos, total y moneda)
            pie = '<span class="xd-ayuda">No se avisa: es igual a una que marcaste «no es duplicado» (mismo ' + contraparte() + ", conceptos e importe).</span>" +
                '<button type="button" class="xml-enlace" data-dup="reglas">Ver la regla</button>';
        } else {
            pie = '<span class="xd-ayuda">Lo marcaste como «no es duplicado».</span><button type="button" class="xml-enlace" data-decidir="">Deshacer</button>';
        }
        var casilla = estado === "pendiente" ? '<label class="xd-casilla" title="Seleccionar para marcar varios de un jalón"><input type="checkbox" data-sel="' + esc(g.id) + '"' +
            (D.sel.has(g.id) ? " checked" : "") + ' aria-label="Seleccionar este posible duplicado de ' + esc(g.contraparte_nombre || g.contraparte_rfc) + '"></label>' : "";
        return '<article class="xd-grupo' + (casilla && D.sel.has(g.id) ? " xd-grupo--sel" : "") + '" data-grupo="' + esc(g.id) + '">' +
            "<header>" + casilla + "<div><strong>" + esc(g.contraparte_nombre || g.contraparte_rfc) + "</strong><small>" + esc(quien + " · " + g.contraparte_rfc + " · " + g.tipo) + "</small></div>" +
            (nomina()
                ? '<div class="xd-total"><strong>ISR retenido $' + fmt.format(g.isr) + "</strong><small>" + esc("Percepciones $" + fmt.format(g.total) + " · pagado el " + fecha(g.fecha_pago) +
                    (estado === "descartado" ? "" : " · si sobra" + (g.facturas.length > 2 ? "n" : "") + ": $" + fmt.format(g.isr_de_mas) + " de ISR de más")) + "</small></div></header>"
                : '<div class="xd-total"><strong>$' + fmt.format(g.total) + " " + esc(g.moneda) + "</strong><small>" + esc("Mismos conceptos" + (g.dias ? " · a " + g.dias + " día(s)" : " · el mismo día")) + "</small></div></header>") +
            '<div class="xd-tabla"><table><thead><tr><th>' + (estado === "pendiente" ? "Sobra" : "") + "</th><th>" + (nomina() ? "Timbrado" : "Fecha") + "</th><th>Serie y folio</th><th>" +
            (nomina() ? "Periodo pagado" : "Concepto") + "</th><th" + (nomina() ? ' class="xd-num">Neto' : ">Método") + "</th><th>Estado SAT</th><th></th></tr></thead><tbody>" +
            filas + "</tbody></table></div><footer>" + pie + "</footer></article>";
    }

    function seccion(titulo, grupos, estado, plegada) {
        if (!grupos.length) return "";
        var cuerpo = grupos.map(function (g) { return tarjeta(g, estado); }).join("");
        return plegada ? '<details class="xd-seccion"><summary>' + esc(titulo) + " (" + grupos.length + ")</summary>" + cuerpo + "</details>"
                       : '<section class="xd-seccion"><h3>' + esc(titulo) + " (" + grupos.length + ")</h3>" + cuerpo + "</section>";
    }

    /* Nómina: cuánto ISR retenido sobra por mes si lo pendiente y lo confirmado son repetidos. Es la cifra que se busca
       cuando el SAT marca una diferencia por pagar (retenido − enterado) y no se sabe de dónde sale. */
    function resumenNomina() {
        var r = D.datos.resumen;
        if (!r || !r.recibos_de_mas) return "";
        return '<div class="xd-resumen"><p><strong>' + r.recibos_de_mas + " recibo" + (r.recibos_de_mas === 1 ? "" : "s") + " de más: $" + fmt.format(r.isr_de_mas) + " de ISR retenido</strong> " +
            "(y $" + fmt.format(r.pagado_de_mas) + " de percepciones) que el SAT cuenta aunque sea el mismo pago. Si en ese mes tienes una diferencia por pagar de ISR de sueldos, " +
            "esta es la parte que viene de recibos repetidos.</p>" +
            '<ul class="xd-meses">' + r.por_mes.map(function (m) {
                return "<li><b>" + esc(mesTxt(m.nombre)) + "</b><span>" + m.recibos_de_mas + " recibo" + (m.recibos_de_mas === 1 ? "" : "s") + " de más</span><span>ISR $" + fmt.format(m.isr) + "</span></li>";
            }).join("") + "</ul>" +
            '<a class="xml-enlace" href="/herramientas/visores/?rfc=' + encodeURIComponent(D.ctx.rfc) + '" target="_blank" rel="noopener">Ver la diferencia de cada mes en Visores del SAT ›</a></div>';
    }

    /* Varias de un jalón (pase 47): arriba de «Por revisar», «Seleccionar todas» y, con algo palomeado, cuántas van y
       «No son duplicadas». Se queda a la vista al bajar por la lista. */
    function barraSeleccion() {
        var p = D.datos.pendientes, n = D.sel.size;
        if (!p.length) return "";
        // (revisión) facturas en femenino, recibos de nómina en masculino: «las 6 · 3 seleccionadas» / «los 6 · 3 seleccionados»
        var palabra = nomina() ? "duplicados" : "duplicadas", o = nomina() ? "o" : "a";
        return '<div class="xd-barra" id="xd-barra"><label class="xd-barra__todas"><input type="checkbox" data-sel-todas' + (n && n === p.length ? " checked" : "") +
            "> Seleccionar " + (p.length === 1 ? (nomina() ? "el único" : "la única") : (nomina() ? "los " : "las ") + p.length) + "</label>" +
            (n ? "<b>" + n + " seleccionad" + o + (n === 1 ? "" : "s") + '</b><button type="button" class="xml-btn xml-btn--primario" data-varios title="Las marca «no es duplicado» de un jalón' +
                (nomina() ? "" : " y Fiscontable deja de avisarte de facturas iguales (mismo " + contraparte() + ", conceptos e importe)") + '">No son ' + palabra + "</button>" +
                '<button type="button" class="xml-enlace" data-sel-ninguna>Quitar selección</button>'
               : '<span class="xd-ayuda">Palomea vari' + o + "s para marcarl" + o + "s «no son " + palabra + "» de un jalón.</span>") + "</div>";
    }
    function nota() { return D.nota ? '<p class="xd-nota" role="status">' + D.nota + "</p>" : ""; }
    function pintarPie() {
        var b = $("dlg-dup-reglas");
        if (!b) return;
        b.hidden = nomina();          // las reglas son de facturas (emitidas y recibidas)
        var n = D.reglas ? D.reglas.length : (D.datos && D.datos.reglas) || 0;
        b.textContent = D.vista === "reglas" ? "‹ Volver a los posibles duplicados" : "Reglas de no duplicadas" + (n ? " (" + n + ")" : "");
    }

    function pintar() {
        var d = D.datos, cuerpo = $("dlg-dup-cuerpo");
        pintarPie();
        if (D.vista === "reglas") return pintarReglas();
        // lo palomeado que ya no está por revisar se olvida
        var vivos = {}; d.pendientes.forEach(function (g) { vivos[g.id] = 1; });
        D.sel.forEach(function (id) { if (!vivos[id]) D.sel.delete(id); });
        if (!d.pendientes.length && !d.duplicados.length && !d.descartados.length) {
            cuerpo.innerHTML = nota() + (nomina()
                ? '<p class="xd-vacio"><strong>Sin recibos repetidos en este periodo.</strong> Se comparan los recibos de nómina vigentes del mismo trabajador con la misma fecha de pago, ' +
                  "el mismo periodo, las mismas percepciones y el mismo ISR.</p>"
                : '<p class="xd-vacio"><strong>Sin posibles duplicados en este periodo.</strong> Se comparan las facturas ' + (emitidas() ? "emitidas" : "recibidas") +
                " vigentes del mismo " + (emitidas() ? "cliente" : "proveedor") + ", con la misma moneda y el mismo total, los mismos conceptos (clave del SAT, cantidad e importe; " +
                "la descripción sin contar mayúsculas, acentos, espacios ni signos) y con hasta " + d.ventana_dias + " días de diferencia. Las de total $0.00 no se revisan.</p>");
            return;
        }
        cuerpo.innerHTML = nota() +
            (nomina() ? resumenNomina() : "") +
            (d.pendientes.length ? "" : '<p class="xd-vacio"><strong>No queda nada por revisar.</strong></p>') +
            barraSeleccion() +
            seccion("Por revisar", d.pendientes, "pendiente") +
            seccion(emitidas() ? "Duplicados por cancelar" : "Duplicados por pedir que cancelen", d.duplicados, "duplicado") +
            seccion(nomina() ? "Marcados como «no es duplicado»" : "No son duplicados: los que marcaste y los iguales a esos", d.descartados, "descartado", true);
    }
    // Solo la barra y las palomitas (sin volver a pintar las tarjetas: no se pierde por dónde ibas)
    function repintarSeleccion() {
        var barra = $("xd-barra");
        if (barra) barra.outerHTML = barraSeleccion();
        document.querySelectorAll("#dlg-dup-cuerpo [data-sel]").forEach(function (c) {
            c.checked = D.sel.has(c.dataset.sel);
            c.closest(".xd-grupo").classList.toggle("xd-grupo--sel", c.checked);
        });
    }

    /* «Reglas de no duplicadas» (pase 47): lo que Fiscontable ya no avisa en esta empresa. Borrar una = vuelve a avisar. */
    function fechaCorta(iso) {
        var d = new Date(String(iso || "").slice(0, 10) + "T12:00:00");
        return isNaN(d) ? "" : d.toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" });
    }
    function pintarReglas() {
        var cuerpo = $("dlg-dup-cuerpo"), lista = D.reglas;
        var intro = '<p class="xd-ayuda xd-ayuda--ancha">Cuando marcas un posible duplicado como «no es duplicado», Fiscontable aprende: ya no te avisa de facturas iguales ' +
            "(mismo proveedor o cliente, mismos conceptos, mismo total y moneda), aunque sean de otras fechas. Si cambia el importe, sí te avisa. " +
            "Borra una regla para que vuelva a avisar. No cambia nada fiscal: solo deja de avisar.</p>";
        if (lista === null) { cuerpo.innerHTML = intro + '<p class="xd-vacio">Cargando las reglas…</p>'; return; }
        cuerpo.innerHTML = nota() + intro + (lista.length ? '<ul class="xd-reglas">' + lista.map(function (r) {
            var quien = r.lado === "emitidos" ? "Cliente" : "Proveedor";
            return '<li class="xd-regla" data-regla="' + r.id + '"><div class="xd-regla__quien"><strong>' + esc(r.contraparte_nombre || r.contraparte_rfc) + "</strong><small>" +
                esc(quien + " · " + r.contraparte_rfc + " · " + (r.lado === "emitidos" ? "Emitidas" : "Recibidas") + (r.tipo === "E" ? " · Egreso" : "")) + "</small></div>" +
                '<div class="xd-regla__que" title="' + esc(r.concepto || "") + '">' + esc(r.concepto || "Sin descripción") + (r.conceptos > 1 ? " <small>+" + (r.conceptos - 1) + " más</small>" : "") + "</div>" +
                '<div class="xd-total"><strong>$' + fmt.format(r.total) + " " + esc(r.moneda) + "</strong><small>" + esc(r.cuando ? "desde el " + fechaCorta(r.cuando) : "") + "</small></div>" +
                '<button type="button" class="xml-btn" data-borrar-regla="' + r.id + '" title="Fiscontable vuelve a avisarte de las facturas iguales a esta">Borrar</button></li>';
        }).join("") + "</ul>" : '<p class="xd-vacio"><strong>Todavía no hay reglas.</strong> Se crean solas cuando marcas un posible duplicado como «no es duplicado».</p>');
    }
    async function abrirReglas() {
        var dlg = $("dlg-duplicados");
        if (D.vista !== "reglas") dlg.style.minHeight = dlg.offsetHeight + "px";      // la ventana no brinca al cambiar de vista
        D.vista = "reglas"; D.reglas = null; D.nota = "";
        pintarPie(); pintarReglas();
        try { D.reglas = (await pedir("/api/xml/duplicados/reglas?rfc=" + encodeURIComponent(D.ctx.rfc))).reglas; }
        catch (e) {
            if (D.vista !== "reglas") return;
            $("dlg-dup-cuerpo").innerHTML = '<p class="xd-vacio xd-vacio--error"><strong>No se pudieron leer las reglas.</strong> ' + esc(e.message) + "</p>";
            return;
        }
        if (D.vista === "reglas") { pintarPie(); pintarReglas(); }
    }
    function volverAGrupos() { D.vista = "grupos"; D.reglas = null; D.nota = ""; cargar().then(function () { $("dlg-duplicados").style.minHeight = ""; }); }

    function grupoDe(id) {
        var d = D.datos;
        return d.pendientes.concat(d.duplicados, d.descartados).find(function (g) { return g.id === id; });
    }

    async function cargar() {
        var x = D.ctx, cuerpo = $("dlg-dup-cuerpo");
        pintarPie();
        cuerpo.innerHTML = nota() + '<p class="xd-vacio">Comparando ' + (nomina() ? "los recibos" : "las facturas") + " del periodo…</p>";
        try {
            D.datos = await post("/api/xml/duplicados", { rfc: x.rfc, lado: x.lado, desde: x.desde, hasta: x.hasta });
            pintar();
            // 22-nov-2026: la tabla de atrás muestra la misma marca que el Excel; se le avisa lo que quedó
            document.dispatchEvent(new CustomEvent("fiscontable:duplicados", { detail: { rfc: x.rfc, lado: x.lado, desde: x.desde, hasta: x.hasta, marcas: D.datos.marcas || {} } }));
        } catch (e) {
            cuerpo.innerHTML = '<p class="xd-vacio xd-vacio--error"><strong>No se pudo comparar.</strong> ' + esc(e.message) + ' <button type="button" class="xml-enlace" data-reintentar>Reintentar</button></p>';
        }
    }

    function abrir(ctx) {
        D.ctx = ctx; D.datos = null; D.sel.clear(); D.vista = "grupos"; D.reglas = null; D.nota = "";
        $("dlg-dup-titulo").textContent = "Posibles duplicados · " + (ctx.lado === "nomina" ? "Recibos de nómina" : "Facturas " + (ctx.lado === "emitidos" ? "emitidas" : "recibidas"));
        $("dlg-dup-sub").textContent = ctx.periodo;
        var dlg = $("dlg-duplicados");
        dlg.style.minHeight = "";
        if (!dlg.open) dlg.showModal();
        cargar();
    }

    document.addEventListener("DOMContentLoaded", function () {
        var dlg = $("dlg-duplicados");
        if (!dlg) return;
        function avisar(t) { Fiscontable.toast ? Fiscontable.toast(t) : Fiscontable.avisar(t); }
        // Lo que aprendió: se dice dentro de la ventana (queda a la vista hasta la siguiente acción)
        function aprendio(r, n) {
            if (nomina()) return n > 1 ? "✓ Listo: " + n + " marcados como «no es duplicado»." : "";
            var reglas = typeof r.reglas === "number" ? r.reglas : (r.regla ? 1 : 0);
            return "✓ Listo" + (n > 1 ? ": " + n + " marcadas como «no son duplicadas»" : "") + "." +
                (reglas ? " Fiscontable ya no te avisará de facturas iguales (mismo " + contraparte() + ", conceptos e importe), aunque sean de otras fechas. " +
                          'Lo ves o lo quitas en <button type="button" class="xml-enlace" data-dup="reglas">Reglas de no duplicadas</button>.' : "");
        }
        dlg.addEventListener("change", function (e) {
            if (!D.datos || D.vista !== "grupos") return;
            var c = e.target.closest("[data-sel]");
            if (c) { if (c.checked) D.sel.add(c.dataset.sel); else D.sel.delete(c.dataset.sel); return repintarSeleccion(); }
            if (e.target.closest("[data-sel-todas]")) {
                if (e.target.checked) D.datos.pendientes.forEach(function (g) { D.sel.add(g.id); }); else D.sel.clear();
                repintarSeleccion();
            }
        });
        dlg.addEventListener("click", async function (e) {
            if (e.target.closest("[data-dup='cerrar']")) return dlg.close();
            if (e.target.closest("[data-dup='reglas']")) return D.vista === "reglas" && e.target.closest("#dlg-dup-reglas") ? volverAGrupos() : abrirReglas();
            if (e.target.closest("[data-reintentar]")) return cargar();
            var br = e.target.closest("[data-borrar-regla]");
            if (br) {
                var regla = (D.reglas || []).find(function (x) { return String(x.id) === br.dataset.borrarRegla; });
                if (!regla) return;
                if (!(await Fiscontable.preguntar("¿Borrar esta regla?\n\nFiscontable volverá a avisarte de las facturas iguales de " + (regla.contraparte_nombre || regla.contraparte_rfc) +
                        " por $" + fmt.format(regla.total) + " " + regla.moneda + " que no hayas marcado a mano.", { si: "Borrar la regla" }))) return;
                br.disabled = true;
                try {
                    await pedir("/api/xml/duplicados/reglas/" + regla.id + "?rfc=" + encodeURIComponent(D.ctx.rfc), "DELETE");
                    D.reglas = D.reglas.filter(function (x) { return x.id !== regla.id; });
                    D.nota = "✓ Regla borrada: volverá a avisarte de esas facturas.";
                    pintarPie(); pintarReglas();
                } catch (err) { br.disabled = false; avisar(err.message); }
                return;
            }
            if (D.vista !== "grupos" || !D.datos) return;
            if (e.target.closest("[data-sel-ninguna]")) { D.sel.clear(); return repintarSeleccion(); }
            var bv = e.target.closest("[data-varios]");
            if (bv) {
                var grupos = D.datos.pendientes.filter(function (g) { return D.sel.has(g.id); });
                if (!grupos.length) return;
                bv.disabled = true;                                                             // sin dobles clics
                // (revisión) el servidor recibe hasta 200 por llamada: con más palomeadas («Seleccionar las 350») se manda por tandas
                var hechos = 0, reglasNuevas = 0, TANDA = 200;
                try {
                    for (var i = 0; i < grupos.length; i += TANDA) {
                        var rv = await post("/api/xml/duplicados/marcar-varios", { rfc: D.ctx.rfc,
                            grupos: grupos.slice(i, i + TANDA).map(function (g) { return g.facturas.map(function (f) { return f.uuid; }); }) });
                        hechos += rv.marcados || 0; reglasNuevas += rv.reglas || 0;
                    }
                    D.sel.clear();
                    D.nota = aprendio({ reglas: reglasNuevas }, grupos.length);
                    await cargar();
                } catch (err) {
                    avisar(err.message);
                    if (hechos) { D.sel.clear(); D.nota = ""; await cargar(); }                   // una tanda sí entró: se ve lo que quedó
                    else bv.disabled = false;
                }
                return;
            }
            var ver = e.target.closest("[data-ver]");
            if (ver) return;                         // «Ver» es un enlace: la pestaña la abre el navegador (23-nov-2026)
            var art = e.target.closest(".xd-grupo"); if (!art) return;
            var g = grupoDe(art.dataset.grupo); if (!g) return;
            if (e.target.closest("[data-sel-mismo]")) {
                delMismo(g).forEach(function (x) { D.sel.add(x.id); });
                return repintarSeleccion();
            }
            if (e.target.closest("[data-copiar]")) {
                var s = g.facturas.find(function (f) { return f.uuid === g.sobra; }) || g.facturas[g.facturas.length - 1];
                var texto = "Factura duplicada: favor de cancelar el CFDI " + (s.serie_folio ? "con folio " + s.serie_folio + ", " : "") + "UUID " + s.uuid + ", del " + fecha(s.fecha) +
                    ", por $" + fmt.format(g.total) + " " + g.moneda + ". Es el mismo que " + g.facturas.filter(function (f) { return f.uuid !== s.uuid; })
                        .map(function (f) { return (f.serie_folio ? "el folio " + f.serie_folio + " " : "") + "(UUID " + f.uuid + ")"; }).join(" y ") + ".";
                try { await navigator.clipboard.writeText(texto); Fiscontable.toast ? Fiscontable.toast("Copiado.") : null; } catch (err) { window.prompt("Copia el texto:", texto); }
                return;
            }
            var b = e.target.closest("[data-decidir]"); if (!b) return;
            var decision = b.dataset.decidir, sobra = null;
            if (decision === "duplicado") {
                var r = art.querySelector('input[type="radio"]:checked');
                sobra = r ? r.value : null;
            }
            art.querySelectorAll("button").forEach(function (x) { x.disabled = true; });        // sin dobles clics
            try {
                var rm = await post("/api/xml/duplicados/marcar", { rfc: D.ctx.rfc, uuids: g.facturas.map(function (f) { return f.uuid; }), decision: decision, sobra: sobra });
                D.sel.delete(g.id);
                D.nota = decision === "no" ? aprendio(rm, 1) : "";
                await cargar();
            } catch (err) {
                art.querySelectorAll("button").forEach(function (x) { x.disabled = false; });
                avisar(err.message);
            }
        });
    });

    window.XMLDuplicados = { abrir: abrir };
})();
