/*
 * admin/servidores-admin.js — Sistema › Estado › tarjeta «Servidores» (solo admin). 20-nov-2026, el dueño: «lo nuevo en un solo lugar».
 *   Quién atiende ahora (la Vostro, la VPS en solo lectura o la VPS trabajando), la última copia a la VPS, la versión del
 *   código de las dos máquinas, la corriente de la Vostro, la llave del relevo y los dos interruptores (solo de lectura, con
 *   enlace a Tareas automáticas, donde se cambian). Un solo botón: «Copiar ahora a la VPS» (con tu PIN).
 *   Se carga aparte de las demás tarjetas (/api/admin/sistema/servidores, sin ssh): si tarda o falla, no detiene la pantalla.
 * 7-dic-2026 (pase 49 E2, docs/prd/dos_servidores.md etapa 2): arriba de «Última copia a la VPS», la línea «Copia casi al
 *   momento» (copia.copia_viva: estado, etiqueta y detalle que arma el backend; herramientas/servidores/copia_viva.py).
 * 16-dic-2026 (dos servidores, etapa 3, «el árbitro, solo mirando»): dos renglones a lo ancho, «Árbitro (solo mirando)» (qué
 *   diría el árbitro de Cloudflare y si coincide con lo que hizo el vigilante: s.arbitro, lo arma modulos/admin/arbitro.py) y,
 *   si hubo cambios en los últimos 7 días, «Al cambiar de máquina» (con los trámites que la otra tenía a medias). Un backend
 *   de antes no trae s.arbitro: no se pintan.
 * 17-dic-2026 (etapa 4, «el permiso manda»): el renglón se llama como diga el backend (s.arbitro.titulo: «Árbitro (manda)» o
 *   «Árbitro (solo mirando)») y tiene tres estados más: con_permiso, espera y sin_permiso.
 * 17-dic-2026 (etapa 5, «la VPS toma todo»): con s.arbitro.toma_todo (solo con el permiso mandando), el renglón «La VPS toma todo»
 *   (prendido/apagado, si la VPS atiende con todo y qué espera a la Vostro), «La Vostro» (al día: jala la base de la VPS; lo que solo
 *   tenía ella) y «Regreso a la Vostro» (solo, o el botón «Regresar ya» con el PIN del administrador, solo en la VPS con todo). La copia
 *   casi al momento tiene un estado más: «Jalando de la VPS». Un backend de antes no trae toma_todo: no se pinta.
 * 18-dic-2026 (el dueño: lo que la Vostro no alcanzó a copiar regresa solo): con s.recuperacion (core/recuperacion.py, solo en la Vostro),
 *   el renglón «Lo que la Vostro no alcanzó a copiar» (lo que regresó solo la última vez) y, si hay, «Por revisar (N)»: lo que cambió en
 *   los dos lados y NO se pisó, cada uno con «Regresar este» / «Descartar» (administrador y PIN: «recuperar_renglon»). La lista va en
 *   una caja de alto fijo con su barra (nada de listas que crecen hacia abajo) y trae a lo más 30; el renglón dice cuántas hay.
 * 18-dic-2026 (el dueño aprobó Litestream): con c.litestream, debajo de «Copia casi al momento» el renglón «Réplica de la base
 *   (Litestream)»: al día (cuántos segundos de cambios la VPS todavía no tiene), atrasada, caído (la base viaja con sqlite3_rsync
 *   mientras tanto) o apagado (COPIA_BASE=rsync). Un renglón más de la misma lista: la tarjeta no es una ventana que se abra.
 * 21-dic-2026 (el dueño: la VPS tenía el kernel nuevo instalado y nadie sabía que pedía reinicio): con s.reinicio (core/reinicio_maquina),
 *   el renglón «Reinicio de la máquina», a lo ancho, después de «Interruptores»: «Vostro: al día · VPS: pide reinicio» y, solo si pide,
 *   desde cuándo, qué lo pide y el comando. Solo avisa: nada reinicia solo.
 */
(function () {
    "use strict";
    var caja = document.getElementById("tarjeta-servidores");
    if (!caja) return;
    var API = Fiscontable.API, esc = Fiscontable.escapar, ZONA = "America/Mexico_City";

    function horaCentro(iso) {
        if (!iso) return "";
        var s = String(iso);
        if (!/[zZ]|[+-]\d\d:\d\d$/.test(s)) s += "Z";            // lo que viene sin zona es UTC (la marca de la copia)
        var d = new Date(s);
        if (isNaN(d)) return "";
        return d.toLocaleString("es-MX", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: ZONA });
    }
    function chip(texto, tono) { return '<span class="srv-chip srv-chip--' + (tono || "gris") + '">' + esc(texto) + "</span>"; }
    function fila(etiqueta, valor, nota, clase) {
        return '<div class="srv-fila' + (clase ? " " + clase : "") + '"><dt>' + esc(etiqueta) + "</dt><dd>" + valor +
            (nota ? '<small>' + nota + "</small>" : "") + "</dd></div>";
    }

    function pintar(s) {
        var a = s.atiende || {}, c = s.copia || {}, v = s.version || {}, luz = s.corriente || {}, ll = s.llave || {}, i = s.interruptores || {};
        var tonoAtiende = a.clave === "vostro" ? "ok" : (a.clave === "vps_trabaja" || a.clave === "vps_todo") ? "azul" : "aviso";
        var copia = c.error ? chip("No se pudo leer", "mal")
            : !c.instalado ? chip("Sin copias automáticas", "aviso")
            : c.copiando ? chip("Copiando ahora…", "azul")
            : c.ultima_ok ? esc(horaCentro(c.ultima_ok)) + " " + (c.fallos ? chip("La última falló", "mal") : chip("Salió bien", "ok"))
            : chip("Todavía sin copias", "aviso");
        // 7-dic-2026 (pase 49 E2): la copia casi al momento (cada 10 s); si no está instalada, lo dice en gris. En la VPS (o con
        // un backend de antes) no viene: no se pinta el renglón
        var cv = c.copia_viva || {};
        var TONO_VIVA = { al_dia: "ok", atrasada: "mal", detenida: "mal", pausada: "azul", apagada: "gris", sin_instalar: "gris", jala: "azul" };
        var viva = cv.etiqueta ? chip(cv.etiqueta, TONO_VIVA[cv.estado] || "gris") : chip("No se pudo leer", "mal");
        var notaViva = esc(cv.detalle || cv.texto || "");
        // 18-dic-2026 (Litestream): la réplica de la base al momento y la edad de lo que la VPS todavía no tiene. Solo si el backend
        // la manda (c.litestream: COPIA_BASE=litestream o ya se usó); un backend de antes no la trae: no se pinta
        var lsr = c.litestream || null;
        var TONO_LS = { al_dia: "ok", atrasada: "aviso", caido: "mal", apagado: "gris", sin_datos: "gris", error: "mal" };
        var filaLs = !lsr ? "" : fila("Réplica de la base (Litestream)", chip(lsr.etiqueta || "No se pudo leer", TONO_LS[lsr.estado] || "gris"),
            esc(lsr.detalle || ""));
        var notaCopia = c.fallos ? esc(c.fallos + " intento(s) fallido(s): " + (c.ultimo_error || "")) : (c.nota ? esc(c.nota) : "Hora del centro");
        var version = (v.vostro ? 'Vostro <code>' + esc(v.vostro) + "</code>" : "Vostro: sin revisar") + " · " +
            (v.vps ? 'VPS <code>' + esc(v.vps) + "</code>" : "VPS: sin revisar") + " " +
            (v.coinciden === true ? chip("Coinciden", "ok") : v.coinciden === false ? chip("Distintas", "aviso") : chip("Sin revisar", "gris"));
        var notaVersion = v.aviso ? "⚠ " + esc(v.aviso) : v.vps_desde ? "La de la VPS es la de la última copia (" + esc(horaCentro(v.vps_desde)) + ")." :
            "La de la VPS se sabe con la siguiente copia.";
        var corriente = luz.estado === "sin_datos" ? chip("Sin datos", "gris") : (luz.alerta ? chip("Atención", "mal") : chip("Bien", "ok"));
        var llave = (ll.relevo ? chip("Relevo prendido", "ok") : chip("Relevo apagado", "gris")) + " " +
            (ll.estado === "ok" ? chip("Vigilante: bien", "ok") : ll.estado === "sin_configurar" ? chip("Vigilante sin configurar", "gris") : chip("Vigilante: no pudo revisar", "mal"));
        var notaLlave = (ll.ultima_lectura ? "Última lectura de la llave: " + esc(horaCentro(ll.ultima_lectura.momento || ll.ultima_lectura)) +
            (ll.ultima_lectura.nivel ? " (" + esc(ll.ultima_lectura.nivel) + ")" : "") : "Sin lecturas de la llave registradas.") +
            (ll.urgentes_7d ? " · <b>" + esc(ll.urgentes_7d) + " URGENTE(S) en 7 días</b>" : "");
        var sw = function (prendido, nombre) { return '<span class="srv-sw' + (prendido ? " srv-sw--on" : "") + '" aria-label="' + esc(nombre + ": " + (prendido ? "prendido" : "apagado")) + '"><i></i>' + esc(nombre) + "</span>"; };
        var u = s.ultimo_trabajo || {};
        // 16-dic-2026 (etapa 3): el árbitro, solo mirando
        var ar = s.arbitro || null;
        var TONO_ARB = { coinciden: "ok", desfase: "azul", diferencia: "mal", forzado: "gris", aviso_apagado: "azul", sin_arbitro: "aviso",
                         sin_vigilante: "aviso", sin_senales: "mal", sin_comparar: "gris", sin_instalar: "gris", error: "mal",
                         con_permiso: "ok", espera: "azul", sin_permiso: "mal" };
        var filasArbitro = !ar ? "" :
            fila(ar.titulo || "Árbitro (solo mirando)", chip(ar.etiqueta || "No se pudo leer", TONO_ARB[ar.estado] || "gris"), esc(ar.detalle || ""), "srv-fila--ancha") +
            (ar.al_cambiar && ar.al_cambiar.texto ? fila("Al cambiar de máquina", chip(ar.al_cambiar.cambios + (ar.al_cambiar.cambios === 1 ? " cambio" : " cambios") +
                " en 7 días", "gris"), esc(ar.al_cambiar.texto), "srv-fila--ancha") : "");
        // 17-dic-2026 (etapa 5): la VPS toma todo
        var tt = (ar && ar.toma_todo) || null;
        var TONO_TT = { apagado: "gris", listo: "ok", vps_todo: "azul", sin_llave: "mal", error: "mal" };
        var TONO_VOS = { al_dia: "ok", atrasada: "aviso", sin_senales: "mal" };
        var filasTodo = !tt ? "" :
            fila("La VPS toma todo", chip(tt.etiqueta || "—", TONO_TT[tt.estado] || "gris"), esc(tt.detalle || ""), "srv-fila--ancha") +
            (tt.vostro ? fila("La Vostro", chip(tt.vostro.etiqueta || "—", TONO_VOS[tt.vostro.estado] || "gris"), esc(tt.vostro.detalle || ""), "srv-fila--ancha") : "") +
            (tt.regreso ? fila("Regreso a la Vostro", (tt.boton ? '<button type="button" class="srv-btn" id="srv-regresar">Regresar ya</button>' : chip("En curso", "azul")),
                esc(tt.regreso), "srv-fila--ancha") : "");
        // 18-dic-2026: lo que la Vostro no alcanzó a copiar antes de caerse
        var rec = s.recuperacion || null, filasRec = "";
        if (rec && rec.error) filasRec = fila("Lo que la Vostro no alcanzó a copiar", chip("No se pudo leer", "mal"), esc(rec.error), "srv-fila--ancha");
        else if (rec) {
            var ul = rec.ultima || null;
            filasRec = fila("Lo que la Vostro no alcanzó a copiar",
                rec.en_curso ? chip("Regresando…", "azul") : !ul ? chip("Sin recuperaciones", "gris") :
                    ul.estado === "hecha" ? chip("Regresó solo", "ok") : chip("No se pudo (se reintenta sola)", "mal"),
                ul ? esc((ul.termino ? horaCentro(ul.termino) + " · " : "") + (ul.texto || "") +
                    (ul.notas && ul.notas.length ? " Notas: " + ul.notas.join("; ") + "." : "") +
                    " Base de antes: datos/.antes/" + (ul.antes || "") + " (30 días).") : "", "srv-fila--ancha");
            if (rec.pendientes) {
                var items = (rec.por_revisar || []).map(function (x) {
                    return '<li class="srv-rev__item" data-rec="' + esc(x.id) + '"><div class="srv-rev__txt"><b>' + esc(x.descripcion || x.que) + "</b>" +
                        "<span>" + esc(x.motivo || "") + (x.columnas && x.columnas.length ? " Cambió: " + esc(x.columnas.slice(0, 8).join(", ")) +
                        (x.columnas.length > 8 ? "…" : "") + "." : "") + "</span></div>" +
                        '<div class="srv-rev__btns"><button type="button" class="srv-btn" data-rec-accion="regresar">Regresar este</button>' +
                        '<button type="button" class="srv-btn" data-rec-accion="descartar">Descartar</button></div></li>';
                }).join("");
                filasRec += fila("Por revisar (" + rec.pendientes + ")", '<ul class="srv-rev">' + items + "</ul>",
                    "Cambiaron en la Vostro (antes de caerse) y también en la VPS: no se pisó nada. «Regresar este» pone lo de la Vostro; " +
                    "«Descartar» deja lo de ahora." + (rec.pendientes > (rec.por_revisar || []).length ? " Se ven las primeras " +
                    (rec.por_revisar || []).length + "." : ""), "srv-fila--ancha");
            }
        }
        // 21-dic-2026 (el dueño): si la Vostro o la VPS piden reinicio (un kernel o una librería de base nuevos solo entran al
        // reiniciar). Siempre a lo ancho y siempre presente (con «Al día»), para que la tarjeta no cambie de forma entre un estado y
        // otro; solo cuando pide, la nota dice desde cuándo, qué y el comando. Un backend de antes no trae s.reinicio: no se pinta.
        var rb = s.reinicio || null, filaReinicio = "";
        if (rb && rb.error) filaReinicio = fila("Reinicio de la máquina", chip("No se pudo leer", "mal"), esc(rb.error), "srv-fila--ancha srv-reinicio");
        else if (rb) {
            var TONO_RB = { pide: "aviso", avisos: "aviso", al_dia: "ok", sin_revisar: "gris", sin_datos: "gris" };
            var maquinas = [["Vostro", rb.vostro || {}], ["VPS", rb.vps || {}]];
            var chips = maquinas.map(function (m) {
                var et = String(m[1].etiqueta || "Sin revisar");
                return chip(m[0] + ": " + et.charAt(0).toLowerCase() + et.slice(1), TONO_RB[m[1].estado] || "gris");
            }).join(" ");
            var notas = maquinas.filter(function (m) { return m[1].detalle || m[1].comando; }).map(function (m) {
                return "<b>" + esc(m[0]) + ":</b> " + esc(m[1].detalle || "") + (m[1].comando ? " " + esc(m[1].como || "") +
                    ' <code class="srv-cmd">' + esc(m[1].comando) + "</code>" : "");
            });
            filaReinicio = fila("Reinicio de la máquina", chips, notas.length ? notas.join("<br>") :
                "Ninguna pide reinicio. La VPS se revisa cada hora" + (rb.vps && rb.vps.revisado_en ? " (última: " + esc(horaCentro(rb.vps.revisado_en)) + ")" : "") + ".",
                "srv-fila--ancha srv-reinicio");
        }
        caja.innerHTML = '<div class="srv-cabeza"><p class="srv-titulo">Servidores</p>' +
            '<button type="button" class="srv-btn" id="srv-copiar"' + (c.copiando || a.clave !== "vostro" ? " disabled" : "") + ">Copiar ahora a la VPS</button></div>" +
            '<dl class="srv-lista">' +
            fila("Quién atiende ahora", chip(a.texto || "—", tonoAtiende)) +
            (c.copia_viva ? fila("Copia casi al momento", viva, notaViva) : "") + filaLs +
            fila("Última copia a la VPS", copia, notaCopia) +
            fila("Versión del código", version, notaVersion) +
            fila("Corriente de la Vostro", corriente, esc(luz.texto || "")) +
            fila("Llave del relevo", llave, notaLlave) +
            fila("Interruptores", sw(i.relevo, "Relevo de la VPS") + sw(i.vps_trabaja, "La VPS trabaja cuando la Vostro cae"),
                 '<a href="#" id="srv-a-tareas">Se cambian en Tareas automáticas</a>' +
                 (u.noche ? " · Lo último que hizo la VPS: " + esc((u.resumen || "").replace(/^Lo que hizo la VPS con la Vostro caída /, "")) : "")) +
            filaReinicio + filasArbitro + filasTodo + filasRec +
            '</dl><p class="srv-msj" id="srv-msj" role="status"></p>';
        document.getElementById("srv-a-tareas").addEventListener("click", function (ev) {
            ev.preventDefault();
            var b = document.querySelector('#sub-sistema [data-sub="tareas"]');
            if (b) b.click();
            setTimeout(function () { var x = document.querySelector("[data-vps-trabaja]"); if (x) x.scrollIntoView({ block: "center" }); }, 600);
        });
        Array.prototype.forEach.call(caja.querySelectorAll("[data-rec-accion]"), function (b) {
            b.addEventListener("click", async function (ev) {
                var boton = ev.currentTarget, m = document.getElementById("srv-msj");
                var li = boton.closest("[data-rec]"), id = li.getAttribute("data-rec"), accion = boton.getAttribute("data-rec-accion");
                var que = (li.querySelector("b") || {}).textContent || "";
                Array.prototype.forEach.call(li.querySelectorAll("button"), function (x) { x.disabled = true; });
                try {
                    var hecho = await Fiscontable.confirmarIdentidad("recuperar_renglon", async function (conf) {
                        var r = await fetch(API + "/api/admin/sistema/servidores/recuperacion/" + encodeURIComponent(id), { method: "POST",
                            credentials: "include", headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ accion: accion, confirmacion: conf }) });
                        if (!r.ok) throw new Error(await Fiscontable.leerError(r));
                        var d = await r.json();
                        m.textContent = "✓ " + d.mensaje; m.className = "srv-msj srv-msj--ok";
                        return d;
                    }, { titulo: accion === "regresar" ? "Regresar lo de la Vostro" : "Descartar lo de la Vostro",
                         boton: accion === "regresar" ? "Regresar este" : "Descartar",
                         resumen: "<p>" + esc(que) + ": " + (accion === "regresar" ? "se pone lo que tenía la Vostro antes de caerse, encima de lo de ahora."
                             : "se queda lo de ahora; lo de la Vostro sigue en la base de antes 30 días.") + "</p>" });
                    if (hecho) cargar();
                } catch (e) { m.textContent = e.message; m.className = "srv-msj srv-msj--mal"; }
                Array.prototype.forEach.call(li.querySelectorAll("button"), function (x) { x.disabled = false; });
            });
        });
        var btnReg = document.getElementById("srv-regresar");
        if (btnReg) btnReg.addEventListener("click", async function (ev) {
            var b = ev.currentTarget, m = document.getElementById("srv-msj");
            b.disabled = true;
            try {
                var hecho = await Fiscontable.confirmarIdentidad("regresar_vostro", async function (conf) {
                    var r = await fetch(API + "/api/admin/sistema/servidores/regresar", { method: "POST", credentials: "include",
                        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirmacion: conf }) });
                    if (!r.ok) throw new Error(await Fiscontable.leerError(r));
                    var d = await r.json();
                    m.textContent = "✓ " + d.mensaje; m.className = "srv-msj srv-msj--ok";
                    return d;
                }, { titulo: "Regresar ya a la Vostro", boton: "Regresar ya",
                     resumen: "<p>Sin esperar la hora ni a que nadie esté trabajando: la VPS deja de escribir, espera lo que está en curso y " +
                         "le pasa el servicio a la Vostro en cuanto esté al día. Habrá un minuto de «Reconectando…» para todos.</p>" });
                if (hecho) setTimeout(cargar, 5000);
            } catch (e) { m.textContent = e.message; m.className = "srv-msj srv-msj--mal"; }
            b.disabled = false;
        });
        document.getElementById("srv-copiar").addEventListener("click", async function (ev) {
            var b = ev.currentTarget, m = document.getElementById("srv-msj");
            b.disabled = true;
            try {
                var hecho = await Fiscontable.confirmarIdentidad("copiar_vps", async function (conf) {
                    var r = await fetch(API + "/api/admin/sistema/servidores/copiar", { method: "POST", credentials: "include",
                        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirmacion: conf }) });
                    if (!r.ok) throw new Error(await Fiscontable.leerError(r));
                    var d = await r.json();
                    m.textContent = "✓ " + d.mensaje; m.className = "srv-msj srv-msj--ok";
                    return d;
                }, { titulo: "Copiar ahora a la VPS", boton: "Copiar ahora",
                     resumen: "<p>Manda ya a la VPS la copia de la base, los documentos y el código (la misma de cada 5 a 10 minutos)" +
                         (cv.instalada ? ", y una pasada de la copia casi al momento" : "") + ".</p>" });
                if (hecho) setTimeout(cargar, 5000);
            } catch (e) { m.textContent = e.message; m.className = "srv-msj srv-msj--mal"; }
            b.disabled = false;
        });
    }

    async function cargar() {
        if (!caja.firstChild) caja.innerHTML = '<p class="srv-titulo">Servidores</p><p class="srv-nota">Sin revisar todavía…</p>';
        var listo = false;
        var reloj = setTimeout(function () { if (!listo) caja.querySelector(".srv-nota") && (caja.querySelector(".srv-nota").textContent = "Sin revisar (el servidor tarda en contestar)."); }, 4000);
        try {
            var r = await fetch(API + "/api/admin/sistema/servidores", { credentials: "include" });
            if (!r.ok) throw new Error(await Fiscontable.leerError(r));
            pintar(await r.json());
        } catch (e) {
            caja.innerHTML = '<p class="srv-titulo">Servidores</p><p class="srv-nota srv-nota--mal">Sin revisar: ' + esc(e.message) + "</p>";
        } finally { listo = true; clearTimeout(reloj); }
    }

    // admin.js avisa cada vez que carga Sistema (al abrir la pestaña y con «Actualizar»)
    window.addEventListener("fiscontable:sistema", cargar);
    if (document.getElementById("panel-sistema") && !document.getElementById("panel-sistema").hidden) cargar();
})();
