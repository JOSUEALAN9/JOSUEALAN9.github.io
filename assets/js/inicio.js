/*
 * inicio.js — Inicio como tablero (M-01).
 *
 *  · Mis empresas: una fila por empresa con lo que hay que atender (opinión 32-D, constancia, buzón, cancelaciones
 *    por responder, listas del SAT, XML del mes). Favoritas arriba; clic en la fila = trabajar con esa empresa.
 *  · Empresa activa: ingresos y gastos del mes y del año (de sus XML), IVA estimado, opinión, constancia, próximos
 *    vencimientos y sus últimos avisos.
 *  · e.firma y sellos (23-nov-2026): su tarjeta en las dos vistas, con el enlace al módulo Vencimientos.
 * Los accesos a los módulos están en la barra lateral y en Ctrl+K.
 */
(function () {
    "use strict";
    var API = Fiscontable.API, esc = Fiscontable.escapar;
    var $ = function (id) { return document.getElementById(id); };
    var E = { vista: null, datos: null, tabla: null, empresa: null };
    var dinero = function (v) { return "$" + Number(v || 0).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
    var fecha = function (iso) { return iso ? new Date(String(iso).length <= 10 ? iso + "T12:00:00" : iso + (String(iso).length <= 19 ? "Z" : "")).toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" }) : ""; };

    async function api(ruta) {
        var r = await fetch(API + ruta, { credentials: "include" });
        if (!r.ok) throw new Error(await Fiscontable.leerError(r));
        return r.json();
    }
    function guardarVista(v) { try { localStorage.setItem("fc-inicio-vista", v); } catch (e) { /* nada */ } }
    function vistaGuardada() { try { return localStorage.getItem("fc-inicio-vista"); } catch (e) { return null; } }

    /* ---------------------------------------------------------------- semáforo */
    function sello(tono, texto) { return '<span class="tb-sello tb-sello--' + tono + '">' + esc(texto) + "</span>"; }
    // Opinión y constancia cuentan solo si son del mes en curso (calendario): una de octubre ya no dice cómo está en noviembre.
    // 24-nov-2026 (auditoría madrugada-5): la revisión semanal del sentido también cuenta. Si es más nueva que el PDF guardado,
    // el servidor manda la de la revisión (fuente «revision», con revisada_en): el sello, el color y la fecha son los suyos.
    function tonoOpinion(r) {
        return r === "Positiva" || r === "Inscrito sin obligaciones" ? "ok" : r === "Consultada" || /suspensi/i.test(r) ? "aviso" : "error";
    }
    function deRevision(o) { return !!(o && o.fuente === "revision" && o.revisada_en); }
    function sinPdfDelMes(o) { return o.pdf_del_mes === false && o.del_mes !== false; }
    function notaRevision(o) { return "revisada el " + fecha(o.revisada_en) + (sinPdfDelMes(o) ? " · sin PDF del mes" : ""); }
    // En la celda, corto («revisada el 24 nov»); el resto va al pasar el cursor
    function notaRevisionCorta(o) { return "revisada el " + fecha(o.revisada_en).replace(/ \d{4}$/, ""); }
    function celdaOpinion(o) {
        if (!o) return sello("nada", "Sin consultar");
        var r = o.resultado || "Consultada", rev = deRevision(o);
        if (o.del_mes === false) return sello(/Negativa|No inscrito/.test(r) ? "error" : "aviso", "Falta la de " + o.mes_actual) +
            ' <small class="xml-tenue">la de ' + esc(o.mes) + ": " + esc(r.toLowerCase()) + (rev ? " (revisada)" : "") + "</small>";
        var titulo = (o.motivos || []).length ? "Por qué: " + o.motivos.join(" · ") : "";
        if (rev) titulo = "Revisión semanal en el SAT del " + fecha(o.revisada_en) + ": " + r.toLowerCase() + "." +
            (o.pdf && o.pdf.resultado && o.pdf.resultado !== r ? " El PDF guardado del " + fecha(o.pdf.fecha) + " dice " + o.pdf.resultado.toLowerCase() +
                ": pide una nueva antes de mandarla." : "") +
            (sinPdfDelMes(o) ? " Aún no está el PDF del mes (llega en lo programado o pídelo en Opinión 32-D)." : "");
        return '<span' + (titulo ? ' title="' + esc(titulo) + '"' : "") + ">" + sello(tonoOpinion(r), r) +
            ' <small class="xml-tenue">' + esc(rev ? notaRevisionCorta(o) : (o.motivos || []).length ? o.motivos[0].split(":")[0].slice(0, 60) + "…" : fecha(o.fecha)) + "</small></span>";
    }
    function textoOpinion(o) {
        if (!o) return "Sin consultar";
        var r = o.resultado || "Consultada";
        if (o.del_mes === false) return "Falta la del mes (" + o.mes + ": " + r.toLowerCase() + ")";
        return deRevision(o) ? r + " (" + notaRevision(o) + ")" : r;
    }
    function celdaConstancia(c) {
        if (!c) return sello("nada", "Sin constancia");
        return c.del_mes ? sello("ok", "Del mes") + ' <small class="xml-tenue">' + esc(fecha(c.fecha)) + "</small>"
            : sello("aviso", "Falta la de " + c.mes_actual) + ' <small class="xml-tenue">la última es de ' + esc(c.mes) + "</small>";
    }
    /* ---------------------------------------------------------------- el semáforo de la tabla (30-dic-2026)
       El dueño: «opinión por colores, igual la constancia; rojo si es negativo y al pasar el mouse me da más detalle, para acortar esa
       columna; arriba una simbología con esos colores», y luego: «en lugar de DIOT, declaraciones estatales y federales». Van en un cuadro de color con su figura (también se
       distingue sin ver el color) y el detalle sale al pasar el cursor; en el celular, al tocarlo. Mismos colores que Avance por cliente. */
    var ICONO = {
        ok: '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 6.3l2.3 2.3 4.7-5"/></svg>', aviso: "!",
        mal: '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3.5 3.5l5 5M8.5 3.5l-5 5"/></svg>', duda: "?", na: "–"
    };
    var TONOS = ["mal", "aviso", "duda", "ok", "na"];               // del más urgente al que no: así se ordena la columna
    var SEMAFORO = {
        opinion: { titulo: "Opinión 32-D", pagina: "/herramientas/opinion/",
                   texto: { ok: "Positiva", aviso: "Falta la del mes o revisar", mal: "Negativa", duda: "Sin consultar" } },
        constancia: { titulo: "Constancia", pagina: "/herramientas/constancias/",
                      texto: { ok: "Del mes", aviso: "Falta la del mes", duda: "Sin constancia" } },
        federales: { titulo: "Federales", pagina: "/herramientas/declaraciones/",
                     texto: { ok: "Presentadas", aviso: "Por presentar o revisar", mal: "Falta alguna", duda: "Sin revisar", na: "No le toca" } },
        estatales: { titulo: "Estatales", pagina: "/herramientas/isn/",
                     texto: { ok: "Presentadas", aviso: "Por presentar", mal: "Falta alguna", duda: "Por definir", na: "Sin activar" } },
        diot: { titulo: "DIOT", pagina: "/herramientas/declaraciones/?traer=diot",
                texto: { ok: "Presentada", aviso: "En proceso o revisar", mal: "Falta", duda: "Sin revisar", na: "No le toca" } }
    };
    function conDiot() { return !Fiscontable.permitido || Fiscontable.permitido({ permiso: "declaraciones" }); }
    // Cada uno regresa { e: tono, corto, detalle: [renglones] }
    function luzOpinion(o) {
        if (!o) return { e: "duda", corto: "Sin consultar", detalle: ["Todavía no hay ninguna opinión de esta empresa."] };
        var r = o.resultado || "Consultada", rev = deRevision(o), mala = /Negativa|No inscrito/.test(r), motivos = (o.motivos || []);
        var porQue = motivos.slice(0, 4).concat(motivos.length > 4 ? ["y " + (motivos.length - 4) + " más"] : []);
        if (o.del_mes === false) return { e: mala ? "mal" : "aviso", corto: mala ? r : "Falta la de " + o.mes_actual,
            detalle: [(mala ? "Falta la de " + o.mes_actual + "; la última" : "La última") + " es de " + o.mes + " (" + fecha(o.fecha) + "): " + r.toLowerCase() + "."].concat(mala ? porQue : []) };
        var d = [rev ? "Revisión semanal en el SAT del " + fecha(o.revisada_en) + "." : "Del " + fecha(o.fecha) + "."];
        if (rev && o.pdf && o.pdf.resultado && o.pdf.resultado !== r)
            d.push("El PDF guardado del " + fecha(o.pdf.fecha) + " dice " + o.pdf.resultado.toLowerCase() + ": pide una nueva antes de mandarla.");
        if (rev && sinPdfDelMes(o)) d.push("Aún no está el PDF del mes.");
        if (r === "Consultada") d.push("No se pudo leer si salió positiva o negativa: ábrela.");
        var t = tonoOpinion(r);
        return { e: t === "error" ? "mal" : t, corto: r, detalle: d.concat(porQue) };
    }
    function luzConstancia(c) {
        if (!c) return { e: "duda", corto: "Sin constancia", detalle: ["Todavía no hay ninguna constancia de esta empresa."] };
        return c.del_mes ? { e: "ok", corto: "Del mes", detalle: ["Del " + fecha(c.fecha) + "."] }
            : { e: "aviso", corto: "Falta la de " + c.mes_actual, detalle: ["La última es de " + c.mes + " (" + fecha(c.fecha) + ")."] };
    }
    var LUZ_DIOT = { lista: ["ok", "Presentada"], falta: ["mal", "Falta"], revisar: ["aviso", "Revisar en el SAT"], va: ["aviso", "En la fila"], no_se_sabe: ["duda", "Sin revisar"],
                     sin_constancia: ["duda", "No se sabe si le toca"], sin_leer: ["duda", "No se pudo leer"], no_termina: ["na", "El mes no termina"], no_le_toca: ["na", "No le toca"] };
    function luzDiot(d) {
        var x = LUZ_DIOT[(d || {}).estado] || ["duda", "Sin dato"];
        if (x[0] === "mal" && !d.vencida) x = ["aviso", "Por presentar"];          // rojo hasta que vence, como las demás
        return { e: x[0], corto: x[0] === "mal" ? "Falta y ya venció" : x[1], detalle: d && d.nota ? [d.nota + (/[.!?]$/.test(d.nota) ? "" : ".")] : [] };
    }
    /* Un grupo de declaraciones: manda la que va peor; el detalle las dice una por una */
    function luzDeclaraciones(lista, vacia, porque) {
        if (!lista) return { e: "duda", corto: "Sin dato", detalle: [] };
        if (!lista.length) return { e: "na", corto: vacia, detalle: [porque] };
        var e = TONOS.filter(function (t) { return lista.some(function (x) { return x.e === t; }); })[0];
        var peores = lista.filter(function (x) { return x.e === e; });
        return { e: e, corto: e === "ok" ? (lista.length === 1 ? "Presentada" : "Presentadas") : peores.map(function (x) { return x.que.replace(/ \(.*/, "") + ": " + x.corto.toLowerCase(); }).join(" · "),
                 detalle: lista.map(function (x) { return x.que + ": " + x.corto.toLowerCase() + (x.nota ? " (" + x.nota + ")" : "") + "."; }),
                 pasos: lista, pagina: peores[0].pagina };
    }
    function conEstatales() { return !Fiscontable.permitido || Fiscontable.permitido({ permiso: "isn" }); }
    // Las columnas del semáforo que tiene esta cuenta (la DIOT sola queda en «Columnas» y en «Filtros»)
    function grupos() { return ["opinion", "constancia"].concat(conDiot() ? ["federales"] : [], conEstatales() ? ["estatales"] : []); }
    function sinModulo(clave) { return (!conDiot() && /federales|diot/.test(clave)) || (!conEstatales() && /estatales/.test(clave)); }
    function mesCierre() { return (E.datos && E.datos.mes_cierre) || ""; }
    function tituloLuz(k) { return SEMAFORO[k].titulo + (/diot|federales|estatales/.test(k) && mesCierre() ? " de " + mesCierre() : ""); }
    function cuadro(k, r) {
        var l = r._luz[k];
        return '<a class="tb-luz tb-luz--' + l.e + '" href="' + esc(l.pagina || SEMAFORO[k].pagina) + '" data-luz="' + k + '" data-rfc="' + esc(r.rfc) + '" aria-label="' +
            esc(tituloLuz(k) + ": " + l.corto + ". " + l.detalle.join(" ")) + '">' + ICONO[l.e] + "</a>";
    }
    /* Las tres columnas con sus cuentas (picar una filtra; se combinan entre sí y con «Filtros») y, abajo, qué quiere decir cada color */
    function pintarSemaforo() {
        var caja = $("tb-semaforo"); if (!caja || !E.tabla) return;
        if (!E.tabla.datos().length) { caja.hidden = true; return; }
        var puestos = E.tabla.estadoFiltros().filtros;
        caja.innerHTML = '<div class="tb-sem__grupos">' + grupos().map(function (k) {
            var clave = "f_" + k, hay = {}, n = E.tabla.cuentas(clave);
            E.tabla.datos().forEach(function (f) { hay[f[clave]] = true; });
            return '<div class="tb-sem__grupo" role="group" aria-label="' + esc(tituloLuz(k)) + '"><b title="' + esc(tituloLuz(k)) + '">' + esc(SEMAFORO[k].titulo) + "</b><span>" +
                ["ok", "aviso", "mal", "duda", "na"].filter(function (e) { return hay[e]; }).map(function (e) {
                    var si = puestos[clave] === e, t = SEMAFORO[k].texto[e], c = n[e] || 0;
                    return '<button type="button" class="tb-sem__b' + (si ? " tb-sem__b--si" : "") + (c || si ? "" : " tb-sem__b--cero") + '" data-sem="' + clave + '" data-valor="' + e + '" aria-pressed="' + si +
                        '" title="' + esc(si ? "Quitar este filtro" : "Ver solo: " + t) + '" aria-label="' + esc(tituloLuz(k) + ": " + t + ", " + c) + '"><i class="tb-luz tb-luz--' + e + '">' + ICONO[e] + "</i>" + c + "</button>";
                }).join("") + "</span></div>";
        }).join("") + "</div>" +
        '<div class="tb-sem__leyenda">' + [["ok", "En orden"], ["aviso", "Falta la del mes o hay que revisar"], ["mal", "Negativa, falta o venció"], ["duda", "Todavía no se sabe"]].concat(grupos().length > 2 ? [["na", "No aplica"]] : []).map(function (x) {
            return '<span><i class="tb-luz tb-luz--' + x[0] + '">' + ICONO[x[0]] + "</i>" + x[1] + "</span>";
        }).join("") + (grupos().length > 2 && mesCierre() ? '<span class="tb-sem__mes">Declaraciones de ' + esc(mesCierre()) + "</span>" : "") + "</div>";
        caja.hidden = false;
    }
    /* El detalle: una sola tarjeta para toda la tabla. Con ratón o teclado sale sola y el clic abre el módulo con esa empresa; con el
       dedo, el primer toque la enseña y su botón abre el módulo. */
    var det = null, detDe = null, relojDet = null;
    function cerrarDetalle() { clearTimeout(relojDet); detDe = null; if (det) det.hidden = true; }
    function abrirDetalle(el, conBoton) {
        var fila = E.tabla && E.tabla.datos().find(function (x) { return x.rfc === el.dataset.rfc; }); if (!fila) return;
        var k = el.dataset.luz, e, titulo, corto, renglones, abrir = "";
        if (k === "cierre") {
            var c = fila._f.cierre, faltan = c.pasos.filter(function (p) { return !p.hecho; });
            titulo = "Cierre de " + c.mes; e = faltan.length ? "aviso" : "ok"; corto = c.hechos + " de " + c.total + " pasos";
            renglones = c.pasos.map(function (p) { return '<li class="tb-det__paso tb-det__paso--' + (p.hecho ? "ok" : p.duda ? "duda" : "aviso") + '">' + esc(p.texto) + (p.nota && !p.hecho ? " <small>" + esc(p.nota) + "</small>" : "") + "</li>"; });
        } else {
            var l = fila._luz[k];
            var decl = k === "federales" || k === "estatales";
            titulo = decl ? "Declaraciones " + tituloLuz(k).toLowerCase() : tituloLuz(k); e = l.e; corto = l.corto;
            renglones = l.pasos ? l.pasos.map(function (x) { return '<li class="tb-det__paso tb-det__paso--' + x.e + '">' + esc(x.que) + " <small>" + esc(x.corto.toLowerCase() + (x.nota ? " · " + x.nota : "")) + "</small></li>"; })
                : l.detalle.map(function (x) { return "<li>" + esc(x) + "</li>"; });
            abrir = k === "federales" ? "Declaraciones" : k === "estatales" ? "Impuestos estatales" : SEMAFORO[k].titulo;
        }
        if (k === "cierre") abrir = "Avance por cliente";
        var pagina = el.getAttribute("href");
        if (/^\/clientes\//.test(pagina)) abrir = "sus obligaciones";
        if (!det) {
            det = document.createElement("div"); det.className = "tb-det"; det.setAttribute("role", "tooltip"); document.body.appendChild(det);
            det.addEventListener("click", function (ev) { var b = ev.target.closest("[data-abrir]"); if (b) irCon(b.dataset.rfc, b.dataset.abrir); });
        }
        det.innerHTML = '<p class="tb-det__empresa">' + esc(fila.empresa) + '</p><p class="tb-det__titulo"><i class="tb-luz tb-luz--' + e + '">' + ICONO[e] + "</i><span>" + esc(titulo) + "<b>" + esc(corto) + "</b></span></p>" +
            (renglones.length ? "<ul>" + renglones.join("") + "</ul>" : "") +
            (!abrir ? "" : conBoton ? '<button type="button" class="ui-btn ui-btn--secundario ui-btn--28" data-abrir="' + esc(pagina) + '" data-rfc="' + esc(fila.rfc) + '">Abrir ' + esc(abrir) + "</button>"
                : '<p class="tb-det__pie">Clic: abre ' + esc(abrir) + (k === "cierre" || abrir === "sus obligaciones" ? "" : " con esta empresa") + "</p>");
        det.classList.toggle("tb-det--toque", !!conBoton);
        det.hidden = false; detDe = el;
        var a = el.getBoundingClientRect(), w = det.offsetWidth, h = det.offsetHeight;
        det.style.left = Math.round(Math.max(12, Math.min(a.left + a.width / 2 - w / 2, window.innerWidth - w - 12))) + "px";
        det.style.top = Math.round(a.bottom + 8 + h > window.innerHeight - 8 && a.top - 8 - h > 8 ? a.top - 8 - h : a.bottom + 8) + "px";
    }
    async function irCon(rfc, pagina, aparte) {
        // en otra pestaña (Ctrl, la rueda): se abre ya, por el clic (si no, el navegador la bloquea), y se va al módulo cuando la empresa quedó
        var otra = aparte ? window.open("about:blank", "_blank") : null;
        try { await Fiscontable.elegirEmpresa(rfc); } catch (e) { if (otra) otra.close(); Fiscontable.toast(e.message); return; }
        if (otra) otra.location.href = new URL(pagina, location.href).href; else location.href = pagina;
    }
    function prepararSemaforo() {
        var tabla = $("tb-tabla"), dedo = false;
        tabla.addEventListener("pointerdown", function (e) { dedo = e.pointerType === "touch"; }, true);
        tabla.addEventListener("pointerover", function (e) {
            if (e.pointerType === "touch") return;
            var el = e.target.closest("[data-luz]");
            if (el === detDe) return;
            cerrarDetalle();
            if (el) relojDet = setTimeout(function () { if (el.isConnected && el.matches(":hover")) abrirDetalle(el); }, 120);
        });
        tabla.addEventListener("pointerleave", function (e) { if (e.pointerType !== "touch") cerrarDetalle(); });
        tabla.addEventListener("focusin", function (e) { var el = e.target.closest("a[data-luz]"); if (el && el.matches(":focus-visible")) abrirDetalle(el); });
        tabla.addEventListener("focusout", function (e) { if (e.target.closest("a[data-luz]") && !dedo) cerrarDetalle(); });
        tabla.addEventListener("click", function (e) {
            var a = e.target.closest("a[data-luz]"); if (!a) return;
            e.preventDefault(); e.stopPropagation();
            if (e.ctrlKey || e.metaKey || e.shiftKey) { irCon(a.dataset.rfc, a.getAttribute("href"), true); return; }
            if (dedo) { if (detDe === a) cerrarDetalle(); else abrirDetalle(a, true); return; }
            irCon(a.dataset.rfc, a.getAttribute("href"));
        }, true);
        tabla.addEventListener("auxclick", function (e) {
            var a = e.target.closest("a[data-luz]"); if (!a || e.button !== 1) return;
            e.preventDefault(); e.stopPropagation(); irCon(a.dataset.rfc, a.getAttribute("href"), true);
        }, true);
        document.addEventListener("pointerdown", function (e) { if (detDe && !e.target.closest(".tb-det, [data-luz]")) cerrarDetalle(); }, true);
        document.addEventListener("keydown", function (e) { if (e.key === "Escape") cerrarDetalle(); });
        window.addEventListener("scroll", function (e) { if (detDe && !(det && det.contains(e.target))) cerrarDetalle(); }, true);
        window.addEventListener("resize", cerrarDetalle);
        $("tb-semaforo").addEventListener("click", function (e) {
            var b = e.target.closest("[data-sem]"); if (!b) return;
            var x = {}, puesto = E.tabla.estadoFiltros().filtros[b.dataset.sem] === b.dataset.valor;
            x[b.dataset.sem] = puesto ? null : b.dataset.valor;
            E.tabla.filtrarVarios(x);
            var otra = $("tb-semaforo").querySelector('[data-sem="' + b.dataset.sem + '"][data-valor="' + b.dataset.valor + '"]');
            if (otra) otra.focus();                                    // se repintó: que el teclado no pierda su lugar
        });
    }

    function opinionVieja(f) { return f.opinion && f.opinion.del_mes === false; }
    function opinionMala(f) { return !!(f.opinion && /Negativa|No inscrito/.test(f.opinion.resultado || "")); }
    function importantes(f) { return (f.buzon && f.buzon.importantes) || 0; }
    function comunicados(f) { return (f.buzon && f.buzon.comunicados) || 0; }
    function listasOtras(f) { return Math.max((f.listas || 0) - (f.listas_urgentes || 0), 0); }
    // 25-nov-2026 (el dueño, paquete avi): «Atender» = algo en «Requiere atención» de la campana (las mismas reglas del servidor,
    // core/avisos_reglas.py: f.atender). Una opinión que ya era negativa, un 69-B presunto o los comunicados del Buzón ya no son
    // «Atender»: la opinión y el presunto quedan en «Revisar»; los comunicados, en gris.
    function estadoFila(f) {
        if ((f.atender || []).length) return "Atender";
        if (opinionMala(f) || !f.opinion || opinionVieja(f) || !f.constancia || !f.constancia.del_mes || !f.efirma || listasOtras(f)) return "Revisar";
        return "Al día";
    }

    /* Qué hay que atender en cada empresa, del más grave al más leve (rojo = atender, ámbar = revisar, gris = comunicados) */
    function motivos(f) {
        var m = (f.atender || []).map(function (x) { return ["error", x.chip || x.titulo, x.grupo]; });
        if (opinionMala(f) && !(f.atender || []).some(function (x) { return x.grupo === "cumplimiento" && /Opini/.test(x.chip || ""); }))
            m.push(["aviso", "Opinión " + f.opinion.resultado.toLowerCase() + (deRevision(f.opinion) ? " (revisada el " + fecha(f.opinion.revisada_en) + ")" : ""), "cumplimiento"]);
        if (listasOtras(f)) m.push(["aviso", listasOtras(f) + " en 69-B presunto u otras listas", "cfdi"]);
        if (!f.opinion) m.push(["aviso", "Sin opinión", "cumplimiento"]);
        else if (opinionVieja(f)) m.push(["aviso", "Falta la opinión de " + f.opinion.mes_actual, "cumplimiento"]);
        if (!f.constancia) m.push(["aviso", "Sin constancia", "cumplimiento"]);
        else if (!f.constancia.del_mes) m.push(["aviso", "Falta la constancia de " + f.constancia.mes_actual, "cumplimiento"]);
        if (!f.efirma) m.push(["aviso", "Falta e.firma", "cumplimiento"]);
        if (comunicados(f)) m.push(["gris", comunicados(f) + " comunicado" + (comunicados(f) === 1 ? "" : "s") + " sin leer", "buzon"]);
        return m;
    }

    var CATALOGO = [
        { clave: "empresa", etiqueta: "Empresa", tipo: "texto" },
        { clave: "estado", etiqueta: "Estado", tipo: "texto" },
        { clave: "atender", etiqueta: "Qué atender", tipo: "texto" },
        { clave: "opinion_txt", etiqueta: "Opinión 32-D", tipo: "texto", ordenPor: "o_opinion" },
        { clave: "constancia_txt", etiqueta: "Constancia", tipo: "texto", ordenPor: "o_constancia" },
        { clave: "federales_txt", etiqueta: "Federales", tipo: "texto", ordenPor: "o_federales" },
        { clave: "estatales_txt", etiqueta: "Estatales", tipo: "texto", ordenPor: "o_estatales" },
        { clave: "diot_txt", etiqueta: "DIOT", tipo: "texto", ordenPor: "o_diot" },
        { clave: "cierre_txt", etiqueta: "Cierre del mes", tipo: "texto" },
        { clave: "buzon_nuevos", etiqueta: "Buzón por atender", tipo: "numero" },
        { clave: "cancelaciones", etiqueta: "Cancelaciones por responder", tipo: "numero" },
        { clave: "listas", etiqueta: "En listas del SAT", tipo: "numero" },
        { clave: "xml_mes", etiqueta: "XML del mes", tipo: "texto" },
        { clave: "emitidos_mes", etiqueta: "Emitidos del mes", tipo: "numero" },
        { clave: "recibidos_mes", etiqueta: "Recibidos del mes", tipo: "numero" },
        { clave: "efirma_txt", etiqueta: "e.firma", tipo: "texto" },
        { clave: "rfc", etiqueta: "RFC", tipo: "texto" }
    ];
    // Un solo juego de filtros: los indicadores de arriba, el semáforo y el botón «Filtros» ponen y quitan los mismos
    function filtroLuz(k) { return { clave: "f_" + k, etiqueta: SEMAFORO[k].titulo, orden: TONOS, texto: function (v) { return SEMAFORO[k].texto[v] || v; } }; }
    var FILTROS = [{ clave: "estado", etiqueta: "Estado", orden: ["Atender", "Revisar", "Al día"] }, filtroLuz("opinion"), filtroLuz("constancia"), filtroLuz("federales"), filtroLuz("diot"), filtroLuz("estatales"),
                   { clave: "f_cierre", etiqueta: "Cierre del mes" }, { clave: "f_buzon", etiqueta: "Buzón" }, { clave: "f_cancel", etiqueta: "Cancelaciones" }, { clave: "f_listas", etiqueta: "Listas del SAT" }];
    var VALOR = { f_buzon: "Con algo importante en el Buzón", f_cancel: "Por responder", f_listas: "Con proveedores o clientes en listas", f_cierre: "Le falta algo" };

    /* Cierre del mes que se declara (el anterior): XML bajados, validados, constancia, opinión y declaración */
    function celdaCierre(c, rfc) {
        if (!c) return "";
        var falta = c.pasos.filter(function (p) { return !p.hecho; }).map(function (p) { return p.texto + (p.nota ? " (" + p.nota + ")" : ""); });
        var tono = c.hechos === c.total ? "ok" : c.hechos >= c.total - 2 ? "aviso" : "error";
        var dicho = falta.length ? "Falta: " + falta.join(" · ") : "Todo listo";
        return (rfc ? '<a class="tb-cierre-celda" href="/herramientas/cierre/" data-luz="cierre" data-rfc="' + esc(rfc) + '" aria-label="' + esc("Cierre: " + c.hechos + " de " + c.total + ". " + dicho) + '">'
                    : '<span class="tb-cierre-celda" title="' + esc(dicho) + '">') +
            '<span class="tb-barrita tb-barrita--' + tono + '"><i style="width:' + Math.round(100 * c.hechos / c.total) + '%"></i></span>' +
            "<b>" + c.hechos + "/" + c.total + "</b>" + (rfc ? "</a>" : "</span>");
    }
    function pintarCierre(lista) {
        var caja = $("tb-cierre"); if (!caja) return;
        var con = lista.filter(function (f) { return f._f.cierre; });
        if (!con.length) { caja.hidden = true; return; }
        var c0 = con[0]._f.cierre, completas = con.filter(function (f) { return f._f.cierre.hechos === f._f.cierre.total; }).length;
        var hechos = con.reduce(function (s, f) { return s + f._f.cierre.hechos; }, 0), total = con.reduce(function (s, f) { return s + f._f.cierre.total; }, 0);
        var orden = [], por = {};
        con.forEach(function (f) {
            f._f.cierre.pasos.forEach(function (p) {
                if (!por[p.clave]) { por[p.clave] = { p: p, n: 0, de: 0 }; orden.push(p.clave); }
                por[p.clave].de++; if (p.hecho) por[p.clave].n++;
            });
        });
        var pasos = orden.map(function (k) {
            var x = por[k];
            return '<a class="tb-cierre__paso' + (x.n === x.de ? " tb-cierre__paso--ok" : "") + '" href="' + esc(x.p.pagina) + '"><span>' + esc(x.p.texto) + "</span><b>" + x.n + "/" + x.de + "</b></a>";
        }).join("");
        caja.hidden = false;
        caja.innerHTML = '<button type="button" class="tb-cierre__cabeza" data-filtro="f:f_cierre" title="Ver las empresas a las que les falta algo">' +
            "<span><b>Cierre de " + esc(c0.mes) + "</b> · " + completas + " de " + con.length + " empresa" + (con.length === 1 ? "" : "s") + " completa" + (con.length === 1 ? "" : "s") + "</span>" +
            '<span class="tb-barrita tb-barrita--ancha"><i style="width:' + Math.round(100 * hechos / total) + '%"></i></span><small>' + Math.round(100 * hechos / total) + " %</small></button>" +
            '<div class="tb-cierre__pasos">' + pasos + '<a class="tb-cierre__paso tb-cierre__paso--ver" href="/herramientas/cierre/"><span>Ver avance por cliente</span><b>→</b></a></div>';
    }

    function filas() {
        return E.datos.empresas.map(function (f) {
            var m = motivos(f), em = f.xml_mes.emitido || 0, re = f.xml_mes.recibido || 0;
            var luz = { opinion: luzOpinion(f.opinion), constancia: luzConstancia(f.constancia), diot: luzDiot(f.diot),
                        federales: luzDeclaraciones((f.declaraciones || {}).federales, "No le toca", "Su constancia no trae declaraciones mensuales ni la DIOT."),
                        estatales: luzDeclaraciones((f.declaraciones || {}).estatales, "Sin activar", "No tiene ningún impuesto estatal activado. Si le toca alguno, márcalo en Clientes, en su ficha, pestaña Obligaciones.") };
            return { rfc: f.rfc, empresa: f.alias || f.rfc, favorito: f.favorito, _f: f, _m: m, _luz: luz, estado: estadoFila(f),
                     f_opinion: luz.opinion.e, f_constancia: luz.constancia.e, f_diot: conDiot() ? luz.diot.e : "",
                     f_federales: conDiot() ? luz.federales.e : "", f_estatales: conEstatales() ? luz.estatales.e : "",
                     o_federales: TONOS.indexOf(luz.federales.e), o_estatales: TONOS.indexOf(luz.estatales.e),
                     federales_txt: luz.federales.pasos ? luz.federales.detalle.join(" ") : luz.federales.corto, estatales_txt: luz.estatales.pasos ? luz.estatales.detalle.join(" ") : luz.estatales.corto,
                     o_opinion: TONOS.indexOf(luz.opinion.e), o_constancia: TONOS.indexOf(luz.constancia.e), o_diot: TONOS.indexOf(luz.diot.e),
                     diot_txt: luz.diot.corto + (f.diot && f.diot.nota && luz.diot.e !== "ok" && luz.diot.e !== "na" ? " (" + f.diot.nota + ")" : ""),
                     atender: m.map(function (x) { return x[1]; }).join(" · ") || "Nada pendiente",
                     opinion_txt: textoOpinion(f.opinion),
                     constancia_txt: f.constancia ? (f.constancia.del_mes ? "Del mes" : "Falta la del mes (última: " + f.constancia.mes + ")") : "Sin constancia",
                     buzon_nuevos: f.buzon ? importantes(f) : "", cancelaciones: f.cancelaciones || 0,
                     listas: f.listas_urgentes || 0, emitidos_mes: em, recibidos_mes: re, xml_mes: em + " emitidos · " + re + " recibidos",
                     efirma_txt: f.efirma ? "Guardada" : "Falta",
                     f_buzon: importantes(f) ? VALOR.f_buzon : "",
                     f_cancel: f.cancelaciones ? VALOR.f_cancel : "",
                     f_listas: f.listas_urgentes ? VALOR.f_listas : "",
                     cierre_txt: f.cierre ? f.cierre.hechos + " de " + f.cierre.total : "",
                     f_cierre: !f.cierre ? "" : f.cierre.hechos < f.cierre.total ? VALOR.f_cierre : "Completo" };
        });
    }

    function pintarResumen(lista) {
        var n = function (fn) { return lista.filter(fn).length; };
        var suma = function (fn) { return lista.reduce(function (s, f) { return s + (fn(f) || 0); }, 0); };
        // 25-nov-2026 (el dueño): el Buzón cuenta solo lo que importa (notificaciones, cartas invitación, requerimientos y solicitudes
        // de cancelación); los comunicados normales van aparte, en gris
        var buzonMsj = suma(function (f) { return importantes(f._f); }), cancel = suma(function (f) { return f._f.cancelaciones; });
        var comun = suma(function (f) { return comunicados(f._f); });
        var ef = E.tabla.estadoFiltros(), puestos = ef.filtros, hayPuestos = Object.keys(puestos).length > 0 || !!ef.buscar;
        var activo = function (id) { return !id ? !hayPuestos : id.indexOf("e:") === 0 ? puestos.estado === id.slice(2) : puestos[id.slice(2)] === VALOR[id.slice(2)]; };
        // [id, título, número, nota, tono]  — id: «e:<estado>» filtra por estado, «f:<clave>» por filtro
        var datos = [
            ["", "Empresas", lista.length, "en tu directorio", ""],
            ["e:Atender", "Por atender", n(function (f) { return f.estado === "Atender"; }), "algo urgente", "error"],
            ["e:Revisar", "Por revisar", n(function (f) { return f.estado === "Revisar"; }), "les falta algo", "aviso"],
            ["e:Al día", "Al día", n(function (f) { return f.estado === "Al día"; }), "sin pendientes", "ok"],
            ["f:f_cancel", "Cancelaciones", cancel, cancel ? "por responder en " + n(function (f) { return f.f_cancel; }) + " empresa(s)" : "nada por responder", cancel ? "error" : ""],
            ["f:f_listas", "En listas del SAT", n(function (f) { return f.f_listas; }), "empresas con proveedores o clientes", n(function (f) { return f.f_listas; }) ? "error" : ""],
            ["f:f_buzon", "Buzón por atender", buzonMsj, (buzonMsj ? "en " + n(function (f) { return f.f_buzon; }) + " empresa(s)" : "nada importante") +
                (comun ? " · " + comun + " comunicado" + (comun === 1 ? "" : "s") + " sin leer" : ""), buzonMsj ? "error" : ""]
        ];
        $("tb-resumen").innerHTML = datos.map(function (d) {
            return '<button type="button" class="tb-kpi' + (d[4] ? " tb-kpi--" + d[4] : "") + (!d[2] && d[0] ? " tb-kpi--cero" : "") + (activo(d[0]) ? " tb-kpi--activo" : "") +
                '" data-filtro="' + esc(d[0]) + '" aria-pressed="' + activo(d[0]) + '"><small>' + esc(d[1]) + "</small><b>" + d[2] + "</b><span>" + esc(d[3]) + "</span></button>";
        }).join("");
    }

    /* ---------------------------------------------------------------- e.firma y sellos (23-nov-2026)
       Su propia tarjeta (los «Próximos vencimientos» son de declaraciones): «e.firma y sellos: 2 vencen en 30 días», los más
       urgentes y «Ver todos» al módulo Vencimientos. Sin el permiso de Clientes o sin empresas, no sale. */
    var VENC = "/herramientas/vencimientos/";
    var TONO_VENC = { vencido: "error", vence_30: "aviso", vence_90: "aviso", vigente: "ok", sin_cargar: "nada" };
    function fechaCorta(iso) { return iso ? String(iso).slice(8, 10) + "/" + String(iso).slice(5, 7) + "/" + String(iso).slice(0, 4) : ""; }
    // 24-nov-2026 (revisión venc1): sin el permiso de Clientes ni se pide (antes: un 403 en la consola y la tarjeta parpadeaba)
    function conVencimientos() { return !Fiscontable.permitido || Fiscontable.permitido({ permiso: "clientes" }); }
    function enDias(x) {        // «hoy», «mañana», «en 5 días» (antes: «en 0 días», «en 1 días»)
        return x.dias === 0 ? "hoy" : x.dias === 1 ? "mañana" : "en " + x.dias + " días";
    }
    function cuandoVence(x) {
        if (x.revocada) return "revocada por el SAT";
        if (x.dias === null || x.dias === undefined) return x.nota || "Sin fecha";
        if (x.dias < 0) return "venció el " + fechaCorta(x.hasta);
        return "vence el " + fechaCorta(x.hasta) + (x.dias === 0 ? " · hoy" : x.dias === 1 ? " · mañana" : x.dias <= 90 ? " · en " + x.dias + " días" : "");
    }
    function pintarEfirmas(pedido) {
        var caja = $("tb-efirmas"); if (!caja) return;
        if (!pedido && !conVencimientos()) { caja.hidden = true; return; }
        (pedido || api("/api/vencimientos/resumen")).then(function (d) {
            if (!d.empresas) { caja.hidden = true; return; }
            var c = d.conteo || {}, n30 = c.vence_30 || 0, nv = c.vencido || 0;
            var partes = [];
            if (n30) partes.push('<a class="tb-efirmas--aviso" href="' + VENC + '?estado=vence_30">' + n30 + " vence" + (n30 === 1 ? "" : "n") + " en 30 días</a>");
            if (nv) partes.push('<a class="tb-efirmas--error" href="' + VENC + '?estado=vencido">' + nv + " vencido" + (nv === 1 ? "" : "s") + "</a>");
            if (!partes.length) partes.push("<span>Nada vence en 30 días" + (d.proximo ? " · la próxima: " + esc(d.proximo.alias) + ", " + esc(fechaCorta(d.proximo.hasta)) : "") + "</span>");
            caja.innerHTML = '<div class="tb-efirmas__titulo"><b>e.firma y sellos:</b>' + partes.join('<span aria-hidden="true">·</span>') + "</div>" +
                (d.urgentes.length ? '<div class="tb-efirmas__pastillas">' + d.urgentes.map(function (x) {
                    return '<a class="tb-efirmas__pastilla tb-efirmas__pastilla--' + esc(x.estado) + '" href="' + VENC + "?q=" + encodeURIComponent(x.rfc) + '" title="' +
                        esc(x.alias + " · " + (x.origen === "efirma" ? "e.firma" : "sello digital") + " · " + cuandoVence(x)) + '"><span>' + esc(x.alias) + "</span>" +
                        esc((x.origen === "efirma" ? "e.firma " : "sello ") + (x.revocada ? "revocada" : x.dias < 0 ? "venció " + fechaCorta(x.hasta).slice(0, 5) : enDias(x))) + "</a>";
                }).join("") + "</div>" : "") +
                '<a class="tb-efirmas__todos" href="' + VENC + '">Ver todos →</a>';
            caja.hidden = false;
        }).catch(function () { caja.hidden = true; });
    }
    function pintarEfirmasEmpresa(rfc) {
        var caja = $("tb-efirmas-emp"); if (!caja) return;
        if (!conVencimientos()) { caja.remove(); return; }
        api("/api/vencimientos/resumen?rfc=" + encodeURIComponent(rfc)).then(function (d) {
            var filas = d.empresa || [];
            if (!filas.length) { caja.remove(); return; }
            filas.sort(function (a, b) { return a.origen === "efirma" ? -1 : b.origen === "efirma" ? 1 : 0; });
            caja.innerHTML = '<div class="tb-efirmas__cabeza"><p class="tb-titulo">e.firma y sellos</p><a href="' + VENC + "?q=" + encodeURIComponent(rfc) + '">Ver →</a></div><div class="tb-lista">' +
                filas.map(function (x) {
                    var t = x.revocada ? "Revocada" : { vencido: "Vencido", vence_30: "Vence pronto", vence_90: "En 90 días", vigente: "Vigente", sin_cargar: "Sin cargar" }[x.estado];
                    return '<a href="' + VENC + "?q=" + encodeURIComponent(rfc) + '"><span>' + esc(x.origen === "efirma" ? "e.firma" : "Sello digital (CSD)") + '</span><span class="tb-der">' +
                        sello(x.revocada ? "error" : TONO_VENC[x.estado], t) + " <small>" + esc(x.dias === null || x.dias === undefined ? (x.nota || "") : cuandoVence(x) + (x.fuente === "factura" && x.nota ? " · " + x.nota.toLowerCase() : "")) + "</small></span></a>";
                }).join("") + "</div>";
        }).catch(function () { caja.remove(); });
    }

    function pintarLado() {
        var v = (E.datos && E.datos.vencimientos) || [];
        $("tb-venc").innerHTML = v.length ? v.map(function (x) {
            return "<div><span>" + esc(x.titulo) + "</span><small>" + esc(fecha(x.fecha)) + (x.dias >= 0 ? " · en " + x.dias + " días" : " · venció") + "</small></div>";
        }).join("") : "<div><span>Nada próximo</span></div>";
        // 25-nov-2026 (paquete avi): lo último de la campana con sus reglas (el integrante no ve lo del equipo ni nadie lo de la VPS)
        api("/api/actividad/campana?modo=todas").then(function (d) {
            var recientes = d.recientes || [];
            $("tb-act").innerHTML = recientes.length ? recientes.map(function (a) {
                var dentro = "<span>" + esc(a.titulo) + "</span><small>" + esc(fecha(a.creada)) + "</small>";
                return a.enlace && a.enlace.charAt(0) === "/" ? '<a href="' + esc(a.enlace) + '">' + dentro + "</a>" : "<div>" + dentro + "</div>";
            }).join("") : "<div><span>Sin actividad reciente</span></div>";
        }).catch(function () { $("tb-act").innerHTML = "<div><span>—</span></div>"; });
    }

    async function cargarDespacho() {
        if (!E.tabla) {
            columnasAlDia();
            E.tabla = FCTabla.estandar({
                // De fábrica, solo lo que cabe a 100 % en una laptop; lo demás (XML del mes, e.firma, buzón…) en «Columnas».
                contenedor: $("tb-tabla"), id: "tablero_v3", claveFila: "rfc", catalogo: CATALOGO.filter(function (c) { return !sinModulo(c.clave); }),
                predeterminadas: ["empresa", "estado", "atender", "opinion_txt", "constancia_txt", "federales_txt", "estatales_txt", "cierre_txt"],
                anchoClave: { empresa: 250, estado: 88, atender: 300, opinion_txt: 106, constancia_txt: 98, federales_txt: 90, estatales_txt: 88, diot_txt: 70, cierre_txt: 108, xml_mes: 170, efirma_txt: 90 },
                buscar: { texto: "Buscar empresa o RFC…", campos: ["empresa", "rfc"] },
                filtros: FILTROS.filter(function (x) { return !sinModulo(x.clave); }),
                alFiltrar: function () { if (!E.tabla) return; cerrarDetalle(); pintarResumen(E.tabla.datos()); pintarSemaforo(); marcarCierre(); },
                exportar: { nombre: "Tablero_empresas.xlsx", hoja: "Empresas" },
                vacio: { titulo: "Todavía no tienes empresas", texto: "Regístralas en Clientes: su nombre y su e.firma." },
                celda: function (c, r) {
                    var f = r._f;
                    if (c.clave === "empresa") return '<button type="button" class="tb-estrella' + (f.favorito ? " tb-estrella--si" : "") + '" data-estrella="' + esc(f.rfc) + '" aria-label="Favorita" title="Favorita">★</button>' +
                        "<b>" + esc(r.empresa) + '</b> <small class="xml-tenue">' + esc(f.rfc) + "</small>";
                    if (c.clave === "estado") return sello(r.estado === "Al día" ? "ok" : r.estado === "Revisar" ? "aviso" : "error", r.estado);
                    if (c.clave === "atender") {
                        if (!r._m.length) return sello("ok", "Nada pendiente");
                        var vis = r._m.slice(0, 2);
                        // 25-nov-2026 (el dueño): cada chip abre los avisos de la empresa en SU lugar, la ficha de la empresa
                        // (Clientes › la empresa › Avisos); no hay otra lista ni otra ventana con lo mismo
                        return '<span class="tb-motivos" title="' + esc(r.atender) + '">' + vis.map(function (x) {
                            return '<button type="button" class="tb-motivo tb-motivo--' + x[0] + '" data-avisos="' + esc(f.rfc) + '">' + esc(x[1]) + "</button>";
                        }).join("") + (r._m.length > 2 ? '<button type="button" class="tb-motivo tb-motivo--mas" data-avisos="' + esc(f.rfc) + '">+' + (r._m.length - 2) + "</button>" : "") + "</span>";
                    }
                    if (c.clave === "opinion_txt") return cuadro("opinion", r);
                    if (c.clave === "constancia_txt") return cuadro("constancia", r);
                    if (c.clave === "federales_txt") return cuadro("federales", r);
                    if (c.clave === "estatales_txt") return cuadro("estatales", r);
                    if (c.clave === "diot_txt") return cuadro("diot", r);
                    if (c.clave === "cierre_txt") return celdaCierre(f.cierre, f.rfc);
                    if (c.clave === "xml_mes") return (r.emitidos_mes + r.recibidos_mes) ? esc(r.emitidos_mes) + ' <small class="xml-tenue">emitidos</small> · ' + esc(r.recibidos_mes) + ' <small class="xml-tenue">recibidos</small>' : '<span class="xml-tenue">—</span>';
                    if (c.clave === "buzon_nuevos") return f.buzon ? (importantes(f) ? sello("error", importantes(f) + " por atender") : sello("nada", "—")) +
                        (comunicados(f) ? ' <small class="xml-tenue">' + comunicados(f) + " comunicado" + (comunicados(f) === 1 ? "" : "s") + "</small>" : "") : "";
                    if (c.clave === "cancelaciones") return f.cancelaciones ? sello("error", f.cancelaciones + " por responder") : "";
                    if (c.clave === "listas") return f.listas_urgentes ? sello("error", f.listas_urgentes + " en listas") : (f.listas ? sello("aviso", f.listas + " presunto u otras") : "");
                    if (c.clave === "efirma_txt") return f.efirma ? sello("ok", "Guardada") : sello("aviso", "Falta");
                    return null;
                },
                // 25-nov-2026 (el dueño): picar la empresa te cambia a ella, como siempre; sus avisos se abren con los chips de
                // «Qué atender»
                alClic: function (r) { trabajarCon(r.rfc); }
            });
            prepararSemaforo();
            $("tb-tabla").addEventListener("click", function (e) {
                var b = e.target.closest("[data-estrella]");
                if (b) { e.stopPropagation(); marcarFavorita(b.dataset.estrella); return; }
                var chip = e.target.closest("[data-avisos]");
                if (chip) {
                    e.stopPropagation(); e.preventDefault();
                    verAvisos(chip.dataset.avisos);
                }
            }, true);
        }
        E.tabla.cargando("Revisando tus empresas…");
        // La tarjeta de e.firma y sellos se pide a la vez que el tablero: se pinta junto con él (sin empujar nada después)
        var pedidoVenc = conVencimientos() ? api("/api/vencimientos/resumen") : null;
        if (pedidoVenc) pedidoVenc.catch(function () { /* la tarjeta no sale */ });
        try { E.datos = await api("/api/tablero"); }
        catch (e) { E.tabla.error(e.message, cargarDespacho); return; }
        pintarDespacho();
        pintarLado();
        pintarEfirmas(pedidoVenc);
    }
    function pintarDespacho() {
        var lista = filas();
        pintarCierre(lista);
        E.tabla.ponerDatos(lista);             // al terminar llama a alFiltrar: ahí se pintan los indicadores y el semáforo
    }
    function marcarCierre() {
        var b = $("tb-cierre").querySelector("[data-filtro]"), si = E.tabla.estadoFiltros().filtros.f_cierre === VALOR.f_cierre;
        if (b) { b.setAttribute("aria-pressed", si); $("tb-cierre").classList.toggle("tb-cierre--activo", si); }
    }
    /* Un indicador: pone su filtro o, si ya está, lo quita (30-dic-2026: se suman entre sí y con los demás; antes, al volver a pedirse
       los datos, se perdía lo elegido en «Filtros»). «Empresas» los quita todos. */
    function filtrarIndicador(id) {
        var x = {}, puestos = E.tabla.estadoFiltros().filtros;
        if (!id) { E.tabla.limpiar(); }
        else if (id.indexOf("e:") === 0) x.estado = puestos.estado === id.slice(2) ? null : id.slice(2);
        else x[id.slice(2)] = puestos[id.slice(2)] === VALOR[id.slice(2)] ? null : VALOR[id.slice(2)];
        E.tabla.filtrarVarios(x);
    }
    /* Quien ya había acomodado sus columnas en este navegador conserva su orden: solo se le agregan Federales y Estatales junto a la constancia y se le
       quitan los anchos viejos de las dos que ahora son un cuadro. Una sola vez: si después la quita, no regresa. */
    function columnasAlDia() {
        try {
            if (localStorage.getItem("tabla:tablero_v3:semaforo2")) return;
            localStorage.setItem("tabla:tablero_v3:semaforo2", "1");
            var cols = JSON.parse(localStorage.getItem("tabla:tablero_v3:cols"));
            if (!Array.isArray(cols) || !cols.length) return;
            cols.forEach(function (c) { if (c.clave === "opinion_txt" || c.clave === "constancia_txt") c.ancho = 0; });
            cols = cols.filter(function (c) { return c.clave !== "diot_txt"; });
            var nuevas = ["federales_txt", "estatales_txt"].filter(function (k) { return !sinModulo(k) && !cols.some(function (c) { return c.clave === k; }); });
            if (nuevas.length) {
                var i = cols.map(function (c) { return c.clave; }), j = Math.max(i.indexOf("constancia_txt"), i.indexOf("opinion_txt"));
                cols.splice.apply(cols, [j < 0 ? cols.length : j + 1, 0].concat(nuevas.map(function (k) { return { clave: k, ancho: 0 }; })));
            }
            localStorage.setItem("tabla:tablero_v3:cols", JSON.stringify(cols));
        } catch (e) { /* sin memoria del navegador: las de fábrica */ }
    }
    /* 26-nov-2026 (el dueño, k4: «lo cerré en la compu, fui en el celular y no se había cerrado, actualicé con F5 y ya apareció»):
       al volver a la pestaña y cada 2 min mientras se ve (Fiscontable.alVolver), la tabla de «Mis empresas» se vuelve a pedir. Sin
       «Revisando tus empresas…» y solo si algo cambió: se repinta con la misma búsqueda, los mismos filtros y el mismo orden. */
    async function refrescarDespacho() {
        if (E.vista !== "despacho" || !E.tabla || !E.datos) return;
        var d;
        try { d = await api("/api/tablero"); } catch (e) { return; }
        if (E.vista !== "despacho" || !d || JSON.stringify(d) === JSON.stringify(E.datos)) return;
        E.datos = d;
        pintarDespacho();
    }
    if (Fiscontable.alVolver) Fiscontable.alVolver(refrescarDespacho, { cada: 120000 });
    async function marcarFavorita(rfc) {
        var f = E.datos.empresas.find(function (x) { return x.rfc === rfc; }); if (!f) return;
        try {
            var r = await fetch(API + "/api/clientes/" + encodeURIComponent(rfc) + "/favorito", { method: "PUT", credentials: "include",
                headers: { "Content-Type": "application/json" }, body: JSON.stringify({ favorito: !f.favorito }) });
            if (!r.ok) throw new Error(await Fiscontable.leerError(r));
            f.favorito = !f.favorito;
            E.datos.empresas.sort(function (a, b) { return (b.favorito - a.favorito) || (a.alias || a.rfc).localeCompare(b.alias || b.rfc); });
            pintarDespacho();
            window.dispatchEvent(new CustomEvent("fiscontable:favoritos"));
        } catch (e) { Fiscontable.toast(e.message); }
    }
    // Los avisos de una empresa viven en un solo lugar: su ficha, pestaña «Avisos». 25-nov-2026 (el dueño, avi-2): sin el módulo
    // Clientes no hay ficha: la campana los enseña ahí mismo, como respaldo (lo decide Fiscontable.abrirAvisos)
    function verAvisos(rfc) {
        if (Fiscontable.abrirAvisos) Fiscontable.abrirAvisos({ rfc: rfc });
        else location.href = "/clientes/?editar=" + encodeURIComponent(rfc) + "&ficha=avisos";
    }
    async function trabajarCon(rfc) {
        try { await Fiscontable.elegirEmpresa(rfc); } catch (e) { Fiscontable.toast(e.message); return; }
        verVista("empresa");
    }

    /* ---------------------------------------------------------------- vista de la empresa activa */
    async function cargarEmpresa() {
        var caja = $("tb-empresa");
        var turno = E.turnoEmpresa = (E.turnoEmpresa || 0) + 1;          // 25-dic-2026: si cambian la empresa o el mes a media carga, cuenta la última
        var empresa = await Fiscontable.empresaActiva();
        if (turno !== E.turnoEmpresa) return;
        E.empresa = empresa;
        if (!empresa) {
            caja.innerHTML = '<div class="ui-vacio">' + Fiscontable.icono("edificio") + "<b>Elige una empresa</b><span>Arriba, en el selector de empresa, o haz clic en una fila de «Mis empresas».</span></div>";
            return;
        }
        caja.innerHTML = '<div class="tb-rejilla">' + '<div class="tb-cifra"><span class="ui-skel" style="width:60%"></span><span class="ui-skel" style="width:80%;height:22px"></span></div>'.repeat(4) + "</div>";
        var periodo = await Fiscontable.periodoActivo();
        var d;
        try { d = await api("/api/tablero/empresa?rfc=" + encodeURIComponent(empresa.rfc) + (periodo ? "&periodo=" + periodo : "")); }
        catch (e) { if (turno === E.turnoEmpresa) caja.innerHTML = '<div class="ui-falla">' + Fiscontable.icono("alerta") + "<b>No se pudo cargar</b><span>" + esc(e.message) + "</span></div>"; return; }
        if (turno !== E.turnoEmpresa) return;
        var mes = d.mes_nombre.charAt(0).toUpperCase() + d.mes_nombre.slice(1);
        var cifra = function (titulo, valor, nota) { return '<div class="tb-cifra"><small>' + esc(titulo) + "</small><b>" + esc(valor) + "</b><span>" + esc(nota || "") + "</span></div>"; };
        var iva = d.iva_estimado;
        var op = d.opinion, co = d.constancia;
        caja.innerHTML =
            '<div class="tb-rejilla">' +
                cifra("Ingresos de " + d.mes_nombre, dinero(d.mes.ingresos), d.mes.n_emitidos + " facturas emitidas · sin IVA") +
                cifra("Gastos de " + d.mes_nombre, dinero(d.mes.gastos), d.mes.n_recibidos + " facturas recibidas · sin IVA") +
                cifra("IVA estimado de " + d.mes_nombre, (iva < 0 ? "-" : "") + dinero(Math.abs(iva)), iva >= 0 ? "a cargo (cobrado menos pagado en facturas)" : "a favor (cobrado menos pagado en facturas)") +
                cifra("En " + d.periodo.slice(0, 4), dinero(d.anio.ingresos), "ingresos · gastos " + dinero(d.anio.gastos)) +
            "</div>" +
            '<div class="tb-columnas">' +
                '<div class="ui-tarjeta"><p class="tb-titulo">Cumplimiento</p><div class="tb-lista">' +
                    '<a href="/herramientas/opinion/"><span>Opinión 32-D</span><span class="tb-der">' + celdaOpinion(op) + "</span></a>" +
                    '<a href="/herramientas/constancias/"><span>Constancia</span><span class="tb-der">' + celdaConstancia(co) + "</span></a>" +
                    '<a href="/herramientas/iva/"><span>Papel de trabajo de IVA de ' + esc(d.mes_nombre) + "</span><small>Abrir →</small></a>" +
                "</div></div>" +
                (d.cierre ? '<div class="ui-tarjeta"><p class="tb-titulo">Cierre de ' + esc(d.cierre.mes) + " " + celdaCierre(d.cierre) + '</p><div class="tb-lista">' +
                    d.cierre.pasos.map(function (p) {
                        return '<a href="' + esc(p.pagina) + '"' + (p.nota ? ' title="' + esc(p.nota) + '"' : "") + "><span>" + esc(p.texto) + "</span>" + (p.hecho ? sello("ok", "Listo") : sello("aviso", p.duda ? "? " + p.sello : p.sello || p.nota || "Falta")) + "</a>";
                    }).join("") + "</div></div>" : "") +
                '<div class="ui-tarjeta" id="tb-efirmas-emp"><p class="tb-titulo">e.firma y sellos</p><span class="ui-skel" style="width:70%"></span></div>' +
                '<div class="ui-tarjeta"><p class="tb-titulo">Próximos vencimientos</p><div class="tb-lista">' +
                    (d.vencimientos.length ? d.vencimientos.map(function (v) {
                        return "<div><span>" + esc(v.titulo) + "</span><small>" + esc(fecha(v.fecha)) + (v.dias >= 0 ? " · en " + v.dias + " días" : " · venció") + "</small></div>";
                    }).join("") : "<div><span>Nada próximo</span></div>") +
                '</div><p class="xml-tenue" style="font-size:12px;margin:8px 0 0">Fechas generales; revisa las de tu régimen.</p></div>' +
                // 25-nov-2026 (el dueño): aquí ya no se repite la lista de avisos de la empresa; viven en su ficha
                '<div class="ui-tarjeta"><p class="tb-titulo">Avisos</p><div class="tb-lista">' +
                    '<a href="/clientes/?editar=' + encodeURIComponent(empresa.rfc) + '&ficha=avisos" data-avisos-emp="' + esc(empresa.rfc) + '"><span>' +
                    (d.avisos.length ? "Ver los avisos de esta empresa" : "Sin avisos de esta empresa") + "</span><small>En su ficha ›</small></a>" +
                "</div></div>" +
            "</div>" +
            '<p class="xml-tenue" style="font-size:12px;margin-top:12px">' + esc(mes) + " según los XML guardados (vigentes y sin validar; notas de crédito restan). Es un estimado: el cálculo fino está en IVA y Conciliación.</p>";
        pintarEfirmasEmpresa(empresa.rfc);
    }

    /* ---------------------------------------------------------------- el primer cuadro
       19-nov-2026 (el dueño: «brinquito» al cargar): el tablero se arma con varias respuestas (pasos, resumen, tabla) y cada
       una empujaba lo de abajo. Mientras llega lo primero queda invisible (main.tb-cargando, ocupa su lugar) y se descubre
       de una vez. Si algo tarda más de 5 s, se descubre igual. */
    var cargando = { pasos: true, vista: true };
    function descubrir(que) {
        if (que) cargando[que] = false;
        if (cargando.pasos || cargando.vista) return;
        var m = document.querySelector("main.tb-cargando"); if (m) m.classList.remove("tb-cargando");
    }
    setTimeout(function () { cargando.pasos = cargando.vista = false; descubrir(); }, 5000);

    /* ---------------------------------------------------------------- vistas */
    function verVista(v) {
        E.vista = v; guardarVista(v);
        document.querySelectorAll("#tb-vista [data-vista]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.vista === v)); });
        $("tb-despacho").hidden = v !== "despacho";
        $("tb-empresa").hidden = v !== "empresa";
        Promise.resolve(v === "despacho" ? cargarDespacho() : cargarEmpresa()).catch(function () { /* cada una enseña su error */ })
            .then(function () { descubrir("vista"); });
    }
    $("tb-vista").addEventListener("click", function (e) { var b = e.target.closest("[data-vista]"); if (b) verVista(b.dataset.vista); });
    // «Ver los avisos de esta empresa» (vista de una empresa): a su ficha o, sin el módulo Clientes, a la campana (avi-2)
    document.addEventListener("click", function (e) {
        var a = e.target.closest("[data-avisos-emp]");
        if (a && Fiscontable.abrirAvisos) { e.preventDefault(); verAvisos(a.dataset.avisosEmp); }
    });
    ["tb-resumen", "tb-cierre"].forEach(function (id) {
        if ($(id)) $(id).addEventListener("click", function (e) {
            var b = e.target.closest("[data-filtro]"); if (!b) return;
            filtrarIndicador(b.dataset.filtro);
        });
    });

    function recientes() {
        var cat = Fiscontable.catalogo || [];
        var rec = Fiscontable.recientes().slice(0, 6).map(function (c) { return cat.filter(function (m) { return m.clave === c; })[0]; })
            .filter(function (m) { return m && Fiscontable.permitido(m); });
        $("inicio-recientes").hidden = !rec.length;
        $("inicio-recientes-lista").innerHTML = rec.map(function (m) { return '<a href="' + esc(m.url) + '">' + esc(m.nombre) + "</a>"; }).join("");
    }

    /* ---------------------------------------------------------------- «Configura tu cuenta» (sección 8) */
    async function pasosCuenta() {
        var oculto = false; try { oculto = localStorage.getItem("fc-pasos-oculto") === "1"; } catch (e) { /* nada */ }
        if (oculto) return;
        var d; try { d = await api("/api/inicio/pasos"); } catch (e) { return; }
        if (d.hechos >= d.total) return;
        var caja = $("tb-pasos");
        caja.innerHTML = '<div class="tb-pasos__cabeza"><b>Configura tu cuenta</b><span class="xml-tenue">' + d.hechos + " de " + d.total + "</span>" +
            '<span class="tb-pasos__barra"><span style="width:' + Math.round(d.hechos * 100 / d.total) + '%"></span></span>' +
            '<button type="button" class="ui-btn ui-btn--terciario ui-btn--28 tb-pasos__ocultar" id="tb-pasos-ocultar">Ocultar</button></div><ol>' +
            d.pasos.map(function (p) {
                var dentro = "<i>" + (p.hecho ? "✓" : "") + "</i><span>" + esc(p.titulo) + (p.detalle ? " <small>· " + esc(p.detalle) + "</small>" : "") + "</span>";
                var href = p.enlace || (p.accion === "perfil" ? "/configuracion/?seccion=perfil" : "#");
                return '<li class="' + (p.hecho ? "tb-paso--hecho" : "") + '">' + (p.hecho ? "<span>" + dentro + "</span>" : '<a href="' + esc(href) + '">' + dentro + "</a>") + "</li>";
            }).join("") + "</ol>";
        caja.hidden = false;
        $("tb-pasos-ocultar").addEventListener("click", function () { try { localStorage.setItem("fc-pasos-oculto", "1"); } catch (e) { /* nada */ } caja.hidden = true; });
    }

    var arrancado = false;
    document.addEventListener("fc:perfil", function (ev) {
        var p = ev.detail;
        var nombre = p && (p.nombre || (p.correo || "").split("@")[0]);
        $("saludo").textContent = nombre ? "Hola, " + nombre.split(" ")[0] : "Bienvenido";
        if (!p || arrancado) { if (!p) { cargando.pasos = cargando.vista = false; descubrir(); } return; }
        arrancado = true;
        recientes();
        // 14-dic-2026: la cuenta de revisión ya no es «.invalid» (es demok31@fiscontable.app): la dice el servidor (es_revision)
        var revision = p.es_revision === true || /^demok31@fiscontable\.app$/i.test(p.correo || "");
        if (revision || p.viendo_como) descubrir("pasos");
        // Cuenta de revisión (Microsoft Store): en vez de «Configura tu cuenta», el recorrido «Conecta tu PC», que empieza solo
        // (barra.js, programarConectaPc; 11-dic-2026: antes era un recorrido por la pantalla)
        if (revision) {
            /* nada aquí: lo hace la barra */
        } else if (!p.viendo_como) {
            pasosCuenta().catch(function () { /* sin pasos */ }).then(function () { descubrir("pasos"); });
            // Cuentas nuevas: un recorrido por la pantalla, una sola vez (después queda en el botón «?» de cada módulo).
            // Espera a que el perfil esté completo para no encimarse con la ventana de bienvenida.
            var yaVio = true; try { yaVio = localStorage.getItem("fc-recorrido:bienvenida") === "1"; } catch (e) { /* nada */ }
            // Con una invitación pendiente a un despacho, primero la invitación: el recorrido sale ya dentro del despacho
            var invitado = !!(Fiscontable.invitacionPendiente && Fiscontable.invitacionPendiente());
            if (!yaVio && !invitado && p.rol !== "admin" && p.perfil_completo && Fiscontable.recorrido) setTimeout(function () {
                if (document.querySelector("dialog[open], .fc-tour, #fc-bloqueo-pantalla:not([hidden])")) return;
                Fiscontable.recorrido("bienvenida", ["Te damos la bienvenida a Fiscontable. Este recorrido muestra las partes principales de la pantalla; " +
                    "después, el botón «?» de cada módulo explica cómo se utiliza."]);
            }, 1500);
        }
        var e = p.empresa_activa;
        $("tb-vista-empresa").textContent = e ? (e.alias || e.rfc) : "Empresa activa";
        // 26-nov-2026: «Por empresa ›» de la campana llega con ?vista=despacho (Mis empresas, con su «Qué atender»)
        var pedida = new URLSearchParams(location.search).get("vista");
        verVista(pedida === "despacho" || pedida === "empresa" ? pedida : (vistaGuardada() || (e ? "empresa" : "despacho")));
    });
    window.addEventListener("fiscontable:empresa", function (ev) {
        var e = ev.detail;
        $("tb-vista-empresa").textContent = e ? (e.alias || e.rfc) : "Empresa activa";
        if (E.vista === "empresa") cargarEmpresa();
    });
    window.addEventListener("fiscontable:periodo", function () { if (E.vista === "empresa") cargarEmpresa(); });
})();
