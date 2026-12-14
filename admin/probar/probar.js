/**
 * probar.js — «Probar todo» (24-nov-2026, el dueño; solo el administrador). Elige empresas (la tuya viene marcada) y
 * pruebas, pulsa «Probar ahora» y ve el avance de cada una en vivo; al final, ✔ / ✘ / no aplica / pendiente del SAT con su
 * motivo y lo que tardó, el historial y «Descargar reporte» (Registro de auditoría enmascarado + resultados.json).
 * Todo lo que decide vive en el servidor (modulos/probar): aquí solo se pide y se muestra.
 */
(function () {
    "use strict";
    var API = Fiscontable.API, esc = Fiscontable.escapar;
    var $ = function (id) { return document.getElementById(id); };
    var E = { datos: null, corrida: null, reloj: null, marcadas: null, cap: { reloj: null, mostrado: null, enviados: {}, omitidos: {} }, con: new Set() };
    // 25-nov-2026: «El SAT no contestó» (ni al volver a probar al final de la corrida) va aparte de «Falló»: no es de Fiscontable
    // 2-dic-2026 (pase 48 F): «Sin captcha» (nadie lo escribió a tiempo) tampoco es «Falló»
    var ICONO = { ok: "✔", falla: "✘", sin_sat: "⚠", sin_captcha: "✎", no_aplica: "–", pendiente: "⏳", corriendo: "↻", espera: "·", detenida: "–" };
    var TEXTO = { ok: "Bien", falla: "Falló", sin_sat: "El SAT no contestó", sin_captcha: "Sin captcha", no_aplica: "No aplica", pendiente: "Pendiente del SAT", corriendo: "Probando…", espera: "En espera", detenida: "No se probó" };
    var ESTADO = { en_curso: ["aviso", "En curso"], terminada: ["ok", "Terminada"], detenida: ["aviso", "Detenida"], interrumpida: ["error", "Interrumpida"], error: ["error", "Con error"] };

    async function api(ruta, opciones) {
        var r = await fetch(API + ruta, Object.assign({ credentials: "include" }, opciones || {}));
        if (!r.ok) throw new Error(await Fiscontable.leerError(r));
        return r.json();
    }
    function json(metodo, cuerpo) { return { method: metodo, headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) }; }
    function fecha(iso) { return iso ? new Date(iso + "Z").toLocaleString("es-MX", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : ""; }
    function seg(s) { if (s == null) return ""; return s >= 60 ? Math.floor(s / 60) + " min " + Math.round(s % 60) + " s" : (s < 10 ? s.toFixed(1) : Math.round(s)) + " s"; }
    function nombrePrueba(clave) { return (E.datos.pruebas.find(function (p) { return p.clave === clave; }) || {}).nombre || clave; }
    // 7-dic-2026 (pase 49 V3): la corrida que trae la Vostro de «Probar la VPS» (origen «vps»): sus revisiones traen su nombre
    function deVps(c) { return c && c.origen === "vps"; }

    // ------------------------------------------------------------------ formulario
    function pintarEmpresas() {
        // 4-dic-2026 (pase 49, el dueño): el buscador común de las listas de empresas (assets/js/comun/buscar-empresas.js) esconde lo
        // que no coincide sobre la lista completa (sin acentos, «N de M», con más de 8); antes filtraba aquí y salía desde 8
        var d = E.datos, mia = d.ajustes.mia, filtro = E.bus ? "" : ($("pt-buscar").value || "").trim().toLowerCase();
        if (!E.marcadas) E.marcadas = new Set(mia ? [mia] : []);
        if (!E.bus) $("pt-buscar").hidden = d.empresas.length < 8;
        // la mía primero; después como vienen (por nombre)
        var lista = d.empresas.slice().sort(function (x, y) { return (y.clave === mia) - (x.clave === mia); }).filter(function (e) { return !filtro || (e.alias + " " + e.rfc).toLowerCase().indexOf(filtro) >= 0; });
        $("pt-empresas").innerHTML = lista.length ? lista.map(function (e) {
            var esMia = e.clave === mia;
            return '<label class="pt-emp' + (e.efirma ? "" : " pt-emp--sin") + '" data-buscar="' + esc(e.alias + " " + e.rfc + " " + (e.cuenta || "")) + '"><input type="checkbox" value="' + esc(e.clave) + '"' + (E.marcadas.has(e.clave) ? " checked" : "") + ">" +
                "<b>" + esc(e.alias) + "</b>" +
                '<button type="button" class="pt-mia" data-mia="' + esc(e.clave) + '" aria-pressed="' + esMia + '" title="' + (esMia ? "Tu empresa: viene marcada cada vez que abres esta página" : "Marcar como la mía (no la palomea ahora; viene marcada la próxima vez)") + '">' + (esMia ? "★ La mía" : "☆ La mía") + "</button>" +
                "<small>" + esc(e.rfc) + (d.empresas.some(function (x) { return x.owner !== e.owner; }) ? " · " + esc(e.cuenta) : "") + (e.efirma ? "" : " · sin e.firma") + "</small></label>";
        }).join("") : '<div class="ui-vacio" style="padding:var(--e-6) var(--e-4)"><b>' + (d.empresas.length ? "Ninguna coincide" : "No tienes empresas") + "</b><span>" +
            (d.empresas.length ? "Prueba con otra búsqueda." : "Registra tus empresas con su e.firma en Clientes.") + "</span></div>";
        contar();
    }
    function contar() {
        $("pt-emp-cuenta").textContent = E.marcadas.size ? "· " + E.marcadas.size + " marcada" + (E.marcadas.size === 1 ? "" : "s") : "";
    }
    // 25-nov-2026 (el dueño, lim-2): las pruebas van por tema, en bloques plegables (con 16 la lista ya no cabía en el celular).
    // Qué prueba cada una no cambia. El servidor dice el tema (motor.TEMAS); una sin tema va en «Otras». Los bloques vienen
    // cerrados (abiertos, la pantalla ya no cabía en la computadora: 1375 px > 1300) y cada uno dice cuántas van marcadas.
    function temasDe() {
        var t = E.datos.temas;
        if (t && t.length) return t;
        return [{ clave: "todas", nombre: "Pruebas", pruebas: E.datos.pruebas.map(function (p) { return p.clave; }) }];
    }
    function pintarPruebas() {
        var por = {};
        E.datos.pruebas.forEach(function (p) { por[p.clave] = p; });
        $("pt-pruebas").innerHTML = temasDe().map(function (t) {
            var suyas = t.pruebas.map(function (c) { return por[c]; }).filter(Boolean);
            return '<details class="pt-tema" data-tema="' + esc(t.clave) + '"><summary><b>' + esc(t.nombre) + "</b>" +
                '<small data-tema-cuenta></small></summary><div class="pt-pruebas__lista">' + suyas.map(function (p) {
                    // 2-dic-2026 (pase 48 F): las del pase 48 (manuales) no vienen marcadas
                    // 7-dic-2026 (pase 50): las apagadas de fábrica (manuales y «DIOT: descargar esas facturas») tampoco las marca «Marcar todas»
                    return '<label class="pt-prueba" title="' + esc(p.texto) + '"><input type="checkbox" name="pt-prueba" value="' + esc(p.clave) + '"' + (p.por_empresa || p.apagada ? " data-manual" : "") + (p.apagada ? "" : " checked") + "><span>" + esc(p.nombre) + "</span></label>";
                }).join("") + "</div></details>";
        }).join("");
        contarTemas();
        // 7-dic-2026 (pase 50): «Marcar lo recomendado» solo si el servidor lo trae; su texto (lo que deja fuera) también de aviso
        var rec = E.datos.recomendadas;
        $("pt-recomendado").hidden = !(rec && rec.claves && rec.claves.length);
        if (rec && rec.texto) $("pt-recomendado").title = rec.texto;
        $("pt-ay-pruebas").innerHTML = temasDe().map(function (t) {
            return '<li class="pt-ay-tema">' + esc(t.nombre) + "</li>" + t.pruebas.map(function (c) {
                var p = por[c]; return p ? "<li><b>" + esc(p.nombre) + ".</b> " + esc(p.texto) + "</li>" : "";
            }).join("");
        }).join("");
    }
    function contarTemas() {
        [].forEach.call(document.querySelectorAll("#pt-pruebas .pt-tema"), function (d) {
            var todas = d.querySelectorAll('input[name="pt-prueba"]'), marcadas = d.querySelectorAll('input[name="pt-prueba"]:checked');
            d.querySelector("[data-tema-cuenta]").textContent = marcadas.length === todas.length ? (todas.length === 1 ? "1 prueba" : "las " + todas.length)
                : marcadas.length + " de " + todas.length;
        });
    }
    // 2-dic-2026 (pase 48 F, el dueño: «que se marquen para las empresas que yo ponga; es manual la prueba»): las pruebas del
    // pase 48 (por_empresa) no vienen marcadas y, al marcar alguna, se elige con cuáles de las empresas de arriba van (E.con).
    function manualesMarcadas() {
        var m = {};
        E.datos.pruebas.forEach(function (p) { if (p.por_empresa) m[p.clave] = 1; });
        return pruebasMarcadas().filter(function (p) { return m[p]; });
    }
    function pintarCon() {
        var hay = manualesMarcadas().length > 0;
        $("pt-con").hidden = !hay;
        Array.from(E.con).forEach(function (c) { if (!E.marcadas || !E.marcadas.has(c)) E.con.delete(c); });
        if (!hay) return;
        var lista = E.datos.empresas.filter(function (e) { return E.marcadas.has(e.clave); });
        $("pt-con-empresas").innerHTML = lista.length ? lista.map(function (e) {
            return '<label class="pt-emp"><input type="checkbox" value="' + esc(e.clave) + '"' + (E.con.has(e.clave) ? " checked" : "") + ">" +
                "<b>" + esc(e.alias) + "</b><small>" + esc(e.rfc) + "</small></label>";
        }).join("") : '<div class="ui-vacio" style="padding:var(--e-4)"><span>Marca primero la empresa arriba.</span></div>';
        if (window.FcBuscarEmpresas && !E.busCon) E.busCon = FcBuscarEmpresas.poner($("pt-con-empresas"), { filas: "label.pt-emp", casillas: "input[type=checkbox]" });
    }
    // 7-dic-2026 (revisión de Fable del pase 50): las empresas en el orden de la lista (la mía primero), no en el que se palomearon:
    // «la primera» (la de «DIOT: descargar esas facturas» y «Cancelaciones») es la de arriba
    function empresasEnOrden() {
        var mia = E.datos.ajustes.mia;
        return E.datos.empresas.slice().sort(function (x, y) { return (y.clave === mia) - (x.clave === mia); })
            .filter(function (e) { return E.marcadas.has(e.clave); });
    }
    function pruebasMarcadas() { return [].map.call(document.querySelectorAll('input[name="pt-prueba"]:checked'), function (x) { return x.value; }); }
    function pintarAvisos() {
        var d = E.datos, avisos = (d.avisos || []).slice();
        if (d.madrugada) avisos.unshift("Ahora corre la madrugada: «Probar ahora» se puede cuando termine.");
        $("pt-avisos").innerHTML = avisos.map(function (a) { return '<p class="pt-aviso">' + esc(a) + "</p>"; }).join("");
        $("pt-servidor").className = "ui-estado ui-estado--" + (d.servidor === "pruebas" ? "info" : "aviso");
        $("pt-servidor").textContent = d.servidor === "pruebas" ? "Servidor de pruebas" : "Producción";
    }
    function pintarSemanal() {
        var s = E.datos.ajustes.semanal, dias = E.datos.dias;
        $("pt-sem-dia").innerHTML = dias.map(function (n, i) { return '<option value="' + i + '"' + (i === s.dia ? " selected" : "") + ">" + esc(n.charAt(0).toUpperCase() + n.slice(1)) + "</option>"; }).join("");
        var h = ""; for (var i = 0; i < 24; i++) h += '<option value="' + i + '"' + (i === s.hora ? " selected" : "") + ">" + i + ":00</option>";
        $("pt-sem-hora").innerHTML = h;
        $("pt-sem-activo").checked = !!s.activo;
        $("pt-sem-resumen").textContent = s.activo ? "Cada " + dias[s.dia] + " a las " + s.hora + ":00" : "Apagado";
        $("pt-sem-estado").textContent = s.activo
            ? "Encendido: cada " + dias[s.dia] + " a las " + s.hora + ":00 · " + (s.empresas.length || (E.datos.ajustes.mia ? 1 : 0)) + " empresa(s) · " + (s.pruebas.length || E.datos.pruebas.length) + " prueba(s)."
            : "Apagado.";
        // revisión 24-nov-2026: en el servidor de pruebas no corre lo automático; se dice aquí (no arriba: la pantalla cabe en el celular)
        if (E.datos.automatico === false) $("pt-sem-estado").textContent += " En este servidor no corre lo automático: «Cada semana» solo corre en producción.";
    }

    // ------------------------------------------------------------------ la corrida
    function cuenta(pruebas) {
        var c = {}; Object.keys(pruebas || {}).forEach(function (k) { var e = pruebas[k].estado || "espera"; c[e] = (c[e] || 0) + 1; }); return c;
    }
    function chips(c, todas) {
        var orden = ["ok", "falla", "sin_sat", "sin_captcha", "pendiente", "no_aplica", "corriendo", "espera", "detenida"];
        return '<span class="pt-chips">' + orden.filter(function (k) { return c[k] && (todas || k !== "espera"); }).map(function (k) {
            return '<span class="pt-chip pt-chip--' + k + '" title="' + esc(TEXTO[k]) + '">' + ICONO[k] + " " + c[k] + "</span>";
        }).join("") + "</span>";
    }
    function pintarCorrida() {
        var c = E.corrida, caja = $("pt-corrida");
        if (!c) return;
        var total = 0, hechas = 0, todo = {};
        Object.keys(c.resultados).forEach(function (k) {
            var p = c.resultados[k].pruebas || {};
            Object.keys(p).forEach(function (x) { total++; if (["espera", "corriendo"].indexOf(p[x].estado) < 0) hechas++; todo[p[x].estado] = (todo[p[x].estado] || 0) + 1; });
        });
        var s = ESTADO[c.estado] || ["", c.estado], vivo = c.estado === "en_curso";
        var html = '<div class="pt-cab"><h2>Corrida del ' + esc(fecha(c.creada)) + "</h2>" + '<span class="ui-estado ui-estado--' + s[0] + '">' + esc(s[1]) + "</span></div>" +
            '<p class="pt-sub">' + (deVps(c) ? "En la VPS · ensayo de corte · " + c.pruebas.length + " revisiones" :
                (c.origen === "semanal" ? "La de cada semana · " : "") + Object.keys(c.resultados).filter(function (k) { return k !== "general"; }).length + " empresa(s) · " +
                c.pruebas.length + " prueba(s)") + (c.mediciones_con ? " · mediciones y errores con " + esc(c.mediciones_con) : "") + (c.terminada ? " · terminó a las " + esc(new Date(c.terminada + "Z").toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" })) : "") + "</p>" +
            '<div class="pt-barra" role="progressbar" aria-valuemin="0" aria-valuemax="' + total + '" aria-valuenow="' + hechas + '"><span style="width:' + (total ? Math.round(100 * hechas / total) : 0) + '%"></span></div>' +
            '<div class="pt-cuenta"><span><b>' + hechas + "</b> de " + total + " pruebas</span>" + chips(todo) +
            '<span class="pt-acciones" style="margin-left:auto">' + (vivo ? '<button type="button" class="ui-btn ui-btn--peligro ui-btn--28" data-hacer="detener">Detener</button>'
                : '<button type="button" class="ui-btn ui-btn--secundario ui-btn--28" data-hacer="reporte">Descargar reporte</button>') + "</span></div>";
        Object.keys(c.resultados).forEach(function (k, i) {
            var e = c.resultados[k], p = e.pruebas || {}, n = cuenta(p);
            var abierto = vivo ? Object.keys(p).some(function (x) { return p[x].estado === "corriendo"; }) || (i === 0 && !hechas) : !!(n.falla || n.sin_sat || n.sin_captcha || n.pendiente) || i === 0;
            html += '<details class="pt-bloque" data-bloque="' + esc(k) + '"' + (abierto ? " open" : "") + "><summary><b>" + esc(e.alias) + "</b>" + chips(n, true) +
                "<small>" + esc(e.rfc ? e.rfc + (e.cuenta && e.cuenta !== "Tu cuenta" ? " · " + e.cuenta : "") : deVps(c) ? "Revisiones de solo lectura" : "Lo que no es de una empresa") + "</small></summary>" +
                filasPorTema(k, p) + "</details>";
        });
        // los bloques que la persona abrió o cerró a mano se quedan así mientras se actualiza
        // (los temas de adentro, solo si la persona los abrió o cerró a mano: si no, se abren solos cuando algo falla)
        var antes = {}; [].forEach.call(caja.querySelectorAll("details[data-bloque]"), function (d) { antes[d.dataset.bloque] = d.open; });
        caja.innerHTML = html;
        if (E.mismo) [].forEach.call(caja.querySelectorAll("details[data-bloque]"), function (d) {
            var k = d.dataset.bloque;
            if (k in antes && (k.indexOf("::") < 0 || (E.aMano && k in E.aMano))) d.open = antes[k];
        });
        $("pt-lanzar").disabled = vivo || !!(E.datos && E.datos.madrugada);
        $("pt-lanzar").textContent = vivo ? "Probando…" : "Probar ahora";
    }
    function filaHtml(x, r) {
        var est = r.estado || "espera";
        return '<div class="pt-fila pt-fila--' + est + '" data-prueba="' + esc(x) + '" data-estado="' + esc(est) + '"><i aria-hidden="true">' + ICONO[est] + "</i><b>" + esc(r.nombre || nombrePrueba(x)) +
            '<span class="sr-only"> · ' + esc(TEXTO[est]) + "</span></b><em>" + (r.segundos != null ? esc(seg(r.segundos)) : esc(TEXTO[est])) + "</em>" +
            (r.motivo ? "<p>" + esc(r.motivo) + "</p>" : "") + "</div>";
    }
    // 25-nov-2026 (lim-2): dentro de cada empresa, las pruebas también van por tema (con 10 o más el resultado ya no cabía en la
    // computadora ni en el celular). Cada tema dice sus ✔ / ✘; se abre solo el que tiene algo que ver (falló, el SAT no
    // contestó, pendiente o probándose). Con 4 pruebas o menos, sin temas.
    function filasPorTema(k, p) {
        var claves = Object.keys(p);
        if (claves.length <= 4) return claves.map(function (x) { return filaHtml(x, p[x]); }).join("");
        var deTema = {};
        (E.datos.pruebas || []).forEach(function (q) { deTema[q.clave] = q.tema || "otras"; });
        return temasDe().map(function (t) {
            var suyas = claves.filter(function (x) { return (deTema[x] || "otras") === t.clave || (t.clave === "todas"); });
            if (!suyas.length) return "";
            var sub = {}; suyas.forEach(function (x) { sub[x] = p[x]; });
            var n = cuenta(sub), abrir = !!(n.falla || n.sin_sat || n.sin_captcha || n.pendiente || n.corriendo);
            return '<details class="pt-subtema" data-bloque="' + esc(k + "::" + t.clave) + '"' + (abrir ? " open" : "") + "><summary><span>" + esc(t.nombre) + "</span>" +
                chips(n, true) + "</summary>" + suyas.map(function (x) { return filaHtml(x, p[x]); }).join("") + "</details>";
        }).join("") + claves.filter(function (x) { return !temasDe().some(function (t) { return t.pruebas.indexOf(x) >= 0 || t.clave === "todas"; }); })
            .map(function (x) { return filaHtml(x, p[x]); }).join("");
    }
    function vista(cual) {
        [].forEach.call(document.querySelectorAll("#pt-vista [data-vista]"), function (b) { b.setAttribute("aria-selected", String(b.dataset.vista === cual)); });
        [].forEach.call(document.querySelectorAll("[data-panel]"), function (p) { p.hidden = p.dataset.panel !== cual; });
    }
    function pintarHistorial() {
        var h = E.datos.corridas || [];
        $("pt-hist-n").textContent = h.length ? String(h.length) : "";
        $("pt-hist").innerHTML = h.length ? h.map(function (c) {
            var s = ESTADO[c.estado] || ["", c.estado];
            return '<button type="button" class="pt-hfila" data-corrida="' + esc(c.id) + '"' + (E.corrida && E.corrida.id === c.id ? ' aria-current="true"' : "") + "><b>" + esc(fecha(c.creada)) +
                (c.origen === "semanal" ? " · semanal" : deVps(c) ? " · en la VPS" : "") + "</b>" + (c.resumen ? chips(c.resumen) : '<span class="pt-chips"><span class="ui-estado ui-estado--' + s[0] + '">' + esc(s[1]) + "</span></span>") +
                "<small>" + (deVps(c) ? "Ensayo con la VPS atendiendo · " + c.pruebas + " revisiones" : c.empresas + " empresa(s) · " + c.pruebas + " prueba(s)") + " · " + esc(s[1]) + "</small></button>";
        }).join("") : '<p class="pt-sub">Aquí quedan las últimas corridas, con su resultado.</p>';
    }
    async function abrir(cid, mismo) {
        try { E.corrida = await api("/api/admin/probar/" + cid); } catch (e) { Fiscontable.toast(e.message); return; }
        if (!mismo) E.aMano = {};
        E.mismo = !!mismo;
        pintarCorrida();
        pintarHistorial();
        clearTimeout(E.reloj);
        if (E.corrida.estado === "en_curso") E.reloj = setTimeout(function () { abrir(cid, true); }, 2000);
        else if (mismo) cargar(true);
        vigilarCaptcha();
    }

    // ------------------------------------------------------------------ 2-dic-2026 (pase 48 F): el captcha de las pruebas con contraseña
    // Mientras corre una corrida con pruebas que piden captcha, pregunta cada 2.5 s por los captchas de ESTA corrida (solo los del
    // administrador que la corre) y los enseña con la ventana común (assets/js/comun/captcha.js). «No escribirlo» deja esa prueba
    // «Sin captcha». Preguntar cuenta como «la pantalla está abierta» (si la cierras, la prueba deja de esperar).
    function conCaptcha(c) {
        var deCaptcha = {};
        (E.datos && E.datos.pruebas || []).forEach(function (p) { if (p.captcha) deCaptcha[p.clave] = 1; });
        return !!(c && c.estado === "en_curso" && (c.pruebas || []).some(function (p) { return deCaptcha[p]; }));
    }
    function vigilarCaptcha() {
        if (!window.FcCaptcha) return;
        if (!conCaptcha(E.corrida)) {
            if (E.cap.reloj) { clearInterval(E.cap.reloj); E.cap.reloj = null; }
            if (E.cap.mostrado && FcCaptcha.abierta()) FcCaptcha.ocultar();
            E.cap.mostrado = null;
            return;
        }
        if (E.cap.reloj) return;
        E.cap.reloj = setInterval(vueltaCaptcha, 2500);
        vueltaCaptcha();
    }
    async function vueltaCaptcha() {
        if (E.cap.ocupado) return;
        E.cap.ocupado = true;
        try {
            var lista = [];
            try { lista = (await api("/api/admin/probar/captcha")).captchas || []; } catch (e) { lista = []; }
            var c = lista.find(function (x) { return !E.cap.enviados[x.id]; });
            // (revisión del pase 48 L) «No escribirlo» mientras llegaba «Otro captcha»: el nuevo (otro id, la misma prueba)
            // también se omite, sin enseñarlo
            if (c && c.ref && E.cap.omitidos[c.ref]) {
                E.cap.enviados[c.id] = 1;
                try { await api("/api/admin/probar/captcha/" + encodeURIComponent(c.id) + "/omitir", { method: "POST" }); } catch (e) { /* ya no esperaba */ }
                c = null;
            }
            if (c && (E.cap.mostrado !== c.id || !FcCaptcha.abierta())) {
                E.cap.mostrado = c.id;
                FcCaptcha.mostrar({
                    imagen: c.imagen, aviso: c.aviso, detener: "No escribirlo",
                    sub: "Prueba con contraseña de " + c.rfc + (c.que ? " (" + c.que + ")." : "."),
                    enviar: async function (texto) {
                        await api("/api/admin/probar/captcha/" + encodeURIComponent(c.id), json("POST", { texto: texto }));
                        E.cap.enviados[c.id] = 1;
                    },
                    alDetener: async function () {
                        E.cap.enviados[c.id] = 1;
                        if (c.ref) E.cap.omitidos[c.ref] = 1;
                        try { await api("/api/admin/probar/captcha/" + encodeURIComponent(c.id) + "/omitir", { method: "POST" }); } catch (e) { /* ya no esperaba */ }
                    },
                    // 3-dic-2026 (pase 48 L): «Otro captcha», igual que en los trámites (la imagen nueva llega con otro id)
                    otro: c.otro ? async function () {
                        await api("/api/admin/probar/captcha/" + encodeURIComponent(c.id) + "/otro", { method: "POST" });
                        E.cap.enviados[c.id] = 1;
                        setTimeout(vueltaCaptcha, 900);
                    } : null
                });
            } else if (!c && E.cap.mostrado && FcCaptcha.abierta() && !FcCaptcha.esperandoOtro()) {
                FcCaptcha.ocultar();               // ese captcha ya no espera (se acabó el tiempo o se detuvo la corrida)
                E.cap.mostrado = null;
            }
        } finally { E.cap.ocupado = false; }
    }
    async function cargar(soloLista) {
        try { E.datos = await api("/api/admin/probar"); }
        catch (e) { $("pt").hidden = true; $("pt-aviso").hidden = false; $("pt-aviso").innerHTML = "<b>No se pudo abrir «Probar todo»</b><span>" + esc(e.message) + "</span>"; return; }
        $("pt").hidden = false;
        if (!soloLista) {
            pintarEmpresas(); pintarPruebas(); pintarSemanal(); pintarCon();
            var pedida = new URLSearchParams(location.search).get("corrida");
            var cual = E.datos.en_curso || pedida || (E.datos.corridas[0] || {}).id;
            if (cual) abrir(cual);
        }
        pintarAvisos();
        pintarHistorial();
        $("pt-lanzar").disabled = !!E.datos.en_curso || !!E.datos.madrugada;
    }

    // ------------------------------------------------------------------ acciones
    if (window.FcBuscarEmpresas) E.bus = FcBuscarEmpresas.poner($("pt-empresas"), { entrada: $("pt-buscar"), filas: "label.pt-emp", casillas: "input[type=checkbox]" });
    else $("pt-buscar").addEventListener("input", pintarEmpresas);
    $("pt-empresas").addEventListener("change", function (ev) {
        var x = ev.target; if (!x.matches('input[type="checkbox"]')) return;
        if (x.checked) E.marcadas.add(x.value); else E.marcadas.delete(x.value);
        pintarCon();
        contar();
    });
    $("pt-empresas").addEventListener("click", async function (ev) {
        var b = ev.target.closest("[data-mia]"); if (!b) return;
        ev.preventDefault(); ev.stopPropagation();
        var nueva = E.datos.ajustes.mia === b.dataset.mia ? "" : b.dataset.mia;
        b.disabled = true;
        try {
            var a = await api("/api/admin/probar/ajustes", json("PUT", { mia: nueva }));
            E.datos.ajustes = a;
            // 25-nov-2026 (el dueño: «le doy en la estrella y se selecciona»): la estrella solo guarda «esta es la mía»; no
            // palomea la casilla en ese momento. La próxima vez que abras la página ya viene marcada.
            Fiscontable.toast(nueva ? "Listo: es tu empresa. La próxima vez viene marcada." : "Ya no hay una empresa marcada como la tuya.");
            pintarEmpresas(); pintarSemanal();
        } catch (e) { Fiscontable.toast(e.message); b.disabled = false; }
    });
    $("pt-todas").addEventListener("click", function () {
        var cajas = document.querySelectorAll('input[name="pt-prueba"]'), alguna = [].some.call(cajas, function (x) { return x.checked; });
        // (pase 48 F) «Marcar todas» no marca las manuales del pase 48: esas se marcan una por una
        [].forEach.call(cajas, function (x) { x.checked = !alguna && !x.hasAttribute("data-manual"); });
        this.textContent = alguna ? "Marcar todas" : "Quitar todas";
        contarTemas();
        pintarCon();
    });
    // 7-dic-2026 (pase 50, el dueño: «probar todo de todo, lo más posible automatizado»): «Marcar lo recomendado» marca de un clic
    // lo que dice el servidor (modulos/probar/motor.RECOMENDADAS, sin lo que en este servidor no aplica) y deja lo demás sin
    // marcar; la línea de abajo dice qué deja fuera y por qué. Si todavía no se eligió con qué empresas van las de contraseña,
    // van con la primera empresa marcada (se cambia abajo, en «Con contraseña: ¿con qué empresas?»).
    $("pt-recomendado").addEventListener("click", function () {
        var rec = E.datos.recomendadas || {}, si = {};
        (rec.claves || []).forEach(function (c) { si[c] = 1; });
        [].forEach.call(document.querySelectorAll('input[name="pt-prueba"]'), function (x) { x.checked = !!si[x.value]; });
        if (!E.con.size) {
            var primera = document.querySelector("#pt-empresas input[type=checkbox]:checked");
            if (primera) E.con.add(primera.value);
        }
        var n = pruebasMarcadas().length;
        $("pt-todas").textContent = n ? "Quitar todas" : "Marcar todas";
        contarTemas();
        pintarCon();
        $("pt-rec-linea").textContent = rec.texto || "";
        $("pt-rec-linea").hidden = false;
    });
    $("pt-pruebas").addEventListener("change", function () {
        $("pt-todas").textContent = pruebasMarcadas().length ? "Quitar todas" : "Marcar todas";
        contarTemas();
        pintarCon();
    });
    $("pt-con-empresas").addEventListener("change", function (ev) {
        var x = ev.target; if (!x || x.type !== "checkbox") return;
        if (x.checked) E.con.add(x.value); else E.con.delete(x.value);
    });
    $("pt-forma").addEventListener("submit", async function (ev) {
        ev.preventDefault();
        var enOrden = empresasEnOrden(), empresas = enOrden.map(function (e) { return e.clave; }), pruebas = pruebasMarcadas(), boton = $("pt-lanzar");
        if (!pruebas.length) { Fiscontable.toast("Marca al menos una prueba."); return; }
        var deEmpresa = pruebas.some(function (p) { return (E.datos.pruebas.find(function (x) { return x.clave === p; }) || {}).de_empresa; });
        if (deEmpresa && !empresas.length) { Fiscontable.toast("Elige al menos una empresa."); return; }
        // 3-dic-2026 (pase 48 L): en el orden de la lista; las mediciones y los errores van solo con la primera
        var con = manualesMarcadas().length ? E.datos.empresas.filter(function (e) { return E.con.has(e.clave); }).map(function (e) { return e.clave; }) : [];
        if (manualesMarcadas().length && !con.length) { Fiscontable.toast("Elige con qué empresas van las pruebas con contraseña."); return; }
        var sat = pruebas.filter(function (p) { return ["xml_ws", "xml_portal", "constancia", "opinion", "buzon", "declaraciones", "diot", "paso_efirma"].indexOf(p) >= 0; }).length;
        // 2-dic-2026 (pase 48 F): las de contraseña piden captcha: hay que tener la pantalla abierta
        var captcha = pruebas.filter(function (p) { return (E.datos.pruebas.find(function (x) { return x.clave === p; }) || {}).captcha; }).length;
        var unaVez = pruebas.some(function (p) { return (E.datos.pruebas.find(function (x) { return x.clave === p; }) || {}).una_vez; });
        var primera = unaVez && con.length ? (E.datos.empresas.find(function (e) { return e.clave === con[0]; }) || {}).alias : "";
        // 3-dic-2026 (pase 48 Q): el aviso corto de las pruebas que lo traen (p. ej. «¿El SAT cuenta el captcha mal?»)
        var avisos = pruebas.map(function (p) { return (E.datos.pruebas.find(function (x) { return x.clave === p; }) || {}).aviso || ""; }).filter(Boolean);
        // 7-dic-2026 (revisión de Fable del pase 50): con qué empresa van las de la primera, por su nombre, y qué sí queda
        var dePrimera = ["descargar_pagos", "cancelaciones_sat"].filter(function (p) { return pruebas.indexOf(p) >= 0; })
            .map(function (p) { return "«" + nombrePrueba(p) + "»"; });
        var conPrimera = dePrimera.length && enOrden.length ? " " + dePrimera.join(" y ") + (dePrimera.length > 1 ? " van" : " va") + " con " + enOrden[0].alias + "." : "";
        var queda = pruebas.indexOf("descargar_pagos") >= 0 ? " Lo que baje «DIOT: descargar esas facturas» entra a la biblioteca de esa empresa, como cualquier descarga, y esas facturas cuentan como descargadas en su DIOT; mientras va, su botón «Descargar esas facturas» la toma como «ya iba»." : "";
        if (!(await Fiscontable.confirmar({ titulo: "¿Probar ahora?", si: "Probar ahora",
            texto: (deEmpresa ? empresas.length + " empresa(s) y " : "") + pruebas.length + " prueba(s)." + (sat ? " Se entra al SAT con la e.firma de cada empresa, como cuando pides un trámite; puede tardar unos minutos por empresa." : "") +
                (captcha ? " Las de contraseña (" + con.length + " empresa(s)) piden captcha: deja esta pantalla abierta." : "") +
                (primera ? " Mediciones y errores: con " + primera + "." : "") +
                (avisos.length ? " " + avisos.join(" ") : "") + conPrimera + queda +
                " No tiene efecto fiscal y no le llega nada a ningún cliente." }))) return;
        boton.disabled = true;
        try {
            var r = await api("/api/admin/probar", json("POST", { empresas: empresas, pruebas: pruebas, con_contrasena: con }));
            await cargar(true);
            vista("corrida");
            abrir(r.id);
        } catch (e) { Fiscontable.toast(e.message); boton.disabled = false; }
    });
    $("pt-sem-guardar").addEventListener("click", async function () {
        var b = this, activo = $("pt-sem-activo").checked;
        b.disabled = true;
        try {
            E.datos.ajustes = await api("/api/admin/probar/ajustes", json("PUT", { semanal: { activo: activo, dia: +$("pt-sem-dia").value, hora: +$("pt-sem-hora").value,
                empresas: empresasEnOrden().map(function (e) { return e.clave; }), pruebas: pruebasMarcadas() } }));
            pintarSemanal();
            Fiscontable.toast(activo ? "Listo: correrá cada " + E.datos.dias[E.datos.ajustes.semanal.dia] + " a las " + E.datos.ajustes.semanal.hora + ":00." : "Listo: ya no corre cada semana.");
        } catch (e) { Fiscontable.toast(e.message); }
        b.disabled = false;
    });
    $("pt-hist").addEventListener("click", function (ev) {
        var b = ev.target.closest("[data-corrida]"); if (b) { vista("corrida"); abrir(b.dataset.corrida); }
    });
    $("pt-vista").addEventListener("click", function (ev) {
        var b = ev.target.closest("[data-vista]"); if (b) vista(b.dataset.vista);
    });
    $("pt-corrida").addEventListener("click", async function (ev) {
        var motivo = ev.target.closest(".pt-fila p"); if (motivo) motivo.classList.toggle("pt-completo");
        var sub = ev.target.closest(".pt-subtema > summary");
        if (sub) { E.aMano = E.aMano || {}; E.aMano[sub.parentNode.dataset.bloque] = true; }
        var h = ev.target.closest("[data-hacer]"); if (!h || !E.corrida) return;
        var c = E.corrida;
        try {
            if (h.dataset.hacer === "detener") {
                if (!(await Fiscontable.confirmar({ titulo: "¿Detener la corrida?", texto: "Termina la prueba que va y no sigue con las demás.", si: "Detener", peligro: true }))) return;
                h.disabled = true;
                await api("/api/admin/probar/" + c.id + "/detener", { method: "POST" });
                Fiscontable.toast("Se detiene en cuanto termine la prueba que va.");
            } else if (h.dataset.hacer === "reporte") {
                h.disabled = true;
                var r = await fetch(API + "/api/admin/probar/" + c.id + "/reporte", { credentials: "include" });
                if (!r.ok) throw new Error(await Fiscontable.leerError(r));
                var nombre = ((r.headers.get("content-disposition") || "").match(/filename="([^"]+)"/) || [])[1] || "probar_todo.zip";
                Fiscontable.guardarArchivo(await r.blob(), nombre);
                h.disabled = false;
            }
        } catch (e) { Fiscontable.toast(e.message); h.disabled = false; }
    });
    document.addEventListener("click", function (ev) {
        if (ev.target.closest("[data-ayuda]")) $("pt-ayuda").showModal();
        else if (ev.target.closest("[data-ayuda-cerrar]")) $("pt-ayuda").close();
    });

    (async function () {
        var p = await Fiscontable.perfil();
        if (!p || p._error || p.rol !== "admin") { $("pt-aviso").hidden = false; $("pt-aviso").innerHTML = "<b>Esta página es solo para el administrador.</b>"; return; }
        cargar();
    })();
})();
