/**
 * login.js — Pantalla «Iniciar sesión» (fiscontable.app/login). Dos modos, según lo que el administrador active
 * (GET /publico/cuenta/modo):
 *   · Cloudflare: el botón lleva a API/auth/entrar (detrás de Cloudflare Access), que pide el correo y el código y
 *     regresa a la persona a la página donde estaba.
 *   · Propio (core/cuentas.py del servidor): correo y contraseña, y siempre un segundo paso: el código de la app o
 *     un código que llega por correo (se salta en un equipo de confianza). También: cambiar una contraseña temporal,
 *     configurar dos pasos (administrador), «olvidé», enlace del correo (#enlace=…) y crear cuenta con licencia
 *     (#licencia, desde la página principal).
 * Mensajes según cómo se llegó (motivo): sesion | inactividad | reconectando | salio | servidor.
 */
(function () {
    "use strict";
    var F = window.Fiscontable, API = F.API;
    // El motivo y la página de regreso llegan por dentro (barra.js los deja en esta pestaña); los de la dirección
    // (?motivo=…&volver=…) se siguen aceptando por enlaces viejos, y la dirección se limpia.
    var q = new URLSearchParams(location.search), datos = {};
    try {
        datos = JSON.parse(sessionStorage.getItem("fc-entrar-datos") || "{}") || {};
        sessionStorage.removeItem("fc-entrar-datos");
        if (!(Date.now() - (+datos.en || 0) < 600000)) datos = {};
    } catch (e) { datos = {}; }
    // ?bloqueo=1: la abrió la pantalla bloqueada por inactividad en otra pestaña; al entrar, esa pestaña se reanuda
    var porBloqueo = q.has("bloqueo");
    // ?pin=olvide (18-dic-2026): «¿Olvidaste tu PIN?»; al entrar se queda en Configuración › Seguridad, «Crea tu PIN nuevo»
    var olvidePin = q.get("pin") === "olvide";
    var motivo = olvidePin ? "olvide" : porBloqueo ? "bloqueo" : (datos.motivo || q.get("motivo") || "");
    var volver = datos.volver || q.get("volver") || "";
    // 21-dic-2026: tras cuántas horas sin actividad se cerró la sesión (barra.js lo deja por dentro; solo un número entero razonable)
    var horasCierre = +datos.horas;
    if (!(horasCierre >= 1 && horasCierre <= 720 && Math.floor(horasCierre) === horasCierre)) horasCierre = 24;
    if (!volver && document.referrer) volver = document.referrer;       // «Iniciar sesión» desde otra página de la web
    if (location.search && history.replaceState) history.replaceState(null, "", location.pathname);   // queda solo …/login
    // Solo páginas de esta misma web (el servidor también lo revisa), y nunca la propia pantalla de inicio de sesión
    var ruta = "";
    try { var u = new URL(volver, location.href); if (u.origin === location.origin) ruta = u.pathname; } catch (e) { /* inválida */ }
    // Desde las páginas públicas (portada, ayuda, legales) se entra siempre al tablero
    var publica = /^\/(en\/?)?$|^\/(en\/)?(soporte|support|privacidad|privacy|terminos|terms|cookies)(\/|$)/.test(ruta);
    if (!volver || !ruta || publica || /^\/(login|entrar)(\/|\.html)?$/.test(ruta) || ruta.indexOf("/entrar/") === 0) volver = location.origin + "/inicio/";   // el tablero (la portada es la página pública)
    if (olvidePin) volver = location.origin + "/configuracion/?seccion=seguridad&sub=olvide";

    var quiereLicencia = location.hash === "#licencia";
    var enlace = "";
    var mEnlace = /[#&]enlace=([A-Za-z0-9_\-]{20,})/.exec(location.hash);
    if (mEnlace) { enlace = mEnlace[1]; history.replaceState(null, "", location.pathname); }   // el enlace no se queda en la barra

    // Pegar el enlace del correo (o #licencia) en una pestaña que ya estaba en /login solo cambia el «#»: se vuelve a cargar
    window.addEventListener("hashchange", function () { if (/[#&]enlace=|^#licencia$/.test(location.hash)) location.reload(); });

    function $(id) { return document.getElementById(id); }
    // 18-dic-2026: «¿hay sesión?» no cuenta como actividad: se dice hace cuánto no tocan la web (cabecera X-Fc-Quieto, como nucleo.js)
    // Revisión del 18-dic-2026: si aquí no se sabe cuándo fue la última vez (no hay marca), tampoco cuenta: mirar no es trabajar.
    function quieto() {
        var t = 0; try { t = +localStorage.getItem("fc-actividad") || 0; } catch (e) { /* nada */ }
        var s = t ? Math.floor((Date.now() - t) / 1000) : 86400;
        return s >= 45 ? { "X-Fc-Quieto": String(s) } : {};
    }
    var caja = $("en-aviso"), titulo = $("en-titulo"), sub = $("en-sub");
    var TITULOS = {
        access: ["Inicia sesión", ""],
        entrar: ["Inicia sesión", ""],
        codigo: ["Verificación en dos pasos", "Escribe el código de 6 dígitos de tu app de autenticación."],
        correo: ["Revisa tu correo", ""],
        cambiar: ["Crea tu contraseña", "Tu contraseña actual es temporal. Elige una nueva para continuar."],
        dospasos: ["Protege tu cuenta", "La cuenta de administrador requiere verificación en dos pasos."],
        olvide: ["Restablecer contraseña", "Escribe tu correo y te enviaremos un enlace para crear una nueva."],
        enlace: ["Crea tu contraseña", ""],
        licencia: ["Crea tu cuenta", "Escribe tu correo y tu clave de licencia. Te enviaremos un enlace para crear tu contraseña."]
    };
    var MENSAJES = {
        sesion: ["Tu sesión terminó. Vuelve a iniciar sesión.", ""],
        // 21-dic-2026 (el dueño: «déjalo en 24 horas»): la cerró la página o el servidor tras sus horas sin actividad
        inactividad: ["Tu sesión se cerró porque pasaron " + horasCierre + " horas sin actividad. Vuelve a iniciar sesión.", ""],
        bloqueo: ["Sesión bloqueada por inactividad.", ""],
        olvide: ["Inicia sesión para crear tu PIN nuevo.", ""],
        reconectando: ["Reconectando…", ""],
        salio: ["Cerraste sesión.", ""],
        servidor: ["El servicio no está disponible en este momento. Intenta de nuevo en unos minutos.", "alerta"]
    };
    function avisarTexto(texto, tipo) {
        caja.textContent = texto || "";
        caja.className = "en-aviso" + (tipo ? " en-aviso--" + tipo : "");
        caja.hidden = !texto;
    }
    function avisar(clave) { var m = MENSAJES[clave]; if (m) avisarTexto(m[0], m[1]); }

    // 1-dic-2026 (el dueño, privacidad): una contraseña a la que se le dio «Ver» vuelve a ocultarse al cambiar de panel
    function ocultarClaves() {
        document.querySelectorAll("[data-ver]").forEach(function (b) {
            var i = b.parentNode.querySelector("input");
            if (i) i.type = "password";
            b.textContent = "Ver"; b.setAttribute("aria-pressed", "false"); b.setAttribute("aria-label", "Ver la contraseña");
        });
    }
    function panel(nombre, t) {
        ocultarClaves();
        document.querySelectorAll("[data-panel]").forEach(function (p) { p.hidden = p.dataset.panel !== nombre; });
        var tt = t || TITULOS[nombre] || TITULOS.entrar;
        titulo.textContent = tt[0];
        sub.textContent = tt[1] || "";
        sub.hidden = !tt[1];
        var p = document.querySelector('[data-panel="' + nombre + '"]');
        var primero = p && p.querySelector("input:not([type=checkbox])");
        if (primero && nombre !== "access") setTimeout(function () { primero.focus(); }, 30);
    }

    // 23-nov-2026 (I.1, cierre de sesión seguro): «fc-salio» la pone barra.js al cerrar sesión; mientras exista, las páginas de
    // la app mandan aquí sin pintar nada. Se quita al entrar de verdad.
    var salioAntes = false;
    try { salioAntes = !!localStorage.getItem("fc-salio"); } catch (e) { /* sin almacenamiento */ }
    /* yaHabia = true: no se inició sesión aquí; la página solo encontró una sesión abierta y sigue de largo. Revisión del
       18-dic-2026: eso NO es actividad. Antes dejaba la hora de ahora, y con la pestaña cerrada desde hacía rato bastaba abrir
       /login (mientras el servidor aún no bloqueaba: su margen, o recién reiniciado) para entrar al tablero sin PIN. Sin la marca,
       la página del tablero ve que ya pasaron los minutos y sale bloqueada. */
    function irVolver(yaHabia) {
        yaHabia = yaHabia === true;
        try { sessionStorage.removeItem("fc-entrar"); localStorage.setItem("fc-ya-entro", "1"); localStorage.removeItem("fc-salio"); } catch (e) { /* sin almacenamiento */ }
        // 18-dic-2026: entrar es actividad (la página bloquea al abrirse si la última actividad guardada ya pasó sus minutos)
        if (!yaHabia) { try { localStorage.setItem("fc-actividad", String(Date.now())); } catch (e) { /* sin almacenamiento */ } }
        if (porBloqueo) {
            // Quita la marca de bloqueo (las pestañas que esperaban se reanudan) y esta pestaña se cierra sola
            try { localStorage.removeItem("fc-bloqueada"); } catch (e) { /* nada */ }
            // «¿Olvidaste tu PIN?»: esta pestaña se queda para crear el PIN nuevo (las demás se reanudan solas)
            if (!olvidePin) { try { window.close(); } catch (e) { /* el navegador no lo permite */ } }
            setTimeout(function () { location.replace(volver); }, olvidePin ? 0 : 500);
            return;
        }
        location.replace(volver);
    }

    // ------------------------------------------------------------------ con Cloudflare
    function modoAccess() {
        panel("access");
        var boton = $("en-entrar");
        boton.href = API + "/auth/entrar?volver=" + encodeURIComponent(volver);
        boton.addEventListener("click", function () {
            try { sessionStorage.removeItem("fc-entrar"); sessionStorage.setItem("fc-auto-entrar", String(Date.now())); localStorage.removeItem("fc-salio"); localStorage.setItem("fc-actividad", String(Date.now())); } catch (e) { /* sin almacenamiento */ }
            boton.setAttribute("aria-busy", "true");
            boton.lastChild.textContent = " Abriendo…";
        });
        // Si en este navegador ya se había entrado antes, no se pide el clic: se continúa automáticamente (Cloudflare reconoce la sesión
        // o pide el código). Una vez por minuto como máximo, para no dar vueltas.
        var yaEntro = false, auto = 0;
        try { yaEntro = localStorage.getItem("fc-ya-entro") === "1"; auto = +sessionStorage.getItem("fc-auto-entrar") || 0; } catch (e) { /* sin almacenamiento */ }
        if (motivo === "sesion" && yaEntro && Date.now() - auto > 60000) {
            // (sin dejar la hora de actividad: esto pasa solo, nadie tocó nada)
            try { sessionStorage.setItem("fc-auto-entrar", String(Date.now())); localStorage.removeItem("fc-salio"); } catch (e) { /* sin almacenamiento */ }
            avisar("reconectando");
            boton.setAttribute("aria-busy", "true");
            setTimeout(function () { location.replace(boton.href); }, 700);
            return;
        }
        avisar(motivo);
        // ¿Responde el servidor? (ruta pública que usan las PCs con el agente: contesta 401 sin token)
        var c = new AbortController();
        setTimeout(function () { c.abort(); }, 7000);
        fetch(API + "/agente/v1/hola", { signal: c.signal, cache: "no-store" })
            .then(function () { if (motivo === "servidor") caja.hidden = true; })
            .catch(function () { avisar("servidor"); });
    }

    // ------------------------------------------------------------------ inicio de sesión propio
    var reto = null, campoCambiar = null, campoEnlace = null, sinClave = false;   // sinClave: se entra solo con el código del correo

    async function post(ruta, cuerpo) {
        var r;
        try {
            r = await fetch(API + ruta, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo || {}) });
        } catch (e) { throw new Error("No pudimos conectar con el servidor. Revisa tu internet e intenta de nuevo."); }
        var d = null;
        try { d = await r.json(); } catch (e) { /* sin cuerpo */ }
        if (!r.ok) throw new Error((d && typeof d.detail === "string" && d.detail) || "Ocurrió un error (código " + r.status + "). Intenta de nuevo.");
        return d || {};
    }

    function ocupado(forma, si) {
        var b = forma.querySelector("[type=submit]");
        if (!b) return;
        if (si) { b.dataset.texto = b.textContent; b.textContent = "Un momento…"; b.disabled = true; }
        else { b.textContent = b.dataset.texto || b.textContent; b.disabled = false; }
    }

    function siguiente(r) {
        if (r.paso === "listo") return irVolver();
        reto = r.reto;
        avisarTexto("");
        if (r.paso === "codigo") panel("codigo");
        else if (r.paso === "correo" || r.paso === "acceso") {
            sinClave = r.paso === "acceso";
            panel("correo", ["Revisa tu correo", sinClave
                ? "Si " + (r.correo_visible || "el correo") + " tiene una cuenta activa, recibirá un código de 6 dígitos. Vence en 10 minutos."
                : "Enviamos un código de 6 dígitos a " + (r.correo_visible || "tu correo") + ". Vence en 10 minutos."]);
            esperarReenvio();
        }
        else if (r.paso === "cambiar") { panel("cambiar"); campoCambiar = F.campoClave($("en-clave-cambiar"), { confirmar: true, oscuro: true }); campoCambiar.entrada.focus(); }
        else if (r.paso === "configurar_2fa") {
            panel("dospasos");
            F.dosPasos($("en-dospasos"), { oscuro: true,
                preparar: function () { return post("/publico/cuenta/2fa/preparar", { reto: reto }); },
                activar: function (c) { return post("/publico/cuenta/2fa/activar", { reto: reto, codigo: c }); },
                alTerminar: irVolver });
        }
    }

    // «Enviar otro código»: una vez por minuto (el servidor también lo cuida)
    var relojReenvio = null;
    function esperarReenvio() {
        var b = $("en-reenviar"), quedan = 60;
        clearInterval(relojReenvio);
        b.disabled = true;
        (function pintar() { b.textContent = quedan > 0 ? "Enviar otro código (" + quedan + " s)" : "Enviar otro código"; b.disabled = quedan > 0; })();
        relojReenvio = setInterval(function () {
            quedan--;
            b.textContent = quedan > 0 ? "Enviar otro código (" + quedan + " s)" : "Enviar otro código";
            b.disabled = quedan > 0;
            if (quedan <= 0) clearInterval(relojReenvio);
        }, 1000);
    }

    function alFallarReto(er) {
        // El paso intermedio venció: de vuelta al correo y la contraseña
        // 19-nov-2026: licencia cancelada = no entra. El código era bueno pero no hay sesión: de vuelta al inicio, con el motivo
        if (/Pasó mucho tiempo|Demasiados intentos|[Ll]icencia de tu despacho terminó|[Tt]u licencia de Fiscontable terminó/.test(er.message)) { panel("entrar"); avisarTexto(er.message, "alerta"); return true; }
        return false;
    }

    function prepararPropio() {
        var formas = {};
        document.querySelectorAll("form[data-panel]").forEach(function (f) { formas[f.dataset.panel] = f; });
        document.querySelectorAll("[data-ir]").forEach(function (b) {
            b.addEventListener("click", function () { avisarTexto(""); panel(b.dataset.ir); });
        });
        document.querySelectorAll("[data-ver]").forEach(function (b) {
            b.addEventListener("click", function () {
                var i = b.parentNode.querySelector("input");
                i.type = i.type === "password" ? "text" : "password";
                b.textContent = i.type === "password" ? "Ver" : "Ocultar";
                b.setAttribute("aria-pressed", String(i.type !== "password"));
                b.setAttribute("aria-label", i.type === "password" ? "Ver la contraseña" : "Ocultar la contraseña");
            });
        });
        formas.entrar.addEventListener("submit", async function (e) {
            e.preventDefault();
            var f = this, correo = f.correo.value.trim(), clave = f.clave.value;
            if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(correo)) { f.correo.focus(); return avisarTexto("Escribe tu correo.", "alerta"); }
            if (!clave) { f.clave.focus(); return avisarTexto("Escribe tu contraseña.", "alerta"); }
            ocupado(f, true);
            try { siguiente(await post("/publico/cuenta/entrar", { correo: correo, clave: clave, recordar: f.recordar.checked })); }
            catch (er) { avisarTexto(er.message, "alerta"); f.clave.select(); }
            finally { ocupado(f, false); }
        });
        $("en-con-codigo").addEventListener("click", async function () {
            var f = formas.entrar, b = this, correo = f.correo.value.trim();
            if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(correo)) { f.correo.focus(); return avisarTexto("Escribe tu correo.", "alerta"); }
            b.disabled = true;
            try { siguiente(await post("/publico/cuenta/acceso", { correo: correo, recordar: f.recordar.checked })); }
            catch (er) { avisarTexto(er.message, "alerta"); }
            finally { b.disabled = false; }
        });
        formas.codigo.addEventListener("submit", async function (e) {
            e.preventDefault();
            var f = this, codigo = f.codigo.value.trim();
            if (!/^\d{6}$|^\d{4}-?\d{4}$/.test(codigo)) return avisarTexto("Escribe los 6 dígitos de tu app o un código de respaldo.", "alerta");
            ocupado(f, true);
            try { siguiente(await post("/publico/cuenta/codigo", { reto: reto, codigo: codigo })); }
            catch (er) { if (!alFallarReto(er)) { avisarTexto(er.message, "alerta"); f.codigo.select(); } }
            finally { ocupado(f, false); }
        });
        formas.correo.addEventListener("submit", async function (e) {
            e.preventDefault();
            var f = this, codigo = f.codigo.value.replace(/\D/g, "");
            if (codigo.length !== 6) return avisarTexto("Escribe los 6 dígitos del código que te enviamos.", "alerta");
            ocupado(f, true);
            try { siguiente(await post(sinClave ? "/publico/cuenta/acceso/codigo" : "/publico/cuenta/correo", { reto: reto, codigo: codigo })); }
            catch (er) { if (!alFallarReto(er)) { avisarTexto(er.message, "alerta"); f.codigo.select(); } }
            finally { ocupado(f, false); }
        });
        $("en-reenviar").addEventListener("click", async function () {
            var b = this;
            b.disabled = true;
            try { var r = await post("/publico/cuenta/correo/reenviar", { reto: reto }); avisarTexto(r.mensaje, ""); formas.correo.codigo.value = ""; formas.correo.codigo.focus(); esperarReenvio(); }
            catch (er) { if (!alFallarReto(er)) { avisarTexto(er.message, "alerta"); b.disabled = false; } }
        });
        formas.cambiar.addEventListener("submit", async function (e) {
            e.preventDefault();
            var falta = campoCambiar && campoCambiar.revisar();
            if (falta) return avisarTexto(falta, "alerta");
            ocupado(this, true);
            try { siguiente(await post("/publico/cuenta/cambiar", { reto: reto, nueva: campoCambiar.valor() })); }
            catch (er) { if (!alFallarReto(er)) avisarTexto(er.message, "alerta"); }
            finally { ocupado(this, false); }
        });
        formas.olvide.addEventListener("submit", async function (e) {
            e.preventDefault();
            var f = this, correo = f.correo.value.trim();
            if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(correo)) { f.correo.focus(); return avisarTexto("Escribe tu correo.", "alerta"); }
            ocupado(f, true);
            try { var r = await post("/publico/cuenta/olvide", { correo: correo }); avisarTexto(r.mensaje, ""); f.reset(); }
            catch (er) { avisarTexto(er.message, "alerta"); }
            finally { ocupado(f, false); }
        });
        formas.licencia.clave.addEventListener("input", function () {
            var v = this.value.toUpperCase().replace(/[^0-9A-Z]/g, "");
            if (v.indexOf("FSC") === 0) v = v.slice(3);
            v = v.slice(0, 16);
            this.value = v ? "FSC-" + (v.match(/.{1,4}/g) || []).join("-") : "";
        });
        formas.licencia.addEventListener("submit", async function (e) {
            e.preventDefault();
            var f = this, correo = f.correo.value.trim(), clave = f.clave.value.trim();
            if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(correo)) { f.correo.focus(); return avisarTexto("Escribe tu correo.", "alerta"); }
            if (clave.replace(/[^0-9A-Z]/gi, "").length < 19) { f.clave.focus(); return avisarTexto("La clave tiene la forma FSC-XXXX-XXXX-XXXX-XXXX.", "alerta"); }
            ocupado(f, true);
            try { var r = await post("/publico/cuenta/licencia", { correo: correo, clave: clave }); avisarTexto(r.mensaje, ""); f.reset(); }
            catch (er) { avisarTexto(er.message, "alerta"); }
            finally { ocupado(f, false); }
        });
        formas.enlace.addEventListener("submit", async function (e) {
            e.preventDefault();
            var falta = campoEnlace && campoEnlace.revisar();
            if (falta) return avisarTexto(falta, "alerta");
            ocupado(this, true);
            try {
                var r = await post("/publico/cuenta/enlace", { t: enlace, clave: campoEnlace.valor() });
                if (r.licencia_error) avisarTexto("Tu contraseña quedó lista, pero la licencia no se activó: " + r.licencia_error, "alerta");
                if (r.paso === "listo" && r.licencia_error) { setTimeout(function () { siguiente(r); }, 3500); return; }
                siguiente(r);
            } catch (er) { avisarTexto(er.message, "alerta"); }
            finally { ocupado(this, false); }
        });
    }

    async function abrirEnlace() {
        prepararPropio();
        try {
            var e = await post("/publico/cuenta/enlace/ver", { t: enlace });
            var t = e.tipo === "restablecer" ? ["Restablecer contraseña", "Elige una contraseña nueva para " + e.correo_visible + "."]
                : [(e.nombre ? "Hola, " + e.nombre : "Crea tu contraseña"), "Crea la contraseña con la que entrarás a Fiscontable (" + e.correo_visible + ")."];
            panel("enlace", t);
            campoEnlace = F.campoClave($("en-clave-enlace"), { confirmar: true, oscuro: true });
            campoEnlace.entrada.focus();
        } catch (er) {
            // 22-nov-2026 (auditoría despacho-7): el enlace vencido para crear la cuenta con la licencia lleva a «Activar una
            // licencia» (ahí se vuelve a pedir), no a «¿Olvidaste tu contraseña?», que no manda nada si la cuenta no existe
            panel(/Activar una licencia/.test(er.message || "") ? "licencia" : "entrar");
            avisarTexto(er.message, "alerta");
        }
    }

    // 18-nov: si la última vez el servidor dijo «formulario propio», el formulario sale de inmediato (sin «Un momento…»);
    // la respuesta de ahora lo confirma o lo corrige. La primera visita de un navegador sí espera la respuesta.
    var propioListo = false;
    // 20-nov-2026: si contesta el servidor de respaldo (la Vostro caída), se dice desde aquí qué se puede y qué no
    function notaRespaldo(m) { if (m && m.respaldo && m.aviso_respaldo) avisarTexto(m.aviso_respaldo, "alerta"); }
    function entrarPropio() {
        if (!propioListo) { propioListo = true; prepararPropio(); }
        panel(quiereLicencia ? "licencia" : "entrar");
    }
    var modoRecordado = "";
    try { modoRecordado = localStorage.getItem("fc-modo-entrada") || ""; } catch (e) { /* sin almacenamiento */ }
    if (modoRecordado === "propio" && !enlace && !q.has("revision")) entrarPropio();

    // ¿Cloudflare o propio? Lo decide el administrador. Si no se puede saber, se queda como siempre (Cloudflare).
    var cm = new AbortController();
    setTimeout(function () { cm.abort(); }, 6000);
    fetch(API + "/publico/cuenta/modo", { cache: "no-store", signal: cm.signal })
        .then(function (r) { return r.ok ? r.json() : null; })
        .catch(function () { return null; })
        .then(function (m) {
            if (enlace) return abrirEnlace();
            // ?revision: la entrada de quien revisa la app en Microsoft Store (solo mientras haya código de revisión vigente)
            if (m && (m.propio || (m.revision && q.has("revision")))) {
                // Con la sesión abierta, /login lleva directo al tablero
                if (m.propio && !porBloqueo && !quiereLicencia) {
                    fetch(API + "/api/mi-perfil", { credentials: "include", cache: "no-store", headers: quieto() })
                        .then(function (r) { return r.ok ? r.json().then(function (p) { return p || {}; }, function () { return {}; }) : null; })
                        .then(function (p) {
                            if (!p) return;
                            // Cerró sesión pero el servidor no se enteró (se cortó la red al salir): se cierra otra vez, no se entra
                            if (salioAntes) { fetch(API + "/publico/cuenta/salir", { method: "POST", credentials: "include" }).catch(function () {}); return; }
                            // 18-dic-2026: la sesión está bloqueada por inactividad: no se entra con ella. Se pide iniciar sesión y, al
                            // entrar, se quita la marca para que las pestañas que esperaban se reanuden (como desde la pantalla bloqueada).
                            if (p.pantalla_bloqueada) {
                                porBloqueo = true;
                                if (!olvidePin) avisar("bloqueo");
                                return;
                            }
                            irVolver(true);
                        }, function () { /* se queda el formulario */ });
                }
                // Desde la pantalla bloqueada: si ya hay una sesión NUEVA (distinta de la bloqueada), se continúa sin pedir nada
                if (m.propio && porBloqueo) {
                    var bloqueada = ""; try { bloqueada = (localStorage.getItem("fc-bloqueada") || "").replace(/^1:/, ""); } catch (e) { /* nada */ }
                    fetch(API + "/api/mi-perfil", { credentials: "include", cache: "no-store", headers: quieto() })
                        .then(function (r) { return r.ok ? r.json() : null; }, function () { return null; })
                        .then(function (p) { if (p && p._sesion && !p.pantalla_bloqueada && p._sesion !== bloqueada) irVolver(true); });
                }
                if (m.propio) { try { localStorage.setItem("fc-modo-entrada", "propio"); } catch (e) { /* sin almacenamiento */ } }
                entrarPropio();
                if (MENSAJES[motivo] && motivo !== "reconectando") avisar(motivo);
                notaRespaldo(m);
                return;
            }
            // El servidor contestó que NO es propio (m) o no contestó (null). Si no contestó y este navegador ya conocía
            // el formulario propio, se queda en él: no se cambia de entrada por una falla de red.
            if (m) { try { localStorage.removeItem("fc-modo-entrada"); } catch (e) { /* sin almacenamiento */ } }
            else if (propioListo) return;
            modoAccess();
            notaRespaldo(m);
        });
})();
