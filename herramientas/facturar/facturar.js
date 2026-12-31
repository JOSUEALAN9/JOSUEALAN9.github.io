/*
 * herramientas/facturar/facturar.js — Facturar (CFDI 4.0, timbrado con MultiFacturas).
 *
 * La empresa que factura es la del selector de arriba. Tres vistas:
 *   Nueva factura  cliente, pago, conceptos y totales en vivo; antes de timbrar el servidor lo revisa
 *                  (sin gastar timbre) y se confirma con el resumen.
 *   Emitidas       sus facturas y notas de crédito: XML, PDF (representación impresa) y cancelar.
 *   Configuración  régimen, C.P., series y folios, logo, el CSD (sello digital) y sus timbres.
 * Además: sus clientes guardados (y leer su constancia), prefacturas, copiar otra factura (emitida aquí, de
 * Administración de XML o subiendo el XML), fecha de emisión, dólares con su tipo de cambio y la vista previa en PDF.
 * El PDF lo arma el servidor (el mismo formato que Administración de XML).
 * Los totales se calculan igual que en el servidor (cada importe redondeado a centavos).
 */
(function () {
    "use strict";
    var API = Fiscontable.API;
    var esc = Fiscontable.escapar;
    var $ = function (id) { return document.getElementById(id); };

    var F = { empresa: null, cfg: null, emisor: null, tipo: "I", conceptos: [], emitidas: [], detalles: {}, cancelando: null, ultimo: null,
              receptores: [], borradores: [], borradorId: null, tcManual: false, origen: "emitidas", vistaUrl: null, vistaNombre: "",
              relaciones: [], claveEnvio: null, sustituye: null, pendientes: [], pgSel: {}, pgClave: null, externas: {}, correo: null, waId: null, coId: null };
    function nuevaClave() {
        return window.crypto && crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2);
    }
    function fechaLocal(d) { return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); }

    async function api(ruta, opciones) {
        var resp = await fetch(API + ruta, Object.assign({ credentials: "include" }, opciones || {}));
        if (!resp.ok) {
            var d = null; try { d = await resp.clone().json(); } catch (e) { /* sin cuerpo JSON */ }
            var err = new Error(await Fiscontable.leerError(resp)); err.status = resp.status;
            err.estado = d && d.detail && typeof d.detail === "object" ? d.detail.estado : null;    // «sin_confirmar» y demás (19-nov)
            throw err;
        }
        return resp;
    }
    /* El servidor no sabe si el PAC alcanzó a timbrarla (se perdió la respuesta): 409 con detail.estado. No es «No se timbró» */
    function sinConfirmar(e) { return !!e && e.status === 409 && ["timbrando", "sin_confirmar", "revisar"].indexOf(e.estado) !== -1; }
    async function json(ruta, opciones) { return (await api(ruta, opciones)).json(); }
    function enviar(ruta, metodo, cuerpo) {
        return json(ruta, { method: metodo, headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
    }

    function aviso(texto, tipo) {
        if (window.Fiscontable && Fiscontable.avisoBien && Fiscontable.avisoBien($("aviso"), texto, tipo === "ok" ? true : tipo ? false : undefined, true)) return; 
        var a = $("aviso");
        a.textContent = texto || "";
        a.className = "fa-aviso" + (tipo ? " fa-aviso--" + tipo : "");
        a.hidden = !texto;
    }
    var r2 = function (v) { return Math.round((Number(v) + Number.EPSILON) * 100) / 100; };
    var dinero = function (v) { v = Number(v || 0); return (v < 0 ? "-$" : "$") + Math.abs(v).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
    var num = function (v) { var n = parseFloat(String(v == null ? "" : v).replace(/,/g, "")); return isNaN(n) ? 0 : n; };
    /* Un importe dentro de una casilla, con sus comas («40,000.00»), para leerlo mientras NO se está escribiendo en ella.
       Al entrar a la casilla vuelve a verse llano («40000») y lo que se guarda nunca lleva comas (18-nov, el dueño). */
    var IMPORTES = { valor_unitario: 1, final: 1, descuento: 1 };
    var sinComas = function (v) { return String(v == null ? "" : v).replace(/,/g, ""); };
    var conComas = function (v) {
        var s = sinComas(v).trim();
        if (!s || !/^-?\d*\.?\d+$/.test(s)) return String(v == null ? "" : v);
        return Number(s).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 6 });
    };
    function opciones(mapa, actual, conClave, vacio) {
        return (vacio ? '<option value="">' + esc(vacio) + "</option>" : "") + Object.keys(mapa).map(function (k) {
            return '<option value="' + esc(k) + '"' + (k === actual ? " selected" : "") + ">" + esc(conClave === false ? mapa[k] : k + " · " + mapa[k]) + "</option>";
        }).join("");
    }
    function bajarRespuesta(resp, nombre) {
        var m = /filename="?([^";]+)"?/i.exec(resp.headers.get("Content-Disposition") || "");
        return resp.blob().then(function (b) { Fiscontable.guardarArchivo(b, m ? m[1] : nombre); });
    }
    function hoyLocal() { var d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }
    /* «7 de noviembre» de una fecha AAAA-MM-DD, leída como día local (new Date("2026-11-07") es medianoche UTC: en México
       saldría el 6). 21-nov-2026, «Hoy toca facturar». */
    function fechaDia(s) {
        var p = String(s || "").slice(0, 10).split("-"), d = new Date(+p[0], +p[1] - 1, +p[2]);
        if (isNaN(d)) return String(s || "");
        return d.toLocaleDateString("es-MX", { day: "numeric", month: "long" }) + (d.getFullYear() !== new Date().getFullYear() ? " de " + d.getFullYear() : "");
    }
    function fechaCorta(iso) {
        if (!iso) return "";
        var d = new Date(iso.length <= 19 ? iso : iso);
        return isNaN(d) ? iso : d.toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" });
    }

    /* ---------------------------------------------------- importe con letra */
    var UNI = ["", "UN", "DOS", "TRES", "CUATRO", "CINCO", "SEIS", "SIETE", "OCHO", "NUEVE", "DIEZ", "ONCE", "DOCE", "TRECE",
        "CATORCE", "QUINCE", "DIECISEIS", "DIECISIETE", "DIECIOCHO", "DIECINUEVE", "VEINTE", "VEINTIUN", "VEINTIDOS", "VEINTITRES",
        "VEINTICUATRO", "VEINTICINCO", "VEINTISEIS", "VEINTISIETE", "VEINTIOCHO", "VEINTINUEVE"];
    var DEC = ["", "", "", "TREINTA", "CUARENTA", "CINCUENTA", "SESENTA", "SETENTA", "OCHENTA", "NOVENTA"];
    var CEN = ["", "CIENTO", "DOSCIENTOS", "TRESCIENTOS", "CUATROCIENTOS", "QUINIENTOS", "SEISCIENTOS", "SETECIENTOS", "OCHOCIENTOS", "NOVECIENTOS"];
    function cientos(n) {
        if (n === 100) return "CIEN";
        var c = Math.floor(n / 100), r = n % 100, t = CEN[c];
        if (r) t += (t ? " " : "") + (r < 30 ? UNI[r] : DEC[Math.floor(r / 10)] + (r % 10 ? " Y " + UNI[r % 10] : ""));
        return t;
    }
    /* Arriba de esto no se factura: es un dedazo (y ni el número ni la letra caben) */
    var TOPE = 999999999999.99;
    function hastaMil(n) {          // 0 a 999,999 con letra (los millones pueden ser miles: 1,200 millones)
        var m = Math.floor(n / 1000), r = n % 1000;
        return [m ? (m === 1 ? "MIL" : cientos(m) + " MIL") : "", r ? cientos(r) : ""].filter(Boolean).join(" ");
    }
    function enLetra(total, moneda) {
        if (!(total <= TOPE * 2)) return "";
        var entero = Math.floor(total + 1e-9), cent = Math.round((total - entero) * 100);
        if (cent === 100) { entero += 1; cent = 0; }
        var partes = [], mill = Math.floor(entero / 1e6), miles = Math.floor((entero % 1e6) / 1000), resto = entero % 1000;
        if (mill) partes.push(mill === 1 ? "UN MILLON" : hastaMil(mill) + " MILLONES");
        if (miles) partes.push(miles === 1 ? "MIL" : cientos(miles) + " MIL");
        if (resto) partes.push(cientos(resto));
        var texto = partes.join(" ") || "CERO";
        var nombre = moneda === "USD" ? " DOLARES " : " PESOS ", suf = moneda === "USD" ? "/100 USD" : "/100 M.N.";
        return texto + (mill && !miles && !resto ? " DE" : "") + nombre + String(cent).padStart(2, "0") + suf;
    }

    /* ---------------------------------------------------- arranque */
    /* 29-nov-2026 (ensayo del dueño con la VPS atendiendo): en el servidor de respaldo no se factura (el servidor lo rechaza:
       core/respaldo_trabaja.py). La página lo sabe por la misma señal que el letrero de arriba: la cabecera
       «X-Fiscontable-Modo: respaldo», que nucleo.js lee en cada respuesta (Fiscontable.enRespaldo() y el evento
       «fiscontable:respaldo»). Se dice arriba y se esconde el panel «Activar facturación», que hacía parecer que la
       facturación no estaba activada. Al volver el principal, todo regresa solo. */
    function pintarRespaldo() {
        var en = !!(Fiscontable.enRespaldo && Fiscontable.enRespaldo());
        document.documentElement.classList.toggle("fa-en-respaldo", en);
        var caja = $("aviso-respaldo");
        if (caja) caja.hidden = !en;
    }
    window.addEventListener("fiscontable:respaldo", pintarRespaldo);
    /* 21-dic-2026 (dos servidores, etapa 6, B4.2b): después de un corte de golpe del servidor, durante un día, el aviso corto. El texto lo
       arma el servidor (config.aviso_corte; sin nombrar máquinas) y va como texto, nunca como HTML. Sin corte, no se ve. */
    function pintarCorte() {
        var caja = $("aviso-corte"), t = F.cfg && F.cfg.aviso_corte;
        if (!caja) return;
        caja.textContent = t ? String(t) : "";
        caja.hidden = !t;
    }
    /* 21-dic-2026 (etapa 6, B4.2b): «Puede haber una factura de las 16:02 que todavía no se ve aquí…» (409, detail.estado
       «confirmar_corte»): la primera factura y el primer recibo de pago de una empresa que tenía una a medias al momento del corte. Si la
       persona no confirma, no se timbra nada. */
    var NO_CONFIRMO_CORTE = "No se timbró. Revisa Emitidas (y el portal del SAT) antes de repetirla.";
    function pideCorte(e) { return !!e && e.status === 409 && e.estado === "confirmar_corte"; }

    async function iniciar() {
        pintarRespaldo();
        F.incrustado = Fiscontable.url("incrustado") === "1";      // abierta dentro de Configuración (ventana sobre otro módulo)
        if (F.incrustado) document.body.classList.add("fa-incrustado");
        if (!(await Fiscontable.exigirModulo("facturacion"))) return;
        try { F.cfg = await json("/api/facturacion/config"); }
        catch (e) { aviso(e.message, "error"); return; }
        pintarCorte();
        var c = F.cfg.catalogos;
        $("r-regimen").innerHTML = opciones(c.regimenes, "", true, "Elige…");
        $("r-uso").innerHTML = opciones(c.usos, "G03", true);
        $("p-metodo").innerHTML = opciones(c.metodos_pago, "PUE", true);
        $("p-forma").innerHTML = opciones(c.formas_pago, "03", true);
        $("rel-tipo").innerHTML = opciones(c.tipos_relacion, "01", true);
        $("c-regimen").innerHTML = opciones(c.regimenes, "", true, "Elige…");
        $("can-motivo").innerHTML = opciones(c.motivos_cancelacion, "02", true);
        $("p-moneda").innerHTML = opciones(c.monedas || { MXN: "Peso mexicano" }, "MXN", true);
        $("pg-moneda").innerHTML = opciones(c.monedas || { MXN: "Peso mexicano" }, "MXN", true);
        $("pg-forma").innerHTML = opciones(Object.keys(c.formas_pago).filter(function (k) { return k !== "99"; })
            .reduce(function (o, k) { o[k] = c.formas_pago[k]; return o; }, {}), "03", true);
        $("r-pais").innerHTML = opciones(c.paises || {}, "USA", true, "Elige el país…");
        var hoy = new Date();
        $("g-periodicidad").innerHTML = opciones(c.periodicidades, "04", true);
        $("g-meses").innerHTML = opciones(c.meses_global, String(hoy.getMonth() + 1).padStart(2, "0"), true);
        $("g-anio").value = hoy.getFullYear();
        $("chip-modo").hidden = F.cfg.produccion;
        eventos();
        F.empresa = await Fiscontable.empresaActiva();
        await prepararRecuerdo();
        window.addEventListener("fiscontable:empresa", function (ev) { cambiarDeEmpresa(ev.detail); });
        F.vista = F.incrustado ? "config" : (Fiscontable.url("vista") || "nueva");     // con F5 se queda en la misma vista
        leerRep();
        window.addEventListener("fiscontable:config", recargarConfig);
        nuevaFactura();                                            // sin F.emisor todavía: no toca lo recordado (olvidarCaptura)
        irPaso(1);
        elegirEmpresa();
        vista(F.vista);
        precargarRep();
    }

    /* 8-dic-2026, el dueño: «estaría genial en administrador de XML, al abrir una emitida un botón a emitir complemento, ya que
       me precargue esa factura». El botón «Emitir complemento» del detalle de la factura (herramientas/xml/detalle) abre
       «?vista=pagos&rep=<folio fiscal>&rfc=<empresa>». Se lee UNA vez y se quita de la dirección (con F5 no se repite) y la
       factura se busca por su folio fiscal en «Factura hecha en otro sistema»: con una sola, queda su tarjeta lista para
       «Emitir complemento» (que sigue consultando al SAT y pidiendo confirmación) o, si se hizo en Fiscontable, el aviso de que
       va por «Facturas por cobrar» con «Marcarla en la lista». Si la factura es de otra empresa que la activa, se pregunta
       antes de cambiar (nunca en silencio); si dice que no, se queda en la suya y se le dice cómo hacerlo. */
    function leerRep() {
        var u = String(Fiscontable.url("rep") || "").trim().toUpperCase(), r = String(Fiscontable.url("rfc") || "").trim().toUpperCase();
        if (!Fiscontable.url("rep")) return;
        Fiscontable.url({ rep: null, rfc: null });
        if (F.incrustado || !/^[0-9A-F-]{36}$/.test(u)) return;
        F.repPendiente = { uuid: u, rfc: /^[A-ZÑ&0-9]{12,13}$/.test(r) ? r : "" };
        F.vista = "pagos";
    }
    async function precargarRep() {
        var p = F.repPendiente;
        if (!p) return;
        if (F.empresa && (!p.rfc || p.rfc === F.empresa.rfc)) {
            F.repPendiente = null;
            if (!F.emisor) return;                                      // «Esa empresa no está en tu directorio.» ya salió arriba
            vista("pagos");
            $("ext-q").value = p.uuid; $("ext-mes").value = "";
            $("ext-caja").scrollIntoView({ block: "start" });
            await buscarExternas();
            return;
        }
        if (p.preguntado) return;                                       // ya se preguntó: espera el cambio de empresa
        p.preguntado = true;
        if (!p.rfc) {                   // revisión de Fable: enlace sin empresa (o con una mal escrita) y sin empresa activa
            F.repPendiente = null;
            aviso("Para emitir el complemento de la factura " + p.uuid.slice(0, 8) + "…, elige arriba su empresa y búscala en Pagos por su folio fiscal.", "error");
            return;
        }
        var e = ((F.cfg && F.cfg.empresas) || []).filter(function (x) { return x.rfc === p.rfc; })[0];
        if (!e) {
            F.repPendiente = null;
            aviso("La factura " + p.uuid.slice(0, 8) + "… es de " + p.rfc + ", que no está entre las empresas con las que facturas.", "error");
            return;
        }
        var de = nombreEmisor(e), activa = F.empresa ? nombreEmisor(F.empresa) + " (" + F.empresa.rfc + ")" : "";
        var si = await Fiscontable.confirmar({ titulo: "Esa factura es de " + de,
            texto: (activa ? "Estás trabajando con " + activa + ". " : "") + "Para emitir su complemento, Facturar tiene que trabajar con " + de +
                " (" + p.rfc + "): se cambia la empresa activa.",
            si: "Cambiar de empresa", no: "No cambiar" });        // botones cortos: con nombres largos no caben en el celular
        if (!si) {
            F.repPendiente = null;
            if (F.empresa) {
                vista("pagos");
                $("ext-res").hidden = false;
                $("ext-res").innerHTML = '<p class="fa-nota">La factura ' + esc(p.uuid) + " es de " + esc(de) + " (" + esc(p.rfc) + "). Para emitir su complemento, " +
                    "cambia arriba a esa empresa y búscala aquí por su folio fiscal.</p>";
            }
            return;
        }
        try { await Fiscontable.elegirEmpresa(p.rfc); }  // el cambio llega por «fiscontable:empresa» → elegirEmpresa() → precargarRep()
        catch (err) { /* la barra ya dijo por qué */ }
        // revisión de Fable: si la empresa no cambió (el servidor lo rechazó o, en «Ver como», no está en su directorio), la
        // búsqueda pendiente se olvida; si no, al cambiar después a mano a esa empresa Facturar saltaría solo a Pagos a buscarla
        var ya = await Fiscontable.empresaActiva();
        if (F.repPendiente === p && (!ya || ya.rfc !== p.rfc)) F.repPendiente = null;
    }

    /* 23-nov-2026 (auditoría web-2): al cambiar de empresa arriba, la factura a medio capturar se quedaba y se timbraba con
       la empresa nueva; además seguía ligada a la recurrente, la cotización o la prefactura de la anterior, que el servidor
       daba por hechas. Ahora, si hay algo capturado, se pregunta qué hacer con ella (guardarla como prefactura de la
       anterior o descartarla) y SIEMPRE se limpia: emisor, serie y folio son los de la nueva empresa y no queda ligada a
       nada de la anterior. Los cambios se atienden de uno en uno (si llega otro mientras se pregunta, espera su turno). */
    var turnoEmpresa = Promise.resolve();
    function cambiarDeEmpresa(nueva) {
        // Revisión 23-nov: se cuenta al instante, para que una revisión que ya iba al servidor («Revisando…») no abra después
        // la confirmación de la captura de A con el emisor de B (prepararTimbrado y prepararPago lo comparan al volver)
        if (!F.emisor || !nueva || F.emisor.rfc !== nueva.rfc) F.cambiosEmpresa = (F.cambiosEmpresa || 0) + 1;
        turnoEmpresa = turnoEmpresa.then(function () { return cambiarDeEmpresaYa(nueva); }).catch(function (e) {
            if (window.console) console.error(e);
            nuevaFactura(true); F.empresa = nueva; elegirEmpresa();
        });
    }
    // 25-dic-2026 (lección 330): lo que contesta el servidor de una empresa solo vale si sigue siendo la elegida. Las facturas de A salían (y se
    // podían cancelar) con B arriba, si la respuesta de A llegaba al final
    function sigueEn(rfc) { return !!F.empresa && F.empresa.rfc === rfc; }
    function hayCaptura() {
        if (F.borradorId || F.recurrenteId || F.facturandoCot || F.cotizacionId || F.sustituye) return true;
        if ($("r-rfc").value.trim() || $("r-nombre").value.trim()) return true;
        if ($("p-notas").value.trim() || $("p-pedido").value.trim() || $("p-condiciones").value.trim() || F.relaciones.length) return true;
        return F.conceptos.some(function (c) { return !conceptoEnBlanco(c); });
    }
    async function cambiarDeEmpresaYa(nueva) {
        var antes = F.emisor;
        if (antes && nueva && antes.rfc === nueva.rfc) { F.empresa = nueva; return; }      // la misma: nada que limpiar
        // Un timbrado que ya salió hacia el PAC termina con su empresa; la confirmación abierta era de la anterior
        for (var i = 0; i < 200 && $("dlg-confirmar").open && $("btn-confirmar").disabled; i++) await new Promise(function (r) { setTimeout(r, 300); });
        if ($("dlg-confirmar").open) $("dlg-confirmar").close();
        F.pendiente = null; F.confirmando = null;
        if (F.recuperando) await F.recuperando;
        var espera = false;
        if (antes && hayCaptura()) {
            var guardar = await preguntarCaptura(antes, nueva);
            if (guardar && !(await guardarCapturaDe(antes))) {
                espera = recordarCaptura();          // 25-dic-2026: no se pudo guardar; se queda en esta pestaña, con su empresa
                Fiscontable.toast(F.noGuardo + (espera ? " Te espera aquí al regresar a " + nombreEmisor(antes) + "." : " La factura se descartó para no timbrarla con otra empresa."));
            }
        }
        nuevaFactura(espera);
        F.empresa = nueva;
        elegirEmpresa();
    }
    function nombreEmisor(e) { return (e && (e.alias || e.nombre)) || (e && e.rfc) || "la empresa anterior"; }
    // ¿Guardar como prefactura de A o descartar? Cerrar la ventana (Esc) guarda: así nada se pierde sin querer.
    function preguntarCaptura(antes, nueva) {
        var de = nombreEmisor(antes), a = nombreEmisor(nueva);
        var liga = F.recurrenteId ? " Es una recurrente: sigue pendiente en «Hoy toca facturar» de " + de + "."
            : F.facturandoCot || F.cotizacionId ? " Viene de una cotización de " + de + ": la cotización sigue como estaba." : "";
        if (enDuda()) liga += " Se mandó a timbrar y no sabemos si salió: revisa sus Emitidas antes de volver a hacerla.";
        return preguntarPorCaptura({ titulo: "¿Qué hacemos con la factura que llevabas de " + de + "?",
            texto: "Cambiaste a " + a + ". Esa factura es de " + de + " y no se puede timbrar con otra empresa: la guardamos como prefactura de " + de + " o la descartamos." + liga,
            si: "Guardar como prefactura de " + de }).then(function (r) { return r !== "descartar"; });
    }
    /* La ventana de «¿qué hacemos con ella?»: "guardar", "descartar" y, con o.seguir, "seguir"; null al cerrarla (Esc). */
    function preguntarPorCaptura(o) {
        return new Promise(function (listo) {
            var dlg = document.createElement("dialog"), boton = function (r, tono) { return '<button type="button" class="ui-btn ui-btn--' + tono + ' ui-btn--32" data-r="' + r + '"></button>'; };
            dlg.className = "ui-modal fc-confirmar"; dlg.id = o.seguir ? "dlg-captura-abierta" : "dlg-cambio-empresa";
            dlg.innerHTML = '<div class="ui-modal__cuerpo"><h3></h3><p class="fc-confirmar__texto"></p></div>' +
                '<div class="ui-modal__pie fa-pie-captura">' + boton("no", "secundario") + (o.seguir ? boton("si", "secundario") + boton("seguir", "primario") : boton("si", "primario")) + "</div>";
            dlg.querySelector("h3").textContent = o.titulo;
            dlg.querySelector(".fc-confirmar__texto").textContent = o.texto;
            dlg.querySelector('[data-r="no"]').textContent = "Descartar";
            dlg.querySelector('[data-r="si"]').textContent = o.si;
            if (o.seguir) dlg.querySelector('[data-r="seguir"]').textContent = o.seguir;
            var hecho = false;
            function fin(r) { if (hecho) return; hecho = true; try { dlg.close(); } catch (x) { /* nada */ } dlg.remove(); listo(r); }
            dlg.addEventListener("click", function (e) { var b = e.target.closest("[data-r]"); if (b) fin({ no: "descartar", si: "guardar", seguir: "seguir" }[b.dataset.r]); });
            dlg.addEventListener("cancel", function (e) { e.preventDefault(); fin(null); });
            document.body.appendChild(dlg);
            dlg.showModal();
            dlg.querySelector(".ui-btn--primario").focus();
        });
    }
    /* La captura se guarda como prefactura de la empresa ANTERIOR (su RFC), sin ligas: ni recurrente ni cotización ni la
       factura a sustituir (abrirla después no da por hecha ninguna de ellas). Si era una prefactura suelta, se actualiza esa. */
    async function guardarCapturaDe(antes) {
        var cap = captura();
        cap.recurrente_id = null; cap.cotizacion_id = null;
        var suelta = F.borradorId && !F.recurrenteId ? F.borradores.filter(function (x) { return x.id === F.borradorId && !x.recurrente; })[0] : null;
        var nombre = suelta ? suelta.nombre : (cap.receptor.nombre || cap.receptor.rfc || "Factura sin terminar");
        var total = null;
        try { total = calcular().total; } catch (e) { /* sin total: se calcula al abrirla */ }
        try {
            await enviar("/api/facturacion/borradores", "POST", { id: suelta ? suelta.id : null, rfc: antes.rfc, nombre: nombre, captura: cap, total: total });
            Fiscontable.toast("Se guardó como prefactura de " + nombreEmisor(antes) + ": «" + nombre + "».");
            return true;
        } catch (e) {
            F.noGuardo = "No se pudo guardar la prefactura de " + nombreEmisor(antes) + ": " + e.message;
            return false;
        }
    }

    function elegirEmpresa() {
        var hay = !!F.empresa;
        $("sin-empresa").hidden = hay;
        document.querySelectorAll("[data-panel]").forEach(function (p) { if (!hay) p.hidden = true; });
        if (!hay) { $("chip-timbres").hidden = true; return; }
        if (F.listasDe !== F.empresa.rfc) {               // mientras llega lo suyo, nada de la anterior (ni «Cancelar» sus facturas)
            if (F.listasDe) {
                F.emitidas = []; F.intentos = []; F.receptores = []; F.productos = []; F.borradores = []; F.recurrentes = []; F.cot = []; F.cotCfg = null; F.pendientes = [];
                $("filas-emitidas").innerHTML = '<tr><td colspan="6">Cargando…</td></tr>';
                $("lista-cotizaciones").innerHTML = $("lista-borradores").innerHTML = $("pg-lista").innerHTML = ""; $("recurrentes-hoy").hidden = true;
            }
            F.listasDe = F.empresa.rfc;
        }
        F.emisor = F.cfg.empresas.filter(function (e) { return e.rfc === F.empresa.rfc; })[0] || null;
        if (!F.emisor) { F.recuperada = null; aviso("Esa empresa no está en tu directorio.", "error"); return; }
        aviso("");
        pintarEmisor();
        // 25-dic-2026: lo que llevaba de ESTA empresa en esta pestaña, una vez por empresa (elegirEmpresa también corre al cerrar Configuración)
        if (F.recuperada !== F.emisor.rfc) { F.recuperada = F.emisor.rfc; F.recuperando = recuperarCaptura().catch(function (e) {
            if (window.console) console.error(e);          // algo guardado que ya no se entiende: se empieza en limpio
            nuevaFactura();
        }).then(function () { F.recuperando = null; }); }
        prepararAutoriza();
        vista(F.vista || "nueva");
        cargarEmitidas();
        cargarReceptores();
        cargarBorradores();
        limpiarExternas();
        cargarPendientes();
        if (F.repPendiente) precargarRep();             // 8-dic-2026: «Emitir complemento» del detalle, tras cambiar a su empresa
        cargarProductos();
        cargarLocales();
        cargarRecurrentes();
        cargarCotizaciones();
    }

    async function cargarRecurrentes() {
        var caja = $("recurrentes-hoy"), rfc = F.empresa.rfc, lista = [];
        try { lista = await json("/api/facturacion/recurrentes?rfc=" + encodeURIComponent(rfc)); } catch (e) { /* sin lista */ }
        if (!sigueEn(rfc)) return;
        F.recurrentes = lista;
        caja.hidden = !F.recurrentes.length;
        /* 21-nov-2026 (revisión de Fable): un renglón por recurrente, con la fecha que le tocaba. Una atrasada o una que falló
           ya no sale sola: se timbra aquí o se omite ese periodo («Omitir este periodo», con confirmación). */
        caja.innerHTML = F.recurrentes.length ? '<b class="fa-hoy__titulo">Hoy toca facturar</b><ul class="fa-hoy">' + F.recurrentes.map(function (x) {
            var r = x.recurrente || {}, tocaba = x.tocaba || r.proxima;
            var nombre = esc(x.nombre) + (x.total != null ? " (" + dinero(x.total) + ")" : "");
            var cuando = x.atrasada ? '<span class="fa-hoy__atrasada">Atrasada · tocaba el ' + esc(fechaDia(tocaba)) + "</span>" : "<span>Toca hoy</span>";
            var nota = "";
            /* 19-nov: si la de hoy quedó sin confirmar con el PAC, no se ofrece timbrarla a mano (sería otra factura) */
            if (r.revisando) nota = '<small class="fa-nota">Revisando con el PAC si se timbró; no la vuelvas a timbrar.</small>';
            else if (r.error) nota = '<small class="fa-mal">' + (r.espera_motivo === "duplicada" ? "No se timbró sola: " : "No se pudo timbrar sola: ") + esc(r.error) + "</small>";
            else if (r.espera_motivo === "cauteloso" || r.espera_motivo === "corte")      /* (etapa 6) después de un corte */
                nota = '<small class="fa-nota">No se timbró sola: hubo un corte. Revisa Emitidas y, si no está, tímbrala tú u omite el periodo.</small>';
            else if (x.atrasada && r.modo === "timbrar") nota = '<small class="fa-nota">Una factura atrasada no se timbra sola: tímbrala tú o, si ese periodo ya se facturó o no va, omítelo.</small>';
            return '<li class="fa-hoy__fila"><div class="fa-hoy__que">' +
                (r.revisando ? "<span>" + nombre + "</span>" : '<button type="button" class="fa-link" data-recurrente="' + esc(x.id) + '">' + nombre + "</button>") +
                '<small class="fa-hoy__cuando">' + cuando + "</small>" + nota + "</div>" +
                (r.revisando ? "" : '<button type="button" class="fa-btn fa-btn--suave fa-hoy__omitir" data-omitir="' + esc(x.id) + '" data-fecha="' + esc(tocaba) + '">Omitir este periodo</button>') +
                "</li>";
        }).join("") + "</ul>" : "";
    }
    async function omitirPeriodo(b) {
        var x = (F.recurrentes || []).filter(function (y) { return y.id === b.dataset.omitir; })[0];
        if (!x) return;
        var ok = await Fiscontable.confirmar({ titulo: "¿Omitir el periodo del " + fechaDia(b.dataset.fecha) + "?",
            texto: "«" + x.nombre + "» pasa a su siguiente fecha sin timbrar la de este periodo. Úsalo si ya se facturó por otro lado o no va. Queda anotado quién lo omitió.",
            si: "Omitir sin timbrar" });
        if (!ok) return;
        b.disabled = true;
        try {
            var r = await enviar("/api/facturacion/borradores/" + encodeURIComponent(x.id) + "/recurrente/omitir", "POST", { rfc: F.empresa.rfc, fecha: b.dataset.fecha });
            Fiscontable.toast("Periodo omitido. La siguiente es el " + fechaDia(r.proxima) + ".");
        } catch (e) {
            Fiscontable.toast(e.message);
        }
        cargarRecurrentes();
        cargarBorradores();
    }

    function vista(nombre) {
        F.vista = nombre;
        document.querySelectorAll("[data-vista]").forEach(function (b) { b.setAttribute("aria-selected", String(b.dataset.vista === nombre)); });
        if (!F.empresa) return;
        document.querySelectorAll("[data-panel]").forEach(function (p) { p.hidden = p.dataset.panel !== nombre; });
        Fiscontable.url({ vista: nombre === "nueva" ? null : nombre });
        if (nombre === "config") ponerSub(Fiscontable.url("sub") || F.sub || "emisor");
        if (nombre === "pagos") cargarPendientes();
        if (nombre === "cotizaciones") cargarCotizaciones();
    }

    /* ---------------------------------------------------- emisor (encabezado, avisos y configuración) */
    function pintarEmisor() {
        var e = F.emisor, prod = F.cfg.produccion;
        var chip = $("chip-timbres");
        chip.hidden = false;
        chip.textContent = prod ? "Timbres: " + (e.timbres || 0) : "Mis timbres";
        chip.className = "fa-chip fa-chip--boton" + (prod && (e.timbres || 0) < 1 ? " fa-chip--mal" : "");
        $("punto-config").hidden = e.listo;
        var falta = $("falta-config");
        if (!prod) {
            // 25-dic-2026: a un integrante con «Solo estas» el servidor le quita el RFC de prueba (no es de los suyos): la página entera
            // se quedaba en blanco
            falta.innerHTML = "<b>Modo de pruebas:</b> se timbra con el RFC de prueba del SAT" + (F.cfg.prueba ? " (" + esc(F.cfg.prueba.rfc) + ")" : "") +
                ". No gasta timbres ni tiene validez fiscal; sirve para conocer el módulo. Tus series y folios sí avanzan.";
            falta.className = "fa-aviso";
            falta.hidden = false;
        } else {
            falta.hidden = true;
        }
        pintarActivar();
        $("punto-manifiesto").hidden = !!e.manifiesto || !prod || !exigeManifiesto();
        if (F.man && F.man.rfc !== e.rfc) F.man = null;
        if (F.sub === "manifiesto") cargarManifiesto();
        $("cinta-nombre").textContent = e.razon_social || e.alias;
        $("cinta-datos").textContent = [e.rfc, e.regimen ? "Régimen " + e.regimen : "", e.cp ? "C.P. " + e.cp : ""].filter(Boolean).join(" · ");
        cargarLugares(e);
        $("c-emisor").textContent = (e.razon_social || e.alias) + " · " + e.rfc;
        $("c-emisor-cab").textContent = (e.razon_social || e.alias) + " · " + e.rfc;
        $("punto-sello").hidden = !!e.csd;
        $("c-regimen").value = e.regimen || "";
        $("c-cp").value = e.cp || "";
        $("c-serie-i").value = e.serie_i;
        $("c-folio-i").value = e.folio_i;
        $("c-serie-e").value = e.serie_e;
        $("c-folio-e").value = e.folio_e;
        $("c-serie-p").value = e.serie_p || "P";
        $("c-folio-p").value = e.folio_p || 1;
        ["c-folio-i", "c-folio-e", "c-folio-p"].forEach(function (id) { $(id).dataset.cargado = String(parseInt($(id).value, 10) || 1); });
        $("c-pref-dias").value = String(F.cfg.prefacturas_dias == null ? 3 : F.cfg.prefacturas_dias);
        var csd = $("c-csd-estado");
        if (e.csd) {
            var vencido = e.csd.vence && e.csd.vence < new Date().toISOString().slice(0, 10);
            csd.textContent = vencido ? "Vencido" : "Guardado";
            csd.className = "fa-chip " + (vencido ? "fa-chip--mal" : "fa-chip--ok");
            $("c-csd-guardado").textContent = "✓ Certificado " + (e.csd.no || "") + (e.csd.vence ? " · vence el " + fechaCorta(e.csd.vence + "T12:00:00") : "");
        } else {
            csd.textContent = "Falta";
            csd.className = "fa-chip fa-chip--gris";
        }
        $("c-csd-guardado").hidden = !e.csd;
        $("c-csd-form").hidden = !!e.csd;
        $("btn-reemplazar-csd").hidden = !e.csd;
        $("btn-quitar-csd").hidden = !e.csd;
        pintarLogo();
        pintarNombresCorreo();
        $("c-loc-usa").checked = !!e.usa_locales; $("c-loc-lista").hidden = !e.usa_locales;      // Configuración › Impuestos locales
        $("c-timbres-empresa").textContent = e.timbres || 0;
        $("c-timbres-cuenta").textContent = F.cfg.timbres_cuenta === null ? "Sin tope" : (F.cfg.timbres_cuenta || 0);
        /* 23-nov-2026 (auditoría factura-9): en el despacho, quien no reparte no ve «Pasar a esta empresa» (le salía «no puedes») */
        $("btn-dar-timbres").closest(".fa-rejilla").hidden = sinRepartir();
        if (sinRepartir()) $("msj-timbres").textContent = textoPideTimbres();
        /* Revisión 24-nov: a quien no reparte no se le habla de «lo que repartas» ni del alta en el panel al pasar timbres */
        $("c-timbres-pac").textContent = sinRepartir() ? (prod ? "" : "En modo de pruebas no se gastan timbres.")
            : !prod ? "En modo de pruebas no se gastan timbres; lo que repartas aquí se usará cuando se active producción."
            : !F.cfg.panel ? "Falta configurar en el servidor el acceso al panel de MultiFacturas: avísale al administrador."
            : e.en_otra_cuenta ? "Este RFC ya factura desde otra cuenta de Fiscontable. Escríbenos para moverlo."
            : e.alta_pac ? "✓ Dada de alta en MultiFacturas. Lo que le pases aquí se le pasa también allá."
            : "La primera vez que le pases timbres se da de alta sola en MultiFacturas.";
        // 20-nov-2026 (auditoría H2): el RFC ya factura desde otra cuenta; pasarle timbres solo repetiría el mismo aviso
        $("btn-dar-timbres").disabled = !!(prod && F.cfg.panel && e.en_otra_cuenta);
        pintarFolio();
    }

    /* ---------------------------------------------------- manifiesto del PAC (uno por empresa y PAC)
       21-dic-2026: el PAC es ICA (el de MultiFacturas) y se firma desde aquí con la API de SW («Firmar con ICA», solo si el
       servidor dice firma_en_linea). La firma la hace el servidor con la e.firma guardada de la empresa (la llave no sale de
       ahí). Sin firma en línea, o si ya se tiene el acuse en PDF, se sube a mano. Luna Soft ya no. */
    function rutaMan(rfc) { return "/api/facturacion/manifiesto/" + encodeURIComponent(rfc); }
    /* Por qué aquí no se puede firmar, subir ni quitar (o null): solo consulta / «Ver como», o el ambiente de pruebas, donde el
       servidor contesta 403 a todo lo que escribe en el manifiesto (core/ambiente) y lo dice en tramite_bloqueado. */
    function sinCambiosMan() {
        return (window.Fiscontable && Fiscontable.soloConsulta ? Fiscontable.soloConsulta() : null) ||
            (F.man && F.emisor && F.man.rfc === F.emisor.rfc && F.man.tramite_bloqueado) || null;
    }

    /* El manifiesto de la empresa abierta: uno solo en camino por empresa, y la respuesta solo se queda si sigue siendo la
       elegida (lección 90: la de otra empresa no se pinta encima). */
    function asegurarMan() {
        var rfc = F.emisor && F.emisor.rfc;
        if (!rfc) return Promise.resolve(null);
        if (F.man && F.man.rfc === rfc) return Promise.resolve(F.man);
        if (F.manPidiendo && F.manPidiendo.rfc === rfc) return F.manPidiendo.p;
        var p = json(rutaMan(rfc)).then(function (m) {
            if (F.emisor && F.emisor.rfc === rfc) F.man = m;
            return F.emisor && F.emisor.rfc === rfc ? m : null;
        });
        F.manPidiendo = { rfc: rfc, p: p };
        var soltar = function () { if (F.manPidiendo && F.manPidiendo.p === p) F.manPidiendo = null; };
        p.then(soltar, soltar);
        return p;
    }

    async function cargarManifiesto() {
        if (!F.emisor) return;
        // tras una firma que terminó en error, al volver a abrir la pestaña se pregunta otra vez al servidor cómo quedó
        if (F.manDudoso && F.manDudoso === F.emisor.rfc) { F.manDudoso = null; if (F.man && F.man.rfc === F.emisor.rfc) F.man = null; }
        if (F.man && F.man.rfc === F.emisor.rfc) { pintarManifiesto(); return; }
        var rfc = F.emisor.rfc;
        $("c-man-pacs").innerHTML = '<p class="fa-nota">Cargando…</p>';
        try { await asegurarMan(); }
        catch (e) { if (F.emisor && F.emisor.rfc === rfc) $("c-man-pacs").innerHTML = '<p class="fa-nota">' + esc(e.message) + "</p>"; return; }
        if (F.man && F.emisor && F.man.rfc === F.emisor.rfc) pintarManifiesto();
    }

    function acusePendiente(g) { return !!(g && !g.hay_pdf && g.revision && g.revision.acuse_pendiente); }

    function pintarManifiesto() {
        var m = F.man, exige = exigeManifiesto(), linea = !!m.firma_en_linea;
        var g0 = (m.pacs[0] || {}).guardado;
        $("c-man-estado").textContent = m.firmado ? (acusePendiente(g0) ? "Acuse pendiente" : "Guardado") : exige ? "Falta" : "Opcional";
        $("c-man-estado").className = "fa-chip " + (m.firmado ? (acusePendiente(g0) ? "fa-chip--aviso" : "fa-chip--ok") : "fa-chip--gris");
        $("c-man-obligatorio").hidden = !exige;           // 24-nov-2026: sin exigirlo, la caja dice que es opcional
        $("c-man-opcional").hidden = exige;
        $("c-man-pasos").innerHTML = m.tramite_bloqueado ? "<li>" + esc(m.tramite_bloqueado) + "</li>" : linea
            ? "<li>La empresa necesita su <b>e.firma guardada</b> en Fiscontable (Clientes › su ficha). No es el sello digital.</li>" +
              "<li>Da <b>«Firmar con ICA»</b>. Fiscontable firma con esa e.firma (la llave no sale del servidor) y guarda el acuse en PDF.</li>"
            : "<li>La firma en línea con ICA todavía no está activa en el servidor; el administrador la activa.</li>" +
              "<li>Si ya tienes el <b>acuse del manifiesto de ICA</b> en PDF, súbelo aquí: Fiscontable revisa que sea de esta empresa y lo guarda.</li>";
        var motivo = sinCambiosMan();
        $("c-man-pacs").innerHTML = m.pacs.map(function (p) {
            var g = p.guardado, rv = (g && g.revision) || {}, pendiente = acusePendiente(g);
            var enLinea = linea && p.metodo === "api";
            var datos = g ? [
                g.folio ? "Folio <b>" + esc(g.folio) + "</b>" : "",
                rv.origen === "PDF subido a mano" ? "acuse subido a mano" : rv.solicitud ? "firmado desde Fiscontable" : "",
                rv.ambiente === "pruebas" ? "ambiente de pruebas de ICA" : "",
                rv.nombre ? "Firmó <b>" + esc(rv.nombre) + "</b>" : "",
                rv.sello_verificado ? "✓ Sello comprobado con la e.firma guardada" : ""
            ].filter(Boolean).join(" · ") : "";
            var abrir = p.url && p.metodo !== "api"           // un PAC que se firma en su propia página (hoy ninguno)
                ? '<a class="fa-btn ' + (g ? "fa-btn--suave" : "fa-btn--principal") + '" href="' + esc(p.url) + '" target="_blank" rel="noopener">Abrir página de ' + esc(p.nombre) + " para firmar ↗</a>" : "";
            // Revisión del 21-dic-2026: lo ya firmado desde aquí no se firma otra vez (sería un segundo manifiesto en el PAC; el
            // servidor tampoco lo hace). Con un acuse subido a mano sí: ese no pasó por ICA desde Fiscontable.
            var firmar = enLinea && !motivo && !(g && rv.solicitud)
                ? '<button type="button" class="fa-btn ' + (g ? "fa-btn--suave" : "fa-btn--principal") + '" data-man-firmar data-fc-cambia>Firmar con ICA</button>' : "";
            var chip = g ? (pendiente ? "✓ Firmado · acuse pendiente" : "✓ Firmado" + (g.firmado_en ? " el " + fechaCorta(g.firmado_en + "T12:00:00") : "")) : "Sin manifiesto";
            return '<div class="fa-man-pac' + (g ? " fa-man-pac--ok" : "") + '" data-pac="' + esc(p.id) + '">' +
                '<div class="fa-man-pac__cabeza"><div><small>' + esc(p.etiqueta) + "</small><b>" + esc(p.nombre) + "</b></div>" +
                '<span class="fa-chip ' + (g ? (pendiente ? "fa-chip--aviso" : "fa-chip--ok") : "fa-chip--gris") + '">' + esc(chip) + "</span></div>" +
                (g ? '<p class="fa-nota">' + datos + (g.hay_pdf ? ' · <button type="button" class="fa-link" data-man-bajar="pdf">Ver PDF</button>' : "") + "</p>" : "") +
                (pendiente ? '<p class="fa-aviso fa-aviso--alerta fa-man-pendiente"><b>Acuse pendiente.</b> El manifiesto quedó firmado con ICA, pero SW todavía no entrega el PDF del acuse. ' +
                    (linea ? "Pídelo otra vez en unos minutos." : "") + "</p>" : "") +
                '<div class="fa-man-acciones">' + firmar + abrir +
                (pendiente && linea ? '<button type="button" class="fa-btn fa-btn--suave" data-man-acuse>Pedir el acuse</button>' : "") +
                (motivo ? "" : '<button type="button" class="fa-link" data-man-reemplazar aria-expanded="false">' + (g ? "Reemplazar con otro PDF" : enLinea ? "¿Ya tienes el acuse en PDF? Súbelo" : "Subir el acuse en PDF") + "</button>") +
                (g && !motivo ? '<button type="button" class="fa-link fa-link--rojo" data-man-quitar data-fc-cambia>Quitar</button>' : "") + "</div>" +
                '<div class="fa-rejilla fa-man-subir"' + (g || enLinea || motivo ? " hidden" : "") + ">" +
                '<label class="fa-campo fa-c4"><span>Acuse del manifiesto de ICA en PDF</span><input type="file" accept=".pdf,application/pdf" class="fa-archivo" data-man-pdf></label>' +
                '<div class="fa-campo fa-c2 fa-al-fondo"><button type="button" class="fa-btn ' + (enLinea ? "fa-btn--suave" : "fa-btn--principal") + ' fa-ancho" data-man-guardar data-fc-cambia>Subir y revisar</button></div></div></div>';
        }).join("");
        // si la fila para subir ya está a la vista, el enlace que la abre sobra (en solo consulta no se pinta: lección 8)
        var sub = $("c-man-pacs").querySelector(".fa-man-subir");
        var rem = $("c-man-pacs").querySelector("[data-man-reemplazar]");
        if (sub && rem) rem.hidden = !sub.hidden;
    }

    function msjMan(texto, tipo, el) {
        var m = el || $("msj-man");
        m.textContent = texto || "";
        m.className = "fa-nota fa-man-msj" + (tipo === "error" ? " fa-man-msj--error" : tipo === "ok" ? " fa-man-msj--ok" : tipo === "aviso" ? " fa-man-msj--aviso" : "");
    }

    /* El error de firmar en palabras de quien factura: lo que solo el administrador arregla (la cuenta de SW) se dice así;
       lo demás (e.firma que falta, vencida, SW sin contestar) es el texto del servidor, que ya lo dice claro. */
    function errorFirma(e) {
        var t = String((e && e.message) || "");
        if (/Falta configurar la cuenta de SW/i.test(t)) return "La firma en línea con ICA no está configurada en el servidor. Avísale al administrador; mientras, puedes subir el acuse en PDF.";
        if (/token/i.test(t)) return "ICA (SW) no aceptó la cuenta de Fiscontable para firmar manifiestos. Avísale al administrador. No se firmó nada.";
        if (!e || !e.status) return "No hubo respuesta del servidor. Revisa tu conexión y vuelve a abrir esta pestaña para ver si quedó firmado antes de intentar otra vez.";
        return t || "No se pudo firmar el manifiesto.";
    }

    /* «Firmar con ICA»: confirma (es un trámite con el PAC), firma y deja dicho cómo quedó. decir(texto, tipo) pone el mensaje
       donde va (la caja, la ventana o «Activar facturación»); hecho(r, texto, tipo) recibe la respuesta. */
    async function firmarManifiesto(boton, decir, hecho) {
        decir = decir || msjMan;
        if (!F.emisor || !F.man || F.man.rfc !== F.emisor.rfc || !F.man.firma_en_linea || F.firmandoMan || sinCambiosMan()) return;
        var rfc = F.emisor.rfc, nombre = F.emisor.razon_social || F.emisor.alias || rfc;
        F.firmandoMan = true;                              // también mientras se pregunta: dos clics no abren dos preguntas
        var si = await Fiscontable.confirmar({
            titulo: "¿Firmar el manifiesto con ICA?",
            texto: "Es un trámite con el PAC: Fiscontable firma con la e.firma guardada de " + nombre + " (" + rfc + ") la autorización para que ICA, " +
                "el PAC de MultiFacturas, timbre sus facturas y entregue copia al SAT. Queda registrado en ICA; se hace una sola vez.",
            si: "Firmar con ICA" });
        if (!si || !F.emisor || F.emisor.rfc !== rfc) { F.firmandoMan = false; return; }
        var texto = boton.textContent;
        boton.disabled = true; boton.textContent = "Firmando con ICA…"; boton.setAttribute("aria-busy", "true");
        decir("Firmando con ICA… puede tardar unos segundos.", "");
        var r = null, err = null;
        try { r = await json(rutaMan(rfc) + "/firmar", { method: "POST" }); } catch (e) { err = e; }
        F.firmandoMan = false;
        boton.disabled = false; boton.textContent = texto; boton.removeAttribute("aria-busy");
        if (!F.emisor || F.emisor.rfc !== rfc) {           // cambió de empresa mientras tanto: se dice sin pintar encima de la otra
            if (F.man && F.man.rfc === rfc) F.man = null;
            Fiscontable.toast(err ? "No se firmó el manifiesto de " + rfc + ": " + errorFirma(err) : "Manifiesto de " + rfc + " firmado con ICA.");
            return;
        }
        if (err) { F.manDudoso = rfc; decir(errorFirma(err), "error"); alDiaMan(rfc, decir, hecho); return; }
        F.man = r;
        var a = r.firmado_ahora || {}, folio = a.folio ? " (folio " + a.folio + ")" : "";
        var t = a.ya_estaba
            ? "Esta empresa ya tenía su manifiesto firmado con ICA" + folio + ": no se firmó otra vez." + (a.acuse_pendiente ? " El acuse en PDF sigue pendiente." : "")
            : a.acuse_pendiente
            ? "Quedó firmado con ICA" + folio + ", pero el acuse en PDF quedó pendiente: SW todavía no lo entrega. Da «Pedir el acuse» en unos minutos."
            : "✓ Manifiesto firmado con ICA" + folio + " y acuse guardado." + (exigeManifiesto() ? " Ya puedes timbrar con esta empresa." : "");
        if (hecho) hecho(r, t, a.acuse_pendiente ? "aviso" : "ok");
    }

    /* Tras un error al firmar se vuelve a leer cómo quedó en el servidor: si resulta que sí está firmado (lo firmó otra persona,
       o la respuesta no llegó), se dice y se pinta; si no cambió nada, no se repinta (el botón y el foco se quedan donde están). */
    function alDiaMan(rfc, decir, hecho) {
        json(rutaMan(rfc)).then(function (m) {
            if (!F.emisor || F.emisor.rfc !== rfc) return;
            var antes = !!(F.man && F.man.rfc === rfc && F.man.firmado);
            F.man = m;
            if (!m.firmado || antes) return;
            var g = (m.pacs[0] || {}).guardado || {};
            var t = "Sí quedó firmado con ICA" + (g.folio ? " (folio " + g.folio + ")" : "") + "." + (acusePendiente(g) ? " El acuse en PDF quedó pendiente: da «Pedir el acuse» en unos minutos." : "");
            if (hecho) hecho(m, t, acusePendiente(g) ? "aviso" : "ok"); else decir(t, "ok");
        }, function () { /* sin respuesta: queda el error que ya se dijo */ });
    }

    async function pedirAcuse(boton) {
        if (!F.emisor) return;
        var rfc = F.emisor.rfc;
        boton.disabled = true; msjMan("Pidiendo el acuse a SW…");
        try {
            var r = await json(rutaMan(rfc) + "/sw");
            var m = await json(rutaMan(rfc));
            if (!F.emisor || F.emisor.rfc !== rfc) return;
            F.man = m;
            despuesManifiesto(r.acuse_completado ? "✓ Ya llegó el acuse del manifiesto; quedó guardado." :
                !r.disponible ? "La firma en línea con ICA no está configurada en el servidor. Avísale al administrador." :
                "SW todavía no entrega el acuse. Vuelve a pedirlo más tarde; el manifiesto ya cuenta como firmado.", r.acuse_completado ? "ok" : "aviso");
        } catch (e) { if (F.emisor && F.emisor.rfc === rfc) { msjMan(errorFirma(e), "error"); boton.disabled = false; } }
    }

    async function manifiestoClic(ev) {
        var caja = ev.target.closest("[data-pac]"); if (!caja || !F.emisor) return;
        var pac = caja.dataset.pac, base = rutaMan(F.emisor.rfc);
        var rem = ev.target.closest("[data-man-reemplazar]");
        if (rem) { var sb = caja.querySelector(".fa-man-subir"); sb.hidden = !sb.hidden; rem.setAttribute("aria-expanded", String(!sb.hidden)); if (!sb.hidden) sb.querySelector("input").focus(); return; }
        var f = ev.target.closest("[data-man-firmar]");
        if (f) { firmarManifiesto(f, null, function (r, t, tipo) { despuesManifiesto(t, tipo); }); return; }
        var ac = ev.target.closest("[data-man-acuse]");
        if (ac) { pedirAcuse(ac); return; }
        var b = ev.target.closest("[data-man-bajar]");
        if (b) {
            try {
                var r = await api(base + "/" + pac + "/" + b.dataset.manBajar);
                var url = URL.createObjectURL(await r.blob()), a = document.createElement("a");
                a.href = url; a.download = "Manifiesto_" + pac.toUpperCase() + "_" + F.emisor.rfc + "." + b.dataset.manBajar;
                document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
            } catch (e) { msjMan(e.message, "error"); }
            return;
        }
        var rfc = F.emisor.rfc, sigue = function () { return !!(F.emisor && F.emisor.rfc === rfc); };   // la respuesta es de ESTA empresa
        if (ev.target.closest("[data-man-quitar]")) {
            if (!(await Fiscontable.preguntar("¿Quitar el acuse guardado de este PAC? (no cambia nada en el PAC ni en el SAT)")) || !sigue()) return;
            try { var mq = await json(base + "/" + pac, { method: "DELETE" }); if (sigue()) { F.man = mq; despuesManifiesto("Acuse quitado."); } }
            catch (e) { if (sigue()) msjMan(e.message, "error"); }
            return;
        }
        var g = ev.target.closest("[data-man-guardar]");
        if (g) {
            var pdf = caja.querySelector("[data-man-pdf]").files[0];
            if (!pdf) { msjMan("Elige el PDF del acuse del manifiesto de ICA.", "error"); return; }
            var cuerpo = new FormData();
            cuerpo.append("pac", pac);
            cuerpo.append("pdf", pdf);
            g.disabled = true; g.textContent = "Revisando…"; msjMan("");
            try {
                var ms = await json(base, { method: "POST", body: cuerpo });
                if (!sigue()) return;
                F.man = ms;
                var rv = F.man.revision || {};
                despuesManifiesto("✓ Manifiesto revisado y guardado" + (rv.folio ? " (" + rv.folio + ")" : "") + (exigeManifiesto() ? ". Ya puedes timbrar con esta empresa." : "."), "ok");
            } catch (e) { if (sigue()) { msjMan(e.message, "error"); g.disabled = false; g.textContent = "Subir y revisar"; } }
        }
    }

    function despuesManifiesto(texto, tipo) {
        actualizarEmisor(Object.assign({}, F.emisor, { manifiesto: F.man.firmado }));
        msjMan(texto, tipo);
    }

    function pintarFolio() {
        if (!F.emisor) return;
        var serie = F.tipo === "I" ? F.emisor.serie_i : F.emisor.serie_e;
        var folio = F.tipo === "I" ? F.emisor.folio_i : F.emisor.folio_e;
        $("t-folio").textContent = "Será " + (F.tipo === "I" ? "la factura " : "la nota de crédito ") + (serie ? serie + "-" : "") + folio + ".";
        $("cinta-folio").innerHTML = "<small>" + (F.tipo === "I" ? "Siguiente factura" : "Siguiente nota") + "</small><b>" + esc((serie ? serie + "-" : "") + folio) + "</b>";
        $("btn-timbrar").textContent = F.tipo === "I" ? "Timbrar factura" : "Timbrar nota de crédito";
    }

    function actualizarEmisor(nuevo) {
        F.cfg.empresas = F.cfg.empresas.map(function (e) { return e.rfc === nuevo.rfc ? nuevo : e; });
        if (F.emisor && F.emisor.rfc !== nuevo.rfc) return;          // 25-dic-2026: se guardó algo de A y ya se está en B: el emisor sigue siendo B
        F.emisor = nuevo;
        pintarEmisor();
    }

    /* 22-nov-2026 (auditoría, factura-v1): el folio siguiente solo se manda si la persona lo cambió. Antes iba siempre el
       que tenía la pantalla al abrirse: si otra persona timbraba mientras tanto, «Guardar» regresaba el folio y salían dos
       facturas con el mismo número. (El servidor, además, rechaza un folio que ya se timbró.) */
    function folioSiCambio(id) {
        var v = parseInt($(id).value, 10) || 1;
        return String(v) === $(id).dataset.cargado ? undefined : v;
    }

    async function guardarConfig() {
        var b = $("btn-guardar-config");
        b.disabled = true;
        $("msj-config").textContent = "";
        try {
            actualizarEmisor(await enviar("/api/facturacion/emisores/" + encodeURIComponent(F.emisor.rfc), "PUT", {
                regimen: $("c-regimen").value || null, cp: $("c-cp").value.trim() || null,
                serie_i: $("c-serie-i").value.trim(), serie_e: $("c-serie-e").value.trim(),
                folio_i: folioSiCambio("c-folio-i"), folio_e: folioSiCambio("c-folio-e"),
                serie_p: $("c-serie-p").value.trim(), folio_p: folioSiCambio("c-folio-p")
            }));
            $("msj-config").textContent = "✓ Guardado.";
        } catch (e) { $("msj-config").textContent = e.message; }
        b.disabled = false;
    }

    /* La casilla de la autorización del titular para subir los sellos (19-nov-2026): se esconde si la empresa ya la tiene. */
    function prepararAutoriza() {
        if (!window.FcAutorizacion || !F.emisor) return;
        if (!F.autCsd) F.autCsd = FcAutorizacion.montar("c-csd-autoriza");
        F.autorizada = false;
        var rfc = F.emisor.rfc;
        F.autCsd.rfc(rfc).then(function () { if (F.emisor && F.emisor.rfc === rfc) { F.autorizada = F.autCsd.marcada(); if ($("act-pasos") && F.autorizada) pintarActivar(); } });
    }

    function autorizaCsd(caja) {          // la casilla del paso «Sello» de Activar facturación
        var c = caja && caja.querySelector("[data-autoriza]");
        if (F.autorizada || !c || c.checked) return true;
        var m = c.closest("[data-autoriza-caja]"); m.classList.add("fc-autoriza--falta"); m.querySelector("[data-autoriza-error]").hidden = false;
        return false;
    }

    async function guardarCsd() {
        var cer = $("c-cer").files[0], key = $("c-key").files[0], pass = $("c-pass").value;
        if (!cer || !key || !pass) { $("msj-csd").textContent = "Elige el .cer, el .key y escribe la contraseña."; return; }
        if (F.autCsd && !F.autCsd.exigir()) { $("msj-csd").textContent = "Marca la casilla de la autorización del titular."; return; }
        var cuerpo = new FormData();
        cuerpo.append("cer", cer); cuerpo.append("key", key); cuerpo.append("password", pass);
        cuerpo.append("autorizo", F.autCsd ? F.autCsd.valor() : "false");
        var b = $("btn-guardar-csd");
        b.disabled = true; b.textContent = "Revisando…";
        $("msj-csd").textContent = "";
        try {
            actualizarEmisor(await json("/api/facturacion/emisores/" + encodeURIComponent(F.emisor.rfc) + "/csd", { method: "POST", body: cuerpo }));
            $("c-pass").value = ""; $("c-cer").value = ""; $("c-key").value = "";
            if (F.autCsd) F.autCsd.confirmada(); F.autorizada = true;
            $("msj-csd").textContent = "✓ CSD guardado.";
        } catch (e) { $("msj-csd").textContent = e.message; }
        b.disabled = false; b.textContent = "Guardar CSD";
    }

    async function quitarCsd() {
        var de = F.emisor;                   // lo que se guarda es de ESTA empresa aunque al contestar ya se esté en otra (lección 332)
        if (!(await Fiscontable.preguntar("¿Quitar el CSD guardado de esta empresa? Ya no podrá timbrar hasta que subas otro."))) return;
        try {
            await api("/api/facturacion/emisores/" + encodeURIComponent(de.rfc) + "/csd", { method: "DELETE" });
            actualizarEmisor(Object.assign({}, de, { csd: null, listo: false, faltan: de.faltan.concat(["CSD (sello digital)"]) }));
        } catch (e) { $("msj-csd").textContent = e.message; }
    }

    async function moverTimbres(signo) {
        var n = parseInt($("c-timbres-n").value, 10);
        if (!n || n < 1) { $("msj-timbres").textContent = "Escribe cuántos."; return; }
        try {
            var de = F.emisor, r = await enviar("/api/facturacion/timbres/" + encodeURIComponent(de.rfc), "PUT", { cantidad: signo * n });
            F.cfg.timbres_cuenta = r.timbres_cuenta;
            actualizarEmisor(Object.assign({}, de, { timbres: r.timbres_empresa, alta_pac: de.alta_pac || !!r.en_pac }));
            $("msj-timbres").textContent = r.en_pac ? "✓ Listo. En MultiFacturas puede tardar hasta 5 minutos en aplicarse." : "✓ Listo.";
        } catch (e) { $("msj-timbres").textContent = e.message; }
    }

    /* ---------------------------------------------------- nueva factura */
    function estadoCaptura(texto) { $("estado-borrador").classList.toggle("fa-estado--ojo", /^Ojo:/.test(texto || "")); $("estado-borrador").textContent = texto; $("estado-borrador").hidden = !texto; }

    function conceptoVacio() {
        return { cantidad: 1, clave_unidad: "E48", clave_prod: "01010101", descripcion: "", valor_unitario: "", descuento: "", iva: "16", objeto_imp: "02",
                 ret_isr: "", ret_iva: "", no_identificacion: "", cuenta_predial: "", modo: "unitario", final: "", producto_id: null, seis: false, error: null };
    }

    function nuevaFactura(conservar) {          // conservar = lo recordado de esta empresa se queda (no se pudo guardar)
        if (!conservar) olvidarCaptura();
        F.desde = Date.now(); F.firmaBase = null; F.firmaGuardada = null; F.cotNueva = false; $("sigue").hidden = true;
        F.porComprobar = F.lugarQuiere = F.prefEn = null;
        F.conceptos = [conceptoVacio()]; F.abierto = 0;
        F.borradorId = null; F.tcManual = false; F.tcAntes = ""; F.relaciones = []; F.claveEnvio = nuevaClave(); F.sustituye = null; F.notaFecha = "";
        $("rel-activar").checked = false; $("p-nota").textContent = "";
        ["r-rfc", "r-nombre", "r-cp", "rel-uuid", "p-condiciones", "r-buscar", "p-tc", "p-fecha", "p-notas", "r-taxid", "p-pedido", "t-objetivo"].forEach(function (id) { $(id).value = ""; });
        $("objetivo-form").hidden = true; $("btn-ajustar").setAttribute("aria-expanded", "false");
        F.clienteGuardado = null; F.clienteNuevo = false; F.recurrenteId = null; F.cotizacionId = null; F.facturandoCot = null;
        ponerLocales(null);
        if ($("btn-cotizacion")) $("btn-cotizacion").textContent = "Guardar como cotización";
        pintarRelaciones();
        $("r-regimen").value = "";
        $("r-uso").value = F.tipo === "E" ? "G02" : "G03";
        $("p-moneda").value = "MXN";
        $("r-guardar").checked = true;
        $("r-aviso").hidden = true;
        $("t-error").hidden = true;
        estadoCaptura("");
        verMoneda();
        verFecha();
        verGlobal();
        verExtranjero();
        verRelaciones();
        pintarRelaciones();
        pintarConceptos();
        pintarCliente();
        if (F.paso) irPaso(1);
    }

    /* Llena el formulario con una captura (prefactura o factura copiada). regreso = la que se llevaba en esta pestaña
       (recuperarCaptura): sin cambiar de vista ni de paso. */
    function ponerCaptura(cap, avisos, regreso) {
        cap = cap || {};
        F.desde = Date.now(); F.firmaGuardada = null; F.cotNueva = false; $("sigue").hidden = true;
        F.porComprobar = F.lugarQuiere = F.prefEn = null;
        /* 25-dic-2026: sin las ligas de lo que hubiera antes (quien la abre pone las suyas después): copiar una factura mientras se
           facturaba una cotización dejaba esa cotización como facturada con la copia */
        F.borradorId = F.recurrenteId = F.cotizacionId = F.facturandoCot = F.sustituye = null;
        $("btn-cotizacion").textContent = "Guardar como cotización";
        ponerTipo(cap.tipo === "E" ? "E" : "I");
        var r = cap.receptor || {};
        $("r-rfc").value = r.rfc || ""; $("r-nombre").value = r.nombre || ""; $("r-cp").value = r.cp || "";
        $("r-regimen").value = r.regimen || ""; $("r-uso").value = r.uso || (F.tipo === "E" ? "G02" : "G03");
        $("r-buscar").value = "";
        $("p-metodo").value = cap.metodo_pago || "PUE";
        $("p-forma").value = cap.forma_pago || "03";
        $("p-forma").disabled = $("p-metodo").value === "PPD";
        $("p-condiciones").value = cap.condiciones || "";
        $("p-moneda").value = cap.moneda === "USD" ? "USD" : "MXN";
        /* 22-nov-2026 (auditoría, factura-3): el tipo de cambio de una prefactura, recurrente, cotización, copia o XML era
           el de cuando se guardó y quedaba como «escrito a mano»: la factura salía con uno de hace semanas. Ahora se trae el
           del día (FIX de Banxico) y la nota dice si cambió; si no hay FIX, se deja el que traía y se pide revisarlo. */
        $("p-tc").value = ""; F.tcManual = false; F.tcAntes = cap.moneda === "USD" && cap.tipo_cambio ? String(cap.tipo_cambio) : "";
        $("p-fecha").value = "";
        F.notaFecha = "";
        if (cap.fecha && !cap.fecha_original) {
            var fp = new Date(cap.fecha.slice(0, 19)), minp = new Date(Date.now() - 71 * 3600000 + 10 * 60000);
            if (!isNaN(fp) && fp >= minp && fp <= new Date()) { $("p-fecha").value = cap.fecha.slice(0, 16); F.notaFecha = (regreso ? "La fecha que elegiste" : "Fecha de la prefactura") + ": se timbra con ella (el SAT la acepta hasta " + fechaCorta(new Date(fp.getTime() + 71 * 3600000 + 50 * 60000).toISOString()) + ")."; }
            else if (!isNaN(fp)) { $("p-fecha").value = fechaLocal(minp); F.notaFecha = (regreso ? "Habías elegido el " : "La prefactura tenía fecha del ") + fechaCorta(cap.fecha) + ", que el SAT ya no acepta: quedó la más antigua posible (72 horas). Bórrala para usar la de hoy."; }
        }
        if (cap.fecha_original) {
            // La original dentro de las 72 horas: se queda su fecha; si es más vieja, la más antigua que el SAT acepta
            var orig = new Date(cap.fecha_original.slice(0, 19)), min = new Date(Date.now() - 71 * 3600000 + 10 * 60000);
            if (!isNaN(orig)) {
                if (orig >= min && orig <= new Date()) { $("p-fecha").value = cap.fecha_original.slice(0, 16); F.notaFecha = "Se quedó la fecha de la original."; }
                else { $("p-fecha").value = fechaLocal(min); F.notaFecha = "La original es del " + fechaCorta(cap.fecha_original) + ": quedó la fecha más antigua que el SAT acepta (72 horas). Bórrala para usar la de hoy."; }
            }
        }
        $("p-notas").value = cap.notas || "";
        $("p-pedido").value = cap.pedido || "";
        $("r-guardar").checked = cap.guardar_cliente !== false;
        var rel = cap.relacionados || [];
        F.relaciones = (Array.isArray(rel) ? rel : [rel]).filter(function (g) { return g && (g.uuids || []).length; })
            .map(function (g) { return { tipo_relacion: g.tipo_relacion || (F.tipo === "E" ? "01" : "04"), uuids: g.uuids.slice() }; });
        $("rel-activar").checked = F.relaciones.length > 0;
        $("rel-uuid").value = "";
        $("r-pais").value = r.residencia || "USA"; $("r-taxid").value = r.num_reg_id || "";
        F.claveEnvio = nuevaClave();
        var g = cap.global || {};
        if (g.periodicidad) $("g-periodicidad").value = g.periodicidad;
        if (g.meses) $("g-meses").value = g.meses;
        if (g.anio) $("g-anio").value = g.anio;
        F.conceptos = (cap.conceptos || []).map(function (c) { return Object.assign(conceptoVacio(), c, { descuento: c.descuento || "", seis: !!c.seis_decimales }); });
        if (!F.conceptos.length) F.conceptos = [conceptoVacio()];
        F.abierto = F.conceptos.length === 1 && conceptoEnBlanco(F.conceptos[0]) ? 0 : -1;
        marcarErrores();
        ponerLocales(cap.impuestos_locales || []);

        var claveR = (r.rfc || "").toUpperCase() === "XEXX010101000" ? "XEXX010101000:" + String(r.num_reg_id || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase() : (r.rfc || "").toUpperCase();
        var yaGuardado = (F.receptores || []).filter(function (x) { return (x.clave || x.rfc) === claveR; })[0];
        F.clienteGuardado = yaGuardado ? { nombre: yaGuardado.nombre || "", cp: yaGuardado.cp || "", regimen: yaGuardado.regimen || "" } : null;
        F.clienteNuevo = false; $("r-actualizar").checked = false;
        verMoneda(); verFecha(); verGlobal(); verExtranjero(); pintarConceptos(); pintarRelaciones(); verRelaciones(); pintarCliente();
        verFecha();
        $("t-error").hidden = true;
        var a = $("r-aviso");
        a.hidden = !(avisos && avisos.length);
        a.innerHTML = avisos && avisos.length ? "<b>Revisa:</b> " + avisos.map(esc).join(" · ") : "";
        F.firmaBase = firmaCaptura();              // así como se abrió: mientras siga igual, no hay nada que perder
        if (regreso) return;
        vista("nueva");
        irPaso(1);
        window.scrollTo({ top: 0, behavior: "smooth" });
    }

    /* ---------------------------------------------------- que no se pierda lo capturado (25-dic-2026)
       El dueño: «si me cambio de pestaña de factura a otro y regreso, empiezo de nuevo; no está padre eso». La captura vivía solo en
       la memoria de la página. Ahora se recuerda en ESTA pestaña del navegador (sessionStorage: dos pestañas no se pisan, y al cerrar
       sesión se borra con todo lo de la pestaña, olvidarCuenta en barra.js) y al regresar sigue como estaba.
         · La llave lleva la persona, su espacio (y «Ver como») y la empresa: nunca se devuelve lo de otra.
         · Va con su MISMA clave de envío: aunque se hubiera timbrado sin que llegara la respuesta, el servidor no timbra otra. Antes de
           devolverla se le pregunta (captura-estado): si ya salió, se olvida y se dice; si se está revisando con el PAC, también.
         · Se olvida al timbrar, guardar (prefactura o cotización), empezar de nuevo o descartar.
         · De otro día: el tipo de cambio y la fecha pasan por lo mismo que una prefactura (ponerCaptura) y el aviso lo dice.
         · Lo que llega a ocupar el formulario (abrir una prefactura, también por enlace; una cotización, copiar otra…) pasa antes por
           soltarCaptura: si hay algo sin guardar, se pregunta. */
    var LLAVE_CAPTURA = "fa-captura:";
    async function prepararRecuerdo() {
        if (F.incrustado) return;                   // Configuración dentro de su ventana: misma pestaña, pero ahí no se captura
        var p = null;
        try { p = await Fiscontable.perfil(); } catch (e) { /* sin perfil no se recuerda nada */ }
        if (!p || p._error || !(p.persona || p.correo)) return;
        var quien = (p.viendo_como && p.viendo_como.admin) || p.persona || p.correo;          // en «Ver como» la persona es el administrador
        F.deQuien = [quien, p.correo || "", (p.viendo_como && p.viendo_como.correo) || "", (p.espacio && p.espacio.tipo) || ""].join("|");
        try {                                       // lo de otra persona que haya entrado antes en esta pestaña no se queda
            Object.keys(sessionStorage).forEach(function (k) {
                if (k.indexOf(LLAVE_CAPTURA) === 0 && k.indexOf(LLAVE_CAPTURA + quien + "|") !== 0) sessionStorage.removeItem(k);
            });
        } catch (e) { /* sin almacenamiento */ }
        var pronto = null;
        ["input", "change", "click"].forEach(function (t) {
            document.addEventListener(t, function () { clearTimeout(pronto); pronto = setTimeout(recordarCaptura, 400); });
        });
        document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") recordarCaptura(); });
        window.addEventListener("pagehide", function () { recordarCaptura(); if (F.canal) F.canal.close(); F.canal = null; });
        window.addEventListener("fiscontable:olvidar", function () { F.deQuien = null; });
        // «Atrás» puede devolver esta página tal como quedó: si otra de esta pestaña ya cambió lo recordado (lo timbró, lo descartó), se recarga
        window.addEventListener("pageshow", function (e) {
            if (!e.persisted) return;
            abrirCanalCaptura();
            if (!F.deQuien || !F.emisor) return;
            var hay = null; try { hay = sessionStorage.getItem(llaveCaptura()); } catch (x) { /* sin almacenamiento */ }
            if (hay !== (F.recordado || null)) { F.deQuien = null; location.reload(); }
        });
        abrirCanalCaptura();
    }
    // Al duplicar la pestaña el navegador copia lo recordado: la que ya la tiene abierta contesta y en la copia se empieza de cero
    function abrirCanalCaptura() {
        try {
            F.canal = new BroadcastChannel("fa-captura");
            F.canal.onmessage = function (e) {
                if (F.canal && e.data && e.data.clave && e.data.clave === F.claveEnvio && hayCaptura()) F.canal.postMessage({ laTengo: e.data.clave });
            };
        } catch (e) { F.canal = null; }
    }
    function llaveCaptura() { return LLAVE_CAPTURA + F.deQuien + "|" + F.emisor.rfc; }
    function olvidarCaptura() {
        F.recordado = null;
        if (!F.deQuien || !F.emisor) return;
        try { sessionStorage.removeItem(llaveCaptura()); } catch (e) { /* sin almacenamiento */ }
    }
    // Lo capturado, para saber si cambió: sin la clave ni lo que se mueve solo (cliente guardado o no, sucursal, tipo de cambio del día)
    function firmaCaptura() {
        var c = captura();
        ["clave_envio", "cotizacion_id", "recurrente_id", "guardar_cliente", "lugar_expedicion"].forEach(function (k) { delete c[k]; });
        if (!F.tcManual) delete c.tipo_cambio;
        return JSON.stringify(c);
    }
    function sinGuardar() { if (!hayCaptura()) return false; var f = firmaCaptura(); return f !== F.firmaBase && f !== F.firmaGuardada; }
    // ¿Se mandó a timbrar y no se sabe si salió?
    function enDuda() { return F.enCamino ? MSJ_SIN_RESPUESTA : !$("t-error").hidden && $("t-error").classList.contains("fa-error--revisando") ? $("t-error").textContent : ""; }
    function recordarCaptura() {
        if (!F.deQuien || !F.emisor || F.recuperando || F.recuperada !== F.emisor.rfc) return false;
        if (!hayCaptura() || firmaCaptura() === F.firmaGuardada) { olvidarCaptura(); return false; }
        var cap = captura(), enviados = F.conceptos.filter(function (c) { return !conceptoEnBlanco(c) || F.conceptos.length === 1; });
        var texto = JSON.stringify({ v: 1, de: F.deQuien, rfc: F.emisor.rfc, en: Date.now(), desde: F.desde, captura: cap, paso: F.paso || 1,
            abierto: enviados.indexOf(F.conceptos[F.abierto]), borradorId: F.borradorId, recurrenteId: F.recurrenteId, cotizacionId: F.cotizacionId,
            facturandoCot: F.facturandoCot, cotNueva: F.cotNueva, sustituye: F.sustituye, estado: $("estado-borrador").textContent, firmaBase: F.firmaBase,
            duda: enDuda(), prefEn: F.prefEn,
            // el C.P. elegido, también si es el fiscal (la captura lo manda vacío y al regresar quedaba la sucursal predeterminada)
            lugar: !$("cinta-lugar").hidden ? $("c-lugar").value : F.lugarQuiere && F.lugarQuiere.rfc === F.emisor.rfc ? F.lugarQuiere.cp : null,
            clienteGuardado: F.clienteGuardado, clienteNuevo: F.clienteNuevo, tcManual: F.tcManual, avisos: $("r-aviso").hidden ? "" : $("r-aviso").textContent });
        try { sessionStorage.setItem(llaveCaptura(), texto); F.recordado = texto; return true; }
        catch (e) { olvidarCaptura(); return false; }          // sin lugar: mejor nada que una vieja
    }
    function laTieneOtraPestana(clave) {
        if (!F.canal) return Promise.resolve(false);
        return new Promise(function (listo) {
            var canal = F.canal, fin = function (si) { canal.removeEventListener("message", oir); listo(si); };
            var oir = function (e) { if (e.data && e.data.laTengo === clave) fin(true); };
            canal.addEventListener("message", oir);
            canal.postMessage({ clave: clave });
            setTimeout(function () { fin(false); }, 250);
        });
    }
    /* ¿Lo de g (lo recordado) ya se timbró? Lo contesta el servidor (captura-estado); null = no se pudo preguntar */
    async function preguntarEstado(g) {
        var cap = g.captura, tope = new AbortController(), reloj = setTimeout(function () { tope.abort(); }, 8000);
        var p = { rfc: g.rfc, clave: cap.clave_envio, hace: Math.max(0, Math.ceil((Date.now() - (g.desde || g.en)) / 1000)), receptor: (cap.receptor || {}).rfc || "",
            prefactura: g.borradorId || g.recurrenteId || "", cotizacion: g.facturandoCot || g.cotizacionId || "", sustituye: sustituidos(cap).join(",") };
        try { return await json("/api/facturacion/captura-estado?" + new URLSearchParams(p), { signal: tope.signal }); }
        catch (e) { return null; }
        finally { clearTimeout(reloj); }
    }
    function sustituidos(cap) {
        return (cap.relacionados || []).filter(function (r) { return r && r.tipo_relacion === "04"; }).reduce(function (l, r) { return l.concat(r.uuids || []); }, []).slice(0, 20);
    }
    function avisarTimbrada(est, g) {
        aviso("Lo que llevabas ya se timbró: " + est.folio + ". Está en Emitidas." + (g.sustituye && !est.original_cancelada ? " Falta cancelar la que sustituye, con motivo 01." : ""), "alerta");
    }
    // Lo que cambió mientras tanto en la prefactura, la cotización o la factura que sustituye; "" si nada
    function cambioDeLigas(est, g) {
        if (g.facturandoCot && est.cotizacion_factura) return "Ojo: la cotización de la que venía ya se facturó (" + est.cotizacion_factura + "). Si timbras esta, salen dos.";
        if (est.original_cancelada) return "Ojo: la factura que ibas a sustituir ya está cancelada. Revisa en Emitidas si ya hay otra antes de timbrar esta.";
        if ((g.borradorId || g.recurrenteId) && !est.prefactura) return "La prefactura de la que venía ya no está: si la guardas, queda como nueva.";
        if ((g.cotizacionId || g.facturandoCot) && !est.cotizacion) return "La cotización de la que venía ya no se puede cambiar: si la guardas, lleva folio nuevo.";
        if (g.prefEn && est.prefactura_en && est.prefactura_en !== g.prefEn) return "La prefactura de la que venía cambió después de que la abriste: esta es tu versión. Si la guardas, reemplaza a la otra.";
        return "";
    }
    /* Al regresar no se pudo preguntar y viene de algo que otra pestaña, otra persona o la automática pudo timbrar (con otra clave): se
       pregunta antes de timbrar. true = adelante. */
    async function comprobarAntes() {
        var g = F.porComprobar, est = await preguntarEstado(g);
        if (F.porComprobar !== g) return false;          // entretanto se cambió de empresa o de factura
        var err = $("t-error"), dice = function (t) { err.textContent = t; err.hidden = false; };
        if (!est) { dice("No pudimos comprobar si ya se timbró en otro lado. No se mandó nada: intenta de nuevo en un momento."); return false; }
        if (est.estado === "timbrada") { nuevaFactura(); avisarTimbrada(est, g); return false; }
        if (est.estado === "revisando") { err.classList.add("fa-error--revisando"); dice(est.mensaje); return false; }
        F.porComprobar = null;
        var cambio = cambioDeLigas(est, g);
        soltarLigas(est, g);
        if (cambio) dice(cambio);
        return !cambio;
    }
    function soltarLigas(est, g) {
        if (!est.prefactura) F.borradorId = F.recurrenteId = null;
        if (!est.cotizacion) F.cotizacionId = null;
        if (!est.cotizacion && !est.cotizacion_factura) F.facturandoCot = null;       // ya facturada: sigue ligada y el servidor pregunta antes de otra
        if (est.original_cancelada) F.sustituye = null;
        $("btn-cotizacion").textContent = F.cotizacionId ? "Guardar cambios de la cotización" : "Guardar como cotización";
    }
    async function recuperarCaptura() {
        if (!F.deQuien) return;
        var rfc = F.emisor.rfc, g = null, crudo = null;
        try { crudo = sessionStorage.getItem(llaveCaptura()); g = JSON.parse(crudo || "null"); } catch (e) { g = null; }
        if (!crudo) return;
        if (!g || g.v !== 1 || g.de !== F.deQuien || g.rfc !== rfc || !g.captura || !g.captura.clave_envio) { olvidarCaptura(); return; }
        var panel = document.querySelector('[data-panel="nueva"]'), est = null, otra = false, cap = g.captura;
        panel.inert = true;                         // un momento: que nadie escriba en el formulario que se va a llenar
        $("sigue-txt").textContent = "Recuperando lo que llevabas…"; $("btn-sigue-nueva").hidden = true; $("sigue").hidden = false;
        try {
            var r = await Promise.all([laTieneOtraPestana(cap.clave_envio), preguntarEstado(g)]);
            otra = r[0]; est = r[1];
        } finally { panel.inert = false; $("sigue").hidden = true; $("btn-sigue-nueva").hidden = false; }
        if (!F.emisor || F.emisor.rfc !== rfc || !F.deQuien) return;
        try { if (sessionStorage.getItem(llaveCaptura()) !== crudo) return; } catch (e) { return; }      // se borró mientras se preguntaba (cerrar sesión, Alt+N)
        if (est && est.estado === "timbrada") { olvidarCaptura(); avisarTimbrada(est, g); return; }
        if (otra) { olvidarCaptura(); aviso("Lo que llevabas sigue abierto en tu otra pestaña.", "alerta"); return; }
        ponerCaptura(cap, null, true);
        F.claveEnvio = cap.clave_envio;             // la misma: si ya hubiera salido, el servidor regresa esa y no timbra otra
        F.desde = g.desde || g.en; F.firmaBase = g.firmaBase; F.sustituye = g.sustituye || null; F.cotNueva = !!g.cotNueva;
        F.borradorId = g.borradorId || null; F.recurrenteId = g.recurrenteId || null; F.cotizacionId = g.cotizacionId || null; F.facturandoCot = g.facturandoCot || null;
        F.prefEn = g.prefEn || null;
        soltarLigas(est || { prefactura: true, cotizacion: true }, g);
        F.porComprobar = !est && (g.borradorId || g.recurrenteId || g.cotizacionId || g.facturandoCot || sustituidos(cap).length) ? g : null;
        estadoCaptura((est && cambioDeLigas(est, g)) || g.estado || "");
        F.clienteGuardado = g.clienteGuardado || null; F.clienteNuevo = !!g.clienteNuevo;
        if (F.clienteGuardado) { $("r-actualizar").checked = cap.guardar_cliente === true; $("r-guardar").checked = true; }
        if (g.avisos) { $("r-aviso").textContent = g.avisos; $("r-aviso").hidden = false; }
        var hoy = new Date().toDateString() === new Date(g.en).toDateString();
        if (hoy && g.tcManual && cap.moneda === "USD") { F.tcManual = true; F.tcAntes = ""; $("p-tc").value = cap.tipo_cambio || ""; }      // de otro día se trae el de hoy
        if (g.lugar || cap.lugar_expedicion) { F.lugarQuiere = { rfc: rfc, cp: g.lugar || cap.lugar_expedicion }; ponerLugar(); }
        if (g.abierto >= 0) { F.abierto = g.abierto; pintarConceptos(); }
        pintarCliente(); verRelaciones(); calcular();
        irPaso(Math.min(4, Math.max(1, +g.paso || 1)));
        $("sigue-txt").textContent = "Seguimos con lo que llevabas" + (hoy ? "." : " (del " + fechaDia(fechaLocal(new Date(g.en))) + "): revisa la fecha y los impuestos.");
        $("sigue").hidden = false;
        // sin respuesta del servidor: lo que decía al salir. «Libre» recién mandada: puede ir todavía en camino (la fila de la empresa)
        var duda = !est ? g.duda : est.estado === "revisando" ? est.mensaje : g.duda === MSJ_SIN_RESPUESTA && Date.now() - g.en < 180000 ? g.duda : "";
        if (duda) { $("t-error").classList.add("fa-error--revisando"); $("t-error").textContent = duda; $("t-error").hidden = false; }
        setTimeout(recordarCaptura, 0);             // ya con lo que quedó (cuando F.recuperando se suelte)
    }

    /* Antes de ocupar el formulario con otra cosa. true = adelante. Sin cambios por guardar no pregunta. Cerrar la ventana (Esc) o
       «Seguir con ella» dejan todo como estaba. */
    async function soltarCaptura() {
        if (F.recuperando) await F.recuperando;
        var duda = enDuda();
        if (!F.emisor || (!sinGuardar() && !duda)) return true;
        var que = F.cotNueva || F.cotizacionId ? "cotización" : F.tipo === "E" ? "nota de crédito" : "factura";
        var r = await preguntarPorCaptura({ titulo: "Tienes una " + que + " sin terminar",
            texto: [$("r-nombre").value.trim() || $("r-rfc").value.trim() || "Sin receptor", dineroM(calcular().total, $("p-moneda").value)].join(" · ") + ". " +
                (duda ? "Se mandó a timbrar y no sabemos si salió: revisa Emitidas antes de volver a hacerla. " : "") + "¿Qué hacemos con ella?",
            si: "Guardar como prefactura", seguir: "Seguir con ella" });
        if (r === "descartar") return true;
        if (r === "guardar") {
            if (await guardarCapturaDe(F.emisor)) { await cargarBorradores(); return true; }
            Fiscontable.toast(F.noGuardo + " Sigue aquí, como estaba.");
        }
        if (F.vista !== "nueva" && r !== null) vista("nueva");
        return false;
    }

    function ponerTipo(tipo) {
        F.tipo = tipo;
        $("tipo-doc").value = tipo;
        $("t-titulo").textContent = tipo === "E" ? "Nota de crédito" : "Factura";
        $("rel-tipo").value = tipo === "E" ? "01" : "04";
        $("btn-anticipo").hidden = tipo !== "I";
        verRelaciones();
        if (tipo === "E" && $("r-uso").value === "G03") $("r-uso").value = "G02";
        if (tipo === "I" && $("r-uso").value === "G02") $("r-uso").value = "G03";
        pintarFolio();
        verGlobal();
    }

    /* Impuestos más comunes en un solo menú; «Personalizado» abre los de cada tipo en el detalle del concepto */
    var IMPUESTOS = {
        "16": ["IVA 16%", "02", "16", "", ""], "8": ["IVA 8% (frontera)", "02", "8", "", ""], "0": ["IVA 0%", "02", "0", "", ""],
        "exento": ["Exento de IVA", "02", "exento", "", ""], "no": ["No objeto de imp.", "01", "16", "", ""],
        "hon": ["IVA 16% · honorarios", "02", "16", "10", "10.6667"], "resico": ["IVA 16% · RESICO", "02", "16", "1.25", ""],
        "resico2": ["IVA 16% · RESICO e IVA", "02", "16", "1.25", "10.6667"], "flete": ["IVA 16% · fletes", "02", "16", "", "4"],
        "sub": ["IVA 16% · subcontrat.", "02", "16", "", "6"], "exhon": ["Exento · ret. ISR 10%", "02", "exento", "10", ""], "otro": ["Personalizado…", null, null, null, null]
    };
    var DETALLE_IMP = { hon: "Retiene ISR 10 % e IVA 2/3 (persona moral que paga honorarios o arrendamiento)", resico: "Retiene ISR 1.25 % (RESICO persona física a persona moral)",
        resico2: "Retiene ISR 1.25 % e IVA 2/3", exhon: "Exento de IVA y retiene ISR 10 % (p. ej. honorarios médicos a una persona moral)", flete: "Retiene IVA 4 % (autotransporte de carga)", sub: "Retiene IVA 6 % (servicios con personal puesto a disposición)" };
    function impuestoDe(c) {
        if (c.objeto_imp === "01") return "no";
        var k = Object.keys(IMPUESTOS).filter(function (k) { var x = IMPUESTOS[k]; return x[1] === "02" && x[2] === c.iva && x[3] === (c.ret_isr || "") && x[4] === (c.ret_iva || ""); })[0];
        return k || "otro";
    }
    function ponerImpuesto(c, k) {
        var x = IMPUESTOS[k]; if (!x || !x[1]) return;
        c.objeto_imp = x[1]; c.iva = x[2]; c.ret_isr = x[3]; c.ret_iva = x[4];
    }
    function tasas(c) {
        if (c.objeto_imp !== "02") return { t: 0, ri: 0, rs: 0 };
        return { t: { "16": 0.16, "8": 0.08 }[c.iva] || 0, ri: { "10.6667": 0.106667, "4": 0.04, "6": 0.06, "16": 0.16 }[c.ret_iva] || 0, rs: { "10": 0.10, "1.25": 0.0125 }[c.ret_isr] || 0 };
    }
    /* ---------- cuentas exactas, iguales a las del servidor (enteros en millonésimas, sin errores de punto flotante) ----------
       Concepto normal: importe, base e impuestos al centavo. Concepto con «seis» (precio final que no cuadra al centavo):
       hasta 6 decimales, como permite el Anexo 20. El resumen (subtotal, descuento, impuestos por tasa y total) va al centavo. */
    var MIL = 1000000n;
    function aMicro(v) {
        var s = String(v == null ? "" : v).replace(/[,\s$]/g, "");
        if (!s || isNaN(+s)) return 0n;
        if (/e/i.test(s)) s = (+s).toFixed(8);
        var neg = s.charAt(0) === "-"; if (neg) s = s.slice(1);
        var p = s.split("."), fr = (p[1] || "") + "0000000";
        var x = BigInt(p[0] || "0") * MIL + BigInt(fr.slice(0, 6)) + (+fr.charAt(6) >= 5 ? 1n : 0n);
        return neg ? -x : x;
    }
    function porRed(a, b, dec) {          // a·b (millonésimas) redondeado (mitad hacia arriba) a 2 o 6 decimales
        var u = dec === 2 ? 10000n * MIL : MIL, p = a * b;
        return (p + u / 2n) / u * (u / MIL);
    }
    function red2(x) { return (x + 5000n) / 10000n * 10000n; }
    function deMicro(x) { return Number(x) / 1e6; }
    var TASA_IVA = { "16": 160000n, "8": 80000n, "0": 0n }, TASA_RIVA = { "10.6667": 106667n, "4": 40000n, "6": 60000n, "16": 160000n }, TASA_RISR = { "10": 100000n, "1.25": 12500n };
    function cuentasConcepto(c, unitario) {
        var dec = c.seis ? 6 : 2;
        var imp = porRed(aMicro(c.cantidad), aMicro(unitario == null ? c.valor_unitario : unitario), dec);
        var ds = dec === 2 ? red2(aMicro(c.descuento)) : aMicro(c.descuento);
        if (ds > imp) ds = imp;
        var base = imp - ds, obj = c.objeto_imp === "02";
        var tasa = obj ? TASA_IVA[c.iva] : undefined;
        return { imp: imp, ds: ds, base: base, grupoIva: tasa === undefined ? null : c.iva,
                 iva: tasa ? porRed(base, tasa, dec) : 0n, riva: obj && TASA_RIVA[c.ret_iva] ? porRed(base, TASA_RIVA[c.ret_iva], dec) : 0n,
                 risr: obj && TASA_RISR[c.ret_isr] ? porRed(base, TASA_RISR[c.ret_isr], dec) : 0n };
    }
    function totalesDe(lista) {
        var sub = 0n, ds = 0n, ivas = {}, riva = 0n, risr = 0n;
        lista.forEach(function (c) {
            var x = c._cuentas || cuentasConcepto(c);
            sub += x.imp; ds += x.ds; riva += x.riva; risr += x.risr;
            if (x.grupoIva) ivas[x.grupoIva] = (ivas[x.grupoIva] || 0n) + x.iva;
        });
        var iva = Object.keys(ivas).reduce(function (a, k) { return a + red2(ivas[k]); }, 0n), ret = red2(riva) + red2(risr);
        sub = red2(sub); ds = red2(ds);
        return { importe: deMicro(sub), descuento: deMicro(ds), base: deMicro(sub - ds), iva: deMicro(iva), ret: deMicro(ret), total: deMicro(sub - ds + iva - ret) };
    }
    /* El total de un solo concepto (como si fuera la única línea de la factura) */
    function totalConcepto(c, unitario) {
        var x = cuentasConcepto(c, unitario), t = totalesDe([{ _cuentas: x }]);
        t.importeExacto = deMicro(x.imp);
        return t;
    }
    /* Precio final → unitario. Primero busca un importe al centavo (la factura queda «normal»); si con centavos no existe
       ese total (el IVA redondeado se salta algunos), usa hasta 6 decimales en ese concepto. evaluar(c) da el total que
       se quiere cuadrar (por defecto el del concepto solo); resto es lo que le toca a este concepto, para el arranque. */
    function resolverUnitario(c, objetivo, evaluar, resto, kLocal) {
        evaluar = evaluar || function (cc) { return totalConcepto(cc).total; };
        objetivo = r2(objetivo);
        var q = num(c.cantidad) || 1, x = tasas(c), k = 1 + x.t - x.ri - x.rs + (kLocal || 0);    // kLocal: tasas locales que siguen a este concepto (solo «Ajustar a un total exacto»)
        var est = (resto == null ? objetivo : resto) / k + num(c.descuento), mejor = null;
        function u6(imp) { return Math.round(imp / q * 1e6) / 1e6; }
        function anota(u, seis) {
            var t = evaluar(Object.assign({}, c, { valor_unitario: String(u), seis: seis })), dif = r2(t - objetivo);
            if (!mejor || Math.abs(dif) < Math.abs(mejor.dif) - 1e-9) mejor = { unitario: u, seis: seis, dif: dif, total: t };
            return { exacto: dif === 0, t: t };
        }
        for (var p = 0; p <= 80; p++) {
            for (var sg = 1; sg >= -1; sg -= 2) {
                var imp = r2(est + sg * p * 0.01);
                if (imp > 0 && anota(u6(imp), false).exacto) return mejor;
                if (!p) break;
            }
        }
        var centro = r2(est);
        for (var a = 0; a <= 6; a++) {
            for (var sg2 = 1; sg2 >= -1; sg2 -= 2) {
                var previo = null;
                for (var m = -5000; m < 5000; m += 25) {
                    var imp6 = Math.round((centro + sg2 * a * 0.01) * 1e6 + m) / 1e6;
                    if (imp6 <= 0) continue;
                    var r = anota(u6(imp6), true);
                    if (r.exacto) return mejor;
                    if (previo !== null && (previo - objetivo) * (r.t - objetivo) < 0) {    // brincó el objetivo: revisa de una en una
                        for (var m2 = m - 24; m2 < m; m2++) if (anota(u6(Math.round((centro + sg2 * a * 0.01) * 1e6 + m2) / 1e6), true).exacto) return mejor;
                    }
                    previo = r.t;
                }
                if (!a) break;
            }
        }
        return mejor;
    }
    function aplicarFinal(c) {
        if (c.modo !== "final") return;
        var objetivo = num(c.final);
        if (!(objetivo > 0)) { c.valor_unitario = ""; c.difFinal = null; c.seis = false; return; }
        var r = resolverUnitario(c, objetivo);
        c.valor_unitario = String(r.unitario); c.seis = r.seis; c.difFinal = r.dif;
    }
    function dineroExacto(v) {     // con los decimales que lleve (2 a 6)
        var t = Math.abs(v).toFixed(6).replace(/0+$/, ""), p = t.split(".");
        return (v < 0 ? "-$" : "$") + Number(p[0]).toLocaleString("es-MX") + "." + (p[1] || "").padEnd(2, "0");
    }
    function subPrecio(c) {
        return (num(c.valor_unitario) ? "precio sin impuestos " + (c.seis ? dineroExacto(num(c.valor_unitario)) : dinero(num(c.valor_unitario))) : "precio final") + (c.seis ? ' · <span class="fa-seis" title="Para cuadrar al centavo, este concepto lleva hasta 6 decimales (lo permite el SAT); los totales van al centavo.">6 dec.</span>' : "") +
            (c.difFinal ? ' <b class="fa-mal">dif ' + dinero(c.difFinal) + "</b>" : "");
    }

    var icono = function (n) { return window.Fiscontable && Fiscontable.icono ? Fiscontable.icono(n) : ""; };
    function botonIcono(nombre, dato, titulo, extra) {
        return '<button type="button" class="ui-icono-btn' + (extra ? " " + extra : "") + '" ' + dato + ' aria-label="' + titulo + '" title="' + titulo + '">' + icono(nombre) + "</button>";
    }
    function textoClave(c) {
        return (c.clave_prod ? c.clave_prod + " · " + c.clave_unidad : "Sin clave del SAT") + (c.no_identificacion ? " · " + c.no_identificacion : "") + (c.cuenta_predial ? " · predial " + c.cuenta_predial : "");
    }
    function conceptoEnBlanco(c) { return !(c.descripcion || "").trim() && !num(c.valor_unitario) && !num(c.final); }
    /* Lo que le falta a un renglón para poder timbrarse ("" = completo) */
    function errorConcepto(c) {
        if (!(c.descripcion || "").trim()) return "Falta la descripción.";
        if (!(num(c.cantidad) > 0)) return "La cantidad debe ser mayor a cero.";
        if (c.modo === "final" ? !(num(c.final) > 0) : !(num(c.valor_unitario) > 0)) return c.modo === "final" ? "Falta el precio con impuestos." : "Falta el precio.";
        if (totalConcepto(c).importe > TOPE || totalConcepto(c).total > TOPE) return "El importe es demasiado grande: revisa el precio y la cantidad.";
        if (!(c.clave_prod || "").trim()) return "Falta la clave del SAT del producto.";
        if (!c.clave_unidad) return "Falta la unidad del SAT.";
        if (num(c.descuento) < 0 || num(c.descuento) > r2(num(c.cantidad) * num(c.valor_unitario))) return "El descuento no puede ser mayor que el importe.";
        if (c.pendiente) return "Venía con un problema en el Excel: revísalo y guárdalo.";
        return "";
    }
    function marcarErrores() { F.conceptos.forEach(function (c, i) { if (i !== F.abierto) c.error = errorConcepto(c) || null; }); }
    function agregarConceptos(nuevos, revisar) {
        var soloVacio = F.conceptos.length === 1 && conceptoEnBlanco(F.conceptos[0]);
        F.conceptos = (soloVacio ? [] : F.conceptos).concat(nuevos);
        F.abierto = -1;
        if (revisar !== false) marcarErrores();
        pintarConceptos();
    }

    /* Lo que da el renglón; se pone al día mientras se escribe (calcular) */
    function cuentasRenglon(t) {
        return "Base " + dinero(t.base) + " · IVA " + dinero(t.iva) + (t.ret ? " · retenciones " + dinero(t.ret) : "") + " · <b>total del renglón " + dinero(t.total) + "</b>";
    }
    /* 29-dic-2026 (el dueño: «que el concepto no se quede cortito»): la casilla del concepto crece con lo que se escribe. Donde el
       navegador lo hace solo (field-sizing, en el CSS) no se toca. */
    var CRECE_SOLO = !!(window.CSS && CSS.supports && CSS.supports("field-sizing", "content"));
    function ajustarAlto(el) {
        if (CRECE_SOLO || !el || !el.scrollHeight) return;
        el.style.height = "auto"; el.style.height = el.scrollHeight + 2 + "px";
    }
    function filaConcepto(c, i) {
        var imp = c._otro ? "otro" : impuestoDe(c), t = totalConcepto(c), abierto = i === F.abierto, varios = F.conceptos.length > 1;
        var importe = '<td class="fa-num fa-conc__importe" data-importe>' + (c.seis ? dineroExacto(t.importeExacto) : dinero(t.importe)) + "</td>";
        var error = c.error ? '<small class="fa-conc__err" role="alert">' + esc(c.error) + "</small>" : "";
        if (!abierto) {
            // «Incluye impuestos»: en Precio va el unitario que lleva la factura (el que se calculó) y, abajo, lo que se
            // escribió con todo incluido. Antes salía al revés y parecía que el precio no se había ajustado (18-nov, el dueño)
            var precio = c.modo === "final"
                ? (num(c.valor_unitario) ? (c.seis ? dineroExacto(num(c.valor_unitario)) : dinero(num(c.valor_unitario))) : "—") +
                  '<small class="fa-conc__sub">' + (num(c.final) ? dinero(num(c.final)) + " con impuestos" : "incluye impuestos") + "</small>"
                : (num(c.valor_unitario) ? (c.seis ? dineroExacto(num(c.valor_unitario)) : dinero(num(c.valor_unitario))) : "—");
            return '<tr class="fa-conc__fila fa-conc--guardado' + (c.error ? " fa-conc--error" : "") + '" data-i="' + i + '" tabindex="0" title="Toca para editar">' +
                '<td class="fa-num" data-campo="cantidad">' + esc(c.cantidad || "") + "</td>" +
                '<td class="fa-conc__prod" data-campo="descripcion"><span class="fa-conc__texto" title="' + esc(c.descripcion) + '">' + (c.descripcion ? esc(c.descripcion) : '<i class="fa-conc__vacio">Sin descripción</i>') + "</span>" +
                '<small class="fa-conc__sub">' + esc(textoClave(c)) + "</small>" + error + "</td>" +
                '<td class="fa-num" data-campo="' + (c.modo === "final" ? "final" : "valor_unitario") + '">' + precio + "</td>" +
                '<td class="fa-num" data-campo="descuento">' + (num(c.descuento) ? dinero(num(c.descuento)) : "—") + "</td>" +
                '<td data-campo="impuesto">' + esc((IMPUESTOS[imp] || IMPUESTOS.otro)[0].replace("Personalizado…", "Personalizado")) + "</td>" + importe +
                '<td class="fa-conc__acc">' + botonIcono("lapiz", "data-editar", "Editar") + botonIcono("copiar", "data-duplicar", "Duplicar") +
                (varios ? botonIcono("basura", "data-quitar", "Quitar", "ui-icono-btn--peligro") : "") + "</td></tr>";
        }
        var celdaPrecio = (c.modo === "final"
                ? '<input data-c="final" inputmode="decimal" maxlength="19" class="fa-num fa-conc__final" value="' + esc(conComas(c.final)) + '" placeholder="0.00" aria-label="Precio con impuestos">' +
                  '<small class="fa-conc__sub">' + subPrecio(c) + "</small>"
                : '<input data-c="valor_unitario" inputmode="decimal" maxlength="19" class="fa-num" value="' + esc(conComas(c.valor_unitario)) + '" placeholder="0.00" aria-label="Precio unitario">') +
            '<label class="ui-check fa-conc__incl" title="Escribe lo que paga el receptor por este renglón y se calcula el precio sin impuestos, exacto al centavo"><input type="checkbox" data-c="modo"' + (c.modo === "final" ? " checked" : "") + "> Incluye impuestos</label>";
        /* 29-dic-2026 (el dueño: «se va recorriendo el cuadrito», «que el concepto no se quede cortito»): el renglón que se edita va en una sola
           celda con sus propias columnas de ancho fijo. El concepto lleva una línea completa y crece hacia abajo; escribir un precio largo ya no
           mueve nada, ni aquí ni en los renglones guardados. */
        var campo = function (clase, titulo, dentro) { return '<div class="fa-cr__' + clase + '"><span class="fa-cr__t">' + titulo + "</span>" + dentro + "</div>"; };
        var fila = '<tr class="fa-conc__fila fa-conc--abierto' + (c.error ? " fa-conc--error" : "") + '" data-i="' + i + '"><td colspan="7"><div class="fa-cr">' +
            '<div class="fa-cr__prod fa-conc__prod"><span class="fa-cr__t">Concepto</span><div class="fa-prod"><textarea data-c="descripcion" rows="1" maxlength="1000" placeholder="Escribe el concepto o búscalo en tu catálogo…" autocomplete="off" aria-label="Concepto">' + esc(c.descripcion) + "</textarea>" +
            '<div class="fa-prod__sug" hidden></div></div><small class="fa-conc__sub">' + esc(textoClave(c)) + "</small></div>" +
            campo("cant", "Cantidad", '<input data-c="cantidad" inputmode="decimal" maxlength="14" class="fa-num" value="' + esc(c.cantidad) + '" aria-label="Cantidad">') +
            campo("precio", "Precio", celdaPrecio) +
            campo("desc", "Descuento", '<input data-c="descuento" inputmode="decimal" maxlength="19" class="fa-num" value="' + esc(conComas(c.descuento)) + '" placeholder="0.00" aria-label="Descuento">') +
            campo("imp", "Impuesto", '<select data-c="impuesto" aria-label="Impuesto" title="' + esc(DETALLE_IMP[imp] || IMPUESTOS[imp][0]) + '">' + Object.keys(IMPUESTOS).map(function (k) { return '<option value="' + k + '"' + (k === imp ? " selected" : "") + ">" + esc(IMPUESTOS[k][0]) + "</option>"; }).join("") + "</select>") +
            campo("importe", "Importe", '<b class="fa-cr__total" data-importe>' + (c.seis ? dineroExacto(t.importeExacto) : dinero(t.importe)) + "</b>") +
            '<div class="fa-cr__acc fa-conc__acc">' + botonIcono("palomita", "data-guardar-fila", "Guardar renglón (Enter)", "ui-icono-btn--ok") + botonIcono("copiar", "data-duplicar", "Duplicar") +
            (varios ? botonIcono("basura", "data-quitar", "Quitar", "ui-icono-btn--peligro") : "") + "</div></div></td></tr>";
        var retIsr = { "": "Sin retención", "10": "10 %", "1.25": "1.25 % (RESICO)" };
        var retIva = { "": "Sin retención", "10.6667": "2/3 del IVA", "4": "4 % (fletes)", "6": "6 % (subcontratación)", "16": "16 %" };
        var ivas = { "16": "16 %", "8": "8 %", "0": "0 %", "exento": "Exento" };
        return fila + '<tr class="fa-conc__detalle" data-i="' + i + '"><td colspan="7">' + (c.error ? '<p class="fa-conc__err fa-conc__err--caja" role="alert">' + esc(c.error) + "</p>" : "") +
            '<div class="fa-rejilla fa-rejilla--detalle">' +
            '<div class="fa-campo fa-c3"><span>Clave del SAT</span><div class="fa-clave" data-clave="prod" data-i="' + i + '"></div></div>' +
            '<div class="fa-campo fa-c3"><span>Unidad del SAT</span><div class="fa-clave" data-clave="unidad" data-i="' + i + '"></div></div>' +
            '<label class="fa-campo fa-c2"><span>Código <i>(no. identificación)</i></span><input data-c="no_identificacion" maxlength="100" value="' + esc(c.no_identificacion) + '"></label>' +
            '<label class="fa-campo fa-c2"><span>Cuenta predial</span><input data-c="cuenta_predial" maxlength="150" value="' + esc(c.cuenta_predial) + '"></label>' +
            (imp === "otro" ? '<label class="fa-campo fa-c2"><span>IVA</span><select data-c="iva">' + opciones(ivas, c.iva, false) + "</select></label>" +
                '<label class="fa-campo fa-c2"><span>Retención de ISR</span><select data-c="ret_isr">' + opciones(retIsr, c.ret_isr || "", false) + "</select></label>" +
                '<label class="fa-campo fa-c2"><span>Retención de IVA</span><select data-c="ret_iva">' + opciones(retIva, c.ret_iva || "", false) + "</select></label>" : "") +
            '<div class="fa-campo fa-c6 fa-conc__nota"><p class="fa-nota"><span data-cuentas>' + cuentasRenglon(t) + '</span> · <button type="button" class="fa-link" data-guardar-prod>' + (c.producto_id ? "Actualizar en el catálogo" : "Guardar en el catálogo") + "</button></p>" +
            '<p class="fa-nota fa-conc__teclas">Enter guarda y abre otro renglón · Tab pasa al siguiente campo · Esc cierra</p></div>' +
            "</div></td></tr>";
    }

    function pintarConceptos() {
        if (F.abierto == null || F.abierto >= F.conceptos.length) F.abierto = -1;
        $("conceptos").innerHTML = F.conceptos.map(filaConcepto).join("");
        $("conceptos").closest("table").classList.toggle("fa-conc--solo-abierto", F.abierto >= 0 && F.conceptos.length === 1);          // sin renglones guardados, los títulos de la tabla sobran
        document.querySelectorAll("#conceptos .fa-clave").forEach(function (caja) {
            var c = F.conceptos[+caja.dataset.i];
            widgetClave(caja, caja.dataset.clave, caja.dataset.clave === "prod" ? c.clave_prod : c.clave_unidad, function (clave, texto) {
                if (caja.dataset.clave === "prod") c.clave_prod = clave; else { c.clave_unidad = clave; c.unidad = texto; }
                refrescarSub(+caja.dataset.i);
            });
        });
        ajustarAlto(document.querySelector('#conceptos [data-c="descripcion"]'));
        calcular();
    }

    /* Abre el renglón i para editarlo. El que estaba abierto se guarda automáticamente: si está completo queda limpio;
       si le falta algo se queda marcado con su error (sin perder lo escrito). Un renglón totalmente en blanco se quita. */
    function abrirConcepto(i, campo) {
        var previo = F.abierto;
        if (previo === i) return;
        if (previo >= 0 && F.conceptos[previo]) {
            var c = F.conceptos[previo];
            if (conceptoEnBlanco(c) && F.conceptos.length > 1 && i !== -1) { F.conceptos.splice(previo, 1); if (i > previo) i--; }
            else c.error = errorConcepto(c) || null;
        }
        F.abierto = i;
        pintarConceptos();
        if (i >= 0) enfocarConcepto(i, campo);
    }
    function enfocarConcepto(i, campo) {
        var fila = document.querySelector('.fa-conc__fila[data-i="' + i + '"]');
        var el = fila && (fila.querySelector('[data-c="' + (campo || "descripcion") + '"]') || fila.querySelector('[data-c="descripcion"]'));
        if (el) {
            el.focus();
            if (el.tagName === "TEXTAREA") el.setSelectionRange(el.value.length, el.value.length);          // un texto largo se sigue, no se reemplaza
            else if (el.select && el.tagName === "INPUT" && el.type !== "checkbox") el.select();
        }
    }
    /* Guardar el renglón abierto: si le falta algo, se queda abierto y dice qué; nuevo=true abre uno en blanco debajo */
    function guardarConcepto(nuevo) {
        var i = F.abierto, c = F.conceptos[i];
        if (!c) return;
        c.pendiente = false;
        c.error = errorConcepto(c) || null;
        if (c.error) { pintarConceptos(); enfocarConcepto(i, /descripci/.test(c.error) ? "descripcion" : /cantidad/.test(c.error) ? "cantidad" : /precio/i.test(c.error) ? (c.modo === "final" ? "final" : "valor_unitario") : "descripcion"); return; }
        if (nuevo) { F.conceptos.splice(i + 1, 0, conceptoVacio()); F.abierto = i + 1; pintarConceptos(); enfocarConcepto(i + 1); }
        else { F.abierto = -1; pintarConceptos(); }
    }
    /* Antes de pasar a revisar/timbrar: guarda el abierto, quita renglones en blanco y dice el primero con error */
    function revisarConceptos() {
        if (F.conceptos.length > 1) F.conceptos = F.conceptos.filter(function (c) { return !conceptoEnBlanco(c); });
        if (!F.conceptos.length) F.conceptos = [conceptoVacio()];
        F.abierto = -1;
        F.conceptos.forEach(function (c) { c.error = errorConcepto(c) || null; });
        pintarConceptos();
        var malo = F.conceptos.findIndex(function (c) { return c.error; });
        return malo === -1 ? "" : "Revisa el renglón " + (malo + 1) + ": " + F.conceptos[malo].error;
    }

    function refrescarSub(i) {
        var c = F.conceptos[i], fila = document.querySelector('.fa-conc__fila[data-i="' + i + '"]');
        if (!fila) return;
        fila.querySelector(".fa-conc__prod .fa-conc__sub").textContent = textoClave(c);
    }

    function calcular() {
        F.conceptos.forEach(function (c, i) {
            var el = document.querySelector('.fa-conc__fila[data-i="' + i + '"] [data-importe]');
            if (el) { var t = totalConcepto(c); el.textContent = c.seis ? dineroExacto(t.importeExacto) : dinero(t.importe); }
            var cu = i === F.abierto && document.querySelector('.fa-conc__detalle[data-i="' + i + '"] [data-cuentas]');
            if (cu) cu.innerHTML = cuentasRenglon(t || totalConcepto(c));
        });
        var tt = totalesDe(F.conceptos), sub = tt.importe, desc = tt.descuento, iva = tt.iva, ret = tt.ret, total = tt.total;
        var loc = cuentasLocales();             // impuestos locales: + traslados − retenciones (pase «loc»)
        total = r2(total + loc.tras - loc.ret);
        $("t-loc-tras").textContent = dinero(loc.tras); $("t-loc-ret").textContent = "-" + dinero(loc.ret);
        document.querySelectorAll('[data-fila="loc-tras"]').forEach(function (x) { x.hidden = !loc.tras; });
        document.querySelectorAll('[data-fila="loc-ret"]').forEach(function (x) { x.hidden = !loc.ret; });
        if (locActivo()) refrescarLocales();
        $("t-subtotal").textContent = dinero(sub);
        $("t-descuento").textContent = "-" + dinero(desc);
        $("t-iva").textContent = dinero(iva);
        $("t-ret").textContent = "-" + dinero(ret);
        $("t-total").textContent = dinero(total);
        document.querySelectorAll('[data-fila="descuento"]').forEach(function (x) { x.hidden = !desc; });
        document.querySelectorAll('[data-fila="retenciones"]').forEach(function (x) { x.hidden = !ret; });
        var mon = $("p-moneda").value;
        $("t-letra").textContent = total > 0 ? enLetra(total, mon) : "";
        document.querySelector("dt.fa-total").textContent = "Total " + (mon === "USD" ? "USD" : "");
        var obj = num($("t-objetivo").value);
        if (!F.cuadrando) $("t-objetivo-nota").innerHTML = obj > 0 ? (r2(obj) === total ? '<b class="fa-bien">Cuadra exacto con ' + dinero(obj) + "</b>" : "Diferencia " + dinero(r2(total - obj)) + ": toca «Ajustar».")
            : "Se cambia el precio del último renglón para que la factura llegue exacta al centavo, con impuestos y retenciones.";
        return { total: total };
    }

    /* ---------------------------------------------------- impuestos locales (1-dic-2026, pase «loc»)
       Complemento Impuestos Locales (implocal 1.0): el contador escribe o elige el nombre, el tipo, la tasa (%) y la base
       (de fábrica el subtotal, o la suma de los conceptos que marque; si la escribe, se queda). Importe = base × tasa / 100
       al centavo. El servidor vuelve a validar y calcular todo (modulos/facturacion/cfdi.py). */
    var TIPOS_LOC = { retencion: "Retención", traslado: "Traslado" };
    /* Revisión 1-dic-2026: en la pantalla, l.conceptos guarda los RENGLONES marcados (los objetos de F.conceptos), no su
       número: si se quita, se duplica o se limpia un renglón, la base sigue siendo la de los mismos conceptos (con el
       número, pasaba a calcularse sobre otro). En la captura guardada van como número de concepto, igual que antes. */
    /* Segunda vuelta (1-dic-2026, el dueño tras facturarse en pruebas): se prenden POR EMPRESA en Configuración › Impuestos
       locales (F.emisor.usa_locales); apagado, la sección ni aparece. Ya no hay interruptor por factura: cuentan las líneas que
       haya (sin líneas no va complemento). Cada línea empieza por ELEGIR (l.elige: "" = «Elige…», el id de uno guardado de la
       empresa, u "otro" = escribirlo); elegir uno guardado llena esa línea y se puede cambiar solo para esa factura.
       Revisión de la segunda vuelta (1-dic-2026, decisión de seguridad): una factura NUEVA nace SIN líneas de impuesto local
       (antes, con un solo guardado, nacía con esa retención ya puesta: se podía colar donde no aplica). El contador la pone con
       un clic: con UN guardado el botón es el atajo con su nombre («+ ISN Quintana Roo · Retención 4.00%») y al lado «Otro…»;
       con varios o ninguno, «+ Impuesto local». Una captura guardada (prefactura, cotización, copia) trae las suyas tal cual.
       Y ninguna línea se ignora en silencio: la que esté sin elegir o a medio llenar no deja seguir (se completa o se quita). */
    F.locales = []; F.locGuardados = { predefinidos: [], propios: [] }; F.locListos = false; F.locRfc = null;
    /* F.locHubo: esta factura tuvo alguna línea local (abierta de una prefactura, cotización o copia, o agregada aquí). Desde
       entonces la captura SIEMPRE lleva la llave «impuestos_locales» (vacía si se quitaron): así el servidor distingue «el
       contador los quitó» de «una pantalla vieja que no los conoce» y no deja timbrar ni guardar sin ellos por descuido
       (router._exigir_locales_de_origen). Una factura que nunca tuvo impuestos locales manda la captura de siempre, sin la llave. */
    F.locHubo = false;
    function locUsa() { return !!(F.emisor && F.emisor.usa_locales); }
    function locPropios() { return F.locGuardados.propios || []; }
    function locGuardado(id) { return locPropios().filter(function (x) { return x.id === id; })[0] || null; }
    function locMarcados(l) { return (l.conceptos || []).filter(function (c) { return F.conceptos.indexOf(c) !== -1 && !conceptoEnBlanco(c); }); }
    function locActivo() { return F.locales.length > 0; }
    /* ¿Tiene algo escrito? (una base que se calcula sola no cuenta). Solo para GUARDAR una prefactura o cotización: una línea
       totalmente en blanco no se guarda. Para timbrar no se ignora ninguna: errorLocales() las pide completas o quitadas. */
    function locConContenido(l) { return !!((l.nombre || "").trim() || String(l.tasa || "").trim() || (l.modo === "manual" && String(l.base || "").trim())); }
    function locLineaDe(x, otro) {      // de uno guardado, o en blanco: «Elige…» si la empresa tiene guardados, «Otro» si no (o si se pide)
        return { elige: x ? x.id : (locPropios().length && !otro ? "" : "otro"), tipo: x ? x.tipo : "retencion", nombre: x ? x.nombre : "", tasa: x && x.tasa ? x.tasa : "", base: "", modo: "subtotal", conceptos: [] };
    }
    /* Qué trae el desplegable de la línea. Una línea que vino de una captura se casa con el guardado igual (nombre, tipo y
       tasa) o queda en «Otro»; si el guardado que tenía elegido ya se borró, también queda en «Otro» con lo que traía. */
    function locElige(l) {
        if (!F.locListos) return l.elige == null ? "otro" : l.elige;
        if (l.elige == null) {
            var n = (l.nombre || "").trim().toLowerCase();
            var x = locPropios().filter(function (p) { return p.nombre.toLowerCase() === n && p.tipo === l.tipo && p.tasa && num(p.tasa) === num(l.tasa); })[0];
            l.elige = x ? x.id : "otro";
        } else if (l.elige === "" ? !locPropios().length : (l.elige !== "otro" && !locGuardado(l.elige))) l.elige = "otro";
        return l.elige;
    }
    /* El atajo de un clic: el ÚNICO guardado de la empresa, mientras no esté ya puesto en esta factura (así un segundo clic
       no mete la misma retención dos veces). null = no hay atajo: el botón es «+ Impuesto local». */
    function locAtajo() {
        var p = locPropios();
        if (!F.locListos || p.length !== 1) return null;
        return F.locales.some(function (l) { return locElige(l) === p[0].id; }) ? null : p[0];
    }
    function locBaseAuto(l) {
        var lista = F.conceptos.filter(function (c) { return !conceptoEnBlanco(c); });
        if (l.modo === "conceptos") lista = locMarcados(l);
        return lista.length ? totalesDe(lista).base : 0;
    }
    function locImporte(l) {      // base × tasa / 100, redondeado a 2 (mitad hacia arriba), en centavos con BigInt
        var b = BigInt(Math.round(num(l.base) * 100)), t = BigInt(Math.round(num(l.tasa) * 100));
        if (b <= 0n || t <= 0n) return 0;
        return Number((b * t + 5000n) / 10000n) / 100;
    }
    /* Pone al día las bases automáticas y regresa {tras, ret} (los que se mandan: con nombre, tasa y base) */
    function cuentasLocales() {
        var tras = 0, ret = 0;
        if (!locActivo()) return { tras: 0, ret: 0 };
        F.locales.forEach(function (l) {
            if (l.modo !== "manual") l.base = (Math.round(locBaseAuto(l) * 100) / 100).toFixed(2);
            var imp = locImporte(l);
            if (l.tipo === "traslado") tras += imp; else ret += imp;
        });
        return { tras: r2(tras), ret: r2(ret) };
    }
    /* Para «Ajustar a un total exacto» (1-dic-2026, pedido del dueño): lo que suman los impuestos locales (traslados −
       retenciones) con OTRA lista de conceptos, donde «sust» va en lugar de «orig» (sust null = sin ese concepto). Una línea
       cuya base sigue al subtotal o a los conceptos marcados cambia con ellos, como una retención federal; una con la base
       escrita a mano es un importe fijo. Mismas cuentas que cuentasLocales(), sin tocar nada. */
    function locNetoCon(lista, orig, sust) {
        if (!locActivo()) return 0;
        var tras = 0, ret = 0;
        F.locales.forEach(function (l) {
            var base = l.base;
            if (l.modo !== "manual") {
                var cs = l.modo === "conceptos" ? locMarcados(l).map(function (c) { return c === orig ? sust : c; }).filter(function (c) { return c && lista.indexOf(c) !== -1; })
                    : lista.filter(function (c) { return !conceptoEnBlanco(c); });
                base = cs.length ? (Math.round(totalesDe(cs).base * 100) / 100).toFixed(2) : "0";
            }
            var imp = locImporte({ base: base, tasa: l.tasa });
            if (l.tipo === "traslado") tras += imp; else ret += imp;
        });
        return r2(tras - ret);
    }
    /* La suma de las tasas locales (traslados − retenciones, en fracción) cuya base sigue al concepto c */
    function locTasaSobre(c) {
        if (!locActivo()) return 0;
        return F.locales.reduce(function (a, l) {
            if (l.modo === "manual" || (l.modo === "conceptos" && locMarcados(l).indexOf(c) === -1)) return a;
            var t = num(l.tasa) / 100; if (!(t > 0) || t > 1) return a;
            return a + (l.tipo === "traslado" ? t : -t);
        }, 0);
    }
    function locFirma() { return F.conceptos.map(function (c) { return conceptoEnBlanco(c) ? "-" : (c.descripcion || "").slice(0, 40) + "=" + totalesDe([c]).base; }).join("|"); }
    function locCambio(l) {       // «solo en esta factura»: la línea ya no es igual al guardado que se eligió
        var x = l.elige && l.elige !== "otro" ? locGuardado(l.elige) : null;
        if (!x || ((l.nombre || "").trim() === x.nombre && l.tipo === x.tipo && num(l.tasa) === num(x.tasa))) return "";
        return "Cambiado solo para esta factura. Lo guardado sigue igual: «" + textoLocal(x) + "».";
    }
    function pintarLocales() {
        var ver = locUsa() || F.locales.length > 0, prop = locPropios();
        $("caja-locales").hidden = !ver;
        $("loc-aviso").hidden = !ver || locUsa();
        $("loc-vacio").hidden = F.locales.length > 0;
        if (F.locales.length) F.locHubo = true;
        var atajo = locAtajo();
        $("btn-loc-agregar").textContent = atajo ? "+ " + textoLocal(atajo) : "+ Impuesto local";
        $("btn-loc-agregar").title = atajo ? "Agrega a esta factura «" + textoLocal(atajo) + "», ya calculado sobre el subtotal" : "Agrega una línea de impuesto local a esta factura";
        $("btn-loc-otro").hidden = !atajo;
        F.locFirmaPintada = locFirma();
        var conc = F.conceptos.map(function (c, k) { return { c: c, k: k }; }).filter(function (x) { return !conceptoEnBlanco(x.c); });
        $("loc-lista").innerHTML = F.locales.map(function (l, i) {
            var modo = l.modo || "subtotal", el = locElige(l), cambio = locCambio(l);
            return '<div class="fa-loc__linea" data-loc="' + i + '">' +
                '<label class="fa-campo fa-loc__elegir"><span>Impuesto local</span><select data-l-elige>' + (prop.length ? '<option value="">Elige…</option>' : "") +
                    prop.map(function (x) { return '<option value="' + esc(x.id) + '"' + (x.id === el ? " selected" : "") + ">" + esc(textoLocal(x)) + "</option>"; }).join("") +
                    '<option value="otro"' + (el === "otro" ? " selected" : "") + ">Otro (escribirlo)…</option></select></label>" +
                botonIcono("basura", "data-l-quitar", "Quitar este impuesto", "ui-icono-btn--peligro fa-loc__quitar") +
                (el === "" ? "" :
                '<label class="fa-campo fa-loc__tipo"><span>Tipo</span><select data-l="tipo">' + Object.keys(TIPOS_LOC).map(function (k) {
                    return '<option value="' + k + '"' + (k === l.tipo ? " selected" : "") + ">" + TIPOS_LOC[k] + "</option>"; }).join("") + "</select></label>" +
                '<label class="fa-campo fa-loc__nombre"><span>Nombre del impuesto</span><input data-l="nombre" maxlength="100" placeholder="Ej. Impuesto Sobre Nómina" value="' + esc(l.nombre || "") + '"></label>' +
                '<label class="fa-campo fa-loc__tasa"><span>Tasa %</span><input data-l="tasa" inputmode="decimal" placeholder="0.00" value="' + esc(l.tasa == null ? "" : String(l.tasa)) + '"></label>' +
                '<p class="fa-nota fa-loc__cambio" data-l-cambio' + (cambio ? "" : " hidden") + ">" + esc(cambio) + "</p>" +
                '<label class="fa-campo fa-loc__base"><span>Base</span><input data-l="base" inputmode="decimal" placeholder="0.00" value="' + esc(l.base == null ? "" : String(l.base)) + '"></label>' +
                '<div class="fa-campo fa-loc__imp"><span>Importe</span><output data-l-importe>' + dinero(locImporte(l)) + "</output></div>" +
                '<div class="fa-loc__de">Base: <button type="button" class="fa-link" data-l-modo="subtotal" aria-pressed="' + (modo === "subtotal") + '">Subtotal</button>' +
                ' · <button type="button" class="fa-link" data-l-modo="conceptos" aria-pressed="' + (modo === "conceptos") + '">Conceptos que elijas</button>' +
                (modo === "manual" ? " · <span>escrita a mano</span>" : "") + "</div>" +
                (modo === "conceptos" ? '<div class="fa-loc__conc">' + (conc.length ? conc.map(function (x) {
                    return '<label class="fa-interruptor"><input type="checkbox" data-l-conc="' + x.k + '"' + ((l.conceptos || []).indexOf(x.c) !== -1 ? " checked" : "") + "> <span>" +
                        esc(x.c.descripcion || "Concepto " + (x.k + 1)) + "</span> <small>" + dinero(totalesDe([x.c]).base) + "</small></label>"; }).join("") : '<span class="fa-nota">Primero agrega conceptos.</span>') + "</div>" : "")) +
                "</div>";
        }).join("");
    }
    /* Solo los números (sin volver a pintar: no se pierde lo que se está escribiendo) */
    function refrescarLocales() {
        if (F.locFirmaPintada !== locFirma()) { var foco = document.activeElement && document.activeElement.closest && document.activeElement.closest("#loc-lista"); if (!foco) { pintarLocales(); return; } }
        F.locales.forEach(function (l, i) {
            var fila = document.querySelector('.fa-loc__linea[data-loc="' + i + '"]'); if (!fila) return;
            var base = fila.querySelector('[data-l="base"]'); if (!base) return;        // en «Elige…» no hay campos
            if (l.modo !== "manual" && document.activeElement !== base) base.value = l.base;
            fila.querySelector("[data-l-importe]").textContent = dinero(locImporte(l));
        });
    }
    function textoLocal(x) { return x.nombre + " · " + TIPOS_LOC[x.tipo] + (x.tasa ? " " + x.tasa + "%" : ""); }
    async function cargarLocales() {
        if (!F.empresa) return;
        var rfc = F.empresa.rfc;
        if (F.locRfc !== rfc) {         // otra empresa: sus guardados todavía no llegan
            F.locRfc = rfc; F.locListos = false; F.locGuardados = { predefinidos: [], propios: [] };
            pintarLocales(); pintarMisLocales();
        }
        var r = null;
        try { r = await json("/api/facturacion/impuestos-locales?rfc=" + encodeURIComponent(rfc)); } catch (e) { /* sin lista: se escribe con «Otro» */ }
        if (!F.empresa || F.empresa.rfc !== rfc) return;
        F.locGuardados = r || { predefinidos: [], propios: [] }; F.locListos = true;
        pintarLocales(); pintarMisLocales(); calcular();
    }
    /* El botón principal: con el atajo (un solo guardado, todavía no puesto) agrega ESA línea ya llena y calculada; si no,
       una línea para elegir («Elige…» con varios guardados; «Otro (escribirlo)» con ninguno o si el único ya está puesto).
       «Otro…» (solo junto al atajo): una línea para escribirlo. El segundo clic de un doble clic no agrega otra. */
    function agregarLocal(ev, otro) {
        if (ev && ev.detail > 1) return;
        var atajo = otro ? null : locAtajo(), p = locPropios();
        F.locales.push(locLineaDe(atajo, otro || p.length === 1));
        cuentasLocales(); pintarLocales(); calcular();
        locFoco(F.locales.length - 1);
    }
    function locFoco(i) {
        var fila = document.querySelector('.fa-loc__linea[data-loc="' + i + '"]'), l = F.locales[i]; if (!fila || !l) return;
        var foco = fila.querySelector(l.elige === "otro" ? '[data-l="nombre"]' : l.elige && !String(l.tasa || "").trim() ? '[data-l="tasa"]' : "[data-l-elige]");
        if (foco) foco.focus();
    }
    function localesEvento(ev) {
        var fila = ev.target.closest("[data-loc]"); if (!fila) return;
        var l = F.locales[+fila.dataset.loc]; if (!l) return;
        var campo = ev.target.dataset.l, b;
        if (ev.target.dataset.lElige !== undefined) {       // el desplegable: llena ESTA línea con el guardado, o la deja para escribir
            if (ev.type !== "change") return;
            var x = locGuardado(ev.target.value);
            l.elige = x ? x.id : (ev.target.value === "otro" ? "otro" : "");
            l.tipo = x ? x.tipo : "retencion"; l.nombre = x ? x.nombre : ""; l.tasa = x && x.tasa ? x.tasa : "";
            if (!l.elige) { l.modo = "subtotal"; l.conceptos = []; l.base = ""; }
            cuentasLocales(); pintarLocales(); calcular(); locFoco(+fila.dataset.loc);
            return;
        }
        if (campo && (ev.type === "input" || ev.type === "change")) {
            l[campo] = ev.target.value;
            if (campo === "base") l.modo = "manual";
            fila.classList.remove("fa-loc__linea--mal");
            var nc = fila.querySelector("[data-l-cambio]"), tc = locCambio(l); if (nc) { nc.textContent = tc; nc.hidden = !tc; }
            if (campo === "base" && !fila.querySelector(".fa-loc__de span")) {      // sin volver a pintar (no se pierde el foco)
                fila.querySelectorAll("[data-l-modo]").forEach(function (x) { x.setAttribute("aria-pressed", "false"); });
                fila.querySelector(".fa-loc__de").insertAdjacentHTML("beforeend", " · <span>escrita a mano</span>");
                var lc = fila.querySelector(".fa-loc__conc"); if (lc) lc.remove();
            }
            calcular(); return;
        }
        if (ev.target.dataset.lConc !== undefined && ev.type === "change") {
            var cm = F.conceptos[+ev.target.dataset.lConc]; if (!cm) return;
            var lista = locMarcados(l).filter(function (z) { return z !== cm; });
            if (ev.target.checked) lista.push(cm);
            l.conceptos = lista; calcular(); return;
        }
        if (ev.type !== "click") return;
        if (ev.target.closest("[data-l-quitar]")) { F.locales.splice(+fila.dataset.loc, 1); pintarLocales(); calcular(); return; }
        if ((b = ev.target.closest("[data-l-modo]"))) {
            l.modo = b.dataset.lModo;
            if (l.modo === "conceptos" && !(l.conceptos || []).length) l.conceptos = [];
            cuentasLocales(); pintarLocales(); calcular();
        }
    }
    /* Lo que le falta a los impuestos locales para timbrar ("" = nada) */
    function errorLocales() {
        if (!locActivo()) return "";
        var sub = totalesDe(F.conceptos).importe;
        for (var i = 0; i < F.locales.length; i++) {
            var l = F.locales[i], et = (l.nombre || "").trim() ? "«" + l.nombre.trim() + "»" : "El impuesto local " + (i + 1), m = "";
            if (locElige(l) === "") m = et + ": elige cuál es en su desplegable, o quita esa línea con el bote.";
            else if (!locConContenido(l)) m = et + ": escribe su nombre y su tasa, o quita esa línea con el bote.";
            else if (!(l.nombre || "").trim()) m = et + ": escribe su nombre.";
            else if (!String(l.tasa || "").trim()) m = et + ": escribe la tasa de tu estado (en porcentaje, por ejemplo 3.00).";
            else if (!/^\d{1,3}(\.\d{1,2})?$/.test(sinComas(l.tasa).trim()) || num(l.tasa) > 100) m = et + ": la tasa va de 0 a 100, con hasta 2 decimales.";
            else if (!(num(l.base) > 0)) m = et + ": la base debe ser mayor a cero" + (l.modo === "conceptos" ? " (marca los conceptos)." : ".");
            else if (r2(num(l.base)) !== num(l.base)) m = et + ": la base lleva hasta 2 decimales.";
            else if (num(l.base) > sub + 0.0001) m = et + ": la base no puede ser mayor que el subtotal (" + dinero(sub) + ").";
            if (m) {
                var fila = document.querySelector('.fa-loc__linea[data-loc="' + i + '"]'); if (fila) fila.classList.add("fa-loc__linea--mal");
                return m;
            }
        }
        return "";
    }
    function localesDeCaptura() {
        if (!locActivo()) return F.locHubo ? [] : null;
        cuentasLocales();                       // las bases automáticas, al día con los conceptos de este momento
        var enviados = F.conceptos.filter(function (c) { return !conceptoEnBlanco(c) || F.conceptos.length === 1; });   // los mismos que manda captura()
        var lista = F.locales.filter(locConContenido).map(function (l) {
            return { tipo: l.tipo, nombre: (l.nombre || "").trim(), tasa: sinComas(l.tasa).trim(), base: sinComas(l.base).trim(), modo: l.modo || "subtotal",
                     conceptos: l.modo === "conceptos" ? locMarcados(l).map(function (c) { return enviados.indexOf(c); }).filter(function (k) { return k >= 0; }).sort(function (a, z) { return a - z; }) : [] };
        });
        return lista.length ? lista : (F.locHubo ? [] : null);
    }
    /* lista null = factura nueva: SIN líneas (se agregan con un clic); una lista = las de esa captura guardada, tal cual */
    function ponerLocales(lista) {
        if (lista == null) F.locHubo = false;
        F.locales = (lista || []).map(function (l) {
            return { tipo: l.tipo === "traslado" ? "traslado" : "retencion", nombre: l.nombre || "", tasa: l.tasa == null ? "" : String(l.tasa), base: l.base == null ? "" : String(l.base),
                     modo: ["subtotal", "conceptos", "manual"].indexOf(l.modo) !== -1 ? l.modo : "manual", conceptos: Array.isArray(l.conceptos) ? l.conceptos.map(function (k) { return typeof k === "number" ? F.conceptos[k] : null; }).filter(Boolean) : [] };
        });
        pintarLocales();
    }
    /* Las líneas para la confirmación y la revisión: «Retención local · ISN 3.00% sobre $96,000.00» */
    function resumenLocales(t) {
        // con la empresa prendida y la factura sin ninguno, se dice (ya no nacen puestos: que no se olvide el que sí tocaba)
        if (!(t.impuestos_locales || []).length) return locUsa() ? "<dt>Impuestos locales</dt><dd>Ninguno en esta factura</dd>" : "";
        return (t.impuestos_locales || []).map(function (x) {
            return '<dt class="fa-resumen__imp">' + (x.tipo === "traslado" ? "Traslado local" : "Retención local") + "</dt><dd>" + esc(x.nombre) + " " + esc(x.tasa) + "% sobre " + dinero(x.base) + " = " +
                (x.tipo === "traslado" ? "" : "-") + dinero(x.importe) + "</dd>";
        }).join("");
    }
    /* «Guardar para la próxima»: solo lo escrito con «Otro» que no esté ya guardado igual (uno guardado que se cambió en la
       factura no se ofrece: lo guardado no cambia). «antes» = la tasa con que ya está guardado ese nombre y tipo, si la hay. */
    function localesNuevos() {
        var propios = locPropios();
        return F.locales.filter(function (l) { return locElige(l) === "otro" && locConContenido(l); }).map(function (l) {
            var nombre = (l.nombre || "").trim(), ya = propios.filter(function (p) { return p.nombre.toLowerCase() === nombre.toLowerCase() && p.tipo === l.tipo; })[0];
            return { tipo: l.tipo, nombre: nombre, tasa: sinComas(l.tasa).trim(), antes: ya ? ya.tasa || "" : null };
        }).filter(function (l) { return l.antes == null || num(l.antes) !== num(l.tasa) || !l.antes; })
          .filter(function (l, i, todos) { return todos.findIndex(function (o) { return o.nombre.toLowerCase() === l.nombre.toLowerCase() && o.tipo === l.tipo; }) === i; });
    }
    async function guardarLocalesNuevos(lista, rfc) {
        for (var i = 0; i < lista.length; i++) {
            try { await enviar("/api/facturacion/impuestos-locales", "PUT", { rfc: rfc, nombre: lista[i].nombre, tipo: lista[i].tipo, tasa: num(lista[i].tasa).toFixed(2) }); }
            catch (e) { aviso("No se guardó «" + lista[i].nombre + "» para la próxima: " + e.message, "error"); }
        }
        cargarLocales();
    }
    /* Configuración › Impuestos locales: el interruptor de la empresa y su lista (agregar, editar y borrar) */
    async function guardarUsaLocales() {
        var chk = $("c-loc-usa"), quiere = chk.checked;
        chk.disabled = true; $("msj-loc-usa").textContent = "";
        try {
            actualizarEmisor(await enviar("/api/facturacion/emisores/" + encodeURIComponent(F.emisor.rfc), "PUT", { usa_locales: quiere }));
            $("msj-loc-usa").textContent = quiere ? "✓ Prendido. Agrega abajo los que usa esta empresa, con la tasa de tu estado." : "✓ Apagado: Facturar queda como siempre. Lo que guardaste aquí se conserva.";
            pintarLocales(); calcular();
        } catch (e) { chk.checked = !quiere; $("msj-loc-usa").textContent = e.message; }
        chk.disabled = false;
    }
    function pintarMisLocales() {
        var lista = locPropios();
        $("lg-lista").innerHTML = lista.length ? lista.map(function (x) {
            return '<div><b>' + esc(x.nombre) + "</b><small>" + TIPOS_LOC[x.tipo] + (x.tasa ? " · " + esc(x.tasa) + "%" : " · sin tasa") + "</small>" +
                botonIcono("lapiz", 'data-lg-editar="' + esc(x.id) + '"', "Editar") + botonIcono("basura", 'data-lg-borrar="' + esc(x.id) + '"', "Borrar", "ui-icono-btn--peligro") + "</div>";
        }).join("") : "";
        $("lg-vacio").hidden = !!lista.length;
        // sugerencias de nombre (sin tasa: depende del estado); las que ya están guardadas con ese nombre no se repiten
        var sug = (F.locGuardados.predefinidos || []).filter(function (x) { return !lista.some(function (p) { return p.nombre.toLowerCase() === x.nombre.toLowerCase(); }); });
        $("lg-sugerencias").innerHTML = sug.length ? "Sugerencias: " + sug.map(function (x) { return '<button type="button" class="fa-link" data-lg-sug="' + esc(x.id) + '">' + esc(x.nombre) + "</button>"; }).join(" · ") +
            " <span>(tú pones la tasa de tu estado)</span>" : "";
        $("lg-sugerencias").hidden = !sug.length;
    }
    function formLocal(x) {
        F.lgEditando = x ? x.id : null;
        $("lg-nombre").value = x ? x.nombre : ""; $("lg-tipo").value = x ? x.tipo : "retencion"; $("lg-tasa").value = x && x.tasa ? x.tasa : "";
        $("btn-lg-guardar").textContent = x ? "Guardar cambio" : "Agregar"; $("btn-lg-nuevo").hidden = !x; $("lg-error").hidden = true;
    }
    function errorMiLocal(texto, foco) { $("lg-error").textContent = texto; $("lg-error").hidden = false; if (foco) $(foco).focus(); }
    async function guardarMiLocal() {
        var b = $("btn-lg-guardar"); if (b.disabled) return;
        $("lg-error").hidden = true;
        if (!$("lg-nombre").value.trim()) { errorMiLocal("Escribe el nombre del impuesto local.", "lg-nombre"); return; }
        if (!$("lg-tasa").value.trim()) { errorMiLocal("Escribe la tasa (en porcentaje, por ejemplo 3.00). Depende de tu estado.", "lg-tasa"); return; }
        b.disabled = true;
        try {
            await enviar("/api/facturacion/impuestos-locales", "PUT", { id: F.lgEditando, rfc: F.emisor.rfc, nombre: $("lg-nombre").value, tipo: $("lg-tipo").value, tasa: $("lg-tasa").value });
            formLocal(null); await cargarLocales();
        } catch (e) { errorMiLocal(e.message); }
        b.disabled = false;
    }
    async function misLocalesClic(ev) {
        var b;
        if ((b = ev.target.closest("[data-lg-sug]"))) {
            var s0 = (F.locGuardados.predefinidos || []).filter(function (y) { return y.id === b.dataset.lgSug; })[0]; if (!s0) return;
            $("lg-nombre").value = s0.nombre; $("lg-tipo").value = s0.tipo; $("lg-error").hidden = true; $("lg-tasa").focus(); return;
        }
        if ((b = ev.target.closest("[data-lg-editar]"))) { formLocal(locPropios().filter(function (x) { return x.id === b.dataset.lgEditar; })[0]); $("lg-nombre").focus(); return; }
        if ((b = ev.target.closest("[data-lg-borrar]"))) {
            var x = locPropios().filter(function (y) { return y.id === b.dataset.lgBorrar; })[0]; if (!x) return;
            if (!(await Fiscontable.preguntar("¿Borrar «" + x.nombre + "» de los impuestos locales de esta empresa? Las facturas ya hechas no cambian."))) return;
            try { await api("/api/facturacion/impuestos-locales/" + encodeURIComponent(x.id), { method: "DELETE" }); if (F.lgEditando === x.id) formLocal(null); await cargarLocales(); }
            catch (e) { errorMiLocal(e.message); }
        }
    }

    /* «El total debe ser X»: el último concepto pasa a precio final y se resuelve contra el total de TODA la factura */
    function cuadrarTotal() {
        var obj = r2(num($("t-objetivo").value));
        if (!(obj > 0) || !F.conceptos.length) return;
        var n = F.conceptos.length - 1, ultimo = F.conceptos[n];
        var otros = totalesDe(F.conceptos.slice(0, -1)).total;
        var evaluar = function (cc) { var lista = F.conceptos.slice(); lista[n] = cc; return totalesDe(lista).total; };
        /* 1-dic-2026 (pedido del dueño): con impuestos locales el total buscado los cuenta (+ traslados − retenciones
           locales). Sin ellos, todo lo de abajo queda exactamente como antes. */
        var conLoc = locActivo(), kLocal = 0;
        if (conLoc) {
            evaluar = function (cc) { var lista = F.conceptos.slice(); lista[n] = cc; return r2(totalesDe(lista).total + locNetoCon(lista, ultimo, cc)); };
            otros = r2(otros + locNetoCon(F.conceptos.slice(0, -1), ultimo, null));     // lo que no depende del último renglón
            kLocal = locTasaSobre(ultimo);
        }
        var r = resolverUnitario(ultimo, obj, evaluar, r2(obj - otros), kLocal);
        ultimo.modo = "final"; ultimo.final = String(r2(obj - otros));
        ultimo.valor_unitario = String(r.unitario); ultimo.seis = r.seis; ultimo.difFinal = r.dif; ultimo.error = null;
        if (conLoc) ultimo.final = String(totalConcepto(ultimo).total);      // su «precio final» es el suyo (con sus impuestos federales), sin los locales
        F.cuadrando = !!r.dif;
        pintarConceptos();
        F.cuadrando = false;
        if (!r.dif) return;
        var cerca = [];
        [-1, 1].forEach(function (sg) {
            for (var k = 1; k <= 5; k++) {
                if (!resolverUnitario(ultimo, r2(obj + sg * k * 0.01), evaluar, r2(obj - otros + sg * k * 0.01), kLocal).dif) { cerca.push(r2(obj + sg * k * 0.01)); break; }
            }
        });
        $("t-objetivo-nota").innerHTML = dinero(obj) + " no sale exacto con esa cantidad. Lo más cerca: " +
            cerca.map(function (x) { return '<button type="button" class="fa-link" data-objetivo="' + x + '">' + dinero(x) + "</button>"; }).join(" o ") + ". También puedes dejar la cantidad en 1.";
    }

    /* ---------- buscador de claves del SAT (producto o unidad) ---------- */
    var esperaClave = null;
    function widgetClave(caja, tipo, valor, alCambiar) {
        caja.innerHTML = '<input class="fa-clave__in" autocomplete="off" placeholder="' + (tipo === "prod" ? "Busca por palabra o clave…" : "Pieza, servicio, hora…") + '" value="' + esc(valor || "") + '"><div class="fa-clave__lista" hidden></div>';
        var input = caja.querySelector("input"), lista = caja.querySelector(".fa-clave__lista");
        if (valor) json("/api/facturacion/sat/claves?tipo=" + tipo + "&q=" + encodeURIComponent(valor) + "&rfc=" + encodeURIComponent(F.emisor ? F.emisor.rfc : ""))
            .then(function (r) { var x = r.filter(function (y) { return y.clave === valor; })[0]; if (x && document.activeElement !== input) input.value = x.clave + " · " + x.texto; }).catch(function () {});
        function buscar() {
            clearTimeout(esperaClave);
            esperaClave = setTimeout(async function () {
                try {
                    var r = await json("/api/facturacion/sat/claves?tipo=" + tipo + "&q=" + encodeURIComponent(input.value.split(" · ")[0].trim()) + "&rfc=" + encodeURIComponent(F.emisor ? F.emisor.rfc : ""));
                    lista.innerHTML = r.length ? r.map(function (x) { return '<button type="button" data-k="' + esc(x.clave) + '" data-t="' + esc(x.texto) + '"><b>' + esc(x.clave) + "</b> " + esc(x.texto) + (x.similares ? "<small>" + esc(x.similares) + "</small>" : "") + "</button>"; }).join("")
                        : '<p class="fa-vacio-chico">Nada coincide.</p>';
                    lista.hidden = false;
                } catch (e) { lista.hidden = true; }
            }, 180);
        }
        input.addEventListener("focus", function () { input.select(); buscar(); });
        input.addEventListener("input", buscar);
        input.addEventListener("blur", function () { setTimeout(function () { lista.hidden = true; }, 180); });
        lista.addEventListener("mousedown", function (ev) {
            var b = ev.target.closest("[data-k]"); if (!b) return;
            ev.preventDefault();
            input.value = b.dataset.k + " · " + b.dataset.t; lista.hidden = true; input.blur();
            alCambiar(b.dataset.k, b.dataset.t);
        });
        caja.valor = function () { return input.value.split(" · ")[0].trim(); };
    }

    /* ---------- catálogo de productos (por empresa) ---------- */
    async function cargarProductos() {
        if (!F.empresa) return;
        var rfc = F.empresa.rfc, lista = [];
        try { lista = await json("/api/facturacion/productos?rfc=" + encodeURIComponent(rfc)); } catch (e) { /* sin lista */ }
        if (!sigueEn(rfc)) return;
        F.productos = lista;
        pintarProductos();
    }

    function textoImpuesto(p) { return (IMPUESTOS[impuestoDe(p)] || IMPUESTOS.otro)[0].replace("Personalizado…", "Personalizado"); }

    function pintarProductos() {
        if (!$("prod-lista")) return;
        var q = ($("prod-buscar").value || "").trim().toLowerCase(), lista = F.productos || [];
        var filas = lista.filter(function (p) { return !q || [p.nombre, p.codigo, p.clave_prod, p.descripcion].join(" ").toLowerCase().indexOf(q) !== -1; });
        $("prod-cuenta").textContent = lista.length ? "(" + lista.length + ")" : "";
        $("prod-lista").innerHTML = filas.length ? filas.map(function (p) {
            return '<div class="fa-item" data-prod="' + esc(p.id) + '"><span class="fa-opcion__ini">' + esc((p.nombre || "·").charAt(0)) + '</span><div class="fa-item__txt"><b>' + esc(p.nombre) + "</b><small>" +
                esc([p.codigo, p.clave_prod + " · " + p.clave_unidad, textoImpuesto(p), p.cuenta_predial ? "predial " + p.cuenta_predial : ""].filter(Boolean).join(" · ")) + "</small></div>" +
                '<span class="fa-item__monto">' + (p.precio != null ? dinero(p.precio) + (p.precio_con_impuestos ? " <small>final</small>" : "") : "") + "</span></div>";
        }).join("") : '<p class="fa-vacio-chico">' + (lista.length ? "Nada coincide." : "Todavía no hay productos. Agrégalos o impórtalos de tus XML.") + "</p>";
    }

    function abrirProducto(p) {
        F.prodEditando = p || null;
        $("pr-titulo").textContent = p ? "Editar producto" : "Nuevo producto o servicio";
        $("pr-codigo").value = p ? p.codigo || "" : ""; $("pr-nombre").value = p ? p.nombre : "";
        $("pr-precio").value = p && p.precio != null ? p.precio : ""; $("pr-con").value = p && p.precio_con_impuestos ? "1" : "0";
        $("pr-predial").value = p ? p.cuenta_predial || "" : ""; $("pr-descripcion").value = p ? p.descripcion || "" : "";
        var propio = p && impuestoDe(p) === "otro";
        $("pr-impuesto").innerHTML = Object.keys(IMPUESTOS).filter(function (k) { return k !== "otro"; }).map(function (k) { return '<option value="' + k + '">' + esc(IMPUESTOS[k][0]) + "</option>"; }).join("") +
            (propio ? '<option value="otro">Personalizado (se queda como está)</option>' : "");
        $("pr-impuesto").value = p ? impuestoDe(p) : "16";
        F.prClave = p ? p.clave_prod : ""; F.prUnidad = p ? p.clave_unidad : "E48";
        widgetClave($("pr-clave"), "prod", F.prClave, function (k) { F.prClave = k; });
        widgetClave($("pr-unidad"), "unidad", F.prUnidad, function (k) { F.prUnidad = k; });
        $("btn-pr-borrar").hidden = !p; $("pr-error").hidden = true;
        $("dlg-producto").showModal();
    }

    function productoDeFormulario() {
        var k = IMPUESTOS[$("pr-impuesto").value], e = F.prodEditando;
        if (!k[1] && e) k = [null, e.objeto_imp, e.iva, e.ret_isr || "", e.ret_iva || ""];
        return { id: F.prodEditando ? F.prodEditando.id : null, rfc: F.emisor.rfc, codigo: $("pr-codigo").value.trim(), nombre: $("pr-nombre").value.trim(),
                 descripcion: $("pr-descripcion").value.trim() || null, clave_prod: $("pr-clave").valor ? $("pr-clave").valor() : F.prClave,
                 clave_unidad: $("pr-unidad").valor ? $("pr-unidad").valor() : F.prUnidad, precio: $("pr-precio").value === "" ? null : num($("pr-precio").value),
                 precio_con_impuestos: $("pr-con").value === "1", objeto_imp: k[1], iva: k[2], ret_isr: k[3] || null, ret_iva: k[4] || null,
                 cuenta_predial: $("pr-predial").value.replace(/[^0-9a-zA-Z]/g, "") || null };
    }

    async function guardarProducto() {
        try {
            var p = await enviar("/api/facturacion/productos", "PUT", productoDeFormulario());
            var despues = F.prDespues; F.prDespues = null;
            $("dlg-producto").close();
            await cargarProductos();
            if (despues) despues(p);         // 4-dic-2026 (pase 49 D4): dado de alta desde la vista previa del Excel
        } catch (e) { $("pr-error").textContent = e.message; $("pr-error").hidden = false; }
    }

    /* Un producto del catálogo llena el concepto */
    function usarProducto(c, p) {
        c.descripcion = p.descripcion || p.nombre; c.clave_prod = p.clave_prod; c.clave_unidad = p.clave_unidad; c.unidad = p.unidad;
        c.no_identificacion = p.codigo || ""; c.cuenta_predial = p.cuenta_predial || ""; c.producto_id = p.id;
        ponerImpuesto(c, impuestoDe(p)); if (impuestoDe(p) === "otro") { c.objeto_imp = p.objeto_imp; c.iva = p.iva; c.ret_isr = p.ret_isr || ""; c.ret_iva = p.ret_iva || ""; }
        if (p.precio != null) {
            if (p.precio_con_impuestos) { c.modo = "final"; c.final = String(r2(p.precio * (num(c.cantidad) || 1))); aplicarFinal(c); }
            else { c.modo = "unitario"; c.valor_unitario = String(p.precio); }
        }
        api("/api/facturacion/productos/" + p.id + "/usado", { method: "POST" }).catch(function () {});
    }

    /* Al escribir la descripción: primero los productos guardados de la empresa y, debajo, las claves del SAT que
       coinciden (antes solo salían los guardados; con el catálogo vacío no salía nada). */
    var esperaSug = null, nSug = 0;
    function sugerirProductos(input) {
        var caja = input.parentNode.querySelector(".fa-prod__sug"), q = input.value.trim().toLowerCase();
        var lista = (F.productos || []).filter(function (p) { return !q || [p.nombre, p.codigo, p.clave_prod].join(" ").toLowerCase().indexOf(q) !== -1; }).slice(0, 8);
        var propios = lista.map(function (p) { return '<button type="button" data-prod="' + esc(p.id) + '"><b>' + esc(p.nombre) + "</b><small>" + esc((p.codigo ? p.codigo + " · " : "") + p.clave_prod + " · " + textoImpuesto(p)) + "</small><span>" + (p.precio != null ? dinero(p.precio) : "") + "</span></button>"; }).join("");
        var pintar = function (sat) {
            var h = (propios ? '<p class="fa-prod__grupo">Tus productos</p>' + propios : "") +
                (sat && sat.length ? '<p class="fa-prod__grupo">Claves del SAT</p>' + sat.map(function (x) {
                    return '<button type="button" data-sat="' + esc(x.clave) + '" data-sat-texto="' + esc(x.texto) + '"><b>' + esc(x.clave) + " · " + esc(x.texto) + "</b>" +
                        (x.similares ? "<small>" + esc(x.similares) + "</small>" : "") + "</button>";
                }).join("") : "");
            caja.innerHTML = h;
            caja.hidden = !h;
        };
        pintar(null);
        clearTimeout(esperaSug);
        if (q.length < 3) return;
        var yo = ++nSug;
        esperaSug = setTimeout(function () {
            json("/api/facturacion/sat/claves?tipo=prod&q=" + encodeURIComponent(q) + "&rfc=" + encodeURIComponent(F.emisor ? F.emisor.rfc : ""))
                .then(function (r) { if (yo === nSug && document.activeElement === input) pintar(r.slice(0, 8)); })
                .catch(function () {});
        }, 220);
    }

    async function guardarConceptoEnCatalogo(i) {
        var c = F.conceptos[i];
        try {
            var p = await enviar("/api/facturacion/productos", "PUT", { id: c.producto_id, rfc: F.emisor.rfc, codigo: c.no_identificacion, nombre: (c.descripcion || "").slice(0, 200),
                clave_prod: c.clave_prod, clave_unidad: c.clave_unidad, precio: c.modo === "final" ? r2(num(c.final) / (num(c.cantidad) || 1)) : num(c.valor_unitario),
                precio_con_impuestos: c.modo === "final", objeto_imp: c.objeto_imp, iva: c.iva, ret_isr: c.ret_isr || null, ret_iva: c.ret_iva || null, cuenta_predial: c.cuenta_predial || null });
            c.producto_id = p.id;
            await cargarProductos();
            aviso("✓ «" + p.nombre + "» quedó en el catálogo de esta empresa.");
        } catch (e) { aviso(e.message, "error"); }
    }

    /* ---------- importar productos de XML (al catálogo o a esta factura) ---------- */
    function abrirImportar(r, destino) {
        F.importar = { lista: r.productos.map(function (x) { return Object.assign({ sel: x.clave_valida !== false }, x); }), destino: destino };
        $("im-titulo").textContent = destino === "factura" ? "Conceptos para esta factura" : "Productos para el catálogo";
        $("im-resumen").textContent = r.leidos + " XML leídos · " + r.productos.length + " productos distintos" + (r.rechazados ? " · " + r.rechazados + " archivo(s) no eran CFDI" : "") +
            ". Revisa el nombre, el precio y el impuesto antes de " + (destino === "factura" ? "agregarlos." : "guardarlos.");
        $("im-guardar-caja").hidden = destino !== "factura";
        $("btn-im-ok").textContent = destino === "factura" ? "Agregar a la factura" : "Guardar en el catálogo";
        $("im-buscar").value = ""; $("im-error").hidden = true;
        pintarImportar();
        $("dlg-importar").showModal();
    }

    function pintarImportar() {
        var q = $("im-buscar").value.trim().toLowerCase(), imp = Object.keys(IMPUESTOS).filter(function (k) { return k !== "otro"; });
        $("im-filas").innerHTML = F.importar.lista.map(function (x, i) {
            if (q && [x.nombre, x.clave_prod].join(" ").toLowerCase().indexOf(q) === -1) return "";
            var k = impuestoDe(x);
            return '<tr data-im="' + i + '"' + (x.clave_valida === false ? ' class="fa-im--mal" title="La clave ya no está vigente: cámbiala antes de usarlo"' : "") + '><td><input type="checkbox" data-im-c="sel"' + (x.sel ? " checked" : "") + "></td>" +
                '<td><input data-im-c="nombre" value="' + esc(x.nombre) + '"></td><td class="fa-mono">' + esc(x.clave_prod) + "</td><td>" + esc(x.clave_unidad) + "</td>" +
                '<td><input data-im-c="precio" class="fa-num" inputmode="decimal" value="' + esc(x.precio == null ? "" : x.precio) + '"></td>' +
                '<td><select data-im-c="impuesto">' + imp.map(function (z) { return '<option value="' + z + '"' + (z === k ? " selected" : "") + ">" + esc(IMPUESTOS[z][0]) + "</option>"; }).join("") +
                (k === "otro" ? '<option value="otro" selected>Como en el XML</option>' : "") + "</select></td><td class='fa-num'>" + x.veces + "</td></tr>";
        }).join("") || '<tr><td colspan="7" class="fa-vacio-chico">Nada coincide.</td></tr>';
    }

    async function confirmarImportar() {
        var elegidos = F.importar.lista.filter(function (x) { return x.sel; });
        if (!elegidos.length) { $("im-error").textContent = "Marca al menos uno."; $("im-error").hidden = false; return; }
        var b = $("btn-im-ok"); b.disabled = true;
        try {
            if (F.importar.destino !== "factura" || $("im-guardar").checked) {
                var r = await enviar("/api/facturacion/productos/lote", "POST", { rfc: F.emisor.rfc, productos: elegidos.map(function (x) {
                    return { codigo: x.codigo, nombre: x.nombre, clave_prod: x.clave_prod, clave_unidad: x.clave_unidad, precio: x.precio === "" ? null : num(x.precio),
                             precio_con_impuestos: false, objeto_imp: x.objeto_imp, iva: x.iva, ret_isr: x.ret_isr || null, ret_iva: x.ret_iva || null };
                }) });
                await cargarProductos();
                if (r.errores.length) aviso(r.guardados + " guardados; " + r.errores.length + " con algo que corregir: " + r.errores.slice(0, 2).join(" · "), "alerta");
                else if (F.importar.destino !== "factura") aviso("✓ " + r.guardados + " productos en el catálogo.");
            }
            if (F.importar.destino === "factura") {
                var nuevos = elegidos.map(function (x) {
                    return Object.assign(conceptoVacio(), { descripcion: x.nombre, clave_prod: x.clave_prod, clave_unidad: x.clave_unidad, valor_unitario: String(x.precio == null ? "" : x.precio),
                        objeto_imp: x.objeto_imp, iva: x.iva, ret_isr: x.ret_isr || "", ret_iva: x.ret_iva || "", no_identificacion: x.codigo || "" });
                });
                agregarConceptos(nuevos);
            }
            $("dlg-importar").close();
        } catch (e) { $("im-error").textContent = e.message; $("im-error").hidden = false; }
        b.disabled = false;
    }

    async function leerXmlProductos(archivos, destino) {
        if (!archivos || !archivos.length) return;
        var cuerpo = new FormData();
        Array.prototype.forEach.call(archivos, function (a) { cuerpo.append("archivos", a); });
        try { abrirImportar(await json("/api/facturacion/productos/leer-xml", { method: "POST", body: cuerpo }), destino); }
        catch (e) { aviso(e.message, "error"); }
    }

    /* Lugar de expedición: el C.P. fiscal o el de una sucursal registrada en la ficha de la empresa (★ = predeterminada).
       Solo se muestra si la empresa tiene sucursales. */
    async function cargarLugares(e) {
        var caja = $("cinta-lugar"), sel = $("c-lugar");
        caja.hidden = true; sel.innerHTML = "";
        try {
            var r = await api("/api/clientes/" + encodeURIComponent(e.rfc) + "/sucursales");
            var d = await r.json();
            if (!F.emisor || F.emisor.rfc !== e.rfc) return;
            var fiscal = e.cp || d.cp_fiscal, otras = d.sucursales.filter(function (x) { return x.cp !== fiscal; });
            if (!otras.length) return;
            sel.innerHTML = (fiscal ? '<option value="' + esc(fiscal) + '">' + esc(fiscal) + " · Domicilio fiscal</option>" : "") +
                otras.map(function (x) { return '<option value="' + esc(x.cp) + '">' + esc(x.cp) + " · " + esc(x.nombre || "Sucursal") + "</option>"; }).join("");
            sel.value = d.predeterminado && sel.querySelector('option[value="' + d.predeterminado + '"]') ? d.predeterminado : (fiscal || otras[0].cp);
            caja.hidden = false;
            ponerLugar();
        } catch (x) { /* sin permiso de Clientes o sin conexión: se factura con el C.P. fiscal */ }
    }
    function ponerLugar() {          // el lugar que traía lo recuperado, cuando ya están las sucursales
        var q = F.lugarQuiere, sel = $("c-lugar");
        if (!q || $("cinta-lugar").hidden || !F.emisor || q.rfc !== F.emisor.rfc) return;
        F.lugarQuiere = null;
        if ([].some.call(sel.options, function (o) { return o.value === q.cp; })) sel.value = q.cp;
    }
    function lugarElegido() {
        var sel = $("c-lugar");
        return $("cinta-lugar").hidden || !sel.value || (F.emisor && sel.value === F.emisor.cp) ? null : sel.value;
    }
    function captura() {
        var rfcR = $("r-rfc").value.trim().toUpperCase();
        var cap = {
            lugar_expedicion: lugarElegido(),
            clave_envio: F.claveEnvio, cotizacion_id: F.facturandoCot || null, recurrente_id: F.recurrenteId || null,
            tipo: F.tipo, metodo_pago: $("p-metodo").value, forma_pago: $("p-forma").value,
            condiciones: $("p-condiciones").value.trim() || null,
            moneda: $("p-moneda").value, tipo_cambio: $("p-moneda").value === "USD" ? $("p-tc").value.trim() : null,
            fecha: $("p-fecha").value || null, notas: $("p-notas").value.trim() || null, pedido: $("p-pedido").value.trim() || null,
            guardar_cliente: F.clienteGuardado ? $("r-actualizar").checked : $("r-guardar").checked,
            receptor: { rfc: $("r-rfc").value.trim().toUpperCase(), nombre: $("r-nombre").value.trim().toUpperCase(),
                        cp: $("r-cp").value.trim(), regimen: $("r-regimen").value, uso: $("r-uso").value,
                        residencia: rfcR === "XEXX010101000" ? $("r-pais").value : null, num_reg_id: rfcR === "XEXX010101000" ? $("r-taxid").value.trim() : null },
            relacionados: ($("rel-activar").checked || F.tipo === "E") && F.relaciones.length ? F.relaciones : null,
            global: { periodicidad: $("g-periodicidad").value, meses: $("g-meses").value, anio: $("g-anio").value.trim() },
            conceptos: F.conceptos.filter(function (c, i) { return !conceptoEnBlanco(c) || F.conceptos.length === 1; }).map(function (c) {
                return { cantidad: c.cantidad, clave_prod: (c.clave_prod || "").trim(), clave_unidad: c.clave_unidad,
                         descripcion: c.descripcion, valor_unitario: c.valor_unitario, descuento: c.descuento || 0,
                         objeto_imp: c.objeto_imp, iva: c.iva, ret_isr: c.ret_isr, ret_iva: c.ret_iva, no_identificacion: c.no_identificacion || "",
                         cuenta_predial: c.cuenta_predial || "", modo: c.modo, final: c.final, producto_id: c.producto_id || null, unidad: c.unidad || null,
                         seis_decimales: !!c.seis };
            })
        };
        var loc = localesDeCaptura();         // impuestos locales (pase «loc»): solo si hay (o hubo: lista vacía); sin ellos la captura no cambia
        if (loc) cap.impuestos_locales = loc;
        return cap;
    }

    // En producción, si el administrador lo exige, no se timbra sin manifiesto: en vez de un error, la ventana que explica y deja subirlo
    function faltaManifiesto() {
        if (!F.cfg || !F.cfg.produccion || !F.emisor || F.emisor.manifiesto || !exigeManifiesto()) return false;
        F.actAbierto = "manifiesto"; pintarActivar();
        $("activar").scrollIntoView({ behavior: "smooth", block: "start" });
        var err = $("t-error"); err.classList.remove("fa-error--revisando"); err.textContent = "Falta el manifiesto del PAC: complétalo arriba, en «Activar facturación»."; err.hidden = false;
        return true;
    }

    /* 428 al timbrar: el servidor exige el manifiesto. Lo decide él (24-nov-2026): si se prendió mientras esta página estaba
       abierta, desde aquí ya se pide como antes (requisito en «Activar facturación», punto rojo y la ventana para subirlo). */
    function pidioManifiesto(e) {
        if (!e || e.status !== 428) return false;
        $("dlg-confirmar").close();
        F.emisor.manifiesto = false; F.cfg.exigir_manifiesto = true;
        $("punto-manifiesto").hidden = false; pintarActivar();
        abrirManifiesto(true);
        return true;
    }

    function abrirManifiesto(alTimbrar) {
        var d = $("dlg-manifiesto"), rfc = F.emisor.rfc;
        $("mdlg-rfc").textContent = rfc;
        $("mdlg-pdf").value = ""; $("mdlg-subir").disabled = true;
        msjMan("", "", $("mdlg-msj"));
        $("mdlg-despues").textContent = alTimbrar ? "Ahora no" : "Recordármelo después";
        pintarDlgManifiesto();
        if (!d.open) d.showModal();
        // 21-dic-2026: «Firmar con ICA» solo si el servidor firma en línea; se sabe al leer el manifiesto de la empresa
        asegurarMan().then(function () { if (d.open && F.emisor && F.emisor.rfc === rfc) pintarDlgManifiesto(); }, function () { /* sin dato: solo subir */ });
    }

    function pintarDlgManifiesto() {
        var linea = !!(F.man && F.emisor && F.man.rfc === F.emisor.rfc && F.man.firma_en_linea), motivo = sinCambiosMan();
        $("mdlg-firmar").hidden = !linea || !!motivo;
        $("mdlg-pdf").disabled = !!motivo;
        $("mdlg-subir").className = "fa-btn " + (linea ? "fa-btn--suave" : "fa-btn--principal");
        $("mdlg-como").innerHTML = linea
            ? "Con la <b>e.firma</b> de la empresa guardada en Fiscontable, da <b>«Firmar con ICA»</b>: se firma aquí mismo y el acuse queda guardado. Si ya tienes el acuse del manifiesto de ICA en PDF, también puedes subirlo."
            : "La firma en línea con ICA todavía no está activa en el servidor (el administrador la activa). Si ya tienes el <b>acuse del manifiesto de ICA</b> en PDF, súbelo aquí.";
    }

    function manifiestoListo(texto, tipo) {
        actualizarEmisor(Object.assign({}, F.emisor, { manifiesto: F.man.firmado }));
        $("dlg-manifiesto").close();
        aviso(texto, tipo === "aviso" ? "" : "ok");          // acuse pendiente: aviso neutro (sí quedó firmado)
    }

    async function subirManifiestoDlg() {
        var pdf = $("mdlg-pdf").files[0], b = $("mdlg-subir");
        if (!pdf || sinCambiosMan()) return;
        var cuerpo = new FormData(), rfc = F.emisor.rfc;
        cuerpo.append("pac", "ica"); cuerpo.append("pdf", pdf);
        b.disabled = true; b.textContent = "Revisando…"; msjMan("", "", $("mdlg-msj"));
        try {
            var m = await json(rutaMan(rfc), { method: "POST", body: cuerpo });
            if (F.emisor && F.emisor.rfc === rfc) {
                F.man = m;
                manifiestoListo("✓ Manifiesto revisado y guardado" + (m.revision && m.revision.folio ? " (" + m.revision.folio + ")" : "") + ". Ya puedes timbrar con " + (F.emisor.alias || F.emisor.rfc) + ".", "ok");
            }
        } catch (e) { msjMan(e.message, "error", $("mdlg-msj")); }
        b.disabled = !$("mdlg-pdf").files[0]; b.textContent = "Subir y revisar";
    }

    // Al entrar con una empresa sin manifiesto (producción) se recuerda una vez por sesión
    function recordarManifiesto() {
        if (!F.cfg || !F.cfg.produccion || !F.emisor || F.emisor.manifiesto || F.emisor.faltan.length || !exigeManifiesto()) return;
        var clave = "fa-man-recordado:" + F.emisor.rfc;
        try { if (sessionStorage.getItem(clave)) return; sessionStorage.setItem(clave, "1"); } catch (e) { /* sin almacenamiento */ }
        abrirManifiesto(false);
    }

    async function prepararTimbrado() {
        if (faltaManifiesto()) return;
        var err = $("t-error"); err.classList.remove("fa-error--revisando");
        err.hidden = true;
        var malo = revisarConceptos() || errorLocales();
        if (malo) { err.textContent = malo; err.hidden = false; return; }
        var b = $("btn-timbrar");
        b.disabled = true; b.textContent = "Revisando…";
        var cambios = F.cambiosEmpresa;           // para saber si se cambió de empresa mientras se revisa (revisión 23-nov)
        try {
            if (F.porComprobar && !(await comprobarAntes())) { b.disabled = false; pintarFolio(); return; }
            var cap = captura();
            var r = await enviar("/api/facturacion/revisar", "POST", { rfc: F.emisor.rfc, captura: cap });
            if (F.cambiosEmpresa !== cambios) { b.disabled = false; pintarFolio(); return; }     // cambió de empresa mientras se revisaba
            F.pendiente = cap; F.confirmando = null;
            var t = r.totales, sf = folioDeRevision(r);
            $("conf-titulo").textContent = F.tipo === "I" ? "¿Timbrar esta factura?" : "¿Timbrar esta nota de crédito?";
            $("conf-resumen").innerHTML = '<dl class="fa-resumen">' +
                "<dt>Folio</dt><dd>" + esc(sf) + ' <small class="fa-nota">(el folio final se asigna al timbrar)</small></dd>' +
                "<dt>Emisor</dt><dd>" + esc(r.emisor.nombre + " · " + r.emisor.rfc) + "</dd>" +
                "<dt>Receptor</dt><dd>" + esc(cap.receptor.nombre + " · " + cap.receptor.rfc) + "</dd>" +
                "<dt>Fecha de emisión</dt><dd>" + esc((r.fecha || "").replace("T", " ")) + (cap.fecha ? "" : " <small>(se pone al timbrar)</small>") + "</dd>" +
                "<dt>Conceptos</dt><dd>" + cap.conceptos.length + "</dd>" + resumenLocales(t) +
                "<dt>Total</dt><dd>" + dinero(t.total) + (r.moneda === "USD" ? " USD · T.C. " + esc(r.tipo_cambio) : "") + "</dd></dl>";
            $("conf-nota").textContent = F.cfg.produccion
                ? "Se manda al SAT y gasta 1 timbre de la empresa. Una vez timbrada ya no se puede editar: solo cancelar."
                : "Modo de pruebas: no gasta timbres ni tiene validez fiscal.";
            F.locNuevos = localesNuevos();
            $("conf-loc").hidden = !F.locNuevos.length; $("conf-loc-chk").checked = false;
            $("conf-loc-txt").innerHTML = "Guardar para la próxima en los impuestos locales de esta empresa: " + F.locNuevos.map(function (l) {
                return "«" + esc(l.nombre) + "» " + esc(TIPOS_LOC[l.tipo].toLowerCase()) + " " + esc(num(l.tasa).toFixed(2)) + "%" + (l.antes ? " (hoy está guardado con " + esc(l.antes) + "%: se cambia)" : ""); }).join(", ");
            var pref = F.borradores.filter(function (x) { return x.id === F.borradorId; })[0];
            $("conf-pref").hidden = !pref || !!pref.recurrente;
            if (pref && !pref.recurrente) {
                var dias = F.cfg.prefacturas_dias == null ? 3 : F.cfg.prefacturas_dias;
                $("conf-pref-chk").checked = dias !== 0;
                $("conf-pref-txt").innerHTML = "Conservar la prefactura «" + esc(pref.nombre) + "» " + (dias > 0 ? dias + " día" + (dias === 1 ? "" : "s") : dias < 0 ? "siempre" : "") +
                    " para reutilizarla <small class='fa-nota'>(se cambia en Configuración)</small>";
            }
            $("dlg-confirmar").showModal();
        } catch (e) {
            if (F.cambiosEmpresa === cambios) { err.textContent = e.message; err.hidden = false; }   // el error de A no se pinta en B (revisión 23-nov)
        }
        b.disabled = false; pintarFolio();
    }

    /* 23-nov-2026 (auditoría factura-7): el folio que sigue según el servidor en ese momento (/revisar lo regresa). Antes se
       enseñaba el de cuando se abrió la pantalla y, si otra persona del despacho timbró mientras tanto, salía otro. */
    function folioDeRevision(r) {
        var serie = r && r.folio != null ? r.serie : (F.tipo === "I" ? F.emisor.serie_i : F.emisor.serie_e);
        var folio = r && r.folio != null ? r.folio : (F.tipo === "I" ? F.emisor.folio_i : F.emisor.folio_e);
        if (r && r.folio != null) {
            if (F.tipo === "I") F.emisor.folio_i = parseInt(r.folio, 10) || F.emisor.folio_i;
            else F.emisor.folio_e = parseInt(r.folio, 10) || F.emisor.folio_e;
        }
        return (serie ? serie + "-" : "") + folio;
    }

    /* 23-nov-2026 (auditoría factura-6): sin respuesta del servidor (se cortó la conexión, 5xx o el corte de ~100 s) la factura
       PUDO timbrarse; no es «No se timbró». Con el mismo formulario, volver a apretar no timbra otra (misma clave de envío). */
    function sinRespuesta(e) {
        return !!e && !sinConfirmar(e) && e.estado !== "turno_ocupado" && (!e.status || (e.status >= 500 && e.status !== 503));
    }
    var MSJ_SIN_RESPUESTA = "No llegó la respuesta del servidor. Puede que sí se haya timbrado: revisa Emitidas en un minuto. " +
        "Si vuelves a apretar «Timbrar» con esta misma factura, no se timbra otra.";
    var MSJ_SIN_RESPUESTA_PAGO = "No llegó la respuesta del servidor. Puede que sí se haya timbrado el recibo: revisa Emitidas en un minuto. " +
        "Si vuelves a apretar «Timbrar» con este mismo pago, no se timbra otro.";

    async function timbrar() {
        if (F.confirmando === "pago") return timbrarPago();
        var b = $("btn-confirmar");
        if (b.disabled) return;
        b.disabled = true; b.textContent = "Timbrando…";
        var lento = setTimeout(function () { b.textContent = "Timbrando… el SAT está tardando"; }, 15000);
        // 25-dic-2026 (revisión): desde que se manda se recuerda con su clave, aunque fuera una prefactura ya guardada: con F5 a media
        // respuesta se pregunta por ella en vez de empezar en blanco (y volver a hacerla con otra clave)
        F.firmaGuardada = null; F.enCamino = true; recordarCaptura();
        var cap = F.pendiente, rfc = F.emisor.rfc, otraEmpresa = function () { return !F.emisor || F.emisor.rfc !== rfc; };
        try {
            var r;
            // 25-dic-2026 (revisión): la captura y su empresa, las de este envío. Si tarda más de un minuto se puede cambiar de empresa antes
            // de la respuesta: lo que llegue ya no toca (ni borra) lo de la otra
            if (F.borradorId) cap.prefactura = { id: F.borradorId, conservar: $("conf-pref").hidden ? null : $("conf-pref-chk").checked };
            /* Hasta dos preguntas, cada una una vez: la del corte (etapa 6) y «¿de verdad es otra factura?» */
            for (var vuelta = 0; ; vuelta++) {
                try { r = await enviar("/api/facturacion/timbrar", "POST", { rfc: rfc, captura: cap }); break; }
                catch (e) {
                    if (otraEmpresa()) throw e;
                    if (pidioManifiesto(e)) return;
                    if (vuelta < 2 && pideCorte(e) && !cap.confirmo_corte) {
                        if (!(await Fiscontable.preguntar(e.message))) throw new Error(NO_CONFIRMO_CORTE);
                        cap.confirmo_corte = true;
                        continue;
                    }
                    if (vuelta < 2 && !cap.confirmar_duplicado && !pideCorte(e) && !sinConfirmar(e) && e.status === 409 &&
                        await Fiscontable.preguntar(e.message + "\n\nAcepta solo si de verdad es otra factura.")) {
                        cap.confirmar_duplicado = true;
                        continue;
                    }
                    throw e;
                }
            }
            F.enCamino = false;
            if (otraEmpresa()) { aviso("Quedó timbrada la " + (r.serie ? r.serie + "-" : "") + r.folio + " de " + rfc + ", la empresa de antes. Está en sus Emitidas.", "alerta"); return; }
            $("dlg-confirmar").close();
            F.ultimo = r;
            if (!$("conf-loc").hidden && $("conf-loc-chk").checked && (F.locNuevos || []).length) guardarLocalesNuevos(F.locNuevos, F.emisor.rfc);
            if (F.recurrenteId) { api("/api/facturacion/borradores/" + F.recurrenteId + "/recurrente/hecha", { method: "POST" }).then(cargarRecurrentes).catch(function () {}); }
            if (F.tipo === "I") F.emisor.folio_i = parseInt(r.folio, 10) + 1; else F.emisor.folio_e = parseInt(r.folio, 10) + 1;
            if (F.cfg.produccion) F.emisor.timbres = Math.max((F.emisor.timbres || 0) - 1, 0);
            pintarEmisor();
            $("listo-titulo").textContent = r.repetido ? "Ya estaba timbrada: " + (r.serie ? r.serie + "-" : "") + r.folio
                : (F.tipo === "I" ? "Factura " : "Nota de crédito ") + (r.serie ? r.serie + "-" : "") + r.folio + " timbrada";
            $("listo-texto").textContent = (r.repetido ? "No se timbró otra: esta ya había salido. " : "") + "Total " + dinero(r.total) + (r.pruebas ? " · modo de pruebas (sin validez fiscal)" : r.biblioteca ? " · ya está en Administración de XML" : "");
            $("listo-uuid").textContent = r.uuid;
            $("dlg-listo").showModal();
            var sustituye = F.sustituye;
            nuevaFactura();                 // ya quedó timbrada: el formulario se limpia para no repetirla por error
            irPaso(1);
            await cargarEmitidas();
            cargarReceptores();
            cargarBorradores();
            cargarCotizaciones();
            cargarPendientes();
            if (sustituye) {                // ya está la correcta: sigue cancelar la original con motivo 01
                $("dlg-listo").close();
                abrirCancelar(sustituye);
                $("can-motivo").value = "01"; $("can-sust").value = r.uuid; $("can-sust-caja").hidden = false;
                $("can-error").textContent = "La que la sustituye ya quedó timbrada (" + (r.serie ? r.serie + "-" : "") + r.folio + "). Ahora cancela la original con motivo 01.";
                $("can-error").hidden = false;
            }
        } catch (e) {
            if (otraEmpresa()) { aviso("Lo que mandaste a timbrar con " + rfc + ", la empresa de antes: " + (sinRespuesta(e) ? "no llegó la respuesta; revisa sus Emitidas en un minuto." : e.message), "alerta"); return; }
            if (pidioManifiesto(e)) return;          // también tras aceptar «¿de verdad es otra factura?»
            $("dlg-confirmar").close();
            /* Sin confirmar (19-nov): la respuesta del PAC se perdió. El formulario se queda igual (misma clave): volver a
               apretar no timbra otra, solo dice cómo va; en Emitidas aparece «Revisando con el PAC…» */
            var incierto = sinConfirmar(e) || sinRespuesta(e);
            $("t-error").classList.toggle("fa-error--revisando", incierto);
            $("t-error").textContent = sinRespuesta(e) ? MSJ_SIN_RESPUESTA : e.message; $("t-error").hidden = false;
            if (incierto) { cargarEmitidas(); setTimeout(cargarEmitidas, 30000); }
        } finally {
            /* Revisión 24-nov: en finally, también si sale antes (falta el manifiesto, 428): el botón quedaba apagado en
               «Timbrando…» y el aviso de «el SAT está tardando» aparecía después en la siguiente confirmación */
            clearTimeout(lento);
            F.enCamino = false; recordarCaptura();
            b.disabled = false; b.textContent = "Timbrar";
        }
    }

    /* Sus clientes (guardados en Mis clientes o al timbrar): al elegirlo o escribir su RFC se llenan sus datos */
    async function cargarReceptores() {
        if (!F.empresa) return;
        var rfc = F.empresa.rfc, lista = [];
        try { lista = await json("/api/facturacion/receptores?rfc=" + encodeURIComponent(rfc)); }
        catch (e) { /* sin lista */ }
        if (!sigueEn(rfc)) return;
        F.receptores = lista;
        var vistos = {};
        var opciones = F.receptores.map(function (r) { vistos[r.rfc] = 1; return '<option value="' + esc((r.clave || r.rfc) + " · " + r.nombre) + '"></option>'; });
        F.emitidas.forEach(function (x) {
            if (!vistos[x.receptor_rfc] && x.receptor_rfc !== "XAXX010101000") { vistos[x.receptor_rfc] = 1; opciones.push('<option value="' + esc(x.receptor_rfc + " · " + x.receptor_nombre) + '"></option>'); }
        });
        $("lista-receptores").innerHTML = opciones.join("");
        refrescarSelector();
    }

    /* 9-dic-2026 (revisión de Fable del pase 51): si «Elegir receptor» se abrió antes de que llegaran los receptores, la lista se
       quedaba con el alto de «Todavía no hay receptores guardados.»; al llegar se pinta otra vez y se mide sin la búsqueda (lo
       escrito se respeta) */
    function refrescarSelector() {
        if ($("sel-cliente-panel").hidden) return;
        var b = $("r-buscar"), escrito = b.value;
        b.value = "";
        fijarAlto($("sel-cliente-lista"), false);
        pintarSelector();
        fijarAlto($("sel-cliente-lista"));
        if (escrito) { b.value = escrito; pintarSelector(); }
    }

    function ponerReceptor(r, guardado) {
        F.clienteGuardado = guardado ? { nombre: r.nombre || "", cp: r.cp || "", regimen: r.regimen || "" } : null;
        F.clienteNuevo = false;
        $("r-rfc").value = r.rfc || ""; $("r-nombre").value = r.nombre || ""; $("r-cp").value = r.cp || "";
        if (r.residencia) $("r-pais").value = r.residencia;
        $("r-taxid").value = r.num_reg_id || "";
        verExtranjero();
        if (r.regimen) $("r-regimen").value = r.regimen;
        if (r.uso && !(F.tipo === "E" && r.uso !== "G02")) $("r-uso").value = F.tipo === "E" ? "G02" : r.uso;
        verGlobal();
        pintarCliente();
    }

    /* Selector de cliente: sus clientes guardados (y a quién ya le facturó), con búsqueda */
    function clientesDisponibles() {
        var vistos = {}, lista = F.receptores.map(function (r) { vistos[r.rfc] = 1; return r; });
        F.emitidas.forEach(function (x) {
            if (!vistos[x.receptor_rfc] && x.receptor_rfc !== "XAXX010101000" && x.receptor_rfc !== "XEXX010101000") {
                vistos[x.receptor_rfc] = 1; lista.push({ rfc: x.receptor_rfc, nombre: x.receptor_nombre, previo: x.id });
            }
        });
        return lista;
    }

    /* 9-dic-2026 (pase 51, el dueño: «una ventana abierta NUNCA cambia de tamaño mientras se usa»): la lista de un selector con
       buscador se queda con el alto con el que abrió (el de su contenido, hasta su tope de 300 px); al buscar no se encoge y «Nadie
       coincide» sale en ese mismo espacio. Con «alto» = false la suelta (al cerrar). */
    function fijarAlto(lista, alto) {
        if (!lista) return;
        lista.style.height = "";
        if (alto !== false && lista.getClientRects().length) lista.style.height = getComputedStyle(lista).height;
    }

    function abrirSelector(abrir) {
        var panel = $("sel-cliente-panel");
        panel.hidden = !abrir;
        fijarAlto($("sel-cliente-lista"), false);
        if (abrir) { $("r-buscar").value = ""; pintarSelector(); fijarAlto($("sel-cliente-lista")); setTimeout(function () { $("r-buscar").focus(); }, 30); }
    }

    function pintarSelector() {
        var q = $("r-buscar").value.trim().toLowerCase(), cat = F.cfg.catalogos.regimenes;
        var lista = clientesDisponibles().filter(function (r) { return !q || (r.nombre + " " + r.rfc + " " + (r.num_reg_id || "")).toLowerCase().indexOf(q) !== -1; }).slice(0, 80);
        var rfcQ = q.toUpperCase();
        var nuevo = /^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/.test(rfcQ) && !lista.some(function (r) { return r.rfc === rfcQ; });
        $("sel-cliente-lista").innerHTML = (nuevo ? '<button type="button" class="fa-opcion" data-rfc-nuevo="' + esc(rfcQ) + '"><span class="fa-opcion__ini">+</span><span><b>Usar ' + esc(rfcQ) + "</b><small>RFC nuevo: completa sus datos</small></span></button>" : "") +
            (lista.length ? lista.map(function (r, i) {
                return '<button type="button" class="fa-opcion" role="option" data-i="' + i + '"><span class="fa-opcion__ini">' + esc((r.nombre || r.rfc).charAt(0)) + "</span><span><b>" + esc(r.nombre || r.rfc) + "</b><small>" +
                    esc(r.rfc + (r.residencia ? " · " + r.residencia + " " + (r.num_reg_id || "") : "") + (r.cp ? " · C.P. " + r.cp : "") + (r.regimen ? " · " + r.regimen + " " + (cat[r.regimen] || "") : "")) + "</small></span></button>";
            }).join("") : (nuevo ? "" : '<p class="fa-vacio-chico">' + (q ? "Nadie coincide. Escribe el RFC completo para usarlo." : "Todavía no hay receptores guardados.") + "</p>"));
        F.selLista = lista;
    }

    function elegirCliente(r) {
        abrirSelector(false);
        if (r.previo && !r.cp) { quitarCliente(); $("r-rfc").value = r.rfc; llenarReceptor().then(pintarCliente); }
        else ponerReceptor(r, true);
        pintarCliente();
    }

    /* Quitar al cliente de ESTA factura (no lo borra de sus clientes guardados) */
    function quitarCliente() {
        ["r-rfc", "r-nombre", "r-cp", "r-taxid"].forEach(function (id) { $(id).value = ""; });
        $("r-regimen").value = ""; $("r-uso").value = F.tipo === "E" ? "G02" : "G03";
        F.clienteGuardado = null; $("r-actualizar").checked = false;
        verExtranjero(); verGlobal(); pintarCliente();
    }

    function cambioVsGuardado() {
        var g = F.clienteGuardado; if (!g) return false;
        return ($("r-nombre").value.trim().toUpperCase() !== (g.nombre || "").toUpperCase()) || $("r-cp").value.trim() !== (g.cp || "") || $("r-regimen").value !== (g.regimen || "");
    }

    function pintarCliente() {
        var rfc = $("r-rfc").value.trim().toUpperCase(), nombre = $("r-nombre").value.trim().toUpperCase();
        $("cli-tarjeta").hidden = !(rfc || nombre || F.clienteNuevo);
        $("cli-vacio").hidden = !$("cli-tarjeta").hidden;
        $("btn-elegir-texto").textContent = $("cli-tarjeta").hidden ? "Elegir receptor" : "Cambiar receptor";
        $("cli-nombre").textContent = nombre || (rfc ? "Sin nombre" : "Receptor nuevo");
        $("cli-ini").textContent = (nombre || rfc || "+").charAt(0);
        $("cli-origen").textContent = rfc === "XAXX010101000" ? "Público en general" : rfc === "XEXX010101000" ? "Extranjero" : F.clienteGuardado ? "De sus clientes" : rfc ? "Nuevo: se guarda al timbrar" : "";
        $("fila-guardar").hidden = !!F.clienteGuardado || rfc === "XAXX010101000";
        $("fila-actualizar").hidden = !cambioVsGuardado();
        $("t-cliente").textContent = rfc ? (nombre || rfc) + " · " + rfc : "Sin receptor";
    }

    function elegirDelBuscador() { pintarSelector(); }

    async function leerConstancia(archivo) {
        if (!archivo) return;
        var a = $("r-aviso");
        a.hidden = false; a.textContent = "Leyendo la constancia…";
        try {
            var cuerpo = new FormData(); cuerpo.append("archivo", archivo);
            var r = await json("/api/facturacion/leer-constancia", { method: "POST", body: cuerpo });
            abrirSelector(false);
            ponerReceptor({ rfc: r.rfc, nombre: r.nombre, cp: r.cp, regimen: r.regimenes[0] || "" });
            var cat = F.cfg.catalogos.regimenes;
            a.innerHTML = "✓ Datos de su constancia" + (r.regimenes.length > 1
                ? ". Tiene varios regímenes: " + r.regimenes.map(function (k) { return esc(k + " " + (cat[k] || "")); }).join(", ") + "; elige el que corresponda a esta factura."
                : r.regimenes.length ? "." : ". No trae régimen vigente: elígelo.");
            if ($("r-guardar").checked && r.nombre) {
                try {
                    await enviar("/api/facturacion/receptores", "PUT", { rfc_emisor: F.emisor.rfc, rfc: r.rfc, nombre: r.nombre, cp: r.cp, regimen: r.regimenes[0] || null });
                    cargarReceptores();
                    a.innerHTML += " Quedó en sus receptores.";
                } catch (e) { /* se guarda al timbrar */ }
            }
        } catch (e) { a.textContent = e.message; }
        $("r-constancia").value = "";
    }

    async function llenarReceptor() {
        var rfc = $("r-rfc").value.trim().toUpperCase();
        if (rfc === "XAXX010101000") { publico(); return; }
        var guardado = F.receptores.filter(function (x) { return x.rfc === rfc; })[0];
        if (guardado) { if (!$("r-nombre").value) ponerReceptor(guardado, true); return; }
        var previo = F.emitidas.filter(function (x) { return x.receptor_rfc === rfc; })[0];
        if (!previo) return;
        try {
            var d = F.detalles[previo.id] || (F.detalles[previo.id] = await json("/api/facturacion/comprobantes/" + previo.id));
            var r = d.datos.receptor || {};
            if (!$("r-nombre").value) $("r-nombre").value = r.nombre || "";
            if (!$("r-cp").value) $("r-cp").value = r.DomicilioFiscalReceptor || "";
            if (!$("r-regimen").value) $("r-regimen").value = r.RegimenFiscalReceptor || "";
            if (F.tipo === "I" && r.UsoCFDI && r.UsoCFDI !== "G02") $("r-uso").value = r.UsoCFDI;
        } catch (e) { /* sin datos previos */ }
    }

    function verGlobal() {
        $("caja-global").hidden = !(F.tipo === "I" && $("r-rfc").value.trim().toUpperCase() === "XAXX010101000");
    }

    function publico() {
        $("r-rfc").value = "XAXX010101000";
        $("r-nombre").value = "PUBLICO EN GENERAL";
        $("r-cp").value = F.emisor && F.emisor.cp || "";
        $("r-regimen").value = "616";
        $("r-uso").value = "S01";
        verGlobal(); verExtranjero(); pintarCliente();
        if (F.tipo === "I") $("p-nota").textContent = "Público en general: en el paso 2 elige el periodo de la factura global.";
    }

    /* ---------------------------------------------------- emitidas */
    async function cargarEmitidas() {
        if (!F.empresa) return;
        var rfc = F.empresa.rfc, lista, enDuda = [];
        try { lista = await json("/api/facturacion/comprobantes?rfc=" + encodeURIComponent(rfc)); if (!sigueEn(rfc)) return; F.emitidas = lista; }
        catch (e) { if (!sigueEn(rfc)) return; F.emitidas = []; $("filas-emitidas").innerHTML = '<tr><td colspan="6">' + esc(e.message) + "</td></tr>"; return; }
        /* Timbrados que todavía no se confirman con el PAC (19-nov): van aparte, arriba de la lista */
        try { enDuda = await json("/api/facturacion/intentos?rfc=" + encodeURIComponent(rfc)); } catch (e) { /* sin lista */ }
        if (!sigueEn(rfc)) return;
        F.intentos = enDuda;
        clearTimeout(F.esperaIntentos);
        if (F.intentos.some(function (x) { return x.estado !== "revisar"; })) F.esperaIntentos = setTimeout(cargarEmitidas, 30000);
        cargarReceptores();
        $("lista-facturas").innerHTML = F.emitidas.filter(function (x) { return x.tipo !== "P" && x.estado !== "cancelado"; })
            .map(function (x) { return '<option value="' + esc(x.uuid) + '">' + esc((x.serie ? x.serie + "-" : "") + x.folio + " · " + x.receptor_nombre + " · " + dinero(x.total)) + "</option>"; }).join("");
        pintarEmitidas();
        refrescarSelector();
    }

    function pintarEmitidas() {
        var q = $("buscar-emitidas").value.trim().toLowerCase(), f = $("filtro-tipo").value;
        var filas = F.emitidas.filter(function (x) {
            if (f === "cancelado" ? x.estado !== "cancelado" : f && x.tipo !== f) return false;
            return !q || [x.receptor_nombre, x.receptor_rfc, (x.serie || "") + x.folio, (x.serie || "") + "-" + x.folio, x.uuid].join(" ").toLowerCase().indexOf(q) !== -1;
        });
        F.emitVisibles = filas.map(function (x) { return x.id; });
        F.selEmit = F.selEmit || {};
        var pendientes = (F.intentos || []).filter(function (x) {
            if (f === "cancelado" || (f && x.tipo !== f)) return false;
            return !q || [x.receptor_nombre, x.receptor_rfc, (x.serie || "") + x.folio, (x.serie || "") + "-" + x.folio].join(" ").toLowerCase().indexOf(q) !== -1;
        }).map(function (x) {
            var revisar = x.estado === "revisar";
            return '<tr data-intento="' + esc(x.id) + '"><td class="fa-col-check"></td><td>' + esc(fechaCorta(x.fecha)) + "</td>" +
                "<td><b>" + esc((x.serie ? x.serie + "-" : "") + x.folio) + "</b><small>" + ({ I: "Factura", E: "Nota de crédito", P: "Recibo de pago" }[x.tipo] || "") + "</small></td>" +
                "<td>" + esc(x.receptor_nombre || "") + "<small>" + esc(x.receptor_rfc || "") + "</small></td>" +
                '<td class="fa-num">' + dinero(x.total) + "</td>" +
                "<td>" + (revisar ? '<span class="fa-chip fa-chip--mal" title="' + esc(x.ultimo_error || "") + '">Por revisar</span>'
                    : '<span class="fa-chip fa-chip--proceso" title="No sabemos todavía si el SAT la timbró. No la vuelvas a timbrar.">Revisando con el PAC…</span>') +
                (x.pruebas ? ' <span class="fa-chip fa-chip--prueba">Prueba</span>' : "") + "</td>" +
                '<td class="fa-acc">' + (revisar ? '<button type="button" class="fa-acc-btn" data-acc="no_se_timbro" title="Ya revisaste en el SAT que no existe">No se timbró</button>' : "") + "</td></tr>";
        }).join("");
        $("filas-emitidas").innerHTML = pendientes + (filas.length || !pendientes ? (filas.length ? filas.map(function (x) {
            var canceloQuien = x.cancelado_por_nombre ? " · la pidió " + x.cancelado_por_nombre : "";
            /* Revisión 24-nov: «Canceló» solo si ya está cancelada; mientras el SAT la procesa, quién la pidió */
            var estado = x.estado === "cancelado" ? '<span class="fa-chip fa-chip--mal"' + (canceloQuien ? ' title="' + esc("Cancelada" + canceloQuien) + '"' : "") + ">Cancelada</span>"
                : x.estado === "cancelando" ? '<span class="fa-chip fa-chip--proceso" title="' + esc("Se pidió la cancelación; el SAT la está procesando" + canceloQuien) + '">Cancelación en proceso</span>'
                : '<span class="fa-chip fa-chip--ok">Vigente</span>';
            if (canceloQuien && x.estado === "cancelado") estado += '<small class="fa-quien">Canceló: ' + esc(x.cancelado_por_nombre) + "</small>";
            else if (canceloQuien && x.estado === "cancelando") estado += '<small class="fa-quien">La pidió: ' + esc(x.cancelado_por_nombre) + "</small>";
            if (x.pruebas) estado += ' <span class="fa-chip fa-chip--prueba">Prueba</span>';
            var mas = [
                ["correo", "Mandar por correo"], ["whatsapp", "Mandar por WhatsApp"],
                x.tipo !== "P" ? ["copiar", "Copiar (una nueva igual)"] : null,
                x.saldo > 0.004 && x.estado === "timbrado" && !x.saldada && !x.centavos ? ["pago", "Registrar un pago"] : null,
                x.saldo > 0.004 && x.estado === "timbrado" && !x.saldada && !x.centavos ? ["saldada", "Dar por saldada"] : null,
                x.saldada ? ["quitar_saldada", "Quitar «saldada»"] : null,
                x.pruebas ? null : ["sat", "Revisar en el SAT"],
                x.hay_acuse ? ["acuse", "Acuse de cancelación"] : null,
                x.estado === "timbrado" ? ["cancelar", "Cancelar", true] : null
            ].filter(Boolean);
            /* 23-nov-2026 (auditoría factura-5): en el despacho, quién la timbró (la persona, no la cuenta del despacho) */
            var quien = x.timbrado_por_nombre ? '<small class="fa-quien" title="' + esc("La timbró " + x.timbrado_por_nombre) + '">' + esc(x.timbrado_por_nombre) + "</small>" : "";
            return '<tr data-id="' + esc(x.id) + '"' + (F.selEmit[x.id] ? ' class="fa-fila-sel"' : "") + '><td class="fa-col-check"><input type="checkbox" data-sel' + (F.selEmit[x.id] ? " checked" : "") + "></td><td>" + esc(fechaCorta(x.fecha)) + quien + "</td>" +
                "<td><b>" + esc((x.serie ? x.serie + "-" : "") + x.folio) + "</b><small>" + ({ I: "Factura", E: "Nota de crédito", P: "Recibo de pago" }[x.tipo] || "") + (x.metodo === "PPD" ? " · PPD" : "") + "</small></td>" +
                "<td>" + esc(x.receptor_nombre) + "<small>" + esc(x.receptor_rfc) + "</small></td>" +
                '<td class="fa-num">' + dinero(x.total) + (x.moneda === "USD" ? " <small>USD</small>" : "") +
                (x.saldo != null && x.estado !== "cancelado" ? saldoEmitida(x) : "") +
                "</td><td>" + estado + lineaCorreo(x) + "</td>" +
                '<td class="fa-acc"><div class="fa-acc__caja">' +
                '<button type="button" class="fa-acc-btn" data-acc="pdf" title="Ver el PDF"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M2.5 12C4 7.5 7.7 5 12 5s8 2.5 9.5 7c-1.5 4.5-5.2 7-9.5 7s-8-2.5-9.5-7z"/><circle cx="12" cy="12" r="3"/></svg>PDF</button>' +
                '<button type="button" class="fa-acc-btn" data-acc="xml" title="Descargar el XML"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>XML</button>' +
                '<div class="fa-mas"><button type="button" class="fa-acc-btn fa-acc-btn--mas" data-menu aria-label="Más acciones" title="Más acciones">⋯</button>' +
                '<div class="fa-mas__menu" hidden>' + mas.map(function (m) { return '<button type="button" data-acc="' + m[0] + '"' + (m[2] ? ' class="fa-mas__rojo"' : "") + ">" + m[1] + "</button>"; }).join("") + "</div></div>" +
                "</div></td></tr>";
        }).join("") : '<tr><td colspan="7">' + (F.emitidas.length ? "Nada coincide." : "Todavía no hay facturas de esta empresa.") + "</td></tr>") : "");
        pintarSeleccion();
    }

    /* El saldo de una PPD en Emitidas (23-nov-2026, auditoría factura-4): ya con las notas de crédito («menos NC-3»), «Cubierta
       con nota» si la nota la deja en ceros, o «Saldada a mano» con el motivo (la misma marca que Conciliación de pagos). */
    function saldoEmitida(x) {
        var notas = x.notas_texto ? x.notas_texto + " (" + dinero(x.notas_importe) + ")" : "";
        if (x.saldada) return '<span class="fa-saldo fa-saldo--ok" title="' + esc("Dada por saldada: " + (x.saldada.motivo || "") + (x.saldo > 0.004 ? " · el saldo era " + dinero(x.saldo) : "")) + '">Saldada a mano</span>';
        /* Revisión 24-nov: $1.00 o menos después de pagos o notas ya es «Pagada», como en Conciliación de pagos */
        if (x.centavos) return '<span class="fa-saldo fa-saldo--ok" title="' + esc("Pagada: diferencia de " + dinero(x.saldo) + ", se considera saldada (hasta $1.00, como en Conciliación de pagos)" + (notas ? " · ya " + notas : "")) + '">Pagada</span>';
        if (x.saldo > 0.004) return '<span class="fa-saldo"' + (notas ? ' title="' + esc("Saldo ya " + notas) + '"' : "") + ">Saldo " + dinero(x.saldo) + "</span>" +
            (x.notas_texto ? '<small class="fa-saldo__nota">' + esc(x.notas_texto) + "</small>" : "");
        return '<span class="fa-saldo fa-saldo--ok"' + (notas ? ' title="' + esc(notas) + '"' : "") + ">" + (x.notas_importe && !x.pagado ? "Cubierta con nota" : "Pagada") + "</span>";
    }

    /* «Dar por saldada» (auditoría factura-4): una PPD que ya no se cobra (la cubre una nota hecha en otro sistema, se compensó;
       los centavos de hasta $1 ya salen como pagados solos). Sale de Recibos de pago y en Conciliación de pagos queda
       «Pagada (ajuste manual)». No timbra nada. */
    function abrirSaldada(id) {
        var x = F.emitidas.filter(function (e) { return e.id === id; })[0];
        if (!x) return;
        F.saldando = x;
        $("sal-folio").textContent = (x.serie ? x.serie + "-" : "") + x.folio;
        $("sal-saldo").textContent = "Saldo " + dinero(x.saldo) + (x.notas_texto ? ", ya " + x.notas_texto : "") + ".";
        $("sal-motivo").value = "";
        $("sal-error").hidden = true;
        $("dlg-saldada").showModal();
        $("sal-motivo").focus();
    }

    async function darPorSaldada() {
        var b = $("btn-saldada-ok"), motivo = $("sal-motivo").value.trim();
        if (b.disabled) return;
        if (!motivo) { $("sal-error").textContent = "Escribe el motivo."; $("sal-error").hidden = false; return; }
        b.disabled = true; b.textContent = "Guardando…";
        try {
            await enviar("/api/facturacion/comprobantes/" + F.saldando.id + "/saldada", "POST", { motivo: motivo });
            $("dlg-saldada").close();
            aviso($("sal-folio").textContent + " quedó saldada. Ya no sale en Recibos de pago.");
            await cargarEmitidas();
            cargarPendientes();
        } catch (e) { $("sal-error").textContent = e.message; $("sal-error").hidden = false; }
        b.disabled = false; b.textContent = "Dar por saldada";
    }

    async function quitarSaldada(id) {
        var x = F.emitidas.filter(function (e) { return e.id === id; })[0];
        if (!x) return;
        var sf = (x.serie ? x.serie + "-" : "") + x.folio;
        if (!(await Fiscontable.confirmar({ titulo: "¿Quitar «saldada» de la " + sf + "?", texto: x.centavos ? "Queda como pagada: le quedan " + dinero(x.saldo) + " de redondeo." : "Vuelve a Recibos de pago con su saldo de " + dinero(x.saldo) + ".", si: "Quitar" }))) return;
        try {
            await enviar("/api/facturacion/comprobantes/" + id + "/saldada", "DELETE");
            aviso(sf + (x.centavos ? " ya no está marcada como saldada." : " vuelve a tener saldo."));
            await cargarEmitidas();
            cargarPendientes();
        } catch (e) { aviso(e.message, "alerta"); }
    }

    /* El último correo de cada factura (19-nov-2026, el dueño: el de «mandar al timbrar» fallaba en silencio): salió a quién y
       cuándo, o «No salió el correo» en rojo con «Reenviar» (abre el envío de siempre). El motivo va en el título y en el
       historial del diálogo. */
    function lineaCorreo(x) {
        var c = x.correo;
        if (!c || x.estado === "cancelado") return "";
        if (c.estado === "ok") {
            var para = String(c.para || "").split(",")[0].trim(), mas = String(c.para || "").split(",").length - 1;
            var d = new Date(c.cuando + "Z"), dia = isNaN(d) ? "" : d.toLocaleDateString("es-MX", { day: "numeric", month: "short" }) +
                (d.getFullYear() !== new Date().getFullYear() ? " " + d.getFullYear() : "");
            return '<span class="fa-correo" title="' + esc("Salió el " + fechaCorta(c.cuando + "Z") + " a " + (c.para || "")) + '">Enviada a ' + esc(para) + (mas > 0 ? " y " + mas + " más" : "") +
                (dia ? " · " + esc(dia) : "") + "</span>";
        }
        if (c.estado === "reintentar" || c.estado === "reintentado") {
            var h = c.reintentar_en ? new Date(c.reintentar_en + "Z") : null;
            return '<span class="fa-correo fa-correo--espera" title="' + esc(c.detalle || "") + '">El correo no salió; se vuelve a intentar solo' +
                (h && !isNaN(h) ? " a las " + esc(h.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" })) : "") + "</span>";
        }
        var sin = c.estado === "sin_correo";
        return '<span class="fa-correo fa-correo--mal" title="' + esc(c.detalle || "") + '">' + (sin ? "No salió el correo: el cliente no tiene correo" : "No salió el correo") + "</span>" +
            '<button type="button" class="fa-correo__reenviar" data-acc="correo" title="' + esc(sin ? "Escribir su correo y mandarla" : "Volver a mandar el correo (puedes cambiar a quién)") + '">' + (sin ? "Enviar" : "Reenviar") + "</button>";
    }

    function pintarSeleccion() {
        var ids = Object.keys(F.selEmit || {}), n = ids.length;
        $("sel-emitidas").hidden = !n;
        $("sel-cuenta").textContent = n + (n === 1 ? " marcada" : " marcadas");
        var vis = F.emitVisibles || [];
        $("sel-todas").checked = vis.length > 0 && vis.every(function (id) { return F.selEmit[id]; });
        $("sel-todas").indeterminate = !$("sel-todas").checked && vis.some(function (id) { return F.selEmit[id]; });
    }

    async function bajarZip() {
        var ids = Object.keys(F.selEmit || {}), b = $("btn-zip");
        if (!ids.length) return;
        b.disabled = true; b.textContent = "Preparando ZIP…";
        try {
            var resp = await api("/api/facturacion/comprobantes/zip", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: ids, contenido: $("sel-contenido").value }) });
            var m = /filename="?([^";]+)"?/i.exec(resp.headers.get("Content-Disposition") || "");
            Fiscontable.guardarArchivo(await resp.blob(), m ? m[1] : "Facturas.zip");
        } catch (e) { aviso(e.message, "error"); }
        b.disabled = false; b.textContent = "Descargar ZIP";
    }

    async function bajarXml(id) {
        try {
            var resp = await api("/api/facturacion/comprobantes/" + id + "/xml");
            var m = /filename="?([^";]+)"?/i.exec(resp.headers.get("Content-Disposition") || "");
            var x = F.emitidas.filter(function (e) { return e.id === id; })[0];
            var nombre = m ? m[1] : x ? x.rfc_emisor + "_" + (x.serie || "") + x.folio + "_" + x.uuid + ".xml" : "factura.xml";
            Fiscontable.guardarArchivo(await resp.blob(), nombre);
        } catch (e) { aviso(e.message, "error"); }
    }

    async function bajarAcuse(id) {
        try {
            var resp = await api("/api/facturacion/comprobantes/" + id + "/acuse");
            var x = F.emitidas.filter(function (e) { return e.id === id; })[0];
            Fiscontable.guardarArchivo(await resp.blob(), "Acuse_cancelacion_" + (x ? (x.serie || "") + x.folio : id) + ".xml");
        } catch (e) { aviso(e.message, "error"); }
    }

    async function verPdf(id) {
        try {
            var x = F.emitidas.filter(function (e) { return e.id === id; })[0];
            var resp = await api("/api/facturacion/comprobantes/" + id + "/pdf");
            var m = /filename="?([^";]+)"?/i.exec(resp.headers.get("Content-Disposition") || "");
            Fiscontable.verPdf(await resp.blob(), { titulo: x ? ({ I: "Factura ", E: "Nota de crédito ", P: "Recibo de pago " }[x.tipo] || "") + (x.serie ? x.serie + "-" : "") + x.folio + " · " + x.receptor_nombre : "Comprobante",
                                                   nombre: m ? m[1] : "comprobante.pdf" });
        } catch (e) { aviso(e.message, "error"); }
    }

    async function revisarSat(id, boton) {
        if (boton) { boton.disabled = true; boton.textContent = "…"; }
        try {
            var r = await json("/api/facturacion/comprobantes/" + id + "/estado-sat", { method: "POST" });
            var x = F.emitidas.filter(function (e) { return e.id === id; })[0];
            aviso((x ? (x.serie ? x.serie + "-" : "") + x.folio + ": " : "") + "en el SAT está " + r.estado.toLowerCase() +
                  (r.estatus_cancelacion ? " (" + r.estatus_cancelacion.toLowerCase() + ")" : "") + (r.es_cancelable && r.estado === "Vigente" ? " · " + r.es_cancelable : "") + ".");
            await cargarEmitidas();
        } catch (e) { aviso(e.message, "error"); if (boton) { boton.disabled = false; boton.textContent = "SAT"; } }
    }

    /* Un timbrado «Por revisar» (ya no se pudo confirmar solo con el PAC): la persona revisó en el SAT que no existe */
    async function resolverIntento(iid, b) {
        var x = (F.intentos || []).filter(function (y) { return y.id === iid; })[0];
        if (!x || !(await Fiscontable.preguntar("¿Confirmas que la " + (x.serie ? x.serie + "-" : "") + x.folio + " NO se timbró?\n\n" +
            "Hazlo solo si ya revisaste en el SAT (Descarga masiva o Administración de XML) que no existe. El folio queda sin usar.\n" +
            "Si sí la encuentras, súbela a Administración de XML y aparecerá aquí sola."))) return;
        b.disabled = true;
        try { await enviar("/api/facturacion/intentos/" + encodeURIComponent(iid) + "/resolver", "POST", { accion: "no_se_timbro" }); aviso("Listo: quedó como no timbrada. Ya puedes hacerla de nuevo.", "ok"); }
        catch (e) { aviso(e.message, "error"); b.disabled = false; }
        cargarEmitidas();
    }

    function abrirCancelar(id) {
        var x = F.emitidas.filter(function (e) { return e.id === id; })[0];
        if (!x) return;
        F.cancelando = x;
        $("can-folio").textContent = (x.serie ? x.serie + "-" : "") + x.folio;
        $("can-motivo").value = "02";
        $("can-sust").value = "";
        $("can-sust-caja").hidden = true;
        $("can-error").hidden = true;
        $("dlg-cancelar").showModal();
    }

    async function cancelar() {
        var b = $("btn-cancelar-ok");
        if (b.disabled) return;
        b.disabled = true; b.textContent = "Cancelando…";
        try {
            var r = await enviar("/api/facturacion/comprobantes/" + F.cancelando.id + "/cancelar", "POST",
                { motivo: $("can-motivo").value, uuid_sustitucion: $("can-sust").value.trim() || null });
            $("dlg-cancelar").close();
            aviso($("can-folio").textContent + ": " + r.mensaje + (r.acuse ? " El acuse queda en Emitidas." : ""), r.pendiente ? "alerta" : "");
            cargarEmitidas();
        } catch (e) { $("can-error").textContent = e.message; $("can-error").hidden = false; cargarEmitidas(); }
        b.disabled = false; b.textContent = "Cancelar ante el SAT";
    }

    /* ---------------------------------------------------- CFDI relacionados */
    function nombreDe(uuid) {
        var x = F.emitidas.filter(function (e) { return e.uuid === uuid; })[0];
        return x ? (x.serie ? x.serie + "-" : "") + x.folio : "";
    }

    function verRelaciones() {
        var forzado = F.tipo === "E";
        if (forzado) $("rel-activar").checked = true;
        $("rel-activar").disabled = forzado;
        $("rel-obligatorio").textContent = forzado ? "Obligatorio en notas de crédito" : $("rel-activar").checked ? "Activado" : "Agregar";
        $("rel-explica").textContent = forzado ? "La nota de crédito se relaciona con la factura que corrige (tipo 01)."
            : "Solo si sustituye a otra (04), aplica un anticipo (07) u otra relación. Apagado no se manda nada.";
        $("rel-cuerpo").hidden = !$("rel-activar").checked;
    }

    function pintarRelaciones() {
        var cat = F.cfg.catalogos.tipos_relacion;
        $("rel-lista").innerHTML = F.relaciones.map(function (g, i) {
            return '<div class="fa-rel" data-g="' + i + '"><b>' + esc(g.tipo_relacion + " · " + (cat[g.tipo_relacion] || "")) + '</b><div class="fa-rel__uuids">' +
                g.uuids.map(function (u, j) { var n = nombreDe(u); return "<span>" + (n ? "<b>" + esc(n) + "</b> " : "") + esc(u) + ' <button type="button" data-quitar-rel="' + i + ":" + j + '" title="Quitar">✕</button></span>'; }).join("") +
                "</div></div>";
        }).join("");
        var tipos = F.relaciones.map(function (g) { return g.tipo_relacion; });
        $("rel-nota").textContent = tipos.indexOf("07") !== -1 && F.tipo === "I"
            ? "Anticipo: esta es la factura del total. Después timbra una nota de crédito por el anticipo, relación 07 a esta factura, forma de pago 30 «Aplicación de anticipos»."
            : tipos.indexOf("04") !== -1 ? "Sustitución: después cancela la original con motivo 01 y el folio fiscal de esta." : "";
    }

    function agregarRelacion() {
        var texto = $("rel-uuid").value.trim(), tipo = $("rel-tipo").value;
        var m = /[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}/.exec(texto);
        if (!m) { $("rel-nota").textContent = "Elige una factura de la lista o pega su folio fiscal (UUID)."; return; }
        var uuid = m[0].toUpperCase(), g = F.relaciones.filter(function (x) { return x.tipo_relacion === tipo; })[0];
        if (!g) { g = { tipo_relacion: tipo, uuids: [] }; F.relaciones.push(g); }
        if (g.uuids.indexOf(uuid) === -1) g.uuids.push(uuid);
        $("rel-uuid").value = "";
        pintarRelaciones();
    }

    function aplicarAnticipo() {
        $("rel-tipo").value = "07";
        $("rel-uuid").focus();
        $("rel-nota").textContent = "Elige la factura del anticipo (clave 84111506) y da «Agregar»: esta factura del total queda relacionada 07.";
    }

    function verExtranjero() {
        var ext = $("r-rfc").value.trim().toUpperCase() === "XEXX010101000";
        $("caja-extranjero").hidden = !ext;
    }

    function extranjero() {
        $("r-rfc").value = "XEXX010101000";
        if ($("r-nombre").value === "PUBLICO EN GENERAL") $("r-nombre").value = "";
        $("r-cp").value = F.emisor && F.emisor.cp || "";
        $("r-regimen").value = "616";
        $("r-uso").value = "S01";
        F.clienteGuardado = null; F.clienteNuevo = true;
        verExtranjero(); verGlobal(); pintarCliente();
        $("r-nombre").focus();
    }

    /* ---------------------------------------------------- complemento de pago (Pagos) */
    async function cargarPendientes() {
        if (!F.empresa) return;
        var rfc = F.empresa.rfc, lista = [];
        try { lista = await json("/api/facturacion/pagos/pendientes?rfc=" + encodeURIComponent(rfc)); }
        catch (e) { /* sin lista */ }
        if (!sigueEn(rfc)) return;
        F.pendientes = lista;
        /* pase 50: las de otro sistema ya confirmadas siguen en la lista (arriba) hasta timbrar su recibo o quitarlas */
        F.pendientes = Object.keys(F.externas).map(function (u) { return F.externas[u]; }).concat(F.pendientes);
        $("n-pendientes").textContent = F.pendientes.length;
        $("n-pendientes").hidden = !F.pendientes.length;
        Object.keys(F.pgSel).forEach(function (u) { if (!F.pendientes.some(function (x) { return x.uuid === u; })) delete F.pgSel[u]; });
        if (!$("pg-fecha").value) $("pg-fecha").value = fechaLocal(new Date());
        $("pg-fecha").max = fechaLocal(new Date());
        pintarPendientes();
        // 8-dic-2026: si la búsqueda de «otro sistema» terminó antes que esta lista, la hecha aquí no traía «Marcarla en la lista»
        // (revisión de Fable) sin repintar si «Emitir complemento» está consultando al SAT o la tarjeta enseña un error: se borraría
        if (F.extRes && F.extRes.resultados.some(function (t) { return t.en_fiscontable; }) &&
            !$("ext-res").querySelector("[data-ext-emitir]:disabled, [data-ext-error]:not([hidden])")) pintarExternas();
    }

    function receptorSel() {
        var u = Object.keys(F.pgSel)[0], x = F.pendientes.filter(function (p) { return p.uuid === u; })[0];
        return x ? x.receptor.rfc : null;
    }

    function equivalencia(x) {
        var mp = $("pg-moneda").value, tc = num($("pg-tc").value);
        if (x.moneda === mp) return 1;
        if (x.moneda === "USD" && mp === "MXN") return tc ? 1 / tc : 0;
        if (x.moneda === "MXN" && mp === "USD") return tc || 0;
        return 0;
    }

    function pintarPendientes() {
        $("pg-monto-nota").hidden = true;               // era del abono de antes
        var q = $("pg-buscar").value.trim().toLowerCase(), rsel = receptorSel();
        var filas = F.pendientes.filter(function (x) {
            return !q || [x.receptor.nombre, x.receptor.rfc, x.serie_folio].join(" ").toLowerCase().indexOf(q) !== -1;
        });
        $("pg-lista").innerHTML = filas.length ? filas.map(function (x) {
            var sel = F.pgSel[x.uuid] != null, otro = rsel && rsel !== x.receptor.rfc;
            return '<div class="fa-pg' + (sel ? " fa-pg--sel" : "") + '" data-uuid="' + esc(x.uuid) + '"' + (otro ? ' style="opacity:.45"' : "") + ">" +
                '<input type="checkbox" data-pg-sel' + (sel ? " checked" : "") + (otro ? ' disabled title="Un recibo de pago es de un solo receptor"' : "") + ">" +
                '<div class="fa-item__txt"><b>' + esc(x.serie_folio + " · " + x.receptor.nombre) + "</b>" +
                (x.externa ? ' <span class="fa-chip fa-chip--gris">De otro sistema</span>' + (x.pruebas ? ' <span class="fa-chip fa-chip--prueba">Prueba: sin valor fiscal</span>' : "") +
                    ' <button type="button" class="fa-link fa-link--gris" data-ext-quitar title="Quitarla de la lista">Quitar</button>' : "") + "<small>" +
                esc(fechaCorta(x.fecha) + " · total " + dinero(x.total) + (x.moneda === "USD" ? " USD" : "") + (x.notas_texto ? " · " + x.notas_texto + " " + dinero(x.notas_importe) : "") +
                    (x.pagado ? " · pagado " + dinero(x.pagado) : "") + " · parcialidad " + x.parcialidad) + "</small>" +
                ((x.avisos || []).concat(x.aviso ? [x.aviso] : []).map(function (a) { return '<small class="fa-ext__aviso-linea">' + esc(a) + "</small>"; }).join("")) +
                "</div>" +
                '<div class="fa-pg__abono"><small>Saldo ' + dinero(x.saldo) + ' · te pagan</small><input data-pg-monto aria-label="Cuánto te pagan de la ' + esc(x.serie_folio) + '" inputmode="decimal" value="' + esc(sel ? F.pgSel[x.uuid] : "") + '" placeholder="' + esc(x.saldo.toFixed(2)) + '"' + (sel ? "" : " disabled") + "></div></div>";
        }).join("") : '<p class="fa-vacio-chico">' + (F.pendientes.length ? "Nada coincide." : "No hay facturas PPD pendientes de pago. Las facturas a crédito se timbran con método PPD y forma 99.") + "</p>";
        resumenPago();
    }

    function resumenPago() {
        var mp = $("pg-moneda").value, total = 0, n = 0, faltaEq = false, lineas = [];
        $("pg-caja-tc").hidden = mp === "MXN" && !Object.keys(F.pgSel).some(function (u) { var x = F.pendientes.filter(function (p) { return p.uuid === u; })[0]; return x && x.moneda !== "MXN"; });
        Object.keys(F.pgSel).forEach(function (u) {
            var x = F.pendientes.filter(function (p) { return p.uuid === u; })[0]; if (!x) return;
            var abono = num(F.pgSel[u] === "" ? x.saldo : F.pgSel[u]), eq = equivalencia(x);
            if (!eq) faltaEq = true; else total += abono / eq;
            n++; lineas.push(esc(x.serie_folio) + ": " + dinero(abono) + (x.moneda !== mp ? " " + x.moneda : ""));
        });
        // el recibo sale por el depósito si se escribió: que se vea antes de timbrar (y si no alcanza, también)
        var dep = num($("pg-monto").value), sobra = r2(dep - r2(total)), va = dep > 0 && !faltaEq ? dep : r2(total);
        $("pg-resumen").innerHTML = n ? lineas.join("<br>") + '<br><b style="font-size:17px;color:rgb(var(--g-900))">Pago: ' + dinero(va) + " " + mp + "</b>" +
            (dep > 0 && !faltaEq && sobra > 0 ? "<br>" + dinero(sobra) + " " + mp + " quedan sin aplicar a facturas." : "") +
            (dep > 0 && !faltaEq && sobra < 0 ? '<br><span style="color:rgb(var(--er-600))">Es menos que lo aplicado (' + dinero(r2(total)) + "): escribe en cada factura lo que te pagaron de ella.</span>" : "") +
            (faltaEq ? '<br><span style="color:rgb(var(--er-600))">Escribe el tipo de cambio del día del pago.</span>' : "") : "Marca al menos una factura.";
        $("btn-pg-timbrar").disabled = $("btn-pg-vista").disabled = !n || faltaEq;
        $("pg-folio").textContent = F.emisor ? "Será el recibo " + (F.emisor.serie_p || "P") + "-" + (F.emisor.folio_p || 1) + "." : "";
    }

    /* 30-dic-2026 (el dueño: «si pongo otra cantidad abajo ya no me deja, ¿cuál debo llenar?»): lo que se abona va en la factura; «Monto
       recibido» es el depósito, y solo hace falta si fue MAYOR que lo aplicado. Con una sola factura no hay duda: lo que se escribe abajo
       es lo que se le abona. Solo toca el abono vacío o el que puso esta función (F.pgAuto), nunca el que escribió la persona. En la
       misma moneda el depósito se vacía (ya está en la factura); si la factura es en dólares y el pago en pesos se queda, para volver a
       calcular con otro tipo de cambio, y el abono se redondea hacia abajo: el recibo sale por lo depositado, al centavo. */
    function montoALaFactura() {
        var us = Object.keys(F.pgSel), m = num($("pg-monto").value), nota = $("pg-monto-nota");
        if (us.length !== 1 || !(m > 0)) {
            nota.hidden = true;
            // se borró el depósito de un pago en otra moneda: el abono que se calculó de él también se va (vuelve a ser el saldo)
            if (us.length === 1 && !$("pg-monto").value.trim() && F.pgAuto && F.pgAuto.otra && F.pgAuto.uuid === us[0] && F.pgAuto.valor === F.pgSel[us[0]]) {
                F.pgSel[us[0]] = ""; F.pgAuto = null;
                document.querySelectorAll("#pg-lista [data-uuid]").forEach(function (d) { if (d.dataset.uuid === us[0]) d.querySelector("[data-pg-monto]").value = ""; });
                resumenPago();
            }
            return;
        }
        var u = us[0], x = F.pendientes.filter(function (p) { return p.uuid === u; })[0], eq = x && equivalencia(x);
        if (!eq || (F.pgSel[u] !== "" && !(F.pgAuto && F.pgAuto.uuid === u && F.pgAuto.valor === F.pgSel[u]))) return;
        var misma = eq === 1, abono = misma ? r2(m) : Math.floor(m * eq * 100 + 1e-6) / 100, entero = abono >= x.saldo;
        F.pgSel[u] = entero ? "" : abono.toFixed(2);
        F.pgAuto = entero ? null : { uuid: u, valor: F.pgSel[u], otra: !misma };
        if (misma && abono <= x.saldo) $("pg-monto").value = "";
        var fila = Array.prototype.filter.call(document.querySelectorAll("#pg-lista [data-uuid]"), function (d) { return d.dataset.uuid === u; })[0];
        if (fila) fila.querySelector("[data-pg-monto]").value = F.pgSel[u];          // sin repintar la lista: quien pica ahí justo después no pierde el cursor
        resumenPago();
        nota.hidden = true;
        if (entero) return;
        nota.textContent = "Es un pago parcial: se abonan " + dinero(abono) + (x.moneda === "USD" ? " USD" : "") + " a la " + x.serie_folio + " y queda debiendo " + dinero(r2(x.saldo - abono)) + (x.moneda === "USD" ? " USD" : "") + ".";
        nota.hidden = false;
    }

    /* 30-dic-2026 (el dueño: «se pagó el 28, pero la factura se hizo ayer; sí se da»): un pago de antes de su factura ya no se prohíbe
       (factura-8), se pregunta, porque casi siempre es un día mal puesto. true = seguir (y el pago lleva su confirmación). La respuesta
       vale para esa fecha y esas facturas: no se vuelve a preguntar entre la vista previa y el timbrado. */
    async function pagoAntesConfirmado(cap) {
        var dia = String(cap.fecha || "").slice(0, 10), corta = function (d) { return d.slice(8, 10) + "/" + d.slice(5, 7) + "/" + d.slice(0, 4); };
        var antes = dia ? cap.doctos.map(function (d) { return F.pendientes.filter(function (p) { return p.uuid === d.uuid; })[0]; })
            .filter(function (x) { return x && String(x.fecha || "").slice(0, 10) > dia; }) : [];
        if (!antes.length) return true;
        var clave = dia + "|" + antes.map(function (x) { return x.uuid; }).sort().join(",");
        if (F.pgAntes !== clave) {
            var si = await Fiscontable.confirmar({ titulo: "¿El pago fue antes que la factura?",
                texto: "Pusiste que se recibió el " + corta(dia) + " y " + (antes.length === 1 ? "la factura " + antes[0].serie_folio + " es del " + corta(String(antes[0].fecha).slice(0, 10))
                    : antes.length + " de las facturas son de después (" + antes.slice(0, 3).map(function (x) { return x.serie_folio; }).join(", ") + (antes.length > 3 ? "…" : "") + ")") +
                    ". Si así fue, continúa; si no, corrige la fecha del pago.", si: "Sí, se pagó antes" });
            if (!si) return false;
            F.pgAntes = clave;
        }
        cap.confirmo_pago_antes = true;
        return true;
    }

    /* Si el pago o alguna factura es en dólares, trae el FIX de Banxico del día del pago (se puede cambiar) */
    function tcDelPago() {
        var mp = $("pg-moneda").value;
        var hace = mp !== "MXN" || Object.keys(F.pgSel).some(function (u) { var x = F.pendientes.filter(function (p) { return p.uuid === u; })[0]; return x && x.moneda !== mp; });
        if (!hace) { $("pg-tc-nota").hidden = true; return; }
        if ($("pg-tc").value) return;
        /* 30-dic-2026 (el dueño: «sale un TC diferente»): al teclear «28» la fecha pasa por el día 2 y se piden los dos; si el del día 2
           llegaba primero, ese se quedaba. Solo cuenta la respuesta de lo último que se pidió, y abajo dice de qué día es. */
        var turno = F.pgTurnoTc = (F.pgTurnoTc || 0) + 1, dia = ($("pg-fecha").value || hoyLocal()).slice(0, 10);
        var nota = function (t) { $("pg-tc-nota").textContent = t; $("pg-tc-nota").hidden = !t; };
        nota("");
        json("/api/facturacion/tipo-cambio?fecha=" + dia).then(function (r) {
            if (turno !== F.pgTurnoTc || $("pg-tc").value) return;
            if (r.valor) $("pg-tc").value = r.valor;
            montoALaFactura();
            nota(r.valor ? "Tipo de cambio para el pago del " + fechaCorta(dia + "T12:00:00") + ": FIX de Banxico del " + fechaCorta(r.fecha + "T12:00:00") + ", el publicado en el DOF que le toca. Puedes cambiarlo."
                : r.motivo || "No hay tipo de cambio para esa fecha: escríbelo.");
            resumenPago();
        }).catch(function () { if (turno === F.pgTurnoTc && !$("pg-tc").value) nota("No se pudo traer el tipo de cambio: escríbelo."); });
    }

    function pagoCaptura() {
        return { clave_envio: F.pgClave || (F.pgClave = nuevaClave()), fecha: $("pg-fecha").value, forma_pago: $("pg-forma").value,
                 moneda: $("pg-moneda").value, tipo_cambio: $("pg-tc").value.trim() || null, num_operacion: $("pg-operacion").value.trim() || null,
                 monto: $("pg-monto").value.trim() || null,
                 doctos: Object.keys(F.pgSel).map(function (u) {
                     var x = F.pendientes.filter(function (p) { return p.uuid === u; })[0];
                     return { uuid: u, pagado: F.pgSel[u] === "" ? x.saldo : F.pgSel[u], equivalencia: equivalencia(x) };
                 }),
                 externas: externasDelPago(Object.keys(F.pgSel).map(function (u) { return { uuid: u }; })) };
    }

    async function prepararPago() {
        if (faltaManifiesto()) return;
        var err = $("pg-error"); err.hidden = true; err.classList.remove("fa-error--revisando");
        var cambios = F.cambiosEmpresa;
        try {
            montoALaFactura();
            var cap = pagoCaptura();
            if (!(await pagoAntesConfirmado(cap)) || F.cambiosEmpresa !== cambios) return;
            var r = await enviar("/api/facturacion/pagos/revisar", "POST", { rfc: F.emisor.rfc, pago: cap });
            if (F.cambiosEmpresa !== cambios) return;           // cambió de empresa mientras se revisaba (revisión 23-nov)
            F.pendientePago = cap; F.confirmando = "pago";
            $("conf-titulo").textContent = "¿Timbrar el recibo de pago?";
            $("conf-resumen").innerHTML = '<dl class="fa-resumen"><dt>Folio</dt><dd>' + esc(r.serie + "-" + r.folio) + ' <small class="fa-nota">(el folio final se asigna al timbrar)</small></dd><dt>Receptor</dt><dd>' + esc(r.receptor_nombre + " · " + r.receptor_rfc) +
                "</dd><dt>Fecha del pago</dt><dd>" + esc(cap.fecha.replace("T", " ")) + "</dd><dt>Pago</dt><dd>" + dinero(r.monto) + " " + esc(r.moneda) + "</dd>" +
                r.doctos.map(function (d) { var x = F.pendientes.filter(function (p) { return p.uuid === d.uuid; })[0]; return "<dt>" + esc(x ? x.serie_folio : d.uuid.slice(0, 8)) + (x && x.externa ? ' <small class="fa-nota">de otro sistema</small>' : "") + "</dt><dd>parcialidad " + d.parcialidad + " · debía " + dinero(d.saldo_anterior) + (x && x.notas_texto ? " (ya " + esc(x.notas_texto) + ")" : "") + " · paga " + dinero(d.pagado) + " · queda " + dinero(d.saldo_insoluto) + "</dd>" +
                    (d.impuestos || []).map(function (i) { return '<dt class="fa-resumen__imp">' + esc(i.tipo + " " + i.impuesto + " " + i.tasa) + "</dt><dd>base " + dinero(i.base) + (i.importe == null ? "" : " · " + (i.tipo === "Retención" ? "−" : "") + dinero(i.importe)) + "</dd>"; }).join(""); }).join("") + "</dl>" +
                (r.doctos.some(function (d) { return (d.impuestos || []).length; }) ? '<p class="fa-resumen__nota">Impuestos en proporción a lo pagado: la base de cada impuesto de la factura × (pagado ÷ total), y el importe = esa base × la tasa.</p>' : "");
            $("conf-nota").textContent = F.cfg.produccion ? "Se manda al SAT y gasta 1 timbre de la empresa." : "Modo de pruebas: no gasta timbres ni tiene validez fiscal.";
            $("conf-loc").hidden = true;          // «Guardar para la próxima» (impuestos locales) es solo de la factura
            $("dlg-confirmar").showModal();
        } catch (e) { if (F.cambiosEmpresa === cambios) { err.textContent = e.message; err.hidden = false; } }
    }

    /* 20-nov-2026 (el dueño, tras timbrar el P-1): el recibo de pago como quedaría, igual que «Vista previa PDF» de la factura:
       las mismas revisiones que al timbrar, sin timbrar ni gastar timbre, con la marca «Vista previa · sin validez fiscal». */
    async function vistaPreviaPago() {
        var err = $("pg-error"), b = $("btn-pg-vista"); err.classList.remove("fa-error--revisando");
        if (b.disabled) return;
        err.hidden = true;
        try {
            montoALaFactura();
            var cap = pagoCaptura(), rfc = F.emisor.rfc;
            if (!(await pagoAntesConfirmado(cap)) || !F.emisor || F.emisor.rfc !== rfc) return;
            b.disabled = true; b.textContent = "Revisando…";
            var resp = await api("/api/facturacion/pagos/vista-previa", { method: "POST", headers: { "Content-Type": "application/json" },
                                                                          body: JSON.stringify({ rfc: rfc, pago: cap }) });
            var m = /filename="?([^";]+)"?/i.exec(resp.headers.get("Content-Disposition") || "");
            Fiscontable.verPdf(await resp.blob(), { titulo: "Vista previa · sin validez fiscal", nombre: m ? m[1] : "Vista_previa_recibo.pdf" });
        } catch (e) { err.textContent = e.message; err.hidden = false; }
        b.textContent = "Vista previa PDF"; resumenPago();
    }

    async function timbrarPago() {
        var b = $("btn-confirmar");
        if (b.disabled) return;
        b.disabled = true; b.textContent = "Timbrando…";
        var lento = setTimeout(function () { b.textContent = "Timbrando… el SAT está tardando"; }, 15000);   // como en la factura (revisión 24-nov)
        try {
            var r;
            try { r = await enviar("/api/facturacion/pagos/timbrar", "POST", { rfc: F.emisor.rfc, pago: F.pendientePago }); }
            catch (e0) {                                             // (etapa 6) el primer recibo de una empresa con una a medias al corte
                if (!pideCorte(e0)) throw e0;
                if (!(await Fiscontable.preguntar(e0.message))) throw new Error(NO_CONFIRMO_CORTE);
                F.pendientePago.confirmo_corte = true;
                r = await enviar("/api/facturacion/pagos/timbrar", "POST", { rfc: F.emisor.rfc, pago: F.pendientePago });
            }
            $("dlg-confirmar").close();
            (F.pendientePago.externas || []).forEach(function (x) { delete F.externas[x.uuid]; });
            if ((F.pendientePago.externas || []).length) { F.extRes = null; $("ext-res").hidden = true; }
            F.ultimo = r; F.pgSel = {}; F.pgClave = null; F.pgAntes = null; F.pgAuto = null; F.confirmando = null;
            F.emisor.folio_p = parseInt(r.folio, 10) + 1;
            if (F.cfg.produccion) F.emisor.timbres = Math.max((F.emisor.timbres || 0) - 1, 0);
            pintarEmisor();
            ["pg-operacion", "pg-monto"].forEach(function (id) { $(id).value = ""; });
            $("listo-titulo").textContent = "Recibo de pago " + r.serie + "-" + r.folio + " timbrado";
            $("listo-texto").textContent = "Pago " + dinero(r.total) + (r.pruebas ? " · modo de pruebas (sin validez fiscal)" : "");
            $("listo-uuid").textContent = r.uuid;
            $("dlg-listo").showModal();
            await cargarEmitidas();
            cargarPendientes();
        } catch (e) {
            if (!pidioManifiesto(e)) {                               // 24-nov-2026: 428 → la ventana del manifiesto, como en la factura
                $("dlg-confirmar").close();
                var incierto = sinConfirmar(e) || sinRespuesta(e);         // factura-6: sin respuesta pudo timbrarse
                $("pg-error").classList.toggle("fa-error--revisando", incierto);
                $("pg-error").textContent = sinRespuesta(e) ? MSJ_SIN_RESPUESTA_PAGO : e.message; $("pg-error").hidden = false;
                if (incierto) { cargarEmitidas(); cargarPendientes(); }
            }
        }
        clearTimeout(lento);
        F.confirmando = null;
        b.disabled = false; b.textContent = "Timbrar";
    }

    /* ---------------------------------------------------- complemento de una factura hecha en otro sistema (pase 50) */
    /* 7-dic-2026 (el dueño): la factura PPD timbrada fuera de Fiscontable (portal del SAT u otro sistema) que ya está en los XML
       emitidos. Se busca (folio, folio fiscal o cliente, con mes opcional; nada sale antes de buscar), «Emitir complemento»
       consulta al SAT en ese momento (solo sigue si está vigente) y en la ventana se confirma el saldo (solo hacia abajo), la
       parcialidad (solo hacia arriba) y los datos del cliente. «Aceptar» la pone en la lista de arriba, marcada «De otro
       sistema», y el recibo se timbra como siempre. El servidor vuelve a revisar todo al revisar y al timbrar. */
    function diaMes(iso) { var s = String(iso || ""); return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(8, 10) + "/" + s.slice(5, 7) : s; }
    function dineroM(v, moneda) { return dinero(v) + (moneda && moneda !== "MXN" ? " " + moneda : ""); }
    function textoAlDia(hasta) {
        return hasta ? "XML emitidos al día hasta el " + diaMes(hasta) + "." : "Todavía no hay descargas de XML emitidos de esta empresa.";
    }
    function limpiarExternas() {
        F.externas = {}; F.extRes = null; F.extElegida = null; F.extPrep = null;
        if ($("ext-res")) { $("ext-res").hidden = true; $("ext-res").innerHTML = ""; }
        if ($("ext-prueba")) $("ext-prueba").hidden = !!(F.cfg && F.cfg.produccion);
    }
    async function buscarExternas(ev) {
        if (ev) ev.preventDefault();
        if (!F.empresa) return;
        var q = $("ext-q").value.trim(), mes = $("ext-mes").value, caja = $("ext-res"), b = $("ext-buscar"), cambios = F.cambiosEmpresa;
        caja.hidden = false;
        if (q.length < 2 && !mes) { caja.innerHTML = '<p class="fa-error fa-error--linea">Escribe el folio, el folio fiscal o el cliente (o elige el mes).</p>'; return; }
        b.disabled = true; caja.innerHTML = '<p class="fa-nota">Buscando…</p>';
        try {
            var r = await json("/api/facturacion/pagos/externas?rfc=" + encodeURIComponent(F.empresa.rfc) + "&q=" + encodeURIComponent(q) + "&mes=" + encodeURIComponent(mes));
            if (F.cambiosEmpresa !== cambios) return;
            F.extRes = r; F.extElegida = r.resultados.length === 1 ? r.resultados[0].uuid : null;
            pintarExternas();
        } catch (e) { if (F.cambiosEmpresa === cambios) caja.innerHTML = '<p class="fa-error fa-error--linea">' + esc(e.message) + "</p>"; }
        finally { b.disabled = false; }
    }
    function pintarExternas() {
        var r = F.extRes, caja = $("ext-res"); if (!r) return;
        caja.hidden = false;
        if (!r.resultados.length) {
            caja.innerHTML = '<p class="fa-nota">Ninguna factura emitida de esta empresa coincide. ' + esc(textoAlDia(r.al_dia)) +
                " Si se timbró hace poco, actualiza los XML desde Descarga masiva o súbela en Administración de XML.</p>";
            return;
        }
        var x = F.extElegida && r.resultados.filter(function (t) { return t.uuid === F.extElegida; })[0];
        if (x) { caja.innerHTML = (r.resultados.length > 1 ? '<button type="button" class="fa-link" data-ext-volver>← Las ' + r.resultados.length + " que coinciden</button>" : "") + tarjetaExterna(x); return; }
        caja.innerHTML = '<p class="fa-nota">' + (r.mas ? "Coinciden " + r.total + "; salen las 20 más recientes. Escribe más para afinar." : "Coinciden " + r.resultados.length + ": elige una.") + "</p>" +
            r.resultados.map(function (t) {
                return '<button type="button" class="fa-ext__fila" data-ext-elegir="' + esc(t.uuid) + '"><b>' + esc(t.serie_folio) + "</b>" +
                    '<span class="fa-ext__cli">' + esc(t.receptor.nombre || t.receptor.rfc || "") + "</span>" +
                    "<span>" + esc(dineroM(t.total, t.moneda)) + "</span>" +
                    "<small>" + esc(fechaCorta(t.fecha) + " · " + (t.metodo || "") + (t.estado_sat === "Cancelado" ? " · cancelada" : "")) + "</small></button>";
            }).join("");
    }
    function chipSat(t) {
        var e = t.estado_sat || "Sin validar";
        return '<span class="fa-chip ' + (e === "Vigente" ? "fa-chip--ok" : e === "Cancelado" ? "fa-chip--mal" : "fa-chip--gris") + '" title="Estado en el SAT (lo último que se consultó)">' + esc(e === "Cancelado" ? "Cancelada" : e) + "</span>";
    }
    function tarjetaExterna(t) {
        var prueba = !(F.cfg && F.cfg.produccion), accion;
        if (t.puede && F.externas[t.uuid]) accion = '<span class="fa-ext__aviso">Ya está en la lista de arriba, marcada «De otro sistema».</span>';
        else if (t.puede && F.soloLectura) accion = '<span class="fa-ext__aviso">Vista de solo lectura: aquí no se emite el complemento.</span>';
        else if (t.puede) accion = '<span class="fa-ext__aviso fa-ext__solo-respaldo">En este momento no se emiten complementos.</span>' +
            '<button type="button" class="fa-btn fa-btn--principal fa-btn--chico fa-ext__emitir" data-ext-emitir="' + esc(t.uuid) + '">Emitir complemento</button>';
        else if (t.en_fiscontable && F.pendientes.some(function (p) { return String(p.uuid).toUpperCase() === t.uuid; }))
            accion = '<span class="fa-ext__aviso">' + esc(t.motivo) + '</span><button type="button" class="fa-btn fa-btn--suave fa-btn--chico" data-ext-marcar="' + esc(t.uuid) + '">Marcarla en la lista</button>';
        else accion = '<span class="fa-ext__aviso">' + esc(t.motivo || "") + "</span>";
        var cifras = t.saldo == null ? "" : '<dl class="fa-resumen fa-resumen--dos"><dt>Pagado en complementos</dt><dd>' + esc(dineroM(t.pagado, t.moneda) + " (" + (t.reps || 0) + ")") + "</dd>" +
            "<dt>Notas</dt><dd>" + esc(dineroM(t.notas_importe, t.moneda)) + (t.notas_texto ? ' <small class="fa-nota">' + esc(t.notas_texto.replace(/^menos /, "")) + "</small>" : "") + "</dd>" +
            "<dt>Saldo</dt><dd><b>" + esc(dineroM(t.saldo, t.moneda)) + "</b>" + (t.puede ? " · parcialidad " + t.parcialidad : "") + "</dd></dl>";
        return '<div class="fa-ext__tarjeta" data-ext-tarjeta="' + esc(t.uuid) + '"><div class="fa-ext__tit"><b>' + esc(t.serie_folio) + "</b>" +
            '<span class="fa-chip fa-chip--gris">' + esc(t.metodo || "—") + "</span>" + chipSat(t) + (t.version === "3.3" ? '<span class="fa-chip fa-chip--gris">CFDI 3.3</span>' : "") +
            (prueba && t.puede ? '<span class="fa-chip fa-chip--prueba">Prueba: sin valor fiscal</span>' : "") + "</div>" +
            '<div class="fa-ext__datos"><span>' + esc(fechaCorta(t.fecha)) + "</span><span>" + esc((t.receptor.nombre || "") + " · " + (t.receptor.rfc || "")) + "</span>" +
            "<span>Total " + esc(dineroM(t.total, t.moneda)) + "</span></div>" + cifras +
            (t.avisos || []).map(function (a) { return '<p class="fa-ext__aviso-linea">' + esc(a) + "</p>"; }).join("") +
            '<div class="fa-ext__pie">' + accion + '</div><p class="fa-error fa-error--linea" data-ext-error hidden></p></div>';
    }
    async function emitirExterna(uuid, b) {
        var tarjeta = b.closest("[data-ext-tarjeta]"), err = tarjeta.querySelector("[data-ext-error]"), cambios = F.cambiosEmpresa;
        err.hidden = true; b.disabled = true; b.textContent = "Consultando el SAT…";
        try {
            var p = await enviar("/api/facturacion/pagos/externas/preparar", "POST", { rfc: F.empresa.rfc, uuid: uuid });
            if (F.cambiosEmpresa !== cambios) return;
            abrirExterna(p);
        } catch (e) {
            if (F.cambiosEmpresa !== cambios) return;
            err.textContent = e.message; err.hidden = false;
            var t = F.extRes && F.extRes.resultados.filter(function (x) { return x.uuid === uuid; })[0];
            if (e.status === 409 && t) {               // cancelada, en proceso o ya pagada: sin botón (si vuelve a pintarse, con el motivo)
                t.puede = false; t.motivo = e.message;
                if (/está cancelada/.test(e.message)) t.estado_sat = "Cancelado";
                b.remove();
                return;
            }
        } finally { if (b.isConnected) { b.disabled = false; b.textContent = "Emitir complemento"; } }
    }
    function abrirExterna(p) {
        F.extPrep = p;
        var rec = p.receptor || {};
        $("ext-d-titulo").textContent = "Complemento de la factura " + p.serie_folio;
        $("ext-d-sub").textContent = "De otro sistema · " + (rec.nombre || "") + " · " + (rec.rfc || "") + " · total " + dineroM(p.total, p.moneda);
        var canc = p.recibos_cancelados || [];
        $("ext-d-sat").textContent = "El SAT la da por vigente (consultado hace un momento)." + (canc.length ? " Ojo: el SAT dice que " +
            (canc.length === 1 ? "el recibo " + canc[0] + " está cancelado" : "los recibos " + canc.join(", ") + " están cancelados") + ": ya no cuenta" + (canc.length === 1 ? "" : "n") + " en el saldo." : "");
        $("ext-d-cifras").innerHTML = "<dt>Pagado en complementos</dt><dd>" + esc(dineroM(p.pagado, p.moneda) + " (" + (p.reps || 0) + ")") + "</dd>" +
            "<dt>Notas</dt><dd>" + esc(dineroM(p.notas_importe, p.moneda)) + "</dd>";
        $("ext-d-saldo").value = Number(p.calculado.saldo).toFixed(2);
        $("ext-d-saldo-nota").textContent = "Calculado: " + dineroM(p.calculado.saldo, p.moneda) + ". Puedes bajarlo, no subirlo.";
        $("ext-d-parc").value = p.calculado.parcialidad; $("ext-d-parc").min = p.calculado.parcialidad;
        $("ext-d-parc-nota").textContent = "Calculada: " + p.calculado.parcialidad + ". Puedes subirla, no bajarla.";
        $("ext-d-nombre").value = rec.nombre || "";
        $("ext-d-cp").value = rec.cp || "";
        $("ext-d-regimen").innerHTML = opciones(F.cfg.catalogos.regimenes, rec.regimen || "", true, "Elige…");
        $("ext-d-avisos").innerHTML = (p.avisos || []).map(function (a) { return '<p class="fa-ext__aviso-linea">' + esc(a) + "</p>"; }).join("");
        $("ext-d-avisos").hidden = !(p.avisos || []).length;
        $("ext-d-receptor-nota").textContent = p.version === "3.3" ? "La factura es CFDI 3.3 y no trae el C.P. ni el régimen del cliente: escríbelos como están en su constancia." :
            p.receptor_de === "clientes" ? "Datos del cliente guardado en Facturar; revísalos." : "Datos del cliente como vienen en la factura; revísalos.";
        $("ext-d-aldia").textContent = textoAlDia(p.al_dia);
        $("ext-d-actualizar").disabled = false; $("ext-d-actualizado").hidden = true;
        $("ext-d-prueba").hidden = !p.pruebas;
        $("ext-d-error").hidden = true;
        $("dlg-externa").showModal();
        $("ext-d-saldo").focus();
    }
    function aceptarExterna() {
        var p = F.extPrep, err = $("ext-d-error"); if (!p) return;
        var saldo = r2(num($("ext-d-saldo").value)), parc = Number($("ext-d-parc").value), cp = $("ext-d-cp").value.trim(),
            regimen = $("ext-d-regimen").value, nombre = $("ext-d-nombre").value.trim().replace(/\s+/g, " ").toUpperCase(), malo = "";
        if (!(saldo > 0)) malo = "Escribe el saldo anterior.";
        else if (saldo > Number(p.calculado.saldo)) malo = "El saldo anterior no puede ser mayor que el calculado (" + dineroM(p.calculado.saldo, p.moneda) + ").";
        else if (!(parc >= p.calculado.parcialidad) || Math.floor(parc) !== parc || parc > 999) malo = "La parcialidad no puede ser menor que la calculada (" + p.calculado.parcialidad + ").";
        else if (!nombre) malo = "Escribe el nombre del cliente como está en su constancia.";
        else if (!/^\d{5}$/.test(cp)) malo = "Escribe el código postal del cliente (5 dígitos).";
        else if (!regimen) malo = "Elige el régimen fiscal del cliente.";
        if (malo) { err.textContent = malo; err.hidden = false; return; }
        var x = Object.assign({}, p, { saldo: saldo, parcialidad: parc, externa: true, receptor: Object.assign({}, p.receptor, { nombre: nombre, cp: cp, regimen: regimen }) });
        F.externas[x.uuid] = x;
        var otro = receptorSel();
        if (otro && otro !== x.receptor.rfc) F.pgSel = {};       // un recibo es de un solo cliente
        F.pendientes = [x].concat(F.pendientes.filter(function (y) { return String(y.uuid).toUpperCase() !== x.uuid; }));
        F.pgSel[x.uuid] = "";
        $("dlg-externa").close();
        pintarPendientes(); tcDelPago(); pintarExternas();
        aviso("La factura " + x.serie_folio + " quedó en la lista, marcada «De otro sistema». Escribe los datos del pago y timbra el recibo.", "ok");
        $("pg-lista").scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
    async function actualizarXmlExterna() {
        var b = $("ext-d-actualizar"), nota = $("ext-d-actualizado");
        b.disabled = true; nota.hidden = true;
        try {
            var r = await enviar("/api/descarga-xml/automatica/" + encodeURIComponent(F.empresa.rfc) + "/ahora", "POST", {});
            nota.textContent = "Se pidió la descarga de los XML de esta empresa (del " + diaMes(r.desde) + " al " + diaMes(r.hasta) + "). Cuando termine (unos minutos), vuelve a buscar la factura para ver su saldo al día.";
        } catch (e) { nota.textContent = e.message; b.disabled = false; }
        nota.hidden = false;
    }
    function externasDelPago(doctos) {
        return doctos.filter(function (d) { return F.externas[d.uuid]; }).map(function (d) {
            var x = F.externas[d.uuid];
            return { uuid: d.uuid, saldo_anterior: x.saldo, parcialidad: x.parcialidad, receptor: { nombre: x.receptor.nombre, cp: x.receptor.cp, regimen: x.receptor.regimen } };
        });
    }

    /* ---------------------------------------------------- correo y WhatsApp */
    var PROVEEDORES = { gmail: ["smtp.gmail.com", 587, "(en Gmail: «contraseña de aplicación», no la normal)"], outlook: ["smtp.office365.com", 587, "(la de tu cuenta de Outlook)"],
                        zoho: ["smtp.zoho.com", 587, "(o una contraseña de aplicación de Zoho)"], otro: ["", 587, "(la que te dio tu proveedor de correo)"] };

    async function cargarCorreo() {
        try { F.correo = await json("/api/facturacion/correo"); } catch (e) { $("msj-correo").textContent = e.message; return; }
        var c = F.correo;
        ponerModoCorreo(c.modo);
        $("c-correo-sistema").textContent = c.sistema ? "Sale de " + c.sistema + " y te responden a ti" : "Todavía no está configurado en el servidor";
        document.querySelector('[data-modo-correo="fiscontable"]').disabled = !c.sistema;
        $("c-smtp-host").value = c.smtp_host; $("c-smtp-puerto").value = c.smtp_puerto; $("c-smtp-usuario").value = c.smtp_usuario;
        $("c-smtp-clave").value = ""; $("c-smtp-clave").placeholder = c.clave_guardada ? "Guardada (escribe otra para cambiarla)" : "••••••••";
        $("c-proveedor").value = /gmail/.test(c.smtp_host) ? "gmail" : /office365|outlook/.test(c.smtp_host) ? "outlook" : /zoho/.test(c.smtp_host) ? "zoho" : c.smtp_host ? "otro" : "gmail";
        if (!c.smtp_host) ponerProveedor();
        /* 22-nov-2026 (auditoría, factura-2): ya no se precarga la razón social de la empresa abierta. La configuración es
           una para toda la cuenta (en el despacho, para sus 50 empresas): vacío, cada factura sale con el nombre de su empresa. */
        $("c-correo-nombre").value = c.remitente_nombre || "";
        $("c-correo-todas").textContent = c.despacho ? "Vale para todas las empresas del despacho." : "Vale para todas tus empresas.";
        $("c-correo-responder").value = c.responder_a; $("c-correo-cc").value = c.cc;
        $("c-correo-asunto").value = c.asunto; $("c-correo-cuerpo").value = c.cuerpo;
        $("c-correo-pdf").checked = c.adjuntar_pdf; $("c-correo-xml").checked = c.adjuntar_xml; $("c-correo-enlace").checked = c.con_enlace; $("c-correo-auto").checked = c.al_timbrar;
        $("c-correo-vars").innerHTML = "Puedes usar: " + Object.keys(c.variables).map(function (k) { return "<b>{" + esc(k) + "}</b> " + esc(c.variables[k]); }).join(" · ");
        var listo = c.modo === "fiscontable" ? !!c.sistema : !!(c.smtp_host && c.smtp_usuario && c.clave_guardada);
        $("c-correo-estado").textContent = listo ? "Listo" : "Sin configurar";
        $("c-correo-estado").className = "fa-chip " + (listo ? "fa-chip--ok" : "fa-chip--gris");
    }

    function ponerModoCorreo(modo) {
        F.modoCorreo = modo;
        document.querySelectorAll("[data-modo-correo]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.modoCorreo === modo)); });
        $("c-smtp").hidden = modo !== "propio";
    }

    function ponerProveedor() {
        var p = PROVEEDORES[$("c-proveedor").value];
        if (p[0]) $("c-smtp-host").value = p[0];
        $("c-smtp-puerto").value = p[1];
        $("c-smtp-ayuda").textContent = p[2];
    }

    async function guardarCorreo() {
        $("msj-correo").textContent = "Guardando…";
        try {
            var puerto = parseInt($("c-smtp-puerto").value, 10) || 587;
            F.correo = await enviar("/api/facturacion/correo", "PUT", {
                modo: F.modoCorreo, smtp_host: $("c-smtp-host").value.trim(), smtp_puerto: puerto, smtp_usuario: $("c-smtp-usuario").value.trim(),
                smtp_clave: $("c-smtp-clave").value || null, smtp_seguridad: puerto === 465 ? "ssl" : "starttls",
                remitente: $("c-smtp-usuario").value.trim(), remitente_nombre: $("c-correo-nombre").value.trim(), responder_a: $("c-correo-responder").value.trim(),
                cc: $("c-correo-cc").value.trim(), asunto: $("c-correo-asunto").value.trim(), cuerpo: $("c-correo-cuerpo").value,
                adjuntar_pdf: $("c-correo-pdf").checked, adjuntar_xml: $("c-correo-xml").checked, con_enlace: $("c-correo-enlace").checked, al_timbrar: $("c-correo-auto").checked });
            await cargarCorreo();
            $("msj-correo").textContent = "✓ Guardado. Manda una prueba para confirmar.";
        } catch (e) { $("msj-correo").textContent = e.message; }
    }

    async function probarCorreo() {
        var para = $("c-correo-prueba").value.trim() || $("c-correo-responder").value.trim();
        if (!para) { $("msj-correo").textContent = "Escribe a qué correo mandar la prueba."; return; }
        $("msj-correo").textContent = "Mandando prueba…";
        try { await enviar("/api/facturacion/correo/probar", "POST", { para: para }); $("msj-correo").textContent = "✓ Se mandó a " + para + ". Revisa la bandeja (y spam)."; }
        catch (e) { $("msj-correo").textContent = e.message; }
    }

    /* 20-dic-2026 (el dueño): Configuración › «Logo y nombres» › «Nombres comerciales para correos» de la empresa abierta. Varios; el primero
       viene elegido en «Lo manda» y es el de los correos que salen solos al timbrar. Sin ninguno, sale la razón social. Se guarda
       al momento (PUT del emisor, con su permiso de siempre); mientras va la petición la caja queda inerte. Solo se repinta esta
       caja: repintar todo el emisor borraría lo que se esté escribiendo en otra pestaña de la configuración. */
    var NOMBRES_TOPE = 10;
    /* (revisión) un nombre de puros signos o en otro alfabeto quedaba en vacío y el segundo así salía «ya está en la lista»: esos se comparan tal cual */
    function planoNombre(t) { return String(t || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() || String(t || "").toLowerCase().trim(); }
    function pintarNombresCorreo() {
        var e = F.emisor;
        if (!e || !$("cn-lista")) return;
        if (F.cnRfc !== e.rfc) { F.cnRfc = e.rfc; $("cn-nuevo").value = ""; $("msj-cn").textContent = ""; }
        var lista = e.nombres_correo || [];
        $("cn-empresa").textContent = e.razon_social || e.alias;
        $("cn-lista").innerHTML = lista.length ? lista.map(function (n, i) {
            return "<div><b>" + esc(n) + "</b>" + (i === 0 ? "<small>Viene elegido al mandar</small>"
                : '<button type="button" class="fa-link" data-cn-primero="' + i + '" data-fc-cambia aria-label="Poner primero ' + esc(n) + '">Ponerlo primero</button>') +
                botonIcono("basura", 'data-cn-quitar="' + i + '" data-fc-cambia', "Quitar " + esc(n), "ui-icono-btn--peligro") + "</div>";
        }).join("") : '<div class="fa-cnom__vacio">Ninguno todavía: sus correos salen con ' + (e.razon_social === e.rfc ? "su RFC" : "la razón social de la empresa") + ".</div>";
        var lleno = lista.length >= NOMBRES_TOPE;
        $("cn-nuevo").disabled = lleno; $("btn-cn-agregar").disabled = lleno;
        $("cn-nuevo").placeholder = lleno ? "Ya tienes " + NOMBRES_TOPE + ": quita uno para agregar otro" : "Ej. el nombre de tu marca o sucursal";
    }
    async function guardarNombresCorreo(lista, hecho, renglon) {
        var rfc = F.emisor.rfc, caja = $("caja-cnom"), bien = false;
        caja.inert = true; $("msj-cn").textContent = "Guardando…";
        try {
            var nuevo = await enviar("/api/facturacion/emisores/" + encodeURIComponent(rfc), "PUT", { nombres_correo: lista });
            F.cfg.empresas = F.cfg.empresas.map(function (e) { return e.rfc === nuevo.rfc ? nuevo : e; });
            if (F.emisor && F.emisor.rfc === nuevo.rfc) F.emisor = nuevo;
            $("msj-cn").textContent = hecho; bien = true;
        } catch (err) { $("msj-cn").textContent = err.message; }
        caja.inert = false;
        pintarNombresCorreo();
        /* (revisión) al repintar la lista, el botón que se oprimió ya no existe y quien usa el teclado se quedaba sin lugar: el
           foco va a «Quitar» de ese renglón (o del último) y, sin renglones, a «Agregar». A un botón, no al campo: en el
           teléfono el campo abriría el teclado. */
        if (typeof renglon === "number") {
            var botones = $("cn-lista").querySelectorAll("[data-cn-quitar]");
            (botones[Math.min(renglon, botones.length - 1)] || $("btn-cn-agregar")).focus();
        }
        return bien;
    }
    async function agregarNombreCorreo() {
        if (!F.emisor || $("btn-cn-agregar").disabled) return;
        var nombre = $("cn-nuevo").value.replace(/\s+/g, " ").trim(), lista = (F.emisor.nombres_correo || []).slice();
        if (!nombre) { $("msj-cn").textContent = "Escribe el nombre que quieres que vea tu cliente."; $("cn-nuevo").focus(); return; }
        if (lista.some(function (n) { return planoNombre(n) === planoNombre(nombre); })) { $("msj-cn").textContent = "«" + nombre + "» ya está en la lista."; return; }
        if (await guardarNombresCorreo(lista.concat([nombre]), "✓ Agregado." + (lista.length ? "" : " Ya viene elegido al mandar."))) {
            $("cn-nuevo").value = ""; $("cn-nuevo").focus();
        }
    }
    function nombresCorreoClic(ev) {
        var b = ev.target.closest("[data-cn-quitar], [data-cn-primero]");
        if (!b || b.disabled || !F.emisor) return;
        var lista = (F.emisor.nombres_correo || []).slice();
        if (b.hasAttribute("data-cn-quitar")) {
            var quitado = lista.splice(parseInt(b.dataset.cnQuitar, 10), 1)[0];
            guardarNombresCorreo(lista, "✓ Se quitó «" + quitado + "»." + (lista.length ? "" : " Sus correos salen con la razón social."), parseInt(b.dataset.cnQuitar, 10));
        } else {
            var i = parseInt(b.dataset.cnPrimero, 10), uno = lista.splice(i, 1)[0];
            lista.unshift(uno);
            guardarNombresCorreo(lista, "✓ «" + uno + "» viene elegido al mandar.", 0);
        }
    }

    /* 20-dic-2026 (revisión de Fable): el mensaje de la ventana trae la frase de lo que viene palomeado (ya no la marca «(lo que va
       adjunto)»); al palomear otra cosa, la frase cambia aquí mismo. La misma regla que envios.frase_adjuntos en el servidor, que
       al mandar la vuelve a ajustar a lo que de verdad se palomeó. Si la persona ya la cambió a mano, no se toca. */
    function fraseAdjuntos(pdf, xml, zip, enlace) {
        var va = zip ? "Va adjunto un ZIP con el PDF y el XML." : pdf && xml ? "Van adjuntos el PDF y el XML." : pdf ? "Va adjunto el PDF." : xml ? "Va adjunto el XML." : "";
        if (enlace) va = (va ? va + " También puedes descargar el PDF y el XML aquí: " : "Puedes descargar el PDF y el XML aquí: ") + "(enlace de descarga)";
        return va;
    }
    function ajustarFraseCorreo() {
        var nueva = fraseAdjuntos($("co-pdf").checked, $("co-xml").checked, $("co-zip").checked, $("co-enlace").checked);
        var t = $("co-cuerpo"), i = F.coFrase ? t.value.indexOf(F.coFrase) : -1;
        if (i === -1 || !nueva) return;         // ya la cambió a mano, o nada palomeado (el servidor la quita al mandar)
        t.value = t.value.slice(0, i) + nueva + t.value.slice(i + F.coFrase.length);
        F.coFrase = nueva;
    }

    /* 21-dic-2026 (el dueño: «el asunto usa el nombre elegido»). «Lo manda» de las ventanas de envío (comprobantes y cotizaciones):
       el servidor manda los nombres y, en el mismo orden, el asunto de cada uno. Al elegir otro nombre el asunto cambia solo,
       salvo que la persona lo haya escrito a mano (entonces no se toca). */
    function llenarLoManda(idSel, idAsunto, b) {
        var sel = $(idSel), nombres = b.nombres || [];
        sel.textContent = "";
        nombres.forEach(function (n) { sel.appendChild(new Option(n, n)); });
        sel.value = b.nombre || nombres[0] || "";
        sel.disabled = nombres.length < 2;
        sel.title = nombres.length < 2 ? "Para tener de dónde elegir, agrega nombres comerciales en Configuración › Logo y nombres." : "";
        sel._asuntos = b.asuntos || [];
        $(idAsunto).value = sel._asuntos[sel.selectedIndex] || b.asunto || "";
        sel._asuntoPuesto = $(idAsunto).value;
        /* 25-dic-2026 (el dueño: «me sale te lo envía RFC»): si la empresa no tiene ningún nombre, se ofrece ponérselo aquí mismo */
        var caja = $(idSel.slice(0, 2) + "-solo-rfc");
        caja.hidden = !b.solo_rfc; caja.firstElementChild.textContent = "A esta empresa le falta su nombre: tu cliente verá el RFC.";
        caja.lastElementChild.style.visibility = "";
    }
    /* Configuración se abre encima de la ventana de mandar y al cerrarla solo se vuelve a leer con qué nombres puede salir: para quién,
       el mensaje y lo palomeado no se tocan; el asunto, solo si la persona no lo cambió. */
    function ponerNombre() {
        abrirConfig("logo");
        var todo = document.querySelector("#fc-config .fc-config__todo"); if (todo) todo.target = "_blank";      // no salirse de la página con el correo a medias
    }
    async function refrescarLoManda() {
        var cot = $("dlg-cot-correo").open, p = cot ? "cc" : "co", id = cot ? F.cotCorreo && F.cotCorreo.id : F.coId;
        if (!id || !(cot || $("dlg-correo").open)) return;
        var b; try { b = await json("/api/facturacion/" + (cot ? "cotizaciones/" : "comprobantes/") + id + "/correo"); } catch (e) { return; }
        if (!$(cot ? "dlg-cot-correo" : "dlg-correo").open || id !== (cot ? F.cotCorreo.id : F.coId)) return;
        var sel = $(p + "-nombre"), asunto = $(p + "-asunto"), caja = $(p + "-solo-rfc");
        var elegido = sel.disabled ? "" : sel.value, escrito = asunto.value === sel._asuntoPuesto ? null : asunto.value, faltaba = !caja.hidden;
        llenarLoManda(p + "-nombre", p + "-asunto", b);
        if (elegido && (b.nombres || []).indexOf(elegido) !== -1) { sel.value = elegido; asuntoDelNombre(p + "-nombre", p + "-asunto"); }
        if (escrito !== null) asunto.value = escrito;
        if (faltaba && !b.solo_rfc) {              // el renglón se queda (la ventana no cambia de tamaño) y lo confirma
            caja.hidden = false; caja.firstElementChild.textContent = "✓ Ahora sale como «" + sel.value + "»."; caja.lastElementChild.style.visibility = "hidden";
        }
    }
    function asuntoDelNombre(idSel, idAsunto) {
        var sel = $(idSel), asunto = $(idAsunto), nuevo = (sel._asuntos || [])[sel.selectedIndex];
        if (nuevo === undefined || asunto.value !== sel._asuntoPuesto) return;      // lo escribió a mano: no se pisa
        asunto.value = nuevo; sel._asuntoPuesto = nuevo;
    }

    async function abrirCorreo(id) {
        var x = F.emitidas.filter(function (e) { return e.id === id; })[0];
        /* (revisión, 21-dic-2026; lección 90) Dos clics seguidos en dos facturas: si la respuesta de la primera llegaba al final,
           la ventana quedaba con el correo, el asunto y el mensaje de una y mandaba la otra. Solo se pinta la del último clic, y
           a cuál se le manda se decide con la respuesta que se pintó. */
        var turno = F.coTurno = (F.coTurno || 0) + 1;
        try {
            var b = await json("/api/facturacion/comprobantes/" + id + "/correo");
            if (turno !== F.coTurno || $("dlg-correo").open) return;
            F.coId = id;
            $("co-folio").textContent = x ? (x.serie ? x.serie + "-" : "") + x.folio : "";
            $("co-error").hidden = true;
            $("co-para").value = b.para; $("co-cc").value = b.cc; $("co-asunto").value = b.asunto; $("co-cuerpo").value = b.cuerpo;
            $("co-pdf").checked = b.adjuntar_pdf; $("co-xml").checked = b.adjuntar_xml; $("co-enlace").checked = b.con_enlace; $("co-zip").checked = false;
            F.coFrase = fraseAdjuntos(b.adjuntar_pdf, b.adjuntar_xml, false, b.con_enlace);
            /* 20-dic-2026 (el dueño: «elegirlo al enviar»): sus nombres comerciales y la razón social; viene el primero */
            llenarLoManda("co-nombre", "co-asunto", b);
            $("co-historial").innerHTML = b.envios.length ? "<b>Envíos:</b> " + b.envios.map(function (e) {
                return esc(fechaCorta(e.cuando + "Z") + " · " + e.canal + (e.para ? " a " + e.para : "") + (/autom/.test(e.quien || "") ? " (al timbrar)" : "") + " · " +
                    (e.estado === "ok" ? "✓ salió" : e.estado === "reintentado" ? "✗ no salió; se reintentó: " + (e.detalle || "") : "✗ no salió: " + (e.detalle || "")));
            }).join("<br>") : "";
            $("dlg-correo").showModal();
            if (!b.para) $("co-para").focus();
        } catch (e) { if (turno === F.coTurno) aviso(e.message, "error"); }
    }

    async function mandarCorreo() {
        var b = $("btn-co-enviar");
        if (b.disabled) return;
        b.disabled = true; b.textContent = "Mandando…"; $("co-error").hidden = true;
        try {
            var r = await enviar("/api/facturacion/comprobantes/" + F.coId + "/enviar", "POST", {
                para: $("co-para").value, cc: $("co-cc").value, asunto: $("co-asunto").value, cuerpo: $("co-cuerpo").value, nombre_correo: $("co-nombre").value || null,
                adjuntar_pdf: $("co-pdf").checked, adjuntar_xml: $("co-xml").checked, adjuntar_zip: $("co-zip").checked, con_enlace: $("co-enlace").checked, guardar_correo: $("co-guardar").checked });
            $("dlg-correo").close();
            aviso("✓ " + $("co-folio").textContent + " se mandó a " + r.para.join(", ") + ".");
            cargarEmitidas();                       // la línea «Enviada a …» de esa factura (también recarga los clientes)
        } catch (e) { $("co-error").textContent = e.message; $("co-error").hidden = false; $("co-error").scrollIntoView({ block: "nearest" }); cargarEmitidas();          /* en el teléfono quedaba abajo, sin verse */ }
        b.disabled = false; b.textContent = "Mandar";
    }

    async function abrirWhatsapp(id, nuevo) {
        var x = F.emitidas.filter(function (e) { return e.id === id; })[0];
        F.waId = id;
        $("wa-folio").textContent = x ? (x.serie ? x.serie + "-" : "") + x.folio : "";
        $("wa-error").hidden = true;
        try {
            var r = await json("/api/facturacion/comprobantes/" + id + "/enlace" + (nuevo ? "?nuevo=true" : ""), { method: "POST" });
            if (!nuevo || !$("wa-tel").value) $("wa-tel").value = r.telefono || "";
            $("wa-texto").value = r.mensaje; $("wa-url").textContent = r.url;
            if (!$("dlg-whatsapp").open) $("dlg-whatsapp").showModal();
        } catch (e) { aviso(e.message, "error"); }
    }

    function abrirWa() {
        var tel = $("wa-tel").value.replace(/[^\d]/g, "");
        if (tel.length === 10) tel = "52" + tel;
        window.open("https://wa.me/" + tel + "?text=" + encodeURIComponent($("wa-texto").value), "_blank", "noopener");
        var x = F.emitidas.filter(function (e) { return e.id === F.waId; })[0];
        var r = x && F.receptores.filter(function (c) { return c.rfc === x.receptor_rfc && c.clave === c.rfc; })[0];
        if (r && tel && ("+" + tel) !== r.telefono) {               // el número queda en sus clientes para la próxima
            enviar("/api/facturacion/receptores", "PUT", Object.assign({}, r, { rfc_emisor: F.emisor.rfc, telefono: "+" + tel })).then(cargarReceptores).catch(function () {});
        }
    }

    /* ---------------------------------------------------- moneda y fecha */
    function verMoneda() {
        var usd = $("p-moneda").value === "USD";
        $("caja-tc").hidden = !usd;
        if (usd && !F.tcManual && !$("p-tc").value) traerTipoCambio();
        calcular();
    }

    async function traerTipoCambio() {
        var dia = ($("p-fecha").value || hoyLocal()).slice(0, 10);
        var antes = F.tcAntes || ""; F.tcAntes = "";     // el que traía la prefactura o la copia (factura-3)
        try {
            var r = await json("/api/facturacion/tipo-cambio?fecha=" + dia);
            if (F.tcManual) return;
            if (r.valor) {
                $("p-tc").value = r.valor;
                $("p-nota").textContent = "Tipo de cambio: FIX de Banxico del " + fechaCorta(r.fecha + "T12:00:00") + " (publicado en el DOF). Puedes cambiarlo." +
                    (antes && Math.abs(num(antes) - num(r.valor)) > 0.00005 ? " Cambió: lo que abriste traía " + antes + "." : "");
            } else {
                if (antes && !$("p-tc").value) $("p-tc").value = antes;
                $("p-nota").textContent = (r.motivo || "") + (antes ? " Se dejó el que traía (" + antes + "): revisa que sea el de hoy." : "");
            }
        } catch (e) {
            if (antes && !F.tcManual && !$("p-tc").value) $("p-tc").value = antes;
            $("p-nota").textContent = antes ? "No se pudo traer el tipo de cambio de hoy: se dejó el que traía (" + antes + "). Revisa que sea el de hoy." : "No se pudo traer el tipo de cambio: escríbelo.";
        }
        calcular();
    }

    function verFecha() {
        var ahora = new Date(), min = new Date(ahora.getTime() - 71 * 3600000);
        var local = function (d) { return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
        $("p-fecha").max = local(ahora); $("p-fecha").min = local(min);
        $("p-nota-fecha").textContent = F.notaFecha || ($("p-fecha").value ? "Elegida: el SAT acepta hasta 72 horas atrás." : "Vacía: la hora en que timbres (o elige una de hasta 72 h atrás).");
    }

    /* ---------------------------------------------------- configuración (sub-pestañas, ventana sobre el módulo) */
    function ponerSub(sub) {
        F.sub = sub;
        document.querySelectorAll("[data-sub]").forEach(function (b) { b.setAttribute("aria-selected", String(b.dataset.sub === sub)); });
        document.querySelectorAll("[data-subpanel]").forEach(function (p) { p.hidden = p.dataset.subpanel !== sub; });
        if (sub === "correo" && !F.correo) cargarCorreo();
        if (sub === "manifiesto") cargarManifiesto();
        if (sub === "cotizaciones") pintarCotConfig();
        if (!F.incrustado) Fiscontable.url({ sub: sub === "emisor" ? null : sub });
    }

    function abrirConfig(sub) {
        if (Fiscontable.abrirConfiguracion) Fiscontable.abrirConfiguracion("facturacion", sub || (F.emisor && !F.emisor.csd ? "sello" : null));
        else { vista("config"); if (sub) ponerSub(sub); }
    }

    async function recargarConfig() {
        try { F.cfg = await json("/api/facturacion/config"); } catch (e) { return; }
        pintarCorte();
        // 25-dic-2026: al volver de Configuración, el lugar de expedición elegido para esta factura se queda
        if (F.emisor && !$("cinta-lugar").hidden && $("c-lugar").value) F.lugarQuiere = { rfc: F.emisor.rfc, cp: $("c-lugar").value };
        elegirEmpresa();
        refrescarLoManda();
    }

    function configListo() {
        if (F.incrustado && window.parent !== window) window.parent.postMessage({ fiscontable: "config-listo", seccion: "facturacion" }, location.origin);
        else vista("nueva");
    }

    /* ---------------------------------------------------- tarjeta «Activar facturación» (3 requisitos; 4 con el manifiesto)
       Se ve mientras falte algo y vuelve sola si el sello está por vencer (30 días) o se acaban los timbres. */
    function diasPara(fecha) { return fecha ? Math.ceil((new Date(fecha + "T12:00:00") - new Date()) / 864e5) : null; }
    function fechaLarga(fecha) { return fecha ? fechaCorta(fecha.slice(0, 10) + "T12:00:00") : ""; }

    function sinRepartir() { return !!(F.cfg && F.cfg.puede_repartir === false); }
    /* 24-nov-2026, el dueño («Luna Soft, que ya no sea necesario»): el manifiesto del PAC solo se pide si el administrador prendió
       «Exigir el manifiesto del PAC para timbrar» (apagado de fábrica). Apagado: no sale en «Activar facturación» (3 requisitos),
       ni punto rojo, ni ventana al timbrar; Configuración › Manifiesto sigue para subirlo o bajarlo si algún PAC lo pide. Quien
       decide es el servidor: si aun así responde 428, sale la ventana como antes. Un servidor sin el dato: como antes. */
    function exigeManifiesto() { return !!(F.cfg && F.cfg.exigir_manifiesto !== false); }
    function textoPideTimbres() {
        return "En el despacho, los timbres los reparte el titular" + (F.cfg.titular ? " (" + F.cfg.titular + ")" : "") + ". Pídele que le pase a esta empresa.";
    }

    function requisitos() {
        var e = F.emisor, prod = F.cfg.produccion, cat = F.cfg.catalogos.regimenes;
        var dias = e.csd ? diasPara(e.csd.vence) : null, t = e.timbres || 0;
        var sello = !e.csd ? { estado: "falta", detalle: "Sube el .cer y el .key del sello digital (no los de la e.firma) y su contraseña." }
            : dias != null && dias < 0 ? { estado: "falta", detalle: "Venció el " + fechaLarga(e.csd.vence) + ". Tramita uno nuevo en CertiSAT y súbelo aquí.", boton: "Subir el nuevo" }
            : dias != null && dias <= 30 ? { estado: "aviso", detalle: "Vence en " + dias + " día" + (dias === 1 ? "" : "s") + " (" + fechaLarga(e.csd.vence) + "). Tramita el nuevo en CertiSAT y súbelo aquí.", boton: "Subir el nuevo" }
            : { estado: "ok", detalle: "Certificado " + (e.csd.no || "") + (e.csd.vence ? " · vence el " + fechaLarga(e.csd.vence) : "") };
        return [
            { id: "datos", titulo: "Datos fiscales", estado: e.regimen && e.cp ? "ok" : "falta",
              detalle: e.regimen && e.cp ? "Régimen " + e.regimen + " " + (cat[e.regimen] || "") + " · C.P. " + e.cp : "Régimen fiscal y código postal, como vienen en su constancia." },
            Object.assign({ id: "sello", titulo: "Sello digital (CSD)" }, sello),
            { id: "manifiesto", titulo: "Manifiesto del PAC", estado: e.manifiesto ? "ok" : prod ? "falta" : "pendiente",
              detalle: e.manifiesto ? "Firmado y guardado." : "Se firma una sola vez con la e.firma de la empresa: «Firmar con ICA» o, si ya tienes el acuse, súbelo aquí." },
            { id: "timbres", titulo: "Timbres", estado: !prod ? "pendiente" : t > 0 ? "ok" : "falta",
              detalle: !prod ? "En modo de pruebas no se gastan timbres." : t > 0 ? t + " disponible" + (t === 1 ? "" : "s") + " para esta empresa."
                  : sinRepartir() ? "Esta empresa no tiene timbres: pídele al titular" + (F.cfg.titular ? " (" + F.cfg.titular + ")" : "") + " que le pase."
                  : F.cfg.comprar_timbres && !F.cfg.timbres_cuenta ? "Esta empresa no tiene timbres. " + F.cfg.comprar_timbres.texto + "." : "Esta empresa ya no tiene timbres: pásale de tu cuenta." }
        ].filter(function (r) { return r.id !== "manifiesto" || exigeManifiesto(); });
    }

    /* Sin lo necesario para timbrar no se deja capturar: antes se llenaba toda la factura y el error salía al final.
       Producción: todo lo que falte (datos, sello, timbres y, si se exige, el manifiesto). Pruebas: solo los datos fiscales (lo demás
       lo pone el SAT de prueba). Aplica a la factura nueva y al recibo de pago. */
    function minus(t) { return t.charAt(0).toLowerCase() + t.slice(1); }      // «sello digital (CSD)», no «(csd)»
    function pintarBloqueo(reqs) {
        var prod = F.cfg.produccion;
        var faltan = reqs.filter(function (r) { return r.estado === "falta" && (prod || r.id === "datos"); });
        ["vista-nueva", "vista-pagos"].forEach(function (id) {
            // 21-nov-2026 (auditoría M5): se llamaba «vista» y tapaba la función vista(): el botón «Completar …» de
            // Recibos de pago fallaba con «vista is not a function». Revisión de todo el JS (repo del servidor):
            // herramientas/relevo/pruebas/noche10_fix1/sombras_js.js.
            var caja = $(id); if (!caja) return;
            var lay = caja.querySelector(".fa-layout"), aviso = caja.querySelector(".fa-bloqueo");
            var bloquear = faltan.length > 0 && !F.incrustado;
            if (lay) { lay.classList.toggle("fa-layout--bloqueado", bloquear); if (bloquear) lay.setAttribute("inert", ""); else lay.removeAttribute("inert"); }
            if (!bloquear) { if (aviso) aviso.hidden = true; return; }
            if (!aviso) {
                aviso = document.createElement("div");
                aviso.className = "fa-bloqueo"; aviso.setAttribute("role", "status");
                lay.parentNode.insertBefore(aviso, lay);
                aviso.addEventListener("click", function (e) {
                    var b = e.target.closest("[data-ir-activar]"); if (!b) return;
                    if (id === "vista-pagos") vista("nueva");
                    F.actAbierto = b.dataset.irActivar; pintarActivar();
                    $("activar").scrollIntoView({ behavior: "smooth", block: "start" });
                });
            }
            aviso.hidden = false;
            aviso.innerHTML = icono("candado") + '<div><b>' + (id === "vista-pagos" ? "Para hacer recibos de pago" : "Para llenar facturas") + ", primero completa lo que falta" +
                (id === "vista-pagos" ? " en «Activar facturación»" : " arriba") + ':</b> ' + esc(faltan.map(function (r) { return minus(r.titulo); }).join(", ")) + ".</div>" +
                '<button type="button" class="ui-btn ui-btn--primario ui-btn--32" data-ir-activar="' + faltan[0].id + '">Completar ' + esc(minus(faltan[0].titulo)) + "</button>";
        });
    }

    function pintarActivar() {
        var caja = $("activar"); if (!caja || !F.emisor) return;
        var reqs = requisitos(), prod = F.cfg.produccion;
        pintarBloqueo(reqs);
        var listos = reqs.filter(function (r) { return r.estado === "ok"; }).length;
        var mostrar = reqs.some(function (r) { return r.estado === "falta" || r.estado === "aviso"; }) || (!prod && listos < 2);
        caja.hidden = !mostrar || F.incrustado;
        if (caja.hidden) return;
        if (F.actAbierto && !reqs.some(function (r) { return r.id === F.actAbierto; })) F.actAbierto = null;
        var completo = listos === reqs.length || reqs.every(function (r) { return r.estado !== "falta"; });
        $("act-titulo").textContent = completo ? "Revisa tu facturación" : "Activar facturación de " + (F.emisor.alias || F.emisor.rfc);
        $("act-sub").textContent = (completo ? "" : listos + " de " + reqs.length + " listos. ") +
            (prod ? "Hasta completar lo que falta, esta empresa no puede timbrar." : "En modo de pruebas ya puedes timbrar de prueba; esto es lo que se necesita para timbrar de verdad.");
        $("act-barra").style.width = Math.round(listos * 100 / reqs.length) + "%";
        $("act-pasos").innerHTML = reqs.map(function (r, n) {
            var abierto = F.actAbierto === r.id;
            var marca = r.estado === "ok" ? icono("palomita") : String(n + 1);
            var boton = r.boton || (r.estado === "ok" ? "Cambiar" : r.estado === "pendiente" ? "Ver" : "Completar");
            return '<li class="fa-act fa-act--' + r.estado + (abierto ? " fa-act--abierto" : "") + '" data-req="' + r.id + '">' +
                '<div class="fa-act__fila"><span class="fa-act__marca" aria-hidden="true">' + marca + "</span>" +
                '<div class="fa-act__txt"><b>' + esc(r.titulo) + '</b><small>' + esc(r.detalle) + "</small></div>" +
                '<button type="button" class="ui-btn ' + (r.estado === "ok" || r.estado === "pendiente" ? "ui-btn--terciario" : "ui-btn--secundario") + ' ui-btn--28" data-act-abrir aria-expanded="' + abierto + '">' + (abierto ? "Cerrar" : esc(boton)) + "</button></div>" +
                (abierto ? '<div class="fa-act__cuerpo">' + cuerpoRequisito(r.id) + "</div>" : "") + "</li>";
        }).join("");
        montarZonas();
    }

    function cuerpoRequisito(id) {
        var e = F.emisor, cat = F.cfg.catalogos.regimenes;
        if (id === "datos") return '<p class="fa-nota">Tómalos de un documento (te enseña de qué fecha es antes de usarlos) o escríbelos.</p>' +
            '<div class="fa-act__botones"><button type="button" class="ui-btn ui-btn--secundario ui-btn--28" data-act-origen="constancia">De la constancia descargada en Fiscontable</button>' +
            '<button type="button" class="ui-btn ui-btn--secundario ui-btn--28" data-act-origen="xml">De su última factura emitida</button></div>' +
            '<div class="fa-act__zona" data-zona="constancia"></div><div id="act-propuesta"></div>' +
            '<div class="fa-act__campos"><label class="ui-campo"><span class="ui-etiqueta">Régimen fiscal</span><select id="act-regimen" class="ui-select">' + opciones(cat, e.regimen || "", true, "Elige…") + "</select></label>" +
            '<label class="ui-campo fa-act__cp"><span class="ui-etiqueta">C.P. fiscal</span><input id="act-cp" class="ui-input" inputmode="numeric" maxlength="5" value="' + esc(e.cp || "") + '"></label>' +
            '<button type="button" class="ui-btn ui-btn--primario ui-btn--36" data-act-guardar-datos>Guardar</button></div><p class="fa-act__msj" id="act-msj"></p>';
        if (id === "sello") return '<p class="fa-nota">Es el <b>Certificado de Sello Digital</b> que se tramita en CertiSAT; no es la e.firma. Suelta los dos archivos juntos.</p>' +
            '<div class="fa-act__zona" data-zona="csd"></div>' +
            '<div class="fa-act__campos"><label class="ui-campo"><span class="ui-etiqueta">Contraseña de la llave (.key)</span><input id="act-pass" type="password" class="ui-input" autocomplete="new-password"></label>' +
            (F.autorizada || !window.FcAutorizacion ? "" : FcAutorizacion.casilla()) +
            '<button type="button" class="ui-btn ui-btn--primario ui-btn--36" data-act-guardar-csd>Revisar y guardar</button></div><p class="fa-act__msj" id="act-msj"></p>';
        if (id === "manifiesto") {
            // 21-dic-2026: el PAC es ICA; «Firmar con ICA» solo si el servidor firma en línea (se pide una vez y se vuelve a pintar)
            var linea = !!(F.man && F.man.rfc === e.rfc && F.man.firma_en_linea) && !sinCambiosMan();
            if (!F.man || F.man.rfc !== e.rfc) asegurarMan().then(function (m) { if (m && m.firma_en_linea && F.actAbierto === "manifiesto") pintarActivar(); }, function () { /* sin dato: solo subir */ });
            return '<ol class="fa-act__lista">' + (linea
                ? "<li>Con la <b>e.firma</b> de " + esc(e.alias || e.rfc) + " guardada en Fiscontable, da «Firmar con ICA» (el PAC de MultiFacturas). Se firma aquí mismo y el acuse queda guardado.</li>" +
                  "<li>Si ya tienes el acuse del manifiesto de ICA en PDF, también puedes subirlo.</li>"
                : "<li>Si ya tienes el <b>acuse del manifiesto de ICA</b> (el PAC de MultiFacturas) en PDF, súbelo aquí. Revisamos que sea de este RFC.</li>" +
                  "<li>La firma en línea con ICA todavía no está activa en el servidor; el administrador la activa.</li>") + "</ol>" +
                (linea ? '<div class="fa-act__botones"><button type="button" class="ui-btn ui-btn--primario ui-btn--28" data-act-firmar-man data-fc-cambia>Firmar con ICA</button></div>' : "") +
                '<div class="fa-act__zona" data-zona="manifiesto"></div><p class="fa-act__msj" id="act-msj"></p>';
        }
        var prod = F.cfg.produccion, cuenta = F.cfg.timbres_cuenta;
        if (!prod) return '<p class="fa-nota">En modo de pruebas no se gastan timbres. Cuando se active producción, aquí le pasas timbres de tu cuenta.</p>';
        if (sinRepartir()) return '<p class="fa-nota">' + esc(textoPideTimbres()) + "</p>";
        if (cuenta === 0 && F.cfg.comprar_timbres) return avisoComprarTimbres();
        if (cuenta === 0) return '<p class="fa-nota">Tu cuenta no tiene timbres sin repartir. Pídele más al administrador.</p>';
        return '<p class="fa-nota">' + (cuenta == null ? "Tu cuenta no tiene tope de timbres." : "Tu cuenta tiene <b>" + cuenta + "</b> sin repartir.") + "</p>" +
            '<div class="fa-act__campos"><label class="ui-campo fa-act__cp"><span class="ui-etiqueta">¿Cuántos le pasas?</span><input id="act-timbres" class="ui-input" inputmode="numeric" value="' + (cuenta ? Math.min(cuenta, 50) : 50) + '"></label>' +
            '<button type="button" class="ui-btn ui-btn--primario ui-btn--36" data-act-timbres>Pasar timbres</button></div><p class="fa-act__msj" id="act-msj"></p>';
    }

    /* 20-nov-2026, el dueño: en Mi espacio (con la licencia del despacho) los timbres los pasa el titular del despacho; si no
       tiene, «Para comprar timbres, contáctanos» con el contacto que manda el servidor (WhatsApp solo si está configurado). */
    function avisoComprarTimbres() {
        var c = F.cfg.comprar_timbres;
        return '<p class="fa-nota fa-nota--comprar"><b>' + esc(c.texto) + ":</b> " +
            (c.whatsapp ? 'WhatsApp <a href="' + esc(c.whatsapp_enlace || "#") + '" target="_blank" rel="noopener">' + esc(c.whatsapp) + "</a> o " : "") +
            '<a href="mailto:' + esc(c.soporte) + '">' + esc(c.soporte) + "</a>. También te los puede pasar el titular de tu despacho.</p>";
    }

    function msjAct(texto, tipo) { var m = $("act-msj"); if (m) { m.textContent = texto || ""; m.className = "fa-act__msj" + (tipo ? " fa-act__msj--" + tipo : ""); } }
    function siguienteRequisito() {
        var r = requisitos().filter(function (x) { return x.estado === "falta" || x.estado === "aviso"; })[0];
        F.actAbierto = r ? r.id : null;
    }

    function montarZonas() {
        if (!window.FCZona) return;
        document.querySelectorAll("#act-pasos [data-zona]").forEach(function (caja) {
            var tipo = caja.dataset.zona;
            if (tipo === "constancia") FCZona.crear(caja, { acepta: ".pdf", titulo: "O suelta aquí su constancia en PDF", detalle: "La Constancia de Situación Fiscal de " + (F.emisor.alias || F.emisor.rfc),
                alElegir: function (fs) { leerConstanciaEmisor(fs[0]); } });
            if (tipo === "csd") {
                F.actCsd = {};
                var z = FCZona.crear(caja, { acepta: ".cer,.key", varios: true, titulo: "Suelta aquí el .cer y el .key", detalle: "o haz clic para elegirlos (los dos a la vez)",
                    alElegir: function (fs) {
                        fs.forEach(function (f) { if (/\.cer$/i.test(f.name)) F.actCsd.cer = f; if (/\.key$/i.test(f.name)) F.actCsd.key = f; });
                        z.estado(F.actCsd.cer && F.actCsd.key ? "ok" : "", (F.actCsd.cer ? "Certificado: " + F.actCsd.cer.name : "Falta el .cer") + " · " + (F.actCsd.key ? "Llave: " + F.actCsd.key.name : "falta el .key"));
                        if (F.actCsd.cer && F.actCsd.key) $("act-pass").focus();
                    } });
            }
            if (tipo === "manifiesto") FCZona.crear(caja, { acepta: ".pdf", titulo: "Suelta aquí el PDF del manifiesto", detalle: "El acuse del manifiesto de ICA",
                alElegir: function (fs) { subirManifiestoAct(fs[0]); } });
        });
    }

    // Lo leído de un documento se enseña con su fecha; solo se usa si la persona confirma
    function proponerDatos(r, origen) {
        var cat = F.cfg.catalogos.regimenes, caja = $("act-propuesta"); if (!caja) return;
        F.actPropuesta = r;
        var dias = r.fecha ? -diasPara(r.fecha.slice(0, 10)) : null;
        var de = origen === "xml" ? "Factura emitida el " + fechaLarga(r.fecha) : "Constancia del " + fechaLarga(r.fecha);
        var viejo = dias != null && dias > 90;
        var reg = r.regimenes || [];
        caja.innerHTML = '<div class="ui-aviso ' + (viejo ? "ui-aviso--aviso" : "") + ' fa-act__propuesta"><div>' +
            "<b>" + esc(r.fecha ? de : origen === "xml" ? "Última factura emitida" : "Constancia sin fecha") + "</b>" + (dias != null ? " (hace " + dias + " día" + (dias === 1 ? "" : "s") + ")" : "") +
            ". " + (viejo ? "Tiene más de 3 meses: si cambió el régimen o el domicilio después, usa una constancia más reciente." : "Revisa que siga igual: si cambió el régimen o el domicilio después de esa fecha, usa una más reciente.") +
            '<dl class="fa-act__dl">' + (r.nombre ? "<dt>Nombre</dt><dd>" + esc(r.nombre) + (F.emisor.rfc.length === 12 ? " <small>(sin régimen de capital, como lo pide el CFDI 4.0)</small>" : "") + "</dd>" : "") +
            "<dt>Régimen</dt><dd>" + (reg.length > 1 ? '<select id="act-prop-reg" class="ui-select">' + reg.map(function (k) { return '<option value="' + esc(k) + '">' + esc(k + " · " + (cat[k] || "")) + "</option>"; }).join("") + "</select>"
                : reg.length ? esc(reg[0] + " · " + (cat[reg[0]] || "")) : "<i>No trae régimen vigente</i>") + "</dd>" +
            "<dt>C.P. fiscal</dt><dd>" + esc(r.cp || "—") + "</dd></dl>" +
            '<div class="fa-act__botones"><button type="button" class="ui-btn ui-btn--primario ui-btn--28" data-act-usar>Sí, usar estos datos</button>' +
            '<button type="button" class="ui-btn ui-btn--terciario ui-btn--28" data-act-descartar>No</button></div></div></div>';
    }

    async function traerDatos(origen, b) {
        msjAct(""); b.classList.add("ui-btn--cargando");
        try { proponerDatos(await json("/api/facturacion/emisores/" + encodeURIComponent(F.emisor.rfc) + "/datos-fiscales?origen=" + origen), origen); }
        catch (e) { msjAct(e.message, "error"); }
        b.classList.remove("ui-btn--cargando");
    }

    async function leerConstanciaEmisor(archivo) {
        msjAct("Leyendo la constancia…");
        try {
            var cuerpo = new FormData(); cuerpo.append("archivo", archivo);
            var r = await json("/api/facturacion/leer-constancia", { method: "POST", body: cuerpo });
            if (r.rfc !== F.emisor.rfc) { msjAct("Esa constancia es de " + r.rfc + ", no de " + F.emisor.rfc + ".", "error"); return; }
            msjAct(""); proponerDatos(r, "constancia");
        } catch (e) { msjAct(e.message, "error"); }
    }

    async function guardarDatosAct(regimen, cp) {
        msjAct("");
        try {
            actualizarEmisor(await enviar("/api/facturacion/emisores/" + encodeURIComponent(F.emisor.rfc), "PUT", { regimen: regimen || null, cp: (cp || "").trim() || null }));
            siguienteRequisito(); pintarActivar();
            Fiscontable.toast("Datos fiscales guardados.");
        } catch (e) { msjAct(e.message, "error"); }
    }

    async function guardarCsdAct(b) {
        var c = F.actCsd || {}, pass = $("act-pass").value;
        if (!c.cer || !c.key || !pass) { var f = [!c.cer ? "el .cer" : "", !c.key ? "el .key" : "", !pass ? "la contraseña" : ""].filter(Boolean); msjAct("Falta" + (f.length > 1 ? "n " : " ") + f.slice(0, -1).join(", ") + (f.length > 1 ? " y " : "") + f[f.length - 1] + ".", "error"); return; }
        if (!autorizaCsd($("act-pasos"))) { msjAct("Marca la casilla de la autorización del titular.", "error"); return; }
        var cuerpo = new FormData(); cuerpo.append("cer", c.cer); cuerpo.append("key", c.key); cuerpo.append("password", pass); cuerpo.append("autorizo", "true");
        b.classList.add("ui-btn--cargando"); b.disabled = true; msjAct("");
        try {
            actualizarEmisor(await json("/api/facturacion/emisores/" + encodeURIComponent(F.emisor.rfc) + "/csd", { method: "POST", body: cuerpo }));
            F.actCsd = {}; F.autorizada = true; if (F.autCsd) F.autCsd.confirmada(); siguienteRequisito(); pintarActivar();
            Fiscontable.toast("Sello digital guardado.");
        } catch (e) { msjAct(e.message, "error"); b.classList.remove("ui-btn--cargando"); b.disabled = false; }
    }

    async function subirManifiestoAct(pdf) {
        msjAct("Revisando el manifiesto…");
        var cuerpo = new FormData(), rfc = F.emisor.rfc; cuerpo.append("pac", "ica"); cuerpo.append("pdf", pdf);
        try {
            var m = await json(rutaMan(rfc), { method: "POST", body: cuerpo });
            if (!F.emisor || F.emisor.rfc !== rfc) return;        // cambió de empresa: no se marca la otra como firmada
            F.man = m;
            actualizarEmisor(Object.assign({}, F.emisor, { manifiesto: F.man.firmado }));
            siguienteRequisito(); pintarActivar();
            Fiscontable.toast("Manifiesto revisado y guardado" + (F.man.revision && F.man.revision.folio ? " (" + F.man.revision.folio + ")" : "") + ".");
        } catch (e) { if (F.emisor && F.emisor.rfc === rfc) msjAct(e.message, "error"); }
    }

    async function pasarTimbresAct(b) {
        var n = parseInt($("act-timbres").value, 10);
        if (!n || n < 1) { msjAct("Escribe cuántos.", "error"); return; }
        b.disabled = true; msjAct("");
        try {
            var de = F.emisor, r = await enviar("/api/facturacion/timbres/" + encodeURIComponent(de.rfc), "PUT", { cantidad: n });
            F.cfg.timbres_cuenta = r.timbres_cuenta;
            actualizarEmisor(Object.assign({}, de, { timbres: r.timbres_empresa, alta_pac: de.alta_pac || !!r.en_pac }));
            siguienteRequisito(); pintarActivar();
            Fiscontable.toast(r.en_pac ? "Listo. En MultiFacturas puede tardar hasta 5 minutos en aplicarse." : "Timbres pasados.");
        } catch (e) { msjAct(e.message, "error"); b.disabled = false; }
    }

    function activarClic(ev) {
        var li = ev.target.closest("[data-req]"); if (!li) return;
        var b;
        if (ev.target.closest("[data-act-abrir]")) { F.actAbierto = F.actAbierto === li.dataset.req ? null : li.dataset.req; pintarActivar(); return; }
        if ((b = ev.target.closest("[data-act-origen]"))) { traerDatos(b.dataset.actOrigen, b); return; }
        if (ev.target.closest("[data-act-usar]")) {
            var r = F.actPropuesta || {}, sel = $("act-prop-reg");
            guardarDatosAct(sel ? sel.value : (r.regimenes || [])[0] || $("act-regimen").value, r.cp || $("act-cp").value);
            return;
        }
        if (ev.target.closest("[data-act-descartar]")) { $("act-propuesta").innerHTML = ""; F.actPropuesta = null; return; }
        if (ev.target.closest("[data-act-guardar-datos]")) { guardarDatosAct($("act-regimen").value, $("act-cp").value); return; }
        if ((b = ev.target.closest("[data-act-guardar-csd]"))) { guardarCsdAct(b); return; }
        if ((b = ev.target.closest("[data-act-timbres]"))) { pasarTimbresAct(b); return; }
        if ((b = ev.target.closest("[data-act-firmar-man]"))) {
            firmarManifiesto(b, function (t, tipo) { msjAct(t, tipo === "error" ? "error" : ""); }, function (r, t, tipo) {
                actualizarEmisor(Object.assign({}, F.emisor, { manifiesto: F.man.firmado }));
                siguienteRequisito(); pintarActivar();
                Fiscontable.toast(t);
            });
        }
    }

    /* ---------------------------------------------------- pasos */
    function irPaso(n) {
        F.paso = n;
        document.querySelectorAll("[data-paso]").forEach(function (b) {
            b.setAttribute("aria-selected", String(+b.dataset.paso === n));
            b.classList.toggle("fa-paso--hecho", +b.dataset.paso < n);
        });
        document.querySelectorAll("[data-paso-panel]").forEach(function (p) { p.hidden = +p.dataset.pasoPanel !== n; });
        $("btn-paso-atras").hidden = n === 1;
        $("btn-paso-sig").textContent = n === 4 ? (F.tipo === "E" ? "Timbrar nota de crédito" : "Timbrar factura") : "Siguiente →";
        $("paso-error").hidden = true;
        if (n === 4) revisarPaso4();
    }

    function faltaPaso(n) {
        if (n === 1) {
            if (!$("r-rfc").value.trim()) return "Elige el receptor.";
            if (!$("r-nombre").value.trim() || !$("r-cp").value.trim() || !$("r-regimen").value) return "Completa los datos fiscales del receptor (nombre, C.P. y régimen).";
            if ($("p-moneda").value === "USD" && !num($("p-tc").value)) return "Escribe el tipo de cambio.";
        }
        if (n === 2 && F.tipo === "E" && !F.relaciones.length) return "La nota de crédito necesita la factura que corrige.";
        if (n === 3) { var malo = revisarConceptos() || errorLocales(); if (malo) return malo; }
        return "";
    }

    function siguientePaso() {
        if (F.paso === 4) return prepararTimbrado();
        var falta = faltaPaso(F.paso || 1);
        if (falta) { $("paso-error").textContent = falta; $("paso-error").hidden = false; return; }
        irPaso((F.paso || 1) + 1);
    }

    async function revisarPaso4() {
        var cont = $("revision"), cap = captura();
        cont.innerHTML = '<p class="fa-nota">Revisando con las mismas reglas del timbrado…</p>';
        $("paso4-marco").innerHTML = "";
        try {
            var r = await enviar("/api/facturacion/revisar", "POST", { rfc: F.emisor.rfc, captura: cap });
            var sf = folioDeRevision(r);
            var rel = (cap.relacionados || []).map(function (g) { return g.tipo_relacion + " · " + g.uuids.length + " CFDI"; }).join(", ");
            cont.innerHTML = '<div class="fa-revision__ok">✓ Todo en orden para timbrar</div><dl class="fa-resumen fa-resumen--dos">' +
                "<dt>Folio</dt><dd>" + esc(sf) + " <small>(el final se asigna al timbrar)</small></dd><dt>Fecha</dt><dd>" + esc((r.fecha || "").replace("T", " ")) + (cap.fecha ? "" : " <small>(al timbrar)</small>") + "</dd>" +
                "<dt>Emisor</dt><dd>" + esc(r.emisor.nombre) + "</dd><dt>Receptor</dt><dd>" + esc(cap.receptor.nombre + " · " + cap.receptor.rfc) + "</dd>" +
                "<dt>Pago</dt><dd>" + esc(cap.metodo_pago + " · forma " + cap.forma_pago) + "</dd>" + resumenLocales(r.totales) + "<dt>Total</dt><dd><b>" + dinero(r.totales.total) + "</b>" + (r.moneda === "USD" ? " USD · T.C. " + esc(r.tipo_cambio) : "") + "</dd>" +
                (rel ? "<dt>Relacionados</dt><dd>" + esc(rel) + "</dd>" : "") + "</dl>";
            var resp = await api("/api/facturacion/vista-previa", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rfc: F.emisor.rfc, captura: cap }) });
            var m = /filename="?([^";]+)"?/i.exec(resp.headers.get("Content-Disposition") || "");
            var blob = await resp.blob();
            if (F.vistaUrl) URL.revokeObjectURL(F.vistaUrl);
            F.vistaUrl = URL.createObjectURL(blob); F.vistaBlob = blob; F.vistaNombre = m ? m[1] : "Vista_previa.pdf";
            Fiscontable.pdfEn($("paso4-marco"), blob);
        } catch (e) {
            cont.innerHTML = '<div class="fa-error">' + esc(e.message) + "</div>";
        }
    }

    /* ---------------------------------------------------- vista previa */
    async function vistaPrevia() {
        var err = $("t-error"), b = $("btn-vista"); err.classList.remove("fa-error--revisando");
        err.hidden = true; b.disabled = true; b.textContent = "Revisando…";
        try {
            var resp = await api("/api/facturacion/vista-previa", { method: "POST", headers: { "Content-Type": "application/json" },
                                                                    body: JSON.stringify({ rfc: F.emisor.rfc, captura: captura() }) });
            var m = /filename="?([^";]+)"?/i.exec(resp.headers.get("Content-Disposition") || "");
            var blob = await resp.blob();
            if (F.vistaUrl) URL.revokeObjectURL(F.vistaUrl);
            F.vistaUrl = URL.createObjectURL(blob); F.vistaBlob = blob; F.vistaNombre = m ? m[1] : "Vista_previa.pdf";
            Fiscontable.verPdf(blob, { titulo: "Vista previa · sin validez fiscal", nombre: F.vistaNombre });
        } catch (e) { err.textContent = e.message; err.hidden = false; }
        b.disabled = false; b.textContent = "Vista previa PDF";
    }

    /* ---------------------------------------------------- cotizaciones: se capturan como una factura, folio propio, sin timbre */
    var COT_ESTADOS = { abierta: "Abierta", enviada: "Enviada", aceptada: "Aceptada", rechazada: "Rechazada", cancelada: "Cancelada" };
    async function cargarCotizaciones() {
        if (!F.empresa) return;
        var rfc = F.empresa.rfc, d = null;
        try { d = await json("/api/facturacion/cotizaciones?rfc=" + encodeURIComponent(rfc)); }
        catch (e) { /* sin lista */ }
        if (!sigueEn(rfc)) return;
        F.cot = d ? d.cotizaciones : []; if (d) F.cotCfg = d.config;
        var abiertas = F.cot.filter(function (c) { return c.estado_real === "abierta" || c.estado_real === "enviada" || c.estado_real === "aceptada"; }).length;
        $("n-cotizaciones").textContent = abiertas; $("n-cotizaciones").hidden = !abiertas;
        pintarCotizaciones();
        if (F.sub === "cotizaciones" && F.cotCfg) pintarCotConfig();
    }
    function pintarCotizaciones() {
        var q = ($("buscar-cot").value || "").trim().toLowerCase(), f = $("filtro-cot").value;
        var lista = (F.cot || []).filter(function (c) {
            if (q && [c.folio_txt, c.receptor_nombre, c.receptor_rfc, c.atencion].join(" ").toLowerCase().indexOf(q) === -1) return false;
            if (f === "vigentes") return c.estado_real === "abierta" || c.estado_real === "enviada";
            if (f === "rechazada") return c.estado_real === "rechazada" || c.estado_real === "cancelada";
            return !f || c.estado_real === f;
        });
        var tono = { abierta: "", enviada: "excel", aceptada: "timbrada", facturada: "timbrada", vencida: "corregir", rechazada: "corregir", cancelada: "corregir" };
        $("lista-cotizaciones").innerHTML = lista.length ? lista.map(function (c) {
            var cerrada = c.estado_real === "facturada" || c.estado_real === "cancelada";
            return '<div class="fa-item' + (cerrada ? " fa-item--timbrada" : "") + '" data-cot="' + esc(c.id) + '"><div class="fa-item__txt"><b>' + esc(c.folio_txt) + " · " + esc(c.receptor_nombre || c.receptor_rfc || "Sin cliente") +
                ' <span class="fa-chip-mini' + (tono[c.estado_real] ? " fa-chip-mini--" + tono[c.estado_real] : "") + '">' + esc(c.estado_txt) + (c.factura_folio ? " " + esc(c.factura_folio) : "") + "</span></b><small>" +
                esc("Del " + fechaCorta(c.creada_en + "Z") + " · vigente hasta " + fechaCorta(c.vigencia + "T12:00:00") + (c.enviada_en ? " · enviada el " + fechaCorta(c.enviada_en + "Z") : "")) + "</small></div>" +
                (c.total != null ? '<span class="fa-item__monto">' + dinero(c.total) + "</span>" : "") +
                '<button type="button" class="fa-btn fa-btn--suave fa-btn--chico" data-cot-acc="pdf">PDF</button>' +
                '<button type="button" class="fa-btn fa-btn--suave fa-btn--chico" data-cot-acc="enviar">Mandar</button>' +
                (cerrada ? '<button type="button" class="fa-btn fa-btn--suave fa-btn--chico" data-cot-acc="duplicar">Duplicar</button>' :
                    '<button type="button" class="fa-btn fa-btn--suave fa-btn--chico" data-cot-acc="editar">Editar</button>' +
                    '<button type="button" class="fa-btn fa-btn--principal fa-btn--chico" data-cot-acc="facturar">Facturar</button>' +
                    '<select class="fa-btn--chico" data-cot-estado aria-label="Estado">' + Object.keys(COT_ESTADOS).map(function (k) {
                        return '<option value="' + k + '"' + (k === c.estado ? " selected" : "") + ">" + COT_ESTADOS[k] + "</option>";
                    }).join("") + "</select>") +
                '<button type="button" class="fa-quitar" data-cot-acc="borrar" title="Borrar">✕</button></div>';
        }).join("") : '<p class="fa-vacio-chico">' + ((F.cot || []).length ? "Ninguna con estos filtros." : "Todavía no hay cotizaciones. Llena una factura y usa «Guardar como cotización».") + "</p>";
    }
    async function guardarCotizacion() {
        var err = $("t-error"), b = $("btn-cotizacion");
        err.hidden = true; b.disabled = true; b.textContent = "Guardando…";
        try {
            var cap = captura(), firma = firmaCaptura(); cap.cotizacion_id = null;
            var c = await enviar("/api/facturacion/cotizaciones", "POST", { id: F.cotizacionId, rfc: F.emisor.rfc, captura: cap });
            F.cotizacionId = c.id; F.cotNueva = false;
            F.firmaBase = F.firmaGuardada = firma; recordarCaptura();
            estadoCaptura("✓ Cotización " + c.folio_txt + " guardada · vigente hasta el " + fechaCorta(c.vigencia + "T12:00:00") + ". Está en la pestaña Cotizaciones.");
            await cargarCotizaciones();
            verPdfCot(c);
        } catch (e) { err.textContent = e.message; err.hidden = false; }
        b.disabled = false; b.textContent = F.cotizacionId ? "Guardar cambios de la cotización" : "Guardar como cotización";
    }
    async function verPdfCot(c) {
        try {
            var resp = await api("/api/facturacion/cotizaciones/" + c.id + "/pdf");
            Fiscontable.verPdf(await resp.blob(), { titulo: "Cotización " + c.folio_txt + " · " + (c.receptor_nombre || ""), nombre: "Cotizacion_" + c.folio_txt + ".pdf" });
        } catch (e) { aviso(e.message, "error"); }
    }
    function abrirCotizacion(c, facturar) {
        vista("nueva");
        ponerCaptura(c.captura);
        if (facturar) {
            F.facturandoCot = c.id; F.cotizacionId = null;
            estadoCaptura("Facturando la cotización " + c.folio_txt + ": revisa la fecha, la forma de pago y los datos fiscales del cliente, y timbra.");
        } else {
            F.cotizacionId = c.id; F.facturandoCot = null;
            estadoCaptura("Editando la cotización " + c.folio_txt + ": «Guardar cambios de la cotización» la actualiza (mismo folio).");
        }
        $("btn-cotizacion").textContent = F.cotizacionId ? "Guardar cambios de la cotización" : "Guardar como cotización";
        irPaso(1);
    }
    async function accionCotizacion(e) {
        var fila = e.target.closest("[data-cot]"); if (!fila) return;
        var c = (F.cot || []).find(function (x) { return x.id === fila.dataset.cot; }); if (!c) return;
        var b = e.target.closest("[data-cot-acc]"); if (!b) return;
        var acc = b.dataset.cotAcc;
        if (acc === "pdf") return verPdfCot(c);
        if (["editar", "facturar", "duplicar"].indexOf(acc) !== -1 && !(await soltarCaptura())) return;
        if (acc === "editar") return abrirCotizacion(c, false);
        if (acc === "facturar") return abrirCotizacion(c, true);
        if (acc === "duplicar") { abrirCotizacion(c, false); F.cotizacionId = null; $("btn-cotizacion").textContent = "Guardar como cotización"; estadoCaptura("Copia de la cotización " + c.folio_txt + ": al guardarla lleva folio nuevo."); return; }
        if (acc === "enviar") return abrirCorreoCot(c);
        if (acc === "borrar") {
            if (!(await Fiscontable.confirmar({ titulo: "¿Borrar la cotización " + c.folio_txt + "?", texto: "Su folio no se vuelve a usar.", si: "Borrar", peligro: true }))) return;
            try { await api("/api/facturacion/cotizaciones/" + c.id, { method: "DELETE" }); cargarCotizaciones(); } catch (x) { aviso(x.message, "error"); }
        }
    }
    async function abrirCorreoCot(c) {
        var rec = (F.receptores || []).find(function (r) { return r.rfc === c.receptor_rfc; });
        var turno = F.cotTurno = (F.cotTurno || 0) + 1;      // (revisión; lección 90) solo se pinta la del último clic
        /* 21-dic-2026 (el dueño): la cotización también sale con los nombres comerciales de su empresa («Lo manda») y el asunto
           lleva el nombre elegido; los dos los dice el servidor */
        try { var b = await json("/api/facturacion/cotizaciones/" + c.id + "/correo"); }
        catch (e) { if (turno === F.cotTurno) aviso(e.message, "error"); return; }
        if (turno !== F.cotTurno || $("dlg-cot-correo").open) return;
        F.cotCorreo = c;                                     // a cuál se le manda: la de la respuesta que se pintó
        $("cc-folio").textContent = c.folio_txt;
        $("cc-para").value = c.correo || (rec && rec.correo) || "";
        llenarLoManda("cc-nombre", "cc-asunto", b);
        $("cc-mensaje").value = "";
        $("cc-error").hidden = true;
        $("dlg-cot-correo").showModal();
    }
    async function mandarCot() {
        var b = $("btn-cc-enviar"), c = F.cotCorreo; if (!c) return;
        b.disabled = true; b.textContent = "Mandando…";
        try {
            await enviar("/api/facturacion/cotizaciones/" + c.id + "/enviar", "POST", { para: $("cc-para").value, asunto: $("cc-asunto").value || null, mensaje: $("cc-mensaje").value.trim() || null,
                nombre_correo: $("cc-nombre").value || null });
            $("dlg-cot-correo").close(); aviso("✓ Cotización " + c.folio_txt + " enviada a " + $("cc-para").value + ".", "ok");
            cargarCotizaciones();
        } catch (e) { $("cc-error").textContent = e.message; $("cc-error").hidden = false; $("cc-error").scrollIntoView({ block: "nearest" }); }
        b.disabled = false; b.textContent = "Mandar";
    }
    function pintarCotConfig() {
        var c = F.cotCfg; if (!c) { cargarCotizaciones(); return; }
        $("cot-serie").value = c.serie; $("cot-folio").value = c.folio; $("cot-vigencia").value = c.vigencia_dias; $("cot-leyenda").value = c.leyenda || "";
    }
    async function guardarCotConfig() {
        var m = $("msj-cot-config");
        try {
            F.cotCfg = await enviar("/api/facturacion/cotizaciones-config", "PUT", { rfc: F.emisor.rfc, serie: $("cot-serie").value.trim() || "COT",
                folio: parseInt($("cot-folio").value, 10) || 1, vigencia_dias: parseInt($("cot-vigencia").value, 10) || 15, leyenda: $("cot-leyenda").value });
            pintarCotConfig(); m.textContent = "✓ Guardado.";
        } catch (e) { m.textContent = e.message; }
    }

    /* ---------------------------------------------------- prefacturas */
    async function cargarBorradores() {
        if (!F.empresa) return;
        var rfc = F.empresa.rfc, lista = [];
        try { lista = await json("/api/facturacion/borradores?rfc=" + encodeURIComponent(rfc)); }
        catch (e) { /* sin lista */ }
        if (!sigueEn(rfc)) return;
        F.borradores = lista;
        $("n-borradores").textContent = F.borradores.length;
        $("n-borradores").hidden = !F.borradores.length;
        // Enlace directo a una prefactura (p. ej. el aviso «Prefactura de la recarga…»)
        var pid = Fiscontable.url("prefactura");
        if (pid && !F.prefUrlHecha) {
            var x = F.borradores.filter(function (b) { return b.id === pid; })[0];
            if (x) { F.prefUrlHecha = true; Fiscontable.url({ prefactura: null }); pedirPrefactura(x.id); }
            else aviso("Esa prefactura es de otra de tus empresas: elígela arriba, en el selector de empresa.", "alerta");
        }
    }

    async function guardarBorrador() {
        var cap = captura(), firma = firmaCaptura(), actual = F.borradores.filter(function (x) { return x.id === F.borradorId; })[0];
        var nombre = prompt(actual ? "Vas a actualizar la prefactura «" + actual.nombre + "»: lo que tenía guardado se reemplaza por lo que ves ahora.\n\nNombre de la prefactura:"
            : "Nombre de la prefactura", actual ? actual.nombre : (cap.receptor.nombre || cap.receptor.rfc || "Prefactura"));
        if (nombre === null) return;
        try {
            var r = await enviar("/api/facturacion/borradores", "POST", { id: F.borradorId, rfc: F.emisor.rfc, nombre: nombre, captura: cap, total: calcular().total });
            F.borradorId = r.id; F.prefEn = r.actualizado_en || null;
            F.firmaBase = F.firmaGuardada = firma; recordarCaptura();
            estadoCaptura(actual ? "✓ Prefactura «" + r.nombre + "» actualizada: reemplazó la versión anterior." : "✓ Prefactura «" + r.nombre + "» guardada.");
            cargarBorradores();
        } catch (e) { $("t-error").textContent = e.message; $("t-error").hidden = false; }
    }

    /* Abrir una prefactura (de la lista, de «Hoy toca facturar» o por un enlace) sin llevarse lo que haya a medias */
    async function pedirPrefactura(id, recurrente) {
        if (!(await soltarCaptura())) return;
        var x = F.borradores.filter(function (b) { return b.id === id; })[0];      // después de preguntar: pudo guardarse encima de esta misma
        if (x) abrirPrefactura(x, recurrente);
    }
    function abrirPrefactura(x, recurrente) {
        if (F.vista !== "nueva") vista("nueva");
        ponerCaptura(x.captura, (x.captura || {}).avisos_excel);
        F.borradorId = x.id; F.prefEn = x.actualizado_en || null;
        F.recurrenteId = recurrente ? x.id : null;
        /* 22-nov-2026 (factura-1): la prefactura que viene del Excel conserva su clave por contenido: si ya salió, el servidor
           regresa la que salió en vez de timbrar otra. Solo la prefactura suelta: la plantilla de una recurrente es otra
           factura cada periodo (con la clave del Excel, el segundo mes regresaba la del primero y el periodo se daba por hecho),
           y la cotización o la copia llevan clave nueva (ponerCaptura). */
        var claveExcel = (x.captura || {}).clave_envio || "";
        if (/^excel:/.test(claveExcel) && !recurrente && !x.recurrente) F.claveEnvio = claveExcel;
        estadoCaptura(recurrente ? "Recurrente «" + x.nombre + "»: revísala y timbra; la próxima fecha se calcula automáticamente." : "Prefactura «" + x.nombre + "» abierta.");
        irPaso(1);
    }

    function pintarBorradores() {
        $("lista-borradores").innerHTML = F.borradores.length ? F.borradores.map(function (x) {
            var marca = (x.timbrada_en ? '<span class="fa-chip-mini fa-chip-mini--timbrada" title="' + esc(x.expira_en ? "Se borra sola el " + fechaCorta(x.expira_en + "Z") : "Se conserva") + '">Timbrada ' + esc(x.folio_timbrado || "") + "</span>" : "") +
                (x.origen === "excel" && !x.timbrada_en ? ((x.captura && x.captura.avisos_excel || []).length ? '<span class="fa-chip-mini fa-chip-mini--corregir">Por corregir</span>' : '<span class="fa-chip-mini fa-chip-mini--excel">Excel</span>') : "");
            return '<div class="fa-item' + (x.timbrada_en ? " fa-item--timbrada" : "") + '" data-id="' + esc(x.id) + '"><div class="fa-item__txt"><b>' + esc(x.nombre) + marca + "</b><small>" +
                esc((x.tipo === "E" ? "Nota de crédito · " : "") + x.receptor + " · " + (x.timbrada_en ? "timbrada el " + fechaCorta(x.timbrada_en + "Z") + (x.expira_en ? " · se borra el " + fechaCorta(x.expira_en + "Z") : "") : fechaCorta(x.actualizado_en + "Z"))) + "</small></div>" +
                (x.total != null ? '<span class="fa-item__monto">' + dinero(x.total) + "</span>" : "") +
                '<button type="button" class="fa-ico' + (x.recurrente && x.recurrente.activo ? " fa-ico--activo" : "") + '" data-repetir title="' +
                esc(x.recurrente && x.recurrente.activo ? textoRepetir(x.recurrente) : "Repetirla cada semana, quincena o mes") + '">↻</button>' +
                '<button type="button" class="fa-btn fa-btn--suave" data-abrir>Abrir</button><button type="button" class="fa-quitar" data-borrar title="Borrar">✕</button></div>' +
                (F.repitiendo === x.id ? formaRepetir(x) : "");
        }).join("") : '<p class="fa-vacio-chico">Todavía no hay prefacturas. Llena una factura y usa «Guardar prefactura».</p>';
    }

    var DIAS = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];
    function textoRepetir(r) {
        var cada = r.cada === "semana" ? "Cada " + DIAS[r.dia || 0] : r.cada === "quincena" ? "Cada quincena (1 y 16)" : "Cada mes, el día " + (r.dia || 1);
        return cada + " · " + (r.modo === "timbrar" ? "se timbra automáticamente" : "te avisa") + (r.proxima ? " · próxima " + fechaCorta(r.proxima + "T12:00:00") : "");
    }
    function formaRepetir(x) {
        var r = x.recurrente || { activo: true, cada: "mes", dia: 1, modo: "avisar" };
        var dias = r.cada === "semana" ? DIAS.map(function (d, i) { return '<option value="' + i + '"' + (+r.dia === i ? " selected" : "") + ">" + d + "</option>"; }).join("")
            : Array.from({ length: 28 }, function (_, i) { return '<option value="' + (i + 1) + '"' + (+r.dia === i + 1 ? " selected" : "") + ">" + (i + 1) + "</option>"; }).join("");
        return '<div class="fa-repetir" data-rep-id="' + esc(x.id) + '"><label class="fa-campo"><span>Cada</span><select data-rep="cada">' +
            '<option value="semana"' + (r.cada === "semana" ? " selected" : "") + '>Semana</option><option value="quincena"' + (r.cada === "quincena" ? " selected" : "") + '>Quincena</option><option value="mes"' + (r.cada === "mes" ? " selected" : "") + ">Mes</option></select></label>" +
            '<label class="fa-campo"' + (r.cada === "quincena" ? " hidden" : "") + "><span>" + (r.cada === "semana" ? "Día" : "Día del mes") + '</span><select data-rep="dia">' + dias + "</select></label>" +
            '<label class="fa-campo"><span>Ese día</span><select data-rep="modo"><option value="avisar"' + (r.modo !== "timbrar" ? " selected" : "") + '>Avisarme para revisarla</option><option value="timbrar"' + (r.modo === "timbrar" ? " selected" : "") + ">Timbrarla sola</option></select></label>" +
            '<div class="fa-repetir__acc">' + (x.recurrente && x.recurrente.activo ? '<button type="button" class="fa-link fa-link--rojo" data-rep-quitar>Dejar de repetir</button>' : "") +
            '<button type="button" class="fa-btn fa-btn--principal fa-btn--chico" data-rep-guardar>Guardar</button></div>' +
            '<p class="fa-nota">' + (r.modo === "timbrar" ? "Se timbra a las 7 de la mañana con la fecha de ese día, sin preguntarte; si falla, te aparece el aviso en Facturar." : "Ese día te aparece arriba de la factura para abrirla, revisarla y timbrarla.") + "</p></div>";
    }
    async function guardarRepetir(caja, activo) {
        var datos = { activo: activo, cada: caja.querySelector('[data-rep="cada"]').value, dia: +(caja.querySelector('[data-rep="dia"]').value || 1), modo: caja.querySelector('[data-rep="modo"]').value };
        try {
            await enviar("/api/facturacion/borradores/" + caja.dataset.repId + "/recurrente", "PUT", datos);
            F.repitiendo = null; await cargarBorradores(); pintarBorradores(); cargarRecurrentes();
        } catch (e) { aviso(e.message, "error"); }
    }

    /* ---------------------------------------------------- Excel: conceptos de esta factura y facturación masiva */
    async function bajarPlantilla(ruta, boton) {
        var t = boton.textContent; boton.disabled = true; boton.textContent = "Preparando…";
        try {
            var r = await api(ruta + "?rfc=" + encodeURIComponent(F.emisor.rfc));
            var m = /filename="?([^";]+)"?/i.exec(r.headers.get("Content-Disposition") || "");
            Fiscontable.guardarArchivo(await r.blob(), m ? m[1] : "Plantilla.xlsx");
        } catch (e) { aviso(e.message, "error"); }
        boton.disabled = false; boton.textContent = t;
    }

    function zonaArchivo(zona, input, alElegir) {
        input.addEventListener("change", function () { if (this.files[0]) alElegir(this.files[0]); this.value = ""; });
        ["dragenter", "dragover"].forEach(function (ev) { zona.addEventListener(ev, function (e) { e.preventDefault(); zona.classList.add("fa-zona--sobre"); }); });
        ["dragleave", "drop"].forEach(function (ev) { zona.addEventListener(ev, function (e) { e.preventDefault(); zona.classList.remove("fa-zona--sobre"); }); });
        zona.addEventListener("drop", function (e) { var f = e.dataTransfer.files[0]; if (f) alElegir(f); });
    }

    /* Cómo queda cada concepto, para no revolverse: unitario sin IVA, lo que equivale con IVA (como en el ticket),
       importe, descuento, IVA y total. filas: [{descripcion, cantidad, unitario, con_iva, importe, descuento, iva, retenciones, total}] */
    /* 4-dic-2026 (pase 49 Y3): locales = los impuestos locales de la factura (totales.impuestos_locales de la masiva): van
       abajo, después de los totales de los conceptos, con el total de la factura (totalFactura, el del servidor). Sin ellos, la
       tabla de siempre. */
    function tablaDesglose(filas, locales, totalFactura) {
        var n = function (v, dec) { return Number(v || 0).toLocaleString("es-MX", { minimumFractionDigits: dec == null ? 2 : dec, maximumFractionDigits: 6 }); };
        var t = filas.reduce(function (a, x) { a.imp += x.importe; a.desc += x.descuento; a.iva += x.iva; a.ret += x.retenciones; a.total += x.total; return a; }, { imp: 0, desc: 0, iva: 0, ret: 0, total: 0 });
        var conRet = t.ret > 0;
        return '<table class="fa-desglose"><thead><tr><th>Concepto</th><th class="fa-num">Cant.</th><th class="fa-num">P. unitario<small>sin IVA</small></th><th class="fa-num">Equivale<small>con IVA</small></th>' +
            '<th class="fa-num">Importe</th><th class="fa-num">Descuento</th><th class="fa-num">IVA</th>' + (conRet ? '<th class="fa-num">Retenciones</th>' : "") + '<th class="fa-num">Total</th></tr></thead><tbody>' +
            filas.map(function (x) {
                return "<tr><td>" + esc(x.descripcion) + '</td><td class="fa-num">' + n(x.cantidad, 0) + '</td><td class="fa-num">$' + n(x.unitario) + '</td><td class="fa-num"><b>$' + n(x.con_iva) + "</b></td>" +
                    '<td class="fa-num">$' + n(x.importe) + '</td><td class="fa-num">' + (x.descuento ? "−$" + n(x.descuento) : "—") + '</td><td class="fa-num">$' + n(x.iva) + "</td>" +
                    (conRet ? '<td class="fa-num">' + (x.retenciones ? "−$" + n(x.retenciones) : "—") + "</td>" : "") + '<td class="fa-num"><b>' + dinero(x.total) + "</b></td></tr>";
            }).join("") + '</tbody><tfoot><tr><td colspan="4">Totales</td><td class="fa-num">$' + n(t.imp) + '</td><td class="fa-num">' + (t.desc ? "−$" + n(t.desc) : "—") +
            '</td><td class="fa-num">$' + n(t.iva) + "</td>" + (conRet ? '<td class="fa-num">−$' + n(t.ret) + "</td>" : "") + '<td class="fa-num"><b>' + dinero(r2(t.total)) + "</b></td></tr>" +
            filasLocales(locales, totalFactura, conRet ? 8 : 7) + "</tfoot></table>" +
            '<p class="fa-nota">«Equivale con IVA» es el precio unitario con IVA, antes del descuento: compáralo con el de tu ticket.</p>';
    }

    /* Las líneas locales al pie del desglose: «Retención local · ISN Quintana Roo 3.00% sobre $240,000.00» y el total con ellas */
    function filasLocales(locales, total, columnas) {
        if (!(locales || []).length) return "";
        return locales.map(function (x) {
            return '<tr class="fa-desglose__local"><td colspan="' + columnas + '">' + (x.tipo === "traslado" ? "Traslado local" : "Retención local") + " · " + esc(x.nombre) + " " + esc(x.tasa) +
                "% sobre " + dinero(x.base) + '</td><td class="fa-num">' + (x.tipo === "traslado" ? "" : "−") + dinero(x.importe) + "</td></tr>";
        }).join("") + (total != null ? '<tr><td colspan="' + columnas + '">Total de la factura</td><td class="fa-num"><b>' + dinero(total) + "</b></td></tr>" : "");
    }

    function modoResultado(dlg, hay) {
        dlg.querySelectorAll(".fa-pasos-excel, .fa-zona").forEach(function (x) { x.hidden = hay; });
        var otro = dlg.querySelector(".fa-otro-archivo");
        if (otro) otro.hidden = !hay;
    }

    function abrirExcel() {
        F.xe = null; $("xe-resultado").hidden = true; $("btn-xe-ok").disabled = true; $("btn-xe-ok").textContent = "Agregar conceptos";
        modoResultado($("dlg-excel"), false);
        if (!$("dlg-excel").open) $("dlg-excel").showModal();
    }

    async function leerExcelConceptos(archivo) {
        var caja = $("xe-resultado");
        caja.hidden = false; caja.innerHTML = '<p class="fa-nota">Leyendo ' + esc(archivo.name) + "…</p>";
        var cuerpo = new FormData(); cuerpo.append("rfc", F.emisor.rfc); cuerpo.append("archivo", archivo);
        try {
            var r = await json("/api/facturacion/excel/conceptos", { method: "POST", body: cuerpo });
            F.xe = r;
            modoResultado($("dlg-excel"), true);
            var lista = function (xs, clase) { return xs.length ? '<ul class="fa-xe-lista ' + clase + '">' + xs.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul>" : ""; };
            var np = r.productos_nuevos || [];
            caja.innerHTML = (np.length ? '<label class="fa-interruptor fa-conf-pref" style="margin-bottom:10px"><input type="checkbox" id="xe-guardar-prod" checked> Guardar en tu catálogo ' +
                    np.filter(function (x) { return x.accion === "nuevo"; }).length + " producto(s) nuevo(s) y corregir " + np.filter(function (x) { return x.accion !== "nuevo"; }).length + " de la hoja «Productos nuevos»</label>" : "") +
                '<p class="fa-xe-ok">' + (r.conceptos.length ? "✓ " + r.conceptos.length + " concepto" + (r.conceptos.length === 1 ? "" : "s") + " listo" + (r.conceptos.length === 1 ? "" : "s") + " para agregar" : "No hay conceptos que agregar") + "</p>" +
                (r.avisos.length ? '<p class="fa-nota" style="margin-top:8px"><b>Entran, pero revisa:</b></p>' + lista(r.avisos, "fa-xe-aviso") : "") +
                (r.errores.length ? '<p class="fa-nota" style="margin-top:8px"><b>Estos renglones no entraron:</b></p>' + lista(r.errores, "fa-xe-mal") : "");
            if (r.conceptos.length) {
                caja.innerHTML += tablaDesglose(r.conceptos.map(function (c0) {
                    var c = Object.assign(conceptoVacio(), c0, { seis: !!c0.seis_decimales }), t = totalConcepto(c), x = tasas(c);
                    return { descripcion: c.descripcion, cantidad: num(c.cantidad), unitario: num(c.valor_unitario), con_iva: r2(num(c.valor_unitario) * (1 + x.t)),
                             importe: t.importeExacto, descuento: num(c.descuento), iva: t.iva, retenciones: t.ret, total: t.total };
                }));
            }
            $("btn-xe-ok").disabled = !r.conceptos.length;
            $("btn-xe-ok").textContent = r.conceptos.length ? "Agregar " + r.conceptos.length + " concepto" + (r.conceptos.length === 1 ? "" : "s") : "Agregar conceptos";
        } catch (e) { caja.innerHTML = '<p class="fa-error">' + esc(e.message) + "</p>"; }
    }

    async function guardarAltasProductos(lista) {
        if (!lista || !lista.length) return;
        var r = await enviar("/api/facturacion/productos/lote", "POST", { rfc: F.emisor.rfc, productos: lista });
        await cargarProductos();
        if (r.errores.length) aviso("Productos: " + r.guardados + " guardados; " + r.errores.slice(0, 2).join(" · "), "alerta");
    }

    async function agregarExcel() {
        if (!F.xe || !F.xe.conceptos.length) return;
        if ($("xe-guardar-prod") && $("xe-guardar-prod").checked) {
            try { await guardarAltasProductos(F.xe.productos_nuevos); } catch (e) { aviso(e.message, "error"); }
        }
        var nuevos = F.xe.conceptos.map(function (c) { return Object.assign(conceptoVacio(), c, { seis: !!c.seis_decimales }); });
        agregarConceptos(nuevos, true);
        pintarConceptos();
        $("dlg-excel").close();
        aviso("✓ Se agregaron " + nuevos.length + " concepto" + (nuevos.length === 1 ? "" : "s") + " desde Excel." + (F.xe.avisos.length ? " Completa la clave del SAT de los que se abrieron." : ""));
    }

    function abrirMasiva() {
        F.xm = null; F.xmArchivo = null; F.xmResp = null;
        ["xm-resumen", "xm-tabla", "xm-error", "xm-leimos", "xm-preguntas"].forEach(function (id) { $(id).hidden = true; });
        $("btn-xm-ok").disabled = true; $("btn-xm-ok").textContent = "Guardar como prefacturas";
        $("btn-xm-timbrar").disabled = true; $("btn-xm-timbrar").textContent = "Timbrar";
        $("dlg-masiva").querySelector("[data-cerrar]").textContent = "Cancelar";
        $("xm-loc-nota").hidden = !locUsa();        // 4-dic-2026 (pase 49 Y3): su plantilla trae las columnas de impuesto local
        modoResultado($("dlg-masiva"), false);
        if (!$("dlg-masiva").open) $("dlg-masiva").showModal();
    }

    /* 4-dic-2026 (pase 49 D4): al subir un archivo nuevo se empieza sin respuestas; al contestar algo arriba se vuelve a leer el
       MISMO archivo con lo contestado (otraVez). Lo contestado también se recuerda en el servidor para la próxima. */
    async function leerMasiva(archivo, otraVez) {
        if (!otraVez) { F.xmArchivo = archivo; F.xmResp = { formas: {}, productos: {} }; }
        $("xm-error").hidden = true;
        $("xm-resumen").hidden = false; $("xm-resumen").textContent = (otraVez ? "Revisando otra vez " : "Leyendo y revisando cada factura de ") + archivo.name + "…";
        if (!otraVez) { $("xm-tabla").hidden = true; $("xm-leimos").hidden = true; $("xm-preguntas").hidden = true; }
        var cuerpo = new FormData(); cuerpo.append("rfc", F.emisor.rfc); cuerpo.append("archivo", archivo);
        cuerpo.append("respuestas", JSON.stringify(F.xmResp || {}));
        /* 4-dic-2026 (revisión D4): si se contesta otra cosa mientras se lee, solo vale la última lectura (una respuesta vieja
           que llegara después enseñaría y dejaría timbrar facturas armadas con lo de antes) */
        var vez = F.xmVez = (F.xmVez || 0) + 1;
        try {
            var r = await json("/api/facturacion/excel/masiva", { method: "POST", body: cuerpo });
            if (vez !== F.xmVez) return;
            F.xm = r.facturas;
            modoResultado($("dlg-masiva"), true);
            pintarLeimos(r.columnas || [], archivo.name, r.facturas.length);
            pintarPreguntas(r.preguntas || {});
            /* 22-nov-2026 (auditoría, factura-1): las que ya salieron (misma empresa, número de «Factura», cliente, mes y total)
               vienen marcadas del servidor y no se ofrecen; las parecidas (mismo número y cliente, otro total) solo si se pide. */
            var yaT = r.facturas.filter(yaSalio), malas = r.facturas.filter(function (f) { return f.errores.length && !yaSalio(f); });
            /* 7-dic-2026 (el dueño: «el precio sí debe traerlo aunque ya esté en el catálogo»): la que tiene un renglón sin precio ni
               total no se guarda ni como «por corregir»: se corrige el Excel */
            var guardables = malas.filter(function (f) { return !f.corregir_excel; });
            var faltan = r.facturas.filter(function (f) { return !f.errores.length && !yaSalio(f) && falta(f); });
            var parecidas = r.facturas.filter(function (f) { return !f.errores.length && !yaSalio(f) && !falta(f) && f.parecida; });
            var buenas = r.facturas.filter(function (f) { return !f.errores.length && !yaSalio(f) && !falta(f) && !f.parecida; });
            var total = buenas.reduce(function (a, f) { return a + (f.total || 0); }, 0);
            F.xmAltas = { productos: r.productos_nuevos || [], clientes: r.clientes_nuevos || [] };
            var cuenta = function (xs, que) { var n = xs.filter(function (x) { return x.accion === "nuevo"; }).length, c = xs.length - n; return (n ? n + " " + que + (n === 1 ? " nuevo" : "s nuevos") : "") + (n && c ? " y " : "") + (c ? c + " por corregir" : ""); };
            var altas = [F.xmAltas.productos.length ? cuenta(F.xmAltas.productos, "producto") : "", F.xmAltas.clientes.length ? cuenta(F.xmAltas.clientes, "receptor") : ""].filter(Boolean);
            $("xm-resumen").innerHTML = "<b>" + r.facturas.length + " factura" + (r.facturas.length === 1 ? "" : "s") + " en el archivo:</b> " +
                (yaT.length ? yaT.length + " ya timbrada" + (yaT.length === 1 ? "" : "s") + " (no se vuelve" + (yaT.length === 1 ? "" : "n") + " a timbrar) · " : "") +
                buenas.length + " nueva" + (buenas.length === 1 ? "" : "s") + " lista" + (buenas.length === 1 ? "" : "s") + " (" + dinero(total) + ")" +
                (faltan.length ? " · " + faltan.length + " espera" + (faltan.length === 1 ? "" : "n") + " tu respuesta arriba" : "") +
                (parecidas.length ? " · " + parecidas.length + " parecida" + (parecidas.length === 1 ? "" : "s") + " a otra ya timbrada" : "") +
                (malas.length ? " y " + malas.length + " con algo que corregir en el Excel." : ".") +
                (parecidas.length ? '<label class="fa-interruptor fa-conf-pref" style="margin-top:10px;display:flex"><input type="checkbox" id="xm-parecidas"> Timbrar también ' +
                    (parecidas.length === 1 ? "la que se parece" : "las " + parecidas.length + " que se parecen") + " a una ya timbrada (mismo número de «Factura» y cliente; en la tabla dice cuál). Si es la misma, no; si es la misma corregida, cancela antes la anterior.</label>" : "") +
                (altas.length ? '<label class="fa-interruptor fa-conf-pref" style="margin-top:10px;display:flex"><input type="checkbox" id="xm-guardar-altas" checked> Guardar en tu catálogo y en sus receptores: ' + esc(altas.join(" · ")) + "</label>" : "") +
                (guardables.length ? '<label class="fa-interruptor fa-conf-pref" style="margin-top:10px;display:flex"><input type="checkbox" id="xm-con-errores" checked> Guardar también ' +
                    (guardables.length === 1 ? "la que tiene errores como prefactura" : "las " + guardables.length + " con errores como prefacturas") + " «por corregir» (con lo que sí entró y los renglones a revisar), para terminarlas aquí en la web</label>" : "") +
                (r.errores_catalogo.length ? '<ul class="fa-xe-lista fa-xe-mal">' + r.errores_catalogo.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul>" : "");
            $("xm-filas").innerHTML = r.facturas.map(function (f) {
                var fecha = f.captura.fecha ? fechaCorta(f.captura.fecha + ":00") + " " + f.captura.fecha.slice(11, 16) : "Al timbrar";
                var monto = f.total != null ? dinero(f.total) : f.total_archivo != null ? dinero(f.total_archivo) + "<small>del archivo</small>" : "—";
                return '<tr data-xm="' + esc(f.clave) + '" class="' + (f.errores.length && !yaSalio(f) ? "fa-fila-mal" : "") + '"><td><b>' + esc(f.clave) + "</b></td><td>" + esc(f.cliente.nombre || "—") + "<small>" + esc(f.cliente.rfc || "") + "</small></td>" +
                    "<td>" + esc(fecha) + (f.vence ? "<small>timbrar antes del " + esc(fechaCorta(f.vence + ":00") + " " + f.vence.slice(11, 16)) + "</small>" : "") + "</td>" +
                    '<td class="fa-num">' + f.conceptos + '</td><td class="fa-num">' + monto + (f.nota ? "<small>" + esc(f.nota) + "</small>" : "") +
                    /* 4-dic-2026 (pase 49 Y3): el impuesto local que ya cuenta en ese total */
                    ((f.totales || {}).impuestos_locales || []).map(function (x) { return "<small>" + esc(x.nombre) + " " + esc(x.tasa) + "%: " + (x.tipo === "traslado" ? "+" : "−") + dinero(x.importe) + "</small>"; }).join("") +
                    (f.desglose ? '<button type="button" class="fa-link" data-desglose="' + esc(f.clave) + '">Ver desglose</button>' : "") + "</td><td data-estado>" +
                    (f.ya_timbrada ? '<span class="fa-estado-ok">Ya timbrada (' + esc(sf(f.ya_timbrada)) + ")</span><small>No se vuelve a timbrar.</small>"
                        : f.revisando ? '<span class="fa-estado-revisando">Revisando con el PAC si se timbró (' + esc(sf(f.revisando)) + ").<br><b>No la vuelvas a timbrar.</b></span>"
                        : f.errores.length ? '<span class="fa-estado-mal">' + f.errores.concat(f.pendientes || []).map(esc).join("<br>") + "</span>" +
                            (f.corregir_excel ? "<small>Corrige el Excel y vuelve a subirlo.</small>" : "")
                        : falta(f) ? '<span class="fa-estado-revisando">' + f.pendientes.map(esc).join("<br>") + "</span>"
                        : f.parecida ? '<span class="fa-estado-revisando">Parecida a la ' + esc(sf(f.parecida)) + "</span>" : '<span class="fa-estado-ok">✓ Lista</span>') +
                    ((f.avisos || []).length ? '<small class="fa-xe-aviso">' + f.avisos.map(esc).join("<br>") + "</small>" : "") + "</td></tr>";
            }).join("");
            $("xm-tabla").hidden = false;
            if ($("xm-parecidas")) $("xm-parecidas").addEventListener("change", contarMasiva);
            if ($("xm-con-errores")) $("xm-con-errores").addEventListener("change", contarMasiva);
            contarMasiva();
        } catch (e) {
            if (vez !== F.xmVez) return;
            $("xm-resumen").hidden = true; $("xm-error").textContent = e.message; $("xm-error").hidden = false;
            if (otraVez) contarMasiva();
        }
    }

    /* 4-dic-2026 (pase 49 D4): le falta una respuesta de arriba (para quién son, «Tarjeta», un producto, un receptor…) */
    function falta(f) { return !!(f.pendientes && f.pendientes.length); }

    /* «Así leímos tus columnas»: encabezado del archivo → lo que se tomó de ahí (las que no se usan, en gris) */
    function pintarLeimos(columnas, nombre, n) {
        var p = $("xm-leimos");
        p.innerHTML = "<b>" + esc(nombre) + "</b> · " + n + " factura" + (n === 1 ? "" : "s") + ". <span class=\"fa-xm-leimos__t\">Así leímos tus columnas:</span> " +
            columnas.map(function (c) {
                return '<span class="fa-xm-col' + (c.campo ? "" : " fa-xm-col--no") + '">' + esc(c.encabezado) + (c.encabezado === c.como ? "" : " → <b>" + esc(c.como) + "</b>") + "</span>";
            }).join(" ");
        p.hidden = !columnas.length;
    }

    /* Las preguntas que el archivo no contesta, una tarjeta por cada una. Las ya contestadas (ahora o la vez pasada) se quedan
       a la vista, más discretas, para poder cambiarlas. */
    function pintarPreguntas(pr) {
        var caja = $("xm-preguntas"), h = [];
        var tarjeta = function (falta, titulo, cuerpo, recordado, ancha) {
            return '<div class="fa-xm-preg' + (falta ? " fa-xm-preg--falta" : "") + (ancha ? " fa-xm-preg--ancha" : "") + '"><p class="fa-xm-preg__t">' + titulo + "</p>" + cuerpo +
                (recordado ? '<small class="fa-xm-preg__nota">Lo contestaste antes.</small>' : "") + "</div>";
        };
        var opciones = function (tipo, clave, elegido, ops) {
            return '<div class="fa-tipo fa-tipo--chico">' + ops.map(function (o) {
                return '<button type="button" data-xm-resp="' + tipo + '" data-xm-clave="' + esc(clave) + '" data-xm-v="' + o[0] + '" aria-pressed="' + (elegido === o[0]) + '"><b>' + esc(o[1]) + "</b></button>";
            }).join("") + "</div>";
        };
        if (pr.cliente) {
            var c = pr.cliente;
            h.push(tarjeta(!c.elegido, "¿Para quién son?", selectorXm("cliente", "", c.elegido ? (c.nombre || c.elegido) + " · " + c.elegido : "Elegir receptor"), c.recordado));
        }
        (pr.formas || []).forEach(function (x) {
            h.push(tarjeta(!x.elegido, "«" + esc(x.texto) + "» es", opciones("forma", x.clave, x.elegido, [["04", "Tarjeta de crédito (04)"], ["28", "Tarjeta de débito (28)"]]), x.recordado));
        });
        if (pr.precio_iva) {
            var pi = pr.precio_iva;
            h.push(tarjeta(!pi.elegido, "Tu columna «" + esc(pi.columna) + "», ¿ya trae IVA?", opciones("precio", pi.clave || "", pi.elegido, [["con", "Sí, con IVA"], ["sin", "No, sin IVA"]]), pi.recordado));
        }
        /* Revisión 4-dic-2026: «Descuento» a secas no se adivina: % o pesos, una vez por encabezado */
        if (pr.descuento) {
            var pd = pr.descuento;
            h.push(tarjeta(!pd.elegido, "Tu columna «" + esc(pd.columna) + "», ¿viene en % o en pesos?", opciones("descuento", pd.clave || "", pd.elegido, [["pct", "En %"], ["pesos", "En pesos"]]), pd.recordado));
        }
        var prods = pr.productos || [], sin = prods.filter(function (x) { return !x.elegido; }).length;
        if (prods.length) {
            h.push(tarjeta(!!sin, sin ? sin + " producto" + (sin === 1 ? " no está" : "s no están") + " en tu catálogo" : "Productos relacionados con tu catálogo",
                prods.map(function (x) {
                    return '<div class="fa-xm-prod"><div class="fa-xm-prod__txt"><b>' + esc(x.texto) + "</b><small>Renglón " + x.renglones.join(", ") + (x.recordado ? " · lo relacionaste antes" : "") + "</small></div>" +
                        selectorXm("producto", x.clave, x.elegido ? (x.elegido_nombre || "Producto del catálogo") : "Elegir de tu catálogo") +
                        '<button type="button" class="fa-link" data-xm-alta-prod="' + esc(x.clave) + '" data-xm-texto="' + esc(x.texto) + '">o darlo de alta</button></div>';
                }).join(""), false, true));
        }
        (pr.clientes || []).forEach(function (x) {
            var reg = (F.cfg.catalogos || {}).regimenes || {};
            h.push(tarjeta(true, "El receptor " + esc(x.rfc) + " no está en tus receptores",
                '<button type="button" class="fa-link" data-xm-alta-cli="' + esc(x.rfc) + '">Darlo de alta</button>' +
                '<div class="fa-xm-alta" data-xm-form="' + esc(x.rfc) + '" hidden><div class="fa-rejilla">' +
                '<label class="fa-campo fa-c3"><span>Nombre o razón social</span><input data-a="nombre" maxlength="300"></label>' +
                '<label class="fa-campo fa-c1"><span>C.P.</span><input data-a="cp" inputmode="numeric" maxlength="5"></label>' +
                '<label class="fa-campo fa-c2"><span>Régimen</span><select data-a="regimen"><option value="">Elige…</option>' +
                Object.keys(reg).map(function (k) { return '<option value="' + esc(k) + '">' + esc(k + " · " + reg[k]) + "</option>"; }).join("") + "</select></label></div>" +
                '<p class="fa-error" data-a="error" hidden></p><button type="button" class="fa-btn fa-btn--principal fa-btn--chico" data-xm-guardar-cli="' + esc(x.rfc) + '">Guardar receptor</button></div>', false, true));
        });
        caja.innerHTML = h.join("");
        caja.hidden = !h.length;
    }

    /* Selector con búsqueda (el mismo de «Elegir receptor»): sus receptores o su catálogo. La lista se arma al abrirlo. */
    function selectorXm(tipo, clave, texto) {
        return '<div class="fa-selector fa-xm-sel" data-xm-tipo="' + tipo + '" data-xm-clave="' + esc(clave) + '"><button type="button" class="fa-selector__boton" data-xm-abrir>' +
            "<span>" + esc(texto) + '</span><span aria-hidden="true">▾</span></button><div class="fa-selector__panel" hidden>' +
            '<input type="search" class="fa-buscar" data-xm-buscar placeholder="' + (tipo === "cliente" ? "Nombre o RFC…" : "Nombre o código…") + '" autocomplete="off">' +
            '<div class="fa-selector__lista" data-xm-lista></div></div></div>';
    }

    function listaXm(sel) {
        var tipo = sel.dataset.xmTipo, q = sel.querySelector("[data-xm-buscar]").value.trim().toLowerCase();
        var items = tipo === "cliente"
            ? [{ v: "XAXX010101000", b: "Público en general", s: "XAXX010101000 · factura global" }].concat((F.receptores || []).filter(function (r) { return !r.residencia; }).map(function (r) {
                return { v: r.clave || r.rfc, b: r.nombre || r.rfc, s: r.rfc + (r.cp ? " · C.P. " + r.cp : "") };
            }))
            : (F.productos || []).map(function (p) { return { v: p.id, b: p.nombre, s: [p.codigo, p.clave_prod + " · " + p.clave_unidad, textoImpuesto(p)].filter(Boolean).join(" · ") }; });
        var lista = items.filter(function (x) { return !q || (x.b + " " + x.s).toLowerCase().indexOf(q) !== -1; }).slice(0, 80);
        sel.querySelector("[data-xm-lista]").innerHTML = lista.length ? lista.map(function (x) {
            return '<button type="button" class="fa-opcion" data-xm-elegir="' + esc(x.v) + '"><span class="fa-opcion__ini">' + esc((x.b || "·").charAt(0)) + "</span><span><b>" + esc(x.b) + "</b><small>" + esc(x.s) + "</small></span></button>";
        }).join("") : '<p class="fa-vacio-chico">' + (items.length ? "Nada coincide." : tipo === "cliente" ? "Todavía no hay receptores guardados." : "Tu catálogo está vacío: dalo de alta.") + "</p>";
    }

    /* Contestar: vale para esta lectura y se recuerda para la próxima (si la persona solo consulta, vale solo esta vez) */
    async function contestarXm(tipo, clave, valor) {
        if (!F.xmArchivo || F.xmCorriendo) return;
        var r = F.xmResp, m = {};
        if (tipo === "cliente") { r.cliente = valor; m.cliente = valor; }
        else if (tipo === "precio") { r.precio_iva = valor; m.precios = {}; m.precios[clave] = valor; }      // se recuerda por encabezado
        else if (tipo === "descuento") { r.descuento = valor; m.descuentos = {}; m.descuentos[clave] = valor; }
        else if (tipo === "forma") { r.formas[clave] = valor; m.formas = {}; m.formas[clave] = valor; }
        else if (tipo === "producto") { r.productos[clave] = valor; m.productos = {}; m.productos[clave] = valor; }
        $("btn-xm-ok").disabled = true; $("btn-xm-timbrar").disabled = true;
        enviar("/api/facturacion/excel/memoria", "PUT", Object.assign({ rfc: F.emisor.rfc }, m)).catch(function () {});
        await leerMasiva(F.xmArchivo, true);
    }

    function preguntasXm(ev) {
        var t = ev.target, b;
        if ((b = t.closest("[data-xm-abrir]"))) {
            var sel = b.closest(".fa-xm-sel"), panel = sel.querySelector(".fa-selector__panel"), abrir = panel.hidden;
            $("xm-preguntas").querySelectorAll(".fa-xm-sel .fa-selector__panel").forEach(function (x) { x.hidden = true; });
            panel.hidden = !abrir;
            fijarAlto(sel.querySelector("[data-xm-lista]"), false);
            if (abrir) { sel.querySelector("[data-xm-buscar]").value = ""; listaXm(sel); fijarAlto(sel.querySelector("[data-xm-lista]")); setTimeout(function () { sel.querySelector("[data-xm-buscar]").focus(); }, 30); }
            return;
        }
        if ((b = t.closest("[data-xm-elegir]"))) {
            var s2 = b.closest(".fa-xm-sel");
            s2.querySelector(".fa-selector__panel").hidden = true;
            contestarXm(s2.dataset.xmTipo, s2.dataset.xmClave, b.dataset.xmElegir);
            return;
        }
        if ((b = t.closest("[data-xm-resp]"))) { if (b.getAttribute("aria-pressed") !== "true") contestarXm(b.dataset.xmResp, b.dataset.xmClave, b.dataset.xmV); return; }
        if ((b = t.closest("[data-xm-alta-prod]"))) {
            /* «Darlo de alta»: el mismo alta de producto de Facturar, con el nombre del archivo. Al guardarlo se relaciona solo. */
            var clave = b.dataset.xmAltaProd;
            abrirProducto(null);
            $("pr-nombre").value = b.dataset.xmTexto || "";
            F.prDespues = function (p) { if (p && p.id) contestarXm("producto", clave, p.id); };
            return;
        }
        if ((b = t.closest("[data-xm-alta-cli]"))) {
            var form = $("xm-preguntas").querySelector('[data-xm-form="' + CSS.escape(b.dataset.xmAltaCli) + '"]');
            form.hidden = !form.hidden;
            if (!form.hidden) form.querySelector('[data-a="nombre"]').focus();
            return;
        }
        if ((b = t.closest("[data-xm-guardar-cli]"))) { guardarReceptorXm(b); }
    }

    async function guardarReceptorXm(b) {
        var form = b.closest(".fa-xm-alta"), v = function (k) { return form.querySelector('[data-a="' + k + '"]').value.trim(); }, err = form.querySelector('[data-a="error"]');
        if (!v("nombre") || !/^\d{5}$/.test(v("cp")) || !v("regimen")) { err.textContent = "Escribe su nombre, su C.P. (5 números) y su régimen, como vienen en su constancia."; err.hidden = false; return; }
        b.disabled = true; err.hidden = true;
        try {
            await enviar("/api/facturacion/receptores", "PUT", { rfc_emisor: F.emisor.rfc, rfc: b.dataset.xmGuardarCli, nombre: v("nombre").toUpperCase(), cp: v("cp"), regimen: v("regimen") });
            await cargarReceptores();
            await leerMasiva(F.xmArchivo, true);
        } catch (e) { err.textContent = e.message; err.hidden = false; b.disabled = false; }
    }

    async function guardarAltasExcel() {
        if (!$("xm-guardar-altas") || !$("xm-guardar-altas").checked || !F.xmAltas) return;
        await guardarAltasProductos(F.xmAltas.productos);
        if (F.xmAltas.clientes.length) { await enviar("/api/facturacion/receptores/lote", "POST", { rfc: F.emisor.rfc, clientes: F.xmAltas.clientes }); cargarReceptores(); }
        F.xmAltas = null;
    }

    /* 22-nov-2026 (factura-1): ya salió (o se está revisando con el PAC si salió): no se ofrece de nuevo */
    function yaSalio(f) { return !!(f.ya_timbrada || f.revisando); }
    function sf(x) { return x ? (x.serie ? x.serie + "-" : "") + (x.folio == null ? "" : x.folio) : ""; }
    /* Las que se timbran (o se guardan): sin errores, que no hayan salido, y las parecidas solo si se marcó la casilla */
    function listasMasiva() {
        var conParecidas = !!($("xm-parecidas") && $("xm-parecidas").checked);
        return (F.xm || []).filter(function (f) { return !f.errores.length && !yaSalio(f) && !falta(f) && (!f.parecida || conParecidas); });
    }
    function contarMasiva() {
        if (F.xmCorriendo) return;
        var n = listasMasiva().length, m = porCorregir().length;
        $("btn-xm-timbrar").disabled = !n;
        $("btn-xm-timbrar").textContent = n ? "Timbrar " + n + " factura" + (n === 1 ? "" : "s") : "Timbrar";
        $("btn-xm-ok").disabled = !(n || m);
        $("btn-xm-ok").textContent = n ? "Solo guardar como prefactura" + (n === 1 ? "" : "s") : "Guardar como prefacturas por corregir";
        if (!n && !m && (F.xm || []).some(function (f) { return yaSalio(f) || falta(f); })) { $("btn-xm-ok").textContent = "Guardar como prefacturas"; }
    }
    /* Una factura del Excel. Pasa por la misma revisión de parecidas que la factura suelta: si el servidor pregunta
       «¿de verdad es otra?», se le pregunta a la persona (antes se mandaba siempre «confirmar_duplicado»). */
    async function timbrarFilaMasiva(f) {
        var cap = Object.assign({}, f.captura);
        /* Hasta dos preguntas, cada una una vez (como la factura suelta): la del corte (etapa 6; revisión: antes caía en «¿de verdad es
           otra factura?» y, al aceptar, el servidor la volvía a rechazar: el Excel no se podía timbrar) y la de las parecidas. */
        for (var vuelta = 0; ; vuelta++) {
            try { return await timbrarConTurno(cap); }
            catch (e) {
                if (vuelta < 2 && pideCorte(e) && !cap.confirmo_corte) {
                    if (!(await Fiscontable.preguntar("Factura «" + f.clave + "» del Excel: " + e.message))) { e.saltada = true; e.message = "revisa Emitidas (y el portal del SAT) antes de repetirla."; throw e; }
                    cap.confirmo_corte = true;
                    continue;
                }
                if (vuelta >= 2 || cap.confirmar_duplicado || pideCorte(e) || sinConfirmar(e) || e.status !== 409) throw e;
                if (!(await Fiscontable.preguntar("Factura «" + f.clave + "» del Excel: " + e.message + "\n\nAcepta solo si de verdad es otra factura."))) { e.saltada = true; throw e; }
                cap.confirmar_duplicado = true;
            }
        }
    }
    /* 23-nov-2026 (factura-6): si otra persona está timbrando esa empresa y el PAC va lento, el servidor contesta «turno
       ocupado» sin mandar nada al SAT: la masiva espera unos segundos y lo vuelve a intentar (hasta 3 veces). */
    async function timbrarConTurno(cap) {
        for (var vez = 0; ; vez++) {
            try { return await enviar("/api/facturacion/timbrar", "POST", { rfc: F.emisor.rfc, captura: cap }); }
            catch (e) {
                if (e.estado !== "turno_ocupado" || vez >= 2) throw e;
                await new Promise(function (ok) { setTimeout(ok, 8000); });
            }
        }
    }

    /* Timbrar de una vez las que estén bien, una por una. Cada una lleva su clave por contenido: si el Excel se vuelve a
       subir, las que ya salieron se marcan «Ya timbrada». La que el PAC rechace se queda como prefactura con el motivo;
       la que no tuvo respuesta (sin internet, error del servidor) NO: puede haberse timbrado, y la corrida se detiene. */
    async function timbrarMasiva() {
        var buenas = listasMasiva();
        if (!buenas.length || faltaManifiesto()) return;
        var total = buenas.reduce(function (a, f) { return a + (f.total || 0); }, 0);
        if (!(await Fiscontable.preguntar("¿Timbrar " + buenas.length + " factura" + (buenas.length === 1 ? "" : "s") + " por " + dinero(total) + "?" +
                     (F.cfg.produccion ? "\n\nSe mandan al SAT y gastan " + buenas.length + " timbre" + (buenas.length === 1 ? "" : "s") + " de la empresa." : "\n\nModo de pruebas: no gasta timbres.") +
                     "\nLas que fallen quedan como prefactura."))) return;
        var bT = $("btn-xm-timbrar"), bG = $("btn-xm-ok");
        bT.disabled = true; bG.disabled = true; F.xmCorriendo = true;
        try { await guardarAltasExcel(); } catch (e) { aviso(e.message, "error"); }
        var bien = 0, mal = 0, revisando = 0, saltadas = 0, detenida = null;
        for (var i = 0; i < buenas.length; i++) {
            var f = buenas[i], celda = document.querySelector('[data-xm="' + CSS.escape(f.clave) + '"] [data-estado]');
            bT.textContent = "Timbrando " + (i + 1) + " de " + buenas.length + "…";
            if (celda) celda.innerHTML = '<span class="fa-nota">Timbrando…</span>';
            try {
                var r = await timbrarFilaMasiva(f);
                bien++; f.errores = ["timbrada"];
                if (celda) celda.innerHTML = '<span class="fa-estado-ok">✓ ' + esc((r.serie ? r.serie + "-" : "") + r.folio) + (r.repetido ? " (ya estaba)" : "") + "</span>";
            } catch (e) {
                if (sinConfirmar(e)) {      // no se sabe si se timbró: NO se guarda como prefactura (se volvería a timbrar)
                    revisando++; f.errores = ["timbrada"];
                    if (celda) celda.innerHTML = '<span class="fa-estado-revisando">Revisando con el PAC si se timbró.<br><b>No la vuelvas a timbrar.</b></span>';
                    continue;
                }
                if (e.saltada) {            // la persona dijo que no es otra: ni se timbra ni queda como prefactura
                    saltadas++; f.errores = ["timbrada"];
                    if (celda) celda.innerHTML = '<span class="fa-estado-mal">No se timbró: ' + esc(e.message) + "</span>";
                    continue;
                }
                if (e.estado === "turno_ocupado") {     // no se mandó nada al SAT: se detiene sin dar nada por timbrado
                    detenida = f; f.errores = ["timbrada"]; f.porTurno = true;
                    if (celda) celda.innerHTML = '<span class="fa-estado-revisando"><b>No se mandó: el servicio de timbrado va lento.</b></span>';
                    for (var k = i + 1; k < buenas.length; k++) {
                        var c3 = document.querySelector('[data-xm="' + CSS.escape(buenas[k].clave) + '"] [data-estado]');
                        if (c3) c3.innerHTML = '<span class="fa-nota">No se intentó.</span>';
                    }
                    break;
                }
                if (!e.status || e.status >= 500) {     // sin respuesta (red, 5xx, 524): pudo timbrarse. No es prefactura
                    f.errores = ["timbrada"]; detenida = f;
                    if (celda) celda.innerHTML = '<span class="fa-estado-revisando"><b>Sin respuesta: revisa Emitidas antes de reintentar.</b></span>';
                    for (var j = i + 1; j < buenas.length; j++) {
                        var c2 = document.querySelector('[data-xm="' + CSS.escape(buenas[j].clave) + '"] [data-estado]');
                        if (c2) c2.innerHTML = '<span class="fa-nota">No se intentó.</span>';
                    }
                    break;
                }
                mal++; f.errores = [e.message];
                try { await enviar("/api/facturacion/borradores", "POST", { rfc: F.emisor.rfc, nombre: "Excel · " + f.clave + " · " + (f.cliente.nombre || f.cliente.rfc), captura: f.captura, total: f.total }); } catch (e2) { /* se ve en la tabla */ }
                if (celda) celda.innerHTML = '<span class="fa-estado-mal">' + esc(e.message) + "<br><b>Quedó como prefactura.</b></span>";
            }
        }
        var corregir = 0;
        try { corregir = await guardarPorCorregir(); } catch (e) { aviso(e.message, "error"); }
        F.xmCorriendo = false;
        bT.textContent = "Listo"; $("dlg-masiva").querySelector("[data-cerrar]").textContent = "Cerrar";
        $("xm-resumen").innerHTML = "<b>Listo:</b> " + bien + " timbrada" + (bien === 1 ? "" : "s") + (mal ? " y " + mal + " con error al timbrar (quedaron como prefactura)." : ".") +
            (revisando ? " " + revisando + " se está" + (revisando === 1 ? "" : "n") + " revisando con el PAC (aparecen en Emitidas en unos minutos; no las vuelvas a timbrar)." : "") +
            (saltadas ? " " + saltadas + " no se timbr" + (saltadas === 1 ? "ó" : "aron") + " porque se parecía" + (saltadas === 1 ? "" : "n") + " a otra ya timbrada." : "") +
            (corregir ? " " + corregir + " quedaron en Prefacturas «por corregir»." : "") + (bien ? " Las timbradas ya están en Emitidas." : "") +
            (detenida && detenida.porTurno ? "<br><b>Se detuvo en la «" + esc(detenida.clave) + "»: el servicio de timbrado va lento y esa no se mandó.</b> " +
                "Vuelve a subir el archivo en unos minutos: las que sí salieron aparecen como «Ya timbrada» y no se repiten." :
             detenida ? "<br><b>Se detuvo en la «" + esc(detenida.clave) + "»: no llegó respuesta del servidor.</b> Revisa Emitidas antes de reintentar: " +
                "si vuelves a subir el archivo, las que sí salieron aparecen como «Ya timbrada» y no se repiten." : "");
        cargarEmitidas(); cargarBorradores(); cargarRecurrentes();
        if (F.cfg.produccion) json("/api/facturacion/config").then(function (c) { F.cfg.empresas = c.empresas; F.emisor = c.empresas.filter(function (x) { return x.rfc === F.emisor.rfc; })[0] || F.emisor; pintarEmisor(); }).catch(function () {});
    }

    function porCorregir() {
        if (!$("xm-con-errores") || !$("xm-con-errores").checked) return [];
        /* 4-dic-2026 (revisión D4): la que espera una respuesta de arriba tampoco entra aquí (decisión 7 de la entrega) */
        /* 7-dic-2026: la que le falta el precio a un renglón tampoco (se corrige el Excel; ver leerMasiva) */
        return (F.xm || []).filter(function (f) { return f.errores.length && f.errores[0] !== "timbrada" && !f.yaGuardada && !yaSalio(f) && !falta(f) && !f.corregir_excel; });
    }

    async function guardarPorCorregir() {
        var malas = porCorregir();
        if (!malas.length) return 0;
        await enviar("/api/facturacion/excel/masiva/guardar", "POST", { rfc: F.emisor.rfc, facturas: malas.map(function (f) { f.yaGuardada = true; return { clave: f.clave, captura: f.captura, total: null, errores: f.errores }; }) });
        return malas.length;
    }

    async function guardarMasiva() {
        var buenas = listasMasiva().concat(porCorregir());
        if (!buenas.length) return;
        var b = $("btn-xm-ok"); b.disabled = true; b.textContent = "Guardando…";
        try {
            await guardarAltasExcel();
            var r = await enviar("/api/facturacion/excel/masiva/guardar", "POST", { rfc: F.emisor.rfc, facturas: buenas.map(function (f) { return { clave: f.clave, captura: f.captura, total: f.total, errores: f.errores }; }) });
            $("dlg-masiva").close();
            await cargarBorradores(); pintarBorradores();
            if (!$("dlg-borradores").open) $("dlg-borradores").showModal();
            aviso("✓ " + r.guardadas + " prefactura" + (r.guardadas === 1 ? "" : "s") + " desde Excel. Ábrelas, revísalas y tímbralas.");
        } catch (e) { $("xm-error").textContent = e.message; $("xm-error").hidden = false; b.disabled = false; }
    }

    /* ---------------------------------------------------- copiar otra factura */
    function abrirCopiar() {
        $("copiar-buscar").value = "";
        ponerOrigen(F.origen);
        $("dlg-copiar").showModal();
    }

    function ponerOrigen(origen) {
        F.origen = origen;
        document.querySelectorAll("[data-origen]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.origen === origen)); });
        pintarCopiar();
    }

    var esperaCopiar = null;
    async function pintarCopiar() {
        var q = $("copiar-buscar").value.trim().toLowerCase(), cont = $("lista-copiar");
        var item = function (id, titulo, sub, total) {
            return '<div class="fa-item" data-copiar="' + esc(id) + '"><div class="fa-item__txt"><b>' + esc(titulo) + "</b><small>" + esc(sub) + "</small></div>" +
                '<span class="fa-item__monto">' + dinero(total) + '</span><button type="button" class="fa-btn fa-btn--suave">Copiar</button></div>';
        };
        if (F.origen === "emitidas") {
            var filas = F.emitidas.filter(function (x) {
                return !q || [x.receptor_nombre, x.receptor_rfc, (x.serie || "") + x.folio, (x.serie || "") + "-" + x.folio].join(" ").toLowerCase().indexOf(q) !== -1;
            }).slice(0, 60);
            cont.innerHTML = filas.length ? filas.map(function (x) {
                return item("e:" + x.id, (x.serie ? x.serie + "-" : "") + x.folio + " · " + x.receptor_nombre, fechaCorta(x.fecha) + " · " + x.receptor_rfc + (x.pruebas ? " · prueba" : ""), x.total);
            }).join("") : '<p class="fa-vacio-chico">' + (F.emitidas.length ? "Nada coincide." : "Todavía no hay facturas emitidas aquí.") + "</p>";
            return;
        }
        cont.innerHTML = '<p class="fa-vacio-chico">Buscando…</p>';
        clearTimeout(esperaCopiar);
        esperaCopiar = setTimeout(async function () {
            try {
                var xs = await json("/api/facturacion/xml-recientes?rfc=" + encodeURIComponent(F.empresa.rfc) + "&q=" + encodeURIComponent(q));
                cont.innerHTML = xs.length ? xs.map(function (x) {
                    return item("x:" + x.uuid, (x.serie || x.folio ? (x.serie ? x.serie + "-" : "") + (x.folio || "") + " · " : "") + (x.nombre || x.rfc),
                                (x.rol === "emitido" ? "Emitido a " : "Recibido de ") + x.rfc + " · " + fechaCorta(x.fecha) + " · " + x.conceptos + " concepto" + (x.conceptos === 1 ? "" : "s"), x.total);
                }).join("") : '<p class="fa-vacio-chico">No hay XML de esta empresa en Administración de XML' + (q ? " que coincidan" : "") + ".</p>";
            } catch (e) { cont.innerHTML = '<p class="fa-vacio-chico">' + esc(e.message) + "</p>"; }
        }, 250);
    }

    async function copiarDe(clave) {
        if (F.vista === "pagos") vista("nueva");
        var cambios = F.cambiosEmpresa;
        try {
            var r = clave.slice(0, 2) === "e:" ? await json("/api/facturacion/comprobantes/" + clave.slice(2) + "/captura")
                : await json("/api/facturacion/desde-xml?rfc=" + encodeURIComponent(F.empresa.rfc) + "&uuid=" + encodeURIComponent(clave.slice(2)));
            if (F.cambiosEmpresa !== cambios) return false;          // cambió de empresa mientras llegaba (lección 331)
            if ($("dlg-copiar").open) $("dlg-copiar").close();
            if (!(await soltarCaptura()) || F.cambiosEmpresa !== cambios) return false;
            ponerCaptura(r.captura, r.avisos);
            estadoCaptura("Copiada: revisa y timbra.");
            return true;
        } catch (e) { if (F.cambiosEmpresa === cambios) aviso(e.message, "error"); return false; }
    }

    async function copiarDeArchivo(archivo) {
        if (!archivo) return;
        try {
            var cuerpo = new FormData(); cuerpo.append("archivo", archivo); cuerpo.append("rfc", F.emisor.rfc);
            var r = await json("/api/facturacion/leer-xml", { method: "POST", body: cuerpo });
            if (!(await soltarCaptura())) { $("subir-xml").value = ""; return; }
            ponerCaptura(r.captura, r.avisos);
            estadoCaptura("Copiada de " + archivo.name + ": revisa y timbra.");
        } catch (e) { aviso(e.message, "error"); }
        $("subir-xml").value = "";
    }

    /* ---------------------------------------------------- logo */
    async function pintarLogo() {
        var caja = $("c-logo-vista");
        $("btn-quitar-logo").hidden = !F.emisor.logo;
        var cinta = $("cinta-logo"), inicial = (F.emisor.razon_social || F.emisor.alias || "·").charAt(0);
        if (!F.emisor.logo) { caja.innerHTML = "<span>Sin logo</span>"; cinta.textContent = inicial; return; }
        try {
            var rfc = F.emisor.rfc, b = await (await api("/api/facturacion/emisores/" + encodeURIComponent(rfc) + "/logo?_=" + Date.now())).blob();
            if (!F.emisor || F.emisor.rfc !== rfc) return;
            var url = URL.createObjectURL(b);
            caja.innerHTML = '<img alt="Logo" src="' + url + '">';
            cinta.innerHTML = '<img alt="" src="' + url + '">';
        } catch (e) { if (F.emisor && F.emisor.rfc === rfc) { caja.innerHTML = "<span>Sin logo</span>"; cinta.textContent = inicial; } }
    }

    async function subirLogo(archivo) {
        if (!archivo) return;
        $("msj-logo").textContent = "Subiendo…";
        try {
            var cuerpo = new FormData(); cuerpo.append("logo", archivo);
            actualizarEmisor(await json("/api/facturacion/emisores/" + encodeURIComponent(F.emisor.rfc) + "/logo", { method: "POST", body: cuerpo }));
            $("msj-logo").textContent = "✓ Logo guardado: ya sale en los PDF.";
        } catch (e) { $("msj-logo").textContent = e.message; }
        $("c-logo").value = "";
    }

    async function quitarLogo() {
        try {
            var de = F.emisor;
            await api("/api/facturacion/emisores/" + encodeURIComponent(de.rfc) + "/logo", { method: "DELETE" });
            actualizarEmisor(Object.assign({}, de, { logo: false }));
            $("msj-logo").textContent = "Logo quitado.";
        } catch (e) { $("msj-logo").textContent = e.message; }
    }

    /* ---------------------------------------------------- mis timbres */
    async function verTimbres() {
        $("timbres-cuerpo").innerHTML = '<p class="fa-nota">Consultando MultiFacturas…</p>';
        $("dlg-timbres").showModal();
        try {
            var t = await json("/api/facturacion/timbres-resumen");
            var tarjeta = function (titulo, valor, nota, clase) {
                return '<div class="' + (clase || "") + '"><small>' + esc(titulo) + "</small><b>" + (valor == null ? "—" : Number(valor).toLocaleString("es-MX")) + "</b>" + (nota ? "<em>" + nota + "</em>" : "") + "</div>";
            };
            var h = "";
            if (!t.produccion) h += '<p class="fa-aviso">Modo de pruebas: no se gastan timbres. Los que repartas se usarán cuando se active producción.</p>';
            h += '<div class="fa-timbres-grande">';
            if (!t.sin_tope) h += tarjeta("Sin repartir en tu cuenta", t.cuenta, "Te los asigna el administrador", "fa-destacado");
            // Solo lo de este usuario: los timbres de sus empresas (RFC). La bolsa general de MultiFacturas está en Administración.
            h += tarjeta("En tus empresas", t.en_empresas, t.empresas.length + " empresa" + (t.empresas.length === 1 ? "" : "s"), t.sin_tope ? "fa-destacado" : "");
            h += tarjeta("Facturas reales timbradas", t.facturas_reales, "Desde que se activó producción");
            h += "</div>";
            h += t.empresas.length ? '<table class="fa-tabla"><thead><tr><th>Empresa</th><th class="fa-num">En Fiscontable</th><th class="fa-num">En MultiFacturas</th></tr></thead><tbody>' +
                t.empresas.map(function (e) {
                    return "<tr><td>" + esc(e.nombre) + "<small>" + esc(e.rfc) + "</small></td><td class='fa-num'>" + e.timbres +
                        (e.por_confirmar ? " <small>(un movimiento por confirmar con MultiFacturas)</small>" : "") + "</td><td class='fa-num'>" +
                        (e.real != null ? e.real + (e.real !== e.timbres ? ' <small>(se iguala al timbrar)</small>' : "") : e.alta ? "—" : "<small>Sin alta aún</small>") + "</td></tr>";
                }).join("") + "</tbody></table>" : '<p class="fa-vacio-chico">Todavía no le has pasado timbres a ninguna empresa.</p>';
            $("timbres-cuerpo").innerHTML = h;
            // 4-dic-2026 (pase 49, el dueño): los timbres por empresa, con el buscador común por nombre o RFC (con más de 8)
            var tb = $("timbres-cuerpo").querySelector(".fa-tabla tbody");
            if (tb && window.FcBuscarEmpresas) FcBuscarEmpresas.poner(tb, { filas: "tr", clave: "fa-timbres" });
        } catch (e) { $("timbres-cuerpo").innerHTML = '<p class="fa-error">' + esc(e.message) + "</p>"; }
    }

    /* ---------------------------------------------------- eventos */
    function eventos() {
        document.querySelectorAll("[data-vista]").forEach(function (b) { b.addEventListener("click", function () { vista(b.dataset.vista); }); });
        document.addEventListener("click", function (ev) {
            var ir = ev.target.closest("[data-ir]"); if (ir) { if (ir.dataset.ir === "config") abrirConfig(ir.dataset.irSub); else vista(ir.dataset.ir); }
            var cerrar = ev.target.closest("[data-cerrar]"); if (cerrar) cerrar.closest("dialog").close();
        });
        $("tipo-doc").addEventListener("change", function () { ponerTipo(this.value); });
        $("btn-publico").addEventListener("click", publico);
        $("btn-extranjero").addEventListener("click", extranjero);
        $("r-rfc").addEventListener("input", verExtranjero);
        $("btn-relacionar").addEventListener("click", agregarRelacion);
        $("rel-uuid").addEventListener("keydown", function (ev) { if (ev.key === "Enter") { ev.preventDefault(); agregarRelacion(); } });
        $("btn-anticipo").addEventListener("click", aplicarAnticipo);
        $("rel-lista").addEventListener("click", function (ev) {
            var q = ev.target.closest("[data-quitar-rel]"); if (!q) return;
            var ij = q.dataset.quitarRel.split(":"), g = F.relaciones[+ij[0]];
            g.uuids.splice(+ij[1], 1);
            if (!g.uuids.length) F.relaciones.splice(+ij[0], 1);
            pintarRelaciones();
        });
        $("pg-buscar").addEventListener("input", pintarPendientes);
        $("pg-lista").addEventListener("change", function (ev) {
            var fila = ev.target.closest("[data-uuid]"); if (!fila || !ev.target.matches("[data-pg-sel]")) return;
            if (ev.target.checked) F.pgSel[fila.dataset.uuid] = ""; else delete F.pgSel[fila.dataset.uuid];
            pintarPendientes();
            tcDelPago(); montoALaFactura();
        });
        $("pg-lista").addEventListener("input", function (ev) {
            var fila = ev.target.closest("[data-uuid]"); if (!fila || !ev.target.matches("[data-pg-monto]")) return;
            $("pg-monto-nota").hidden = true;
            F.pgSel[fila.dataset.uuid] = ev.target.value.trim();
            resumenPago();
        });
        ["pg-moneda", "pg-tc"].forEach(function (id) { $(id).addEventListener("input", function () { montoALaFactura(); resumenPago(); }); });
        $("pg-monto").addEventListener("input", resumenPago);
        $("pg-monto").addEventListener("change", montoALaFactura);
        $("pg-tc").addEventListener("input", function () { F.pgTurnoTc = (F.pgTurnoTc || 0) + 1; $("pg-tc-nota").hidden = true; });   // ya es el que escribió la persona
        $("pg-moneda").addEventListener("change", function () { tcDelPago(); resumenPago(); });
        $("pg-fecha").addEventListener("change", function () { $("pg-tc").value = ""; tcDelPago(); resumenPago(); });
        $("pg-lista").addEventListener("click", function (ev) {
            var q = ev.target.closest("[data-ext-quitar]"); if (!q) return;
            ev.preventDefault(); ev.stopPropagation();          // «Quitar» no marca ni desmarca el renglón
            var u = q.closest("[data-uuid]").dataset.uuid;
            delete F.externas[u]; delete F.pgSel[u];
            F.pendientes = F.pendientes.filter(function (x) { return x.uuid !== u; });
            pintarPendientes(); pintarExternas();
        });
        $("ext-form").addEventListener("submit", buscarExternas);
        $("ext-res").addEventListener("click", function (ev) {
            var el = ev.target.closest("[data-ext-elegir]"); if (el) { F.extElegida = el.dataset.extElegir; pintarExternas(); return; }
            if (ev.target.closest("[data-ext-volver]")) { F.extElegida = null; pintarExternas(); return; }
            var em = ev.target.closest("[data-ext-emitir]"); if (em && !em.disabled) { emitirExterna(em.dataset.extEmitir, em); return; }
            var mk = ev.target.closest("[data-ext-marcar]");
            if (mk) {
                var u = mk.dataset.extMarcar, x = F.pendientes.filter(function (p) { return String(p.uuid).toUpperCase() === u; })[0]; if (!x) return;
                if (receptorSel() && receptorSel() !== x.receptor.rfc) F.pgSel = {};
                F.pgSel[x.uuid] = ""; pintarPendientes(); tcDelPago();
                $("pg-lista").scrollIntoView({ behavior: "smooth", block: "nearest" });
            }
        });
        $("ext-d-aceptar").addEventListener("click", aceptarExterna);
        $("ext-d-actualizar").addEventListener("click", actualizarXmlExterna);
        $("ext-d-cp").addEventListener("input", function () { this.value = this.value.replace(/\D/g, "").slice(0, 5); });
        $("btn-pg-timbrar").addEventListener("click", prepararPago);
        $("btn-pg-vista").addEventListener("click", vistaPreviaPago);
        document.querySelectorAll("[data-modo-correo]").forEach(function (b) { b.addEventListener("click", function () { if (!b.disabled) ponerModoCorreo(b.dataset.modoCorreo); }); });
        $("c-proveedor").addEventListener("change", ponerProveedor);
        $("btn-guardar-correo").addEventListener("click", guardarCorreo);
        $("btn-probar-correo").addEventListener("click", probarCorreo);
        $("btn-co-enviar").addEventListener("click", mandarCorreo);
        ["co-pdf", "co-xml", "co-zip", "co-enlace"].forEach(function (id) { $(id).addEventListener("change", ajustarFraseCorreo); });
        $("co-nombre").addEventListener("change", function () { asuntoDelNombre("co-nombre", "co-asunto"); });
        document.querySelectorAll("[data-poner-nombre]").forEach(function (b) { b.addEventListener("click", ponerNombre); });
        $("cc-nombre").addEventListener("change", function () { asuntoDelNombre("cc-nombre", "cc-asunto"); });
        $("btn-cn-agregar").addEventListener("click", agregarNombreCorreo);
        $("cn-nuevo").addEventListener("keydown", function (ev) { if (ev.key === "Enter") { ev.preventDefault(); agregarNombreCorreo(); } });
        $("cn-lista").addEventListener("click", nombresCorreoClic);
        $("btn-wa-abrir").addEventListener("click", abrirWa);
        $("btn-wa-nuevo").addEventListener("click", async function () { if (await Fiscontable.preguntar("El enlace anterior dejará de servir. ¿Crear uno nuevo?")) abrirWhatsapp(F.waId, true); });
        $("btn-wa-copiar").addEventListener("click", function () {
            navigator.clipboard && navigator.clipboard.writeText($("wa-url").textContent).then(function () { $("btn-wa-copiar").textContent = "✓ Copiado"; });
        });
        $("btn-sustituta").addEventListener("click", function () {
            var orig = F.cancelando;
            $("dlg-cancelar").close();
            copiarDe("e:" + orig.id).then(function (listo) {
                if (!listo) return;          // no se pudo copiar, o prefirió seguir con lo que llevaba
                F.sustituye = orig.id;
                F.relaciones = [{ tipo_relacion: "04", uuids: [orig.uuid] }];
                $("rel-activar").checked = true;          // 25-dic-2026 (revisión): apagado, se veía en la lista pero la factura salía SIN la relación 04
                verRelaciones(); pintarRelaciones();
                estadoCaptura("Sustituye a " + (orig.serie ? orig.serie + "-" : "") + orig.folio + ": corrige lo necesario y timbra; luego se cancela la original con motivo 01.");
            });
        });
        $("r-buscar").addEventListener("input", pintarSelector);
        $("r-buscar").addEventListener("keydown", function (ev) {
            if (ev.key === "Enter") { ev.preventDefault(); var b = $("sel-cliente-lista").querySelector(".fa-opcion"); if (b) b.click(); }
            if (ev.key === "Escape") abrirSelector(false);
        });
        $("btn-elegir-cliente").addEventListener("click", function () { abrirSelector($("sel-cliente-panel").hidden); });
        $("btn-importar-clientes").addEventListener("click", function () {
            abrirSelector(false);
            Fiscontable.importarClientes({ rfc: F.emisor.rfc, nombre: F.emisor.razon_social || F.emisor.alias, alTerminar: function (n) { cargarReceptores(); if (n) aviso("✓ " + n + " receptor" + (n === 1 ? "" : "es") + " guardado" + (n === 1 ? "" : "s") + "."); } });
        });
        $("btn-cli-quitar").addEventListener("click", function () { quitarCliente(); F.clienteNuevo = false; pintarCliente(); });
        $("sel-cliente-lista").addEventListener("click", function (ev) {
            var b = ev.target.closest(".fa-opcion"); if (!b) return;
            if (b.dataset.rfcNuevo) { abrirSelector(false); quitarCliente(); F.clienteNuevo = true; $("r-rfc").value = b.dataset.rfcNuevo; llenarReceptor().then(pintarCliente); pintarCliente(); $("r-nombre").focus(); return; }
            elegirCliente(F.selLista[+b.dataset.i]);
        });
        document.addEventListener("click", function (ev) { if (!ev.target.closest("#sel-cliente")) abrirSelector(false); });
        $("btn-nuevo-cliente").addEventListener("click", function () {
            abrirSelector(false);
            quitarCliente(); F.clienteNuevo = true; pintarCliente();
            $("r-rfc").focus();
        });
        ["r-rfc", "r-nombre", "r-cp", "r-regimen", "r-uso"].forEach(function (id) { $(id).addEventListener("change", pintarCliente); $(id).addEventListener("input", function () { $("fila-actualizar").hidden = !cambioVsGuardado(); }); });
        $("rel-activar").addEventListener("change", verRelaciones);
        // impuestos locales (pase «loc»)
        ["input", "change", "click"].forEach(function (tipo) { $("loc-lista").addEventListener(tipo, localesEvento); });
        $("btn-loc-agregar").addEventListener("click", function (ev) { agregarLocal(ev, false); });
        $("btn-loc-otro").addEventListener("click", function (ev) { agregarLocal(ev, true); });
        $("btn-loc-mis").addEventListener("click", function () { abrirConfig("locales"); });
        $("c-loc-usa").addEventListener("change", guardarUsaLocales);
        $("lg-sugerencias").addEventListener("click", misLocalesClic);
        ["lg-nombre", "lg-tasa"].forEach(function (id) { $(id).addEventListener("keydown", function (ev) { if (ev.key === "Enter") { ev.preventDefault(); guardarMiLocal(); } }); });
        $("btn-lg-guardar").addEventListener("click", guardarMiLocal);
        $("btn-lg-nuevo").addEventListener("click", function () { formLocal(null); });
        $("lg-lista").addEventListener("click", misLocalesClic);
        document.querySelectorAll("[data-paso]").forEach(function (b) {
            b.addEventListener("click", function () {
                var n = +b.dataset.paso;
                if (n > (F.paso || 1)) { for (var k = F.paso || 1; k < n; k++) { var f = faltaPaso(k); if (f) { irPaso(k); $("paso-error").textContent = f; $("paso-error").hidden = false; return; } } }
                irPaso(n);
            });
        });
        $("btn-paso-sig").addEventListener("click", siguientePaso);
        $("btn-paso-atras").addEventListener("click", function () { irPaso(Math.max(1, (F.paso || 1) - 1)); });
        $("paso4-bajar").addEventListener("click", function () { if (F.vistaBlob) Fiscontable.guardarArchivo(F.vistaBlob, F.vistaNombre); });
        $("r-constancia").addEventListener("change", function () { leerConstancia(this.files[0]); });
        $("p-moneda").addEventListener("change", verMoneda);
        $("p-tc").addEventListener("input", function () { F.tcManual = true; });
        $("p-fecha").addEventListener("change", function () { verFecha(); if ($("p-moneda").value === "USD" && !F.tcManual) { $("p-tc").value = ""; traerTipoCambio(); } });
        $("btn-vista").addEventListener("click", vistaPrevia);
        $("btn-borrador").addEventListener("click", guardarBorrador);
        $("btn-cotizacion").addEventListener("click", guardarCotizacion);
        $("lista-cotizaciones").addEventListener("click", accionCotizacion);
        $("lista-cotizaciones").addEventListener("change", async function (e) {
            var s = e.target.closest("[data-cot-estado]"); if (!s) return;
            var id = s.closest("[data-cot]").dataset.cot;
            try { await enviar("/api/facturacion/cotizaciones/" + id + "/estado", "PUT", { estado: s.value }); cargarCotizaciones(); }
            catch (x) { aviso(x.message, "error"); cargarCotizaciones(); }
        });
        $("buscar-cot").addEventListener("input", pintarCotizaciones);
        $("filtro-cot").addEventListener("change", pintarCotizaciones);
        $("btn-nueva-cot").addEventListener("click", async function () { if (!(await soltarCaptura())) return; nuevaFactura(); F.cotNueva = true; vista("nueva"); $("btn-cotizacion").textContent = "Guardar como cotización"; estadoCaptura("Nueva cotización: llénala como una factura y usa «Guardar como cotización»."); });
        $("btn-cc-enviar").addEventListener("click", mandarCot);
        $("btn-guardar-cot-config").addEventListener("click", guardarCotConfig);
        $("btn-ver-borradores").addEventListener("click", function () { pintarBorradores(); $("dlg-borradores").showModal(); });
        $("lista-borradores").addEventListener("change", function (ev) {
            var rep = ev.target.closest(".fa-repetir"); if (!rep || ev.target.dataset.rep === "dia") return;
            var x = F.borradores.filter(function (b) { return b.id === rep.dataset.repId; })[0];
            x.recurrente = Object.assign({}, x.recurrente || { activo: false }, { cada: rep.querySelector('[data-rep="cada"]').value, modo: rep.querySelector('[data-rep="modo"]').value });
            if (ev.target.dataset.rep === "cada") x.recurrente.dia = x.recurrente.cada === "semana" ? 0 : 1;
            pintarBorradores();
        });
        $("lista-borradores").addEventListener("click", async function (ev) {
            var rep = ev.target.closest(".fa-repetir");
            if (rep) {
                if (ev.target.closest("[data-rep-guardar]")) guardarRepetir(rep, true);
                if (ev.target.closest("[data-rep-quitar]")) guardarRepetir(rep, false);
                return;
            }
            var it = ev.target.closest("[data-id]"); if (!it) return;
            if (ev.target.closest("[data-repetir]")) { F.repitiendo = F.repitiendo === it.dataset.id ? null : it.dataset.id; pintarBorradores(); return; }
            var x = F.borradores.filter(function (b) { return b.id === it.dataset.id; })[0]; if (!x) return;
            if (ev.target.closest("[data-borrar]")) {
                if (!(await Fiscontable.preguntar("¿Borrar la prefactura «" + x.nombre + "»?"))) return;
                try { await api("/api/facturacion/borradores/" + x.id, { method: "DELETE" }); if (F.borradorId === x.id) F.borradorId = null; await cargarBorradores(); pintarBorradores(); }
                catch (e) { aviso(e.message, "error"); }
                return;
            }
            $("dlg-borradores").close();
            pedirPrefactura(x.id);
        });
        $("btn-copiar").addEventListener("click", abrirCopiar);
        document.querySelectorAll("[data-origen]").forEach(function (b) { b.addEventListener("click", function () { ponerOrigen(b.dataset.origen); }); });
        $("copiar-buscar").addEventListener("input", pintarCopiar);
        $("lista-copiar").addEventListener("click", function (ev) { var it = ev.target.closest("[data-copiar]"); if (it) copiarDe(it.dataset.copiar); });
        $("subir-xml").addEventListener("change", function () { copiarDeArchivo(this.files[0]); });
        $("btn-cambiar-emisor").addEventListener("click", function (ev) { ev.stopPropagation(); var b = document.getElementById("fc-btn-empresa"); if (b) b.click(); });
        $("recurrentes-hoy").addEventListener("click", async function (ev) {
            var o = ev.target.closest("[data-omitir]"); if (o) return omitirPeriodo(o);
            var b = ev.target.closest("[data-recurrente]"); if (!b) return;
            await cargarBorradores();
            pedirPrefactura(b.dataset.recurrente, true);
        });
        /* Atajos: Ctrl+Enter siguiente paso / timbrar · Ctrl+S prefactura · Alt+N nueva · Alt+C agregar concepto */
        document.addEventListener("keydown", async function (ev) {
            if (F.vista !== "nueva" || !F.emisor || F.recuperando || document.querySelector("dialog[open]")) return;
            var ctrl = ev.ctrlKey || ev.metaKey;
            if (ctrl && ev.key === "Enter") { ev.preventDefault(); siguientePaso(); }
            else if (ctrl && (ev.key === "s" || ev.key === "S")) { ev.preventDefault(); guardarBorrador(); }
            else if (ev.altKey && (ev.key === "n" || ev.key === "N")) { ev.preventDefault(); if (await Fiscontable.preguntar("¿Empezar una factura nueva? Se borra lo capturado.")) { nuevaFactura(); irPaso(1); } }
            else if (ev.altKey && (ev.key === "c" || ev.key === "C")) { ev.preventDefault(); if (F.paso !== 3) irPaso(3); $("btn-concepto").click(); }
        });
        $("btn-sigue-nueva").addEventListener("click", function () { $("btn-limpiar").click(); });
        $("btn-limpiar").addEventListener("click", async function () { if (await Fiscontable.preguntar("¿Borrar lo capturado y empezar una factura nueva?")) nuevaFactura(); });
        document.querySelectorAll("[data-sub]").forEach(function (b) { b.addEventListener("click", function () { ponerSub(b.dataset.sub); }); });
        $("btn-configurar").addEventListener("click", function () { abrirConfig(); });
        $("btn-config-listo").addEventListener("click", configListo);
        $("chip-timbres").addEventListener("click", verTimbres);
        $("c-logo").addEventListener("change", function () { subirLogo(this.files[0]); });
        $("btn-quitar-logo").addEventListener("click", quitarLogo);
        $("r-rfc").addEventListener("change", llenarReceptor);
        $("r-rfc").addEventListener("input", verGlobal);
        $("p-metodo").addEventListener("change", function () {
            if (this.value === "PPD") $("p-forma").value = "99";
            else if ($("p-forma").value === "99") $("p-forma").value = "03";
            $("p-forma").disabled = this.value === "PPD";
        });
        $("btn-concepto").addEventListener("click", function () {
            F.conceptos.push(conceptoVacio());
            abrirConcepto(F.conceptos.length - 1);
        });
        $("conceptos").addEventListener("input", function (ev) {
            var campo = ev.target.closest("[data-c]"); if (!campo) return;
            var i = +campo.closest("[data-i]").dataset.i, c = F.conceptos[i], k = campo.dataset.c;
            c.pendiente = false;
            if (!enDuda()) $("t-error").hidden = true;          // el error de antes ya no dice nada de lo que se está escribiendo
            if (c.error) { c.error = null; document.querySelectorAll('#conceptos [data-i="' + i + '"] .fa-conc__err').forEach(function (x) { x.remove(); }); var tr0 = document.querySelector('.fa-conc__fila[data-i="' + i + '"]'); if (tr0) tr0.classList.remove("fa-conc--error"); }
            if (k === "modo") {
                c.modo = campo.checked ? "final" : "unitario";
                if (c.modo === "final" && !c.final) c.final = String(totalConcepto(c).total || "");
                if (c.modo !== "final") { c.seis = false; c.difFinal = null; }
                aplicarFinal(c); pintarConceptos(); enfocarConcepto(i, c.modo === "final" ? "final" : "valor_unitario"); return;
            }
            if (k === "impuesto") { c._otro = campo.value === "otro"; if (!c._otro) ponerImpuesto(c, campo.value); aplicarFinal(c); pintarConceptos(); enfocarConcepto(i, "impuesto"); return; }
            if (k === "descripcion") {
                if (/[\r\n]/.test(campo.value)) campo.value = campo.value.replace(/\s*[\r\n]+\s*/g, " ");          // pegado de otro lado: en la factura va corrido
                ajustarAlto(campo);
            }
            c[k] = IMPORTES[k] || k === "cantidad" ? sinComas(campo.value) : campo.value;
            if (k === "descripcion") { c.producto_id = null; sugerirProductos(campo); }
            if (k === "iva" || k === "ret_isr" || k === "ret_iva") { aplicarFinal(c); pintarConceptos(); enfocarConcepto(i, k); return; }
            if (k === "final" || ((k === "cantidad" || k === "descuento") && c.modo === "final")) {
                aplicarFinal(c);
                var sub = campo.closest("tr").querySelector(".fa-cr__precio .fa-conc__sub");
                if (sub) sub.innerHTML = subPrecio(c);
            }
            if (k === "no_identificacion" || k === "cuenta_predial") refrescarSub(i);
            calcular();
        });
        $("conceptos").addEventListener("change", function (ev) {
            if (ev.target.matches('select[data-c="impuesto"], input[data-c="modo"]')) ev.target.dispatchEvent(new Event("input", { bubbles: true }));
            // El SAT solo acepta letras y números en la cuenta predial: guiones, puntos y espacios se quitan automáticamente
            if (ev.target.matches('input[data-c="cuenta_predial"]') && /[^0-9a-zA-Z]/.test(ev.target.value)) {
                ev.target.value = ev.target.value.replace(/[^0-9a-zA-Z]/g, "");
                ev.target.dispatchEvent(new Event("input", { bubbles: true }));
            }
        });
        $("conceptos").addEventListener("focusin", function (ev) {
            if (ev.target.matches('[data-c="descripcion"]')) { ajustarAlto(ev.target); sugerirProductos(ev.target); }
            if (ev.target.matches("input[data-c]") && IMPORTES[ev.target.dataset.c] && /,/.test(ev.target.value)) {
                // al entrar, la casilla vuelve a traer lo que se escribió («40000»), no el número ya con formato
                var fila = ev.target.closest("[data-i]"), c = fila && F.conceptos[+fila.dataset.i], crudo = c && c[ev.target.dataset.c];
                ev.target.value = crudo != null && crudo !== "" ? sinComas(crudo) : sinComas(ev.target.value);
                if (ev.target.select) ev.target.select();
            }
        });
        $("conceptos").addEventListener("focusout", function (ev) {
            if (ev.target.matches("input[data-c]") && IMPORTES[ev.target.dataset.c]) ev.target.value = conComas(ev.target.value);
            if (!ev.target.matches('[data-c="descripcion"]')) return;
            var caja = ev.target.parentNode.querySelector(".fa-prod__sug"); setTimeout(function () { caja.hidden = true; }, 180);
        });
        $("conceptos").addEventListener("keydown", function (ev) {
            var fila = ev.target.closest("[data-i]"); if (!fila) return;
            var i = +fila.dataset.i;
            if (i !== F.abierto) {      // renglón guardado: Enter o Espacio lo abre
                if ((ev.key === "Enter" || ev.key === " ") && ev.target === fila) { ev.preventDefault(); abrirConcepto(i); }
                return;
            }
            if (ev.key === "Escape") { var sug = fila.querySelector(".fa-prod__sug:not([hidden])"); if (sug) { sug.hidden = true; return; } ev.preventDefault(); abrirConcepto(-1); return; }
            if (ev.key !== "Enter" || ev.target.closest(".fa-clave") || ev.target.tagName === "BUTTON") return;
            ev.preventDefault();
            var caja = fila.querySelector(".fa-prod__sug"); if (caja) caja.hidden = true;
            if (ev.target.matches("[data-c]")) ev.target.dispatchEvent(new Event("change", { bubbles: true }));
            guardarConcepto(true);
        });
        $("conceptos").addEventListener("mousedown", function (ev) {
            var bs = ev.target.closest(".fa-prod__sug [data-sat]");
            if (bs) {                 // clave del SAT elegida desde la descripción: se pone la clave; lo escrito se queda
                ev.preventDefault();
                var k = +bs.closest("[data-i]").dataset.i, cc = F.conceptos[k];
                cc.clave_prod = bs.dataset.sat;
                if (!(cc.descripcion || "").trim()) cc.descripcion = bs.dataset.satTexto;
                cc.error = null; pintarConceptos(); enfocarConcepto(k, "cantidad");
                return;
            }
            var b = ev.target.closest(".fa-prod__sug [data-prod]"); if (!b) return;
            ev.preventDefault();
            var i = +b.closest("[data-i]").dataset.i, p = (F.productos || []).filter(function (x) { return x.id === b.dataset.prod; })[0];
            if (p) { usarProducto(F.conceptos[i], p); F.conceptos[i].error = null; pintarConceptos(); enfocarConcepto(i, "cantidad"); }
        });
        $("conceptos").addEventListener("click", function (ev) {
            var fila = ev.target.closest("[data-i]"); if (!fila) return;
            var i = +fila.dataset.i;
            if (ev.target.closest("[data-quitar]")) {
                F.conceptos.splice(i, 1);
                if (F.abierto === i) F.abierto = -1; else if (F.abierto > i) F.abierto--;
                if (!F.conceptos.length) { F.conceptos = [conceptoVacio()]; F.abierto = 0; }
                pintarConceptos();
            }
            else if (ev.target.closest("[data-duplicar]")) {
                F.conceptos.splice(i + 1, 0, Object.assign({}, F.conceptos[i], { error: null, producto_id: F.conceptos[i].producto_id }));
                if (F.abierto > i) F.abierto++;
                abrirConcepto(i + 1);
            }
            else if (ev.target.closest("[data-guardar-fila]")) guardarConcepto(false);
            else if (ev.target.closest("[data-guardar-prod]")) guardarConceptoEnCatalogo(i);
            else if (i !== F.abierto) { var celda = ev.target.closest("[data-campo]"); abrirConcepto(i, celda ? celda.dataset.campo : null); }
        });
        $("btn-conc-excel").addEventListener("click", abrirExcel);
        $("btn-xe-plantilla").addEventListener("click", function () { bajarPlantilla("/api/facturacion/excel/plantilla-conceptos", this); });
        zonaArchivo($("xe-zona"), $("xe-archivo"), leerExcelConceptos);
        $("btn-xe-ok").addEventListener("click", agregarExcel);
        $("btn-masiva").addEventListener("click", function () { $("dlg-borradores").close(); abrirMasiva(); });
        $("btn-xm-plantilla").addEventListener("click", function () { bajarPlantilla("/api/facturacion/excel/plantilla-masiva", this); });
        zonaArchivo($("xm-zona"), $("xm-archivo"), function (a) { leerMasiva(a); });
        $("xm-preguntas").addEventListener("click", preguntasXm);
        $("xm-preguntas").addEventListener("input", function (ev) { var s = ev.target.closest("[data-xm-buscar]"); if (s) listaXm(s.closest(".fa-xm-sel")); });
        $("dlg-producto").addEventListener("close", function () { F.prDespues = null; });
        $("dlg-masiva").addEventListener("click", function (ev) {        // un clic fuera cierra la lista abierta
            if (!ev.target.closest(".fa-xm-sel")) $("xm-preguntas").querySelectorAll(".fa-xm-sel .fa-selector__panel").forEach(function (x) { x.hidden = true; });
        });
        $("btn-xm-ok").addEventListener("click", guardarMasiva);
        $("btn-xm-timbrar").addEventListener("click", timbrarMasiva);
        document.querySelectorAll(".fa-otro-archivo").forEach(function (b) {
            b.addEventListener("click", function () {
                var dlg = b.closest("dialog");
                if (F.xmCorriendo) return;
                if (dlg.id === "dlg-masiva") abrirMasiva(); else abrirExcel();
            });
        });
        $("xm-filas").addEventListener("click", function (ev) {
            var b = ev.target.closest("[data-desglose]"); if (!b) return;
            var tr = b.closest("tr"), sig = tr.nextElementSibling;
            if (sig && sig.classList.contains("fa-fila-desglose")) { sig.remove(); b.textContent = "Ver desglose"; return; }
            var f = (F.xm || []).filter(function (x) { return x.clave === b.dataset.desglose; })[0]; if (!f) return;
            tr.insertAdjacentHTML("afterend", '<tr class="fa-fila-desglose"><td colspan="6">' + tablaDesglose(f.desglose, (f.totales || {}).impuestos_locales, f.total) + "</td></tr>");
            b.textContent = "Ocultar desglose";
        });
        $("c-pref-dias").addEventListener("change", async function () {
            var v = +this.value;
            try { await enviar("/api/facturacion/preferencias", "PUT", { prefacturas_dias: v }); F.cfg.prefacturas_dias = v; $("msj-pref").textContent = "✓ Guardado. Al timbrar te lo pregunta con esto ya marcado."; }
            catch (e) { $("msj-pref").textContent = e.message; }
        });
        $("conc-xml").addEventListener("change", function () { leerXmlProductos(this.files, "factura"); this.value = ""; });
        $("btn-catalogo").addEventListener("click", function () { abrirConfig("productos"); });
        $("btn-ajustar").addEventListener("click", function () {
            var caja = $("objetivo-form"); caja.hidden = !caja.hidden; this.setAttribute("aria-expanded", String(!caja.hidden));
            if (!caja.hidden) { if (!$("t-objetivo").value) $("t-objetivo").value = calcular().total ? String(calcular().total) : ""; $("t-objetivo").focus(); $("t-objetivo").select(); calcular(); }
        });
        $("t-objetivo").addEventListener("keydown", function (ev) { if (ev.key === "Enter") { ev.preventDefault(); cuadrarTotal(); } });
        $("btn-objetivo").addEventListener("click", function () { cuadrarTotal(); $("t-objetivo").value = conComas($("t-objetivo").value); });
        $("t-objetivo-nota").addEventListener("click", function (ev) { var b = ev.target.closest("[data-objetivo]"); if (b) { $("t-objetivo").value = b.dataset.objetivo; cuadrarTotal(); } });
        $("t-objetivo").addEventListener("input", calcular);
        $("t-objetivo").addEventListener("focus", function () { if (/,/.test(this.value)) { this.value = sinComas(this.value); this.select(); } });
        $("t-objetivo").addEventListener("blur", function () { this.value = conComas(this.value); });
        $("prod-buscar").addEventListener("input", pintarProductos);
        $("btn-prod-nuevo").addEventListener("click", function () { abrirProducto(null); });
        $("prod-lista").addEventListener("click", function (ev) { var it = ev.target.closest("[data-prod]"); if (it) abrirProducto((F.productos || []).filter(function (p) { return p.id === it.dataset.prod; })[0]); });
        $("btn-pr-guardar").addEventListener("click", guardarProducto);
        $("btn-pr-borrar").addEventListener("click", async function () {
            if (!F.prodEditando || !(await Fiscontable.preguntar("¿Borrar «" + F.prodEditando.nombre + "» del catálogo?"))) return;
            try { await api("/api/facturacion/productos/" + F.prodEditando.id, { method: "DELETE" }); $("dlg-producto").close(); cargarProductos(); } catch (e) { $("pr-error").textContent = e.message; $("pr-error").hidden = false; }
        });
        $("prod-xml").addEventListener("change", function () { leerXmlProductos(this.files, "catalogo"); this.value = ""; });
        $("btn-prod-biblioteca").addEventListener("click", async function () {
            var b = this; b.disabled = true; b.textContent = "Leyendo XML…";
            try { abrirImportar(await enviar("/api/facturacion/productos/desde-biblioteca", "POST", { rfc: F.emisor.rfc }), "catalogo"); } catch (e) { aviso(e.message, "error"); }
            b.disabled = false; b.textContent = "Desde Administración de XML";
        });
        $("im-buscar").addEventListener("input", pintarImportar);
        $("im-todos").addEventListener("change", function () { var v = this.checked; F.importar.lista.forEach(function (x) { x.sel = v; }); pintarImportar(); });
        $("im-filas").addEventListener("input", function (ev) {
            var tr = ev.target.closest("[data-im]"); if (!tr) return;
            var x = F.importar.lista[+tr.dataset.im], k = ev.target.dataset.imC;
            if (k === "sel") x.sel = ev.target.checked;
            else if (k === "impuesto") { if (ev.target.value !== "otro") ponerImpuesto(x, ev.target.value); }
            else x[k] = ev.target.value;
        });
        $("im-filas").addEventListener("change", function (ev) { if (ev.target.matches("select, input[type=checkbox]")) ev.target.dispatchEvent(new Event("input", { bubbles: true })); });
        $("btn-im-ok").addEventListener("click", confirmarImportar);
        $("btn-timbrar").addEventListener("click", prepararTimbrado);
        $("btn-confirmar").addEventListener("click", timbrar);
        $("listo-xml").addEventListener("click", function () { bajarXml(F.ultimo.id); });
        $("listo-correo").addEventListener("click", function () { $("dlg-listo").close(); abrirCorreo(F.ultimo.id); });
        $("listo-wa").addEventListener("click", function () { $("dlg-listo").close(); abrirWhatsapp(F.ultimo.id); });
        $("listo-pdf").addEventListener("click", function () { verPdf(F.ultimo.id); });
        $("listo-otra").addEventListener("click", function () { $("dlg-listo").close(); if (F.vista === "nueva") $("r-rfc").focus(); });
        $("buscar-emitidas").addEventListener("input", pintarEmitidas);
        $("filtro-tipo").addEventListener("change", pintarEmitidas);
        $("filas-emitidas").addEventListener("change", function (ev) {
            if (!ev.target.matches("[data-sel]")) return;
            var tr = ev.target.closest("tr"), id = tr.dataset.id;
            if (ev.target.checked) F.selEmit[id] = 1; else delete F.selEmit[id];
            tr.classList.toggle("fa-fila-sel", ev.target.checked);
            pintarSeleccion();
        });
        $("sel-todas").addEventListener("change", function () {
            var v = this.checked;
            (F.emitVisibles || []).forEach(function (id) { if (v) F.selEmit[id] = 1; else delete F.selEmit[id]; });
            pintarEmitidas();
        });
        $("btn-sel-quitar").addEventListener("click", function () { F.selEmit = {}; pintarEmitidas(); });
        $("btn-zip").addEventListener("click", bajarZip);
        $("btn-compartir-sel").addEventListener("click", function () {
            var ids = Object.keys(F.selEmit || {}); if (!ids.length) return;
            var xs = F.emitidas.filter(function (e) { return F.selEmit[e.id]; });
            var clientes = Array.from(new Set(xs.map(function (e) { return e.receptor_nombre; })));
            var r = (F.receptores || []).filter(function (c) { return xs.length && c.rfc === xs[0].receptor_rfc; })[0];
            Fiscontable.compartir({ rfc: F.emisor.rfc, items: ids.map(function (id) { return { tipo: "comprobante", id: id }; }),
                titulo: "Facturas de " + (F.emisor.razon_social || F.emisor.alias) + (clientes.length === 1 ? " para " + clientes[0] : ""), correo: clientes.length === 1 && r ? r.correo : "" });
        });
        $("btn-enlaces").addEventListener("click", function () { Fiscontable.enlacesCompartidos({ rfc: F.emisor.rfc }); });
        Fiscontable.perfil().then(function (pf) {
            $("btn-ir-cancelaciones").hidden = ((pf && pf.modulos_permitidos) || []).indexOf("cancelaciones") === -1;
            F.soloLectura = !!(pf && pf.solo_lectura);              // pase 50: «Ver como» busca la factura de fuera pero no la emite
            if (F.extRes) pintarExternas();
        });
        $("btn-ir-cancelaciones").addEventListener("click", function () { if (F.emisor) this.href = "/herramientas/xml/cancelaciones.html?rfc=" + encodeURIComponent(F.emisor.rfc); });
        document.addEventListener("click", function (ev) {
            if (!ev.target.closest(".fa-mas")) document.querySelectorAll(".fa-mas__menu").forEach(function (m) { m.hidden = true; });
        });
        $("filas-emitidas").addEventListener("click", function (ev) {
            var menu = ev.target.closest("[data-menu]");
            if (menu) {
                var caja = menu.nextElementSibling, abrir = caja.hidden;
                document.querySelectorAll(".fa-mas__menu").forEach(function (m) { m.hidden = true; });
                caja.hidden = !abrir;
                if (abrir) {                 // si no cabe abajo, se abre hacia arriba
                    caja.classList.remove("fa-mas__menu--arriba");
                    if (caja.getBoundingClientRect().bottom > window.innerHeight - 8) caja.classList.add("fa-mas__menu--arriba");
                }
                return;
            }
            var b = ev.target.closest("[data-acc]"); if (!b) return;
            if (b.dataset.acc === "no_se_timbro") { resolverIntento(b.closest("tr").dataset.intento, b); return; }
            var m0 = b.closest(".fa-mas__menu"); if (m0) m0.hidden = true;
            var id = b.closest("tr").dataset.id;
            if (b.dataset.acc === "xml") bajarXml(id);
            else if (b.dataset.acc === "acuse") bajarAcuse(id);
            else if (b.dataset.acc === "pdf") verPdf(id);
            else if (b.dataset.acc === "copiar") copiarDe("e:" + id);
            else if (b.dataset.acc === "correo") abrirCorreo(id);
            else if (b.dataset.acc === "whatsapp") abrirWhatsapp(id);
            else if (b.dataset.acc === "pago") {
                var x = F.emitidas.filter(function (e) { return e.id === id; })[0];
                F.pgSel = {}; F.pgSel[x.uuid] = "";
                vista("pagos");
            }
            else if (b.dataset.acc === "sat") revisarSat(id, b);
            else if (b.dataset.acc === "saldada") abrirSaldada(id);
            else if (b.dataset.acc === "quitar_saldada") quitarSaldada(id);
            else abrirCancelar(id);
        });
        $("can-motivo").addEventListener("change", function () { $("can-sust-caja").hidden = this.value !== "01"; });
        $("btn-cancelar-ok").addEventListener("click", cancelar);
        $("btn-saldada-ok").addEventListener("click", darPorSaldada);
        $("btn-guardar-config").addEventListener("click", guardarConfig);
        $("btn-guardar-csd").addEventListener("click", guardarCsd);
        $("act-pasos").addEventListener("click", activarClic);
        $("act-pasos").addEventListener("keydown", function (ev) { if (ev.key === "Enter" && ev.target.id === "act-pass") { ev.preventDefault(); guardarCsdAct(document.querySelector("[data-act-guardar-csd]")); } });
        $("c-man-pacs").addEventListener("click", manifiestoClic);
        $("mdlg-pdf").addEventListener("change", function () { $("mdlg-subir").disabled = !this.files[0] || !!sinCambiosMan(); });
        $("mdlg-firmar").addEventListener("click", function () {
            firmarManifiesto(this, function (t, tipo) { msjMan(t, tipo, $("mdlg-msj")); }, function (r, t, tipo) { manifiestoListo(t, tipo); });
        });
        $("mdlg-subir").addEventListener("click", subirManifiestoDlg);
        $("mdlg-despues").addEventListener("click", function () { $("dlg-manifiesto").close(); });
        $("btn-reemplazar-csd").addEventListener("click", function () { $("c-csd-form").hidden = false; this.hidden = true; });
        $("btn-quitar-csd").addEventListener("click", quitarCsd);
        $("btn-dar-timbres").addEventListener("click", function () { moverTimbres(1); });
        $("btn-quitar-timbres").addEventListener("click", function () { moverTimbres(-1); });
    }

    iniciar();
})();
