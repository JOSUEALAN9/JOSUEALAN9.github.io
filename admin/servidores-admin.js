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
 * 21-dic-2026 (docs/prd/llave_vostro.md): con s.llave_vostro, después de «Interruptores», el renglón «Llave maestra de la Vostro»: en
 *   archivo (como hoy, en gris), del Vault de Oracle (bien), del chip TPM porque Oracle no contestó o la negó (aviso), del chip porque
 *   Oracle trae otra llave o la base no la reconoce (falla), el ensayo del chip o «solo Oracle» (azul); con la huella, desde cuándo y la
 *   copia del chip. Si atiende la VPS, «Sin revisar» (solo lo sabe la Vostro). Con aviso del llavero va a lo ancho.
 * 21-dic-2026 (diagnóstico de ransomware, el dueño: «investigar, hacer pruebas»): con s.restauracion (modulos/admin/restauracion.py), el
 *   renglón «Prueba de restauración», a lo ancho, después de «Reinicio de la máquina»: cuándo fue la última, qué se probó, Bien / Falla
 *   y el porqué, y el botón «Probar restaurar» (administrador y PIN; solo si el servidor lo ofrece). Mientras corre dice en qué paso va y
 *   la tarjeta se vuelve a leer sola cada 10 s (solo repinta si algo cambió). Siempre presente, para que la tarjeta no cambie de forma.
 *   (Revisión de Fable) Lo que se vuelve a leer solo cambia ESE renglón, en su lugar: no repinta la tarjeta (se llevaba el mensaje de
 *   otro botón, el foco y lo que estuviera a medio confirmar), un sondeo que falla no la borra (se reintenta) y, mientras corre, el
 *   texto del paso tiene su alto reservado (no brinca lo de abajo cada 10 s, tampoco a 360 px).
 * 21-dic-2026 (dos servidores, etapa 6, «la VPS factura»; docs/prd/etapa6_facturar_vps.md): con s.factura_vps.prendida (lo arma
 *   core/factura_vps.tarjeta; sin la marca de la etapa 6 viene {prendida: false} y no se pinta nada nuevo), cuatro renglones a lo ancho:
 *   «La VPS factura» (sí/no y por qué; si la copia iba atrasada al entrar, «Abrir facturar» con el PIN del administrador), «Modo
 *   cauteloso» (hasta cuándo, «Terminar ya» con PIN; o «sin modo cauteloso»), «Folios saltados» y «Emitidas en el SAT que no están en
 *   Facturar» (las dos listas en una caja de alto fijo, como «Por revisar»: nada que crezca hacia abajo), más «Saldo de timbres» si ya se
 *   revisó después de la caída. Solo el administrador ve esta tarjeta: aquí sí dice «VPS» y «Vostro».
 *   (Revisión) «Folios saltados», «Emitidas…» y «Saldo de timbres» van en celdas, lado a lado (no cada una a lo ancho): con las tres a lo
 *   ancho la tarjeta pasaba de 900 a 1,620 px de alto en la computadora. En el celular (una columna) siguen una debajo de otra.
 * 22-dic-2026 (el dueño: «Que presente la VPS»; etapa 6, B7): una celda más, «Presentar ISN y estatales»: qué está prendido, la apertura de una
 *   sola vez para el ensayo (qué es y cuántos minutos le quedan) y cómo quedó la última; «Abrir para el ensayo» (qué, RFC, año, mes y el
 *   PIN) solo cuando la VPS atiende con todo. Los minutos se cambian en su lugar, sin repintar la tarjeta.
 *   (Revisión) Los minutos se cuentan con lo que FALTA según el servidor (`quedan_s`), no con el reloj del celular; al llegar a cero la tarjeta
 *   se vuelve a pedir sola (antes se quedaba en «Abierto una vez · ya venció» hasta recargar). El año se revisa antes de mandarlo (con letras, el
 *   servidor contestaba «código 422»).
 *   «Apagar presentar» (PIN) cierra ISN y estatales en la VPS en el momento; solo cierra (core/candado_presenta).
 */
(function () {
    "use strict";
    var caja = document.getElementById("tarjeta-servidores");
    if (!caja) return;
    var API = Fiscontable.API, esc = Fiscontable.escapar, ZONA = "America/Mexico_City";

    function horaCentro(iso) {
        if (!iso) return "";
        if (typeof iso === "number") iso = new Date(iso * 1000).toISOString();   // segundos desde 1970 (p. ej. llave_vostro.desde)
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

    // 21-dic-2026 (docs/prd/llave_vostro.md): «Llave maestra de la Vostro», de dónde la sacó al arrancar (s.llave_vostro, lo arma
    // core/llave_vostro.estado; la clave del caso viene en «estado»; con «archivo» solo trae «modo»). Un backend de antes no la trae: no
    // se pinta. Bien o en gris va en una celda como las demás; lo demás (aviso, falla o un ajuste fuera de lo normal, con su texto más
    // largo) a lo ancho, para no estirar una fila de tres.
    var LLAVE = {
        archivo: ["gris", "En archivo (como siempre)", "Se puede pasar al llavero (Vault y chip TPM): docs/LLAVE_VOSTRO.md."],
        otra_maquina: ["gris", "Sin revisar: atiende la VPS", "Esto solo lo sabe la Vostro: se ve cuando ella atiende."],
        vault: ["ok", "Del Vault de Oracle", ""],
        vault_solo: ["azul", "Del Vault de Oracle (sin el chip)", "Solo Oracle (FISCONTABLE_LLAVERO_ORDEN=boveda): si no contesta, Fiscontable espera."],
        vault_copia_atras: ["aviso", "Del Vault · copia del chip atrasada", ""],
        vault_sin_copia: ["aviso", "Del Vault · sin copia en el chip", "Si Oracle falla, Fiscontable no arranca: corre llavero.sh --revisar (docs/LLAVE_VOSTRO.md).", true],
        tpm_solo: ["azul", "Del chip TPM (ensayo)", "Ensayo del paso 4 (FISCONTABLE_LLAVERO_ORDEN=tpm): al terminar, quita ese renglón y reinicia."],
        tpm_sin_oracle: ["aviso", "Del chip TPM: Oracle no contestó", "Arrancó con la copia del chip; el siguiente arranque prueba Oracle otra vez."],
        tpm_negada: ["aviso", "Del chip TPM: Oracle la negó", "Si no quitaste tú el permiso, revisa en Oracle el usuario fiscontable-vostro-llave.", true],
        tpm_otra_llave: ["mal", "Del chip TPM: Oracle trae otra llave", "Si alguien entró a tu cuenta de Oracle, primero corta la llave de API (docs/LLAVE_VOSTRO.md, «Si algo pasa»)."],
        otra_llave: ["mal", "No es la llave de esta base: solo lectura", "Ningún secreto guardado lleva esta huella: no se escribe nada con ella. Para volver a la llave de tu gestor: llavero.sh --recuperar."],
        desconocido: ["aviso", "No se sabe de dónde llegó", ""],
        error: ["mal", "No se pudo leer", ""]
    };
    var COPIA_CHIP = { al_dia: "Copia en el chip: al día", resellada: "Copia en el chip: puesta al día en este arranque",
                       atras: "Copia en el chip: atrasada (la de antes sigue igual)", falta: "Sin copia en el chip", no_abre: "La copia del chip no abre" };
    function filaLlaveVostro(lv) {
        if (!lv || typeof lv !== "object") return "";
        var clave = lv.estado || (lv.modo === "archivo" ? "archivo" : lv.modo === "?" ? "error" : "desconocido");
        var caso = LLAVE[clave] || LLAVE.desconocido;
        var tono = caso[0], aviso = String(lv.aviso || "").trim().replace(/^Llave del TPM: /, ""), partes = [];
        if (aviso && tono === "ok") tono = "aviso";             // un aviso que no cambió el caso (p. ej. el modo v1 en el secreto)
        if (lv.modo === "llavero") {
            if (lv.huella) partes.push("Huella <code>" + esc(lv.huella) + "</code>");
            if (lv.desde) partes.push("llegó al arrancar, " + esc(horaCentro(lv.desde)));
            if (lv.tpm && COPIA_CHIP[lv.tpm] && clave.indexOf("tpm") !== 0) partes.push(esc(COPIA_CHIP[lv.tpm]));
            if (lv.transicion) partes.push("la línea del archivo sigue puesta hasta el paso 5");
        }
        var nota = partes.join(" · ");
        if (nota && !/\.$/.test(nota)) nota += ".";
        if (aviso) nota += (nota ? " " : "") + "⚠ " + esc(aviso) + (/[.!?»)]$/.test(aviso) ? "" : ".");
        else if (clave === "desconocido" || clave === "error") nota += (nota ? " " : "") + esc(lv.texto || "");
        if (caso[2] && !(caso[3] && aviso)) nota += (nota ? " " : "") + esc(caso[2]);   // (caso[3]: el aviso del llavero ya lo dice)
        var titulo = clave === "vault_sin_copia" && lv.tpm === "no_abre" ? "Del Vault · la copia del chip no abre" : caso[1];
        return fila("Llave maestra de la Vostro", chip(titulo, tono), nota, tono === "ok" || tono === "gris" ? "" : "srv-fila--ancha");
    }

    // 21-dic-2026: «Prueba de restauración» (el simulacro: la foto de ayer de la VPS, unos archivos y Drive, sin tocar lo que está en uso)
    var TONO_RES = { bien: "ok", falla: "mal", vieja: "mal", no_corrio: "aviso", corriendo: "azul", sin_pruebas: "gris",
                     otra_maquina: "gris", sin_instalar: "gris", error: "mal" };
    function filaRestauracion(r) {
        if (!r || typeof r !== "object") return "";
        var corre = r.estado === "corriendo";
        var boton = (r.boton || corre) ? ' <button type="button" class="srv-btn" id="srv-restaurar"' + (corre ? " disabled" : "") +
            ">Probar restaurar</button>" : "";
        var nota = esc(r.texto || "") + (r.boton && r.proxima && r.estado !== "sin_pruebas" ? " Siguiente: " + esc(r.proxima) + "." : "");
        ultimaFilaRes = fila("Prueba de restauración", chip(r.etiqueta || "—", TONO_RES[r.estado] || "gris") + boton, nota,
                             "srv-fila--ancha srv-restaura" + (corre ? " srv-restaura--corre" : ""));
        return ultimaFilaRes;
    }
    function enlazarRestaurar() {
        var btnRes = document.getElementById("srv-restaurar");
        if (btnRes) btnRes.addEventListener("click", async function (ev) {
            var b = ev.currentTarget, m = document.getElementById("srv-msj");
            b.disabled = true;
            try {
                var hecho = await Fiscontable.confirmarIdentidad("probar_restaurar", async function (conf) {
                    var r = await fetch(API + "/api/admin/sistema/servidores/probar-restaurar", { method: "POST", credentials: "include",
                        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirmacion: conf }) });
                    if (!r.ok) throw new Error(await Fiscontable.leerError(r));
                    var d = await r.json();
                    m.textContent = "✓ " + d.mensaje; m.className = "srv-msj srv-msj--ok";
                    return d;
                }, { titulo: "Probar restaurar", boton: "Probar ahora",
                     resumen: "<p>Trae a una carpeta temporal de la Vostro la foto de la base de ayer y unos archivos de la VPS, revisa que " +
                         "abran y estén enteros, y que la copia de Google Drive y su índice se lean. No toca nada de lo que está en uso y la " +
                         "carpeta se borra al terminar.</p><p>Tarda unos minutos (casi todo es traer la base). El resultado sale en esta tarjeta.</p>" });
                // solo se vuelve a leer este renglón: el «✓ empezó» de abajo se queda y nada más se mueve
                if (hecho) { desdeRes = Date.now(); clearTimeout(relojRes); relojRes = setTimeout(sondear, 1500); return; }
            } catch (e) { m.textContent = e.message; m.className = "srv-msj srv-msj--mal"; }
            b.disabled = false;
        });
    }

    // 21-dic-2026 (etapa 6): la VPS factura
    function rfcCorto(r) { r = String(r || ""); return r.length > 7 ? r.slice(0, 4) + "…" + r.slice(-3) : r; }
    function filasFactura(f) {
        if (!f || f.prendida !== true) return "";
        if (f.error) return fila("La VPS factura", chip("No se pudo leer", "mal"), esc(f.error), "srv-fila--ancha");
        var fa = f.factura || {}, ent = f.entrada || {};      // (presentar tiene su propia celda: filaPresentar, 22-dic-2026)
        var valor, nota;
        if (f.en_vps) {
            valor = chip(fa.sale ? "Sí" : "No", fa.sale ? "ok" : "aviso") +
                (fa.boton_abrir ? ' <button type="button" class="srv-btn" id="srv-abrir-factura">Abrir facturar</button>' : "");
            nota = fa.sale ? "Factura, cancela y mueve timbres."
                : "Facturar espera: " + esc(fa.por_que || "") + (/[.]$/.test(fa.por_que || "") ? "" : ".");
        } else {
            valor = chip("Prendida", "ok");
            nota = "Cuando atienda la VPS, factura si la copia iba a 30 s o menos al entrar (si no, la abres tú con PIN).";
        }
        var h = fila("La VPS factura", valor, nota, "srv-fila--ancha srv-e6");
        var reves = !f.en_vps && ent.golpe && ent.conocida ? " Entró la Vostro después de una caída de golpe de la VPS: puede haber facturas " +
            "de los últimos segundos que solo están en la VPS (revisa la lista de emitidas)." : "";
        h += fila("Modo cauteloso", f.cauteloso_hasta ? chip("Hasta " + (f.cauteloso_texto || ""), "azul") +
                ' <button type="button" class="srv-btn" id="srv-terminar-cauteloso">Terminar ya</button>'
                : chip("Sin modo cauteloso", "gris") + (f.plazo_hasta ? ' <button type="button" class="srv-btn" id="srv-terminar-cauteloso">Soltar ya</button>' : ""),
            (f.cauteloso_hasta ? "Entró por caída de golpe: los envíos programados, las recurrentes y la copia al cliente esperan a que alguien los " +
                "revise; lo que pide una persona sale normal." + (ent.a_medias ? " " + ent.a_medias + " empresa(s) piden confirmar su primera factura." : "")
                // (revisión) la otra máquina ya volvió, pero los envíos que se detuvieron siguen esperando su plazo de 24 h
                : f.plazo_hasta ? "Lo nuevo ya sale normal. Los envíos que se detuvieron por la caída de golpe siguen esperando el visto bueno hasta " +
                    esc(f.plazo_texto || "") + " («Mandar así» en Envíos, o suéltalos aquí con tu PIN)."
                : "Solo después de una caída de golpe (24 h).") + reves, "srv-fila--dos");
        h += filaPresentar(f);                    // (22-dic-2026) a su lado en la computadora: la tarjeta no crece un renglón
        var sal = f.saltos || [];
        h += fila("Folios saltados", sal.length ? '<ul class="srv-rev srv-rev--chica">' + sal.map(function (x) {
                return '<li class="srv-rev__item"><div class="srv-rev__txt"><b>Serie ' + esc(x.serie || "(sin serie)") + " de " + esc(rfcCorto(x.rfc)) +
                    ": del " + esc(x.del) + " al " + esc(x.al) + "</b><span>Caída de golpe · época " + esc(x.epoca) + " · " + esc(x.maquina || "") +
                    (x.cuando ? " · " + esc(horaCentro(x.cuando)) : "") + "</span></div></li>";
            }).join("") + "</ul>" : chip("Ninguno", "gris"),
            sal.length ? "La primera factura de cada serie después de una caída de golpe salta 20 folios (para que ninguno se repita)." : "", "srv-e6-celda");
        var em = f.emitidas || null;
        if (em) {
            var lista = em.faltan || [];
            h += fila("Emitidas en el SAT que no están en Facturar", (em.total ? chip(em.total + (em.total === 1 ? " falta" : " faltan"), "aviso") : chip("Ninguna", "ok")) +
                (lista.length ? '<ul class="srv-rev srv-rev--chica">' + lista.slice(0, 30).map(function (x) {
                    return '<li class="srv-rev__item"><div class="srv-rev__txt"><b>' + esc(rfcCorto(x.rfc)) + (x.serie || x.folio ? " · " + esc(x.serie || "") + "-" + esc(x.folio || "") : "") +
                        "</b><span>" + esc(x.uuid) + (x.fecha ? " · " + esc(String(x.fecha).slice(0, 10)) : "") + "</span></div></li>";
                }).join("") + "</ul>" : ""),
                "Últimos " + esc(em.dias || 3) + " días, contra " + esc(em.fuente || "lo que ya bajó del SAT") + "; se vuelve a revisar a las 6 y 24 h." +
                (lista.length > 30 ? " Se ven las primeras 30." : "") + (em.en ? " Revisado: " + esc(horaCentro(em.en)).replace(/\.$/, "") + "." : ""), "srv-e6-celda");
        }
        var sd = f.saldo || null;
        if (sd) {
            var dif = sd.diferencias || [];
            h += fila("Saldo de timbres en el PAC", dif.length ? chip(dif.length + " no cuadra(n)", "mal") : chip("Cuadra", "ok"),
                dif.length ? dif.slice(0, 5).map(function (d) { return esc(rfcCorto(d.rfc)) + ": Fiscontable " + esc(d.fiscontable) + " / PAC " + esc(d.pac); }).join(" · ")
                    : "Se leyó el saldo real de " + esc(sd.leidos || 0) + " empresa(s) después de la caída.", "srv-e6-celda");
        }
        return h;
    }
    // 22-dic-2026 (B7): presentar desde la VPS
    var NOMBRE_PRES = { isn: "ISN", estatales: "estatales", diot: "DIOT" }, relojPres = null;
    var COMO_PRES = { presentada: "se presentó", rechazada: "el portal no la aceptó", no_salio: "no se alcanzó a presentar", no_se_sabe: "no se sabe si quedó: revísala en Tributanet" };
    function quedan(vence) { var n = Math.max(0, Math.ceil(vence - Date.now() / 1000)); return n ? "quedan " + Math.ceil(n / 60) + " min" : "ya venció"; }
    function filaPresentar(f) {
        var p = f.presentar, on = (f.presenta || []).map(function (x) { return NOMBRE_PRES[x] || x; });
        if (!p) return fila("Presentar ISN y estatales", chip("No se pudo leer", "aviso"), "", "srv-e6-celda");
        var u = p.ultima, v = p.viva;
        // (revisión) la hora de aquí en que vence: ahora + lo que el servidor dice que falta (el reloj del celular puede ir mal)
        var vence = v ? (typeof v.quedan_s === "number" ? Date.now() / 1000 + v.quedan_s : +v.vence_en) : 0;
        var valor = p.candado ? chip("Apagado desde aquí", "aviso") : v ? chip("Abierto una vez", "azul") + ' <span class="srv-quedan" data-vence="' + esc(vence) + '">' + esc(quedan(vence)) + "</span>"
            : on.length ? chip("Prendido: " + on.join(" y "), "ok") : chip("Espera a la Vostro", "gris");
        if (p.boton_apagar) valor += ' <button type="button" class="srv-btn" id="srv-apagar-presentar">Apagar presentar</button>';
        if (!p.por_que_no && !v && on.length < 2) valor += ' <button type="button" class="srv-btn" id="srv-abrir-presentar">Abrir para el ensayo</button>';
        var nota = p.candado ? (!p.candado.en ? "No se pudo leer si está apagado, así que cuenta como apagado: la VPS no presenta ISN ni estatales. Avísale a Claude."
            : "Desde el " + esc(horaCentro(p.candado.en)) + (f.en_vps ? " la VPS no presenta" : ", la VPS no presentará") + " ISN ni estatales. Se quita en la Vostro: instalar_permiso.sh --presenta … --quitar-candado.")
            : v ? esc(v.que) + ". Preséntala desde su pantalla; se cierra al usarse o al terminar el tiempo."
            : f.en_vps && p.por_que_no ? "No se puede abrir: " + esc(p.por_que_no) + "." : "La DIOT sigue esperando a la Vostro.";
        if (u) nota += " Último ensayo: " + esc(u.que) + ", " + esc(COMO_PRES[u.resultado] || COMO_PRES.no_se_sabe) + (u.folio ? " (folio " + esc(u.folio) + ")" : "") + ".";
        return fila("Presentar ISN y estatales", valor, nota, "srv-e6-celda");
    }
    function enlazarPresentar(f) {
        clearInterval(relojPres); relojPres = null;
        var t = caja.querySelector(".srv-quedan");
        if (t) relojPres = setInterval(function () {
            if (!t.isConnected) { clearInterval(relojPres); return; }
            var vence = +t.getAttribute("data-vence");
            t.textContent = quedan(vence);
            if (vence <= Date.now() / 1000) { clearInterval(relojPres); relojPres = null; cargar(); }      // (revisión) venció a la vista: se vuelve a pedir
        }, 15000);
        // «Apagar presentar» (22-dic-2026): con la Vostro caída, la única forma de cerrarlo. Solo cierra
        var apaga = document.getElementById("srv-apagar-presentar");
        if (apaga) apaga.addEventListener("click", async function () {
            var m = document.getElementById("srv-msj");
            apaga.disabled = true;
            try {
                var hecho = await Fiscontable.confirmarIdentidad("apagar_presentar_vps", async function (conf) {
                    var r = await fetch(API + "/api/admin/sistema/servidores/apagar-presentar", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ confirmacion: conf }) });
                    if (!r.ok) throw new Error(await Fiscontable.leerError(r));
                    var x = await r.json();
                    m.textContent = "✓ " + x.mensaje; m.className = "srv-msj srv-msj--ok";
                }, { titulo: "Apagar presentar en la VPS", boton: "Apagar presentar", peligro: true,
                     resumen: "<p>La VPS deja de presentar ISN y estatales en este momento. Lo que ya se estaba mandando al portal no se detiene.</p><p>Desde aquí no se vuelve a abrir: se hace en la Vostro.</p>" });
                if (hecho) { var texto = m.textContent; await cargar(); m = document.getElementById("srv-msj"); if (m) { m.textContent = texto; m.className = "srv-msj srv-msj--ok"; } }
            } catch (e) { m.textContent = e.message; m.className = "srv-msj srv-msj--mal"; }
            apaga.disabled = false;
        });
        var boton = document.getElementById("srv-abrir-presentar");
        if (boton) boton.addEventListener("click", async function () {
            var m = document.getElementById("srv-msj"), d = new Date(), pas = new Date(d.getFullYear(), d.getMonth() - 1, 1);
            var meses = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
            var campo = function (k) { return document.querySelector('dialog.fc-identidad[open] [data-pres="' + k + '"]'); };
            boton.disabled = true;
            try {
                var hecho = await Fiscontable.confirmarIdentidad("abrir_presentar_vps", async function (conf) {
                    var rfc = campo("rfc").value.trim().toUpperCase();
                    if (!/^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/.test(rfc)) throw new Error("Escribe el RFC completo.");
                    if (!/^20\d\d$/.test(campo("anio").value.trim())) throw new Error("Escribe el año con sus cuatro números.");
                    var r = await fetch(API + "/api/admin/sistema/servidores/abrir-presentar", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ impuesto: campo("impuesto").value, rfc: rfc, anio: +campo("anio").value.trim(), mes: +campo("mes").value, confirmacion: conf }) });
                    if (!r.ok) throw new Error(await Fiscontable.leerError(r));
                    var x = await r.json();
                    m.textContent = "✓ " + x.mensaje; m.className = "srv-msj srv-msj--ok";
                    return x;
                }, { titulo: "Abrir una presentación en la VPS", boton: "Abrir una vez",
                     resumen: "<p>Para el ensayo: una sola declaración, por una hora o hasta que se use. Tiene efecto fiscal: elige un RFC tuyo, ya capturado y, si se puede, sin impuesto a cargo.</p>" +
                        '<div class="srv-pres"><label class="ui-campo"><span class="ui-etiqueta">Qué</span><select class="ui-input" data-pres="impuesto">' +
                        (((f || {}).presentar || {}).impuestos || []).map(function (x) { return '<option value="' + esc(x.clave) + '">' + esc(x.nombre) + "</option>"; }).join("") + "</select></label>" +
                        '<label class="ui-campo"><span class="ui-etiqueta">RFC</span><input class="ui-input" data-pres="rfc" maxlength="13" autocomplete="off" spellcheck="false"></label>' +
                        '<label class="ui-campo"><span class="ui-etiqueta">Mes</span><select class="ui-input" data-pres="mes">' + meses.map(function (x, i) {
                            return '<option value="' + (i + 1) + '"' + (i === pas.getMonth() ? " selected" : "") + ">" + x + "</option>"; }).join("") + "</select></label>" +
                        '<label class="ui-campo"><span class="ui-etiqueta">Año</span><input class="ui-input" data-pres="anio" inputmode="numeric" maxlength="4" value="' + pas.getFullYear() + '"></label></div>' });
                if (hecho) { var texto = m.textContent; await cargar(); m = document.getElementById("srv-msj"); if (m) { m.textContent = texto; m.className = "srv-msj srv-msj--ok"; } }
            } catch (e) { m.textContent = e.message; m.className = "srv-msj srv-msj--mal"; }
            boton.disabled = false;
        });
    }
    function enlazarFactura() {
        [["srv-abrir-factura", "abrir_facturar_vps", "/api/admin/sistema/servidores/abrir-facturar", "Abrir facturar en la VPS", "Abrir facturar",
          "<p>La copia iba atrasada cuando entró la VPS: puede haber facturas de los últimos segundos de la Vostro que todavía no se ven. Ábrelo " +
          "después de revisar la lista «Emitidas en el SAT que no están en Facturar».</p>"],
         ["srv-terminar-cauteloso", "terminar_cauteloso", "/api/admin/sistema/servidores/terminar-cauteloso", "Terminar el modo cauteloso", "Terminar ya",
          "<p>Los envíos que esperan el visto bueno salen solos en la siguiente hora y se quita el aviso del corte en Facturar. Las " +
          "recurrentes que ya esperan a una persona siguen esperando en «Hoy toca facturar».</p>"]]
            .forEach(function (b) {
                var boton = document.getElementById(b[0]);
                if (boton) boton.addEventListener("click", async function (ev) {
                    var x = ev.currentTarget, m = document.getElementById("srv-msj");
                    x.disabled = true;
                    try {
                        var hecho = await Fiscontable.confirmarIdentidad(b[1], async function (conf) {
                            var r = await fetch(API + b[2], { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
                                                              body: JSON.stringify({ confirmacion: conf }) });
                            if (!r.ok) throw new Error(await Fiscontable.leerError(r));
                            var d = await r.json();
                            m.textContent = "✓ " + d.mensaje; m.className = "srv-msj srv-msj--ok";
                            return d;
                        }, { titulo: b[3], boton: b[4], resumen: b[5] });
                        if (hecho) { setTimeout(cargar, 800); return; }
                    } catch (e) { m.textContent = e.message; m.className = "srv-msj srv-msj--mal"; }
                    x.disabled = false;
                });
            });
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
        var filaLlaveMaestra = filaLlaveVostro(s.llave_vostro);
        var notaCopia = c.fallos ? esc(c.fallos + " intento(s) fallido(s): " + (c.ultimo_error || "")) : (c.nota ? esc(c.nota) : "Hora del centro");
        var version = (v.vostro ? 'Vostro <code>' + esc(v.vostro) + "</code>" : "Vostro: sin revisar") + " · " +
            (v.vps ? 'VPS <code>' + esc(v.vps) + "</code>" : "VPS: sin revisar") + " " +
            (v.coinciden === true ? chip("Coinciden", "ok") : v.coinciden === false ? chip("Distintas", "aviso") : chip("Sin revisar", "gris"));
        var notaVersion = v.aviso ? "⚠ " + esc(v.aviso) : v.vps_desde ? "La de la VPS es la de la última copia (" + esc(horaCentro(v.vps_desde)) + ")." :
            "La de la VPS se sabe con la siguiente copia.";
        // 25-dic-2026: sin quien mire la corriente no se dice «Bien» (lección 215)
        var corriente = luz.estado === "sin_datos" ? chip("Sin datos", "gris") : /^sin_(instalar|detector)$/.test(luz.estado || "") ? chip("Nadie la vigila", "aviso") : (luz.alerta ? chip("Atención", "mal") : chip("Bien", "ok"));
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
            filaLlaveMaestra + filaReinicio + filaRestauracion(s.restauracion) + filasArbitro + filasTodo + filasFactura(s.factura_vps) + filasRec +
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
        enlazarRestaurar();
        enlazarFactura();
        enlazarPresentar(s.factura_vps);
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

    // 21-dic-2026: mientras corre la prueba de restauración, su renglón se vuelve a leer solo (cada 10 s, a lo más 40 min, solo con
    // Sistema a la vista). Revisión de Fable: se cambia SOLO ese renglón y en su lugar (repintar la tarjeta entera cada 10 s se llevaba
    // el mensaje y el foco de los otros botones, y dejaba sin dónde escribir a un «Copiar ahora» a medio confirmar); un sondeo que
    // falla (un corte, un 503) no borra la tarjeta: se reintenta en la siguiente vuelta.
    var VUELTA_RES = 10000, TOPE_RES = 40 * 60 * 1000, relojRes = null, desdeRes = 0, ultimoTexto = "", ultimaFilaRes = "";
    function seguirRestauracion(s) {
        clearTimeout(relojRes); relojRes = null;
        if (!(s && s.restauracion && s.restauracion.estado === "corriendo")) { desdeRes = 0; return; }
        if (!desdeRes) desdeRes = Date.now();
        if (Date.now() - desdeRes > TOPE_RES) return;
        relojRes = setTimeout(sondear, VUELTA_RES);
    }
    async function sondear() {
        relojRes = null;
        var panel = document.getElementById("panel-sistema");
        if (panel && panel.hidden) { desdeRes = 0; return; }
        var res = null;
        try {
            var r = await fetch(API + "/api/admin/sistema/servidores", { credentials: "include" });
            if (r.ok) res = (await r.json()).restauracion || null;
        } catch (e) { res = null; }
        var vieja = caja.querySelector(".srv-restaura");
        if (!vieja) { desdeRes = 0; return; }                 // la tarjeta ya no está pintada (la repinta «Actualizar»)
        if (res) {
            var antes = ultimaFilaRes, html = filaRestauracion(res);
            if (html && html !== antes) {                      // (solo si cambió: ni parpadea ni mueve nada)
                var molde = document.createElement("div");
                molde.innerHTML = html;
                vieja.replaceWith(molde.firstChild);
                enlazarRestaurar();
            }
        }
        // sin respuesta se sigue preguntando (no se sabe si terminó); con respuesta, solo mientras corra
        seguirRestauracion(res ? { restauracion: res } : { restauracion: { estado: "corriendo" } });
    }

    async function cargar() {
        if (!caja.firstChild) caja.innerHTML = '<p class="srv-titulo">Servidores</p><p class="srv-nota">Sin revisar todavía…</p>';
        var listo = false;
        var reloj = setTimeout(function () { if (!listo) caja.querySelector(".srv-nota") && (caja.querySelector(".srv-nota").textContent = "Sin revisar (el servidor tarda en contestar)."); }, 4000);
        try {
            var r = await fetch(API + "/api/admin/sistema/servidores", { credentials: "include" });
            if (!r.ok) throw new Error(await Fiscontable.leerError(r));
            var texto = await r.text(), s = JSON.parse(texto);
            if (texto !== ultimoTexto || !caja.querySelector(".srv-lista")) { ultimoTexto = texto; pintar(s); }
            seguirRestauracion(s);
        } catch (e) {
            ultimoTexto = "";
            caja.innerHTML = '<p class="srv-titulo">Servidores</p><p class="srv-nota srv-nota--mal">Sin revisar: ' + esc(e.message) + "</p>";
        } finally { listo = true; clearTimeout(reloj); }
    }

    // admin.js avisa cada vez que carga Sistema (al abrir la pestaña y con «Actualizar»)
    window.addEventListener("fiscontable:sistema", cargar);
    if (document.getElementById("panel-sistema") && !document.getElementById("panel-sistema").hidden) cargar();
})();
