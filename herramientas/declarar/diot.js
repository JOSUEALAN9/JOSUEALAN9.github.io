/**
 * diot.js — «DIOT en ceros» (Avance 1, 23-nov-2026, decisión G del dueño). 3-dic-2026 (pase 48 K, el dueño): se pasó tal cual
 * de Declaraciones a Declarar (/herramientas/declarar/); mismo flujo, mismo permiso y mismo backend (/api/declaraciones/diot/*).
 * La ventana: revisar (lo que bloquea y lo que avisa, con las facturas con IVA pagadas en el mes y «Presentar en ceros de todos
 * modos») → confirmar (tabla + «Revisé la vista previa» + PIN) → avance del robot (una por una, en el servidor). Solo la ve
 * quien puede presentar (titular, administrador o, desde el 9-dic-2026, quien tenga el permiso en Mi despacho › Equipo; lo dice
 * el servidor en «permitido»).
 * 3-dic-2026 (pase 48 R): con las recibidas del mes sin revisar completas contra la lista del SAT, la empresa no se puede y trae
 * «Descargar el mes» (la acción de Descarga masiva), «Descargando…» y, al terminar, «Volver a revisar».
 * 4-dic-2026 (pase 48 U, el dueño: «de todos modos, siempre»): eso ya no bloquea: es un aviso más (con «Presentar en ceros de
 * todos modos»), «Descargar el mes» baja todo lo que falte en una sola petición y, con pagos de facturas que no están
 * descargadas, «Descargar esas facturas».
 * 4-dic-2026 (pase 49 D3, opción A del tema 3 del dueño): el módulo se llama «Presentar declaraciones» y toma el acomodo de
 * Impuestos estatales (declarar.js: «Una empresa | Todas mis empresas»). Ya no hay paso 1 (elegir mes y empresas): la página
 * lo hace y la ventana se abre directo en la revisión. Lo demás (revisión, «de todos modos», descargas, PIN, avance, «Para
 * revisar» con «Ya la revisé en el SAT», «Enviarla otra vez» y «Desmarcar») sigue igual. Para la página:
 *   FcDiot.info()                     lo de GET /api/declaraciones/diot (permiso, tope, lotes, pendientes, marcadas)
 *   FcDiot.cargar()                   lo vuelve a leer (y avisa con «fiscontable:diot-info»)
 *   FcDiot.revisar(rfcs, ejercicio, mes)   abre la ventana en la revisión de esas empresas y ese mes
 *   FcDiot.lote(lote)                 abre el avance de un lote
 *   FcDiot.pendientes()               abre «Para revisar» (las que quedaron en duda y las marcadas a mano)
 *   FcDiot.subirEfirma({rfc, nombre, yaTenia})   «Sube la e.firma de … para presentarla» (Promise<boolean>)
 * 7-dic-2026 (el dueño: «sí puedes llenar los datos y todo, pero al momento de darle en enviar te pedirá que subas la e.firma, o
 * si ya la tiene pues sí se envía»): presentar es siempre con la e.firma guardada de la empresa, sin importar lo elegido en
 * «Contraseña | e.firma» (eso solo es para traer los acuses). Sin e.firma (o vencida o revocada) la revisión sigue igual; al
 * pulsar «Presentar…» se pide subirla y, ya subida, sigue al PIN sin volver a empezar. En un lote, las que no la tienen dicen
 * «Falta la e.firma» con «Subir la e.firma» y las demás se presentan.
 * Al presentar, al terminar un lote o al cambiar una fila avisa con «fiscontable:diot-cambio» (la página vuelve a leer).
 */
(function () {
    "use strict";
    var API = Fiscontable.API, esc = Fiscontable.escapar;
    var info = null, dlg = null, sondeo = null, revision = null;
    var CHIP = { enviado: "ok", ya_presentada: "ok", pendiente: "", en_curso: "va", detenido: "aviso", cancelado: "", revisar: "mal", error: "mal",
                 verificando: "va", no_presentada: "aviso", a_mano: "ok" };    // 24-nov-2026 (a2dec, A.1): la búsqueda sola en el SAT
    var vistaActual = null;             // "revision" | "pendientes" | lote en avance (para volver a pintar después de una acción)

    function dinero(v) { return "$" + Number(v || 0).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
    async function pedir(ruta, cuerpo) {
        var r = await fetch(API + ruta, cuerpo === undefined ? { credentials: "include" } :
            { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
        if (!r.ok) throw new Error(await Fiscontable.leerError(r));
        return r.json();
    }
    function cambio() { window.dispatchEvent(new CustomEvent("fiscontable:diot-cambio")); }

    /* 25-nov-2026 (el dueño: «DIOT en ceros: ¿dónde está eso?»): si la consulta del permiso falla por la red (o el servidor no
       contesta), se dice el motivo y se vuelve a preguntar al recuperar la conexión. Sin permiso (lo dice el servidor), su motivo.
       (pase 49 D3) Lo pinta la página (declarar.js) con «fiscontable:diot-info». */
    var sinRed = "";
    async function cargar() {
        sinRed = "";
        var falla = "";
        try { info = await pedir("/api/declaraciones/diot"); }
        catch (e) {
            info = null;
            falla = String(e && e.message || "");
            sinRed = e instanceof TypeError || /no responde|conexi[oó]n|sin red/i.test(String(e && e.message || "")) ?
                "No se pudo revisar si puedes presentar la DIOT en ceros: no hubo respuesta del servidor. Revisa tu conexión; " +
                "se vuelve a intentar sola al recuperarla." : "";
        }
        window.dispatchEvent(new CustomEvent("fiscontable:diot-info", { detail: { info: info, sinRed: sinRed,
            motivo: sinRed || (info ? (info.permitido ? "" : info.motivo || "") : falla) } }));
        return info;
    }

    /* 7-dic-2026 (el dueño): «Sube la e.firma de … para presentarla». La misma ruta de la ficha de Clientes (POST
       /api/clientes/{rfc}/efirma: la revisa, la guarda cifrada, pide la casilla de la autorización del titular y, si ya había una
       guardada —vencida o revocada—, el PIN de «cambiar e.firma»). Los campos son los del Trámite de paso. Va encima de la ventana
       de la DIOT; al subirla, quien llama sigue donde iba. Promise<boolean>. */
    function subirEfirma(op) {
        op = op || {};
        return new Promise(function (listo) {
            var d = document.createElement("dialog"), nombre = op.nombre || op.rfc, terminado = false;
            d.className = "fc-modal fc-modal--chica dt-subir";
            d.setAttribute("aria-labelledby", "dt-subir-titulo");
            d.innerHTML = '<div class="fc-modal__cabeza"><div><h2 id="dt-subir-titulo">Sube la e.firma de ' + esc(nombre) + " para presentarla</h2>" +
                "<p>" + esc(op.rfc) + " · Queda guardada en su ficha.</p></div>" +
                '<button type="button" class="fc-modal__cerrar" data-s="cerrar" aria-label="Cerrar">×</button></div>' +
                '<form class="fc-modal__cuerpo dt-subir__cuerpo" novalidate>' +
                '<div class="dt-subir__archivos">' +
                '<label class="ui-campo"><span class="ui-etiqueta">Certificado (.cer)</span><input type="file" accept=".cer" data-s="cer" class="campo__archivo"></label>' +
                '<label class="ui-campo"><span class="ui-etiqueta">Clave privada (.key)</span><input type="file" accept=".key" data-s="key" class="campo__archivo"></label></div>' +
                '<label class="ui-campo"><span class="ui-etiqueta">Contraseña de la e.firma</span><input class="ui-input" type="password" data-s="password" autocomplete="new-password"></label>' +
                '<div data-s="autoriza"></div>' +
                '<p class="ui-ayuda ui-ayuda--error" data-s="error" hidden></p></form>' +
                '<div class="fc-modal__pie"><button type="button" class="ui-btn ui-btn--secundario ui-btn--36" data-s="cancelar">Cancelar</button>' +
                '<button type="button" class="ui-btn ui-btn--primario ui-btn--36" data-s="ok">Subir y seguir</button></div>';
            var s = function (k) { return d.querySelector('[data-s="' + k + '"]'); };
            var aut = window.FcAutorizacion ? FcAutorizacion.montar(s("autoriza"), { rfc: op.rfc }) : null;
            function mal(t) { s("error").textContent = t || ""; s("error").hidden = !t; }
            function fin(si) {
                if (terminado) return;
                terminado = true;
                ["password", "cer", "key"].forEach(function (k) { s(k).value = ""; });       // nada de la e.firma se queda en la página
                try { d.close(); } catch (x) { /* nada */ }
                d.remove();
                listo(si);
            }
            var enviando = false;
            async function subir() {
                // 7-dic-2026 (revisión de Fable): Enter en la contraseña manda el formulario aunque el botón esté apagado: una
                // sola subida a la vez (la segunda llegaba con la e.firma ya guardada y pedía el PIN de «cambiar»)
                if (enviando || terminado) return;
                var cer = s("cer").files[0], key = s("key").files[0], pw = s("password").value;
                if (!cer || !key || !pw) return mal("Faltan el .cer, el .key o la contraseña.");
                if (aut && !aut.exigir()) return mal("");
                mal("");
                var fd = new FormData();
                fd.append("cer", cer); fd.append("key", key); fd.append("password", pw);
                fd.append("autorizo", aut ? aut.valor() : "false");
                var mandar = async function (c) {
                    var r = await fetch(API + "/api/clientes/" + encodeURIComponent(op.rfc) + "/efirma", { method: "POST", credentials: "include", body: fd,
                        headers: c ? { "X-Confirmacion": JSON.stringify(c) } : undefined });
                    if (!r.ok) { var er = new Error(await Fiscontable.leerError(r)); er.status = r.status; throw er; }
                    return r.json();
                };
                var b = s("ok");
                enviando = true;
                b.disabled = true; b.textContent = "Revisándola…";
                try {
                    // 7-dic-2026 (revisión de Fable): si la pantalla no sabía que ya había una guardada (la subió alguien más
                    // hace un momento), el servidor pide el PIN de «cambiar e.firma»: se pide aquí mismo, sin dejar atorada
                    // la ventana. El candado es del servidor; esto solo decide si se enseña la ventana del PIN
                    if (!op.yaTenia) {
                        try { await mandar(null); }
                        catch (e1) { if (e1.status === 403 && /\bPIN\b/.test(e1.message)) op.yaTenia = true; else throw e1; }
                        if (!op.yaTenia) { if (aut) aut.confirmada(); Fiscontable.toast("Listo: la e.firma de " + nombre + " quedó guardada."); return fin(true); }
                    }
                    {                                  // cambiar una e.firma guardada pide el PIN (como en Clientes)
                        var si = await Fiscontable.confirmarIdentidad("cambiar_efirma", async function (c) { await mandar(c); },
                            { titulo: "Cambiar la e.firma de " + nombre, boton: "Guardar la nueva",
                              resumen: '<p class="fc-identidad__aviso">La e.firma nueva reemplaza a la que estaba guardada.</p>' });
                        if (!si) return;
                    }
                    if (aut) aut.confirmada();
                    Fiscontable.toast("Listo: la e.firma de " + nombre + " quedó guardada.");
                    fin(true);
                } catch (e) { mal(e.message); }
                finally { enviando = false; if (!terminado) { b.disabled = false; b.textContent = "Subir y seguir"; } }
            }
            s("ok").addEventListener("click", subir);
            d.querySelector("form").addEventListener("submit", function (e) { e.preventDefault(); subir(); });
            s("cancelar").addEventListener("click", function () { fin(false); });
            s("cerrar").addEventListener("click", function () { fin(false); });
            d.addEventListener("cancel", function (e) { e.preventDefault(); fin(false); });
            document.body.appendChild(d);
            d.showModal();
        });
    }
    function nombreSinEfirma(f) { return f.efirma_guardada ? f.falta_efirma : "Falta la e.firma."; }

    /* ------------------------------------------------------------ la ventana (pase 49 D3: solo revisar, confirmar y avance) */
    async function abrir(primero) {
        // 24-nov-2026 (revisión): se vuelve a leer al abrir (un lote que sigue corriendo, lo que quedó en duda)
        await cargar();
        if (!info || !info.permitido) {
            Fiscontable.toast(sinRed || (info && info.motivo) || "La DIOT en ceros no está disponible para tu cuenta.");
            return false;
        }
        if (dlg) { try { dlg.close(); } catch (x) { /* nada */ } dlg.remove(); }
        dlg = document.createElement("dialog");
        dlg.className = "fc-modal fc-modal--grande fc-modal--fija";
        dlg.setAttribute("aria-labelledby", "dt-titulo");
        dlg.innerHTML = '<div class="fc-modal__cabeza"><div><h2 id="dt-titulo">DIOT en ceros</h2><p data-i="sub"></p></div>' +
            '<button type="button" class="fc-modal__cerrar" data-i="cerrar" aria-label="Cerrar">×</button></div>' +
            '<div class="fc-modal__cuerpo" data-i="cuerpo"></div><div class="fc-modal__pie" data-i="pie"></div>';
        dlg.querySelector('[data-i="cerrar"]').addEventListener("click", cerrar);
        dlg.addEventListener("cancel", function (e) { e.preventDefault(); cerrar(); });
        document.body.appendChild(dlg);
        dlg.showModal();
        primero();
        return true;
    }
    function cerrar() {
        clearInterval(sondeo); sondeo = null;
        pararDescargas();
        if (dlg) { try { dlg.close(); } catch (x) { /* nada */ } dlg.remove(); dlg = null; }
    }
    function q(k) { return dlg.querySelector('[data-i="' + k + '"]'); }
    function sub(t) { q("sub").textContent = t; }
    function pie(html) { q("pie").innerHTML = html; }
    function error(t) {
        var e = q("error");
        if (e) { e.textContent = t || ""; e.hidden = !t; }
    }

    /* 24-nov-2026 (a2dec, decisión A.1 del dueño): una DIOT que quedó en duda («Revisar en el SAT») la busca sola el robot
       en el SAT (solo consulta). Aquí se ve cuándo es la siguiente búsqueda y lo que la persona puede hacer: la casilla
       «Ya la revisé en el SAT» (sin PIN: la marca presentada a mano) y, si no se presentó, «Enviarla otra vez» (con PIN). */
    function hora(iso) {
        if (!iso) return "";
        var d = new Date(String(iso).replace(/Z?$/, "Z"));
        return isNaN(d) ? "" : d.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" });
    }
    function acciones(f) {
        var b = f.busqueda, html = "";
        if (f.estado === "revisar" && b && b.proxima) html += '<p class="dt-item__msj">Siguiente búsqueda en el SAT: ' + esc(hora(b.proxima)) + " (" + (b.intento + 1) + " de " + b.tope + ").</p>";
        if (!f.puede_marcar && !f.puede_reenviar && !f.puede_desmarcar) return html;
        return html + '<div class="dt-acciones">' +
            (f.puede_marcar ? '<label class="dt-reviso dt-reviso--chico"><input type="checkbox" data-revisada="' + esc(f.id) + '"> Ya la revisé en el SAT</label>' : "") +
            (f.puede_reenviar ? '<button type="button" class="fc-btn" data-reenviar="' + esc(f.id) + '" data-nombre="' + esc(f.nombre) + '" data-periodo="' + esc(f.periodo) + '">Enviarla otra vez</button>' : "") +
            // 24-nov-2026 (auditoría de Fable, hallazgo 7): «Ya la revisé en el SAT» puesto por error se quita con PIN
            (f.puede_desmarcar ? '<button type="button" class="fc-btn" data-desmarcar="' + esc(f.id) + '" data-nombre="' + esc(f.nombre) + '" data-periodo="' + esc(f.periodo) + '">Desmarcar</button>' : "") +
            "</div>";
    }
    function filaHtml(f) {
        return '<div class="dt-item"><div class="dt-item__fila"><span class="dt-item__nombre">' + esc(f.nombre) + ' <span class="dt-item__rfc">' + esc(f.rfc) +
            (f.lote && vistaActual === "pendientes" ? " · " + esc(f.periodo) : "") + "</span></span>" +
            '<span class="dt-chip' + (CHIP[f.estado] ? " dt-chip--" + CHIP[f.estado] : "") + '">' + esc(f.estado_txt) + "</span></div>" +
            (f.mensaje ? '<p class="dt-item__msj">' + esc(f.mensaje) + "</p>" : "") + acciones(f) + "</div>";
    }
    async function despues(nuevo) {
        await cargar();
        cambio();                                      // (pase 49 D3) la página vuelve a leer sus tablas
        if (!dlg) return;
        if (nuevo) return avance(nuevo.lote, nuevo);
        if (vistaActual && vistaActual !== "pendientes" && vistaActual !== "revision") {
            try { pintarAvance(await pedir("/api/declaraciones/diot/lote/" + encodeURIComponent(vistaActual))); } catch (e) { /* sigue */ }
        } else pintarPendientes();
    }
    function escucharAcciones(caja) {
        if (caja.dataset.acc) return;
        caja.dataset.acc = "1";
        caja.addEventListener("change", async function (ev) {
            var c = ev.target.closest("[data-revisada]"); if (!c || !c.checked) return;
            var si = await Fiscontable.confirmar({ titulo: "¿Ya la revisaste en el SAT?", si: "Sí, ya la revisé",
                texto: "Márcala solo si en «Consultar declaración» del SAT SÍ aparece presentada (o la presentaste tú). Queda como presentada: Fiscontable ya no la busca y ya no se puede volver a pedir desde aquí." });   // revisión 24-nov: que no se confunda con «ya vi que no está»
            if (!si) { c.checked = false; return; }
            c.disabled = true;
            try { await pedir("/api/declaraciones/diot/fila/" + encodeURIComponent(c.dataset.revisada) + "/revisada", {}); await despues(); }
            catch (e) { Fiscontable.avisar(e.message); c.checked = false; c.disabled = false; }
        });
        caja.addEventListener("click", async function (ev) {
            var b = ev.target.closest("[data-reenviar]"); if (!b) return;
            var nuevo = null;
            var resumen = '<p class="fc-identidad__aviso">El robot vuelve a revisar en el SAT que no esté presentada y, si no está, la envía con la e.firma de la empresa. No se puede deshacer.</p>' +
                '<div class="fc-identidad__tabla"><table><thead><tr><th>Empresa</th><th>Periodo</th><th>Declaración</th></tr></thead><tbody><tr><td>' + esc(b.dataset.nombre) +
                "</td><td>" + esc(b.dataset.periodo) + "</td><td>Normal · sin operaciones</td></tr></tbody></table></div>";
            var hecho = await Fiscontable.confirmarIdentidad("presentar_declaracion", async function (c) {
                nuevo = await pedir("/api/declaraciones/diot/fila/" + encodeURIComponent(b.dataset.reenviar) + "/reenviar", { confirmacion: c });
            }, { titulo: "Enviar otra vez la DIOT en ceros", boton: "Enviarla otra vez", resumen: resumen });
            if (hecho && nuevo) await despues(nuevo);
        });
        caja.addEventListener("click", async function (ev) {
            var b = ev.target.closest("[data-desmarcar]"); if (!b) return;
            var resumen = '<p class="fc-identidad__aviso">Se quita «Ya la revisé en el SAT». Vuelve a como estaba: «No se presentó» (la puedes enviar otra vez) o «Revisar en el SAT» (Fiscontable la vuelve a buscar sola en el SAT, solo consulta). Queda en la bitácora.</p>' +
                '<div class="fc-identidad__tabla"><table><thead><tr><th>Empresa</th><th>Periodo</th></tr></thead><tbody><tr><td>' + esc(b.dataset.nombre) +
                "</td><td>" + esc(b.dataset.periodo) + "</td></tr></tbody></table></div>";
            var hecho = await Fiscontable.confirmarIdentidad("presentar_declaracion", async function (c) {
                await pedir("/api/declaraciones/diot/fila/" + encodeURIComponent(b.dataset.desmarcar) + "/desmarcar", { confirmacion: c });
            }, { titulo: "Desmarcar «Ya la revisé en el SAT»", boton: "Desmarcar", resumen: resumen });
            if (hecho) await despues();
        });
    }
    function pintarPendientes() {
        var caja = q("pendientes");
        if (!caja) return;
        var lista = (info && info.pendientes) || [], marcadas = (info && info.marcadas) || [];
        caja.innerHTML = (lista.length ? '<p class="dt-pendientes__titulo">Para revisar · ' + lista.length + "</p>" + lista.map(filaHtml).join("") : "") +
            // 24-nov-2026 (auditoría de Fable, hallazgo 7): las de las últimas dos semanas, por si se marcó una por error
            (marcadas.length ? '<details class="dt-marcadas"><summary class="dt-pendientes__titulo">Marcadas «Ya la revisé en el SAT» · ' + marcadas.length +
                "</summary>" + marcadas.map(filaHtml).join("") + "</details>" : "") +
            (lista.length || marcadas.length ? "" : '<p class="dt-nota">Nada que revisar.</p>');
        escucharAcciones(caja);
    }
    /* 4-dic-2026 (pase 49 D3): «Para revisar» era la parte de arriba del paso 1 (ya no existe); ahora es su propia vista, que se
       abre desde el aviso de la página o desde un mes o una empresa «Revisar en el SAT» */
    function verPendientes() {
        clearInterval(sondeo); sondeo = null;
        pararDescargas();
        vistaActual = "pendientes";
        sub("Las que quedaron en duda y las que marcaste a mano. Fiscontable las busca solo en el SAT (solo consulta).");
        q("cuerpo").innerHTML = '<div class="dt-lista dt-pendientes" data-i="pendientes"></div>';
        pie('<button type="button" class="fc-btn fc-btn--principal" data-i="listo">Cerrar</button>');
        q("listo").addEventListener("click", cerrar);
        pintarPendientes();
    }

    /* Lo que bloquea y lo que avisa (antes el paso 2; 4-dic-2026, pase 49 D3: la página ya eligió el mes y las empresas) */
    var turnoRevision = 0;
    async function revisar(rfcs, ejercicio, mes) {
        clearInterval(sondeo); sondeo = null;
        pararDescargas();
        vistaActual = "revision";
        // revisión de Fable (4-dic-2026): una revisión de antes (ventana cerrada y abierta para otra empresa) que contesta tarde no
        // pinta encima de la de ahora
        var turno = ++turnoRevision, d0 = dlg;
        revision = null;
        sub("Revisando lo que bloquea y lo que avisa…");
        q("cuerpo").innerHTML = '<p class="dt-nota">Revisando…</p><p class="ui-ayuda ui-ayuda--error" data-i="error" hidden></p>';
        pie('<button type="button" class="fc-btn" data-i="cancelar">Cancelar</button>');
        q("cancelar").addEventListener("click", cerrar);
        try {
            var r = await pedir("/api/declaraciones/diot/revisar", { rfcs: rfcs, ejercicio: ejercicio, mes: mes });
            if (turno !== turnoRevision || !dlg || dlg !== d0 || vistaActual !== "revision") return;
            revision = r;
            pintarRevision();
        } catch (e) { if (turno === turnoRevision && dlg && dlg === d0) { sub(""); error(e.message); } }
    }

    /* 3-dic-2026 (pase 48 R, el dueño: «¿qué pasa si no tengo facturas descargadas…? ¿un acceso a descargar o cómo?»): si las
       recibidas del mes no están revisadas completas contra la lista del SAT, la empresa trae «Descargar el mes». Mientras va
       dice «Descargando…» y pregunta cada 5 s cómo va (GET del cuadro de Descarga masiva, hasta 30 min). Al terminar ofrece
       «Volver a revisar» (vuelve a correr la revisión de todo el lote).
       4-dic-2026 (pase 48 U): ya no bloquea (es un aviso con «de todos modos») y el botón pide TODO de una vez en una sola
       petición (POST /api/declaraciones/diot/descargar-mes: el mes de la DIOT y el siguiente, lo que falte); antes, mes por mes.
       Junto, «Descargar esas facturas» (POST /api/declaraciones/diot/descargar-facturas) cuando hay pagos del mes de facturas
       que no están descargadas: se piden al SAT y queda «Volver a revisar». */
    var bajando = {};                   // rfc → {meses, desde, timer}
    function pararDescargas() {
        Object.keys(bajando).forEach(function (r) { clearTimeout(bajando[r].timer); });
        bajando = {};
    }
    function botonBajar(rfc, n) {
        return '<button type="button" class="fc-btn" data-bajar="' + esc(rfc) + '" title="Baja de una vez lo que falte de ' + (n > 1 ? "esos meses" : "ese mes") +
            ', como «Revisar contra el SAT» de Descarga masiva">Descargar el mes</button>';
    }
    function botonFacturas(rfc) {
        return '<button type="button" class="fc-btn" data-facturas="' + esc(rfc) + '" title="Pide al SAT las facturas de esos proveedores del último año">Descargar esas facturas</button>';
    }
    function cajaDescarga(f) {
        var d = f.descarga, p = f.pagos, html = "";
        if (d && (d.puede || d.estado === "descargando")) {
            html += '<span class="dt-bajar" data-descarga="' + esc(f.rfc) + '">' + (d.estado === "descargando" ?
                '<button type="button" class="fc-btn" disabled>Descargando…</button>' : botonBajar(f.rfc, d.meses.length)) + "</span>";
        }
        if (p && (p.puede || p.bajando)) {
            html += '<span class="dt-bajar" data-pagos="' + esc(f.rfc) + '">' + (p.bajando ?
                '<button type="button" class="fc-btn" disabled>Descargando facturas…</button><button type="button" class="fc-btn" data-rerevisar>Volver a revisar</button>' :
                botonFacturas(f.rfc)) + "</span>";
        }
        return html ? '<div class="dt-acciones dt-descargas">' + html + "</div>" : "";
    }
    function ponerDescarga(rfc, html) {
        var c = dlg && dlg.querySelector('[data-descarga="' + rfc + '"]');
        if (c) c.innerHTML = html;
    }
    async function volverARevisar(b) {
        if (b) { b.disabled = true; b.textContent = "Revisando…"; }
        // 7-dic-2026 (revisión de Fable del pase 48): «de todos modos» se conserva solo si los avisos de esa empresa siguen
        // IGUALES; antes quedaba marcada aunque la revisión nueva trajera avisos distintos (p. ej. ya se descargó el mes y
        // ahora sí hay facturas con IVA): hay que verlos y volver a marcar
        var ack = {};
        q("cuerpo").querySelectorAll("[data-ack]").forEach(function (c) {
            var f = revision.filas.filter(function (x) { return x.rfc === c.dataset.ack; })[0];
            if (c.checked && f) ack[c.dataset.ack] = JSON.stringify(f.avisos || []);
        });
        var turno = turnoRevision, d0 = dlg;
        try {
            var r = await pedir("/api/declaraciones/diot/revisar", { rfcs: revision.filas.map(function (f) { return f.rfc; }),
                ejercicio: revision.ejercicio, mes: revision.mes });
            if (turno !== turnoRevision || !dlg || dlg !== d0 || vistaActual !== "revision") return;     // (revisión de Fable) otra ventana
            revision = r;
            pintarRevision();
            q("cuerpo").querySelectorAll("[data-ack]").forEach(function (c) {
                var f = revision.filas.filter(function (x) { return x.rfc === c.dataset.ack; })[0];
                if (f && ack[c.dataset.ack] === JSON.stringify(f.avisos || [])) c.checked = true;
            });
            resumir();
        } catch (e) { error(e.message); if (b) { b.disabled = false; b.textContent = "Volver a revisar"; } }
    }
    function terminoDescarga(rfc, texto) {
        delete bajando[rfc];
        ponerDescarga(rfc, '<span class="dt-item__msj">' + esc(texto) + '</span><button type="button" class="fc-btn" data-rerevisar>Volver a revisar</button>');
    }
    async function seguirDescarga(rfc) {
        var b = bajando[rfc];
        if (!b || !dlg) return;
        var sigue = false, fallo = "";
        for (var i = 0; i < b.meses.length; i++) {
            try {
                var e = await pedir("/api/descarga-xml/cuadre/" + encodeURIComponent(rfc) + "/mes/" + b.meses[i]);
                (e.tipos || []).forEach(function (t) {
                    if (t.tipo !== "recibidos") return;
                    if (t.esperando || t.por_llegar || (t.portal && t.portal.vivo)) sigue = true;
                    else if (t.estado === "error") fallo = "El SAT no contestó.";
                });
            } catch (err) { sigue = true; }           // un tropiezo de la red: se vuelve a preguntar en la siguiente vuelta
        }
        if (bajando[rfc] !== b) return;               // se cerró la ventana o se volvió a revisar mientras tanto
        if (!sigue) return terminoDescarga(rfc, fallo || "Terminó la descarga.");
        if (Date.now() - b.desde > 30 * 60 * 1000) return terminoDescarga(rfc, "Sigue descargando; vuelve a revisar más tarde.");
        b.timer = setTimeout(function () { seguirDescarga(rfc); }, 5000);
    }
    function vigilarDescarga(rfc, meses) {
        if (bajando[rfc]) clearTimeout(bajando[rfc].timer);
        bajando[rfc] = { meses: meses, desde: Date.now(), timer: null };
        bajando[rfc].timer = setTimeout(function () { seguirDescarga(rfc); }, 5000);
    }
    async function bajarMes(b) {
        var rfc = b.dataset.bajar, f = revision.filas.filter(function (x) { return x.rfc === rfc; })[0];
        if (!f || !f.descarga) return;
        b.disabled = true; b.textContent = "Descargando…";
        try {
            var r = await pedir("/api/declaraciones/diot/descargar-mes", { rfc: rfc, ejercicio: revision.ejercicio, mes: revision.mes });
            if (!r.meses || !r.meses.length) return terminoDescarga(rfc, "Ya está completo.");
            vigilarDescarga(rfc, r.meses);
        } catch (e) {
            ponerDescarga(rfc, botonBajar(rfc, f.descarga.meses.length) + '<span class="ui-ayuda ui-ayuda--error">' + esc(e.message) + "</span>");
        }
    }
    async function bajarFacturas(b) {
        var rfc = b.dataset.facturas, caja = dlg && dlg.querySelector('[data-pagos="' + rfc + '"]');
        b.disabled = true; b.textContent = "Pidiendo…";
        try {
            var r = await pedir("/api/declaraciones/diot/descargar-facturas", { rfc: rfc, ejercicio: revision.ejercicio, mes: revision.mes });
            var n = (r.pedidas || 0) + (r.ya_iban || 0);
            if (caja) caja.innerHTML = '<span class="dt-item__msj">' + esc(n ? "Pedidas al SAT. Cuando lleguen, vuelve a revisar." : "Ya están descargadas.") +
                (r.quedan ? " " + esc("Faltan " + r.quedan + " proveedor(es): vuelve a pedirlas.") : "") +
                '</span><button type="button" class="fc-btn" data-rerevisar>Volver a revisar</button>';
        } catch (e) {
            if (caja) caja.innerHTML = botonFacturas(rfc) + '<span class="ui-ayuda ui-ayuda--error">' + esc(e.message) + "</span>";
        }
    }
    function pintarRevision() {
        var r = revision;
        pararDescargas();
        sub(r.periodo + " · Normal · sin operaciones. Revisa cada empresa antes de presentar.");
        q("cuerpo").innerHTML = '<div class="dt-resumen" data-i="resumen"></div><div class="dt-lista">' + r.filas.map(function (f) {
            var chip = !f.puede ? '<span class="dt-chip dt-chip--mal">No se puede</span>' : f.requiere_ack ? '<span class="dt-chip dt-chip--aviso">Revisa</span>' :
                f.avisos.length ? '<span class="dt-chip dt-chip--aviso">Con aviso</span>' : '<span class="dt-chip dt-chip--ok">Lista</span>';
            var fact = f.facturas.length ? '<details class="dt-facturas"><summary>Ver ' + f.n_facturas + " factura(s) con IVA pagadas en el mes</summary>" +
                '<div class="dt-facturas__caja"><table><thead><tr><th>Proveedor</th><th>Folio</th><th>Fecha</th><th class="dt-num">Total</th><th class="dt-num">IVA</th></tr></thead><tbody>' +
                f.facturas.map(function (x) {
                    // data-et: en el celular la tabla se vuelve tarjetas y cada importe dice qué es (24-nov-2026, revisión)
                    return "<tr><td>" + esc(x.proveedor) + "</td><td>" + esc(x.folio) + "</td><td>" + esc((x.fecha || "").split("-").reverse().join("/")) + '</td><td class="dt-num" data-et="Total">' +
                        dinero(x.total) + '</td><td class="dt-num" data-et="IVA">' + dinero(x.iva) + "</td></tr>";
                }).join("") + "</tbody></table></div>" + (f.n_facturas > f.facturas.length ? '<p class="dt-nota">Y ' + (f.n_facturas - f.facturas.length) + " más.</p>" : "") + "</details>" : "";
            return '<div class="dt-item"><div class="dt-item__fila"><span class="dt-item__nombre">' + esc(f.nombre) + ' <span class="dt-item__rfc">' + esc(f.rfc) + "</span></span>" + chip + "</div>" +
                // 7-dic-2026 (el dueño): no bloquea; al presentar se pide (o aquí mismo, con «Subir la e.firma»)
                (f.puede && f.falta_efirma ? '<div class="dt-acciones"><span class="dt-item__msj">' + esc(nombreSinEfirma(f)) + "</span>" +
                    '<button type="button" class="fc-btn" data-subir-efirma="' + esc(f.rfc) + '">Subir la e.firma</button></div>' : "") +
                (f.bloqueos.length ? '<ul class="dt-bloqueos">' + f.bloqueos.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul>" : "") +
                (f.avisos.length ? '<ul class="dt-avisos">' + f.avisos.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul>" : "") +
                cajaDescarga(f) + fact +
                (f.puede && f.requiere_ack ? '<label class="ui-check"><input type="checkbox" data-ack="' + esc(f.rfc) + '"> Presentar en ceros de todos modos</label>' : "") + "</div>";
        }).join("") + '</div><p class="ui-ayuda ui-ayuda--error" data-i="error" hidden></p>';
        pie('<button type="button" class="fc-btn" data-i="atras">Cancelar</button><button type="button" class="fc-btn fc-btn--principal" data-i="seguir"></button>');
        q("atras").addEventListener("click", cerrar);           // (pase 49 D3) ya no hay paso 1: se cierra y se vuelve a la tabla
        q("seguir").addEventListener("click", confirmar);
        q("cuerpo").querySelectorAll("[data-ack]").forEach(function (c) { c.addEventListener("change", resumir); });
        // (pase 48 R) «Descargar el mes» y «Volver a revisar»; una que ya se estaba descargando se sigue sola. (pase 48 U) y
        // «Descargar esas facturas»
        var cuerpo = q("cuerpo");
        if (!cuerpo.dataset.escuchaDescargas) {          // (no «data-bajar»: el cuerpo mismo contestaría a closest("[data-bajar]"))
            cuerpo.dataset.escuchaDescargas = "1";
            cuerpo.addEventListener("click", function (ev) {
                var b = ev.target.closest("[data-bajar]");
                if (b && !b.disabled) return bajarMes(b);
                var x = ev.target.closest("[data-facturas]");
                if (x && !x.disabled) return bajarFacturas(x);
                var o = ev.target.closest("[data-rerevisar]");
                if (o && !o.disabled) return volverARevisar(o);
                var se = ev.target.closest("[data-subir-efirma]");
                if (se && !se.disabled) subirDeFila(se.dataset.subirEfirma);
            });
        }
        r.filas.forEach(function (f) { if (f.descarga && f.descarga.estado === "descargando") vigilarDescarga(f.rfc, f.descarga.meses); });
        resumir();
    }
    /* 7-dic-2026 (el dueño): «Subir la e.firma» de una empresa de la revisión; ya subida, la revisión se vuelve a leer (lo marcado
       «de todos modos» se queda si sus avisos son los mismos) y la página también */
    async function subirDeFila(rfc) {
        var f = revision && revision.filas.filter(function (x) { return x.rfc === rfc; })[0];
        if (!f) return;
        if (!(await subirEfirma({ rfc: f.rfc, nombre: f.nombre, yaTenia: f.efirma_guardada }))) return;
        cambio();
        if (dlg && vistaActual === "revision") await volverARevisar(null);
    }
    function repintar() {                              // la misma revisión, sin perder lo marcado «de todos modos»
        var ack = {};
        q("cuerpo").querySelectorAll("[data-ack]").forEach(function (c) { if (c.checked) ack[c.dataset.ack] = 1; });
        pintarRevision();
        q("cuerpo").querySelectorAll("[data-ack]").forEach(function (c) { if (ack[c.dataset.ack]) c.checked = true; });
        resumir();
    }
    function van() {
        var ok = {};
        q("cuerpo").querySelectorAll("[data-ack]").forEach(function (c) { if (c.checked) ok[c.dataset.ack] = 1; });
        return revision.filas.filter(function (f) { return f.puede && (!f.requiere_ack || ok[f.rfc]); });
    }
    function resumir() {
        var v = van(), no = revision.filas.filter(function (f) { return !f.puede; }).length,
            falta = revision.filas.filter(function (f) { return f.puede && f.requiere_ack; }).length - v.filter(function (f) { return f.requiere_ack; }).length;
        // 7-dic-2026 (el dueño): las que no tienen e.firma no frenan a las demás: van las que sí; si ninguna la tiene, al pulsar se pide
        var sinEf = v.filter(function (f) { return f.falta_efirma; }).length, n = (v.length - sinEf) || v.length;
        q("resumen").innerHTML = '<span class="dt-chip dt-chip--ok">Van ' + v.length + "</span>" + (no ? '<span class="dt-chip dt-chip--mal">No se pueden ' + no + "</span>" : "") +
            (falta ? '<span class="dt-chip dt-chip--aviso">Por decidir ' + falta + "</span>" : "") +
            (sinEf && v.length > 1 ? '<span class="dt-chip dt-chip--aviso">Falta la e.firma ' + sinEf + "</span>" : "");
        q("seguir").textContent = v.length ? "Presentar " + n + "…" : "Nada que presentar";
        q("seguir").disabled = !v.length;
    }

    /* Paso 3: tabla + «Revisé la vista previa» + PIN */
    async function confirmar() {
        // 7-dic-2026 (el dueño: «al momento de darle en enviar te pedirá que subas la e.firma, o si ya la tiene pues sí se envía»):
        // si ninguna de las que van tiene su e.firma, se pide subirla (una tras otra) y se sigue al PIN sin volver a empezar; si
        // unas sí y otras no, van las que sí y las demás se quedan con «Falta la e.firma»
        var lista = van(), sin = lista.filter(function (f) { return f.falta_efirma; });
        if (sin.length && sin.length === lista.length) {
            var subio = false;
            for (var i = 0; i < sin.length; i++) {
                if (!(await subirEfirma({ rfc: sin[i].rfc, nombre: sin[i].nombre, yaTenia: sin[i].efirma_guardada }))) {
                    if (subio && dlg) repintar();
                    if (subio) cambio();
                    return;
                }
                sin[i].falta_efirma = "";
                subio = true;
            }
            cambio();
            if (!dlg || vistaActual !== "revision") return;
            repintar();
            lista = van();
        }
        var fuera = lista.filter(function (f) { return f.falta_efirma; });
        lista = lista.filter(function (f) { return !f.falta_efirma; });
        if (!lista.length) return;
        var r = revision, respuesta = null;
        var forzadas = lista.filter(function (f) { return f.requiere_ack; }).map(function (f) { return f.rfc; });
        var resumen = '<p class="fc-identidad__aviso">Se presenta ante el SAT con la e.firma de cada empresa. No se puede deshacer.</p>' +
            '<div class="fc-identidad__tabla"><table><thead><tr><th>Empresa</th><th>RFC</th><th>Periodo</th><th>Declaración</th></tr></thead><tbody>' +
            lista.map(function (f) {
                return "<tr><td>" + esc(f.nombre) + "</td><td>" + esc(f.rfc) + "</td><td>" + esc(r.periodo) + "</td><td>Normal · sin operaciones" + (f.requiere_ack ? " (de todos modos)" : "") + "</td></tr>";
            }).join("") + "</tbody></table></div>" +
            (fuera.length ? '<p class="dt-nota">Sin su e.firma, quedan fuera: ' + esc(fuera.map(function (f) { return f.nombre; }).join(", ")) + ".</p>" : "") +
            '<label class="dt-reviso"><input type="checkbox" id="dt-reviso"> Revisé la vista previa: son las empresas y el mes correctos, y no tuvieron operaciones.</label>';
        var hecho = await Fiscontable.confirmarIdentidad("presentar_declaracion", async function (c) {
            var marca = document.getElementById("dt-reviso");
            if (!marca || !marca.checked) throw new Error("Marca «Revisé la vista previa» para presentar.");
            respuesta = await pedir("/api/declaraciones/diot/presentar", { rfcs: lista.map(function (f) { return f.rfc; }), ejercicio: r.ejercicio, mes: r.mes,
                de_todos_modos: forzadas, revise: true, confirmacion: c });
        }, { titulo: "Presentar " + lista.length + (lista.length === 1 ? " DIOT en ceros" : " DIOT en ceros"), boton: "Presentar " + lista.length, resumen: resumen });
        if (hecho && respuesta) { cargar(); cambio(); avance(respuesta.lote, respuesta); }     // (pase 49 D3) la página ve el lote en curso
    }

    /* Paso 4: avance del robot */
    function avance(lote, d) {
        vistaActual = lote;
        pararDescargas();
        sub("Fiscontable las presenta una por una. Puedes cerrar esta ventana: sigue sola y te avisamos al terminar.");
        q("cuerpo").innerHTML = '<div class="dt-resumen" data-i="resumen"></div><div class="dt-lista" data-i="filas"></div>';
        pie('<button type="button" class="fc-btn" data-i="detener">Detener las que faltan</button><button type="button" class="fc-btn fc-btn--principal" data-i="listo">Cerrar</button>');
        q("listo").addEventListener("click", cerrar);
        q("detener").addEventListener("click", async function () {
            var b = this;
            var si = await Fiscontable.confirmar({ titulo: "¿Detener las que faltan?", texto: "La que se está presentando termina; las demás ya no se presentan.", si: "Detener", peligro: true });
            if (!si) return;
            b.disabled = true;
            try { pintarAvance(await pedir("/api/declaraciones/diot/lote/" + encodeURIComponent(lote) + "/detener", {})); } catch (e) { Fiscontable.avisar(e.message); b.disabled = false; }
        });
        escucharAcciones(q("filas"));
        if (d) pintarAvance(d);
        var vuelta = async function () {
            try { pintarAvance(await pedir("/api/declaraciones/diot/lote/" + encodeURIComponent(lote))); } catch (e) { /* reintenta en la siguiente vuelta */ }
        };
        vuelta();
        clearInterval(sondeo);
        sondeo = setInterval(vuelta, 3000);
    }
    function pintarAvance(d) {
        if (!dlg) return;
        var c = d.conteo || {};
        q("resumen").innerHTML = '<span class="dt-chip">' + esc(d.periodo) + '</span><span class="dt-chip dt-chip--ok">Presentadas ' + (c.enviado || 0) + "</span>" +
            ((c.pendiente || 0) + (c.en_curso || 0) ? '<span class="dt-chip dt-chip--va">Faltan ' + ((c.pendiente || 0) + (c.en_curso || 0)) + "</span>" : "") +
            ((c.revisar || 0) + (c.error || 0) + (c.detenido || 0) + (c.no_presentada || 0) ? '<span class="dt-chip dt-chip--mal">Para revisar ' +
                ((c.revisar || 0) + (c.error || 0) + (c.detenido || 0) + (c.no_presentada || 0)) + "</span>" : "") +
            (c.verificando ? '<span class="dt-chip dt-chip--va">Buscándola en el SAT ' + c.verificando + "</span>" : "");
        // 24-nov-2026 (a2dec): una casilla a medio marcar no se borra con el sondeo de cada 3 segundos
        if (!q("filas").querySelector("[data-revisada]:checked")) q("filas").innerHTML = d.filas.map(filaHtml).join("");
        q("detener").hidden = !(c.pendiente);
        if (!d.en_curso) {
            clearInterval(sondeo); sondeo = null;
            // 24-nov-2026 (revisión): solo dice que los acuses quedaron guardados si de verdad quedaron (acuse_id)
            var sinAcuse = d.filas.filter(function (f) { return f.estado === "enviado" && !f.acuse_id; }).length;
            sub(!c.enviado ? (c.ya_presentada ? "Terminó: ya estaban presentadas en el SAT; no se envió ninguna." : "Terminó sin presentar ninguna.") :
                sinAcuse ? "Terminó. " + sinAcuse + (sinAcuse === 1 ? " acuse no se pudo guardar: bájalo" : " acuses no se pudieron guardar: bájalos") + " en el SAT (Impresión de acuse)." :
                "Terminó. Los acuses quedaron en Declaraciones presentadas, en «Declaraciones guardadas» de cada empresa.");
            cargar();
            window.dispatchEvent(new CustomEvent("fiscontable:diot-terminada"));
            cambio();
        }
    }

    window.addEventListener("pagehide", function () { clearInterval(sondeo); pararDescargas(); });
    window.addEventListener("online", function () { if (sinRed) cargar(); });
    // (pase 49 D3) lo que la página usa; sin permiso (o sin el módulo) el servidor dice que no y la página dice por qué
    window.FcDiot = {
        info: function () { return info; },
        cargar: cargar,
        revisar: function (rfcs, ejercicio, mes) { return abrir(function () { revisar(rfcs, ejercicio, mes); }); },
        lote: function (lote) { return abrir(function () { avance(lote); }); },
        pendientes: function () { return abrir(verPendientes); },
        subirEfirma: subirEfirma
    };
    // (pase 49 D3) la primera lectura la pide la página (declarar.js, FcDiot.cargar)
})();
