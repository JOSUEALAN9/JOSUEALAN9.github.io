/* Antes iba en línea en la página (17-nov-2026: las páginas ya no llevan código en línea). */
FCProgramacion.linea({ modulo: "declaraciones", contenedor: document.getElementById("linea-programa") });
Fiscontable.Programar.montar({ modulo: "declaraciones", contenedor: "programar-madrugada" });

/* 4-dic-2026 (pase 48 U, el dueño: «hay que activar esa automatización… con su respectivo selector para activar»): junto a lo
   programado de Declaraciones, por empresa (la de la barra), el interruptor «Acuses de la DIOT»: de madrugada se bajan los
   acuses de la DIOT que falten (solo consulta; diot_ceros.programar_de_fuera). De fábrica prendido, como hasta hoy. Va con lo
   programado: sin la regla de Declaraciones activa sale apagado y sin poder moverse. */
(function () {
    "use strict";
    var caja = document.getElementById("acuses-diot");
    if (!caja) return;
    var esc = Fiscontable.escapar, rfc = "";
    async function pintar() {
        var e = null, d = null;
        try { e = await Fiscontable.empresaActiva(); } catch (x) { e = null; }
        var mio = rfc = e && e.rfc ? e.rfc : "";
        if (!rfc) { caja.innerHTML = ""; return; }
        try {
            var r = await fetch(Fiscontable.API + "/api/programacion/declaraciones?rfc=" + encodeURIComponent(rfc), { credentials: "include" });
            if (!r.ok) throw new Error(await Fiscontable.leerError(r));
            d = await r.json();
        } catch (x) { caja.innerHTML = ""; return; }
        if (mio !== rfc) return;                    // cambiaron de empresa mientras se leía
        if (!d || d.acuses_diot === undefined) { caja.innerHTML = ""; return; }
        var activa = !!d.activa, prendido = activa && d.acuses_diot !== false;
        caja.innerHTML = '<div class="fpu"><label class="ui-switch"' + (activa ? "" : ' title="Primero programa las declaraciones de esta empresa"') + '>' +
            '<input type="checkbox" data-acuses-diot' + (prendido ? " checked" : "") + (activa ? "" : " disabled") + '><span class="ui-switch__riel"></span> Acuses de la DIOT</label>' +
            '<span class="fpu__todas" data-acuses-nota>' + esc(!activa ? "Va con lo programado." : prendido ? "De madrugada se bajan los que falten (solo consulta)." : "Apagado.") + "</span></div>";
    }
    caja.addEventListener("change", async function (ev) {
        var c = ev.target.closest("[data-acuses-diot]");
        if (!c) return;
        var quiere = c.checked, nota = caja.querySelector("[data-acuses-nota]");
        c.disabled = true;
        try {
            var r = await fetch(Fiscontable.API + "/api/programacion/declaraciones/acuses-diot", { method: "PUT", credentials: "include",
                headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rfc: rfc, activa: quiere }) });
            if (!r.ok) throw new Error(await Fiscontable.leerError(r));
            if (nota) nota.textContent = quiere ? "De madrugada se bajan los que falten (solo consulta)." : "Apagado.";
            Fiscontable.toast(quiere ? "Acuses de la DIOT: prendido." : "Acuses de la DIOT: apagado.");
        } catch (e) {
            c.checked = !quiere;
            Fiscontable.toast(e.message);
        } finally { c.disabled = false; }
    });
    window.addEventListener("fiscontable:empresa", pintar);
    pintar();
})();
