/**
 * sitio.js — Lo poco que se mueve en las páginas públicas (portada, legales, ayuda): el menú en el celular, la raya de
 * la barra al bajar y la entrada suave de las secciones. Sin esto la página se lee completa igual.
 */
(function () {
    "use strict";
    var barra = document.getElementById("st-barra"), boton = document.getElementById("st-menu"), nav = document.getElementById("st-nav");
    function menu(abierto) {
        if (!nav || !boton) return;
        nav.classList.toggle("abierto", abierto);
        boton.setAttribute("aria-expanded", abierto ? "true" : "false");
    }
    if (boton && nav) {
        boton.addEventListener("click", function () { menu(!nav.classList.contains("abierto")); });
        nav.addEventListener("click", function (e) { if (e.target.closest("a")) menu(false); });
        document.addEventListener("keydown", function (e) { if (e.key === "Escape" && nav.classList.contains("abierto")) { menu(false); boton.focus(); } });
    }
    // Con la sesión abierta, «Iniciar sesión» pasa a «Ir a mi tablero» (la página se queda como está). 18-dic-2026: con la sesión
    // BLOQUEADA por inactividad se queda «Iniciar sesión» (antes decía «Ir a mi tablero» como si nada; el servidor ya no deja
    // entrar sin PIN o sin volver a iniciar sesión, y la pantalla de entrada lo dice).
    (function () {
        try { if (localStorage.getItem("fc-ya-entro") !== "1") return; } catch (e) { return; }
        // El servidor según el dominio de la página (21-nov-2026: la misma regla general de nucleo.js, sin nombres escritos):
        // en X o www.X → api.X · en pruebas.X → api-pruebas.X · en localhost, *.github.io o cualquier otro caso → api.fiscontable.app
        var m = /^(?:(www|pruebas)\.)?([a-z0-9-]+\.[a-z][a-z0-9-]*)$/.exec(String(location.hostname || "").toLowerCase());
        var api = (!m || /^(github\.io|pages\.dev|workers\.dev)$/.test(m[2])) ? "https://api.fiscontable.app"
            : "https://" + (m[1] === "pruebas" ? "api-pruebas." : "api.") + m[2];
        // Mirar si hay sesión no cuenta como actividad: se dice hace cuánto no tocan la web (como nucleo.js, X-Fc-Quieto)
        var t = 0; try { t = +localStorage.getItem("fc-actividad") || 0; } catch (e) { /* nada */ }
        var quieto = t ? Math.floor((Date.now() - t) / 1000) : 86400;      // sin marca no se sabe: tampoco cuenta (mirar la portada no es trabajar)
        fetch(api + "/api/mi-perfil", { credentials: "include", cache: "no-store", headers: quieto >= 45 ? { "X-Fc-Quieto": String(quieto) } : {} }).then(function (r) {
            if (r.status === 401) { try { localStorage.removeItem("fc-ya-entro"); } catch (e) { /* nada */ } }
            if (!r.ok) return null;
            return r.json().then(function (p) {
                if (!p || p.pantalla_bloqueada) return;
                document.querySelectorAll("[data-entrar]").forEach(function (a) { a.href = "/inicio/"; a.textContent = a.getAttribute("data-entrar"); });
            }, function () { /* respuesta rara: se queda «Iniciar sesión» */ });
        }, function () { /* sin conexión: se queda «Iniciar sesión» */ });
    })();
    if (barra) {
        var raya = function () { barra.classList.toggle("baja", window.scrollY > 8); };
        raya();
        window.addEventListener("scroll", raya, { passive: true });
    }
    // Entrada suave: solo se esconde lo que todavía no se ve, y solo si el navegador puede avisar cuando aparezca
    if ("IntersectionObserver" in window && window.matchMedia("(prefers-reduced-motion: no-preference)").matches) {
        var alto = window.innerHeight, piezas = document.querySelectorAll(".st-titulo, .st-modulo, .st-foco, .st-seguro, .st-pasos li, .st-registro__dentro, .st-dudas__lista details");
        var ojo = new IntersectionObserver(function (vistas) {
            vistas.forEach(function (v) { if (v.isIntersecting) { v.target.classList.add("visto"); ojo.unobserve(v.target); } });
        }, { rootMargin: "0px 0px -8% 0px" });
        piezas.forEach(function (p) {
            if (p.getBoundingClientRect().top < alto) return;
            p.classList.add("st-rev"); ojo.observe(p);
        });
    }
})();
