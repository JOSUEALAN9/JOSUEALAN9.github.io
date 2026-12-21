/**
 * nucleo.js — lo que todas las páginas de Fiscontable comparten, en un
 * solo lugar. Se carga ANTES que cualquier otro script del portal.
 *
 *   Fiscontable.API        dirección del backend (el único lugar donde vive)
 *   Fiscontable.VERSION    versión de la interfaz (la cambia publicar.sh)
 *   Fiscontable.escapar(t) texto seguro para meter en HTML
 *   Fiscontable.enFila(t)  «En cola…» (lo guardado de antes) → «En fila…» (25-nov-2026, el dueño: un solo término)
 *   Fiscontable.leerError(resp) -> Promise<mensaje>  errores del servidor
 *                                   en lenguaje de contador
 *
 * barra.js agrega después lo de la barra superior (perfil, permisos,
 * panel de descargas) sobre este mismo objeto.
 */
(function () {
    "use strict";

    var VERSION = "202612202153";
    // www.fiscontable.app → fiscontable.app: una sola dirección (la sesión y las preferencias guardadas son por dirección)
    if (location.hostname === "www.fiscontable.app") {
        location.replace("https://fiscontable.app" + location.pathname + location.search + location.hash);
    }
    // Ambiente de pruebas (la web en pruebas.<dominio>, solo para el dueño): habla con su propio servidor de pruebas
    var PRUEBAS = /^pruebas\./.test(location.hostname);
    // A qué servidor le habla la web. 21-nov-2026: regla general, sin nombres de dominio escritos (la misma de sitio.js):
    //   en X (o www.X) → api.X · en pruebas.X → api-pruebas.X · en localhost, una IP, *.github.io (u otro alojamiento
    //   compartido) o cualquier otro caso → api.fiscontable.app.   X es un dominio propio de dos partes (nombre.terminación).
    // El servidor va en el mismo dominio que la web: si no, el navegador bloquea la sesión entre dominios.
    function servidorDe(host) {
        var m = /^(?:(www|pruebas)\.)?([a-z0-9-]+\.[a-z][a-z0-9-]*)$/.exec(String(host || "").toLowerCase());
        if (!m || /^(github\.io|pages\.dev|workers\.dev)$/.test(m[2])) return "https://api.fiscontable.app";
        return "https://" + (m[1] === "pruebas" ? "api-pruebas." : "api.") + m[2];
    }
    var API = servidorDe(location.hostname);

    /* Servidor de respaldo (20-nov-2026, ensayo del dueño con la Vostro apagada): cuando la Vostro no responde, la VPS atiende
       en solo lectura y todas sus respuestas traen la cabecera «X-Fiscontable-Modo: respaldo» (core/respaldo.py del
       backend). Lo que no se puede hacer ahí contesta 503 CON esa cabecera: no es un corte, así que no se reintenta; se
       dice una vez, arriba, y la pantalla sigue como estaba.
       1-dic-2026 (pase 46, el dueño): nadie que no sea administrador lee «servidor de respaldo», «servidor principal» ni
       «solo consulta»: lo que no se puede dice «no está disponible por el momento. Intenta en unos minutos» y el letrero de
       arriba (lo manda el servidor) dice que estamos en mantenimiento. */
    var MENSAJE_RESPALDO = "Esto no está disponible por el momento. Intenta en unos minutos.";
    var enRespaldo = false, cajaRespaldo = null;
    function esRespaldo(resp) {
        try { return !!(resp && resp.headers && resp.headers.get("X-Fiscontable-Modo") === "respaldo"); } catch (e) { return false; }
    }
    // 20-nov-2026 (docs/prd/vps_trabaja.md): con la VPS TRABAJANDO, el 503 trae {modo: "trabaja", detail}: se dice ese texto
    // (qué sí se puede y que lo demás vuelve con el principal) en vez del de solo lectura.
    function textoTrabaja(r) {
        return r.clone().json().then(function (d) { return d && d.modo === "trabaja" && typeof d.detail === "string" ? d.detail : null; },
                                      function () { return null; });
    }
    function avisarRespaldo(texto) {
        // Un solo aviso a la vez: varios rechazos seguidos (o el mismo clic leído por dos lados) no lo repiten.
        if (!document.body || (cajaRespaldo && cajaRespaldo.isConnected)) return;
        var caja = cajaRespaldo = document.createElement("div");
        caja.className = "fc-respaldo-aviso"; caja.setAttribute("role", "status");
        var t = document.createElement("span"); t.textContent = texto || MENSAJE_RESPALDO;
        var x = document.createElement("button"); x.type = "button"; x.textContent = "×"; x.setAttribute("aria-label", "Cerrar");
        x.addEventListener("click", function () { caja.remove(); });
        caja.appendChild(t); caja.appendChild(x);
        document.body.appendChild(caja);
        setTimeout(function () { caja.remove(); }, 15000);
    }

    /* Cortes breves (la Vostro reiniciando, un tropiezo de la red): antes de dar un error, se reintenta solo unos
       segundos con el aviso «Reconectando…». Si al final no contestó, el error dice en español qué pasó (antes la pantalla
       mostraba «Failed to fetch») y, en cuanto el servidor vuelve a contestar, abajo sale «Fiscontable ya responde ·
       Recargar» para no quedarse con la pantalla del error. Un 503 del servidor de respaldo no se reintenta (ver arriba).
       23-nov-2026 (auditoría web-3): antes se repetía hasta 4 veces CUALQUIER petición que recibiera 502, 503, 504 o 524,
       también los envíos (POST, PUT, DELETE), aunque el servidor sí la hubiera recibido: con el SAT caído cada validación se
       intentaba 5 veces, un correo fallido quedaba anotado 5 veces y un reporte que Cloudflare cortó a los 100 s (524) se
       volvía a pedir mientras el servidor seguía armando el primero. Ahora:
         · Si contestó Fiscontable (respuesta JSON con su motivo, p. ej. «el SAT no respondió»), no se repite ni se dice
           «Reconectando»: la pantalla enseña ese motivo.
         · 524 (Cloudflare se cansó de esperar, el servidor sigue trabajando): no se repite.
         · Consultas (GET) y lo marcado como seguro de repetir ({fcRepetible: true}, p. ej. las partes de la carga de XML,
           que el servidor no guarda dos veces): se repiten si fue un corte (502, 503, 504, 52x, 530 sin respuesta propia).
         · Envíos (POST, PUT, DELETE): solo si Cloudflare dice que NO alcanzó al servidor (521, 522, 523, 530): ahí la
           petición no llegó. Con 502, 503, 504, 520 o 524 pudo haber llegado: no se repite y se avisa «revisa si se hizo».
       Con la pantalla bloqueada (423), lo que pertenece a un trabajo largo que inició la persona ({fcTrabajo: true}: validar
       uno por uno, subir XML por partes) espera al desbloqueo y sigue donde iba (auditoría web-4): el 423 lo da el servidor
       sin hacer nada, así que repetir no duplica. */
    var ESPERAS = [1000, 2000, 4000, 8000];
    var SIN_SERVIDOR = [502, 503, 504, 520, 521, 522, 523, 524, 530];
    var NO_LLEGO = [521, 522, 523, 530];             // Cloudflare no alcanzó al servidor: la petición no llegó
    var MENSAJE_SIN_CONFIRMAR = "La conexión se cortó antes de que Fiscontable confirmara. Puede que sí se haya hecho: revísalo antes de repetirlo.";
    var MENSAJE_TARDO = "Fiscontable tardó demasiado en contestar y la conexión se cortó; el servidor puede seguir trabajando en ello.";
    function esDelServidor(r) {
        try { return /json/i.test(r.headers.get("content-type") || ""); } catch (e) { return false; }
    }
    // Trabajos largos que inició la persona (barra.js no bloquea la pantalla mientras corren, con tope): cuenta una
    // petición {fcTrabajo: true} en curso o que terminó hace menos de un minuto (entre una parte y la siguiente).
    var trabajo = { vivas: 0, ultima: 0, enPausa: 0 };
    function trabajoEnCurso() { return trabajo.vivas > 0 || trabajo.enPausa > 0 || Date.now() - trabajo.ultima < 60000; }
    var cajaDudosa = null;
    function avisarDudosa(texto) {
        if (!document.body) return;
        if (cajaDudosa && cajaDudosa.isConnected) cajaDudosa.remove();
        var caja = cajaDudosa = document.createElement("div");
        caja.className = "fc-dudosa-aviso"; caja.setAttribute("role", "alert");
        // Mismo aspecto que el aviso del respaldo (common.css), un poco más abajo para no taparlo si salen los dos
        caja.style.cssText = "position:fixed;left:50%;transform:translateX(-50%);top:124px;z-index:410;display:flex;align-items:center;gap:10px;" +
            "width:max-content;max-width:calc(100vw - 32px);box-sizing:border-box;padding:10px 10px 10px 16px;border-radius:12px;font-size:14px;" +
            "line-height:1.4;font-weight:600;box-shadow:0 10px 30px rgba(15,23,42,.18);background:rgb(var(--av-50));color:rgb(var(--av-600));border:1px solid rgb(var(--av-200))";
        var t = document.createElement("span"); t.textContent = texto;
        var x = document.createElement("button"); x.type = "button"; x.textContent = "×"; x.setAttribute("aria-label", "Cerrar");
        x.style.cssText = "flex:none;border:0;background:none;color:inherit;font-size:18px;line-height:1;cursor:pointer;padding:2px 6px";
        x.addEventListener("click", function () { caja.remove(); });
        caja.appendChild(t); caja.appendChild(x);
        document.body.appendChild(caja);
        setTimeout(function () { caja.remove(); }, 20000);
    }
    // Espera a que se quite el bloqueo (barra.js avisa con «fiscontable:desbloqueo»); por si el aviso no llega, cada 30 s se prueba
    function esperarDesbloqueo() {
        return new Promise(function (listo) {
            var hecho = false, reloj = null;
            function fin() { if (hecho) return; hecho = true; clearTimeout(reloj); window.removeEventListener("fiscontable:desbloqueo", fin); listo(); }
            window.addEventListener("fiscontable:desbloqueo", fin);
            reloj = setTimeout(fin, 30000);
        });
    }
    (function () {
        var original = window.fetch;
        if (!original) return;
        var aviso = null, esperando = 0, caido = false, volvioCaja = null;
        function pintar() {
            if (!document.body) return;
            if (!aviso) {
                aviso = document.createElement("div");
                aviso.className = "fc-reconecta"; aviso.setAttribute("role", "status"); aviso.hidden = true;
                document.body.appendChild(aviso);
            }
            var sinRed = navigator.onLine === false;
            aviso.textContent = sinRed ? "Sin conexión a internet" : "Reconectando con Fiscontable…";     // (1-dic-2026: el mismo de siempre)
            aviso.classList.toggle("fc-reconecta--sin-red", sinRed);
            aviso.hidden = !(esperando > 0 || sinRed);
        }
        function avisarVolvio(texto) {
            if (!document.body || (volvioCaja && volvioCaja.isConnected)) return;
            var caja = volvioCaja = document.createElement("div");
            caja.className = "fc-volvio"; caja.setAttribute("role", "status");
            var t = document.createElement("span"); t.textContent = texto;
            var b = document.createElement("button"); b.type = "button"; b.textContent = "Recargar";
            b.addEventListener("click", function () { location.reload(); });
            var x = document.createElement("button"); x.type = "button"; x.textContent = "×"; x.setAttribute("aria-label", "Cerrar");
            x.addEventListener("click", function () { caja.remove(); });
            caja.appendChild(t); caja.appendChild(b); caja.appendChild(x);
            document.body.appendChild(caja);
        }
        function contesto(r) {
            var resp = esRespaldo(r), antes = enRespaldo;
            if (resp !== antes) {
                enRespaldo = resp; pintar();
                try { window.dispatchEvent(new CustomEvent("fiscontable:respaldo", { detail: { respaldo: resp } })); } catch (e) { /* nada */ }
            }
            // 1-dic-2026: sin decir qué servidor contestó (si es el de respaldo, el letrero de mantenimiento sigue arriba)
            if (caido) { caido = false; avisarVolvio("Fiscontable ya responde."); }
            else if (antes && !resp) avisarVolvio("Terminó el mantenimiento: ya puedes usar todo.");
        }
        function sinConexion() {
            return new TypeError(navigator.onLine === false ? "Sin conexión a internet. Revisa tu red e intenta de nuevo."
                : "Fiscontable no responde en este momento. Intenta de nuevo en unos minutos.");
        }
        window.addEventListener("online", pintar);
        window.addEventListener("offline", pintar);
        window.fetch = function (recurso, opciones) {
            var url = typeof recurso === "string" ? recurso : (recurso instanceof URL ? recurso.href : "");
            if (!url || url.indexOf(API) !== 0) return original.apply(this, arguments);
            var metodo = String((opciones && opciones.method) || "GET").toUpperCase();
            var consulta = metodo === "GET" || metodo === "HEAD";
            var repetible = consulta || !!(opciones && opciones.fcRepetible);
            var deTrabajo = !!(opciones && opciones.fcTrabajo);
            var yo = this, args = arguments, intento = 0, contado = false;
            // 18-dic-2026 (bloqueo como NetSuite): hace cuánto no tocan la web (barra.js lo lleva; solo pasado un minuto, para no
            // sumar una consulta previa de CORS a cada clic). El servidor bloquea la sesión con eso aunque la página no lo pida.
            var quieto = window.Fiscontable && window.Fiscontable.segundosQuieto ? window.Fiscontable.segundosQuieto() : 0;
            if (quieto > 0) {
                var cabeceras = new Headers((opciones && opciones.headers) || undefined);
                cabeceras.set("X-Fc-Quieto", String(quieto));
                args = [recurso, Object.assign({}, opciones || {}, { headers: cabeceras })];
            }
            /* Lo de «keepalive» (avisos que deben llegar aunque la página se cierre) va directo, sin reintentos. Revisión del
               18-dic-2026: lo que lleva sesión (/api/) también dice hace cuánto no tocan la web: «marcar como vistos» sale solo cuando
               termina un proceso con el cajón abierto y, sin la cabecera, contaba como actividad de la persona. */
            if (opciones && opciones.keepalive) return original.apply(this, url.indexOf(API + "/api/") === 0 ? args : arguments);
            if (deTrabajo) trabajo.vivas++;
            var promesa = new Promise(function (resolver, rechazar) {
                function cerrar() { if (contado) { contado = false; esperando--; pintar(); } }
                function otraVez() {
                    if (!contado) { contado = true; esperando++; pintar(); }
                    setTimeout(probar, ESPERAS[intento++]);
                }
                function probar() {
                    original.apply(yo, args).then(function (r) {
                        var deRespaldo = esRespaldo(r);
                        if (deRespaldo && r.status === 503) { contesto(r); cerrar(); textoTrabaja(r).then(avisarRespaldo); return resolver(r); }
                        if (r.status === 423 && deTrabajo) {
                            // Pantalla bloqueada: el trabajo se pone en pausa hasta que se desbloquee y sigue donde iba
                            cerrar();
                            if (window.Fiscontable && window.Fiscontable.bloquearPantalla) window.Fiscontable.bloquearPantalla(true);
                            trabajo.enPausa++;
                            esperarDesbloqueo().then(function () { trabajo.enPausa--; probar(); });
                            return;
                        }
                        if (SIN_SERVIDOR.indexOf(r.status) < 0) { contesto(r); cerrar(); return resolver(r); }
                        if (esDelServidor(r) && !deRespaldo) { contesto(r); cerrar(); return resolver(r); }   // contestó Fiscontable: su motivo
                        var noLlego = NO_LLEGO.indexOf(r.status) >= 0;
                        if (r.status !== 524 && (repetible || noLlego) && intento < ESPERAS.length) return otraVez();
                        if (r.status === 524) { try { r.fcTardo = true; } catch (e) { /* nada */ } }
                        else if (!deRespaldo) caido = true;
                        if (!repetible && !noLlego) {
                            // Un envío que pudo haber llegado: no se repite; se dice que hay que revisar si se hizo
                            try { r.fcSinConfirmar = true; } catch (e) { /* nada */ }
                            avisarDudosa(r.status === 524 ? MENSAJE_TARDO + " Revisa si se hizo antes de repetirlo." : MENSAJE_SIN_CONFIRMAR);
                        }
                        cerrar(); resolver(r);
                    }, function (e) {
                        if (e && e.name === "AbortError") { cerrar(); return rechazar(e); }
                        if (repetible && intento < ESPERAS.length) return otraVez();
                        caido = true; cerrar(); rechazar(sinConexion());
                    });
                }
                probar();
            });
            if (deTrabajo) promesa.then(function () { trabajo.vivas--; trabajo.ultima = Date.now(); }, function () { trabajo.vivas--; trabajo.ultima = Date.now(); });
            return promesa;
        };
    })();

    /* 23-nov-2026 (auditoría web-7): en celular y tableta no hay «pasar el cursor», y un botón apagado no reacciona al toque
       (además .ui-btn:disabled no recibe el dedo): se veía gris y no pasaba nada. Ahora, al tocar donde hay un botón apagado
       que dice por qué (su title), ese motivo sale unos segundos en un globo junto al dedo. Con ratón sigue el title de siempre. */
    (function () {
        var globo = null, reloj = null;
        function apagadoEn(x, y, desde) {
            var raiz = desde && desde.querySelectorAll ? desde : document;
            var lista = raiz.querySelectorAll("button:disabled[title], input:disabled[title], [aria-disabled='true'][title]");
            for (var i = 0; i < lista.length; i++) {
                var r = lista[i].getBoundingClientRect();
                if (r.width && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom && descubierto(lista[i], x, y)) return lista[i];
            }
            return null;
        }
        // Revisión 23-nov: el botón debe ser lo de más arriba en ese punto. Si una capa o una ventana lo tapa, tocar ahí no es
        // tocar el botón (salía el motivo de un botón que ni se ve). Se le devuelve el dedo un instante para preguntárselo al navegador.
        function descubierto(b, x, y) {
            var antes = b.style.pointerEvents, arriba;
            b.style.pointerEvents = "auto";
            try { arriba = document.elementFromPoint(x, y); } finally { b.style.pointerEvents = antes; }
            return !!arriba && (arriba === b || b.contains(arriba));
        }
        function mostrar(texto, x, y) {
            if (!globo) {
                globo = document.createElement("div");
                globo.className = "fc-motivo-apagado"; globo.setAttribute("role", "status");
                globo.style.cssText = "position:fixed;z-index:9998;max-width:min(320px,calc(100vw - 32px));box-sizing:border-box;padding:8px 12px;" +
                    "border-radius:10px;background:rgb(var(--g-900));color:rgb(var(--g-0));font:600 13px/1.4 system-ui,sans-serif;" +
                    "box-shadow:0 10px 30px rgba(15,23,42,.3);pointer-events:none";
                document.body.appendChild(globo);
            }
            globo.textContent = texto; globo.hidden = false;
            var ancho = Math.min(320, window.innerWidth - 32);
            globo.style.left = Math.max(16, Math.min(x - ancho / 2, window.innerWidth - 16 - ancho)) + "px";
            globo.style.top = Math.max(16, y - 64) + "px";
            clearTimeout(reloj); reloj = setTimeout(function () { globo.hidden = true; }, 4000);
        }
        document.addEventListener("pointerup", function (e) {
            if (e.pointerType === "mouse" || !document.body) return;
            var t = e.target && e.target.closest ? e.target : null;
            var b = (t && t.matches && t.matches(":disabled[title], [aria-disabled='true'][title]")) ? t : apagadoEn(e.clientX, e.clientY, t);
            if (!b) b = apagadoEn(e.clientX, e.clientY, document);
            if (b && b.title) mostrar(b.title, e.clientX, e.clientY);
        }, true);
    })();

    // Transición entre páginas: si el navegador la cancela (otra navegación encima, pestaña oculta) no es un error;
    // sin esto queda una promesa rechazada «sin atender» en la consola.
    ["pagereveal", "pageswap"].forEach(function (ev) {
        window.addEventListener(ev, function (e) {
            var v = e.viewTransition; if (!v) return;
            [v.ready, v.finished, v.updateCallbackDone].forEach(function (p) { if (p && p.catch) p.catch(function () { /* cancelada */ }); });
        });
    });

    // Ícono de la pestaña (assets/marca, se genera con herramientas/agente/tienda/generar_logo.py del backend)
    (function () {
        if (document.querySelector('link[rel~="icon"]')) return;
        [["icon", "/assets/marca/favicon.svg?v=" + VERSION, "image/svg+xml"], ["alternate icon", "/assets/marca/favicon.ico?v=" + VERSION, ""],
         ["apple-touch-icon", "/assets/marca/apple-touch-icon.png?v=" + VERSION, ""]].forEach(function (x) {
            var l = document.createElement("link");
            l.rel = x[0]; l.href = x[1]; if (x[2]) l.type = x[2];
            document.head.appendChild(l);
        });
    })();

    function escapar(valor) {
        return String(valor == null ? "" : valor)
            .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    }

    // 25-nov-2026 (el dueño): lo que espera su turno se llama «En fila» en todos lados (nunca «En cola»); los trámites guardados
    // de antes todavía pueden decir «En cola…»: se enseñan igual
    function enFila(texto) { return typeof texto === "string" ? texto.replace(/\bEn cola\b/g, "En fila") : texto; }

    async function leerError(resp) {
        if (!resp) return navigator.onLine === false ? "Sin conexión a internet. Revisa tu red e intenta de nuevo."
            : "Fiscontable no responde en este momento. Intenta de nuevo en unos minutos.";
        // Lo que el servidor de respaldo no permite: siempre el mismo mensaje (y el aviso de arriba, si no está ya)
        if (resp.status === 503 && esRespaldo(resp)) { var trab = await textoTrabaja(resp); avisarRespaldo(trab); return trab || MENSAJE_RESPALDO; }
        var d = null;
        try { d = await resp.json(); } catch (e) { /* sin cuerpo JSON */ }
        var detalle = d && typeof d.detail === "string" ? d.detail : "";
        // {detail: {mensaje, omitidos: [{archivo, motivo}]}}: el mensaje y el primer motivo
        if (!detalle && d && d.detail && typeof d.detail.mensaje === "string")
            detalle = d.detail.mensaje + (d.detail.omitidos && d.detail.omitidos.length ? " " + d.detail.omitidos.slice(0, 3).map(function (o) {
                return (o.archivo ? o.archivo + ": " : "") + (o.motivo || "");
            }).join(" · ") : "");
        // 401/403 del inicio de sesión (Access) = sesión vencida; otros 403 traen su motivo (plan, sesión cerrada…)
        if (resp.status === 401 || (resp.status === 403 && (!detalle || /token de (cloudflare )?access|access no trae/i.test(detalle))))
            return "Tu sesión expiró. Recarga la página para entrar otra vez.";
        if (detalle) return detalle;
        // 23-nov-2026 (auditoría web-3): un envío cortado que no se repitió dice que hay que revisar si se hizo
        if (resp.fcSinConfirmar) return resp.status === 524 ? MENSAJE_TARDO + " Revisa si se hizo antes de repetirlo." : MENSAJE_SIN_CONFIRMAR;
        if (resp.status === 524 || resp.fcTardo) return MENSAJE_TARDO + " Intenta de nuevo en unos minutos.";
        if (resp.status >= 500) return "Error inesperado en el servidor. Intenta en unos minutos.";
        return "Hubo un problema al procesar la solicitud (código " + resp.status + ").";
    }

    /* Guarda un archivo que llegó del servidor. Como la descarga empieza segundos después del clic (cuando el
       servidor termina), a veces el navegador ya no la toma como pedida por la persona y no la inicia, sin avisar.
       Por eso, además, queda un aviso con el enlace: un clic directo ahí siempre descarga. */
    function guardarArchivo(blob, nombre) {
        nombre = nombre || "archivo";
        var url = URL.createObjectURL(blob);
        var a = document.createElement("a");
        a.href = url; a.download = nombre;
        document.body.appendChild(a); a.click(); a.remove();
        var previa = document.getElementById("fc-descarga-lista");
        if (previa) previa.remove();
        var caja = document.createElement("div");
        caja.id = "fc-descarga-lista";
        caja.setAttribute("role", "status");
        caja.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:9999;max-width:calc(100vw - 32px);display:flex;gap:10px;align-items:center;" +
            "background:rgb(var(--g-900));color:rgb(var(--g-200));border-radius:12px;padding:10px 12px 10px 14px;font:600 13px/1.4 system-ui,sans-serif;box-shadow:0 10px 30px rgba(15,23,42,.35)";
        var texto = document.createElement("span");
        texto.textContent = "¿No empezó la descarga?";
        var enlace = document.createElement("a");
        enlace.href = url; enlace.download = nombre;
        enlace.textContent = "Descargar " + nombre;
        enlace.style.cssText = "color:rgb(var(--in-200));text-decoration:underline;overflow-wrap:anywhere";
        var cerrar = document.createElement("button");
        cerrar.type = "button"; cerrar.textContent = "×"; cerrar.setAttribute("aria-label", "Cerrar");
        cerrar.style.cssText = "background:none;border:0;color:rgb(var(--g-400));font-size:18px;line-height:1;cursor:pointer;padding:0 2px";
        cerrar.addEventListener("click", function () { caja.remove(); });
        enlace.addEventListener("click", function () { setTimeout(function () { caja.remove(); }, 400); });
        caja.appendChild(texto); caja.appendChild(enlace);
        // Un PDF también se puede ver ahí mismo, con el visor de Fiscontable
        if ((/pdf/i.test(blob.type) || /\.pdf$/i.test(nombre)) && window.Fiscontable && window.Fiscontable.verPdf) {
            var ver = document.createElement("button");
            ver.type = "button"; ver.textContent = "Ver";
            ver.style.cssText = "background:rgb(var(--in-200));color:rgb(var(--g-900));border:0;border-radius:8px;padding:5px 10px;font:inherit;font-weight:700;cursor:pointer";
            ver.addEventListener("click", function () { caja.remove(); window.Fiscontable.verPdf(blob, { nombre: nombre }); });
            caja.appendChild(ver);
            texto.textContent = "Listo:";
        }
        caja.appendChild(cerrar);
        document.body.appendChild(caja);
        setTimeout(function () { caja.remove(); }, 60000);
        setTimeout(function () { URL.revokeObjectURL(url); }, 120000);
    }

    /* Lo que hizo el agente (la PC del contador) ya quedó guardado en esa PC: no se vuelve a descargar automáticamente.
       Se dice dónde quedó y un botón le pide a esa PC que abra la carpeta (Mostrar en mi PC). */
    function carpetaEnPc(ruta) {
        // «C:\Users\x\Documents\Fiscontable\RFC\Constancias\2026\a.pdf» → «Documentos › Fiscontable › RFC › Constancias › 2026»
        var r = String(ruta || "").replace(/\//g, "\\");
        var i = Math.max(r.lastIndexOf("\\"), 0);
        var carpeta = i ? r.slice(0, i) : r;
        var m = carpeta.match(/(Documents|Documentos)\\.*/i);
        return (m ? m[0] : carpeta).replace(/^Documents/i, "Documentos").split("\\").filter(Boolean).join(" › ");
    }

    function textoEnPc(enPc) {
        if (!enPc || !enPc.rutas || !enPc.rutas.length) return "";
        var n = enPc.rutas.length;
        return (enPc.pc || "Tu equipo") + " · " + carpetaEnPc(enPc.rutas[0]) + (n > 1 ? " · " + n + " archivos" : "");
    }

    async function mostrarEnPc(enPc, boton, decir) {
        // decir(texto): para quien no tiene un botón con texto donde escribir (los botones de ícono del panel)
        if (boton) { boton.disabled = true; boton.textContent = "Abriendo…"; }
        try {
            var r = await fetch(API + "/api/agentes/" + enPc.agente_id + "/abrir", {
                method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ ruta: enPc.rutas[0] })
            });
            if (!r.ok) throw new Error(await leerError(r));
            if (boton) boton.textContent = "✓ Abierta en " + (enPc.pc || "tu equipo");
            if (decir) decir("Carpeta abierta en " + (enPc.pc || "tu equipo") + ".");
        } catch (e) {
            if (boton) { boton.textContent = "No se pudo abrir"; boton.title = e.message; }
            if (decir) decir("No se pudo abrir la carpeta: " + e.message);
        }
        if (boton) setTimeout(function () { boton.disabled = false; boton.textContent = "Abrir carpeta"; boton.title = ""; }, 5000);
    }

    function cajaEnPc(enPc, alDescargar) {
        var caja = document.createElement("div");
        caja.className = "fc-en-pc";
        caja.style.cssText = "margin-top:10px;padding:11px 13px;border:1px solid rgb(var(--ok-200));background:rgb(var(--ok-50));border-radius:10px;" +
            "font-size:13px;color:rgb(var(--ok-600));display:flex;flex-wrap:wrap;gap:8px;align-items:center";
        var t = document.createElement("span");
        t.style.cssText = "flex:1 1 260px;display:grid;gap:2px;min-width:0";
        var t1 = document.createElement("b"), t2 = document.createElement("small");
        var rutas = enPc.rutas || [], t3 = document.createElement("small");
        t1.textContent = "Guardado en " + (enPc.pc || "tu equipo");
        t1.style.color = "rgb(var(--g-900))";
        t2.textContent = carpetaEnPc(rutas[0]);
        t3.textContent = rutas.length > 1 ? rutas.length + " archivos" : String(rutas[0] || "").split(/[\\/]/).pop();
        t2.style.cssText = t3.style.cssText = "color:rgb(var(--g-600));overflow-wrap:anywhere";
        t.appendChild(t1); t.appendChild(t2); if (t3.textContent) t.appendChild(t3);
        caja.appendChild(t);
        var b = document.createElement("button");
        b.type = "button"; b.className = "fc-btn"; b.textContent = "Abrir carpeta";
        b.addEventListener("click", function () { mostrarEnPc(enPc, b); });
        caja.appendChild(b);
        if (alDescargar) {
            var d = document.createElement("button");
            d.type = "button"; d.className = "fc-btn fc-btn--discreto"; d.textContent = "Descargar";
            d.addEventListener("click", function () { alDescargar(d); });
            caja.appendChild(d);
        }
        return caja;
    }

    /* Lo que se ve en la página (pestaña, periodo…) queda en la dirección: con F5 o un enlace
       compartido se vuelve exactamente a la misma vista. url("tab") lee; url({tab: "x", anio: null}) escribe (null borra). */
    function url(cambios) {
        var q = new URLSearchParams(location.search);
        if (typeof cambios === "string") return q.get(cambios);
        Object.keys(cambios || {}).forEach(function (k) {
            var v = cambios[k];
            if (v === null || v === undefined || v === "") q.delete(k); else q.set(k, v);
        });
        var texto = q.toString();
        try { history.replaceState(history.state, "", location.pathname + (texto ? "?" + texto : "") + location.hash); } catch (e) { /* sin historial */ }
    }

    /* Periodo de los cuadros (año+meses o fechas) ⇄ dirección */
    function periodoAUrl(est, porFechas) {
        return porFechas ? { anio: null, meses: null, desde: est.desde || null, hasta: est.hasta || null }
            : { anio: est.anio || null, meses: (est.meses || []).join(",") || null, desde: null, hasta: null };
    }
    // 14-dic-2026 (auditoría de seguridad): lo que llega en la dirección solo cuenta si tiene la forma de un año, un mes o una
    // fecha. Antes «anio» pasaba tal cual a los cuadros del periodo, que lo pintaban sin escapar: un enlace a esta misma web
    // con «?anio=<img onerror=…>» ejecutaba código con la sesión de quien lo abría.
    function periodoDeUrl() {
        var q = new URLSearchParams(location.search), fecha = /^\d{4}-\d\d-\d\d$/;
        var anio = q.get("anio") || "", desde = q.get("desde") || "", hasta = q.get("hasta") || "";
        if (/^\d{4}$/.test(anio)) return { anio: anio, meses: (q.get("meses") || "").split(",").filter(function (m) { return /^(0[1-9]|1[0-2])$/.test(m); }) };
        if (!fecha.test(desde)) desde = "";
        if (!fecha.test(hasta)) hasta = "";
        if (desde || hasta) return { desde: desde, hasta: hasta };
        return null;
    }

    console.info("Fiscontable — interfaz " + VERSION);

    /* <option> de "Descargar desde" (descarga automática de XML): "Solo lo reciente" y los meses del mínimo al
       actual (AAAA-MM), del más nuevo al más viejo. */
    var MESES_LARGOS = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre",
        "Octubre", "Noviembre", "Diciembre"];
    function nombreMes(aaaaMm) {
        return aaaaMm ? MESES_LARGOS[+aaaaMm.slice(5, 7) - 1] + " " + aaaaMm.slice(0, 4) : "";
    }
    function opcionesDesde(minimo, actual, elegido) {
        var html = '<option value="">Periodo reciente</option>', a = +actual.slice(0, 4), m = +actual.slice(5, 7);
        var hay = false;
        while (true) {
            var v = a + "-" + (m < 10 ? "0" : "") + m;
            if (v < minimo) break;
            if (v === elegido) hay = true;
            html += '<option value="' + v + '"' + (v === elegido ? " selected" : "") + ">Desde " + nombreMes(v) + "</option>";
            if (--m === 0) { m = 12; a--; }
        }
        // Lo eligió el admin antes que el mínimo de hoy: se respeta y se muestra
        if (elegido && !hay) html += '<option value="' + elegido + '" selected>Desde ' + nombreMes(elegido) + "</option>";
        return html;
    }

    window.Fiscontable = Object.assign(window.Fiscontable || {}, {
        API: API,
        PRUEBAS: PRUEBAS,
        VERSION: VERSION,
        escapar: escapar,
        enFila: enFila,
        leerError: leerError,
        MENSAJE_RESPALDO: MENSAJE_RESPALDO,
        enRespaldo: function () { return enRespaldo; },
        avisarRespaldo: avisarRespaldo,
        trabajoEnCurso: trabajoEnCurso,          // un trabajo largo de la persona corre (o espera el desbloqueo): barra.js no bloquea
        esperarDesbloqueo: esperarDesbloqueo,
        guardarArchivo: guardarArchivo,
        textoEnPc: textoEnPc,
        mostrarEnPc: mostrarEnPc,
        cajaEnPc: cajaEnPc,
        url: url,
        periodoAUrl: periodoAUrl,
        periodoDeUrl: periodoDeUrl,
        nombreMes: nombreMes,
        opcionesDesde: opcionesDesde
    });
})();

/* Ventanas emergentes menos sensibles (todas las páginas). Dos reglas, antes de que cada módulo vea el clic:
   1) Un clic que empezó dentro de la ventana y terminó en el fondo (pasa al seleccionar texto para copiarlo) no la cierra.
   2) Una ventana con campos o confirmaciones no se cierra al tocar fuera: solo con su botón o con Esc.
   Las ventanas de solo lectura se siguen cerrando con un clic limpio en el fondo. */
(function () {
    "use strict";
    var abajo = null;
    document.addEventListener("pointerdown", function (e) { abajo = e.target; }, true);
    // Acciones declaradas en el HTML sin código en línea (17-nov-2026, para poder quitar 'unsafe-inline' de la política
    // de contenido): data-fc-clic="nombreDeFuncionGlobal" (con data-fc-solo no sube a la fila), data-fc-envio (formularios),
    // data-fc-abre="idDelCampoDeArchivo" y data-fc-quieto (un enlace que no hace nada).
    document.addEventListener("click", function (e) {
        var el = e.target && e.target.closest && e.target.closest("[data-fc-clic],[data-fc-abre],[data-fc-quieto]");
        if (!el || el.disabled) return;
        if (el.hasAttribute("data-fc-quieto")) { e.preventDefault(); return; }
        if (el.dataset.fcAbre) { var campo = document.getElementById(el.dataset.fcAbre); if (campo) campo.click(); return; }
        var f = window[el.dataset.fcClic];
        if (typeof f !== "function") return;
        if (el.hasAttribute("data-fc-solo")) e.stopPropagation();
        f.call(el === window ? window : (el.dataset.fcClic === "print" ? window : el), e);
    }, true);
    document.addEventListener("submit", function (e) {
        var el = e.target && e.target.closest && e.target.closest("[data-fc-envio]");
        var f = el && window[el.dataset.fcEnvio];
        if (typeof f === "function") f.call(el, e);
    }, true);

    // Moneda de los reportes (17-nov): cómo quiere ver esta persona los importes en moneda extranjera, en pantalla y en
    // los Excel de Administración de XML y de Conciliación. modo: "xml" (en pesos, T.C. de cada XML), "dof" (en pesos,
    // T.C. del DOF) o "" (sin convertir). siempre: no volver a preguntar. Se guarda en este navegador.
    window.Fiscontable.monedaReportes = {
        leer: function () {
            // 18-nov (el dueño: «el reporte en Excel debe salir ya convertido a pesos… por defecto; se puede cambiar»): quien nunca
            // ha elegido no recibe la pregunta: sale en pesos con el tipo de cambio de cada XML. Quien ya eligió, conserva lo suyo.
            try {
                var crudo = localStorage.getItem("fc:moneda");
                if (crudo === null) return { modo: "xml", siempre: true, deFabrica: true };
                var p = JSON.parse(crudo) || {};
                return { modo: p.modo === "xml" || p.modo === "dof" || p.modo === "" ? p.modo : "xml", siempre: !!p.siempre };
            } catch (e) { return { modo: "xml", siempre: true, deFabrica: true }; }
        },
        guardar: function (modo, siempre) {
            try { localStorage.setItem("fc:moneda", JSON.stringify({ modo: modo, siempre: !!siempre })); } catch (e) { /* nada */ }
        },
        texto: function (modo) {
            return modo === "xml" ? "en pesos, con el tipo de cambio de cada XML" : modo === "dof" ? "en pesos, con el tipo de cambio del DOF (Banxico)" : "sin convertir";
        }
    };

    /* Al volver a la pestaña (26-nov-2026, el dueño: «lo cerré en la compu, fui en el celular y no se había cerrado, actualicé con
       F5 y ya apareció»). Lo que otra persona u otro equipo pudo cambiar se vuelve a pedir solo, sin recargar la página: al regresar
       a la pestaña (visibilitychange, focus o la página que el navegador guardó al ir atrás) y, mientras se ve, cada `cada` ms
       (de fábrica 90 s). Nunca dos a la vez ni más seguido que `minimo` ms (de fábrica 15 s: el foco va y viene al cambiar de
       ventana). fn pide sus datos y repinta solo si cambiaron; si regresa una promesa, se espera. Lo usan Configuración › Cierre
       de meses, Marcas fiscales y la tabla de Inicio.   var v = Fiscontable.alVolver(fn, {cada, minimo}); v.parar(); v.ya(); */
    window.Fiscontable.alVolver = function (fn, opciones) {
        var o = opciones || {}, cada = o.cada || 90000, minimo = o.minimo || 15000;
        // Revisión del 26-nov-2026: una vuelta que no termina (el celular se durmió a media petición y esa petición nunca
        // contesta) ya no deja esto apagado hasta recargar la página: pasados `atorada` ms (45 s) se da por perdida.
        var ultima = Date.now(), corriendo = 0, vivo = true, atorada = o.atorada || 45000;
        function visible() { return document.visibilityState !== "hidden"; }
        async function correr(forzar) {
            if (!vivo || !visible() || (corriendo && Date.now() - corriendo < atorada) || (!forzar && Date.now() - ultima < minimo)) return;
            var mia = corriendo = Date.now();
            ultima = mia;                                    // el tope de 15 s cuenta también desde que empezó
            try { await fn(); } catch (e) { /* sin red o la API falló: se intenta la próxima vez */ }
            finally { if (corriendo === mia) { corriendo = 0; ultima = Date.now(); } }
        }
        function alVer() { correr(false); }
        function alRegresar(e) { if (e && e.persisted) correr(true); }
        var reloj = setInterval(function () { if (Date.now() - ultima >= cada) correr(false); }, Math.min(cada, 15000));
        document.addEventListener("visibilitychange", alVer);
        window.addEventListener("focus", alVer);
        window.addEventListener("pageshow", alRegresar);
        return {
            ya: function () { return correr(true); },
            parar: function () {
                vivo = false; clearInterval(reloj);
                document.removeEventListener("visibilitychange", alVer);
                window.removeEventListener("focus", alVer);
                window.removeEventListener("pageshow", alRegresar);
            }
        };
    };

    // Aviso de carga sobre una tabla (17-nov, «algo para saber que ya cargó la info nueva»): mientras llega lo pedido se ve una
    // barra que corre y la etiqueta «Cargando…»; al llegar, «Actualizado · …» unos segundos. Lo usan Administración de XML,
    // Conciliación y Retenciones.  var c = Fiscontable.avisoCarga(marco, {atenuar: true}); c.mostrar(texto, textoSiTarda); c.listo(texto); c.quitar();
    window.Fiscontable.avisoCarga = function (marco, opciones) {
        var reloj = 0, barra = document.createElement("div"), etiqueta = document.createElement("p"),
            giro = document.createElement("span"), texto = document.createElement("span");
        barra.className = "fc-carga-barra"; barra.setAttribute("aria-hidden", "true"); barra.appendChild(document.createElement("span"));
        etiqueta.className = "fc-carga"; etiqueta.setAttribute("role", "status"); etiqueta.setAttribute("aria-live", "polite"); etiqueta.hidden = true;
        giro.className = "fc-carga__giro"; giro.setAttribute("aria-hidden", "true");
        etiqueta.appendChild(giro); etiqueta.appendChild(texto);
        marco.classList.add("fc-carga-marco");
        if (opciones && opciones.atenuar) marco.classList.add("fc-carga-marco--atenua");
        // junto: la etiqueta va en línea después de ese elemento (18-nov, el dueño: flotando sobre la tabla estorbaba);
        // la barrita de avance y el atenuado siguen en el marco.
        var junto = opciones && opciones.junto, base = "fc-carga" + (junto ? " fc-carga--enlinea" : "");
        etiqueta.className = base;
        if (junto) junto.insertAdjacentElement("afterend", etiqueta); else marco.insertBefore(etiqueta, marco.firstChild);
        marco.insertBefore(barra, marco.firstChild);
        function quitar() { clearTimeout(reloj); marco.classList.remove("fc-carga-marco--cargando"); etiqueta.hidden = true; }
        return {
            mostrar: function (mensaje, siTarda) {
                clearTimeout(reloj);
                etiqueta.className = base; etiqueta.hidden = false; texto.textContent = mensaje;
                marco.classList.add("fc-carga-marco--cargando");
                if (siTarda) reloj = setTimeout(function () { texto.textContent = siTarda; }, 6000);
            },
            listo: function (mensaje) {
                quitar();
                etiqueta.className = base + " fc-carga--listo"; etiqueta.hidden = false; texto.textContent = mensaje;
                reloj = setTimeout(function () { etiqueta.hidden = true; }, 4000);
            },
            quitar: quitar
        };
    };

    function esFondo(t) {
        if (!t || !t.matches) return false;
        return t.tagName === "DIALOG" || t.matches(".xml-modal, .xml-velo, .fp-fondo, .en-fondo, #fondo, #ventana, #modal, #modal-datos, [data-fondo]");
    }
    document.addEventListener("click", function (e) {
        var t = e.target;
        if (!esFondo(t)) return;
        var arrastre = !!abajo && abajo !== t && t.contains(abajo);
        var firme = !!t.querySelector('input:not([type="hidden"]), textarea, select, [data-firme]');
        if (arrastre || firme) e.stopImmediatePropagation();
    }, true);
    /* 22-nov-2026 (barrido de botones): toda ventana <dialog> abierta con showModal() devuelve el foco al botón que la abrió
       cuando se cierra (con su ✕, con Esc o por código), si el foco quedó perdido en la página o dentro de la ventana. */
    try {
        var DP = window.HTMLDialogElement && HTMLDialogElement.prototype, abrirModal = DP && DP.showModal;
        // el último botón pulsado: si mientras carga se deshabilita (y el foco se cae a la página), la ventana igual sabe a dónde volver
        var ultimoBoton = null;
        document.addEventListener("click", function (e) { var b = e.target && e.target.closest && e.target.closest("button, a, [role=button]"); if (b) ultimoBoton = b; }, true);
        if (abrirModal && !abrirModal.__fcFoco) {
            DP.showModal = function () {
                var dlg = this, previo = document.activeElement;
                if ((!previo || previo === document.body) && ultimoBoton && ultimoBoton.isConnected && !dlg.contains(ultimoBoton)) previo = ultimoBoton;
                var r = abrirModal.apply(dlg, arguments);
                if (previo && previo !== document.body) dlg.addEventListener("close", function () {
                    var a = document.activeElement;
                    if (previo.isConnected && (!a || a === document.body || dlg.contains(a))) try { previo.focus({ preventScroll: true }); } catch (e) { /* sin foco */ }
                }, { once: true });
                return r;
            };
            DP.showModal.__fcFoco = true;
        }
    } catch (e) { /* navegador sin <dialog> */ }

    /* 22-nov-2026 (barrido de botones): los menús desplegables de los módulos (.xml-menu__lista: «Cambiar empresa ▾»,
       «Descargar ▾», «Filtros»…) no se cerraban con Esc. Ahora sí, en todas las pantallas, y el foco vuelve a su botón. */
    document.addEventListener("keydown", function (e) {
        if (e.key !== "Escape" || e.defaultPrevented) return;
        var abiertos = document.querySelectorAll(".xml-menu__lista:not([hidden])"), volver = null;
        Array.prototype.forEach.call(abiertos, function (m) {
            if (!m.getClientRects().length) return;                        // ya no se ve: no es de este Esc
            m.hidden = true;
            var b = m.parentNode && m.parentNode.querySelector("[aria-haspopup]");
            if (b) { if (b.hasAttribute("aria-expanded")) b.setAttribute("aria-expanded", "false"); volver = volver || b; }
        });
        var a = document.activeElement;
        if (volver && (!a || a === document.body || volver.parentNode.contains(a))) try { volver.focus({ preventScroll: true }); } catch (x) { /* sin foco */ }
    });
})();
