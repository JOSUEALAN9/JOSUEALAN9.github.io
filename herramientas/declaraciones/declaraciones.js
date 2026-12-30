/**
 * declaraciones.js — página de Declaraciones (antes vivía dentro del HTML).
 *
 * 24-nov-2026 (Alan, con captura de producción): se pedía la búsqueda de una empresa, se cambiaba de empresa y el panel
 * de avance pasaba a decir el nombre de la NUEVA, y al terminar se recargaba lo guardado de la elegida en ese momento. Y no
 * se podía pedir otra mientras corría («Descargando…»). Ahora cada búsqueda nace amarrada a su empresa (el servidor guarda
 * empresa, años y portales: /api/declaraciones/busquedas), se pueden pedir varias (el servidor las pone en fila: una por
 * persona, una por empresa; dos iguales se unen) y el panel es una lista «En curso / En fila (N) / Terminadas», cada renglón
 * con su empresa, su avance y su «Detener» o «Ver». Al volver a la página (F5) se ve lo que sigue en curso.
 *
 * 3-dic-2026 (pase 48 I, el dueño: «así, como en Descarga masiva»): junto a «Qué buscar», el selector «Contraseña | e.firma»
 * (assets/js/comun/acceso-sat.js); «Buscar y descargar» y los acuses de la DIOT usan lo elegido (antes, los enlaces «Buscar
 * con contraseña…» y «Acuses de la DIOT con contraseña»). Se recuerda por persona (acceso_declaraciones).
 *
 * 3-dic-2026 (pase 48 J; el dueño: «para bajar acuses sí»): «Acuses de la DIOT del año» con las dos entradas: con Contraseña,
 * como antes (/api/declaraciones/diot/ciec, captcha); con e.firma, la e.firma guardada de la empresa
 * (/api/declaraciones/diot/efirma, solo lectura). Presentar la DIOT en ceros no cambia (e.firma, vista previa y PIN).
 *
 * 3-dic-2026 (pase 48 K, el dueño): el módulo se llama «Declaraciones presentadas»; la DIOT en ceros se pasó a Declarar
 * (/herramientas/declarar/) y «…/declaraciones/#diot» lleva allá. «Declaraciones guardadas» filtra por Mes y Documento (el
 * conteo y los ZIP respetan lo filtrado).
 *
 * 3-dic-2026 (pase 48 P, el dueño al probar):
 *   · «Qué traer»: ☑ Nuevo ☑ Anterior ☐ DIOT en una fila (antes «Portales del SAT» y, abajo del botón, la línea «También: Acuses
 *     de la DIOT del año…» con la nota de presentar; presentar vive en Declarar). DIOT apagada de fábrica y se recuerda por
 *     persona, como el selector (la misma preferencia acceso_declaraciones: {diot}). «Buscar y descargar» lanza la búsqueda de
 *     declaraciones y, con DIOT, también los acuses de la DIOT de esos años (otro trabajo: /api/declaraciones/diot/efirma con la
 *     e.firma guardada, o /api/declaraciones/diot/ciec con la contraseña, en la MISMA ventana de la contraseña; el SAT pide un
 *     captcha para cada uno porque la sesión de declaraciones se cierra dentro del robot). Solo consulta.
 *   · Años (opción A): de entrada un solo año; «+ años» agrega «a [año]» (hasta 10) y la ✕ vuelve a uno.
 *   · El resultado dice corto qué trajo cada portal («Nuevo: 3 declaraciones de 2026 · Anterior: nada de 2026») y la DIOT igual.
 */
(function () {
    "use strict";
    // 3-dic-2026 (pase 48 K): la DIOT en ceros ya vive en Declarar; los enlaces de antes (#diot) llevan allá
    function aDeclarar() { if (location.hash === "#diot") { location.replace("/herramientas/declarar/#diot"); return true; } return false; }
    if (aDeclarar()) return;
    window.addEventListener("hashchange", aDeclarar);
    var API = Fiscontable.API;

    var elegido = null;
    var paso = null;

    var fEfirma   = document.getElementById("paso-efirma");
    var fOpciones = document.getElementById("paso-opciones");
    var btnBuscar = document.getElementById("btn-buscar");

    /* ---- Ejercicios: se generan del año en curso hacia atrás, para no
            tener que mantener un valor fijo cada enero.
            24-nov-2026 (a2ses): «Desde año / Hasta año» (hasta 10 años en una sola búsqueda; de fábrica, el año en curso).
            3-dic-2026 (pase 48 P, opción A del dueño): de entrada UN año; «+ años» enseña «a [año]» y la ✕ vuelve a uno. ---- */
    var MAX_ANIOS = 10;
    var HOY = new Date().getFullYear();
    var selDesde = document.getElementById("ejercicio");
    var selHasta = document.getElementById("ejercicio-hasta");
    var varios = false, unoAntes = null;      // unoAntes: el año que había antes de «+ años» (la ✕ regresa a él si sigue dentro)
    (function () {
        [selDesde, selHasta].forEach(function (select) {
            for (var a = HOY; a >= HOY - 10; a--) {
                var o = document.createElement("option");
                o.value = a; o.textContent = a;
                select.appendChild(o);
            }
        });
    })();
    function aniosElegidos() {
        var a = +selDesde.value, b = varios ? +selHasta.value : a;
        return { desde: Math.min(a, b), hasta: Math.max(a, b) };
    }
    function textoAnios(r) { return r.desde === r.hasta ? String(r.desde) : r.desde + "–" + r.hasta; }
    function pintarAnios() {
        ["anios-a", "ejercicio-hasta", "anios-uno"].forEach(function (id) { document.getElementById(id).hidden = !varios; });
        document.getElementById("anios-mas").hidden = varios;
        document.getElementById("et-anios").textContent = varios ? "Años" : "Año";
        selDesde.setAttribute("aria-label", varios ? "Desde año" : "Año");
        var r = aniosElegidos();
        document.getElementById("nota-anios").hidden = r.desde === r.hasta;
    }
    function alCambiarAnios(cual) {
        // Que el rango nunca quede al revés: si «Desde» pasa a «Hasta» (o al revés), el otro lo sigue
        if (varios && cual === "desde" && +selDesde.value > +selHasta.value) selHasta.value = selDesde.value;
        if (varios && cual === "hasta" && +selHasta.value < +selDesde.value) selDesde.value = selHasta.value;
        pintarAnios();
    }
    selDesde.addEventListener("change", function () { alCambiarAnios("desde"); });
    selHasta.addEventListener("change", function () { alCambiarAnios("hasta"); });
    // «+ años»: de un año viejo, hasta el año en curso (a lo más 10); del año en curso, el anterior y este
    document.getElementById("anios-mas").addEventListener("click", function () {
        var a = +selDesde.value;
        unoAntes = a;
        if (a < HOY) { selHasta.value = String(Math.min(HOY, a + MAX_ANIOS - 1)); }
        else { selDesde.value = String(HOY - 1); selHasta.value = String(HOY); }
        varios = true;
        pintarAnios();
        selHasta.focus();
    });
    document.getElementById("anios-uno").addEventListener("click", function () {
        var r = aniosElegidos();
        selDesde.value = String(unoAntes && unoAntes >= r.desde && unoAntes <= r.hasta ? unoAntes : r.desde);
        varios = false; unoAntes = null;
        pintarAnios();
        selDesde.focus();
    });
    pintarAnios();

    // 1-dic-2026 (el dueño, privacidad): si se dio «ver» a la contraseña de la e.firma, vuelve a ocultarse al elegir otra
    // empresa, al limpiar, al elegir o cambiar el .cer o el .key y al mandar la petición (el campo es el mismo para todas)
    function ponerOjo(ver) {
        var c = document.getElementById("password"), b = document.getElementById("ver-password");
        c.type = ver ? "text" : "password";
        b.setAttribute("aria-pressed", String(!!ver));
        b.setAttribute("aria-label", ver ? "Ocultar contraseña" : "Mostrar contraseña");
        b.title = ver ? "Ocultar contraseña" : "Mostrar contraseña";
    }
    ponerOjo(false);
    document.getElementById("ver-password").addEventListener("click", function () { ponerOjo(document.getElementById("password").type === "password"); });
    ["cer", "key"].forEach(function (id) {
        var x = document.getElementById(id);
        if (x) x.addEventListener("change", function () { ponerOjo(false); });
    });

    function alerta(mensaje) {
        var caja = document.getElementById("alerta");
        caja.textContent = mensaje;
        caja.hidden = false;
        caja.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
    function sinAlerta() { document.getElementById("alerta").hidden = true; }

    async function leerError(resp) {
        if (!resp) return "No pudimos conectar con el servidor. Revisa tu conexión e intenta de nuevo.";
        if (resp.status === 401 || resp.status === 403) return "Tu sesión expiró. Recarga la página para entrar otra vez.";
        try {
            var d = await resp.json();
            return d.detail || "El servidor respondió con un error (" + resp.status + ").";
        } catch (e) {
            return "El servidor respondió con un error (" + resp.status + ").";
        }
    }

    /* -------------------------------------------------- pasos */

    var autDecl = null;

    // 3-dic-2026 (pase 48 I): cómo entrar al SAT
    var acceso = window.FcAcceso ? FcAcceso.crear({ clave: "acceso_declaraciones", alCambiar: function () { pintarAcceso(); } }) : null;
    if (acceso) document.getElementById("decl-acceso").replaceWith(acceso.el);
    function conCiec() { return !!(acceso && acceso.valor() === "ciec"); }
    // Con Contraseña no se pide la e.firma. La casilla DIOT (solo consulta) sale con Contraseña, o con e.firma si la empresa la
    // tiene guardada (3-dic-2026, pase 48 J; en pase 48 P pasó de la línea de abajo del botón a «Qué traer»)
    var cajaDiot = document.getElementById("traer-diot-caja"), chkDiot = document.getElementById("traer-diot");
    function hayDiot() { return !!(elegido && (conCiec() || elegido.efirmaGuardada)); }
    function pintarAcceso() {
        if (!elegido) return;
        var ciec = conCiec();
        fEfirma.hidden = ciec || !!elegido.efirmaGuardada;
        cajaDiot.hidden = !hayDiot();
        cajaDiot.title = ciec ? "Acuses de la DIOT de esos años (solo consulta)."
            : "Acuses de la DIOT de esos años, con la e.firma guardada (solo consulta).";
        btnBuscar.title = ciec ? "Con la contraseña del SAT: pide captcha. Solo se buscan y bajan acuses." : "";
    }

    /* 3-dic-2026 (pase 48 P): la casilla DIOT se recuerda por PERSONA en el servidor, como el selector de esta pantalla (la misma
       preferencia: PUT /api/preferencias/acceso_declaraciones {diot}); en este navegador solo de respaldo. De fábrica, apagada. */
    var diotTocada = false;
    function leerLocal(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
    function guardarLocal(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* nada */ } }
    chkDiot.checked = leerLocal("decl:diot") === "1";
    // 30-dic-2026 (pase 53): desde el cierre o una alerta de la DIOT (?traer=diot) llega con la DIOT marcada, sin cambiar lo recordado
    if (new URLSearchParams(location.search).get("traer") === "diot") { chkDiot.checked = true; diotTocada = true; }
    fetch(API + "/api/preferencias/acceso_declaraciones", { credentials: "include" })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (p) { if (p && typeof p.diot === "boolean" && !diotTocada) { chkDiot.checked = p.diot; guardarLocal("decl:diot", p.diot ? "1" : "0"); } })
        .catch(function () { /* queda lo del navegador */ });
    chkDiot.addEventListener("change", function () {
        diotTocada = true;
        guardarLocal("decl:diot", chkDiot.checked ? "1" : "0");
        fetch(API + "/api/preferencias/acceso_declaraciones", { method: "PUT", credentials: "include",
            headers: { "Content-Type": "application/json" }, body: JSON.stringify({ diot: chkDiot.checked }) }).catch(function () { /* queda el respaldo */ });
    });
    // Lo marcado en «Qué traer»: los portales de declaraciones y si va la DIOT (solo si se puede con esta empresa y este acceso)
    function queTraer() {
        var portales = [];
        if (document.getElementById("portal-nuevo").checked) portales.push("nuevo");
        if (document.getElementById("portal-antiguo").checked) portales.push("antiguo");
        return { portales: portales, diot: hayDiot() && chkDiot.checked };
    }
    // Los años de la DIOT: los elegidos, de 2020 en adelante (el servidor la revisa de 2020 a este año)
    var DIOT_DESDE = 2020;
    function aniosDiot(r) { return r.hasta < DIOT_DESDE ? null : { desde: Math.max(r.desde, DIOT_DESDE), hasta: r.hasta }; }

    function alElegir(quien) {
        elegido = quien;
        ponerOjo(false);
        sinAlerta();
        // 3-dic-2026 (pase 48 I): caídas sin error: sin e.firma (ni guardada ni su .cer), Contraseña; sin dar de alta, e.firma.
        // (Si lo recordado en el servidor llega después, el selector se acomoda solo y avisa con alCambiar.)
        if (acceso) acceso.empresa({ rfc: quien.rfc, efirma: !!(quien.efirmaGuardada || quien.cer), alta: !!quien.esCliente });   // (M2) por empresa
        pintarAcceso();
        if (window.FcAutorizacion && !quien.efirmaGuardada) {        // 19-nov-2026: la autorización del titular
            autDecl = autDecl || window.FcAutorizacion.montar("decl-autoriza");
            autDecl.limpiar(); autDecl.rfc(quien.rfc);
        }
        // Si el .cer ya vino del paso "¿Para quién?", aquí no se vuelve a pedir.
        document.getElementById("campo-cer").style.display = quien.cer ? "none" : "";
        // 12 caracteres = persona moral, 13 = persona física.
        document.getElementById("tipo-persona").value = quien.rfc.length === 13 ? "pf" : "pm";
        fOpciones.hidden = false;
        btnBuscar.hidden = false;           // 8-dic-2026: el verde de la cabecera sale cuando hay empresa
        // 24-nov-2026: los resultados ya no se esconden al cambiar de empresa: cada uno dice de qué empresa es y su botón abre
        // lo de ESA empresa
        fOpciones.scrollIntoView({ behavior: "smooth", block: "nearest" });
        // 7-dic-2026 (revisión de Fable, pase 49 D1): con «Cambiar empresa ▾» se pasa de una empresa a otra sin limpiar; mientras
        // llega lo guardado de la nueva, el botón «Guardadas» no puede abrir las de la anterior con el nombre de esta
        almacen = null;
        document.getElementById("btn-guardadas").hidden = true;
        cargarAlmacen(quien.rfc);
    }

    /* -------------------------------------------------- guardadas (almacén) */
    var MESES = ["", "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
    // 3-dic-2026 (pase 48 K): el filtro «Documento» de «Declaraciones guardadas» (valor = tipo_documento del almacén; 21 = el acuse
    // de la DIOT)
    var DOCUMENTOS_FILTRO = [{ valor: "", texto: "Todos" }, { valor: "1", texto: "Detalle" }, { valor: "2", texto: "Pago" },
                             { valor: "3", texto: "Recibo" }, { valor: "21", texto: "Informativa (DIOT)" }];
    var almacen = null;

    async function pedirAlmacen(rfc, ejercicio) {
        var q = "?rfc=" + encodeURIComponent(rfc) + (ejercicio ? "&ejercicio=" + encodeURIComponent(ejercicio) : "");
        var resp = await fetch(API + "/api/declaraciones/almacen" + q, { credentials: "include" });
        if (!resp.ok) throw new Error(await leerError(resp));
        return resp.json();
    }

    /* El almacén no se muestra automáticamente: un botón con cuántas hay y la ventana con la tabla */
    async function cargarAlmacen(rfc) {
        var b = document.getElementById("btn-guardadas");
        try {
            var a = await pedirAlmacen(rfc);
            if (!elegido || elegido.rfc !== rfc) return;
            almacen = a;
            b.hidden = !a.acceso || !a.ejercicios.length;
            document.getElementById("n-guardadas").textContent = a.documentos.length;
            b.title = a.documentos.length + " documento(s) del " + a.ejercicio;
        } catch (e) { b.hidden = true; }
    }

    /* La ventana de guardadas es de UNA empresa: la elegida (botón de arriba) o la de una búsqueda que terminó («Ver»),
       aunque ya se haya cambiado de empresa (24-nov-2026). ejercicio: el año con el que abre, si lo tiene guardado. */
    async function abrirGuardadas(quien, ejercicio) {
        quien = quien && quien.rfc ? quien : elegido;
        if (!quien) return false;
        var rfc = quien.rfc, nombre = quien.alias || rfc;
        var a = elegido && elegido.rfc === rfc && almacen ? almacen : null;
        if (!a) {
            try { a = await pedirAlmacen(rfc); } catch (e) { alerta(e.message || "No se pudo abrir lo guardado de " + nombre + "."); return null; }
        }
        if (!a.acceso || !a.ejercicios.length) return false;
        var anios = a.ejercicios.map(String), valor = ejercicio && anios.indexOf(String(ejercicio)) >= 0 ? String(ejercicio) : a.ejercicio;
        Fiscontable.documentosGuardados({
            titulo: "Declaraciones guardadas",
            subtitulo: (quien.alias ? quien.alias + " · " : "") + rfc + ". Se guardan " + Fiscontable.textoPlazo("declaraciones") + "; si tu suscripción sigue vigente, se quedan. Si se van a eliminar, recibirás un aviso 30 días antes.",
            filtro: { etiqueta: "Ejercicio", valor: valor, opciones: a.ejercicios.map(function (e) { return { valor: e, texto: e }; }) },
            // M-05: un renglón por declaración (mes + número de operación); sus documentos salen como etiquetas.
            // 19-nov-2026 (el dueño): agrupadas por mes (abierto el más reciente) y con el portal del SAT de donde salió.
            columnas: ["Declaración", "Portal", "No. operación", "Guardada"],
            agrupar: true,
            nombreZip: "Declaraciones_" + rfc,
            unidad: ["declaración", "declaraciones"],
            // G-14: los documentos de esa declaración, adjuntos, por el correo de la cuenta
            enviar: function (x) {
                Fiscontable.enviarCorreo({ titulo: "Enviar la declaración de " + (x.grupoTitulo || x.celdas[0] || "") + " · " + nombre,
                                           ruta: "/api/declaraciones/almacen/enviar", datos: { rfc: rfc, ids: x.docs.map(function (a) { return a.id; }) },
                                           enlaces: "/api/declaraciones/enlaces" });
            },
            // 3-dic-2026 (pase 49 S2, el dueño: «¿se puede mandar por correo una selección de varias o solo una por una?»): las
            // marcadas o todas las filtradas, en un correo (con Documento filtrado, solo ese documento de cada una). El servidor
            // las junta en un ZIP; si no cabe (4-dic-2026, pase 49 W), el correo lleva un enlace para bajarlo que vale 7 días.
            enviarVarios: function (filas) {
                var ids = [];
                filas.forEach(function (x) { x.docs.forEach(function (a) { ids.push(a.id); }); });
                Fiscontable.enviarCorreo({ titulo: filas.length === 1 ? "Enviar la declaración de " + (filas[0].grupoTitulo || filas[0].celdas[0] || "") + " · " + nombre
                                                                      : "Enviar " + filas.length + " declaraciones · " + nombre,
                                           ruta: "/api/declaraciones/almacen/enviar", datos: { rfc: rfc, ids: ids },
                                           enlaces: "/api/declaraciones/enlaces" });          // 4-dic-2026 (pase 49 CE): «Cortar enlace»
            },
            cargar: async function (ej) {
                var a = await pedirAlmacen(rfc, ej), grupos = {}, orden = [];
                a.documentos.forEach(function (d) {
                    var k = (d.mes || "") + "|" + (d.num_operacion || ("sin-" + (d.tipo_declaracion || "") + d.id));
                    if (!grupos[k]) { grupos[k] = { mes: d.mes, tipo: d.tipo_declaracion || "", op: d.num_operacion || "", portal: d.portal || "", guardada: "", docs: [] }; orden.push(k); }
                    var g = grupos[k], mes = MESES[+d.mes] || d.mes || "";
                    if (!g.tipo && d.tipo_declaracion) g.tipo = d.tipo_declaracion;
                    if (!g.portal && d.portal) g.portal = d.portal;
                    if ((d.descargado_en || "") > g.guardada) g.guardada = d.descargado_en || "";
                    g.docs.push({ id: d.id, etiqueta: d.documento || "Documento", nombre: d.nombre, url: API + "/api/declaraciones/almacen/archivo?id=" + d.id,
                                  titulo: d.documento + " · " + mes + " " + a.ejercicio + " · " + rfc, _o: +d.tipo_documento || 9, tipo: +d.tipo_documento || 0 });
                });
                var filas = orden.map(function (k) {
                    var g = grupos[k];
                    g.docs.sort(function (x, y) { return x._o - y._o; });
                    var portal = g.portal === "antiguo" ? { texto: "Anterior", pastilla: "antiguo", etiqueta: "Portal" } : g.portal === "nuevo" ? { texto: "Nuevo", pastilla: "nuevo", etiqueta: "Portal" } :
                        g.portal === "diot" ? { texto: "DIOT", pastilla: "diot", etiqueta: "Portal" } : "—";      // 23-nov-2026: la DIOT presentada desde aquí
                    return { id: "d" + g.docs[0].id, mes: +g.mes || 0, docs: g.docs, guardada: g.guardada,
                             grupo: "m" + (g.mes || "SD"), grupoTitulo: (MESES[+g.mes] || (g.mes ? "Mes " + g.mes : "Sin mes")) + " " + a.ejercicio,
                             celdas: [g.portal === "diot" ? "DIOT · " + (g.tipo || "Normal") : (g.tipo || "Declaración"), portal, g.op, g.guardada.slice(0, 10)] };
                });
                // El mes más reciente primero; dentro del mes, la guardada al último arriba
                filas.sort(function (x, y) { return (y.mes - x.mes) || (y.guardada > x.guardada ? 1 : y.guardada < x.guardada ? -1 : 0); });
                // 3-dic-2026 (pase 48 K): el conteo de arriba es de lo que se ve con los filtros de Mes y Documento
                return { documentos: filas, nota: function (vistas) {
                    var n = vistas.reduce(function (t, f) { return t + f.docs.length; }, 0);
                    return vistas.length + " declaración(es) · " + n + " documento(s) del " + a.ejercicio + ".";
                } };
            },
            // 3-dic-2026 (pase 48 K, el dueño): además del ejercicio y «Buscar…», Mes (solo los que hay) y Documento. Con Documento,
            // cada declaración enseña solo ese documento y la que no lo tiene no sale; los ZIP llevan solo lo filtrado (también el
            // servidor filtra con mes y documento)
            filtros: [
                { clave: "mes", etiqueta: "Mes", opciones: function (filas) {
                    var hay = {};
                    filas.forEach(function (f) { if (f.mes >= 1 && f.mes <= 12) hay[f.mes] = 1; });
                    return [{ valor: "", texto: "Todos" }].concat(Object.keys(hay).map(Number).sort(function (x, y) { return x - y; })
                        .map(function (m) { return { valor: String(m), texto: MESES[m] }; }));
                } },
                { clave: "doc", etiqueta: "Documento", opciones: DOCUMENTOS_FILTRO }
            ],
            aplicar: function (filas, v) {
                var mes = +(v.mes || 0), tipo = +(v.doc || 0);
                return filas.filter(function (f) { return !mes || f.mes === mes; }).map(function (f) {
                    if (!tipo) return f;
                    var docs = f.docs.filter(function (x) { return x.tipo === tipo; });
                    return docs.length ? Object.assign({}, f, { docs: docs }) : null;
                }).filter(Boolean);
            },
            zip: function (ids, ej, v) {
                return API + "/api/declaraciones/almacen/zip?rfc=" + encodeURIComponent(rfc) + "&ejercicio=" + encodeURIComponent(ej) + "&ids=" + ids.join(",") +
                    (v && v.mes ? "&mes=" + encodeURIComponent(v.mes) : "") + (v && v.doc ? "&documento=" + encodeURIComponent(v.doc) : "");
            }
        });
        return true;
    }
    document.getElementById("btn-guardadas").addEventListener("click", function () { abrirGuardadas(elegido); });
    window.addEventListener("fiscontable:declaraciones-guardadas", function () { if (elegido) cargarAlmacen(elegido.rfc); });      // terminó «Traer de varias empresas»

    function alLimpiar() {
        elegido = null;
        sinAlerta();                 // 7-dic-2026 (revisión de Fable): el aviso de una empresa no se queda al quitarla
        ponerOjo(false);
        almacen = null;
        document.getElementById("btn-guardadas").hidden = true;
        fEfirma.hidden = true;
        fOpciones.hidden = true;
        btnBuscar.hidden = true;            // 8-dic-2026: sin empresa no hay nada que buscar
        cajaDiot.hidden = true;
    }

    /* ------------------------------------------------ arranque */

    async function buscar() {
        sinAlerta();
        if (!elegido) { alerta("Primero indica de quién es el trabajo."); return; }
        // 3-dic-2026 (pase 48 P): «Qué traer» (Nuevo, Anterior y DIOT); solo la DIOT también se puede
        var traer = queTraer();
        if (!traer.portales.length && !traer.diot) { alerta("Marca qué traer."); return; }
        var anios = aniosElegidos();
        if (anios.hasta - anios.desde + 1 > MAX_ANIOS) { alerta("Elige hasta " + MAX_ANIOS + " años por búsqueda."); return; }
        if (traer.diot && !aniosDiot(anios)) {                     // años antes de 2020: la DIOT no va (se dice en su aviso)
            pintarResultadoDiot({ rfc: elegido.rfc, alias: elegido.alias || "" }, anios, { estado: "error", mensaje_error: SIN_DIOT_ANTES });
            traer.diot = false;
            if (!traer.portales.length) return;
        }
        if (acceso) acceso.usado();                                // 3-dic-2026 (pase 48 M2): esa empresa lo recuerda
        if (conCiec()) { buscarCiec(null, null, traer); return; } // 3-dic-2026 (pase 48 I): con lo elegido en el selector
        // 24-nov-2026: la búsqueda se amarra AQUÍ a su empresa (y a sus años y portales); cambiar de empresa después ya no la toca
        var quien = { rfc: elegido.rfc, alias: elegido.alias || "" }, efirmaGuardada = !!elegido.efirmaGuardada;

        /* 24-nov-2026: el botón ya no se queda «Descargando…» hasta que termine: se apaga solo mientras se manda la petición y
           después se puede pedir otra (otra empresa u otros años). El servidor la pone en fila, y si es igual a una que ya va
           (doble clic, u otra persona del despacho), la une a esa: no se lanzan dos robots al SAT por lo mismo. */
        btnBuscar.disabled = true;
        btnBuscar.textContent = "Pidiendo…";
        ponerOjo(false);
        try {
            var avisos = [];
            if (traer.portales.length) {
                var a = await pedirDeclaraciones(quien, efirmaGuardada, traer.portales, anios);
                if (a === null) return;                            // no salió: la DIOT tampoco se pide
                if (a) avisos.push(a);
            }
            if (traer.diot && efirmaGuardada) {                    // con e.firma, la DIOT solo con la guardada (pase 48 J)
                var d = await diotEfirma(quien, anios);
                if (d) avisos.push(d);
            }
            if (avisos.length) avisoBreve(avisos.join(" "));
        } finally {
            btnBuscar.disabled = false;
            btnBuscar.textContent = "Buscar y descargar";
        }
    }

    // La búsqueda de declaraciones con la e.firma (guardada o la que se subió). Regresa el aviso del servidor, o null si no salió.
    async function pedirDeclaraciones(quien, efirmaGuardada, portales, anios) {
        var cuerpo = new FormData();
        cuerpo.append("tipo_persona", document.getElementById("tipo-persona").value);
        cuerpo.append("ejercicio", String(anios.desde));
        if (anios.hasta !== anios.desde) cuerpo.append("ejercicio_hasta", String(anios.hasta));
        cuerpo.append("portales", portales.join(","));
        cuerpo.append("tipos_documento", "detalle,pago,recibo");
        cuerpo.append("forzar", document.getElementById("forzar").checked ? "1" : "");

        var ruta;
        if (efirmaGuardada) {
            ruta = "/api/clientes/" + encodeURIComponent(quien.rfc) + "/descargar-declaraciones";
        } else {
            var cer = elegido.cer || document.getElementById("cer").files[0];
            var key = document.getElementById("key").files[0];
            var pwd = document.getElementById("password").value;
            if (!cer || !key || !pwd) {
                alerta("Faltan el .cer, el .key o la contraseña de la e.firma.");
                return null;
            }
            if (autDecl && !autDecl.exigir()) {
                alerta("Marca la casilla de la autorización del titular para usar su e.firma.");
                return null;
            }
            cuerpo.append("autorizo", autDecl ? autDecl.valor() : "false");
            ruta = "/api/declaraciones/iniciar";
            cuerpo.append("rfc", quien.rfc);
            cuerpo.append("password", pwd);
            cuerpo.append("cer", cer);
            cuerpo.append("key", key);
        }
        try {
            var resp = await fetch(API + ruta, { method: "POST", credentials: "include", body: cuerpo });
            if (!resp.ok) { alerta(await leerError(resp)); return null; }
            var datos = await resp.json();
            Fiscontable.refrescarDescargas();
            seguir(datos.job_id, { job_id: datos.job_id, rfc: quien.rfc, alias: quien.alias, anios: textoAnios(anios),
                                   estado: datos.en_fila ? "en_fila" : "corriendo", progreso: datos.en_fila ? "En fila." : "Iniciando",
                                   propia: !datos.unido, puede_detener: !datos.unido, unido: !!datos.unido });
            return datos.aviso || "";
        } catch (e) {
            alerta(await leerError(null));
            return null;
        }
    }

    /* -------------------------------------------------- 2-dic-2026 (pase 48 D): con la contraseña del SAT (CIEC) */
    async function ciecGuardada(rfc) {
        try {
            var r = await fetch(API + "/api/clientes/" + encodeURIComponent(rfc) + "/efirma-estado", { credentials: "include" });
            return r.ok ? !!(await r.json()).ciec_guardada : false;
        } catch (e) { return false; }
    }

    /* traer (3-dic-2026, pase 48 P): lo de «Qué traer»; sin él (el respaldo cuando falló la e.firma), los portales marcados y sin la
       DIOT. Con la DIOT, en la MISMA ventana de la contraseña se piden los dos trabajos; el SAT pide un captcha para cada uno (la
       ventana del captcha los enseña uno tras otro: van en la fila de la contraseña de la persona). */
    async function buscarCiec(quien, info, traer) {
        sinAlerta();
        quien = quien || (elegido ? { rfc: elegido.rfc, alias: elegido.alias || "" } : null);
        if (!quien || !window.FcConContrasena) { alerta("Primero indica de quién es el trabajo."); return; }
        traer = traer || { portales: queTraer().portales, diot: false };
        if (!traer.portales.length && !traer.diot) { alerta("Marca qué traer."); return; }
        var anios = aniosElegidos();
        if (anios.hasta - anios.desde + 1 > MAX_ANIOS) { alerta("Elige hasta " + MAX_ANIOS + " años por búsqueda."); return; }
        var guardada = info ? !!info.ciec_guardada : await ciecGuardada(quien.rfc);
        var textoA = textoAnios(anios), conDecl = traer.portales.length > 0;
        FcConContrasena.abrir({
            rfc: quien.rfc, nombre: quien.alias || quien.rfc, guardada: guardada,
            que: conDecl ? "Declaraciones " + textoA + (traer.diot ? " y DIOT" : "") : "Acuses de la DIOT " + textoA,
            nota: conDecl && traer.diot ? "El SAT pide un captcha. Solo se buscan y bajan acuses."
                : conDecl ? "El SAT pide un captcha. Se buscan y bajan los acuses; no se presenta nada."
                : "El SAT pide un captcha. Solo se consulta y se bajan los acuses que falten; no se presenta nada.",
            enviar: async function (ciec) {
                var jobs = [], avisos = [];
                if (conDecl) {
                    var d = await FcConContrasena.pedir("/api/declaraciones/ciec", { rfc: quien.rfc, ejercicio: String(anios.desde),
                        ejercicio_hasta: anios.hasta !== anios.desde ? String(anios.hasta) : "", portales: traer.portales,
                        forzar: document.getElementById("forzar").checked, ciec: ciec });
                    seguir(d.job_id, { job_id: d.job_id, rfc: quien.rfc, alias: quien.alias, anios: textoA, estado: "corriendo",
                                       progreso: d.en_fila ? "En fila." : "Abriendo el SAT…", propia: true, puede_detener: true });
                    jobs.push(d.job_id);
                    if (d.aviso) avisos.push(d.aviso);
                }
                if (traer.diot) {
                    var ad = aniosDiot(anios);
                    if (!ad) pintarResultadoDiot(quien, anios, { estado: "error", mensaje_error: SIN_DIOT_ANTES });
                    else {
                        try {
                            var x = await FcConContrasena.pedir("/api/declaraciones/diot/ciec", { rfc: quien.rfc, ejercicio: ad.desde,
                                ejercicio_hasta: ad.hasta !== ad.desde ? ad.hasta : null, acuses: true, ciec: ciec });
                            jobs.push(x.job_id);
                            seguirDiot(x.job_id, quien, ad, "No se pudo consultar la DIOT con la contraseña.");
                            avisos.push(conDecl ? "Después, la DIOT " + textoAnios(ad) + "."
                                : "Acuses de la DIOT " + textoAnios(ad) + " de " + (quien.alias || quien.rfc) + ": escribe el captcha cuando aparezca.");
                        } catch (e) {
                            if (!jobs.length) throw e;                 // solo la DIOT: el error se queda en la ventana
                            // 7-dic-2026 (revisión de Fable del pase 48): con el nombre de la empresa; el captcha tarda y, si la
                            // persona ya cambió de empresa, el aviso en rojo quedaba sobre la otra sin decir de quién era
                            alerta("La DIOT de " + (quien.alias || quien.rfc) + " no salió: " + ((e && e.message) || "intenta de nuevo."));
                        }
                    }
                }
                if (avisos.length) avisoBreve(avisos.join(" "));
                Fiscontable.refrescarDescargas();
                return jobs;
            }
        });
    }

    /* Los acuses de la DIOT de los años elegidos (los de «Impresión de acuse» que falten): SOLO consulta. Presentar la DIOT vive en
       Declarar (e.firma, vista previa y PIN). 3-dic-2026 (pase 48 P): los pide «Buscar y descargar» con la casilla DIOT; al
       terminar, su aviso en la lista de resultados («DIOT: nada de 2026»). */
    var SIN_DIOT_ANTES = "La DIOT se consulta de 2020 en adelante.";
    function seguirDiot(jobId, quien, anios, fallo) {
        var dicho = "";
        var reloj = setInterval(async function () {
            try {
                var r = await fetch(API + "/api/trabajos/" + encodeURIComponent(jobId), { credentials: "include" });
                var t = r.ok ? await r.json() : { estado: "error", mensaje_error: await leerError(r) };
                if (t.estado === "procesando") {
                    // 2-dic-2026 (pase 48 H): en fila detrás de otro trámite con contraseña de la misma persona
                    if (/^En fila/.test(t.progreso || "") && dicho !== t.progreso) { dicho = t.progreso; avisoBreve(t.progreso); }
                    return;
                }
                clearInterval(reloj);
                if (t.estado === "completado" && elegido && elegido.rfc === quien.rfc) cargarAlmacen(quien.rfc);
                if (t.estado !== "cancelado") pintarResultadoDiot(quien, anios, t, fallo);
                Fiscontable.refrescarDescargas();
            } catch (e) { clearInterval(reloj); }
        }, 3000);
    }

    // 3-dic-2026 (pase 48 J): con la e.firma guardada de la empresa (sin captcha); solo lectura, en el servidor. (pase 48 P) Con los
    // años elegidos (de 2020 en adelante). Regresa el aviso para la línea de abajo del botón.
    async function diotEfirma(quien, anios) {
        var ad = aniosDiot(anios);
        if (!ad) { pintarResultadoDiot(quien, anios, { estado: "error", mensaje_error: SIN_DIOT_ANTES }); return ""; }
        try {
            var resp = await fetch(API + "/api/declaraciones/diot/efirma", { method: "POST", credentials: "include",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ rfc: quien.rfc, ejercicio: ad.desde, ejercicio_hasta: ad.hasta !== ad.desde ? ad.hasta : null }) });
            if (!resp.ok) { alerta("La DIOT de " + (quien.alias || quien.rfc) + " no salió: " + (await leerError(resp))); return ""; }
            var d = await resp.json();
            Fiscontable.refrescarDescargas();
            seguirDiot(d.job_id, quien, ad, "No se pudieron bajar los acuses de la DIOT con la e.firma.");
            return d.aviso || "Bajando los acuses de la DIOT con la e.firma.";
        } catch (e) {
            alerta(await leerError(null));
            return "";
        }
    }

    // Una línea que dice qué pasó con lo que se acaba de pedir (y se va sola); los errores siguen en la alerta de arriba
    var relojAviso = null;
    function avisoBreve(texto) {
        var caja = document.getElementById("aviso-fila");
        if (!caja) {
            caja = document.createElement("p");
            caja.id = "aviso-fila"; caja.className = "ficha__nota"; caja.setAttribute("role", "status");
            caja.style.cssText = "margin:0 0 12px;overflow-wrap:anywhere";
            // 8-dic-2026 (revisión de Fable): el botón ya está en la cabecera; el aviso sale justo debajo de ella, junto a lo que se
            // pulsó (al final de «Qué buscar» quedaba fuera de la vista en el celular)
            document.getElementById("alerta").insertAdjacentElement("beforebegin", caja);
        }
        caja.textContent = texto;
        caja.hidden = false;
        caja.scrollIntoView({ behavior: "smooth", block: "nearest" });
        clearTimeout(relojAviso);
        relojAviso = setTimeout(function () { caja.hidden = true; }, 9000);
    }

    /* ------------------------------------------------ la fila: el panel con todas las búsquedas (24-nov-2026)
       busquedas[job_id] = lo último que dijo el servidor de esa búsqueda (empresa, años, estado, avance). El título y cada
       renglón salen de ahí, nunca de la empresa elegida en pantalla. Un solo temporizador para todas. */
    var ACTIVAS = { corriendo: 1, deteniendo: 1, en_fila: 1 };
    var MAX_TERMINADAS = 6;
    var busquedas = {}, orden = [], sondeo = null, ocupado = false;

    function nombreDe(b) { return (b.alias || b.rfc) + " · " + (b.anios || ""); }

    var panel = Fiscontable.panelTrabajo({ alAccion: function (fila, boton) { accionFila(fila, boton); } });

    function filaDe(b) {
        var f = { titulo: nombreDe(b), b: b, clase: "", texto: "" };
        if (b.estado === "corriendo") { f.clase = "va"; f.texto = b.progreso || "Buscando…"; }
        else if (b.estado === "deteniendo") { f.clase = "va"; f.texto = "Deteniendo: termina el paso en que va con el SAT; después sigue la fila."; }
        else if (b.estado === "en_fila") { f.clase = "fila"; f.texto = Fiscontable.enFila(b.progreso) || "En fila."; }   // 25-nov-2026: ámbar, como «esperando»
        else if (b.estado === "completado") { f.clase = /fallaron/i.test(b.progreso || "") ? "mal" : "ok"; f.texto = b.progreso || "Terminó."; }
        else if (b.estado === "cancelado") { f.clase = "mal"; f.texto = "Detenida."; }
        else { f.clase = "mal"; f.texto = b.mensaje_error || "No se pudo completar."; }
        if (ACTIVAS[b.estado] && b.unido) f.texto = "Te uniste a esta búsqueda: la pidió otra persona del despacho. " + f.texto;
        if (ACTIVAS[b.estado] && b.puede_detener) {
            f.boton = "Detener";
            f.botonTitulo = b.estado === "en_fila" ? "Quitarla de la fila (no se toca el SAT)" : "Detenerla (termina el paso en que va con el SAT)";
        } else if (b.estado === "completado") {
            f.boton = "Ver"; f.botonTitulo = "Ver lo que se bajó de " + (b.alias || b.rfc);
        }
        return f;
    }

    function pintarPanel() {
        var lista = orden.map(function (id) { return busquedas[id]; }).filter(Boolean);
        if (!lista.length) { panel.cerrar(); return; }
        var curso = lista.filter(function (b) { return b.estado === "corriendo" || b.estado === "deteniendo"; });
        var fila = lista.filter(function (b) { return b.estado === "en_fila"; });
        var fin = lista.filter(function (b) { return !ACTIVAS[b.estado]; });
        var filas = [];
        if (curso.length) { filas.push({ seccion: "En curso" }); curso.forEach(function (b) { filas.push(filaDe(b)); }); }
        if (fila.length) { filas.push({ seccion: "En fila (" + fila.length + ")" }); fila.forEach(function (b) { filas.push(filaDe(b)); }); }
        if (fin.length) { filas.push({ seccion: "Terminadas" }); fin.forEach(function (b) { filas.push(filaDe(b)); }); }
        var corre = curso.length + fila.length > 0;
        var estado = corre ? [curso.length ? curso.length + " en curso" : "", fila.length ? fila.length + " en fila" : ""].filter(Boolean).join(" · ")
            : (fin.length === 1 ? (fin[0].estado === "completado" ? "Terminó" : fin[0].estado === "cancelado" ? "Detenida" : "Se detuvo con error") : "Terminaron");
        panel.pintar({ titulo: "Declaraciones presentadas", corre: corre, estado: estado, filas: filas });
    }

    // Lo que llega del servidor (o lo que se acaba de pedir, mientras contesta): se guarda, se ordena y se pinta
    function recibir(lista) {
        lista.forEach(function (b) {
            if (!b || !b.job_id) return;
            var antes = busquedas[b.job_id], ahora = antes ? Object.assign({}, antes, b) : b;
            busquedas[b.job_id] = ahora;
            if (antes && ACTIVAS[antes.estado] && !ACTIVAS[ahora.estado]) alTerminar(ahora);
        });
        var todas = Object.keys(busquedas).map(function (id) { return busquedas[id]; });
        var rango = { corriendo: 0, deteniendo: 0, en_fila: 1 };
        var activas = todas.filter(function (b) { return ACTIVAS[b.estado]; })
            .sort(function (x, y) { return (rango[x.estado] - rango[y.estado]) || String(x.creado_en || "~").localeCompare(String(y.creado_en || "~")); });
        var fin = todas.filter(function (b) { return !ACTIVAS[b.estado]; })
            .sort(function (x, y) { return String(y._termino || y.actualizado_en || "").localeCompare(String(x._termino || x.actualizado_en || "")); });
        fin.slice(MAX_TERMINADAS).forEach(function (b) { delete busquedas[b.job_id]; });     // solo las últimas terminadas
        orden = activas.concat(fin.slice(0, MAX_TERMINADAS)).map(function (b) { return b.job_id; });
        pintarPanel();
        var hay = activas.length > 0;
        if (hay && !sondeo) sondeo = setInterval(sondear, 2500);
        if (!hay && sondeo) { clearInterval(sondeo); sondeo = null; }
    }

    function seguir(jobId, inicial) {
        if (!jobId) return;
        recibir([busquedas[jobId] ? { job_id: jobId } : inicial]);
        sondear();
    }

    async function sondear() {
        if (ocupado) return;                    // la vuelta anterior no ha terminado: no se encima
        ocupado = true;
        try {
            var pedidas = Object.keys(busquedas), ids = pedidas.join(",");
            var resp = await fetch(API + "/api/declaraciones/busquedas" + (ids ? "?ids=" + encodeURIComponent(ids) : ""), { credentials: "include" });
            if (!resp.ok) return;               // 423 (pantalla bloqueada) o un tropiezo: se pregunta en la siguiente vuelta
            var d = await resp.json();
            var lista = d.busquedas || [], llegaron = {};
            lista.forEach(function (b) { if (b && b.job_id) llegaron[b.job_id] = 1; });
            // Revisión de Fable (24-nov-2026): una búsqueda que la pantalla seguía y el servidor ya no devuelve (se quitó de Mis
            // descargas, cambiaste de espacio, o el titular te quitó esa empresa) se cierra aquí. Antes se quedaba «en curso»
            // para siempre y la pantalla seguía preguntando cada 2.5 s.
            pedidas.forEach(function (id) {
                var b = busquedas[id];
                if (b && ACTIVAS[b.estado] && !llegaron[id]) lista.push({ job_id: id, estado: "error", puede_detener: false, mensaje_error: "Ya no está en curso. Revísala en Mis descargas." });
            });
            recibir(lista);
        } catch (e) {
            // Un tropiezo de red no mata el seguimiento: se reintenta.
        } finally {
            ocupado = false;
        }
    }

    async function accionFila(f, boton) {
        var b = f.b || {};
        if (f.boton === "Detener") {
            if (b.estado === "corriendo" && !(await Fiscontable.preguntar("¿Detener la búsqueda de " + nombreDe(b) + "? Termina el paso en que va con el SAT; lo que ya bajó se queda guardado."))) return;
            boton.disabled = true;
            try {
                var r = await fetch(API + "/api/trabajos/" + encodeURIComponent(b.job_id) + "/cancelar", { method: "POST", credentials: "include" });
                if (!r.ok && r.status !== 400) alerta(await leerError(r));
            } catch (e) { /* el sondeo va a reflejar el estado real */ }
            sondear();
        } else if (f.boton === "Ver") {
            verResultado(b, boton);
        }
    }

    // Lo que bajó ESA búsqueda: lo guardado de su empresa (en su año); si no hay acceso al almacén, el ZIP de la búsqueda
    async function verResultado(b, boton) {
        if (b.en_pc && b.en_pc.rutas && b.en_pc.rutas.length) { bajar(b, boton, "Ver"); return; }
        // false = esa empresa no tiene almacén para esta cuenta (o está vacío): el ZIP que dejó la búsqueda; null = ya se avisó el error
        if ((await abrirGuardadas({ rfc: b.rfc, alias: b.alias }, b.hasta || b.desde || String(b.anios || "").slice(-4))) === false) bajar(b, boton, boton.textContent);
    }

    function alTerminar(b) {
        b._termino = new Date().toISOString();
        Fiscontable.refrescarDescargas();
        if (elegido && elegido.rfc === b.rfc) cargarAlmacen(b.rfc);          // el botón de guardadas de ESA empresa, si es la elegida
        pintarResultado(b);
    }

    /* Un aviso por búsqueda que termina, arriba del botón, con su empresa en el texto y su botón (las demás no se tocan) */
    function pintarResultado(b) {
        var lista = document.getElementById("resultado");
        lista.hidden = false;
        var bien = b.estado === "completado" && !/fallaron/i.test(b.progreso || "");
        var caja = document.createElement("div");
        caja.className = "fc-resultado fc-resultado--" + (bien ? "bien" : "mal");
        caja.dataset.job = b.job_id;
        var texto = b.estado === "completado" ? "Terminó la búsqueda de " + nombreDe(b) + ". " + (b.progreso || "")
            : b.estado === "cancelado" ? "Se detuvo la búsqueda de " + nombreDe(b) + "."
            : "No terminó la búsqueda de " + nombreDe(b) + ": " + (b.mensaje_error || "no se pudo completar.");
        var t = document.createElement("span");
        t.textContent = texto;
        // 3-dic-2026 (pase 48 P; el dueño: «el anterior me deja pero no me trae nada»): qué trajo cada portal, corto
        if (b.por_portal && b.por_portal.length && b.estado !== "cancelado") {
            t.appendChild(document.createElement("br"));
            var pp = document.createElement("b");
            pp.className = "decl-por-portal";
            pp.textContent = b.por_portal.join(" · ");
            t.appendChild(pp);
        }
        caja.appendChild(t);
        if (b.estado === "completado") {
            var v = document.createElement("button");
            v.type = "button"; v.textContent = "Ver las de " + (b.alias || b.rfc);
            v.addEventListener("click", function () { verResultado(b, v); });
            caja.appendChild(v);
        }
        if (!bien && b.estado !== "cancelado" && window.FcConContrasena) {
            // 2-dic-2026 (pase 48 D): si fue la e.firma (no está, vencida, revocada o el SAT la rechazó), se ofrece la contraseña
            var resp = document.createElement("div");
            resp.className = "fc-ciec-respaldo"; resp.hidden = true;
            // 3-dic-2026 (pase 48 I): «Usar contraseña» cambia el selector a Contraseña (si es la empresa elegida) y abre la ventana
            FcConContrasena.respaldo(resp, { rfc: b.rfc, tramite: "declaraciones", texto: b.mensaje_error || b.progreso || "",
                abrir: function (info) {
                    if (acceso && elegido && elegido.rfc === b.rfc) acceso.poner("ciec");
                    buscarCiec({ rfc: b.rfc, alias: b.alias || "" }, info);
                } });
            caja.appendChild(resp);
        }
        var x = document.createElement("button");
        x.type = "button"; x.textContent = "×"; x.setAttribute("aria-label", "Cerrar aviso"); x.style.textDecoration = "none";
        x.addEventListener("click", function () { caja.remove(); if (!lista.children.length) lista.hidden = true; });
        caja.appendChild(x);
        if (b.estado === "completado" && b.en_pc && b.en_pc.rutas && b.en_pc.rutas.length) {
            caja.appendChild(Fiscontable.cajaEnPc(b.en_pc, function (bt) { bajar(b, bt, "Descargar aquí"); }));
        }
        lista.insertBefore(caja, lista.firstChild);
        while (lista.children.length > 4) lista.removeChild(lista.lastChild);
    }

    /* 3-dic-2026 (pase 48 P): el aviso de los acuses de la DIOT en la misma lista, corto: «Beta · DIOT: 2 de 2026 en el SAT, 1 acuse(s)
       nuevo(s)» o «Beta · DIOT: nada de 2026» (el servidor junta los años: diot_acuses.resumen_diot) */
    function pintarResultadoDiot(quien, anios, t, fallo) {
        var lista = document.getElementById("resultado");
        lista.hidden = false;
        var bien = t.estado === "completado";
        var caja = document.createElement("div");
        caja.className = "fc-resultado fc-resultado--" + (bien ? "bien" : "mal");
        caja.dataset.diot = "1";
        var resto = String((bien ? t.progreso : t.mensaje_error) || "").replace(/^Con (e\.firma|contraseña) \(solo consulta\)\.\s*/, "");
        var x = document.createElement("span");
        x.textContent = (quien.alias || quien.rfc) + " · " + (bien ? (resto || "DIOT " + textoAnios(anios) + ": listo.")
            : "DIOT " + textoAnios(anios) + ": " + (resto || fallo || "no se pudo."));
        caja.appendChild(x);
        if (bien && /\d+ de \d{4} en el SAT/.test(resto)) {                    // hay DIOT en el SAT: a «Declaraciones guardadas» de su año
            var v = document.createElement("button");
            v.type = "button"; v.textContent = "Ver las de " + (quien.alias || quien.rfc);
            v.addEventListener("click", function () { abrirGuardadas(quien, anios.hasta); });
            caja.appendChild(v);
        }
        var c = document.createElement("button");
        c.type = "button"; c.textContent = "×"; c.setAttribute("aria-label", "Cerrar aviso"); c.style.textDecoration = "none";
        c.addEventListener("click", function () { caja.remove(); if (!lista.children.length) lista.hidden = true; });
        caja.appendChild(c);
        lista.insertBefore(caja, lista.firstChild);
        while (lista.children.length > 4) lista.removeChild(lista.lastChild);
    }

    async function bajar(b, boton, texto) {
        var antes = texto || boton.textContent;
        boton.disabled = true;
        boton.textContent = "Descargando…";
        try {
            var resp = await fetch(API + "/api/trabajos/" + encodeURIComponent(b.job_id) + "/descargar", { credentials: "include" });
            if (!resp.ok) { alerta(await leerError(resp)); return; }
            Fiscontable.guardarArchivo(await resp.blob(), b.nombre_descarga || (b.rfc + "_declaraciones.zip"));
        } catch (e) {
            alerta("El archivo se generó, pero no se pudo descargar. Búscalo en Mis descargas.");
        } finally {
            boton.disabled = false;
            boton.textContent = antes;
        }
    }

    btnBuscar.addEventListener("click", buscar);

    // Sin temporizadores huérfanos al salir de la página.
    window.addEventListener("pagehide", function () { clearInterval(sondeo); sondeo = null; });
    // Al volver de la caché del navegador (Atrás) o de otra pestaña, se pregunta de una vez
    document.addEventListener("visibilitychange", function () { if (!document.hidden && orden.length) sondear(); });

    /* --------------------------------------------- inicio real */
    (async function () {
        // Se verifica el permiso ANTES de mostrar nada. Antes este módulo
        // dejaba llenar todo el formulario para que el backend lo
        // rechazara al final.
        if (!(await Fiscontable.exigirModulo("declaraciones"))) return;
        paso = PasoCliente.montar({
            contenedor: "paso-cliente",
            enlace: "pc-enlace",            // 4-dic-2026 (pase 49 D1): «Cambiar empresa ▾» en la fila del título
            alElegir: alElegir,
            alLimpiar: alLimpiar
        });
        sondear();          // 24-nov-2026: al volver a la página (F5), lo que sigue en curso o en fila, cada una con su empresa
    })();
})();
