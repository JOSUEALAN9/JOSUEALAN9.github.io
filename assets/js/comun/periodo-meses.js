/*
 * periodo-meses.js — Periodo con cuadros de año, meses y fechas exactas (como Mi Admin).
 * Lo usan Administración de XML, Conciliación y Listas del SAT (el mismo en los tres).
 *
 *   var p = FCPeriodoMeses.crear({ contenedor: el, alCambiar: function () { ... }, alAvisar: fn(texto) });
 *   p.conteos({ "2026-08": 120, ... })   cuántos XML hay por mes (se pintan en los cuadros)
 *   p.poner({ anio: "2026", meses: ["08"] }) | p.poner({ desde, hasta }) | p.poner(null)
 *   p.hayEleccion(), p.porFechas(), p.rango() -> {desde, hasta}, p.meses() -> ["2026-08", ...] | null,
 *   p.texto() -> "agosto de 2026", p.dentro("2026-08-10") -> true/false
 *
 * Se aplica automáticamente (G-03): medio segundo después del último clic, para poder marcar varios meses sin
 * recargar a cada uno; si cfg.alcanza() dice que lo nuevo ya está cargado, al momento. Sin botón «Procesar»
 * ni estado intermedio. Plegable: plegado es una sola línea «2026 · Mar, Oct · 46 XML ▾» (se recuerda).
 *
 * Reglas: "Todo el año" marca los 12 meses; con todos marcados, un clic en un mes quita solo
 * ese; un clic en el año activo lo desmarca. Las fechas exactas mandan sobre año y meses.
 * Sin año o sin meses no hay periodo (la página no carga nada).
 */
(function () {
    "use strict";
    var CORTO = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
    var LARGO = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
    var DOCE = CORTO.map(function (_, i) { return String(i + 1).padStart(2, "0"); });
    function dmy(iso) { return iso ? iso.slice(8, 10) + "/" + iso.slice(5, 7) + "/" + iso.slice(0, 4) : ""; }
    // 14-dic-2026 (auditoría de seguridad): el año, los meses y las fechas pueden venir de la dirección de la página. Aquí solo
    // entra lo que tiene su forma (lo demás es como no haber elegido) y, además, lo que se pinta va escapado.
    var ES_ANIO = /^\d{4}$/, ES_MES = /^(0[1-9]|1[0-2])$/, ES_FECHA = /^\d{4}-\d\d-\d\d$/;
    function esc(v) {
        return String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    }
    function fechaLimpia(v) { v = String(v || ""); return ES_FECHA.test(v) ? v : ""; }

    function crear(cfg) {
        var raiz = cfg.contenedor;
        var E = { anio: "", meses: new Set(), fechas: { desde: "", hasta: "" }, conteos: {} };
        raiz.classList.add("xml-periodo");
        raiz.setAttribute("aria-label", "Periodo");
        raiz.innerHTML =
            '<button type="button" class="xml-periodo__resumen" data-p="resumen" aria-expanded="false"></button>' +
            '<div class="xml-periodo__fila"><span class="xml-periodo__etiqueta">Año</span><div class="xml-periodo__chips" data-p="anios"></div></div>' +
            '<div class="xml-periodo__fila"><span class="xml-periodo__etiqueta">Meses</span><div class="xml-periodo__chips" data-p="meses"></div></div>' +
            '<div class="xml-periodo__fila"><span class="xml-periodo__etiqueta">Fechas</span><div class="xml-periodo__chips xml-periodo__fechas">' +
            '<label>Del <input type="date" data-p="desde"></label><label>al <input type="date" data-p="hasta"></label>' +
            '<button type="button" class="xml-enlace" data-p="quitar" hidden>Quitar fechas</button></div></div>' +
            "";
        function $(n) { return raiz.querySelector('[data-p="' + n + '"]'); }

        function porFechas() { return !!(E.fechas.desde || E.fechas.hasta); }
        function hayEleccion() { return porFechas() || (!!E.anio && E.meses.size > 0); }

        // Plegado: una sola línea con lo elegido; se recuerda (sin periodo elegido se abre para elegirlo)
        function plegadoGuardado() { try { return localStorage.getItem("fc-periodo-abierto") !== "1"; } catch (e) { return true; } }
        var general = null;
        if (window.Fiscontable && Fiscontable.perfil) Fiscontable.perfil().then(function (p) { general = p && p.periodo_activo; pintarResumen(); }).catch(function () {});
        function pintarResumen() {
            var plegado = raiz.classList.contains("xml-periodo--plegado"), t;
            if (porFechas()) t = "Del " + (dmy(E.fechas.desde) || "inicio") + " al " + (dmy(E.fechas.hasta) || "hoy");
            else if (!hayEleccion()) t = "Elige el periodo";
            else {
                var ms = Array.from(E.meses).sort(), n = ms.reduce(function (s, m) { return s + (E.conteos[E.anio + "-" + m] || 0); }, 0);
                t = E.anio + " · " + (ms.length === 12 ? "Todo el año" : ms.map(function (m) { return CORTO[+m - 1]; }).join(", ")) +
                    (Object.keys(E.conteos).length ? " · " + n.toLocaleString("es-MX") + " XML" : "");
                if (general && !(ms.length === 1 && E.anio + "-" + ms[0] === general)) t += " (general: " + CORTO[+general.slice(5, 7) - 1] + " " + general.slice(0, 4) + ")";
            }
            $("resumen").innerHTML = '<span class="xml-periodo__resumen-et">Periodo</span><b>' + esc(t) + '</b><span class="xml-periodo__resumen-acc">' + (plegado ? "Cambiar" : "Ocultar") + "</span>";
            $("resumen").setAttribute("aria-expanded", String(!plegado));
        }
        function plegar(si, recordar) {
            raiz.classList.toggle("xml-periodo--plegado", si);
            if (recordar) { try { localStorage.setItem("fc-periodo-abierto", si ? "0" : "1"); } catch (e) { /* sin almacenamiento */ } }
            pintarResumen();
        }
        function pintar() {
            raiz.classList.toggle("xml-periodo--fechas", porFechas());
            if (raiz.classList.contains("xml-periodo--plegado") && !hayEleccion()) raiz.classList.remove("xml-periodo--plegado");
            pintarResumen();
            var porAnio = {};
            Object.keys(E.conteos).forEach(function (p) { porAnio[p.slice(0, 4)] = (porAnio[p.slice(0, 4)] || 0) + E.conteos[p]; });
            if (E.anio && !(E.anio in porAnio)) porAnio[E.anio] = 0;
            var anios = Object.keys(porAnio).sort().reverse();
            $("anios").innerHTML = anios.length ? anios.map(function (a) {
                return '<button type="button" class="xml-mes xml-mes--todo' + (E.anio === a ? " xml-mes--activo" : "") + (porAnio[a] ? "" : " xml-mes--cero") +
                    '" data-anio="' + esc(a) + '" aria-pressed="' + (E.anio === a) + '">' + esc(a) + "<small>" + porAnio[a].toLocaleString("es-MX") + "</small></button>";
            }).join("") : '<span class="xml-tenue">Todavía no hay XML.</span>';
            if (!E.anio) { $("meses").innerHTML = '<span class="xml-tenue">Elige un año.</span>'; return; }
            var total = DOCE.reduce(function (s, mm) { return s + (E.conteos[E.anio + "-" + mm] || 0); }, 0);
            $("meses").innerHTML = '<button type="button" class="xml-mes xml-mes--todo' + (E.meses.size === 12 ? " xml-mes--activo" : "") +
                '" data-mes="todo" aria-pressed="' + (E.meses.size === 12) + '">Todo el año<small>' + total.toLocaleString("es-MX") + "</small></button>" +
                DOCE.map(function (mm, i) {
                    var n = E.conteos[E.anio + "-" + mm] || 0, on = E.meses.has(mm);
                    return '<button type="button" class="xml-mes' + (on ? " xml-mes--activo" : "") + (n ? "" : " xml-mes--cero") +
                        '" data-mes="' + mm + '" aria-pressed="' + on + '" title="' + LARGO[i] + " " + esc(E.anio) + '">' + CORTO[i] + "<small>" + n.toLocaleString("es-MX") + "</small></button>";
                }).join("");
        }

        function limpiarFechas() {
            E.fechas = { desde: "", hasta: "" };
            $("desde").value = ""; $("hasta").value = ""; $("quitar").hidden = true;
        }
        var pendiente = false, espera = null;
        function aplicar() {
            clearTimeout(espera); pendiente = false;
            if (cfg.alCambiar) cfg.alCambiar();
        }
        function cambio() {
            pintar();
            clearTimeout(espera);
            if (!hayEleccion() || (cfg.alcanza && cfg.alcanza())) { aplicar(); return; }
            pendiente = true;
            espera = setTimeout(aplicar, 500);
        }
        $("resumen").addEventListener("click", function () { plegar(!raiz.classList.contains("xml-periodo--plegado"), true); });

        $("anios").addEventListener("click", function (e) {
            var b = e.target.closest("[data-anio]"); if (!b) return;
            // Otro clic en el año lo quita; los meses marcados se recuerdan para el siguiente año que elijas
            E.anio = E.anio === b.dataset.anio ? "" : b.dataset.anio;
            limpiarFechas(); cambio();
        });
        $("meses").addEventListener("click", function (e) {
            var b = e.target.closest("[data-mes]"); if (!b) return;
            var m = b.dataset.mes;
            if (m === "todo") E.meses = E.meses.size === 12 ? new Set() : new Set(DOCE);
            else if (E.meses.has(m)) E.meses.delete(m);
            else E.meses.add(m);
            limpiarFechas(); cambio();
        });
        ["desde", "hasta"].forEach(function (k) {
            $(k).addEventListener("change", function () {
                E.fechas = { desde: $("desde").value, hasta: $("hasta").value };
                $("quitar").hidden = !porFechas();
                if (E.fechas.desde && E.fechas.hasta && E.fechas.desde > E.fechas.hasta) {
                    if (cfg.alAvisar) cfg.alAvisar("La fecha inicial es posterior a la final.");
                    pintar(); return;
                }
                cambio();
            });
        });
        $("quitar").addEventListener("click", function () { limpiarFechas(); cambio(); });

        var api = {
            conteos: function (c) { E.conteos = c || {}; pintar(); },
            poner: function (v) {
                limpiarFechas(); E.anio = ""; E.meses = new Set();
                pendiente = false; clearTimeout(espera);
                var desde = v ? fechaLimpia(v.desde) : "", hasta = v ? fechaLimpia(v.hasta) : "";
                if (desde || hasta) {
                    E.fechas = { desde: desde, hasta: hasta };
                    $("desde").value = E.fechas.desde; $("hasta").value = E.fechas.hasta; $("quitar").hidden = false;
                } else if (v && ES_ANIO.test(String(v.anio || ""))) {
                    E.anio = String(v.anio);
                    E.meses = new Set((v.meses || []).map(String).filter(function (m) { return ES_MES.test(m); }));
                }
                raiz.classList.toggle("xml-periodo--plegado", hayEleccion() && plegadoGuardado());
                pintar();
            },
            hayEleccion: hayEleccion,
            porFechas: porFechas,
            rango: function () {
                if (porFechas()) return { desde: E.fechas.desde || null, hasta: E.fechas.hasta || null };
                if (!hayEleccion()) return { desde: null, hasta: null };
                var ms = Array.from(E.meses).sort(), ultimo = new Date(+E.anio, +ms[ms.length - 1], 0).getDate();
                return { desde: E.anio + "-" + ms[0] + "-01", hasta: E.anio + "-" + ms[ms.length - 1] + "-" + String(ultimo).padStart(2, "0") };
            },
            meses: function () { return !porFechas() && hayEleccion() ? Array.from(E.meses).sort().map(function (m) { return E.anio + "-" + m; }) : null; },
            /* ¿Los meses elegidos van seguidos? (si no, el servidor necesita la lista) */
            seguidos: function () {
                var ms = Array.from(E.meses).map(Number).sort(function (a, b) { return a - b; });
                return ms.every(function (m, i) { return !i || m === ms[i - 1] + 1; });
            },
            texto: function () {
                if (porFechas()) return "del " + (dmy(E.fechas.desde) || "inicio") + " al " + (dmy(E.fechas.hasta) || "hoy");
                if (!hayEleccion()) return "";
                if (E.meses.size === 12) return "todo " + E.anio;
                var ms = Array.from(E.meses).sort().map(function (m) { return LARGO[+m - 1]; });
                return (ms.length > 1 ? ms.slice(0, -1).join(", ") + " y " + ms[ms.length - 1] : ms[0]) + " de " + E.anio;
            },
            dentro: function (fecha) {
                fecha = (fecha || "").slice(0, 10);
                if (porFechas()) return (!E.fechas.desde || fecha >= E.fechas.desde) && (!E.fechas.hasta || fecha <= E.fechas.hasta);
                return !!E.anio && fecha.slice(0, 4) === E.anio && E.meses.has(fecha.slice(5, 7));
            },
            pendiente: function () { return pendiente; },
            estado: function () { return { anio: E.anio, meses: Array.from(E.meses).sort(), desde: E.fechas.desde, hasta: E.fechas.hasta }; }
        };
        raiz.classList.toggle("xml-periodo--plegado", plegadoGuardado());
        pintar();
        return api;
    }

    window.FCPeriodoMeses = { crear: crear };
})();
