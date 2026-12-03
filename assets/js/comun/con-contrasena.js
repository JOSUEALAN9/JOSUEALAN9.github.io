/*
 * comun/con-contrasena.js — «Con contraseña» del SAT (CIEC) para el Buzón, Declaraciones, Visores y la DIOT (pase 48 D,
 * 2-dic-2026). La misma idea que «Con contraseña» de Constancia y Opinión (modulo-sat.js, parte B), en una ventana chica
 * común (fc-modal--chica), para no repetirla en cada pantalla. Sin estilos propios: fc-modal, campo, ficha__nota,
 * fc-enlace-chico y el renglón de error de la ventana del captcha (revisión del 2-dic); solo .fc-ciec-respaldo es nuevo:
 *
 *   FcConContrasena.abrir({ rfc, nombre, que, nota, guardada, enviar(ciec) -> Promise<[job_id]> , alEmpezar(jobs) })
 *       Pide la contraseña (o usa la guardada de la empresa), manda el trámite con enviar() y vigila sus captchas
 *       (assets/js/comun/captcha.js: la MISMA ventana del captcha). La contraseña escrita no se queda en la pantalla.
 *   FcConContrasena.respaldo(caja, { rfc, tramite, texto, abrir }) -> Promise
 *       CIEC de respaldo: si la e.firma de la empresa falla (no está, vencida, revocada o el SAT la rechazó: lo dice el
 *       backend en /api/ciec/respaldo), pone en `caja` el aviso y el botón «Usar contraseña», que llama a abrir(). Nunca
 *       lanza nada solo. 3-dic-2026 (pase 48 I): abrir() cambia el selector «Contraseña | e.firma» de la pantalla
 *       (assets/js/comun/acceso-sat.js) a Contraseña y abre lo mismo que abriría el botón principal con Contraseña.
 *
 * Con contraseña: una empresa a la vez, una persona escribiendo el captcha; nunca en la madrugada. Solo consulta.
 */
(function () {
    "use strict";
    if (window.FcConContrasena) return;
    var API = window.Fiscontable && Fiscontable.API;
    var dlg = null, actual = null;

    function esc(t) { var d = document.createElement("div"); d.textContent = t == null ? "" : String(t); return d.innerHTML; }
    function q(sel) { return dlg.querySelector(sel); }

    function armar() {
        if (dlg) return;
        dlg = document.createElement("dialog");
        dlg.id = "modal-con-contrasena";
        dlg.className = "fc-modal fc-modal--chica fc-ciec";
        dlg.setAttribute("aria-labelledby", "ciec-titulo");
        dlg.innerHTML =
            '<div class="fc-modal__cabeza"><div><h2 id="ciec-titulo">Con la contraseña del SAT</h2><p id="ciec-sub"></p></div>' +
            '<button type="button" class="fc-modal__cerrar" data-x aria-label="Cerrar">✕</button></div>' +
            '<div class="fc-modal__cuerpo">' +
            '<p class="ficha__nota" id="ciec-nota"></p>' +
            '<p class="ficha__nota" id="ciec-guardada">Se usa la contraseña guardada de esta empresa. ' +
            '<button type="button" class="fc-enlace-chico" id="ciec-otra">Escribir otra</button></p>' +
            '<label class="campo" id="ciec-campo"><span class="campo__etiqueta">Contraseña del SAT (CIEC)</span>' +
            '<input type="password" id="ciec-valor" class="campo__control" autocomplete="new-password"></label>' +
            '<p class="fc-captcha__error" id="ciec-error" role="alert" hidden></p></div>' +
            '<div class="fc-modal__pie">' +
            '<button type="button" class="fc-btn fc-btn--discreto" data-x>Cancelar</button>' +
            '<button type="button" class="fc-btn fc-btn--principal" id="ciec-entrar">Entrar con contraseña</button></div>';
        document.body.appendChild(dlg);
        dlg.querySelectorAll("[data-x]").forEach(function (b) { b.addEventListener("click", cerrar); });
        q("#ciec-otra").addEventListener("click", function () { q("#ciec-guardada").hidden = true; q("#ciec-campo").hidden = false; q("#ciec-valor").focus(); });
        q("#ciec-entrar").addEventListener("click", entrar);
        q("#ciec-valor").addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); entrar(); } });
    }

    function error(t) { var p = q("#ciec-error"); p.textContent = t || ""; p.hidden = !t; }

    function cerrar() {
        if (dlg) { q("#ciec-valor").value = ""; if (dlg.open) dlg.close(); }
        actual = null;
    }

    function abrir(o) {
        armar();
        actual = o || {};
        q("#ciec-sub").textContent = (actual.nombre || actual.rfc || "") + (actual.que ? " · " + actual.que : "");
        q("#ciec-nota").textContent = actual.nota ||
            "El SAT pide un captcha. Solo consulta; la contraseña escrita no se guarda.";
        q("#ciec-guardada").hidden = !actual.guardada;
        q("#ciec-campo").hidden = !!actual.guardada;
        q("#ciec-valor").value = "";
        q("#ciec-entrar").disabled = false;
        q("#ciec-entrar").textContent = "Entrar con contraseña";
        error("");
        if (!dlg.open) { if (dlg.showModal) dlg.showModal(); else dlg.setAttribute("open", ""); }
        (actual.guardada ? q("#ciec-entrar") : q("#ciec-valor")).focus();
    }

    async function entrar() {
        if (!actual) return;
        var escrita = q("#ciec-campo").hidden ? "" : q("#ciec-valor").value;
        if (!escrita && !actual.guardada) { error("Escribe la contraseña del SAT (CIEC) de esta empresa."); q("#ciec-valor").focus(); return; }
        var b = q("#ciec-entrar"), a = actual;
        b.disabled = true; b.textContent = "Arrancando…"; error("");
        try {
            var jobs = await a.enviar(escrita || null);
            q("#ciec-valor").value = "";                    // la contraseña no se queda en la pantalla
            cerrar();
            if (window.FcCaptcha && jobs && jobs.length) FcCaptcha.vigilar(jobs);
            if (a.alEmpezar) a.alEmpezar(jobs || []);
        } catch (e) {
            error((e && e.message) || "No se pudo empezar.");
            b.disabled = false; b.textContent = "Entrar con contraseña";
        }
    }

    /* ---------------------------------------------- CIEC de respaldo cuando la e.firma falla */
    async function respaldo(caja, o) {
        if (!caja) return null;
        caja.innerHTML = ""; caja.hidden = true;
        if (!o || !o.rfc) return null;
        var r;
        try {
            var resp = await fetch(API + "/api/ciec/respaldo?rfc=" + encodeURIComponent(o.rfc) + "&tramite=" + encodeURIComponent(o.tramite || "") +
                "&texto=" + encodeURIComponent((o.texto || "").slice(0, 400)), { credentials: "include" });
            if (!resp.ok) return null;
            r = await resp.json();
        } catch (e) { return null; }
        if (!r.ofrecer) return r;
        caja.innerHTML = '<span class="fc-ciec-respaldo__texto">' + esc(r.aviso) + "</span>" +
            '<button type="button" class="fc-btn">Usar contraseña</button>';      // 3-dic-2026 (pase 48 I): cambia el selector
        caja.hidden = false;
        caja.querySelector("button").addEventListener("click", function () { if (o.abrir) o.abrir(r); });
        return r;
    }

    async function pedir(ruta, cuerpo) {
        var r = await fetch(API + ruta, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
        if (!r.ok) throw new Error(await Fiscontable.leerError(r));
        return r.json();
    }

    window.FcConContrasena = { abrir: abrir, cerrar: cerrar, respaldo: respaldo, pedir: pedir };
})();
