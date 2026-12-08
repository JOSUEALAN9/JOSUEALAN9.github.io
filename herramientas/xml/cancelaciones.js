/*
 * herramientas/xml/cancelaciones.js — Cancelaciones ante el SAT con el CSD de la empresa (vía MultiFacturas):
 *   · «Por responder»: solicitudes de proveedores que esperan respuesta (aceptar o rechazar, una por una).
 *   · «Cancelar emitidas»: cualquier CFDI emitido del mes (de la biblioteca), aunque no se timbrara aquí.
 *   · «Historial»: lo que se mandó, su resultado, «Revisar en el SAT» y el acuse.
 * Cada envío pide confirmar ese documento: no hay acciones en lote.
 */
(function () {
    "use strict";
    var API = Fiscontable.API;
    var esc = Fiscontable.escapar;
    var $ = function (id) { return document.getElementById(id); };
    var MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
    var TIPOS = { I: "Ingreso", E: "Egreso", P: "Pago", N: "Nómina", T: "Traslado" };
    var q = new URLSearchParams(location.search);
    var E = { empresa: null, rfc: null, periodo: null, anio: null, mes: null, vista: ["emitidas", "historial"].indexOf(q.get("vista")) >= 0 ? q.get("vista") : "recibidas",
              datos: null, emitidas: null, buscar: "", actual: null, ocupado: false };

    async function api(ruta, opciones) {
        var r = await fetch(API + ruta, Object.assign({ credentials: "include" }, opciones || {}));
        if (!r.ok) throw new Error(await Fiscontable.leerError(r));
        return r.json();
    }
    function enviar(ruta, cuerpo) { return api(ruta, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo || {}) }); }
    function m(v) { return "$" + (Number(v) || 0).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
    function aviso(t, mal) { if (window.Fiscontable && Fiscontable.avisoBien && Fiscontable.avisoBien($("aviso"), t, mal ? false : undefined)) return; var a = $("aviso"); a.innerHTML = t || ""; a.className = "isn-aviso" + (mal ? " isn-aviso--error" : ""); a.hidden = !t; }
    function base() { return "/api/cancelaciones/" + encodeURIComponent(E.rfc); }
    function fecha(iso) {
        if (!iso) return "";
        var d = new Date(iso.length > 10 && !/Z|[+-]\d\d:\d\d$/.test(iso) ? iso + "Z" : iso);
        return isNaN(d) ? iso : d.toLocaleString("es-MX", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
    }
    function detalleUrl(u) { return "/herramientas/xml/detalle/?rfc=" + encodeURIComponent(E.rfc) + "&uuid=" + encodeURIComponent(u) + "&desde=cancelaciones"; }
    // El folio fiscal abre la factura (si su XML está en la biblioteca)
    function fechaCorta(iso) {
        var d = new Date((iso || "").slice(0, 10) + "T12:00:00");
        return isNaN(d) ? iso : d.toLocaleDateString("es-MX", { weekday: "short", day: "numeric", month: "short" });
    }
    // 24-nov-2026 (decisión E, revisión): sin target, como las demás tablas de facturas: clic = mini detalle (como hoy);
    // Ctrl/Cmd+clic o clic medio = otra pestaña (lo hace el navegador, es un enlace real)
    function uuidCorto(u) { return '<a class="ca-uuid ca-liga" href="' + detalleUrl(u) + '" title="Ver la factura (Ctrl+clic: en otra pestaña) · ' + esc(u) + '">' + esc(u.slice(0, 8)) + "…" + esc(u.slice(-4)) + "</a>"; }
    function estadoSat(x) {
        if (!x || !x.estado_sat) return '<span class="ca-gris">Sin revisar</span>';
        var t = x.estado_sat + (x.estatus_cancelacion ? " · " + x.estatus_cancelacion : "");
        return '<span class="ca-pill ca-pill--' + (x.estado_sat === "Cancelado" ? "no" : /proceso/i.test(x.estatus_cancelacion || "") ? "proc" : "si") + '">' + esc(t) + "</span>";
    }

    /* ------------------------------------------------------------ inicio */
    /* 1-dic-2026 (pase 47, el dueño: «quedarnos con lo que ya tenemos en otros módulos, unificarlos»). La empresa y el mes
       («Cancelar emitidas» va por mes) son los de la barra de arriba, como en Administración de XML y Conciliación: cambiarlos
       allá recarga esta página y se recuerdan igual. Ya no hay selector propio. Un enlace con empresa o mes (…?rfc=&anio=&mes=,
       desde el detalle de la factura, Facturar o el Buzón) los pone como los de arriba y los quita de la dirección. */
    function mesDeUrl() {
        var anio = q.get("anio"), mes = q.get("mes");
        return /^\d{4}$/.test(anio || "") && +mes >= 1 && +mes <= 12 ? anio + "-" + ("0" + (+mes)).slice(-2) : null;
    }
    async function iniciar() {
        if (!(await Fiscontable.exigirModulo("cancelaciones"))) return;
        var activa = await Fiscontable.empresaActiva(), periodo = await Fiscontable.periodoActivo();
        var pedida = (q.get("rfc") || "").toUpperCase(), pedido = mesDeUrl();
        if (pedida && (!activa || activa.rfc !== pedida)) {
            try { await Fiscontable.elegirEmpresa(pedida); activa = await Fiscontable.empresaActiva(); } catch (e) { /* se queda la activa */ }
        }
        if (pedido && pedido !== periodo) {
            try { await Fiscontable.elegirPeriodo(pedido); periodo = await Fiscontable.periodoActivo(); } catch (e) { /* se queda el de arriba */ }
        }
        if (q.get("rfc") || q.get("anio") || q.get("mes")) Fiscontable.url({ rfc: null, anio: null, mes: null });
        ponerContexto(activa, periodo);
        eventos();
        ponerVista(E.vista);
        // Si cambias de empresa o de mes en la barra de arriba, la página se vuelve a cargar con eso
        window.addEventListener("fiscontable:empresa", function (e) {
            ponerContexto(e.detail, E.periodo);
            if (E.ocupado) return;          // a medio envío al SAT: al terminar, ese envío vuelve a cargar (ya con la empresa nueva)
            cerrarVentanas(); cargar();
        });
        window.addEventListener("fiscontable:periodo", function (e) {
            ponerContexto(E.empresa, e.detail);
            if (E.vista === "emitidas" && E.rfc) { if (!E.ocupado) cerrarVentanas(); cargarEmitidas(); } else E.emitidas = null;
        });
        await cargar();
    }

    function ponerContexto(empresa, periodo) {
        E.empresa = empresa || null;
        E.rfc = (empresa && empresa.rfc) || null;
        E.periodo = /^\d{4}-\d{2}$/.test(periodo || "") ? periodo : null;
        E.anio = E.periodo ? +E.periodo.slice(0, 4) : null;
        E.mes = E.periodo ? +E.periodo.slice(5, 7) : null;
    }
    function cerrarVentanas() { $("modal-cancelar").hidden = true; $("modal-responder").hidden = true; }
    // Sin empresa en la barra de arriba: se dice y un botón abre ese selector
    function pintarSinContexto() {
        var caja = $("sin-contexto");
        $("ctx-movil").hidden = !E.rfc;
        $("ctx-movil").textContent = E.rfc ? ((E.empresa && (E.empresa.alias || E.empresa.nombre)) || E.rfc) + " · " + E.rfc : "";
        caja.hidden = !!E.rfc;
        $("contenido").hidden = !E.rfc;
        if (E.rfc) return;
        $("estado").hidden = true;
        caja.innerHTML = '<p class="ctx-vacio__titulo">¿De qué empresa?</p><p>Elígela en la barra de arriba. Cancelaciones trabaja con la empresa de la barra.</p>' +
            '<div class="ctx-vacio__acciones"><button type="button" class="xml-btn xml-btn--primario" data-elegir="fc-btn-empresa">Elegir empresa</button></div>';
    }

    function ponerVista(v) {
        E.vista = v;
        document.querySelectorAll("[data-vista]").forEach(function (b) { b.setAttribute("aria-selected", b.dataset.vista === v ? "true" : "false"); });
        ["recibidas", "emitidas", "historial"].forEach(function (k) { $("v-" + k).hidden = k !== v; });
        Fiscontable.url({ vista: v });
        // (al abrir la página las pide cargar(), ya con los datos de la empresa: antes podían llegar primero y «Cancelar…» del
        // enlace del detalle fallaba por no tener todavía los motivos)
        if (v === "emitidas" && E.rfc && E.listo && !E.emitidas) cargarEmitidas();
    }

    /* ------------------------------------------------------------ datos */
    async function cargar() {
        E.emitidas = null;
        var turno = E.turno = (E.turno || 0) + 1;          // si cambian de empresa a media carga, cuenta la última
        pintarSinContexto();
        if (!E.rfc) { E.datos = null; E.listo = true; aviso(""); return; }
        var datos = null;
        try { datos = await api(base()); if (turno === E.turno) aviso(""); }
        catch (e) { if (turno === E.turno) aviso(esc(e.message), true); }
        if (turno !== E.turno) return;
        E.datos = datos; E.listo = true;
        pintarEstado();
        pintarPendientes();
        pintarHistorial();
        if (E.vista === "emitidas") cargarEmitidas();
    }

    async function cargarEmitidas() {
        $("emit-mes").hidden = !E.periodo;
        $("emit-mes").textContent = E.periodo ? MESES[E.mes - 1] + " " + E.anio : "";
        if (!E.periodo) {           // sin mes en la barra de arriba: se pide ahí (un botón abre ese selector)
            E.emitidas = null;
            $("tb-emit").innerHTML = '<tr><td colspan="7" class="xml-vacio">Elige el mes en la barra de arriba para ver sus facturas emitidas. ' +
                '<button type="button" class="xml-enlace" data-elegir="fc-btn-periodo">Elegir mes</button></td></tr>';
            return;
        }
        var turno = E.turnoEmit = (E.turnoEmit || 0) + 1, rfc = E.rfc, filas = [];
        $("tb-emit").innerHTML = '<tr><td colspan="7" class="xml-vacio">Cargando…</td></tr>';
        try { filas = (await api(base() + "/emitidas?anio=" + E.anio + "&mes=" + E.mes)).filas; }
        catch (e) { if (turno === E.turnoEmit) aviso(esc(e.message), true); }
        if (turno !== E.turnoEmit || rfc !== E.rfc) return;
        E.emitidas = filas;
        pintarEmitidas();
        var pedido = (q.get("cancelar") || "").toUpperCase();
        if (pedido && !E.yaAbierto && E.datos && E.emitidas.some(function (x) { return x.uuid === pedido; })) {
            E.yaAbierto = true; abrirCancelar(pedido);
            Fiscontable.url({ cancelar: null });          // ya se abrió: con F5 no vuelve a salir sola
        }
    }

    function pintarEstado() {
        var d = E.datos, caja = $("estado");
        if (!d) { caja.hidden = true; return; }
        var s = d.estado, t = [];
        if (s.pruebas) t.push('<b>Modo de pruebas:</b> todo va al ambiente de pruebas de MultiFacturas, sin efecto ante el SAT.');
        if (!s.listo) t.push("<b>Para cancelar o responder falta</b> " + esc(s.faltan.join(" y ")) + '. <a href="/herramientas/facturar/?vista=config">Ir a la configuración de Facturar</a>');
        caja.innerHTML = t.join("<br>");
        caja.className = "ca-estado" + (s.listo ? "" : " ca-estado--falta");
        caja.hidden = !t.length;
        $("n-pend").textContent = d.pendientes.length ? "(" + d.pendientes.length + ")" : "";
        $("n-proc").textContent = d.en_proceso ? "(" + d.en_proceso + " en proceso)" : "";
        var rs = d.respuesta_sat;
        $("consultado").textContent = d.consultado_en ? "Última búsqueda en el SAT: " + fecha(d.consultado_en) +
            (rs && (rs.codigo || rs.texto) ? " · contestó: " + [rs.codigo, rs.texto].filter(Boolean).join(" ") + " (" + (rs.n || 0) + " solicitud(es))" : "") + "." :
            "Todavía no se ha buscado en el SAT. Las que avisa el Buzón Tributario salen aquí solas.";
    }

    function pintarPendientes() {
        var lista = (E.datos && E.datos.pendientes) || [];
        $("tb-pend").innerHTML = lista.length ? lista.map(function (p) {
            var x = p.xml;
            var origen = p.origen === "buzon" ? '<span class="ca-pill ca-pill--proc" title="El SAT la avisó en el Buzón Tributario">Avisada en el Buzón</span>'
                                              : '<span class="ca-pill ca-pill--si" title="La trajo la consulta del SAT">Encontrada en el SAT</span>';
            // Ya se había respondido y el emisor la volvió a pedir
            var previas = p.respuestas || [];
            var ultima = previas[previas.length - 1] || (p.antes ? { accion: p.antes.respuesta, en: p.antes.en } : null);
            // (revisión) la rechazó aquí, el emisor la volvió a pedir y esa venció: lo último es el vencimiento, no el rechazo
            if (p.antes && p.antes.respuesta === "plazo_vencido" && ultima && (p.antes.en || "") > (ultima.en || "")) ultima = { accion: p.antes.respuesta, en: p.antes.en };
            // 4-dic-2026 (pase 49, plazo vencido): si la anterior venció sin respuesta se dice su último día (antes.limite, día de
            // México; antes.en va en UTC y daría el día siguiente)
            var vencio = ultima && ultima.accion === "plazo_vencido";
            var otraVez = ultima ? '<span class="ca-otra-vez">↻ ' + (p.veces > 1 ? p.veces + "ª solicitud" : "Otra solicitud") + " · " +
                (vencio ? "la anterior venció" + (p.antes.limite ? " el " + esc(fechaCorta(p.antes.limite)) : "") + " sin respuesta" :
                 "la " + (ultima.accion === "aceptar" ? "aceptaste" : ultima.accion === "rechazar" ? "rechazaste" : "respondiste") +
                 (ultima.en ? " el " + esc(fechaCorta(ultima.en.slice(0, 10))) : "")) + " y el emisor la volvió a pedir</span>" : "";
            return "<tr><td>" + uuidCorto(p.uuid) + (p.pruebas ? ' <span class="ca-gris">(pruebas)</span>' : "") + '<span class="ca-bloque">' + origen + "</span>" + otraVez +
                (p.limite ? '<span class="ca-gris ca-bloque">Responde a más tardar el ' + esc(fechaCorta(p.limite)) + "</span>" : "") + "</td>" +
                "<td class=\"fi-nombre\">" + (x ? esc(x.emisor.nombre || "") + "<small>" + esc(x.emisor.rfc || "") + "</small>"
                    : (p.emisor ? esc(p.emisor) + "<small>No tienes este XML en la biblioteca</small>" : '<span class="ca-gris">No tienes este XML en la biblioteca</span>')) + "</td>" +
                "<td>" + (x ? esc(x.fecha) : "") + "</td><td class=\"xml-num\">" + (x ? m(x.total) : "") + "</td><td>" + (x ? estadoSat(x) : "") + "</td>" +
                '<td class="ca-acciones"><button type="button" class="xml-btn" data-responder="1" data-uuid="' + esc(p.uuid) + '">Aceptar</button>' +
                '<button type="button" class="xml-btn" data-responder="0" data-uuid="' + esc(p.uuid) + '">Rechazar</button></td></tr>';
        }).join("") : '<tr><td colspan="6" class="xml-vacio">' + (E.datos && E.datos.consultado_en ? "No hay solicitudes esperando tu respuesta." : "Usa «Buscar en el SAT» para ver si alguien pidió cancelar una factura que recibiste.") + "</td></tr>";
    }

    function pintarEmitidas() {
        var b = E.buscar.toLowerCase();
        var lista = (E.emitidas || []).filter(function (x) {
            return !b || (x.folio + " " + (x.receptor.nombre || "") + " " + (x.receptor.rfc || "") + " " + x.uuid).toLowerCase().indexOf(b) >= 0;
        });
        $("tb-emit").innerHTML = lista.length ? lista.map(function (x) {
            var s = x.solicitud, cancelada = x.estado_sat === "Cancelado" || (s && s.estado === "cancelado");
            var proceso = s && (s.estado === "en_proceso" || s.estado === "sin_confirmar");
            return '<tr class="' + (cancelada ? "fi-cancelada" : "") + '"><td>' + esc(x.fecha) + '</td><td><a class="ca-liga" href="' + detalleUrl(x.uuid) + '" title="Ver la factura (Ctrl+clic: en otra pestaña)">' + esc(x.folio || x.uuid.slice(0, 8)) + "</a>" +
                (x.en_fiscontable ? ' <span class="ca-gris" title="Timbrada en Fiscontable">· Facturar</span>' : "") + "</td><td>" + esc(TIPOS[x.tipo] || x.tipo) + "</td>" +
                '<td class="fi-nombre">' + esc(x.receptor.nombre || "") + "<small>" + esc(x.receptor.rfc || "") + "</small></td>" +
                '<td class="xml-num">' + m(x.total) + "</td><td>" + estadoSat(x) + (s && !cancelada ? '<br><span class="ca-gris">' + esc(estadoTexto(s.estado)) + "</span>" : "") + "</td>" +
                '<td class="ca-acciones">' + (cancelada ? '<span class="ca-gris">Cancelada</span>' : proceso ? '<span class="ca-gris">Solicitud enviada</span>' :
                    '<button type="button" class="xml-btn ca-peligro-suave" data-cancelar="' + esc(x.uuid) + '">Cancelar…</button>') + "</td></tr>";
        }).join("") : '<tr><td colspan="7" class="xml-vacio">' + (E.emitidas && E.emitidas.length ? "Nada coincide con la búsqueda." :
            "No hay facturas emitidas de " + MESES[E.mes - 1] + " " + E.anio + " en la biblioteca. Descárgalas o cárgalas en Administración de XML.") + "</td></tr>";
    }

    function estadoTexto(e) {
        return { en_proceso: "En proceso (el receptor debe aceptar)", sin_confirmar: "Enviada, el SAT aún no la refleja", cancelado: "Cancelada",
                 error: "No se hizo", rechazo_receptor: "El receptor la rechazó", aceptada: "Aceptada", rechazada: "Rechazada",
                 plazo_vencido: "Venció el plazo sin respuesta" }[e] || e;     // 4-dic-2026 (pase 49): nadie respondió a tiempo
    }

    // 4-dic-2026 (pase 49 Y1): «en_sat» = una solicitud del Buzón que se atendió fuera de Fiscontable y ya está cancelada en el SAT
    // (la forma va en su detalle: «Automática (plazo vencido)», «Aceptada fuera de Fiscontable»…; el motivo, si se sabe)
    function queHizo(h) {
        if (h.accion === "cancelar") return "Cancelar (motivo " + (h.motivo || "") + ")";
        if (h.accion === "en_sat") return "Solicitud del emisor" + (h.motivo ? " (motivo " + h.motivo + ")" : "");
        return h.accion === "aceptar" ? "Aceptaste" : "Rechazaste";
    }

    // Historial con filtros: texto, fechas y resultado; lo que se ve es lo que se exporta
    function historialVisible() {
        var q = ($("h-buscar").value || "").trim().toLowerCase(), de = $("h-desde").value, a = $("h-hasta").value, est = $("h-estado").value;
        return ((E.datos && E.datos.historial) || []).filter(function (h) {
            var dia = (h.en || "").slice(0, 10);
            if (de && dia < de) return false;
            if (a && dia > a) return false;
            if (est === "proceso" && !(h.estado === "en_proceso" || h.estado === "sin_confirmar")) return false;
            if (est && est !== "proceso" && h.estado !== est) return false;
            if (q && [h.uuid, h.contraparte && h.contraparte.rfc, h.contraparte && h.contraparte.nombre, h.quien, h.motivo].join(" ").toLowerCase().indexOf(q) === -1) return false;
            return true;
        });
    }
    async function exportarHistorial() {
        var filas = historialVisible().map(function (h) {
            return { en: h.en, que: queHizo(h),
                     uuid: h.uuid, rfc: (h.contraparte || {}).rfc, nombre: (h.contraparte || {}).nombre, total: h.total, resultado: estadoTexto(h.estado),
                     sat: h.estado_sat || "", quien: h.quien || "", detalle: h.texto || "", pruebas: h.pruebas ? "Sí" : "" };
        });
        try {
            await Fiscontable.excel("Cancelaciones_" + E.rfc + ".xlsx", [{ hoja: "Historial", filas: filas, columnas: [
                { titulo: "Cuándo", clave: "en", tipo: "fecha" }, { titulo: "Qué", clave: "que" }, { titulo: "Folio fiscal (UUID)", clave: "uuid", ancho: 38 },
                { titulo: "RFC contraparte", clave: "rfc", ancho: 15 }, { titulo: "Contraparte", clave: "nombre", ancho: 36 }, { titulo: "Total", clave: "total", tipo: "moneda" },
                { titulo: "Resultado", clave: "resultado", ancho: 30 }, { titulo: "Estado en el SAT", clave: "sat", ancho: 18 }, { titulo: "Quién", clave: "quien", ancho: 28 },
                { titulo: "Detalle", clave: "detalle", ancho: 40 }, { titulo: "Pruebas", clave: "pruebas", ancho: 8 }] }]);
        } catch (e) { aviso(esc(e.message), true); }
    }
    function pintarHistorial() {
        var todas = (E.datos && E.datos.historial) || [], lista = historialVisible();
        $("h-cuenta").textContent = todas.length ? lista.length + " de " + todas.length : "";
        $("h-excel").disabled = !lista.length;
        $("tb-hist").innerHTML = lista.length ? lista.map(function (h) {
            var que = esc(queHizo(h));
            var proceso = h.estado === "en_proceso" || h.estado === "sin_confirmar";
            var color = h.estado === "error" || h.estado === "rechazo_receptor" ? "no" : proceso || h.estado === "plazo_vencido" ? "proc" : "si";
            return "<tr><td>" + esc(fecha(h.en)) + '<br><span class="ca-gris">' + esc(h.quien || "") + "</span></td><td>" + que + (h.pruebas ? ' <span class="ca-gris">(pruebas)</span>' : "") + "</td>" +
                "<td>" + uuidCorto(h.uuid) + "</td><td class=\"fi-nombre\">" + esc(h.contraparte.nombre || "") + "<small>" + esc(h.contraparte.rfc || "") + "</small></td>" +
                '<td class="xml-num">' + (h.total != null ? m(h.total) : "") + "</td>" +
                '<td class="fi-motivo"><span class="ca-pill ca-pill--' + color + '">' + esc(estadoTexto(h.estado)) + "</span>" +
                (h.texto ? '<span class="ca-gris ca-bloque">' + esc(h.texto) + "</span>" : "") + (h.estado_sat ? '<span class="ca-gris ca-bloque">SAT: ' + esc(h.estado_sat) + "</span>" : "") + "</td>" +
                '<td class="ca-acciones">' + (proceso && !h.pruebas ? '<button type="button" class="xml-btn" data-revisar="' + h.id + '">Revisar en el SAT</button>' : "") +
                (h.hay_acuse ? '<button type="button" class="xml-enlace" data-acuse="' + h.id + '">Acuse</button>' : "") + "</td></tr>";
        }).join("") : '<tr><td colspan="7" class="xml-vacio">' + (todas.length ? "Nada coincide con los filtros." : "Todavía no hay cancelaciones ni respuestas de esta empresa.") + "</td></tr>";
    }

    /* ------------------------------------------------------------ acciones */
    async function buscarPendientes() {
        var b = $("btn-buscar"), rfc = E.rfc; b.disabled = true; b.textContent = "Buscando…";
        try {
            var r = await enviar(base() + "/pendientes");
            // (revisión del pase 47) cambiaron de empresa en la barra a media consulta: esto es de la anterior, no se pinta
            if (rfc !== E.rfc || !E.datos) { b.disabled = false; b.textContent = "Buscar en el SAT"; return; }
            E.datos.pendientes = r.pendientes; E.datos.consultado_en = r.consultado_en; E.datos.respuesta_sat = r.respuesta_sat;
            aviso(r.pendientes.length ? r.pendientes.length + " solicitud(es) esperan tu respuesta." : "No hay solicitudes de cancelación esperando tu respuesta.");
            pintarEstado(); pintarPendientes();
        } catch (e) { if (rfc === E.rfc) aviso(esc(e.message), true); }
        b.disabled = false; b.textContent = "Buscar en el SAT";
    }

    function abrirCancelar(uuid) {
        var x = (E.emitidas || []).find(function (f) { return f.uuid === uuid; }); if (!x) return;
        E.actual = x;
        $("mc-resumen").innerHTML = "<b>" + esc(x.folio || "Sin folio") + "</b> · " + esc(x.fecha) + " · " + m(x.total) + "<br>" + esc(x.receptor.nombre || "") + " (" + esc(x.receptor.rfc || "") + ")" +
            '<br><code class="ca-uuid">' + esc(x.uuid) + "</code>";
        var mot = E.datos.motivos;
        $("mc-motivo").innerHTML = '<option value="">Elige…</option>' + Object.keys(mot).map(function (k) { return '<option value="' + k + '">' + k + " · " + esc(mot[k]) + "</option>"; }).join("");
        $("mc-sust").value = ""; $("mc-sust-caja").hidden = true; $("mc-confirmo").checked = false; $("mc-error").hidden = true;
        $("mc-nota").textContent = (E.datos.estado.pruebas ? "Modo de pruebas: no tendrá efecto ante el SAT. " : "") +
            "Normalmente el receptor tiene que aceptarla (tiene 72 horas; si no responde, se cancela automáticamente). No hace falta su aceptación si el total es de hasta $1,000, si es a público en general o si es nota de crédito, nómina o traslado. El motivo 01 necesita el folio de la factura que la sustituye.";
        validarCancelar();
        $("modal-cancelar").hidden = false;
    }
    function validarCancelar() {
        var mot = $("mc-motivo").value;
        $("mc-sust-caja").hidden = mot !== "01";
        $("mc-enviar").disabled = !mot || !$("mc-confirmo").checked || (mot === "01" && $("mc-sust").value.trim().length < 36) || E.ocupado;
    }
    async function enviarCancelar() {
        var x = E.actual, rfc = E.rfc; if (!x || E.ocupado) return;
        E.ocupado = true; validarCancelar(); $("mc-enviar").textContent = "Enviando…";
        try {
            var r = await enviar(base() + "/cancelar", { uuid: x.uuid, motivo: $("mc-motivo").value, uuid_sustitucion: $("mc-sust").value.trim() || null, confirmo: true });
            $("modal-cancelar").hidden = true;
            aviso(esc(r.mensaje));
            await cargar();
        } catch (e) { $("mc-error").textContent = e.message; $("mc-error").hidden = false; var fallo = e.message; }
        E.ocupado = false; $("mc-enviar").textContent = "Cancelar factura"; validarCancelar();
        alTerminarEnvio(rfc, fallo);
    }

    /* (revisión del pase 47) Si mientras se enviaba al SAT cambiaron de empresa en la barra de arriba, la ventana que quedara
       abierta es de la empresa ANTERIOR: se cierra y se carga la nueva (un segundo «Cancelar factura» iría con la ruta de
       la empresa nueva y el folio de la otra). */
    function alTerminarEnvio(rfc, fallo) {
        if (rfc === E.rfc) return;
        E.actual = null;
        cerrarVentanas();
        cargar().then(function () { if (fallo) aviso("No se envió lo de " + esc(rfc) + ": " + esc(fallo), true); });
    }

    function abrirResponder(uuid, acepta) {
        var p = E.datos.pendientes.find(function (f) { return f.uuid === uuid; }); if (!p) return;
        E.actual = { uuid: uuid, acepta: acepta };
        var x = p.xml;
        $("mr-titulo").textContent = acepta ? "Aceptar la cancelación" : "Rechazar la cancelación";
        $("mr-resumen").innerHTML = (x ? "<b>" + esc(x.emisor.nombre || "") + "</b> (" + esc(x.emisor.rfc || "") + ")<br>" + esc(x.folio || "") + " · " + esc(x.fecha) + " · " + m(x.total) + "<br>" : "") +
            '<code class="ca-uuid">' + esc(uuid) + "</code>";
        $("mr-nota").textContent = (E.datos.estado.pruebas ? "Modo de pruebas: no tendrá efecto ante el SAT. " : "") + (acepta ?
            "Al aceptar, esa factura queda cancelada: ya no cuenta como gasto ni para acreditar IVA." :
            "Al rechazar, la factura sigue vigente. Hazlo si la operación sí se hizo y la factura es correcta.");
        $("mr-confirmo-txt").textContent = acepta ? "Sí, acepto que se cancele" : "Sí, la rechazo (sigue vigente)";
        $("mr-confirmo").checked = false; $("mr-error").hidden = true;
        $("mr-enviar").textContent = acepta ? "Aceptar" : "Rechazar";
        $("mr-enviar").className = "xml-btn " + (acepta ? "ca-peligro" : "xml-btn--primario");
        $("mr-enviar").disabled = true;
        $("modal-responder").hidden = false;
    }
    async function enviarRespuesta() {
        var a = E.actual, rfc = E.rfc; if (!a || E.ocupado) return;
        E.ocupado = true; $("mr-enviar").disabled = true; $("mr-enviar").textContent = "Enviando…";
        try {
            var r = await enviar(base() + "/responder", { uuid: a.uuid, acepta: a.acepta, confirmo: true });
            $("modal-responder").hidden = true;
            aviso(esc(r.mensaje));
            await cargar();
        } catch (e) { $("mr-error").textContent = e.message; $("mr-error").hidden = false; $("mr-enviar").disabled = false; var fallo = e.message; }
        E.ocupado = false; $("mr-enviar").textContent = a.acepta ? "Aceptar" : "Rechazar";
        alTerminarEnvio(rfc, fallo);
    }

    async function revisar(id, boton) {
        boton.disabled = true; boton.textContent = "Revisando…";
        try { var r = await enviar(base() + "/revisar/" + id); aviso("SAT: " + esc(r.sat.estado + (r.sat.estatus_cancelacion ? " · " + r.sat.estatus_cancelacion : "")) + " → " + esc(r.estado_texto)); await cargar(); }
        catch (e) { aviso(esc(e.message), true); boton.disabled = false; boton.textContent = "Revisar en el SAT"; }
    }

    async function bajarAcuse(id) {
        try {
            var r = await fetch(API + base() + "/acuse/" + id, { credentials: "include" });
            if (!r.ok) throw new Error(await Fiscontable.leerError(r));
            var nombre = ((r.headers.get("Content-Disposition") || "").match(/filename="([^"]+)"/) || [])[1] || "acuse.xml";
            var url = URL.createObjectURL(await r.blob()), a = document.createElement("a");
            a.href = url; a.download = nombre; document.body.appendChild(a); a.click(); a.remove();
            setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
        } catch (e) { aviso(esc(e.message), true); }
    }

    function eventos() {
        // «Elegir empresa» / «Elegir mes»: abre el selector de la barra de arriba (el clic no sigue, para que no lo cierre)
        document.querySelector(".xml-pagina").addEventListener("click", function (e) {
            var b = e.target.closest("[data-elegir]"), de = b && document.getElementById(b.dataset.elegir);
            if (!de) return;
            e.stopPropagation();
            de.click();
        });
        document.querySelectorAll("[data-vista]").forEach(function (b) { b.addEventListener("click", function () { ponerVista(b.dataset.vista); }); });
        ["h-buscar", "h-desde", "h-hasta", "h-estado"].forEach(function (id) { $(id).addEventListener("input", pintarHistorial); $(id).addEventListener("change", pintarHistorial); });
        $("h-excel").addEventListener("click", exportarHistorial);
        $("buscar").addEventListener("input", function () { E.buscar = this.value; pintarEmitidas(); });
        $("btn-buscar").addEventListener("click", buscarPendientes);
        $("tb-emit").addEventListener("click", function (e) { var b = e.target.closest("[data-cancelar]"); if (b) abrirCancelar(b.dataset.cancelar); });
        $("tb-pend").addEventListener("click", function (e) { var b = e.target.closest("[data-responder]"); if (b) abrirResponder(b.dataset.uuid, b.dataset.responder === "1"); });
        $("tb-hist").addEventListener("click", function (e) {
            var b = e.target.closest("[data-revisar]"); if (b) revisar(b.dataset.revisar, b);
            var a = e.target.closest("[data-acuse]"); if (a) bajarAcuse(a.dataset.acuse);
        });
        $("mc-motivo").addEventListener("change", validarCancelar);
        $("mc-sust").addEventListener("input", validarCancelar);
        $("mc-confirmo").addEventListener("change", validarCancelar);
        $("mc-cerrar").addEventListener("click", function () { $("modal-cancelar").hidden = true; });
        $("mc-enviar").addEventListener("click", enviarCancelar);
        $("mr-confirmo").addEventListener("change", function () { $("mr-enviar").disabled = !this.checked || E.ocupado; });
        $("mr-cerrar").addEventListener("click", function () { $("modal-responder").hidden = true; });
        $("mr-enviar").addEventListener("click", enviarRespuesta);
        document.querySelectorAll(".xml-modal").forEach(function (mo) { mo.addEventListener("click", function (e) { if (e.target === mo && !E.ocupado) mo.hidden = true; }); });
        document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !E.ocupado) { $("modal-cancelar").hidden = true; $("modal-responder").hidden = true; } });
    }

    document.addEventListener("DOMContentLoaded", iniciar);
})();
