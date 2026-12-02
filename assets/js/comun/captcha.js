/*
 * comun/captcha.js — La ventana del captcha del SAT, UNA para todo Fiscontable (pase 48 B, 2-dic-2026).
 *
 * Antes vivía solo en Descarga masiva (herramientas/descarga-xml): se sacó aquí, con el mismo texto, el mismo tamaño
 * (--modal-chica) y los mismos botones («Detener…» y «Continuar»), para que la constancia, la opinión y el trámite de paso
 * con contraseña enseñen el mismo captcha. Es un <dialog> (encima de otra ventana abierta, como la del trámite de paso).
 *
 *   FcCaptcha.mostrar({ imagen, sub, aviso, detener, enviar(texto) -> Promise, alDetener() })   la ventana
 *   FcCaptcha.ocultar() · FcCaptcha.abierta()
 *   FcCaptcha.vigilar(jobIds)   para lo que entra con contraseña sin navegador (backend core/captcha.py): pregunta cada 2.5 s
 *       por los captchas de ESTA persona (GET /api/captcha/pendientes; los de sus compañeros no le llegan), enseña el
 *       primero, manda el texto (POST /api/captcha/{id}) y «Detener» cancela ese trámite. Sigue mientras alguno de esos
 *       trabajos esté en proceso (o mientras haya un captcha esperando).
 */
(function () {
    "use strict";
    if (window.FcCaptcha) return;
    var API = window.Fiscontable && Fiscontable.API;
    var dlg = null, actual = null, ocupado = false;

    function q(sel) { armar(); return dlg.querySelector(sel); }

    function armar() {
        if (dlg) return;
        dlg = document.createElement("dialog");
        dlg.id = "modal-captcha";
        dlg.className = "fc-modal fc-modal--chica fc-captcha";
        dlg.setAttribute("aria-labelledby", "captcha-titulo");
        dlg.innerHTML =
            '<div class="fc-modal__cabeza"><div><h2 id="captcha-titulo">Escribe el captcha del SAT</h2>' +
            '<p id="captcha-sub">El SAT lo pide para entrar con la contraseña.</p></div></div>' +
            '<div class="fc-modal__cuerpo">' +
            '<img id="captcha-img" class="fc-captcha__img" alt="Captcha del SAT">' +
            '<input type="text" id="captcha-texto" class="campo__control fc-captcha__texto" autocomplete="off" spellcheck="false" ' +
            'maxlength="12" placeholder="Lo que dice la imagen" aria-label="Texto de la imagen">' +
            '<p id="captcha-error" class="fc-captcha__error" role="alert" hidden></p></div>' +
            '<div class="fc-modal__pie">' +
            '<button type="button" id="captcha-detener" class="fc-btn fc-btn--discreto">Detener</button>' +
            '<button type="button" id="captcha-enviar" class="fc-btn fc-btn--principal">Continuar</button></div>';
        document.body.appendChild(dlg);
        // Esc no la cierra (volvería a salir en la siguiente vuelta): se escribe o se detiene, como antes
        dlg.addEventListener("cancel", function (e) { e.preventDefault(); });
        dlg.querySelector("#captcha-enviar").addEventListener("click", enviar);
        dlg.querySelector("#captcha-texto").addEventListener("keydown", function (e) {
            if (e.key === "Enter") { e.preventDefault(); enviar(); }
        });
        dlg.querySelector("#captcha-detener").addEventListener("click", async function () {
            var a = actual;
            ocultar();
            if (a && a.alDetener) { try { await a.alDetener(); } catch (e) { /* lo dice la pantalla que la abrió */ } }
        });
    }

    function error(texto) {
        var p = q("#captcha-error");
        p.textContent = texto || "";
        p.hidden = !texto;
    }

    function mostrar(o) {
        armar();
        actual = o || {};
        q("#captcha-img").src = actual.imagen || "";
        q("#captcha-texto").value = "";
        q("#captcha-sub").textContent = actual.sub || "El SAT lo pide para entrar con la contraseña.";
        q("#captcha-detener").textContent = actual.detener || "Detener";
        error(actual.aviso || "");
        if (!dlg.open) {
            if (dlg.showModal) dlg.showModal(); else dlg.setAttribute("open", "");
        }
        q("#captcha-texto").focus();
    }

    function ocultar() {
        actual = null;
        if (dlg && dlg.open) dlg.close();
    }

    function abierta() { return !!(dlg && dlg.open); }

    async function enviar() {
        if (!actual || ocupado) return;
        var texto = q("#captcha-texto").value.trim();
        if (!texto) { q("#captcha-texto").focus(); return; }
        var b = q("#captcha-enviar"), a = actual;
        ocupado = true; b.disabled = true;
        try {
            await a.enviar(texto);
            if (actual === a) ocultar();
        } catch (e) {
            error((e && e.message) || "No se pudo mandar. Intenta otra vez.");
        } finally {
            ocupado = false; b.disabled = false;
        }
    }

    /* ---------------------------------------------- lo que entra con contraseña sin navegador */
    var V = { jobs: {}, reloj: null, vuelta: 0, mostrado: null, enviados: {} };

    async function pedir(ruta, opciones) {
        var r = await fetch(API + ruta, Object.assign({ credentials: "include" }, opciones || {}));
        if (!r.ok) throw new Error(await Fiscontable.leerError(r));
        return r.json();
    }

    async function revisarTrabajos() {
        var ids = Object.keys(V.jobs);
        await Promise.all(ids.map(async function (id) {
            try {
                var t = await pedir("/api/trabajos/" + encodeURIComponent(id));
                if (t.estado !== "procesando") delete V.jobs[id];
            } catch (e) { delete V.jobs[id]; }
        }));
    }

    async function vuelta() {
        V.vuelta++;
        var lista = [];
        try { lista = (await pedir("/api/captcha/pendientes")).captchas || []; } catch (e) { lista = []; }
        var c = lista.find(function (x) { return !V.enviados[x.id]; });
        if (c && (!V.mostrado || V.mostrado !== c.id || !abierta())) {
            V.mostrado = c.id;
            mostrar({
                imagen: c.imagen, aviso: c.aviso,
                sub: "El SAT lo pide para entrar con la contraseña de " + c.rfc + (c.que ? " (" + c.que + ")." : "."),
                detener: "Detener el trámite",
                enviar: async function (texto) {
                    await pedir("/api/captcha/" + encodeURIComponent(c.id), {
                        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ texto: texto })
                    });
                    V.enviados[c.id] = 1;
                },
                alDetener: async function () {
                    V.enviados[c.id] = 1;
                    if (c.ref) await pedir("/api/trabajos/" + encodeURIComponent(c.ref) + "/cancelar", { method: "POST" });
                    document.dispatchEvent(new CustomEvent("fc-captcha-detenido", { detail: { ref: c.ref, rfc: c.rfc } }));
                }
            });
        } else if (!c && V.mostrado && abierta() && actual && actual.enviar) {
            ocultar();                 // ese captcha ya no espera (se acabó el tiempo o lo detuvieron en otra pestaña)
            V.mostrado = null;
        }
        if (V.vuelta % 4 === 0) await revisarTrabajos();
        if (!Object.keys(V.jobs).length && !lista.length) { clearInterval(V.reloj); V.reloj = null; }
    }

    function vigilar(jobIds) {
        (jobIds || []).forEach(function (id) { if (id) V.jobs[id] = 1; });
        if (V.reloj) return;
        V.reloj = setInterval(function () { if (!V.ocupado) { V.ocupado = true; vuelta().finally(function () { V.ocupado = false; }); } }, 2500);
        V.ocupado = true;
        vuelta().finally(function () { V.ocupado = false; });
    }

    window.FcCaptcha = { mostrar: mostrar, ocultar: ocultar, abierta: abierta, vigilar: vigilar };
})();
