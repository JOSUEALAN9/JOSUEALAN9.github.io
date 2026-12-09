/* ============================================================
   programar.js — "Programar descarga" (compartido por módulos; corre de madrugada)

   Fiscontable.Programar.montar({ modulo, contenedor })
     modulo: "csf" | "opinion" | "declaraciones" | "xml"
     contenedor: id del <div> donde va la tarjeta

   La tarjeta muestra el botón "Programar" y las últimas programaciones
   del módulo (estado, detalle por RFC, cancelar, bajar el ZIP). Si la página
   tiene un botón [data-programar] (en su encabezado), el botón vive ahí y la
   tarjeta solo aparece cuando hay programaciones. El turno
   corre en el servidor entre 2:00 y 6:30 con pausas al azar; solo usa las
   e.firmas guardadas del directorio.
   3-dic-2026 (pase 48 K): en Declaraciones presentadas, Constancia y Opinión la tarjeta va dentro del bloque plegado
   «Automático y programado» (details.fc-plegable, con la línea de lo automático); cada renglón dice «Automática», «Una vez»
   o «Lote subido».
   3-dic-2026 (pase 49 S1, el dueño: «que enseñe solo lo reciente, sin borrar el registro, pero ocultado por default»): el
   bloque sigue plegado de fábrica (solo se abre al programar); la lista enseña solo lo reciente (lo que falta por correr y lo
   de los últimos 30 días, corte del servidor: GET /api/programadas?vista=recientes) y abajo «Ver anteriores» trae lo de antes,
   por páginas de 5 («Más antiguas» / «Más recientes»; vista=anteriores&pagina=N) para que el bloque no crezca sin fin. Nada se
   borra.
   ============================================================ */
(function () {
    "use strict";
    var API = Fiscontable.API;

    var NOMBRES = { csf: "constancias", opinion: "opiniones", declaraciones: "declaraciones", xml: "XML" };
    // 9-dic-2026 (pase 51): el alto fijo de la ventana de cada módulo, el de lo que pide (medido: 696 y 743 px); en pantallas más
    // bajas, el de la pantalla, y lo que no quepa se desplaza adentro
    var ALTOS = { csf: 700, opinion: 700, declaraciones: 748, xml: 820 };
    var ESTADOS = {
        pendiente: ["En fila", "fp-ambar"],   // 25-nov-2026 (el dueño): «En fila» y el color de «esperando» en todos lados
        reintentar: ["Se reintentará", "fp-ambar"], en_curso: ["Trabajando", "fp-azul"],
        lista: ["Listo", "fp-verde"], revisar: ["Revisar", "fp-rojo"], fallida: ["Falló", "fp-rojo"],
        no_alcanzo: ["No alcanzó", "fp-ambar"], cancelada: ["Cancelada", "fp-gris"], reprogramada: ["Se volvió a programar", "fp-gris"]
    };
    var ESTADO_PROG = { programada: "Programada", en_curso: "Trabajando", terminada: "Terminada", cancelada: "Cancelada" };

    // 3-dic-2026 (pase 48 K): sin origen = la programó la persona («Programar una vez»); «lote» = el lote subido; lo demás
    // («repetida», la de cada mes; «historico», «envio»…) lo arma Fiscontable solo
    function origenTexto(p) {
        var o = p.parametros && p.parametros.origen;
        return o === "lote" ? "Lote subido" : o ? "Automática" : "Una vez";
    }
    function esc(t) { return String(t == null ? "" : t).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
    function hora(iso) { var f = new Date(iso); return f.toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" }); }
    function dia(iso) {
        var f = new Date(iso), hoy = new Date(), man = new Date(); man.setDate(hoy.getDate() + 1);
        if (f.toDateString() === hoy.toDateString()) return "hoy";
        if (f.toDateString() === man.toDateString()) return "mañana";
        return f.toLocaleDateString("es-MX", { day: "numeric", month: "short" });
    }
    async function api(ruta, opciones) {
        var r = await fetch(API + ruta, Object.assign({ credentials: "include" }, opciones || {}));
        if (!r.ok) throw new Error(await Fiscontable.leerError(r));
        return r.json();
    }

    function estilos() {
        if (document.getElementById("fp-estilos")) return;
        var css = [
            ".fp-tarjeta{border:1px solid var(--linea);border-radius:var(--radio-chico);background:rgb(var(--g-0));padding:12px 14px;margin:0 0 16px}",
            ".fp-cabeza{display:flex;align-items:center;gap:12px;flex-wrap:wrap}",
            ".fp-cabeza__texto{flex:1 1 240px;font-size:13.5px;color:var(--texto-tenue);line-height:1.45}",
            ".fp-cabeza__texto strong{color:var(--texto);font-size:14.5px;display:block}",
            ".fp-boton{padding:8px 14px;font-size:14px;width:auto}",
            ".fp-lista{margin-top:10px;display:flex;flex-direction:column;gap:8px}",
            ".fp-prog{border-top:1px solid var(--linea);padding-top:8px;font-size:13.5px}",
            ".fp-prog__linea{display:flex;gap:8px;align-items:center;flex-wrap:wrap}",
            ".fp-prog__linea .fp-crece{flex:1 1 200px}",
            ".fp-enlace{background:none;border:0;padding:0;color:var(--acento);font:inherit;font-weight:600;cursor:pointer;text-decoration:underline}",
            ".fp-chip{display:inline-block;border-radius:999px;padding:1px 8px;font-size:12px;font-weight:600;white-space:nowrap}",
            ".fp-verde{background:rgb(var(--ok-50));color:rgb(var(--ok-600))}.fp-rojo{background:rgb(var(--er-50));color:rgb(var(--er-600))}.fp-ambar{background:rgb(var(--av-50));color:rgb(var(--av-600))}",
            ".fp-azul{background:rgb(var(--in-50));color:rgb(var(--in-600))}.fp-gris{background:var(--papel);color:var(--texto-tenue)}",
            ".fp-tabla{width:100%;border-collapse:collapse;margin-top:6px;font-size:13px}",
            ".fp-tabla td{padding:4px 6px;border-top:1px solid var(--linea);vertical-align:top}",
            ".fp-tabla td:first-child{font-family:ui-monospace,monospace;white-space:nowrap}",
            ".fp-fondo{position:fixed;inset:0;background:rgba(16,27,45,.5);backdrop-filter:blur(2px);display:flex;align-items:center;justify-content:center;z-index:60;padding:16px}",
            ".fp-fondo[hidden]{display:none}",
            // 9-dic-2026 (pase 51, el dueño: «una ventana abierta NUNCA cambia de tamaño mientras se usa»): alto fijo (el de cada
            // módulo, --fp-alto) y lo que no quepa se desplaza adentro; antes se encogía al buscar (723 → 488 px)
            ".fp-modal{background:rgb(var(--g-0));border-radius:20px;box-shadow:var(--sombra-alta);width:100%;max-width:var(--modal-mediana);max-height:calc(100vh - 48px);height:min(var(--fp-alto,720px),calc(100vh - 48px));display:flex;flex-direction:column}",
            ".fp-modal__cabeza{padding:24px var(--modal-pad) 12px;flex:none}.fp-modal__cabeza h2{font-size:19px;font-weight:800}",
            ".fp-modal__cuerpo{padding:12px var(--modal-pad) 8px;overflow:auto;display:flex;flex-direction:column;gap:18px;flex:1 1 auto;min-height:0;overscroll-behavior:contain}",
            ".fp-modal__pie{padding:18px var(--modal-pad) 24px;display:flex;gap:10px;justify-content:flex-end;align-items:center;flex-wrap:wrap;flex:none}",
            ".fp-modal__pie button{width:auto;padding:9px 16px}",
            // el error va en el pie, a la izquierda de los botones (antes salía al final del cuerpo y la ventana crecía)
            ".fp-modal__pie .fp-aviso{flex:1 1 220px;min-width:0;margin-right:auto;overflow-wrap:anywhere}",
            // la lista, de alto fijo (no max-height): buscando o sin coincidencias no se encoge; «Cargando…» va adentro
            // (flex:none: en una pantalla baja el cuerpo se desplaza y la lista no se aplasta)
            ".fp-clientes{border:1px solid var(--linea);border-radius:var(--radio-chico);height:240px;flex:none;overflow:auto;overscroll-behavior:contain}",
            // «N clientes elegidos.» guarda su renglón aunque esté vacío (el contador del buscador común guarda el suyo en common.css)
            "[data-fp=\"cuenta\"]{min-height:calc(1em * 1.55)}",
            "@media (max-width:640px){.fp-fondo{padding:0}.fp-modal{max-width:100vw;width:100vw;height:100dvh;max-height:100dvh;border-radius:0}" +
            ".fp-modal__pie{border-top:1px solid var(--linea)}.fp-modal__pie .fp-aviso{flex-basis:100%;margin-right:0}}",      // el error, en su renglón
            // como las ventanas <dialog> (que tapan todo), mientras está abierta no se ve el letrero del ambiente de pruebas: en el
            // celular, a pantalla completa, tapaba «Cancelar» y «Programar»
            "body:has(> .fp-fondo:not([hidden])) > .fc-ambiente{visibility:hidden}",
            ".fp-cliente{display:flex;gap:9px;align-items:center;padding:7px 10px;border-top:1px solid var(--linea);font-size:14px;cursor:pointer}",
            ".fp-cliente:first-child{border-top:0}.fp-cliente small{color:var(--texto-tenue);font-family:ui-monospace,monospace}",
            ".fp-cliente input{width:16px;height:16px;accent-color:var(--acento);flex:none}",
            ".fp-fila{display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end}.fp-fila>*{flex:1 1 150px}",
            ".fp-aviso{font-size:13px;border-radius:var(--radio-chico);padding:8px 10px;background:var(--acento-suave)}",
            ".fp-aviso--error{background:rgb(var(--er-50));color:rgb(var(--er-600))}",
            ".fp-segmento{display:flex;gap:6px;flex-wrap:wrap}.fp-segmento label{flex:none}",
            // 3-dic-2026 (pase 49 S1): «Ver anteriores», chico y abajo; lo de antes, separado por su etiqueta
            ".fp-vacio{font-size:13px;color:var(--texto-tenue);padding-top:2px}",
            ".fp-antes{font-size:11.5px;font-weight:700;color:rgb(var(--g-600));text-transform:uppercase;letter-spacing:.04em;padding-top:6px}",
            ".fp-pie{display:flex;gap:16px;flex-wrap:wrap;margin-top:10px;font-size:13px}"
        ].join("\n");
        var s = document.createElement("style");
        s.id = "fp-estilos";
        s.textContent = css;
        document.head.appendChild(s);
    }

    /* ------------------------------------------------------------ opciones por módulo */

    /* La madrugada que sigue: hoy si aún no dan las 6:30; si no, mañana. */
    function nocheSiguiente() {
        var f = new Date();
        if (f.getHours() > 6 || (f.getHours() === 6 && f.getMinutes() >= 30)) f.setDate(f.getDate() + 1);
        return f.getFullYear() + "-" + String(f.getMonth() + 1).padStart(2, "0") + "-" + String(f.getDate()).padStart(2, "0");
    }
    function textoNoche(valor) {
        if (!valor) return "";
        var d = new Date(valor + "T12:00:00"), hoy = new Date(), man = new Date(); man.setDate(hoy.getDate() + 1);
        var nombre = d.toDateString() === hoy.toDateString() ? "hoy" : d.toDateString() === man.toDateString() ? "mañana" :
            d.toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "long" });
        return "Se descarga en el proceso nocturno del " + nombre + ".";
    }

    function mesAnterior() {
        var f = new Date(); f.setDate(1); f.setMonth(f.getMonth() - 1);
        return f.getFullYear() + "-" + String(f.getMonth() + 1).padStart(2, "0");
    }

    function opcionesHtml(modulo) {
        if (modulo === "csf" || modulo === "opinion") {
            return '<label class="marca"><input type="checkbox" id="fp-forzar"> Sacarla aunque ya tenga una vigente</label>';
        }
        if (modulo === "declaraciones") {
            // 23-nov-2026 (Avance 1, H): «Anterior» también viene marcado, como en la búsqueda manual y en lo automático
            var anio = new Date().getFullYear(), opts = "";
            for (var a = anio; a >= 2014; a--) opts += '<option value="' + a + '"' + (a === anio ? " selected" : "") + ">" + a + "</option>";
            return '<div class="fp-fila"><label class="campo"><span class="campo__etiqueta">Ejercicio</span>' +
                '<select id="fp-ejercicio" class="campo__control">' + opts + "</select></label>" +
                '<div class="campo"><span class="campo__etiqueta">Portal</span><div class="fp-segmento">' +
                '<label class="marca"><input type="checkbox" id="fp-portal-nuevo" checked> Nuevo</label>' +
                '<label class="marca"><input type="checkbox" id="fp-portal-antiguo" checked> Anterior</label></div></div></div>';
        }
        var mes = mesAnterior();
        return '<div class="fp-fila"><label class="campo"><span class="campo__etiqueta">Comprobantes</span>' +
            '<select id="fp-tipo" class="campo__control"><option value="recibidos">Recibidas</option><option value="emitidos">Emitidas</option>' +
            '<option value="ambos">Emitidas y recibidas</option></select></label>' +
            '<label class="campo"><span class="campo__etiqueta">Por</span><select id="fp-via" class="campo__control">' +
            '<option value="webservice">Web service (recomendado)</option><option value="portal">Portal con e.firma</option></select></label></div>' +
            '<div class="fp-fila"><label class="campo"><span class="campo__etiqueta">Desde (mes)</span>' +
            '<input type="month" id="fp-desde" class="campo__control" value="' + mes + '"></label>' +
            '<label class="campo"><span class="campo__etiqueta">Hasta (mes)</span>' +
            '<input type="month" id="fp-hasta" class="campo__control" value="' + mes + '"></label></div>' +
            '<p class="ficha__nota">Web service: el SAT prepara la descarga y termina sola en Descarga masiva. Portal: máximo 2,000 XML por día.</p>';
    }

    function leerOpciones(modulo) {
        if (modulo === "csf" || modulo === "opinion") return { forzar: document.getElementById("fp-forzar").checked };
        if (modulo === "declaraciones") {
            var portales = [];
            if (document.getElementById("fp-portal-nuevo").checked) portales.push("nuevo");
            if (document.getElementById("fp-portal-antiguo").checked) portales.push("antiguo");
            if (!portales.length) throw new Error("Elige al menos un portal de declaraciones.");
            return { ejercicio: +document.getElementById("fp-ejercicio").value, portales: portales };
        }
        var desde = document.getElementById("fp-desde").value, hasta = document.getElementById("fp-hasta").value;
        if (!desde || !hasta) throw new Error("Elige el periodo.");
        if (hasta < desde) throw new Error("El mes final no puede ser anterior al inicial.");
        var h = new Date(+hasta.slice(0, 4), +hasta.slice(5, 7), 0);
        return {
            tipo: document.getElementById("fp-tipo").value, via: document.getElementById("fp-via").value,
            fecha_inicial: desde + "-01T00:00:00",
            fecha_final: hasta + "-" + String(h.getDate()).padStart(2, "0") + "T23:59:59"
        };
    }

    /* ------------------------------------------------------------ la tarjeta */

    function montar(cfg) {
        var caja = document.getElementById(cfg.contenedor);
        if (!caja) return;
        estilos();
        var modulo = cfg.modulo, abiertas = {}, clientes = null, ventana = null;
        // 3-dic-2026 (pase 49 S1): lo reciente (lo que dice el servidor) y lo de antes que se fue pidiendo con «Ver anteriores»
        var reciente = { lista: [], dias: 30, hayAnteriores: false }, antes = { lista: null, pagina: 0, hayMas: false, pidiendo: false };

        caja.innerHTML =
            '<div class="fp-tarjeta">' +
            '  <div class="fp-cabeza">' +
            '    <div class="fp-cabeza__texto"><strong>Descargas programadas</strong></div>' +
            '    <button type="button" class="boton-secundario fp-boton" data-fp="abrir">Programar</button>' +
            '  </div>' +
            '  <div class="fp-lista" data-fp="lista"></div>' +
            "</div>" +
            '<div class="fp-fondo" data-fp="fondo" hidden><div class="fp-modal" role="dialog" aria-modal="true" aria-labelledby="fp-titulo" style="--fp-alto:' + (ALTOS[modulo] || 720) + 'px">' +
            '  <div class="fp-modal__cabeza"><h2 id="fp-titulo">Programar descarga de ' + NOMBRES[modulo] + "</h2>" +
            '    <p class="ficha__nota" data-fp="ventana"></p></div>' +
            '  <div class="fp-modal__cuerpo">' +
            '    <div><div class="fp-fila" style="align-items:center"><input type="search" class="campo__control" data-fp="buscar" placeholder="Buscar por nombre o RFC…" autocomplete="off" aria-label="Buscar empresa por nombre o RFC">' +
            '      <label class="marca" style="flex:none"><input type="checkbox" data-fp="todos"> Todos</label></div></div>' +
            '    <div class="fp-clientes" data-fp="clientes"><p class="ficha__nota" style="padding:10px">Cargando tu directorio…</p></div>' +
            '    <p class="ficha__nota" data-fp="cuenta"></p>' +
            '    <div class="fp-fila"><label class="campo"><span class="campo__etiqueta">¿Qué día?</span>' +
            '      <input type="date" class="campo__control" data-fp="noche"></label>' +
            '      <p class="ficha__nota" data-fp="noche-texto" style="flex:2 1 220px"></p></div>' +
                 opcionesHtml(modulo) +
            "  </div>" +
            '  <div class="fp-modal__pie"><div class="fp-aviso fp-aviso--error" data-fp="error" role="alert" hidden></div>' +
            '    <button type="button" class="boton-secundario" data-fp="cerrar">Cancelar</button>' +
            '    <button type="button" class="boton-principal" data-fp="enviar">Programar</button></div>' +
            "</div></div>";

        // 3-dic-2026 (pase 48 K): la tarjeta puede ir dentro del bloque plegado «Automático y programado» (un <details> cerrado no
        // pinta lo de adentro): la ventana de programar se pasa al <body> para que «Programar una vez» la abra igual
        var fondo = caja.querySelector('[data-fp="fondo"]');
        document.body.appendChild(fondo);
        function $(nombre) {
            if (nombre === "fondo") return fondo;
            return caja.querySelector('[data-fp="' + nombre + '"]') || fondo.querySelector('[data-fp="' + nombre + '"]');
        }
        if (document.querySelector("[data-programar]")) caja.querySelector(".fp-tarjeta").hidden = true;

        /* ---- lista de programaciones */
        function renglon(p) {
            var c = p.conteo || {}, total = (p.tareas || []).length;
            var linea;
            if (p.estado === "programada") {
                linea = "Empieza " + dia(p.arranque) + " a las " + hora(p.arranque) + " · " + (c.pendiente || 0) + " por hacer";
            } else if (p.estado === "en_curso") {
                linea = "Trabajando: " + (c.lista || 0) + " de " + total + " listos";
            } else {
                // 3-dic-2026 (pase 49 S1): lo que ya corrió dice de qué noche es (en «Anteriores», si no, todos se ven iguales)
                var noche = p.ventana_inicio || p.creado_en;
                linea = (noche ? dia(noche) + " · " : "") + ((p.resumen && p.resumen.mensaje) || ESTADO_PROG[p.estado]);
            }
            // 3-dic-2026 (pase 48 K, el dueño): cada renglón dice si fue «Automática» (la de cada mes y lo que arma el sistema) o
            // «Una vez» (lo que programó la persona); el lote, «Lote subido», como antes
            linea = origenTexto(p) + " · " + linea;
            var chips = Object.keys(ESTADOS).filter(function (k) { return c[k]; }).map(function (k) {
                return '<span class="fp-chip ' + ESTADOS[k][1] + '">' + ESTADOS[k][0] + " " + c[k] + "</span>";
            }).join(" ");
            var html = '<div class="fp-prog"><div class="fp-prog__linea">' +
                '<span class="fp-chip ' + (p.estado === "terminada" ? "fp-verde" : p.estado === "cancelada" ? "fp-gris" : "fp-azul") + '">' +
                ESTADO_PROG[p.estado] + "</span>" +
                '<span class="fp-crece">' + esc(linea) + "</span>" +
                '<button type="button" class="fp-enlace" data-ver="' + esc(p.id) + '">' + (abiertas[p.id] ? "Ocultar" : "Detalle") + "</button>" +
                (p.estado === "programada" || p.estado === "en_curso" ? ' <button type="button" class="fp-enlace" data-cancelar="' + esc(p.id) + '">Cancelar</button>' : "") +
                (p.job_id && (c.lista || 0) > 0 && p.modulo !== "xml" ? ' <button type="button" class="fp-enlace" data-bajar="' + esc(p.id) + '">Descargar ZIP</button>' : "") +
                "</div>" + (chips ? '<div style="margin-top:4px">' + chips + "</div>" : "");
            if (abiertas[p.id]) {
                html += '<table class="fp-tabla"><tbody>' + (p.tareas || []).map(function (t) {
                    var e = ESTADOS[t.estado] || [t.estado, "fp-gris"];
                    var extra = t.detalle && t.detalle.tipo ? " · " + t.detalle.tipo : "";
                    var cuando = t.estado === "reintentar" && t.proximo_intento ? " (a las " + hora(t.proximo_intento) + ")" : "";
                    return "<tr><td>" + esc(t.rfc) + esc(extra) + '</td><td><span class="fp-chip ' + e[1] + '">' + e[0] + "</span>" + cuando +
                        (t.mensaje ? '<div class="ficha__nota">' + esc(t.mensaje) + "</div>" : "") + "</td></tr>";
                }).join("") + "</tbody></table>";
            }
            return html + "</div>";
        }

        function pintarLista() {
            var html = reciente.lista.map(renglon).join("");
            var hayAntes = reciente.hayAnteriores || (antes.lista && antes.lista.length);
            if (!html && hayAntes) html = '<p class="fp-vacio">Nada en los últimos ' + reciente.dias + " días.</p>";
            if (antes.lista) {
                // lo que ya está en lo reciente (p. ej. se volvió a programar) no sale dos veces
                var ya = {};
                reciente.lista.forEach(function (p) { ya[p.id] = true; });
                var viejas = antes.lista.filter(function (p) { return !ya[p.id]; });
                html += '<p class="fp-antes">Anteriores' + (antes.pagina > 1 ? " · página " + antes.pagina : "") + "</p>" +
                    (viejas.length ? viejas.map(renglon).join("") : '<p class="fp-vacio">No hay más.</p>');
            }
            if (html) {
                var pie = [];
                if (!antes.lista && reciente.hayAnteriores) pie.push('<button type="button" class="fp-enlace" data-antes="ver">Ver anteriores</button>');
                // 3-dic-2026 (pase 49 S1): páginas que se reemplazan (no se apilan) para que el bloque no crezca sin fin
                if (antes.lista && antes.pagina > 1) pie.push('<button type="button" class="fp-enlace" data-antes="menos">‹ Más recientes</button>');
                if (antes.lista && antes.hayMas) pie.push('<button type="button" class="fp-enlace" data-antes="mas">Más antiguas ›</button>');
                if (antes.lista) pie.push('<button type="button" class="fp-enlace" data-antes="ocultar">Ocultar anteriores</button>');
                if (pie.length) html += '<div class="fp-pie">' + pie.join("") + "</div>";
            }
            $("lista").innerHTML = html;
            // Con botón "Programar descarga" en la página, la tarjeta solo aparece si hay programaciones
            if (document.querySelector("[data-programar]")) {
                caja.querySelector(".fp-tarjeta").hidden = !html;
                caja.querySelector(".fp-boton").hidden = true;          // el botón vive arriba; aquí queda el título
            }
        }

        async function cargarLista() {
            try {
                var r = await api("/api/programadas?modulo=" + modulo + "&vista=recientes");
                if (Array.isArray(r)) reciente = { lista: r.slice(0, 4), dias: 30, hayAnteriores: false };    // servidor de antes
                else reciente = { lista: r.programaciones || [], dias: r.dias || 30, hayAnteriores: !!r.hay_anteriores };
                pintarLista();
            } catch (e) { /* sin sesión o sin permiso: no se muestra */ }
        }

        async function cargarAnteriores(pagina) {
            if (antes.pidiendo) return;
            var esta = antes;                 // si mientras llega la respuesta se oculta, la respuesta ya no se pinta
            esta.pidiendo = true;
            try {
                var r = await api("/api/programadas?modulo=" + modulo + "&vista=anteriores&pagina=" + pagina);
                if (esta !== antes) return;
                antes.lista = r.programaciones || []; antes.pagina = pagina; antes.hayMas = !!r.hay_mas;
                pintarLista();
                var titulo = caja.querySelector(".fp-antes");
                if (titulo && pagina > 1) titulo.scrollIntoView({ block: "nearest" });
            } catch (e) { if (esta === antes) Fiscontable.avisar(e.message); }
            finally { esta.pidiendo = false; }
        }

        $("lista").addEventListener("click", async function (ev) {
            var b = ev.target.closest("button");
            if (!b) return;
            if (b.dataset.ver) { abiertas[b.dataset.ver] = !abiertas[b.dataset.ver]; pintarLista(); cargarLista(); }
            if (b.dataset.antes === "ver") cargarAnteriores(1);
            if (b.dataset.antes === "mas") cargarAnteriores(antes.pagina + 1);
            if (b.dataset.antes === "menos") cargarAnteriores(Math.max(1, antes.pagina - 1));
            if (b.dataset.antes === "ocultar") { antes = { lista: null, pagina: 0, hayMas: false, pidiendo: false }; pintarLista(); }
            if (b.dataset.cancelar) {
                if (!(await Fiscontable.preguntar("¿Cancelar esta programación? Lo que ya salió se queda."))) return;
                try { await api("/api/programadas/" + b.dataset.cancelar + "/cancelar", { method: "POST" }); } catch (e) { Fiscontable.avisar(e.message); }
                cargarLista();
            }
            if (b.dataset.bajar) {
                try {
                    var r = await fetch(API + "/api/programadas/" + b.dataset.bajar + "/descargar", { credentials: "include" });
                    if (!r.ok) throw new Error(await Fiscontable.leerError(r));
                    Fiscontable.guardarArchivo(await r.blob(), "Programada_" + modulo + ".zip");
                } catch (e) { Fiscontable.avisar(e.message); }
            }
        });

        /* ---- ventana de programar */
        /* 4-dic-2026 (pase 49, el dueño: el buscador común por nombre o RFC en toda lista de empresas): la lista se pinta completa y
           assets/js/comun/buscar-empresas.js esconde lo que no coincide (sin acentos, «N de M», solo con más de 8); «Todos» marca
           solo las que se ven y lo marcado que queda oculto sigue marcado */
        var bus = null;
        function seVe(rfc) {
            if (!bus) return true;
            var c = [].filter.call($("clientes").querySelectorAll("input[type=checkbox]"), function (x) { return x.value === rfc; })[0];
            return !!c && !FcBuscarEmpresas.fuera(c);
        }
        function pintarClientes() {
            var filtro = bus ? "" : ($("buscar").value || "").trim().toUpperCase();
            var lista = (clientes || []).filter(function (q) {
                return !filtro || q.rfc.indexOf(filtro) >= 0 || (q.alias || "").toUpperCase().indexOf(filtro) >= 0;
            });
            if (!clientes || !clientes.length) {
                $("clientes").innerHTML = '<p class="ficha__nota" style="padding:10px">No tienes clientes con e.firma guardada. Guárdala en el directorio para poder programar.</p>';
            } else if (!lista.length) {
                $("clientes").innerHTML = '<p class="ficha__nota" style="padding:10px">Ninguna empresa coincide.</p>';
            } else {
                $("clientes").innerHTML = lista.map(function (q) {
                    return '<label class="fp-cliente"><input type="checkbox" value="' + esc(q.rfc) + '"' + (q.marcado ? " checked" : "") + ">" +
                        "<span>" + esc(q.alias || q.rfc) + " <small>" + esc(q.rfc) + "</small></span></label>";
                }).join("");
            }
            if (bus) bus.aplicar();
            contar();
        }
        function contar() {
            var n = (clientes || []).filter(function (q) { return q.marcado; }).length;
            $("cuenta").textContent = n ? n + (n === 1 ? " cliente elegido." : " clientes elegidos.") : "";
            if (bus) bus.aplicar();                      // la de «Todos»: la pinta el buscador común (con rayita si van algunas)
            else $("todos").checked = !!clientes && clientes.length > 0 && n === clientes.length;
        }
        $("clientes").addEventListener("change", function (ev) {
            var q = (clientes || []).find(function (x) { return x.rfc === ev.target.value; });
            if (q) q.marcado = ev.target.checked;
            contar();
        });
        $("todos").addEventListener("change", function () {
            var si = this.checked;
            (clientes || []).forEach(function (q) { if (seVe(q.rfc)) q.marcado = si; });
            pintarClientes();
        });
        if (window.FcBuscarEmpresas) bus = FcBuscarEmpresas.poner($("clientes"), { entrada: $("buscar"), filas: "label.fp-cliente", casillas: "input[type=checkbox]",
            todas: $("todos") });
        else $("buscar").addEventListener("input", pintarClientes);
        $("noche").addEventListener("change", function () { $("noche-texto").textContent = textoNoche(this.value); });

        var origen = null;                        // el botón que abrió la ventana: ahí vuelve el foco al cerrarla
        async function abrir() {
            origen = document.activeElement;
            $("error").hidden = true;
            $("fondo").hidden = false;
            try {
                if (!ventana) ventana = await api("/api/programadas/ventana");
                var yaEsMadrugada = new Date(ventana.inicio) - new Date() < 5 * 60000;
                $("ventana").textContent = (yaEsMadrugada
                    ? "Inicia en unos minutos"
                    : "Empieza " + dia(ventana.inicio) + " a una hora al azar desde las " + ventana.desde + " a. m.") +
                    " y termina a más tardar a las " + ventana.hasta + " a. m., con pausas al azar. Lo que no alcance queda marcado; no pasa a otra noche.";
                if (!clientes) {
                    var todos = await api("/api/clientes");
                    clientes = todos.filter(function (q) { return q.efirma_guardada; }).map(function (q) {
                        return { rfc: q.rfc, alias: q.alias, marcado: false };
                    });
                }
                var noche = $("noche"), siguiente = nocheSiguiente();
                noche.min = siguiente;
                var max = new Date(); max.setDate(max.getDate() + 60);
                noche.max = max.toISOString().slice(0, 10);
                if (!noche.value || noche.value < siguiente) noche.value = siguiente;
                $("noche-texto").textContent = textoNoche(noche.value);
                pintarClientes();
                $("buscar").focus();
            } catch (e) {
                $("error").textContent = e.message; $("error").hidden = false;
            }
        }
        function cerrar() {
            $("fondo").hidden = true;
            // 22-nov-2026 (barrido de botones): el foco se quedaba perdido en la página al cerrar con Esc o ✕
            if (origen && origen !== document.body && origen.isConnected) try { origen.focus({ preventScroll: true }); } catch (e) { /* sin foco */ }
        }

        $("abrir").addEventListener("click", abrir);
        $("cerrar").addEventListener("click", cerrar);
        $("fondo").addEventListener("click", function (ev) { if (ev.target === this) cerrar(); });
        document.addEventListener("keydown", function (ev) { if (ev.key === "Escape" && !$("fondo").hidden) cerrar(); });

        $("enviar").addEventListener("click", async function () {
            var b = this;
            $("error").hidden = true;
            var rfcs = (clientes || []).filter(function (q) { return q.marcado; }).map(function (q) { return q.rfc; });
            try {
                if (!rfcs.length) throw new Error("Elige al menos un cliente.");
                var cuerpo = Object.assign({ modulo: modulo, rfcs: rfcs, noche: $("noche").value || null }, leerOpciones(modulo));
                b.disabled = true; b.textContent = "Programando…";
                var p = await api("/api/programadas", {
                    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo)
                });
                cerrar();
                (clientes || []).forEach(function (q) { q.marcado = false; });
                abiertas[p.id] = (p.conteo && p.conteo.revisar) > 0;        // si hay e.firmas con problema, se ven de una vez
                await cargarLista();
                // 3-dic-2026 (revisión del pase 48 K): con la tarjeta dentro del bloque plegado, lo recién programado no se veía
                var plegado = caja.closest("details");
                if (plegado) plegado.open = true;
            } catch (e) {
                $("error").textContent = e.message; $("error").hidden = false;
            } finally {
                b.disabled = false; b.textContent = "Programar";
            }
        });

        cargarLista();
        setInterval(function () { if (!document.hidden) cargarLista(); }, 60000);
        recargas.push(function (abrirId) {
            if (abrirId) abiertas[abrirId] = true;
            cargarLista();
            var plegado = caja.closest("details");          // 3-dic-2026 (pase 48 K): lo recién programado se ve aunque esté plegado
            if (plegado) plegado.open = true;
            caja.scrollIntoView({ behavior: "smooth", block: "nearest" });
        });
    }

    var recargas = [];
    /* Otra parte de la página (p. ej. la pestaña "Masivo") programó algo: se vuelve a pintar la lista. */
    function refrescar(abrirId) { recargas.forEach(function (f) { f(abrirId); }); }

    window.Fiscontable = window.Fiscontable || {};
    window.Fiscontable.Programar = { montar: montar, refrescar: refrescar, nocheSiguiente: nocheSiguiente, textoNoche: textoNoche };
})();
