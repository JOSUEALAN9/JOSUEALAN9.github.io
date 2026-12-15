/*
 * assets/js/comun/buscar-empresas.js — el buscador común de las listas de empresas (4-dic-2026, pase 49; el dueño: «cuando haya
 * una lista de empresas (por ejemplo en lo automático, en la DIOT, etc.), agregar o reusar un buscador por nombre o RFC; ya lo
 * tenemos en otros módulos»; y aclaró: toda lista de empresas, en cualquier pantalla).
 *
 * Filtra en su lugar una lista ya pintada (tabla, casillas, menú): escribe parte del nombre o del RFC, sin importar acentos ni
 * mayúsculas (el texto seguido, como en los buscadores que ya había: «prueba 1» no trae «prueba 01»). Solo esconde los
 * renglones que no coinciden (clase fc-bus-fuera): nada se vuelve a pintar, así que lo marcado que queda oculto SIGUE marcado y
 * se presenta o guarda con lo demás. Si el módulo vuelve a pintar la lista (innerHTML), el filtro se aplica solo otra vez
 * (MutationObserver). El buscador sale solo con MÁS de 8 empresas (decisión del pase 49, confirmar con el dueño).
 *
 * Lo que dice (precisión del dueño, 4-dic-2026):
 *   · con casillas: siempre «N marcadas de M» (más « · K encontradas» si se busca). La casilla del encabezado («marcar todas»,
 *     arriba a la izquierda) sin buscar marca o quita todas; buscando, solo las que salieron; las marcadas ocultas siguen
 *     marcadas. Este archivo la deja marcada, vacía o con rayita (indeterminada) según las que se ven. Sin botones ni textos de
 *     «marcar solo las visibles»;
 *   · sin casillas: solo el buscador y, si nada coincide, «Ninguna empresa coincide. Quitar búsqueda».
 *
 *   var b = FcBuscarEmpresas.poner(lista, {
 *       filas: "tr[data-rfc]",        // las filas dentro de «lista» (de fábrica, sus hijos directos)
 *       texto: function (fila) {},     // lo que se busca de cada fila (de fábrica: data-buscar; en una tabla, la primera celda
 *                                      //   con texto: nombre y RFC; en lo demás, todo su texto)
 *       antes: elemento,               // la barra va antes de este (de fábrica, antes de la tabla o de la lista)
 *       dentro: true,                  // o la barra va adentro, al principio: un MENÚ desplegable que se vuelve a pintar al abrir
 *                                      //   (15-dic-2026, el dueño: «ponle el buscador a los dos menús, como en administración»):
 *                                      //   «lista» es la caja del menú (la que se desplaza). Se llama a poner() cada vez que el
 *                                      //   menú se pinta abierto y entonces: el foco va al buscador (en computadora), el alto con
 *                                      //   el que abrió se queda mientras se busca (regla del 8-dic; se vuelve a medir al cambiar
 *                                      //   el ancho), Enter elige la primera que coincide (solo con algo escrito: con el buscador
 *                                      //   vacío no elige nada), ↓ baja a las empresas y ↑/↓ se mueven entre las que se ven (↑ en
 *                                      //   la primera regresa al buscador). Esc lo cierra el módulo.
 *       entrada: input,                // o se usa un buscador que ya existe (unificar), sin crear otro
 *       casillas: "[data-marca]",      // las casillas de marcar de cada fila (para el contador y la del encabezado)
 *       todas: input,                  // la casilla del encabezado: marcada, vacía o con rayita según las que se ven
 *       lleno: function () {},         // (opcional) ya no caben más (un tope): la del encabezado sale marcada
 *       clave: "dt",                   // recuerda lo escrito si la lista se vuelve a crear (otra tabla con la misma clave)
 *       umbral: 8, alFiltrar: function (b) {}
 *   });
 *   b.aplicar() · b.visibles() · b.filtrando() · b.limpiar() · b.entrada · b.fijar() (menú: vuelve a medir y fijar su alto)
 *   FcBuscarEmpresas.fuera(el)   ¿el elemento quedó oculto por la búsqueda? (la del encabezado actúa solo sobre las que se ven)
 *   FcBuscarEmpresas.normalizar(t) · FcBuscarEmpresas.coincide(busqueda, texto)   para las listas que filtran sus datos
 */
(function () {
    "use strict";
    var UMBRAL = 8, FUERA = "fc-bus-fuera", recuerdo = {};

    function normalizar(t) {
        return String(t == null ? "" : t).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();
    }
    function coincide(q, texto) {
        q = normalizar(q);
        if (!q) return true;
        return normalizar(texto).indexOf(q) !== -1;
    }
    function textoDe(fila) {
        if (fila.hasAttribute("data-buscar")) return fila.getAttribute("data-buscar");
        if (fila.tagName === "TR") {
            for (var i = 0; i < fila.cells.length; i++) { var t = fila.cells[i].textContent.trim(); if (t) return t; }
            return "";
        }
        return fila.textContent;
    }
    function fuera(el) { return !!(el && el.closest && el.closest("." + FUERA)); }
    // en un menú, lo que se elige de una fila: la fila misma si es botón o enlace; si no (una fila con «Borrar»), su primer botón
    function botonDe(fila) {
        if (!fila) return null;
        return fila.matches("button, a[href]") ? fila : fila.querySelector("button, a[href]");
    }
    function nuevaCuenta() {
        var c = document.createElement("span");
        c.className = "fc-bus__cuenta"; c.setAttribute("role", "status"); c.setAttribute("aria-live", "polite");
        return c;
    }

    function poner(lista, op) {
        op = op || {};
        if (!lista) return null;
        if (lista._fcBus) lista._fcBus.quitar();
        var umbral = op.umbral == null ? UMBRAL : op.umbral, propia = !op.entrada;
        var barra, entrada, cuenta;
        if (propia) {
            barra = document.createElement("div");
            barra.className = "fc-bus" + (op.dentro ? " fc-bus--menu" : "");
            barra.setAttribute("role", "search");
            barra.innerHTML = '<input type="search" class="ui-input fc-bus__entrada" placeholder="Buscar por nombre o RFC…" autocomplete="off" ' +
                'aria-label="Buscar empresa por nombre o RFC">';
            entrada = barra.querySelector("input");
            cuenta = barra.appendChild(nuevaCuenta());
            if (op.dentro) {
                // en un menú: el clic en el buscador no lo cierra (los menús se cierran con cualquier clic fuera de un botón),
                // Enter elige la primera que coincide y ↓ baja a ella
                // (revisión del 15-dic-2026) · Enter solo elige con algo escrito: el foco llega solo al buscador al abrir, y un Enter
                //   con el buscador vacío cambiaba la empresa activa a la primera de la lista sin haberla elegido nadie;
                // · antes de mirar cuál es «la primera» se aplica lo escrito: el filtro va 80 ms atrás de las teclas, y escribir
                //   «gam» y Enter de corrido elegía la primera de lo que se veía ANTES de la última letra (otra empresa);
                // · a medio componer una letra (teclados con acentos o de otros idiomas), Enter es de quien compone.
                barra.addEventListener("click", function (e) { e.stopPropagation(); });
                entrada.addEventListener("keydown", function (e) {
                    if (e.key !== "Enter" && e.key !== "ArrowDown") return;
                    if (e.isComposing || e.keyCode === 229) return;
                    clearTimeout(reloj); aplicar();
                    if (e.key === "Enter" && !ctl.filtrando()) return;
                    var v = botonDe(ctl.visibles()[0]);
                    if (!v) return;
                    e.preventDefault();
                    if (e.key === "Enter") v.click(); else v.focus();
                });
            }
        } else {
            entrada = op.entrada;
            if (!entrada.placeholder) entrada.placeholder = "Buscar por nombre o RFC…";
            cuenta = entrada.parentNode.querySelector(".fc-bus__cuenta");
            if (!cuenta) { cuenta = nuevaCuenta(); entrada.insertAdjacentElement("afterend", cuenta); }
            barra = null;
        }
        // «Quitar búsqueda» (cuando nada coincide)
        cuenta.addEventListener("click", function (e) {
            if (!e.target.closest("[data-bus-quitar]")) return;
            e.stopPropagation();
            entrada.value = ""; aplicar(); entrada.focus();
        });
        if (op.clave && recuerdo[op.clave]) entrada.value = recuerdo[op.clave];

        function colocar() {
            if (!propia || barra.isConnected && (!op.dentro || barra.parentNode === lista)) return;
            if (op.dentro) lista.insertBefore(barra, lista.firstChild);
            else {
                var ref = op.antes || lista.closest("table") || lista;
                ref.parentNode.insertBefore(barra, ref);
            }
        }
        // las filas de empresas (sin la barra ni el renglón de aviso de una tabla: «Cargando…», «No hay…», de una sola celda ancha)
        function filas() {
            var sel = op.filas || ":scope > *";
            return [].slice.call(lista.querySelectorAll(sel)).filter(function (f) {
                return f !== barra && !(barra && barra.contains(f)) && !(f.tagName === "TR" && f.cells.length === 1 && f.cells[0].colSpan > 1);
            });
        }
        function casillasDe(fs) {
            var r = [];
            fs.forEach(function (f) { r.push.apply(r, f.querySelectorAll(op.casillas)); });
            return r;
        }
        // la del encabezado: marcada si todas las que se ven (y se pueden marcar) lo están, rayita si solo algunas
        function pintarTodas(vistas) {
            var t = op.todas;
            if (!t || t.type !== "checkbox") return;
            var cs = casillasDe(vistas).filter(function (c) { return !c.disabled; }), n = cs.filter(function (c) { return c.checked; }).length;
            var lleno = n > 0 && !!op.lleno && op.lleno();      // con tope (la DIOT: 20): llegando a él cuenta como «todas»
            t.checked = n > 0 && (n === cs.length || lleno);
            t.indeterminate = n > 0 && n < cs.length && !lleno;
        }
        var ultimo = null, html = "", vivo = true, reloj = null;
        // (menú) mientras se mide el alto con todas a la vista, lo escrito no cuenta; el campo no se toca (ni su cursor)
        var midiendo = false;
        function escrito() { return midiendo ? "" : entrada.value; }
        function aplicar() {
            if (!vivo || !lista.isConnected) return;
            colocar();
            // con lo escrito se queda a la vista aunque otro filtro del módulo deje pocas (así se puede quitar)
            var fs = filas(), total = fs.length, mostrar = total > umbral || !!normalizar(entrada.value);
            if (propia) barra.hidden = !mostrar && !(op.casillas && total);
            entrada.hidden = false;
            entrada.classList.toggle(FUERA, !mostrar);     // con 8 o menos, sin buscador (el contador de marcadas sí)
            var q = escrito();
            if (op.clave && !midiendo) recuerdo[op.clave] = q;
            var vistas = [];
            fs.forEach(function (f) {
                var si = coincide(q, (op.texto || textoDe)(f));
                if (f.classList.contains(FUERA) === si) f.classList.toggle(FUERA, !si);
                if (si) vistas.push(f);
            });
            var filtrando = !!normalizar(q) && mostrar, partes = [];
            if (op.casillas && total) {
                var n = casillasDe(fs).filter(function (c) { return c.checked; }).length;
                partes.push((n === 1 ? "1 marcada" : n + " marcadas") + " de " + total);
                if (filtrando && vistas.length) partes.push(vistas.length === 1 ? "1 encontrada" : vistas.length + " encontradas");
            }
            var h = partes.join(" · ");
            if (filtrando && !vistas.length) h += (h ? " · " : "") + 'Ninguna empresa coincide. <button type="button" class="ui-btn ui-btn--terciario ui-btn--28 fc-bus__quitar" data-bus-quitar>Quitar búsqueda</button>';
            if (h !== html) { html = h; cuenta.innerHTML = h; }
            cuenta.hidden = !h;
            pintarTodas(vistas);
            var firma = q + "|" + vistas.length + "|" + total;
            if (op.alFiltrar && firma !== ultimo) { ultimo = firma; op.alFiltrar(ctl); }
            pintarTodas(vistas);                         // por si el módulo la tocó al filtrar
        }
        function alEscribir() { clearTimeout(reloj); reloj = setTimeout(aplicar, 80); }
        function luego() { clearTimeout(reloj); reloj = setTimeout(aplicar, 0); }
        entrada.addEventListener("input", alEscribir);
        // (revisión del pase 49) Enter en el buscador no manda el formulario de alrededor: en Mi despacho › Permisos guardaba los
        // permisos y en Probar todo lanzaba la prueba (en un menú, «dentro», Enter elige la primera que coincide)
        function sinEnviar(e) { if (e.key === "Enter") e.preventDefault(); }
        entrada.addEventListener("keydown", sinEnviar);
        // si el módulo vuelve a pintar la lista, se aplica otra vez (sin tocar lo marcado); al marcar, el contador y la del encabezado
        var obs = new MutationObserver(luego);
        obs.observe(lista, { childList: true, subtree: true });
        lista.addEventListener("change", luego);
        if (op.todas) op.todas.addEventListener("change", luego);
        if (op.todas) op.todas.addEventListener("click", luego);

        /* (15-dic-2026) Menú («dentro»): el alto con el que abrió se queda mientras se busca (el dueño, 8-dic: una ventana abierta
           nunca cambia de tamaño); se mide con todas a la vista, también al cambiar el ancho o girar el teléfono con algo escrito
           (lección 2 de docs/LECCIONES_REVISION.md). Y las flechas entre las empresas que se ven (como el menú de la barra). */
        var menu = !!op.dentro && propia;
        function seVe() { return lista.isConnected && !!lista.getClientRects().length; }
        function fijar() {
            if (!menu || !vivo) return;
            lista.style.height = "";
            if (!seVe()) return;
            // con algo escrito se mide como si no lo hubiera (todas a la vista) y se vuelve a filtrar; el campo no se toca: vaciarlo y
            // volverlo a llenar le movía el cursor al final a quien escribía (revisión del 15-dic-2026)
            var q = !!normalizar(entrada.value);
            if (q) { midiendo = true; try { aplicar(); } finally { midiendo = false; } }
            lista.style.height = getComputedStyle(lista).height;
            if (q) aplicar();
        }
        function alCambiarAncho() { if (seVe()) fijar(); }
        function flechas(e) {
            if (e.key !== "ArrowDown" && e.key !== "ArrowUp" || e.target === entrada) return;     // ↓ en el buscador ya bajó a la primera
            var bs = ctl.visibles().map(botonDe).filter(Boolean), i = bs.indexOf(document.activeElement);
            if (i === -1) return;
            e.preventDefault();
            var sig = bs[i + (e.key === "ArrowDown" ? 1 : -1)];
            if (sig) sig.focus(); else if (e.key === "ArrowUp") entrada.focus();
        }
        if (menu) {
            window.addEventListener("resize", alCambiarAncho);
            lista.addEventListener("keydown", flechas);
        }
        var ctl = {
            entrada: entrada, barra: barra,
            aplicar: aplicar,
            fijar: fijar,
            filtrando: function () { return !!normalizar(escrito()) && !entrada.classList.contains(FUERA); },
            visibles: function () { return filas().filter(function (f) { return !f.classList.contains(FUERA); }); },
            limpiar: function () { entrada.value = ""; aplicar(); },
            quitar: function () {
                vivo = false; clearTimeout(reloj); obs.disconnect(); entrada.removeEventListener("input", alEscribir); entrada.removeEventListener("keydown", sinEnviar); lista.removeEventListener("change", luego);
                if (op.todas) { op.todas.removeEventListener("change", luego); op.todas.removeEventListener("click", luego); }
                if (menu) { window.removeEventListener("resize", alCambiarAncho); lista.removeEventListener("keydown", flechas); lista.style.height = ""; }
                if (propia && barra.parentNode) barra.parentNode.removeChild(barra);
                filas().forEach(function (f) { f.classList.remove(FUERA); });
                delete lista._fcBus;
            }
        };
        lista._fcBus = ctl;
        aplicar();
        if (menu && seVe()) {
            fijar();
            // el foco al buscador al abrir (en computadora: en el celular no se abre el teclado encima del menú). Si mientras cargaban
            // las empresas la persona ya estaba escribiendo en otro campo, no se lo quita (lección 64)
            var a = document.activeElement;
            var libre = !a || lista.contains(a) || !(a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName));
            if (!barra.hidden && libre && window.innerWidth > 700) try { entrada.focus({ preventScroll: true }); } catch (e) { /* sin foco */ }
        }
        return ctl;
    }

    window.FcBuscarEmpresas = { poner: poner, fuera: fuera, normalizar: normalizar, coincide: coincide, UMBRAL: UMBRAL };
})();
