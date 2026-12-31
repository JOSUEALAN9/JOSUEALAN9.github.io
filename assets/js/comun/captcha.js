/*
 * comun/captcha.js — La ventana del captcha del SAT, UNA para todo Fiscontable (pase 48 B, 2-dic-2026).
 *
 * Antes vivía solo en Descarga masiva (herramientas/descarga-xml): se sacó aquí, con el mismo texto, el mismo tamaño
 * (--modal-chica) y los mismos botones («Detener…» y «Continuar»), para que la constancia, la opinión y el trámite de paso
 * con contraseña enseñen el mismo captcha. Es un <dialog> (encima de otra ventana abierta, como la del trámite de paso).
 *
 *   FcCaptcha.mostrar({ imagen, sub, aviso, detener, enviar(texto) -> Promise, alDetener(), otro() -> Promise })   la ventana
 *   FcCaptcha.ocultar() · FcCaptcha.abierta() · FcCaptcha.esperandoOtro()
 *   3-dic-2026 (pase 48 L): «Otro captcha» (solo si se da otro()): pide una imagen nueva sin mandar nada al SAT (no cuenta
 *       como intento). La ventana se queda abierta hasta que llega la nueva (esperandoOtro(): quien la abrió no la cierra
 *       mientras tanto). El servidor dice hasta cuándo se puede (su tope por entrada).
 *   FcCaptcha.vigilar(jobIds)   para lo que entra con contraseña sin navegador (backend core/captcha.py): pregunta cada 2.5 s
 *       por los captchas de ESTA persona (GET /api/captcha/pendientes; los de sus compañeros no le llegan), enseña el
 *       primero, manda el texto (POST /api/captcha/{id}) y «Detener» cancela ese trámite. Sigue mientras alguno de esos
 *       trabajos esté en proceso (o mientras haya un captcha esperando).
 */
(function () {
    "use strict";
    if (window.FcCaptcha) return;
    var API = window.Fiscontable && Fiscontable.API;
    var dlg = null, actual = null, ocupado = false, otroDesde = 0;
    var ESPERA_OTRO = 30000;           // lo más que la ventana espera abierta la imagen nueva de «Otro captcha»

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
            // (pase 48 L) junto a la imagen, como enlace chico (el mismo renglón «ficha__nota» + «fc-enlace-chico» de con-contrasena.js)
            '<p class="ficha__nota" id="captcha-otro-linea" hidden><button type="button" id="captcha-otro" class="fc-enlace-chico" ' +
            'title="Trae otra imagen; no cuenta como intento">Otro captcha</button></p>' +
            // 14-dic-2026: con la contraseña guardada ya no sale la ventana de la contraseña; para escribir otra, desde aquí
            '<p class="ficha__nota" id="captcha-otra-ciec-linea" hidden><button type="button" id="captcha-otra-ciec" class="fc-enlace-chico" ' +
            'title="Detiene este intento y te deja escribir otra contraseña del SAT">Usar otra contraseña</button></p>' +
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
        dlg.querySelector("#captcha-otro").addEventListener("click", pedirOtro);
        dlg.querySelector("#captcha-otra-ciec").addEventListener("click", async function () {
            var a = actual;
            if (!a || typeof a.otraContrasena !== "function" || ocupado) return;
            ocultar();
            try { await a.otraContrasena(); } catch (e) { /* lo dice la pantalla que la abrió */ }
        });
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
        var b = q("#captcha-otro");
        q("#captcha-otro-linea").hidden = typeof actual.otro !== "function";
        q("#captcha-otra-ciec-linea").hidden = typeof actual.otraContrasena !== "function";
        b.disabled = false;
        b.textContent = "Otro captcha";
        q("#captcha-enviar").disabled = false;
        otroDesde = 0;
        error(actual.aviso || "");
        if (!dlg.open) {
            if (dlg.showModal) dlg.showModal(); else dlg.setAttribute("open", "");
        }
        q("#captcha-texto").focus();
    }

    function ocultar() {
        actual = null;
        otroDesde = 0;
        if (dlg && dlg.open) dlg.close();
    }

    function abierta() { return !!(dlg && dlg.open); }

    function esperandoOtro() { return !!otroDesde && abierta() && Date.now() - otroDesde < ESPERA_OTRO; }

    async function pedirOtro() {
        if (!actual || typeof actual.otro !== "function" || ocupado) return;
        var a = actual, b = q("#captcha-otro"), continuar = q("#captcha-enviar");
        ocupado = true; b.disabled = true; continuar.disabled = true;
        b.textContent = "Trayendo otro…";
        try {
            await a.otro();
            if (actual === a) { otroDesde = Date.now(); error(""); }
        } catch (e) {
            if (actual === a) {
                q("#captcha-otro-linea").hidden = true; continuar.disabled = false;
                error((e && e.message) || "No se pudo pedir otro. Escribe este.");
            }
        } finally {
            ocupado = false;
            q("#captcha-texto").focus();
        }
    }

    async function enviar() {
        if (!actual || ocupado || otroDesde) return;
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
                },
                // 14-dic-2026: si el trámite arrancó solo con la contraseña guardada, «Usar otra contraseña» lo detiene (como
                // «Detener») y abre la ventana para escribirla
                otraContrasena: window.FcConContrasena && FcConContrasena.fueDirecto && FcConContrasena.fueDirecto(c.ref) ? async function () {
                    V.enviados[c.id] = 1;
                    // (revisión del 14-dic) se detienen todos los del mismo clic; si alguno no se pudo detener, la ventana
                    // se abre igual, con el aviso (antes el error se perdía y la persona se quedaba sin nada en pantalla)
                    var refs = FcConContrasena.hermanos ? FcConContrasena.hermanos(c.ref) : [c.ref], fallo = "";
                    await Promise.all(refs.map(async function (ref) {
                        try {
                            await pedir("/api/trabajos/" + encodeURIComponent(ref) + "/cancelar", { method: "POST" });
                            delete V.jobs[ref];
                            document.dispatchEvent(new CustomEvent("fc-captcha-detenido", { detail: { ref: ref, rfc: c.rfc } }));
                        } catch (e) {
                            // (segunda revisión del 14-dic) si ese trabajo ya había terminado (el servidor contesta «Este trabajo
                            // ya terminó.»), no queda nada vivo con la guardada: no es una falla y no se avisa
                            var vivo = true;
                            try { vivo = (await pedir("/api/trabajos/" + encodeURIComponent(ref))).estado === "procesando"; } catch (e2) { vivo = true; }
                            if (!vivo) { delete V.jobs[ref]; return; }
                            fallo = "No se pudo detener el intento con la contraseña guardada (" + ((e && e.message) || "sin respuesta") + "). Si vuelve a salir su captcha, usa «Detener el trámite».";
                        }
                    }));
                    FcConContrasena.escribirOtra(c.ref, fallo);
                } : null,
                // 3-dic-2026 (pase 48 L): la imagen nueva llega como otro captcha (otro id) en la siguiente vuelta
                otro: c.otro ? async function () {
                    await pedir("/api/captcha/" + encodeURIComponent(c.id) + "/otro", { method: "POST" });
                    V.enviados[c.id] = 1;
                    setTimeout(function () { if (!V.ocupado) { V.ocupado = true; vuelta().finally(function () { V.ocupado = false; }); } }, 900);
                } : null
            });
        } else if (!c && V.mostrado && abierta() && actual && actual.enviar && !esperandoOtro()) {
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

    window.FcCaptcha = { mostrar: mostrar, ocultar: ocultar, abierta: abierta, vigilar: vigilar, esperandoOtro: esperandoOtro };
})();
