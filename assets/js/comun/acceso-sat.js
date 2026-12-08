/*
 * comun/acceso-sat.js — el selector «Contraseña | e.firma» (pase 48 I, 3-dic-2026; el dueño: «así, como en Descarga
 * masiva, para todo lo que hiciste»). El mismo control del paso «Acceso al SAT» de Descarga masiva (ctx-segmento, mismo
 * orden y mismos textos) para Constancia, Opinión, Buzón, Declaraciones (y la DIOT), Visores y Trámite de paso. Antes cada
 * pantalla tenía su botón o enlace suelto «Con contraseña» que cambiaba de lugar y a veces no salía.
 *
 *   var sel = FcAcceso.crear({ clave: "acceso_buzon", alCambiar: function (acceso, porClic) { … } })
 *   sel.el                       el control (div.ctx-segmento.fc-acceso), para ponerlo junto al título del paso
 *   sel.listo                    promesa: ya se leyó lo que la persona dejó escogido
 *   sel.empresa({ rfc, efirma, alta }) la empresa elegida: decide qué queda prendido y lo regresa ("ciec" | "efirma")
 *   sel.valor()                  lo que está prendido
 *   sel.poner("ciec")            lo cambia la pantalla (p. ej. el respaldo cuando la e.firma falla): no se recuerda
 *   sel.usado()                  la pantalla lanzó el trámite con lo que está prendido: se recuerda para esa empresa
 *
 * Lo que la persona escoge con un clic se recuerda por PERSONA en el servidor (/api/preferencias/{clave},
 * core/preferencias.py) y en este navegador solo de respaldo. Caídas sin error (como Descarga masiva): con «e.firma»
 * recordada y una empresa sin e.firma guardada, Contraseña; con una empresa que no está dada de alta, e.firma y el botón
 * Contraseña apagado con su porqué. Lo masivo («Todos los clientes», «En lote») no lleva este selector.
 * 3-dic-2026 (pase 48 M2; el dueño: «¿no se recuerda por empresa? Estaría genial»): además, por EMPRESA. Lo último que esa
 * persona usó con esa empresa en esa pantalla (un clic en el selector o un trámite lanzado: usado()) manda al volver a
 * elegirla; si nunca la ha usado, lo de la pantalla (lo último que escogió con un clic, como antes). Las caídas sin error
 * siguen igual. En el servidor va en la misma preferencia ({acceso, empresas: {RFC: acceso}}, las más recientes).
 */
(function () {
    "use strict";
    if (window.FcAcceso) return;
    var API = window.Fiscontable && Fiscontable.API;
    var SIN_ALTA = "Con contraseña: solo empresas dadas de alta. Para otras, Trámite de paso.";

    var MAX_EMPRESAS = 50;          // las más recientes (el servidor guarda las mismas: core/preferencias.MAX_EMPRESAS_ACCESO)

    function leerLocal(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
    function guardarLocal(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* nada */ } }
    function valido(v) { return v === "ciec" || v === "efirma"; }
    function rfcDe(e) { return String((e && e.rfc) || "").trim().toUpperCase(); }
    function limpio(m) {             // {RFC: acceso} sin basura y a lo más MAX_EMPRESAS (las últimas)
        var r = {}, ks = Object.keys(m && typeof m === "object" ? m : {}).filter(function (k) { return k && valido(m[k]); });
        ks.slice(-MAX_EMPRESAS).forEach(function (k) { r[k] = m[k]; });
        return r;
    }

    function crear(o) {
        o = o || {};
        var clave = o.clave || "", pref = "efirma", actual = "efirma", emp = null, tocado = false;
        var porEmpresa = {}, tocadas = {};     // (M2) lo de cada empresa; las que la persona tocó antes de que contestara el servidor
        var el = document.createElement("div");
        el.className = "ctx-segmento fc-acceso";
        el.setAttribute("role", "group");
        el.setAttribute("aria-label", "Cómo entrar al SAT");
        el.innerHTML = '<button type="button" data-acceso="ciec" aria-pressed="false">Contraseña</button>' +
            '<button type="button" data-acceso="efirma" aria-pressed="true">e.firma</button>';

        function preferido() {                 // (M2) lo de esa empresa si ya la usó; si no, lo de la pantalla
            var r = rfcDe(emp);
            return r && valido(porEmpresa[r]) ? porEmpresa[r] : pref;
        }
        function decidir() {
            var p = preferido();
            if (emp && emp.alta === false) return "efirma";
            if (p === "efirma" && emp && emp.efirma === false) return "ciec";
            return p;
        }
        function recordarEmpresa(v) {            // (M2) al final = la más reciente
            var r = rfcDe(emp);
            if (!r || !valido(v)) return "";
            delete porEmpresa[r];
            porEmpresa[r] = v;
            tocadas[r] = true;
            porEmpresa = limpio(porEmpresa);
            guardarLocal("acceso:" + clave + ":empresas", JSON.stringify(porEmpresa));
            return r;
        }
        function pintar() {
            el.querySelectorAll("[data-acceso]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.acceso === actual)); });
            var c = el.querySelector('[data-acceso="ciec"]'), sinAlta = !!(emp && emp.alta === false);
            c.disabled = sinAlta;
            c.title = sinAlta ? (o.sinAlta || SIN_ALTA) : "";
        }
        function guardar(v, rfc, soloEmpresa) {
            if (!soloEmpresa) guardarLocal("acceso:" + clave, v);
            if (!API || !clave) return;
            var cuerpo = { acceso: v };
            if (rfc) cuerpo.rfc = rfc;
            if (soloEmpresa) cuerpo.solo_empresa = true;
            fetch(API + "/api/preferencias/" + encodeURIComponent(clave), { method: "PUT", credentials: "include",
                headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) }).catch(function () { /* queda el respaldo */ });
        }

        el.addEventListener("click", function (e) {
            var b = e.target.closest("[data-acceso]");
            if (!b || b.disabled) return;
            var v = b.dataset.acceso;
            pref = v;                                   // solo lo que la persona escoge con un clic se recuerda
            tocado = true;                              // (revisión 3-dic) lo del servidor, si llega después, ya no lo pisa
            guardar(v, recordarEmpresa(v));             // (M2) y para esa empresa
            if (v === actual) return;
            actual = v;
            pintar();
            if (o.alCambiar) o.alCambiar(actual, true);
        });

        var local = leerLocal("acceso:" + clave);
        if (valido(local)) pref = actual = local;
        try { porEmpresa = limpio(JSON.parse(leerLocal("acceso:" + clave + ":empresas") || "{}")); } catch (e) { porEmpresa = {}; }
        pintar();
        // Lo del servidor manda; si tarda más de 4 s, se queda lo del navegador (como Descarga masiva)
        var listo = (async function () {
            if (!API || !clave) return pref;
            try {
                var p = await Promise.race([
                    fetch(API + "/api/preferencias/" + encodeURIComponent(clave), { credentials: "include" }).then(function (r) { return r.ok ? r.json() : null; }),
                    new Promise(function (r) { setTimeout(function () { r(null); }, 4000); })]);
                if (p && valido(p.acceso) && !tocado) pref = p.acceso;
                if (p && p.empresas && typeof p.empresas === "object") {
                    // (M2) lo del servidor manda, menos lo que la persona tocó mientras contestaba
                    var junto = limpio(p.empresas);
                    Object.keys(tocadas).forEach(function (k) { if (valido(porEmpresa[k])) { delete junto[k]; junto[k] = porEmpresa[k]; } });
                    porEmpresa = limpio(junto);
                    guardarLocal("acceso:" + clave + ":empresas", JSON.stringify(porEmpresa));
                }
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
            usado: function () {                    // (M2) se lanzó un trámite: esa empresa recuerda con qué
                var r = rfcDe(emp);
                if (!r || porEmpresa[r] === actual) return;
                guardar(actual, recordarEmpresa(actual), true);
            },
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
