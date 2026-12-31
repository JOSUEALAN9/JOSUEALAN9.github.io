/* declarar.js — «Presentar declaraciones» (antes «Declarar»; 3-dic-2026, pase 48 K). Con el mismo permiso que Declaraciones
   presentadas («declaraciones»): sin él, la página dice por qué (el aviso común del plan o del despacho). Quién puede presentar
   (titular, administrador y, desde el 9-dic-2026, quien tenga «Puede presentar la DIOT en ceros» en Mi despacho › Equipo, solo con
   las empresas que ve) lo sigue diciendo el servidor (/api/declaraciones/diot: «permitido» y «motivo»); la página no decide nada.
   4-dic-2026 (pase 49 D3, opción A del tema 3 del dueño): el acomodo de Impuestos estatales. Arriba, las declaraciones que ya se
   pueden presentar (hoy solo la DIOT en ceros); debajo, «Una empresa | Todas mis empresas»:
     · Una empresa: los meses del año de la empresa (GET /api/declaraciones/diot/anio): estado, tipo, operación, presentada el,
       acuse y avisos, con el resumen arriba («Presentadas en 2026 · Por presentar · Siguiente vencimiento»). Clic en un mes: lo
       presenta (abre la revisión con PIN), enseña su acuse, su avance o «Para revisar». El botón verde «Presentar en ceros»
       presenta el mes más reciente que falta. «Contraseña | e.firma» (el mismo selector de Declaraciones presentadas) dice con
       qué se traen del SAT los acuses del año (solo consulta); presentar es siempre con la e.firma guardada.
     · Todas mis empresas: un mes con las empresas (GET /api/declaraciones/diot/mes) y casillas, hasta 20; al marcar, su revisión
       (GET /api/declaraciones/diot/avisos) dice «Lista», «Revisar» o «No se puede» con sus avisos. «Presentar marcadas (N)».
   La ventana (diot.js, FcDiot) se queda solo para revisar, confirmar con el PIN y ver el avance.
   7-dic-2026 (el dueño: «imagina una empresa que sí tiene e.firma y todo, por querer entra con contraseña, en ceros, y le digas que
   no, y otra vez salga y entre con e.firma: pos no»): «Contraseña | e.firma» nunca estorba para presentar (solo es para «Traer sus
   acuses del SAT»). Presentar va siempre con la e.firma guardada: si la empresa no la tiene, nada se apaga; el verde y el clic en
   un mes abren la revisión y, al pulsar «Presentar…», se pide subirla y sigue (diot.js). En «Todas mis empresas» las que no la
   tienen dicen «Falta la e.firma» con «Subir la e.firma», se pueden marcar y no frenan a las demás. */
(function () {
    "use strict";
    var API = Fiscontable.API, esc = Fiscontable.escapar;
    var MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
    var CORTO = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
    var TOPE = 20;
    var E = { vista: "empresa", rfc: "", nombre: "", efirma: false, anio: null, datos: null, todas: null, marcas: {}, avisos: {},
              empresas: [], sel: null, acceso: null, pidiendo: {}, cargandoAnio: 0, cargandoMes: 0 };

    function $(id) { return document.getElementById(id); }
    async function pedir(ruta, cuerpo) {
        var r = await fetch(API + ruta, cuerpo === undefined ? { credentials: "include" } :
            { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
        if (!r.ok) throw new Error(await Fiscontable.leerError(r));
        return r.json();
    }
    function dma(iso) { var p = String(iso || "").slice(0, 10).split("-"); return p.length === 3 ? p[2] + "/" + p[1] + "/" + p[0] : ""; }
    function largo(iso) { var p = String(iso || "").slice(0, 10).split("-"); return p.length === 3 ? +p[2] + " " + CORTO[+p[1] - 1] + " " + p[0] : ""; }
    function info() { return window.FcDiot ? FcDiot.info() : null; }
    function puede() { var i = info(); return !!(i && i.permitido); }
    function motivo() { var i = info(); return (i && i.motivo) || "La DIOT en ceros no está disponible para tu cuenta."; }
    function mesMaximo() {                      // el mes anterior en la hora del centro (como el servidor: laboratorio/diot.mes_anterior)
        var d = new Date(Date.now() - 6 * 3600 * 1000), a = d.getUTCFullYear(), m = d.getUTCMonth();
        return m ? { ejercicio: a, mes: m } : { ejercicio: a - 1, mes: 12 };
    }
    function acuseUrl(id) { return API + "/api/declaraciones/almacen/archivo?id=" + encodeURIComponent(id); }
    // 8-dic-2026 (el dueño: «los acuses no se ven en vista previa, se descargan en automático»): se abren en el visor de PDF de
    // Fiscontable (con Imprimir y Descargar), como en Declaraciones guardadas; antes el enlace iba directo al archivo y se bajaba
    function acuseLink(x) {
        return x.acuse_id ? '<a class="xml-enlace dt-acuse" href="' + esc(acuseUrl(x.acuse_id)) + '" target="_blank" rel="noopener" data-acuse="' + esc(x.acuse_id) +
            '" data-acuse-rfc="' + esc(x.rfc || (E.datos && E.datos.rfc) || "") + '" data-acuse-mes="' + esc(x.mes || "") + '">Acuse</a>' : "";
    }
    function verAcuse(id, rfc, mes) {
        var pm = E.vista === "todas" ? partesMes() : { ejercicio: (E.datos && E.datos.ejercicio) || E.anio, mes: mes };      // «Todas»: el mes elegido arriba
        mes = +mes || pm.mes;
        var ej = pm.ejercicio || "", nombreMes = MESES[mes - 1] || "";
        Fiscontable.verPdf(acuseUrl(id), { titulo: "Acuse de la DIOT" + (nombreMes ? " · " + nombreMes + " " + ej : "") + (rfc ? " · " + rfc : ""),
                                           nombre: (rfc ? rfc + "_" : "") + "DIOT_Acuse" + (nombreMes ? "_" + ej + "-" + ("0" + mes).slice(-2) : "") + ".pdf" });
    }
    function sello(estado, texto) {
        var clase = { presentada: "xml-sello--verde", por_presentar: "xml-sello--ambar", revisa: "xml-sello--ambar", no_termina: "xml-sello--gris",
                      sin_efirma: "xml-sello--ambar", pendiente: "xml-sello--gris", en_curso: "xml-sello--gris", revisar: "xml-sello--rojo",
                      verificando: "xml-sello--gris", no_se_puede: "xml-sello--rojo", lista: "isn-sello-listo" }[estado] || "xml-sello--gris";
        return '<span class="xml-sello ' + clase + '">' + esc(texto) + "</span>";
    }
    /* Lo que dice la revisión, corto para la tabla (lo completo en el title y en la ventana) */
    function avisosCortos(a) {
        if (!a) return [];
        var t = (a.bloqueos || []).slice();
        (a.avisos || []).forEach(function (x) {
            if (/factura\(s\) recibida\(s\) pagada\(s\)/.test(x)) t.push(a.n_facturas + (a.n_facturas === 1 ? " factura con IVA pagada en el mes" : " facturas con IVA pagadas en el mes"));
            else if (/pago\(s\) en .* de facturas recibidas que no/.test(x)) t.push(a.pagos + (a.pagos === 1 ? " pago de una factura sin descargar" : " pagos de facturas sin descargar"));
            else t.push(x);
        });
        return t;
    }
    function estadoRevision(a) {
        if (!a.puede) return { estado: "no_se_puede", texto: "No se puede" };
        if (a.falta_efirma) return { estado: "sin_efirma", texto: "Falta la e.firma" };     // (7-dic) no frena: se pide al presentar
        if (a.requiere_ack || (a.avisos || []).length) return { estado: "revisa", texto: "Revisar" };
        return { estado: "lista", texto: "Lista" };
    }

    /* ------------------------------------------------------------ avisos de arriba (permiso, lote en curso, para revisar) */
    function pintarAvisos(d) {
        var i = (d && d.info) || info(), m = d ? d.motivo : (i && !i.permitido ? i.motivo : "");
        $("dt-motivo").textContent = m || "";
        $("dt-motivo").hidden = !m;
        var lotes = ((i && i.lotes) || []).filter(function (l) { return l.en_curso; }), pend = (i && i.pendientes) || [];
        var h = "";
        if (lotes.length) {
            var faltan = lotes.reduce(function (s, l) { var c = l.conteo || {}; return s + (c.pendiente || 0) + (c.en_curso || 0) + (c.verificando || 0); }, 0);
            h += "<span>Presentando la DIOT en ceros" + (lotes.length === 1 ? " de " + esc(lotes[0].periodo) : "") + (faltan ? ": faltan " + faltan + "." : ".") +
                ' <button type="button" class="xml-enlace" data-lote="' + esc(lotes[0].lote) + '">Ver avance</button></span>';
        }
        if (pend.length) {
            h += (h ? " " : "") + "<span>" + (pend.length === 1 ? "Una DIOT quedó" : pend.length + " DIOT quedaron") + " para revisar en el SAT." +
                ' <button type="button" class="xml-enlace" data-pendientes>Ver</button></span>';
        }
        $("dt-aviso").innerHTML = h;
        $("dt-aviso").className = "isn-aviso" + (pend.length ? " isn-aviso--error" : "");
        $("dt-aviso").hidden = !h;
        botones();
    }

    /* ------------------------------------------------------------ cabecera: vista, empresa, año, mes y botones verdes */
    function verVista(v) {
        E.vista = v;
        document.querySelectorAll("#dt-vistas [data-vista]").forEach(function (b) { b.setAttribute("aria-selected", String(b.dataset.vista === v)); });
        $("vista-empresa").hidden = v !== "empresa";
        $("vista-todas").hidden = v !== "todas";
        $("ctx-empresa").hidden = v !== "empresa";
        $("ctx-mes").hidden = v !== "todas";
        // como en Impuestos estatales (pase 49 D1): un botón verde por vista, en el mismo sitio; en «Todas mis empresas» no salen
        // «Cambiar empresa» (ni la franja de otra empresa) ni «Contraseña | e.firma»
        $("btn-ceros").hidden = v !== "empresa";
        $("btn-marcadas").hidden = v !== "todas";
        if (E.acceso) E.acceso.el.hidden = v !== "empresa";
        if (E.sel) E.sel.mostrar(v === "empresa");
        if (Fiscontable.vigilarEmpresaModulo) Fiscontable.vigilarEmpresaModulo();
        try { localStorage.setItem("declarar:vista", v); } catch (e) { /* nada */ }
        if (v === "todas" && !E.todas) cargarMes();
        if (v === "empresa" && !E.datos) cargarAnio();
        botones();
    }
    function porPresentar() {
        return E.datos ? E.datos.meses.filter(function (x) { return x.estado === "por_presentar"; }) : [];
    }
    function botones() {
        var b = $("btn-ceros"), m = porPresentar()[0];
        b.disabled = true;
        if (!puede()) b.title = motivo();
        else if (!E.datos) b.title = "Elige una empresa.";
        else if (!m) b.title = "No hay meses por presentar en " + E.datos.ejercicio + ".";
        else { b.disabled = false; b.title = "Revisa y presenta en ceros la DIOT de " + m.periodo + " (te pide tu PIN)."; }
        var n = marcadas().length, x = $("btn-marcadas");
        x.textContent = n ? "Presentar marcadas (" + n + ")" : "Presentar marcadas";
        x.disabled = !n || !puede();
        x.title = !puede() ? motivo() : n ? "Abre la revisión de las " + n + " marcadas y pide tu PIN una vez" : "Marca hasta " + TOPE + " empresas";
        pintarTraer();
    }
    function pintarTraer() {
        var t = $("btn-traer"), ciec = E.acceso && E.acceso.valor() === "ciec";
        t.disabled = !E.rfc;
        t.title = ciec ? "Trae los acuses que falten con la contraseña del SAT (pide captcha)." : "Trae los acuses que falten con la e.firma guardada.";
    }

    /* ------------------------------------------------------------ Una empresa */
    function opcionesAnio() {
        var lista = (E.datos && E.datos.ejercicios) || [mesMaximo().ejercicio];
        $("sel-anio").innerHTML = lista.map(function (a) { return '<option value="' + a + '"' + (+a === +E.anio ? " selected" : "") + ">" + a + "</option>"; }).join("");
    }
    async function cargarAnio() {
        if (!E.rfc) { pintarAnio(); return; }
        var n = ++E.cargandoAnio;
        $("dt-meses").innerHTML = '<tr><td colspan="7">Cargando…</td></tr>';
        try {
            var d = await pedir("/api/declaraciones/diot/anio?rfc=" + encodeURIComponent(E.rfc) + "&ejercicio=" + E.anio);
            if (n !== E.cargandoAnio) return;           // ya se pidió otra empresa u otro año
            // 7-dic-2026 (revisión de Fable): si la e.firma se subió desde la ventana de la DIOT, «Contraseña | e.firma» y la
            // lista de empresas también se enteran (antes seguían creyendo que no había hasta cambiar de empresa)
            var antes = E.efirma, c = E.empresas.filter(function (y) { return y.rfc === d.rfc; })[0];
            E.datos = d; E.efirma = d.efirma;
            if (c && d.efirma && !c.efirma) { c.efirma = true; c.nota = ""; }
            if (E.acceso && antes === false && d.efirma) E.acceso.empresa({ rfc: E.rfc, efirma: E.efirma, alta: true });
        } catch (e) {
            if (n !== E.cargandoAnio) return;
            E.datos = null;
            $("dt-meses").innerHTML = '<tr><td colspan="7">' + esc(e.message) + "</td></tr>";
            $("resumen").innerHTML = "";
            botones();
            return;
        }
        pintarAnio();
        avisosAnio(n);
    }
    function atencion(estado) { return estado === "por_presentar" || estado === "revisar" || estado === "verificando"; }
    function avisoMes(x) {
        var a = E.avisos[E.rfc + "|" + E.anio + "-" + x.mes];
        if (x.estado === "por_presentar") {
            if (a) return avisosCortos(a);
            if (E.pidiendo[E.rfc + "|" + E.anio + "-" + x.mes]) return ["Revisando…"];
            return x.anterior ? ["Antes: " + x.anterior] : [];
        }
        if ((x.estado === "revisar" || x.estado === "verificando" || x.estado === "pendiente" || x.estado === "en_curso") && x.mensaje) return [x.mensaje];
        return [];
    }
    function pintarAnio() {
        opcionesAnio();
        var d = E.datos;
        if (!d) {
            $("resumen").innerHTML = "";
            $("dt-meses").innerHTML = '<tr><td colspan="7">' + (E.rfc ? "" : "Elige una empresa con «Cambiar empresa».") + "</td></tr>";
            botones();
            return;
        }
        var r = d.resumen, pp = r.por_presentar_meses || [];
        $("resumen").innerHTML =
            '<div class="ctx-resumen__dato"><small>Presentadas en ' + d.ejercicio + "</small><b>" + r.presentadas + "</b></div>" +
            '<div class="ctx-resumen__dato' + (pp.length ? " ctx-resumen__dato--alerta" : "") + '"><small>Por presentar</small><b>' + r.por_presentar +
                (pp.length ? " · " + MESES[pp[0] - 1].toLowerCase() + (pp.length > 1 ? " y " + (pp.length - 1) + " más" : "") : "") + "</b></div>" +
            '<div class="ctx-resumen__dato"><small>Siguiente vencimiento</small><b>' + esc(largo(r.siguiente_vencimiento)) + "</b></div>" +
            // 7-dic-2026: no frena nada (se pide al presentar); aquí, su acceso para subirla de una vez
            (d.efirma || !puede() ? "" : '<div class="ctx-resumen__dato ctx-resumen__dato--alerta"><small>e.firma</small><b>Falta · ' +
                '<button type="button" class="xml-enlace" data-subir-efirma="' + esc(d.rfc) + '">Subirla</button></b></div>');
        $("dt-meses").innerHTML = d.meses.map(function (x) {
            var av = avisoMes(x), resto = [];
            if (x.estado === "presentada") resto = [x.tipo, dma(x.presentada_el)].filter(Boolean);
            var cl = atencion(x.estado) ? "dt-aviso-txt" : "dt-nota-txt";
            var movil = resto.map(esc).concat(x.acuse_id ? [acuseLink(x)] : []).concat(av.map(function (t) { return '<span class="' + cl + '">' + esc(t) + "</span>"; }));
            return '<tr data-mes="' + x.mes + '" class="dt-fila dt-fila--' + esc(x.estado) + '" tabindex="0">' +
                "<td><b>" + esc(MESES[x.mes - 1]) + "</b></td><td>" + sello(x.estado, x.estado_txt) + "</td>" +
                "<td>" + esc(x.tipo) + "</td><td>" + esc(x.operacion) + "</td><td>" + esc(dma(x.presentada_el)) + "</td><td>" + acuseLink(x) + "</td>" +
                '<td class="' + cl + '" title="' + esc(av.join(" · ")) + '">' + esc(av.join(" · ")) + "</td>" +
                '<td class="dt-movil">' + movil.join(" · ") + "</td></tr>";
        }).join("");
        botones();
    }
    /* La columna «Avisos» de los meses por presentar: la misma revisión de la ventana, de los 3 más recientes (sin tocar el SAT) */
    async function avisosAnio(n) {
        if (!puede() || !E.datos) return;
        var lista = porPresentar().slice(0, 3), rfc = E.rfc, anio = E.anio;
        lista.forEach(function (x) { E.pidiendo[rfc + "|" + anio + "-" + x.mes] = 1; });
        if (lista.length) pintarAnio();
        for (var i = 0; i < lista.length; i++) {
            var k = rfc + "|" + anio + "-" + lista[i].mes;
            try {
                var r = await pedir("/api/declaraciones/diot/avisos?ejercicio=" + anio + "&mes=" + lista[i].mes + "&rfcs=" + encodeURIComponent(rfc));
                E.avisos[k] = r.filas[0];
            } catch (e) { E.avisos[k] = { puede: true, bloqueos: [], avisos: [e.message] }; }
            delete E.pidiendo[k];
            if (n === E.cargandoAnio) pintarAnio();
        }
    }
    function clicMes(tr) {
        var x = E.datos && E.datos.meses.filter(function (m) { return String(m.mes) === tr.dataset.mes; })[0];
        if (!x) return;
        if (x.estado === "por_presentar") {
            if (!puede()) { Fiscontable.toast(motivo()); return; }
            FcDiot.revisar([E.datos.rfc], E.datos.ejercicio, x.mes);     // revisión de Fable: la empresa y el año de la tabla que se ve
        } else if (x.estado === "presentada") {
            if (x.acuse_id) verAcuse(x.acuse_id, E.datos.rfc, x.mes);
            else if (x.tipo === "Revisada en el SAT" && puede()) FcDiot.pendientes();
            else Fiscontable.toast(x.acuse ? "Su acuse está guardado, pero para verlo primero trae sus acuses del SAT con esta empresa." :
                "No hay acuse guardado de ese mes: tráelo del SAT con «Traer sus acuses del SAT».");
        } else if ((x.estado === "pendiente" || x.estado === "en_curso") && x.lote) FcDiot.lote(x.lote);
        else if (x.estado === "revisar" || x.estado === "verificando") FcDiot.pendientes();
        else if (x.estado === "no_termina") Fiscontable.toast("Ese mes todavía no termina.");
    }
    function ponerEmpresa(c) {
        if (!c || !c.rfc) return;
        E.rfc = c.rfc; E.nombre = c.alias || c.nombre || c.rfc;
        E.efirma = c.efirma !== false;
        E.datos = null;
        if (E.sel) E.sel.poner(E.rfc, E.nombre);
        if (E.acceso) E.acceso.empresa({ rfc: E.rfc, efirma: E.efirma, alta: true });
        cargarAnio();
    }

    /* 7-dic-2026 (el dueño): «Subir la e.firma» desde la página (resumen de «Una empresa» o una empresa de «Todas»): la misma
       ventana que sale al presentar (FcDiot.subirEfirma). Ya subida, se vuelve a leer lo que se ve */
    async function subirEfirma(rfc) {
        if (!window.FcDiot || !FcDiot.subirEfirma) return;
        var x = fila(rfc), a = E.avisos[llave(rfc)], c = E.empresas.filter(function (y) { return y.rfc === rfc; })[0];
        var nombre = (x && x.nombre) || (c && c.alias) || (E.datos && E.datos.rfc === rfc && E.datos.nombre) || rfc;
        var yaTenia = a ? !!a.efirma_guardada : (x ? !!x.efirma : !!(c && c.efirma));
        if (!(await FcDiot.subirEfirma({ rfc: rfc, nombre: nombre, yaTenia: yaTenia }))) return;
        if (c) { c.efirma = true; c.nota = ""; }
        Object.keys(E.avisos).forEach(function (k) { if (k.indexOf(rfc + "|") === 0) delete E.avisos[k]; });
        if (rfc === E.rfc) { E.efirma = true; if (E.acceso) E.acceso.empresa({ rfc: E.rfc, efirma: true, alta: true }); }
        if (E.vista === "todas") { E.datos = null; cargarMes(); if (E.marcas[rfc]) pedirAvisos(); } else { E.todas = null; cargarAnio(); }
    }

    /* ------------------------------------------------------------ Traer los acuses del año (solo consulta) */
    async function ciecGuardada(rfc) {
        try {
            var r = await fetch(API + "/api/clientes/" + encodeURIComponent(rfc) + "/efirma-estado", { credentials: "include" });
            return r.ok ? !!(await r.json()).ciec_guardada : false;
        } catch (e) { return false; }
    }
    function seguir(job, rfc, anio) {
        var reloj = setInterval(async function () {
            try {
                var r = await fetch(API + "/api/trabajos/" + encodeURIComponent(job), { credentials: "include" });
                var t = r.ok ? await r.json() : { estado: "error", mensaje_error: await Fiscontable.leerError(r) };
                if (t.estado === "procesando") return;
                clearInterval(reloj);
                if (t.estado === "cancelado") return;
                var bien = t.estado === "completado";
                Fiscontable.toast(bien ? "Listo: los acuses de la DIOT de " + anio + " ya están al día." : "DIOT " + anio + ": " + (t.mensaje_error || "no se pudo."));
                if (rfc === E.rfc && +anio === +E.anio) cargarAnio();
                if (Fiscontable.refrescarDescargas) Fiscontable.refrescarDescargas();
            } catch (e) { clearInterval(reloj); }
        }, 3000);
    }
    async function traer() {
        if (!E.rfc) return;
        var rfc = E.rfc, nombre = E.nombre, anio = E.anio, b = $("btn-traer");
        if (E.acceso) E.acceso.usado();
        if (E.acceso && E.acceso.valor() === "ciec" && window.FcConContrasena) {
            FcConContrasena.abrir({
                rfc: rfc, nombre: nombre, guardada: await ciecGuardada(rfc), que: "Acuses de la DIOT " + anio,
                nota: "El SAT pide un captcha.",
                enviar: async function (ciec) {
                    var x = await FcConContrasena.pedir("/api/declaraciones/diot/ciec", { rfc: rfc, ejercicio: +anio, acuses: true, ciec: ciec });
                    seguir(x.job_id, rfc, anio);
                    return [x.job_id];
                }
            });
            return;
        }
        b.disabled = true;
        try {
            var d = await pedir("/api/declaraciones/diot/efirma", { rfc: rfc, ejercicio: +anio });
            Fiscontable.toast(d.aviso || "Bajando los acuses de la DIOT de " + anio + " con la e.firma.");
            seguir(d.job_id, rfc, anio);
            if (Fiscontable.refrescarDescargas) Fiscontable.refrescarDescargas();
        } catch (e) { Fiscontable.avisar(e.message); }
        finally { b.disabled = false; pintarTraer(); }
    }

    /* ------------------------------------------------------------ Todas mis empresas */
    function opcionesMes() {
        var mm = mesMaximo(), a = mm.ejercicio, m = mm.mes, h = "";
        if (!E.mes) E.mes = a + "-" + m;
        for (var i = 0; i < 14 && a >= 2025; i++) {
            var v = a + "-" + m;
            h += '<option value="' + v + '"' + (v === E.mes ? " selected" : "") + ">" + MESES[m - 1] + " " + a + "</option>";
            m -= 1; if (!m) { m = 12; a -= 1; }
        }
        $("sel-mes").innerHTML = h;
    }
    function partesMes() { var p = String(E.mes).split("-"); return { ejercicio: +p[0], mes: +p[1] }; }
    async function cargarMes() {
        var n = ++E.cargandoMes, pm = partesMes();
        $("dt-empresas").innerHTML = '<tr><td colspan="5">Cargando…</td></tr>';
        try {
            var d = await pedir("/api/declaraciones/diot/mes?ejercicio=" + pm.ejercicio + "&mes=" + pm.mes);
            if (n !== E.cargandoMes) return;
            E.todas = d;
        } catch (e) {
            if (n !== E.cargandoMes) return;
            E.todas = null;
            $("dt-empresas").innerHTML = '<tr><td colspan="5">' + esc(e.message) + "</td></tr>";
            return;
        }
        // las marcas que ya no se pueden (se presentaron, van en la fila) se quitan
        Object.keys(E.marcas).forEach(function (r) { var x = fila(r); if (!x || !marcable(x)) delete E.marcas[r]; });
        pintarMes();
    }
    function fila(rfc) { return E.todas ? E.todas.empresas.filter(function (x) { return x.rfc === rfc; })[0] : null; }
    function marcable(x) { return x.estado === "por_presentar"; }          // (7-dic) también sin e.firma: se pide al presentar
    function marcadas() { return Object.keys(E.marcas).filter(function (r) { return E.marcas[r]; }); }
    function llave(rfc) { return rfc + "|" + E.mes; }
    function pintarMes() {
        var d = E.todas;
        if (!d) return;
        $("dt-empresas").innerHTML = d.empresas.length ? d.empresas.map(function (x) {
            var a = E.avisos[llave(x.rfc)], av = [], st = { estado: x.estado, texto: x.estado_txt };
            // 7-dic-2026 (el dueño): sin e.firma (o vencida, lo dice la revisión al marcarla) dice «Falta la e.firma» con su acceso
            var sinEf = x.estado === "por_presentar" && (a ? !!a.falta_efirma : !x.efirma);
            if (sinEf) st = { estado: "sin_efirma", texto: "Falta la e.firma" };
            var subir = sinEf && puede() ? '<button type="button" class="xml-enlace" data-subir-efirma="' + esc(x.rfc) + '">Subir la e.firma</button>' : "";
            if (x.estado === "por_presentar" && a) { st = estadoRevision(a); av = avisosCortos(a); }
            else if (x.estado === "por_presentar" && E.pidiendo[llave(x.rfc)]) av = ["Revisando…"];
            else if (x.estado === "por_presentar" && x.anterior) av = ["Antes: " + x.anterior];
            else if (x.estado === "presentada" && x.presentada_el) st.texto = "Presentada · " + dma(x.presentada_el);
            else if ((x.estado === "revisar" || x.estado === "verificando" || x.estado === "pendiente" || x.estado === "en_curso") && x.mensaje) av = [x.mensaje];
            var cl = atencion(x.estado) ? "dt-aviso-txt" : "dt-nota-txt";
            var si = marcable(x) && puede(), movil = (x.estado === "presentada" ? [] : [esc(x.rfc)]).concat(x.acuse_id ? [acuseLink(x)] : [])
                .concat(av.map(function (t) { return '<span class="' + cl + '">' + esc(t) + "</span>"; })).concat(subir ? [subir] : []);
            return '<tr data-rfc="' + esc(x.rfc) + '" class="dt-fila dt-fila--' + esc(x.estado) + '">' +
                '<td><input type="checkbox" data-marca="' + esc(x.rfc) + '"' + (si && E.marcas[x.rfc] ? " checked" : "") + (si ? "" : " disabled") +
                    ' aria-label="Marcar ' + esc(x.nombre) + '"></td>' +
                '<td><button type="button" class="isn-enlace-empresa" data-abrir="' + esc(x.rfc) + '" title="Ver sus meses">' + esc(x.nombre) + '</button><br><span class="isn-nota">' + esc(x.rfc) + "</span></td>" +
                "<td>" + sello(st.estado, st.texto) + "</td>" +
                '<td class="' + cl + '" title="' + esc(av.join(" · ")) + '">' + subir + esc(av.join(" · ")) + "</td><td>" + acuseLink(x) + "</td>" +
                '<td class="dt-movil">' + movil.join(" · ") + "</td></tr>";
        }).join("") : '<tr><td colspan="5">Todavía no tienes empresas registradas.</td></tr>';
        if (E.bus) E.bus.aplicar();                    // el buscador, antes de contar (lo que se ve decide «Marcar»)
        contar();
    }
    // 4-dic-2026 (pase 49, el dueño: un buscador por nombre o RFC en toda lista de empresas): las que se ven con la búsqueda
    function seVen() {
        var v = {};
        $("dt-empresas").querySelectorAll("tr[data-rfc]").forEach(function (tr) { if (!window.FcBuscarEmpresas || !FcBuscarEmpresas.fuera(tr)) v[tr.dataset.rfc] = 1; });
        return v;
    }
    function contar() {
        var mk = marcadas(), con = mk.filter(function (r) { var a = E.avisos[llave(r)]; return a && estadoRevision(a).estado !== "lista"; }).length;
        $("mv-resumen").textContent = mk.length ? mk.length + (mk.length === 1 ? " marcada" : " marcadas") + (con ? " · " + con + " con avisos" : "") : "";
        var elegibles = E.todas ? E.todas.empresas.filter(function (x) { return marcable(x); }).length : 0;
        // (pase 49) marcada, vacía o con rayita según las que se ven: la pinta el buscador común (assets/js/comun/buscar-empresas.js)
        if (E.bus) E.bus.aplicar();
        else $("mv-todos").checked = !!mk.length && mk.length >= Math.min(TOPE, elegibles);
        $("mv-todos").disabled = !elegibles || !puede();
        botones();
    }
    var reloj = null;
    function pedirAvisos() {
        clearTimeout(reloj);
        reloj = setTimeout(async function () {
            var pm = partesMes(), mes = E.mes;
            var faltan = marcadas().filter(function (r) { return !E.avisos[llave(r)] && !E.pidiendo[llave(r)]; }).slice(0, TOPE);
            if (!faltan.length) return;
            faltan.forEach(function (r) { E.pidiendo[llave(r)] = 1; });
            pintarMes();
            try {
                var r = await pedir("/api/declaraciones/diot/avisos?ejercicio=" + pm.ejercicio + "&mes=" + pm.mes + "&rfcs=" + encodeURIComponent(faltan.join(",")));
                r.filas.forEach(function (f) { E.avisos[f.rfc + "|" + mes] = f; });
            } catch (e) { Fiscontable.toast(e.message); }
            faltan.forEach(function (r) { delete E.pidiendo[r + "|" + mes]; });
            if (mes === E.mes) pintarMes();
        }, 250);
    }
    function marcar(rfc, si) {
        if (si && !E.marcas[rfc] && marcadas().length >= TOPE) {
            Fiscontable.toast("Hasta " + TOPE + " empresas por vez.");
            return false;
        }
        if (si) E.marcas[rfc] = 1; else delete E.marcas[rfc];
        return true;
    }
    function presentarMarcadas() {
        var mk = marcadas(), pm = partesMes();
        if (!mk.length) return;
        FcDiot.revisar(mk, pm.ejercicio, pm.mes);
    }

    /* ------------------------------------------------------------ arranque */
    async function arrancar() {
        if (!(await Fiscontable.exigirModulo("declaraciones"))) return;
        if (location.hash === "#diot") history.replaceState(null, "", location.pathname + location.search);   // (pase 48 K) el atajo del buscador
        // «Contraseña | e.firma»: el mismo selector (y la misma preferencia) de Declaraciones presentadas, donde también se traen
        // los acuses de la DIOT
        if (window.FcAcceso) {
            E.acceso = FcAcceso.crear({ clave: "acceso_declaraciones", alCambiar: pintarTraer });
            $("dt-acceso").replaceWith(E.acceso.el);
        }
        var datos = await FcDiot.cargar();
        if (datos && datos.permitido) {
            E.empresas = datos.empresas.map(function (e) { return { rfc: e.rfc, alias: e.nombre, efirma: e.efirma, nota: e.efirma ? "" : "sin e.firma" }; });
        } else {
            var cl = window.FcEmpresa ? await FcEmpresa.clientes() : [];
            E.empresas = (cl || []).map(function (c) { return { rfc: c.rfc, alias: c.alias || c.rfc }; });
        }
        // 25-dic-2026: se lee al final: si la cambiaron arriba mientras abría, la página se quedaba con la de antes
        var activa = await Fiscontable.empresaActiva().catch(function () { return null; });
        if (window.FcEmpresa) E.sel = FcEmpresa.enlace({ lugar: $("dt-cambiar"), lista: async function () { return E.empresas; }, alElegir: ponerEmpresa });
        E.anio = mesMaximo().ejercicio;
        opcionesAnio();
        opcionesMes();
        var c = (activa && E.empresas.filter(function (x) { return x.rfc === activa.rfc; })[0]) || E.empresas[0] || null;
        var v = "empresa";
        try { if (localStorage.getItem("declarar:vista") === "todas") v = "todas"; } catch (e) { /* nada */ }
        if (/[?&]vista=todas/.test(location.search)) v = "todas";
        if (c) { E.rfc = c.rfc; E.nombre = c.alias; E.efirma = c.efirma !== false; if (E.sel) E.sel.poner(E.rfc, E.nombre);
                 if (E.acceso) E.acceso.empresa({ rfc: E.rfc, efirma: E.efirma, alta: true }); }
        verVista(v);
        if (v === "todas") cargarAnio();               // para que al pasar a «Una empresa» ya esté
        pintarAvisos();
    }

    document.addEventListener("click", function (ev) {
        var b = ev.target.closest("#dt-vistas [data-vista]");
        if (b) { verVista(b.dataset.vista); return; }
        var ac = ev.target.closest(".dt-acuse");
        if (ac) {
            if (ev.button || ev.ctrlKey || ev.metaKey || ev.shiftKey) return;         // abrir en otra pestaña: como siempre
            ev.preventDefault(); ev.stopPropagation();
            verAcuse(ac.dataset.acuse, ac.dataset.acuseRfc, ac.dataset.acuseMes);
            return;
        }
        var l = ev.target.closest("[data-lote]");
        if (l) { FcDiot.lote(l.dataset.lote); return; }
        if (ev.target.closest("[data-pendientes]")) { FcDiot.pendientes(); return; }
        var se = ev.target.closest("#vista-empresa [data-subir-efirma], #vista-todas [data-subir-efirma]");
        if (se) { subirEfirma(se.dataset.subirEfirma); return; }
        var ab = ev.target.closest("[data-abrir]");
        if (ab) {
            var x = fila(ab.dataset.abrir), pm = partesMes();
            E.anio = pm.ejercicio;
            verVista("empresa");                       // primero la vista: así el enlace ya enseña la empresa nueva (y su franja)
            ponerEmpresa(E.empresas.filter(function (y) { return y.rfc === ab.dataset.abrir; })[0] || { rfc: ab.dataset.abrir, alias: x ? x.nombre : ab.dataset.abrir, efirma: x ? x.efirma : true });
            return;
        }
        var tr = ev.target.closest("#dt-meses tr[data-mes]");
        if (tr) { clicMes(tr); return; }
    });
    document.addEventListener("keydown", function (ev) {
        var tr = ev.target.closest && ev.target.closest("#dt-meses tr[data-mes]");
        if (tr && (ev.key === "Enter" || ev.key === " ")) { ev.preventDefault(); clicMes(tr); }
    });
    $("dt-empresas").addEventListener("change", function (ev) {
        var c = ev.target.closest("[data-marca]");
        if (!c) return;
        if (!marcar(c.dataset.marca, c.checked)) c.checked = false;
        contar();
        pedirAvisos();
    });
    $("mv-todos").addEventListener("change", function () {
        var si = this.checked, ven = seVen();         // (pase 49) con la búsqueda, solo las que se ven; las ocultas siguen como estaban
        if (!si) Object.keys(E.marcas).forEach(function (r) { if (ven[r]) delete E.marcas[r]; });
        else {
            var eleg = (E.todas ? E.todas.empresas : []).filter(function (x) { return marcable(x) && ven[x.rfc]; });
            eleg.forEach(function (x) { marcar(x.rfc, true); });
            if (eleg.length > TOPE) Fiscontable.toast("Se marcaron " + TOPE + ": hasta " + TOPE + " por vez.");
        }
        pintarMes();
        pedirAvisos();
    });
    $("sel-anio").addEventListener("change", function () { E.anio = +this.value; cargarAnio(); });
    $("sel-mes").addEventListener("change", function () { E.mes = this.value; E.marcas = {}; E.todas = null; cargarMes(); });
    $("btn-ceros").addEventListener("click", function () {
        var m = porPresentar()[0];
        if (m && E.datos) FcDiot.revisar([E.datos.rfc], E.datos.ejercicio, m.mes);
    });
    $("btn-marcadas").addEventListener("click", presentarMarcadas);
    $("btn-traer").addEventListener("click", traer);
    window.addEventListener("fiscontable:diot-info", function (ev) { pintarAvisos(ev.detail); });
    // al presentar, al terminar un lote o al cambiar una fila, se vuelve a leer lo que se ve (las revisiones de antes ya no valen)
    window.addEventListener("fiscontable:diot-cambio", function () {
        E.avisos = {};
        if (E.vista === "todas") { E.datos = null; cargarMes(); } else { E.todas = null; cargarAnio(); }
    });
    window.addEventListener("fiscontable:empresa", function (ev) {
        var c = ev.detail && E.empresas.filter(function (x) { return x.rfc === ev.detail.rfc; })[0];
        if (c && c.rfc !== E.rfc) ponerEmpresa(c);
    });
    if (window.FcBuscarEmpresas) E.bus = FcBuscarEmpresas.poner($("dt-empresas"), { filas: "tr[data-rfc]", antes: document.querySelector("#vista-todas .xml-tabla-caja"),
        casillas: "[data-marca]", todas: $("mv-todos"), lleno: function () { return marcadas().length >= TOPE; } });
    arrancar();
})();
