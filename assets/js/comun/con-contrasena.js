/*
 * comun/con-contrasena.js — «Con contraseña» del SAT (CIEC) para el Buzón, Declaraciones, Visores y la DIOT (pase 48 D,
 * 2-dic-2026). La misma idea que «Con contraseña» de Constancia y Opinión (modulo-sat.js, parte B), en una ventana chica
 * común (fc-modal--chica), para no repetirla en cada pantalla. Sin estilos propios: fc-modal, campo, ficha__nota,
 * fc-enlace-chico y el renglón de error de la ventana del captcha (revisión del 2-dic); solo .fc-ciec-respaldo es nuevo:
 *
 *   FcConContrasena.abrir({ rfc, nombre, que, nota, guardada, enviar(ciec) -> Promise<[job_id]> , alEmpezar(jobs) })
 *       Pide la contraseña (o, desde el 14-dic-2026, con la guardada de la empresa arranca SIN esta ventana: directo al
 *       captcha), manda el trámite con enviar() y vigila sus captchas
 *       (assets/js/comun/captcha.js: la MISMA ventana del captcha). La contraseña escrita no se queda en la pantalla.
 *   FcConContrasena.respaldo(caja, { rfc, tramite, texto, abrir }) -> Promise
 *       CIEC de respaldo: si la e.firma de la empresa falla (no está, vencida, revocada o el SAT la rechazó: lo dice el
 *       backend en /api/ciec/respaldo), pone en `caja` el aviso y el botón «Usar contraseña», que llama a abrir(). Nunca
 *       lanza nada solo. 3-dic-2026 (pase 48 I): abrir() cambia el selector «Contraseña | e.firma» de la pantalla
 *       (assets/js/comun/acceso-sat.js) a Contraseña y abre lo mismo que abriría el botón principal con Contraseña.
 *
 * Con contraseña: una empresa a la vez, una persona escribiendo el captcha; nunca en la madrugada. Solo consulta.
 *
 * 3-dic-2026 (pase 48 M2, notas del dueño al probar: «no queda claro si se guarda»):
 *   · «Guardarla para esta empresa» (apagada de fábrica) junto a la contraseña escrita, como «Guardarla para este cliente» de
 *     Descarga masiva: se aparta en el servidor antes de mandar el trámite (POST /api/clientes/{rfc}/ciec-al-entrar, con la
 *     autorización del titular si falta: FcAutorizacion.pedir) y se guarda cifrada SOLO si el SAT la acepta
 *     (core/ciec_guardada). Sin permiso para guardar (la demo, «Ver como»), la casilla no sale.
 *   · Si el SAT rechazó la contraseña guardada (GET /api/clientes/{rfc}/ciec-estado), aviso corto y se pide escribirla; la
 *     guardada solo va si la persona lo confirma con «Usar la guardada».
 *   FcConContrasena.estado(rfc), .apartar({ rfc, nombre, ciec }), .usarGuardada(rfc): lo mismo para la ficha de Constancia y
 *   Opinión (modulo-sat.js), que tiene su propio formulario.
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
            '<p class="fc-ciec-respaldo" id="ciec-rechazada" role="status" hidden><span class="fc-ciec-respaldo__texto" id="ciec-rechazada-texto"></span>' +
            '<button type="button" class="fc-enlace-chico" id="ciec-usar-guardada">Usar la guardada</button></p>' +
            '<p class="ficha__nota" id="ciec-guardada">Se usa la contraseña guardada de esta empresa. ' +
            '<button type="button" class="fc-enlace-chico" id="ciec-otra">Escribir otra</button></p>' +
            '<label class="campo" id="ciec-campo"><span class="campo__etiqueta">Contraseña del SAT (CIEC)</span>' +
            '<input type="password" id="ciec-valor" class="campo__control" autocomplete="new-password"></label>' +
            '<label class="marca" id="ciec-guardar-caja" hidden><input type="checkbox" id="ciec-guardar"> Guardarla para esta empresa</label>' +
            '<p class="fc-captcha__error" id="ciec-error" role="alert" hidden></p></div>' +
            '<div class="fc-modal__pie">' +
            '<button type="button" class="fc-btn fc-btn--discreto" data-x>Cancelar</button>' +
            '<button type="button" class="fc-btn fc-btn--principal" id="ciec-entrar">Entrar con contraseña</button></div>';
        document.body.appendChild(dlg);
        dlg.querySelectorAll("[data-x]").forEach(function (b) { b.addEventListener("click", cerrar); });
        q("#ciec-otra").addEventListener("click", function () { escribir(true); q("#ciec-valor").focus(); });
        q("#ciec-usar-guardada").addEventListener("click", usarLaGuardada);
        q("#ciec-entrar").addEventListener("click", entrar);
        q("#ciec-valor").addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); entrar(); } });
    }

    function error(t) { var p = q("#ciec-error"); p.textContent = t || ""; p.hidden = !t; }

    // (M2) escribir = el campo a la vista (y la casilla, si se puede guardar); si no, «se usa la guardada»
    function escribir(si) {
        q("#ciec-guardada").hidden = si || !actual || !actual.guardada || !!actual.rechazada;
        q("#ciec-campo").hidden = !si;
        q("#ciec-guardar-caja").hidden = !si || !(actual && actual.puedeGuardar);
        if (!si) q("#ciec-guardar").checked = false;
    }

    function cerrar() {
        if (dlg) { q("#ciec-valor").value = ""; q("#ciec-guardar").checked = false; if (dlg.open) dlg.close(); }
        actual = null;
    }

    /* ---------------------------------------------- (M2) lo de la contraseña guardada de la empresa */
    async function estado(rfc) {
        try {
            var r = await fetch(API + "/api/clientes/" + encodeURIComponent(rfc) + "/ciec-estado", { credentials: "include" });
            return r.ok ? await r.json() : null;
        } catch (e) { return null; }
    }

    // Aparta la contraseña escrita para guardarla si el SAT la acepta. Sin la autorización del titular (428) la pide una vez.
    async function apartar(o) {
        var ruta = API + "/api/clientes/" + encodeURIComponent(o.rfc) + "/ciec-al-entrar";
        for (var vuelta = 0; vuelta < 2; vuelta++) {
            var r = await fetch(ruta, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ ciec: o.ciec }) });
            if (r.ok) return true;
            if (r.status === 428 && vuelta === 0 && window.FcAutorizacion) {
                if (await FcAutorizacion.pedir({ rfc: o.rfc, nombre: o.nombre, origen: "contraseña del SAT (trámite)" })) continue;
                throw new Error("Sin esa confirmación no se guarda. Quita «Guardarla para esta empresa» para seguir sin guardarla.");
            }
            throw new Error(await Fiscontable.leerError(r));
        }
        return false;
    }

    async function usarGuardada(rfc) {
        var r = await fetch(API + "/api/clientes/" + encodeURIComponent(rfc) + "/ciec-rechazo", { method: "DELETE", credentials: "include" });
        if (!r.ok) throw new Error(await Fiscontable.leerError(r));
        return true;
    }

    async function usarLaGuardada() {
        if (!actual) return;
        var a = actual;
        error("");
        try { await usarGuardada(a.rfc); } catch (e) { error(e.message || "No se pudo."); return; }
        if (actual !== a) return;
        a.rechazada = false;
        q("#ciec-rechazada").hidden = true;
        escribir(false);
        q("#ciec-valor").value = "";
        q("#ciec-entrar").focus();
    }

    async function revisarGuardada(a) {
        var e = await estado(a.rfc);
        if (!e || actual !== a) return;
        a.puedeGuardar = !!e.puede_guardar;
        if (e.guardada) a.guardada = true;
        if (e.rechazada) {
            a.rechazada = e.rechazada;
            q("#ciec-rechazada-texto").textContent = e.aviso;
            q("#ciec-rechazada").hidden = false;
            escribir(true);
            q("#ciec-valor").focus();
        } else {
            escribir(!q("#ciec-campo").hidden);
        }
    }

    /* 14-dic-2026 (el dueño: «la ventana, solo si no tengo contraseña; de ahí me debe salir directo el captcha»): con la
       contraseña guardada de la empresa (y sin marca de rechazo del SAT) no se enseña esta ventana: se manda el trámite con
       la guardada y sale directo el captcha. «Usar otra contraseña» queda en la ventana del captcha (captcha.js), que detiene
       ese intento y abre esta ventana para escribirla. Sin guardada, con rechazo, si no se pudo saber o si el trámite no
       arrancó: esta ventana, como antes (con el motivo). */
    var arrancando = false, directos = {};

    function abrir(o) {
        o = o || {};
        if (o.guardada && o.rfc && !o.escribir) { directo(o); return; }
        ventana(o);
    }

    async function directo(o) {
        if (arrancando) return;                          // doble clic: ya va uno
        arrancando = true;
        try {
            var e = await estado(o.rfc);
            if (!e || !e.guardada || e.rechazada) { ventana(o); return; }
            var jobs;
            try { jobs = (await o.enviar(null)) || []; }
            catch (err) { ventana(o); error((err && err.message) || "No se pudo empezar."); return; }
            jobs.forEach(function (j) { if (j) directos[j] = o; });
            if (window.FcCaptcha && jobs.length) FcCaptcha.vigilar(jobs);
            if (o.alEmpezar) o.alEmpezar(jobs);
        } finally {
            arrancando = false;
        }
    }

    // Para captcha.js: ¿este trámite arrancó solo con la guardada? (entonces ofrece «Usar otra contraseña»)
    function fueDirecto(jobId) { return !!(jobId && directos[jobId]); }

    // (revisión del 14-dic) Los trabajos que arrancó el MISMO clic (Declaraciones con la DIOT arranca dos): «Usar otra
    // contraseña» los detiene todos, para que el segundo no siga con la guardada ni saque su captcha encima de la ventana
    function hermanos(jobId) {
        var o = directos[jobId];
        return o ? Object.keys(directos).filter(function (j) { return directos[j] === o; }) : [];
    }

    // captcha.js ya intentó detener esos trabajos: la ventana, con el campo para escribir otra (y el aviso si no se pudo)
    function escribirOtra(jobId, aviso) {
        var o = directos[jobId];
        if (!o) return;
        hermanos(jobId).forEach(function (j) { delete directos[j]; });
        ventana(Object.assign({}, o, { escribir: true }));
        if (aviso) error(aviso);
    }

    function ventana(o) {
        armar();
        actual = o || {};
        q("#ciec-sub").textContent = (actual.nombre || actual.rfc || "") + (actual.que ? " · " + actual.que : "");
        q("#ciec-nota").textContent = actual.nota || "El SAT pide un captcha. Solo consulta.";
        q("#ciec-rechazada").hidden = true;
        escribir(!actual.guardada || !!actual.escribir);
        q("#ciec-valor").value = "";
        q("#ciec-entrar").disabled = false;
        q("#ciec-entrar").textContent = "Entrar con contraseña";
        error("");
        if (!dlg.open) { if (dlg.showModal) dlg.showModal(); else dlg.setAttribute("open", ""); }
        (actual.guardada && !actual.escribir ? q("#ciec-entrar") : q("#ciec-valor")).focus();
        if (actual.rfc) revisarGuardada(actual);          // (M2) ¿se puede guardar? ¿el SAT rechazó la guardada?
    }

    async function entrar() {
        if (!actual) return;
        var escrita = q("#ciec-campo").hidden ? "" : q("#ciec-valor").value;
        var conGuardada = q("#ciec-campo").hidden && actual.guardada && !actual.rechazada;
        if (!escrita && !conGuardada) { error("Escribe la contraseña del SAT (CIEC) de esta empresa."); q("#ciec-valor").focus(); return; }
        var b = q("#ciec-entrar"), a = actual;
        var guardar = !!escrita && !q("#ciec-guardar-caja").hidden && q("#ciec-guardar").checked;
        b.disabled = true; b.textContent = "Arrancando…"; error("");
        try {
            if (guardar) await apartar({ rfc: a.rfc, nombre: a.nombre, ciec: escrita });     // (M2) se guarda si el SAT la acepta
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

    window.FcConContrasena = { abrir: abrir, cerrar: cerrar, respaldo: respaldo, pedir: pedir, estado: estado, apartar: apartar,
                               usarGuardada: usarGuardada, fueDirecto: fueDirecto, hermanos: hermanos, escribirOtra: escribirOtra };
})();
