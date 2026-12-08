/*
 * comun/cambiar-empresa.js — «Cambiar empresa ▾» para los módulos que no tenían selector propio (pase 49 D1, 4-dic-2026; el
 * dueño eligió la opción A del tema 1: «un solo selector de empresa»). Arma el MISMO selector que ya usan Conciliación,
 * Administración de XML, Listas del SAT e Impuestos estatales (el recuadro «Empresa · RFC» con su menú), así barra.js lo vuelve
 * el enlace verde, le pone el buscador y la franja «Trabajando con… Volver a…» igual que en esos módulos. Es solo para ese
 * trabajo: la barra no cambia (salvo que el módulo diga otra cosa en alElegir).
 *
 *   var sel = FcEmpresa.enlace({
 *       lugar: elemento,                 // dónde va (al final de la fila del título); se reemplaza por el enlace
 *       alElegir: function (c) { … },    // {rfc, alias, …} de /api/clientes (o de lista())
 *       lista: async function () { … },  // opcional: las empresas a ofrecer (de fábrica, el directorio de clientes)
 *       extra: [{ texto, sub, alClic }],  // opcional: renglones al final (p. ej. «Otra sin registrar (con su .cer)…»)
 *   });
 *   sel.poner(rfc, nombre)               la empresa con la que trabaja el módulo (la barra decide si es «otra»)
 *   sel.mostrar(si)                      se esconde en las vistas de varias empresas («Todas mis empresas»)
 */
(function () {
    "use strict";
    if (window.FcEmpresa) return;
    var API = window.Fiscontable && Fiscontable.API;
    var esc = window.Fiscontable ? Fiscontable.escapar : function (t) { return String(t == null ? "" : t); };
    var directorio = null;

    async function clientes() {
        if (directorio) return directorio;
        try {
            var r = await fetch(API + "/api/clientes", { credentials: "include" });
            directorio = r.ok ? await r.json() : [];
        } catch (e) { directorio = []; }
        return directorio;
    }

    function enlace(o) {
        o = o || {};
        var caja = document.createElement("div");
        caja.className = "xml-menu fc-ce";
        caja.innerHTML = '<button type="button" class="ctx-campo ctx-campo--discreto" id="btn-cambiar-empresa" aria-haspopup="menu">' +
            '<span class="ctx-campo__texto"><small id="empresa-etiqueta"></small><strong id="empresa-titulo"><span class="fc-ce__txt">Cambiar empresa</span></strong></span>' +
            '<span class="ctx-campo__flecha" aria-hidden="true">▾</span></button>' +
            '<div class="xml-menu__lista xml-menu__lista--otra" id="menu-cambiar-empresa" role="menu" hidden></div>';
        var boton = caja.firstChild, menu = caja.lastChild, actual = "", extra = o.extra || [];
        if (o.lugar && o.lugar.parentNode) o.lugar.replaceWith(caja);

        async function pintar() {
            menu.innerHTML = '<p class="xml-otra__nota">Cargando…</p>';
            var lista = o.lista ? await o.lista() : await clientes();
            var activa = window.Fiscontable && Fiscontable.empresaActiva ? await Fiscontable.empresaActiva() : null;
            var h = ['<div class="xml-otra__grupo">Tus empresas</div>'];
            if (!lista.length) h.push('<p class="xml-otra__nota">Todavía no tienes empresas registradas.</p>');
            lista.forEach(function (c) {
                h.push('<button type="button" role="menuitem" data-rfc="' + esc(c.rfc) + '"' + (c.rfc === actual ? ' class="xml-activa"' : "") + ">" +
                    esc(c.alias || c.nombre || c.rfc) + " <span>" + esc(c.rfc) + (activa && c.rfc === activa.rfc ? " · empresa activa" : "") +
                    (c.nota ? " · " + esc(c.nota) : "") + "</span></button>");
            });
            if (extra.length) h.push('<div class="xml-separador"></div>');
            extra.forEach(function (x, i) {
                h.push('<button type="button" role="menuitem" data-extra="' + i + '">' + esc(x.texto) + (x.sub ? " <span>" + esc(x.sub) + "</span>" : "") + "</button>");
            });
            menu.innerHTML = h.join("");
        }
        // (revisión D1) aria-expanded sigue al menú, se cierre como se cierre (clic afuera, Escape, al elegir)
        new MutationObserver(function () { boton.setAttribute("aria-expanded", String(!menu.hidden)); }).observe(menu, { attributes: true, attributeFilter: ["hidden"] });
        boton.setAttribute("aria-expanded", "false");
        boton.addEventListener("click", function (e) {
            e.stopPropagation();
            if (menu.hidden) { menu.hidden = false; pintar(); } else menu.hidden = true;
        });
        menu.addEventListener("click", async function (e) {
            e.stopPropagation();
            var b = e.target.closest("button");
            if (!b) return;
            menu.hidden = true;
            if (b.dataset.extra != null) { var x = extra[+b.dataset.extra]; if (x && x.alClic) x.alClic(); return; }
            var lista = o.lista ? await o.lista() : await clientes();
            var c = lista.filter(function (y) { return y.rfc === b.dataset.rfc; })[0] || { rfc: b.dataset.rfc };
            if (o.alElegir) o.alElegir(c);
        });
        document.addEventListener("click", function (e) { if (!caja.contains(e.target)) menu.hidden = true; });
        document.addEventListener("keydown", function (e) {
            if (e.key !== "Escape" || menu.hidden) return;
            menu.hidden = true;
            if (caja.contains(document.activeElement)) boton.focus();       // (revisión D1) el foco regresa al enlace
        });

        function poner(rfc, nombre) {
            actual = rfc || "";
            boton.dataset.actual = actual;                // la empresa con la que trabaja el módulo (para quien lo lea)
            var et = caja.querySelector("#empresa-etiqueta"), ti = caja.querySelector("#empresa-titulo");
            if (!rfc) {
                delete boton.dataset.fcRfc; delete boton.dataset.fcNombre;
                et.textContent = ""; ti.innerHTML = '<span class="fc-ce__txt">Cambiar empresa</span><span class="fc-ce__nombre">Elegir empresa</span>';
                var f = document.getElementById("fc-otra"); if (f) f.hidden = true;
                return;
            }
            ti.textContent = nombre || rfc;
            et.textContent = "Empresa · " + rfc;              // barra.js lo vuelve el enlace (y la franja si no es la activa)
        }
        function mostrar(si) {
            caja.hidden = !si;
            var f = document.getElementById("fc-otra");
            if (f && !si) f.hidden = true;
            if (si && boton.dataset.fcRfc) poner(boton.dataset.fcRfc, boton.dataset.fcNombre);
        }
        if (o.alVolver) caja.fcVolver = o.alVolver;
        if (window.Fiscontable && Fiscontable.vigilarEmpresaModulo) Fiscontable.vigilarEmpresaModulo();
        return { el: caja, poner: poner, mostrar: mostrar, cerrar: function () { menu.hidden = true; } };
    }

    window.FcEmpresa = { enlace: enlace, clientes: clientes };
})();
