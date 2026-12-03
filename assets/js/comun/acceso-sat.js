/*
 * comun/acceso-sat.js — el selector «Contraseña | e.firma» (pase 48 I, 3-dic-2026; el dueño: «así, como en Descarga
 * masiva, para todo lo que hiciste»). El mismo control del paso «Acceso al SAT» de Descarga masiva (ctx-segmento, mismo
 * orden y mismos textos) para Constancia, Opinión, Buzón, Declaraciones (y la DIOT), Visores y Trámite de paso. Antes cada
 * pantalla tenía su botón o enlace suelto «Con contraseña» que cambiaba de lugar y a veces no salía.
 *
 *   var sel = FcAcceso.crear({ clave: "acceso_buzon", alCambiar: function (acceso, porClic) { … } })
 *   sel.el                       el control (div.ctx-segmento.fc-acceso), para ponerlo junto al título del paso
 *   sel.listo                    promesa: ya se leyó lo que la persona dejó escogido
 *   sel.empresa({ efirma, alta }) la empresa elegida: decide qué queda prendido y lo regresa ("ciec" | "efirma")
 *   sel.valor()                  lo que está prendido
 *   sel.poner("ciec")            lo cambia la pantalla (p. ej. el respaldo cuando la e.firma falla): no se recuerda
 *
 * Lo que la persona escoge con un clic se recuerda por PERSONA en el servidor (/api/preferencias/{clave},
 * core/preferencias.py) y en este navegador solo de respaldo. Caídas sin error (como Descarga masiva): con «e.firma»
 * recordada y una empresa sin e.firma guardada, Contraseña; con una empresa que no está dada de alta, e.firma y el botón
 * Contraseña apagado con su porqué. Lo masivo («Todos los clientes», «En lote») no lleva este selector.
 */
(function () {
    "use strict";
    if (window.FcAcceso) return;
    var API = window.Fiscontable && Fiscontable.API;
    var SIN_ALTA = "Con contraseña: solo empresas dadas de alta. Para otras, Trámite de paso.";

    function leerLocal(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
    function guardarLocal(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* nada */ } }
    function valido(v) { return v === "ciec" || v === "efirma"; }

    function crear(o) {
        o = o || {};
        var clave = o.clave || "", pref = "efirma", actual = "efirma", emp = null, tocado = false;
        var el = document.createElement("div");
        el.className = "ctx-segmento fc-acceso";
        el.setAttribute("role", "group");
        el.setAttribute("aria-label", "Cómo entrar al SAT");
        el.innerHTML = '<button type="button" data-acceso="ciec" aria-pressed="false">Contraseña</button>' +
            '<button type="button" data-acceso="efirma" aria-pressed="true">e.firma</button>';

        function decidir() {
            if (emp && emp.alta === false) return "efirma";
            if (pref === "efirma" && emp && emp.efirma === false) return "ciec";
            return pref;
        }
        function pintar() {
            el.querySelectorAll("[data-acceso]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.acceso === actual)); });
            var c = el.querySelector('[data-acceso="ciec"]'), sinAlta = !!(emp && emp.alta === false);
            c.disabled = sinAlta;
            c.title = sinAlta ? (o.sinAlta || SIN_ALTA) : "";
        }
        function guardar(v) {
            guardarLocal("acceso:" + clave, v);
            if (!API || !clave) return;
            fetch(API + "/api/preferencias/" + encodeURIComponent(clave), { method: "PUT", credentials: "include",
                headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acceso: v }) }).catch(function () { /* queda el respaldo */ });
        }

        el.addEventListener("click", function (e) {
            var b = e.target.closest("[data-acceso]");
            if (!b || b.disabled) return;
            var v = b.dataset.acceso;
            pref = v;                                   // solo lo que la persona escoge con un clic se recuerda
            tocado = true;                              // (revisión 3-dic) lo del servidor, si llega después, ya no lo pisa
            guardar(v);
            if (v === actual) return;
            actual = v;
            pintar();
            if (o.alCambiar) o.alCambiar(actual, true);
        });

        var local = leerLocal("acceso:" + clave);
        if (valido(local)) pref = actual = local;
        pintar();
        // Lo del servidor manda; si tarda más de 4 s, se queda lo del navegador (como Descarga masiva)
        var listo = (async function () {
            if (!API || !clave) return pref;
            try {
                var p = await Promise.race([
                    fetch(API + "/api/preferencias/" + encodeURIComponent(clave), { credentials: "include" }).then(function (r) { return r.ok ? r.json() : null; }),
                    new Promise(function (r) { setTimeout(function () { r(null); }, 4000); })]);
                if (p && valido(p.acceso) && !tocado) pref = p.acceso;
            } catch (e) { /* queda lo del navegador */ }
            return pref;
        })();
        listo.then(function () {
            var v = decidir();
            if (v === actual) { pintar(); return; }
            actual = v;
            pintar();
            if (o.alCambiar) o.alCambiar(actual, false);
        });

        return {
            el: el,
            listo: listo,
            empresa: function (e) { emp = e || null; actual = decidir(); pintar(); return actual; },
            valor: function () { return actual; },
            poner: function (v) {
                if (!valido(v) || (v === "ciec" && emp && emp.alta === false) || v === actual) return actual;
                actual = v;
                pintar();
                if (o.alCambiar) o.alCambiar(actual, false);
                return actual;
            }
        };
    }

    window.FcAcceso = { crear: crear, SIN_ALTA: SIN_ALTA };
})();
