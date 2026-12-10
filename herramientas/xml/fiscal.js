/*
 * herramientas/xml/fiscal.js — Marcas fiscales de los CFDI: para qué impuesto cuenta cada uno, cuánto y por qué.
 * Casi todo lo marcan las reglas (con su motivo); la persona revisa «Por revisar» y, si quiere, marca a mano
 * (una o varias) y le dice a Fiscontable que lo aprenda para el proveedor/cliente o la clave de producto.
 */
(function () {
    "use strict";
    var API = Fiscontable.API;
    var esc = Fiscontable.escapar;
    var $ = function (id) { return document.getElementById(id); };
    var MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
    var q = new URLSearchParams(location.search);
    var E = { cat: null, empresa: null, rfc: null, anio: null, mes: null, lado: q.get("lado") === "recibidos" ? "recibidos" : "emitidos",
              datos: null, filtro: q.get("filtro") === "revisar" ? "revisar" : "todos", sel: new Set(), buscar: "",
              // (pase 52) dónde se busca («mes», «anio», «abiertos»), el «¿Por qué?» elegido (o «__texto» + lo escrito) y, fuera de
              // «Este mes», lo que contestó el servidor (/buscar: las filas de varios meses, cuántas se pueden marcar, los motivos)
              alcance: "mes", porque: "", porqueTexto: "", multi: null };

    async function api(ruta, opciones) {
        var r = await fetch(API + ruta, Object.assign({ credentials: "include" }, opciones || {}));
        if (!r.ok) throw new Error(await Fiscontable.leerError(r));
        return r.json();
    }
    function enviar(ruta, metodo, cuerpo) { return api(ruta, { method: metodo, headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) }); }
    function m(v) { return (v < 0 ? "−$" : "$") + Math.abs(Number(v) || 0).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
    function aviso(t, mal) { if (window.Fiscontable && Fiscontable.avisoBien && Fiscontable.avisoBien($("aviso"), t, mal ? false : undefined)) return; var a = $("aviso"); a.innerHTML = t || ""; a.className = "isn-aviso" + (mal ? " isn-aviso--error" : ""); a.hidden = !t; }
    function nombre(imp) { return (E.cat && E.cat.impuestos[imp]) || imp; }

    /* ------------------------------------------------------------ inicio */
    /* 1-dic-2026 (pase 47, el dueño: «quedarnos con lo que ya tenemos en otros módulos, unificarlos»). La empresa y el mes son
       los de la barra de arriba (Fiscontable.empresaActiva y periodoActivo), como en Administración de XML y Conciliación:
       cambiarlos allá recarga esta página (eventos «fiscontable:empresa» y «fiscontable:periodo») y se recuerdan igual. Ya no
       hay selector propio. Un enlace que trae empresa o mes (…?rfc=&anio=&mes=, desde el detalle de la factura, el IVA,
       Impuestos estatales o Administración de XML) los pone como los de arriba y los quita de la dirección; si no se puede
       (esa empresa no es de tu directorio), se queda lo que diga la barra. */
    function mesDeUrl() {
        var anio = q.get("anio"), mes = q.get("mes") || (q.get("meses") || "").split(",")[0].slice(-2);
        return /^\d{4}$/.test(anio || "") && +mes >= 1 && +mes <= 12 ? anio + "-" + ("0" + (+mes)).slice(-2) : null;
    }
    async function iniciar() {
        if (!(await Fiscontable.exigirModulo("marcas"))) return;
        try { E.cat = await api("/api/fiscal/catalogos"); } catch (e) { aviso(esc(e.message), true); return; }
        var activa = await Fiscontable.empresaActiva(), periodo = await Fiscontable.periodoActivo();
        var pedida = (q.get("rfc") || q.get("empresa") || "").toUpperCase(), pedido = mesDeUrl();
        if (pedida && (!activa || activa.rfc !== pedida)) {
            try { await Fiscontable.elegirEmpresa(pedida); activa = await Fiscontable.empresaActiva(); } catch (e) { /* se queda la activa */ }
        }
        if (pedido && pedido !== periodo) {
            try { await Fiscontable.elegirPeriodo(pedido); periodo = await Fiscontable.periodoActivo(); } catch (e) { /* se queda el de arriba */ }
        }
        if (q.get("rfc") || q.get("empresa") || q.get("anio") || q.get("mes") || q.get("meses")) Fiscontable.url({ rfc: null, empresa: null, anio: null, mes: null, meses: null });
        eventos();
        if (Fiscontable.alVolver) Fiscontable.alVolver(revisarCandado);
        if (q.get("uuid")) { E.buscar = q.get("uuid"); $("buscar").value = E.buscar; }      // desde el detalle de la factura
        ponerLado(E.lado, true);
        ponerFiltro(E.filtro, true);
        ponerContexto(activa, periodo);
        // Si cambias de empresa o de mes en la barra de arriba, la página se vuelve a cargar con eso
        window.addEventListener("fiscontable:empresa", function (e) { cerrarVentanas(); ponerContexto(e.detail, E.periodo); cargar(); });
        window.addEventListener("fiscontable:periodo", function (e) { cerrarVentanas(); ponerContexto(E.empresa, e.detail); cargar(); });
        await cargar();
        if (q.get("config") === "1") abrirConfig();          // desde Configuración → Impuestos por empresa
    }

    function ponerContexto(empresa, periodo) {
        E.empresa = empresa || null;
        E.rfc = (empresa && empresa.rfc) || null;
        E.periodo = /^\d{4}-\d{2}$/.test(periodo || "") ? periodo : null;
        E.anio = E.periodo ? +E.periodo.slice(0, 4) : null;
        E.mes = E.periodo ? +E.periodo.slice(5, 7) : null;
    }
    function cerrarVentanas() { $("modal-marcar").hidden = true; $("modal-config").hidden = true; }
    function nombreEmpresa() { return (E.empresa && (E.empresa.alias || E.empresa.nombre || E.empresa.rfc)) || E.rfc || ""; }

    // Sin empresa o sin mes en la barra de arriba: se dice cuál falta y un botón abre ese selector (el de arriba)
    function pintarSinContexto() {
        var caja = $("sin-contexto"), falta = !E.rfc ? "empresa" : !E.periodo ? "periodo" : "";
        $("ctx-movil").hidden = !E.rfc;
        $("ctx-movil").textContent = E.rfc ? nombreEmpresa() + " · " + E.rfc : "";
        caja.hidden = !falta;
        $("contenido").hidden = !!falta;
        if (!falta) return;
        caja.innerHTML = falta === "empresa"
            ? '<p class="ctx-vacio__titulo">¿De qué empresa?</p><p>Elígela en la barra de arriba. Marcas fiscales trabaja con la empresa y el mes de la barra.</p>' +
              '<div class="ctx-vacio__acciones"><button type="button" class="xml-btn xml-btn--primario" data-elegir="fc-btn-empresa">Elegir empresa</button></div>'
            : '<p class="ctx-vacio__titulo">¿De qué mes?</p><p>Elige el mes en la barra de arriba. Marcas fiscales trabaja un mes a la vez: el de la barra.</p>' +
              '<div class="ctx-vacio__acciones"><button type="button" class="xml-btn xml-btn--primario" data-elegir="fc-btn-periodo">Elegir mes</button></div>';
    }

    /* ------------------------------------------------------------ datos */
    async function cargar(quieto) {
        E.sel.clear();
        var turno = E.turno = (E.turno || 0) + 1;          // si cambian la empresa o el mes a media carga, cuenta la última
        pintarSinContexto();
        if (!E.rfc || !E.periodo) { E.datos = null; pintar(); return; }
        if (!quieto) $("tbody").innerHTML = '<tr><td colspan="8" class="xml-vacio">Calculando…</td></tr>';
        var datos = null;
        try { datos = await api("/api/fiscal/" + encodeURIComponent(E.rfc) + "/mes?anio=" + E.anio + "&mes=" + E.mes + "&lado=" + E.lado); }
        catch (e) { if (turno === E.turno) aviso(esc(e.message), true); }
        if (turno !== E.turno) return;
        E.datos = datos;
        if (E.alcance !== "mes") { E.multi = null; pintar(); await buscarVarios(quieto); return; }
        pintar();
    }

    /* ------------------------------------------------------------ buscar en varios meses (pase 52) */
    /* «Todo el año» y «Todos los meses abiertos» los busca el servidor (/api/fiscal/{rfc}/buscar: cada mes con las mismas reglas
       que «Este mes»; se guarda en memoria, así escribir en el buscador no vuelve a calcular el año). Con «Este mes» se filtra
       aquí, con la misma regla: indice(), palabras() y dice() = _indice, _palabras y _dice del servidor (modulos/fiscal/motor.py).
       10-dic-2026 (el dueño): los TEXTOS (conceptos y «¿Por qué?») por el PRINCIPIO de las palabras, sin mayúsculas ni acentos:
       «agua» toma «aguacate» y no «paraguas»; «ron» no toma «electrónica»; «agua natural» donde empiezan esas palabras. La regla
       «siempre que el concepto diga…» mira igual los conceptos. (revisión) Los DATOS que identifican (folio, nombre, RFC, UUID,
       clave SAT) se buscan en cualquier parte, como siempre: «23» encuentra el folio «123». comparable() es sin espacios. */
    function comparable(t) {
        return String(t == null ? "" : t).normalize("NFKD").replace(/[^\x00-\x7f]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    }
    function palabras(t) {
        return String(t == null ? "" : t).normalize("NFKD").replace(/[^\x00-\x7f]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
    }
    // ¿texto (campos en palabras() unidos con « | ») dice lo buscado (en palabras()) donde empieza una palabra?
    function dice(buscado, texto) { return !!buscado && (" " + texto).indexOf(" " + buscado) !== -1; }
    function motivosDe(f) {
        var salida = [];
        Object.keys(f.marcas || {}).forEach(function (k) {
            var x = f.marcas[k];
            if (x.origen !== "auto" && x.motivo && String(x.motivo).indexOf("Parcial: ") !== 0 && salida.indexOf(x.motivo) === -1) salida.push(x.motivo);
        });
        (f.conceptos || []).forEach(function (p) {
            Object.keys(p.m || {}).forEach(function (k) {
                var x = p.m[k];
                if (x.origen !== "auto" && x.motivo && salida.indexOf(x.motivo) === -1) salida.push(x.motivo);
            });
        });
        return salida;
    }
    // datos: folio, nombre, RFC, UUID y claves SAT (en cualquier parte); mot y conc: motivos y conceptos (principio de las palabras)
    function indice(f) {
        if (f._ind == null) {
            var c = f.contraparte || {}, datos = [f.folio || "", c.nombre || "", c.rfc || "", f.uuid || ""], conc = [];
            (f.conceptos || f.cpt || []).forEach(function (p) { datos.push(p.clave || ""); conc.push(p.descripcion || ""); });
            f._ind = { datos: datos.map(comparable).join("|"), mot: motivosDe(f).map(palabras).join(" | "), conc: conc.map(palabras).join(" | ") };
        }
        return f._ind;
    }
    // ¿algún concepto de la fila dice eso? Es lo que tomaría la regla «siempre que el concepto diga…»
    function diceConcepto(f, p) { return dice(p, indice(f).conc); }
    function criterio() {
        return { filtro: E.filtro, buscar: palabras(E.buscar), porque: E.porque && E.porque !== "__texto" ? comparable(E.porque) : "",
                 porqueTexto: E.porque === "__texto" ? palabras(E.porqueTexto) : "" };
    }
    function coincide(f, c) {
        var marcas = Object.keys(f.marcas).map(function (k) { return f.marcas[k]; });
        if (c.filtro === "revisar" && !f.revisar.length) return false;
        if (c.filtro === "cuentan" && !marcas.some(function (x) { return x.cuenta && x.base; })) return false;
        if (c.filtro === "no" && marcas.some(function (x) { return x.cuenta && x.base; })) return false;
        if (c.filtro === "mano" && !marcas.some(function (x) { return x.origen !== "auto"; })) return false;
        if (c.porque && motivosDe(f).map(comparable).indexOf(c.porque) === -1) return false;
        if (c.porqueTexto && !dice(c.porqueTexto, indice(f).mot)) return false;
        if (c.buscar) {
            var i = indice(f);
            if (i.datos.indexOf(c.buscar.replace(/ /g, "")) === -1 && !dice(c.buscar, i.conc) && !dice(c.buscar, i.mot)) return false;
        }
        return true;
    }
    function hayFiltro() { var c = criterio(); return E.filtro !== "todos" || !!c.buscar || !!c.porque || !!c.porqueTexto; }
    function varios() { return E.alcance !== "mes"; }

    async function buscarVarios(quieto) {
        if (!varios() || !E.rfc || !E.periodo) return;
        var turno = E.turnoB = (E.turnoB || 0) + 1;
        var de = [E.rfc, E.periodo, E.lado, E.alcance].join("|");          // (revisión) lo que se pidió: si ya es otra empresa, mes o lado, no se pinta
        E.buscando = true;
        if (!quieto) { $("tbody").innerHTML = '<tr><td colspan="9" class="xml-vacio">Buscando en ' + esc(textoAlcance()) + "…</td></tr>"; $("coinciden").hidden = true; }
        var p = new URLSearchParams({ anio: E.anio, mes: E.mes, lado: E.lado, alcance: E.alcance, filtro: E.filtro, buscar: E.buscar.trim() });
        if (E.porque === "__texto") p.set("buscar_porque_texto", E.porqueTexto.trim()); else if (E.porque) p.set("buscar_porque", E.porque);
        var d = null;
        try { d = await api("/api/fiscal/" + encodeURIComponent(E.rfc) + "/buscar?" + p.toString()); }
        catch (e) { if (turno === E.turnoB) aviso(esc(e.message), true); }
        if (turno !== E.turnoB) return;
        E.buscando = false;
        if (de !== [E.rfc, E.periodo, E.lado, E.alcance].join("|")) return;
        E.multi = d;
        pintar();
    }
    var esperaBusqueda = null;
    function alCambiarBusqueda() {
        if (!varios()) { pintarTabla(); return; }
        clearTimeout(esperaBusqueda);
        // (revisión) la N del botón es de la búsqueda anterior: se quita hasta que llegue la lista nueva (si no, borrar el buscador y
        // picar el botón enseguida marcaba todo el año diciendo «las 5 que coinciden»)
        E.buscando = true; E.coinciden = null;
        $("btn-coinciden").disabled = true;          // apagado, no escondido: la franja no cambia de alto a cada letra
        $("coinciden-texto").textContent = "Buscando en " + textoAlcance() + "…";
        esperaBusqueda = setTimeout(function () { buscarVarios(true); }, 300);
    }
    function textoAlcance() {
        return E.alcance === "anio" ? "todo " + E.anio : E.alcance === "abiertos" ? "todos los meses abiertos" : MESES[E.mes - 1] + " " + E.anio;
    }

    /* 26-nov-2026 (el dueño, k4: «lo cerré en la compu, fui en el celular y no se había cerrado»): al volver a la pestaña y cada
       90 s mientras se ve (Fiscontable.alVolver) se revisa si este mes se cerró o se abrió en otro equipo. La revisión es la tabla
       ligera de Configuración › Cierre de meses; el mes completo (que lee toda la biblioteca) solo se vuelve a pedir si cambió, sin
       «Calculando…». Con una ventana abierta o facturas seleccionadas espera a la siguiente vez. */
    async function revisarCandado() {
        if (!E.rfc || !E.datos || E.sel.size || !$("modal-marcar").hidden || !$("modal-config").hidden) return;
        var rfc = E.rfc, anio = E.anio, mes = E.mes, d;
        try { d = await api("/api/fiscal/cierres?anio=" + anio); } catch (e) { return; }
        if (rfc !== E.rfc || anio !== E.anio || mes !== E.mes || !E.datos || E.sel.size) return;
        var emp = (d.empresas || []).find(function (x) { return x.rfc === rfc; }), m = emp && emp.meses && emp.meses[mes - 1];
        if (m && !!m.cerrado !== !!E.datos.candado) await cargar(true);
    }

    function impuestosDelLado() {
        if (!E.datos) return [];
        var c = E.datos.config;
        if (E.lado === "recibidos") return ["isr", "iva", "diot"];
        return ["isr", "iva"].concat(c.prof ? ["prof"] : []).concat(c.alc ? ["alc"] : []);
    }

    function pintar() {
        var d = E.datos;
        $("paquete").textContent = d ? "Reglas: " + d.config.paquete + (d.config.personalizada ? " · con ajustes tuyos" : "") : "";
        pintarAvisos();
        pintarCandado();
        pintarTarjetas();
        // (pase 52) fuera de «Este mes» las tarjetas y la franja del mes cerrado son del mes de la barra: no se enseñan (cada mes
        // de la lista dice si está cerrado)
        $("tarjetas").hidden = varios();
        if (varios()) $("candado").hidden = true;
        var n = varios() ? (E.multi ? E.multi.por_revisar : 0) : d ? d.por_revisar : 0;
        $("n-revisar").textContent = n ? "(" + n + ")" : "";
        pintarPorque();
        pintarTabla();
    }

    // «Por qué»: los motivos (de lo marcado a mano y de las reglas) que hay en el mes o en el alcance, con cuántos CFDI
    function pintarPorque() {
        var lista = [];
        if (varios()) lista = (E.multi && E.multi.motivos) || [];
        else if (E.datos) {
            var cuenta = {};
            E.datos.filas.forEach(function (f) {
                motivosDe(f).forEach(function (mo) {
                    var k = comparable(mo);
                    if (!cuenta[k]) cuenta[k] = { motivo: mo, cfdi: 0 };
                    cuenta[k].cfdi++;
                });
            });
            lista = Object.keys(cuenta).map(function (k) { return cuenta[k]; })
                .sort(function (a, b) { return b.cfdi - a.cfdi || (comparable(a.motivo) < comparable(b.motivo) ? -1 : 1); });
        }
        var actual = E.porque, hay = !actual || actual === "__texto" || lista.some(function (x) { return x.motivo === actual; });
        if (!hay) lista = [{ motivo: actual, cfdi: 0 }].concat(lista);
        $("porque").innerHTML = '<option value="">Por qué: todos</option>' + lista.map(function (x) {
            return '<option value="' + esc(x.motivo) + '">' + esc(x.motivo.length > 60 ? x.motivo.slice(0, 58) + "…" : x.motivo) + " (" + x.cfdi + ")</option>";
        }).join("") + '<option value="__texto">Por qué: que diga…</option>';
        $("porque").value = actual;
        $("porque").title = actual && actual !== "__texto" ? actual : "El «¿Por qué?» de las marcas a mano y de las reglas";
        $("porque-texto").hidden = actual !== "__texto";
    }

    function pintarAvisos() {
        var caja = $("avisos-cancel"), lista = (E.datos && E.datos.avisos) || [];
        var iva = E.datos && !E.datos.candado ? ivaCambio() : "";          // (2-dic-2026) el del mes cerrado va en su franja
        caja.hidden = !lista.length && !iva;
        caja.innerHTML = iva + lista.map(function (a) {
            return "<div>⚠ Se cancelaron " + a.canceladas.length + " CFDI que se usaron en <b>" + esc(a.nombre) + " de " + MESES[a.mes - 1] + " " + a.anio + "</b>." +
                (a.presentada ? " Esa declaración ya está presentada: revisa si toca una complementaria." :
                 '<button type="button" data-actualizar="' + a.impuesto + '" data-anio="' + a.anio + '" data-mes="' + a.mes + '">Actualizar el cálculo</button>') + "</div>";
        }).join("");
    }

    /* 25-nov-2026, el dueño: «que no se pueda cerrar desde Marcas fiscales». Aquí solo se ve si el mes está cerrado o abierto;
       se cierra y se abre en Configuración › Cierre de meses (con PIN).
       1-dic-2026 (pase 47, el dueño: «para que se vea más limpio»): se quitó el botón «Cerrar o abrir en Configuración» y el
       enlace del aviso; queda dicho con palabras dónde se hace. La etiqueta trae el mes que se ve (el de la barra de arriba). */
    function pintarCandado() {
        var c = E.datos && E.datos.candado, b = $("btn-candado"), puede = !!(E.datos && E.datos.puede_cerrar);
        var mes = E.mes ? MESES[E.mes - 1] + " " + E.anio : "Mes";
        b.hidden = !E.datos;
        b.textContent = (c ? "🔒 " : "🔓 ") + mes + (c ? " · cerrado" : " · abierto");
        b.classList.toggle("fi-mes-estado--cerrado", !!c);
        b.title = c ? "Sus marcas ya no se cambian. Se abre en Configuración › Cierre de meses." : "Sus marcas se pueden cambiar. Se cierra en Configuración › Cierre de meses.";
        $("candado").hidden = !c;
        if (c) $("candado").innerHTML = "🔒 <b>" + MESES[E.mes - 1] + " " + E.anio + " está cerrado</b>" +
            // 26-nov-2026 (el dueño): al integrante el servidor ya no le dice quién lo cerró; sí desde cuándo
            (c.por.length ? ": ya se presentó " + esc(c.por.join(" y ")) + "." : (function () {
                var t = (c.quien ? "lo cerró " + esc(c.quien_nombre || c.quien) : "") + (c.en ? (c.quien ? " " : "") + "el " +
                    new Date(String(c.en).slice(0, 19) + "Z").toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" }) : "");
                return t ? " (" + t + ")." : ".";
            })()) +
            " Las marcas se ven pero no se cambian." +
            (puede ? " Si hay que corregir, se abre en Configuración › Cierre de meses."
                   : " Solo quien cierra los meses (en un despacho, el titular) lo puede abrir, en Configuración › Cierre de meses.") + congelado();
        document.body.classList.toggle("fi-cerrado", !!c);
    }

    // 23-nov-2026 (auditoría conc_visores-3): el mes cerrado se calcula con las marcas del cierre; se dice qué cambiaría
    // con las reglas y marcas de hoy y cuántos CFDI llegaron después (esos sí cuentan)
    function congelado() {
        var g = E.datos && E.datos.congelado;
        if (!g) return "";
        var cambios = g.cambios || [], html = "";
        if (cambios.length) {
            html += '<details class="fi-congelado"><summary>Con las reglas y marcas de hoy cambiarían ' + cambios.length + " marca(s) de este mes. " +
                "El mes se queda como se cerró.</summary><ul>" + cambios.slice(0, 50).map(function (x) {
                    return "<li><b>" + esc(x.folio || x.uuid.slice(0, 8)) + "</b> · " + esc((x.contraparte && (x.contraparte.nombre || x.contraparte.rfc)) || "") +
                        " · " + esc(x.nombre) + ": " + esc(x.antes) + " → " + esc(x.ahora) + (x.motivo ? " (" + esc(x.motivo) + ")" : "") + "</li>";
                }).join("") + (cambios.length > 50 ? "<li>… y " + (cambios.length - 50) + " más</li>" : "") + "</ul></details>";
        }
        if (g.nuevos) html += '<div class="fi-congelado">' + g.nuevos + " CFDI llegaron después de cerrar el mes: esos cuentan con las reglas de hoy.</div>";
        html += ivaCambio();
        return html;
    }

    // 2-dic-2026 (pase 48 C2, el dueño: «sí afecta, solo que entra en notificación» y «también aunque no esté cerrado»): el IVA
    // de un mes pasado no se congela; aquí llega el enlace del aviso «IVA de … cambió» y se dice en qué CFDI (el mismo
    // desplegable de las marcas del mes cerrado). Mes cerrado: dentro de su franja; declarado o vencido: con los avisos.
    function ivaCambio() {
        var iva = (E.datos && E.datos.iva_cambio) || [];
        if (!iva.length) return "";
        return '<details class="fi-congelado"><summary>El IVA de ' + iva.length + " CFDI de este mes cambió.</summary><ul>" +
            iva.slice(0, 50).map(function (x) {
                return "<li><b>" + esc(x.folio || x.uuid.slice(0, 8)) + "</b>" + (x.contraparte ? " · " + esc(x.contraparte) : "") +
                    ": " + m(x.antes[1]) + " → " + m(x.ahora[1]) + "</li>";
            }).join("") + (iva.length > 50 ? "<li>… y " + (iva.length - 50) + " más</li>" : "") + "</ul></details>";
    }

    function uso(imp) {
        return ((E.datos && E.datos.usos) || []).find(function (u) { return u.impuesto === imp && u.anio === E.anio && u.mes === E.mes; });
    }

    function pintarTarjetas() {
        var d = E.datos;
        if (!d) { $("tarjetas").innerHTML = ""; return; }
        var r = d.resumen, t = [];
        function tarjeta(titulo, valor, extra, boton) {
            return '<div class="fi-tarjeta"><small>' + titulo + "</small><b>" + valor + "</b>" + (extra ? "<span>" + extra + "</span>" : "") + (boton || "") + "</div>";
        }
        if (E.lado === "emitidos") {
            t.push(tarjeta("Ingresos para ISR", m(r.isr.base), r.isr.cfdi + " CFDI · " + (d.config.momento.isr === "cobrado" ? "cobrado" : "facturado")));
            t.push(tarjeta("IVA " + (d.config.momento.iva === "cobrado" ? "cobrado" : "facturado"), m(r.iva.base), r.iva.cfdi + " CFDI"));
            ["prof", "alc"].forEach(function (k) {
                if (!d.config[k]) return;
                var u = uso(k);
                t.push(tarjeta(k === "prof" ? "Base profesiones" : "Base alcohol", m(r[k].base), r[k].cfdi + " CFDI",
                    (u ? "<em>✓ En la declaración: " + m(u.base) + "</em>" : "") +
                    '<button type="button" data-usar="' + k + '">' + (u ? "Volver a usar" : "Usar en la declaración") + "</button>"));
            });
        } else {
            // Neto, con su amarre: de cuánto viene y cuánto no cuenta
            var desglose = function (x) {
                return x.no_cuenta ? '<span class="fi-desglose">de ' + m(x.bruto) + " en CFDI · −" + m(x.no_cuenta) + " no cuenta" +
                    (x.parciales ? " · " + x.parciales + " parcial" + (x.parciales === 1 ? "" : "es") : "") + "</span>" : "";
            };
            t.push(tarjeta("Deducible (ISR)", m(r.isr.base), r.isr.cfdi + " CFDI · " + (d.config.momento.isr === "cobrado" ? "pagado" : "facturado"), desglose(r.isr)));
            t.push(tarjeta("IVA acreditable", m(r.iva.base), r.iva.cfdi + " CFDI", desglose(r.iva)));
            t.push(tarjeta("Para la DIOT", m(r.diot.base), r.diot.cfdi + " CFDI pagados"));
        }
        t.push('<div class="fi-tarjeta' + (d.por_revisar ? " fi-tarjeta--alerta" : "") + '"><small>Por revisar</small><b>' + d.por_revisar + "</b><span>" +
               (d.por_revisar ? "lo demás ya quedó marcado" : "todo quedó marcado solo") + "</span>" +
               (d.por_revisar ? '<button type="button" data-ver-revisar="1">Ver</button>' : "") + "</div>");
        $("tarjetas").innerHTML = t.join("");
    }

    function visibles() {
        if (varios()) return (E.multi && E.multi.filas) || [];
        if (!E.datos) return [];
        var c = criterio();
        return E.datos.filas.filter(function (f) { return coincide(f, c); });
    }
    // ¿Se puede cambiar esa fila? (su mes está abierto)
    function cerradaF(f) { return varios() ? !!f.cerrado : !!(E.datos && E.datos.candado); }
    function ymDe(f) { return varios() ? f.anio + "-" + ("0" + f.mes).slice(-2) : E.periodo; }

    function detalleUrl(uuid) { return "/herramientas/xml/detalle/?rfc=" + encodeURIComponent(E.rfc) + "&uuid=" + encodeURIComponent(uuid) + "&desde=marcas"; }

    function celda(f, imp) {
        var x = f.marcas[imp];
        if (!x) return '<td class="fi-col-imp"><span class="fi-gris">—</span></td>';
        var mano = x.origen !== "auto" ? '<i class="fi-punto" title="' + (x.origen === "regla" ? "Regla de la empresa" : "Marcado manualmente") + '"></i>' : "";
        var clase = !x.cuenta ? "no" : x.pct < 100 ? "parcial" : "si";
        var texto = !x.cuenta ? "✗ No" : "✓ " + m(x.base * x.pct / 100) + (x.pct < 100 ? ' <small>' + (Math.round(x.pct * 100) / 100) + " %</small>" : "");
        var cerrado = cerradaF(f);
        return '<td class="fi-col-imp"><button type="button" class="fi-celda fi-celda--' + clase + '" data-celda="' + imp + '"' + (cerrado ? " disabled" : "") + ' title="' +
            esc(nombre(imp) + ": " + (x.motivo || "") + (cerrado ? " · Mes cerrado" : " · Toca para cambiar")) + '">' + texto + mano + "</button></td>";
    }

    function motivoCorto(f, imps) {
        var ley = f.contra_ley ? '<span class="fi-contra-ley" title="Lo marcaste a mano aunque la ley dice que no cuenta. Solo cambia esta factura.">⚠ A mano contra la ley: ' + esc(f.contra_ley) + "</span>" : "";
        if (f.revisar.length) return ley + '<span class="fi-rev">⚑ ' + esc(f.revisar[0]) + (f.revisar.length > 1 ? " (+" + (f.revisar.length - 1) + ")" : "") + "</span>";
        // El motivo que más dice: el de una marca a mano, si no el de la que no cuenta, si no el primero
        var ks = imps.filter(function (k) { return f.marcas[k]; });
        // (el «no» automático de alcohol es lo normal: no se repite en cada fila)
        var k = ks.find(function (k) { return f.marcas[k].origen !== "auto"; }) ||
                ks.find(function (k) { return !f.marcas[k].cuenta && !(k === "alc" && f.marcas[k].origen === "auto"); }) || ks[0];
        var x = k && f.marcas[k];
        if (!x) return "";
        return ley + (x.origen !== "auto" ? '<span class="fi-mano">' + (x.origen === "regla" ? "Regla · " : "A mano · ") + "</span>" : "") + esc(x.motivo || "");
    }

    function pintarTabla() {
        var filas = visibles(), imps = impuestosDelLado();
        var abiertas = filas.filter(function (f) { return !cerradaF(f); });
        var todas = abiertas.length && abiertas.every(function (f) { return E.sel.has(f.uuid); });
        $("thead").innerHTML = '<tr><th class="fi-col-sel"><input type="checkbox" id="sel-todas"' + (todas ? " checked" : "") + (abiertas.length ? "" : " disabled") + ' aria-label="Seleccionar todas"></th>' +
            "<th>Fecha</th><th>Folio</th><th>" + (E.lado === "emitidos" ? "Cliente" : "Proveedor") + '</th><th class="xml-num">Total</th>' +
            imps.map(function (k) { return '<th class="fi-col-imp">' + esc(nombre(k)) + "</th>"; }).join("") + "<th>Por qué</th></tr>";
        var meses = {};
        ((varios() && E.multi && E.multi.meses) || []).forEach(function (x) { meses[x.anio + "-" + x.mes] = x; });
        var ultimo = null;
        $("tbody").innerHTML = filas.map(function (f) {
            var cab = "";
            // (pase 52) fuera de «Este mes», un renglón por mes; el mes cerrado se ve pero no se cambia, y lo dice
            if (varios() && f.anio + "-" + f.mes !== ultimo) {
                ultimo = f.anio + "-" + f.mes;
                var mx = meses[ultimo] || {};
                cab = '<tr class="fi-mes-fila' + (f.cerrado ? " fi-mes-fila--cerrado" : "") + '"><td colspan="' + (6 + imps.length) + '">' + MESES[f.mes - 1] + " " + f.anio + " " +
                    "<small>" + (mx.coinciden != null ? mx.coinciden + (mx.coinciden === 1 ? " coincide" : " coinciden") : "") +
                    (f.cerrado ? " · 🔒 Mes cerrado: se ve pero no se cambia (se abre en Configuración › Cierre de meses)" : "") + "</small></td></tr>";
            }
            var cerrada = cerradaF(f);
            return cab + '<tr data-uuid="' + esc(f.uuid) + '" data-ym="' + esc(ymDe(f)) + '" class="' + (E.sel.has(f.uuid) && !cerrada ? "fi-sel " : "") + (f.cancelado ? "fi-cancelada " : "") +
                (cerrada && varios() ? "fi-fila-cerrada " : "") + (f.revisar.length ? "fi-fila-rev" : "") + '">' +
                '<td class="fi-col-sel"><input type="checkbox" data-check="' + esc(f.uuid) + '"' + (E.sel.has(f.uuid) && !cerrada ? " checked" : "") +
                (cerrada && varios() ? ' disabled title="Mes cerrado: no se cambia"' : "") + ' aria-label="Seleccionar"></td>' +
                '<td title="' + esc(f.como || "") + '">' + esc(f.fecha.slice(8, 10) + "/" + f.fecha.slice(5, 7)) + '<small class="fi-sub">' + esc(f.metodo || "") + "</small></td>" +
                // 24-nov-2026 (decisión E, revisión): sin target, como las demás tablas de facturas: clic = mini detalle (como hoy);
                // Ctrl/Cmd+clic o clic medio = otra pestaña (lo hace el navegador, es un enlace real)
                '<td><a class="fi-folio" href="' + detalleUrl(f.uuid) + '" title="Ver la factura (Ctrl+clic: en otra pestaña)">' + esc(f.folio || f.uuid.slice(0, 8)) + "</a>" + (f.tipo === "E" ? ' <span class="xml-sello">NC</span>' : "") + "</td>" +
                '<td class="fi-nombre" title="' + esc((f.contraparte.nombre || "") + " · " + (f.contraparte.rfc || "")) + '">' + esc(f.contraparte.nombre || "—") + "<small>" + esc(f.contraparte.rfc || "") + "</small></td>" +
                '<td class="xml-num">' + m(f.total) + "</td>" +
                imps.map(function (k) { return celda(f, k); }).join("") +
                '<td class="fi-motivo">' + motivoCorto(f, imps) + "</td></tr>";
        }).join("");
        $("sin-filas").hidden = filas.length > 0;
        $("sin-filas").textContent = varios() ? (!E.multi ? "" : (E.multi.meses || []).some(function (x) { return x.filas; }) ? "Nada con este filtro en " + textoAlcance() + "." :
                "No hay CFDI " + (E.lado === "emitidos" ? "emitidos ni cobrados" : "recibidos ni pagados") + " en " + textoAlcance() + ".") :
            !E.datos ? "" :
            E.datos.filas.length ? "Nada con este filtro." : "No hay CFDI " + (E.lado === "emitidos" ? "emitidos ni cobrados" : "recibidos ni pagados") + " en " + MESES[E.mes - 1] + " " + E.anio + ". Cárgalos en Administración de XML.";
        if (varios() && E.multi && E.multi.total > E.multi.mostradas) {
            $("sin-filas").hidden = false;
            $("sin-filas").className = "fi-tope";
            $("sin-filas").textContent = "Se ven " + E.multi.mostradas.toLocaleString("es-MX") + " de " + E.multi.total.toLocaleString("es-MX") +
                ". Acota la búsqueda para verlas todas; «Marcar todas las que coinciden» las toma todas.";
        } else $("sin-filas").className = "xml-vacio xml-vacio--tabla";
        pintarSeleccion();
        pintarCoinciden(filas);
    }

    // «Marcar todas las que coinciden (N)»: con un filtro o fuera de «Este mes». N = las que se pueden cambiar (meses abiertos)
    function cuantasCoinciden(filas) {
        if (varios()) return E.multi ? { n: E.multi.seleccionables, total: E.multi.total, cerradas: E.multi.solo_cerradas, meses: (E.multi.meses || []).filter(function (x) { return x.coinciden; }).length } : null;
        if (!E.datos) return null;
        var u = {};
        filas.forEach(function (f) { u[f.uuid] = 1; });
        var n = Object.keys(u).length;
        return E.datos.candado ? { n: 0, total: filas.length, cerradas: n, meses: 1 } : { n: n, total: filas.length, cerradas: 0, meses: 1 };
    }
    /* (revisión) La regla «siempre que el concepto diga…» solo mira el texto de los conceptos; el buscador también encuentra por
       folio, nombre, RFC, UUID, clave y «¿Por qué?». Cuántas de las que se van a marcar lo dicen EN EL CONCEPTO (las que la regla
       tomaría): con la lista completa se cuenta aquí; si la lista vino cortada, la cuenta del servidor (solo para el texto buscado).
       null = aquí no se sabe (el servidor lo revisa al aplicar y no marca nada si ninguna lo dice). */
    function dicenEnConcepto(texto) {
        var p = palabras(texto);
        if (!p) return 0;
        if (varios() && E.multi && E.multi.total > E.multi.mostradas)
            return p === palabras(E.buscar) && E.multi.por_concepto != null ? E.multi.por_concepto : null;
        var u = {};
        (E.coincidenFilas || []).forEach(function (f) { if (diceConcepto(f, p)) u[f.uuid] = 1; });
        return Object.keys(u).length;
    }
    function pintarNotaTexto() {
        if (!E.mk || !E.mk.lote) return;
        var t = $("mk-texto").value.trim(), n = comparable(t).length >= 3 ? dicenEnConcepto(t) : null, de = E.mk.lote.n.toLocaleString("es-MX");
        E.mk.dicen = n;
        $("mk-texto-nota").classList.toggle("fi-siempre__nota--no", n === 0);
        var una = E.mk.lote.n === 1;
        $("mk-texto-nota").textContent = (n == null ? "" :
            n === 0 ? (una ? "No lo dice en el concepto: la regla no la tomaría. " : "Ninguna de las " + de + " lo dice en el concepto: la regla no tomaría ninguna. ") :
            n === E.mk.lote.n ? (una ? "Lo dice en el concepto. " : "Las " + de + " lo dicen en el concepto. ") :
            "Lo dicen en el concepto " + n.toLocaleString("es-MX") + " de las " + de + ". ") +
            "La regla solo mira el concepto: palabras que empiecen así.";
    }
    function pintarCoinciden(filas) {
        var c = cuantasCoinciden(filas), caja = $("coinciden");
        caja.hidden = !c || !(hayFiltro() || varios()) || (!c.total && !varios());
        E.coinciden = null;
        E.coincidenFilas = filas.filter(function (f) { return !cerradaF(f); });
        if (caja.hidden) return;
        if (varios() && E.buscando) { $("coinciden-texto").textContent = "Buscando en " + textoAlcance() + "…"; $("btn-coinciden").disabled = true; return; }
        var t;
        if (!c.total) t = "Nada coincide en " + textoAlcance() + ".";
        else if (!c.n) t = c.cerradas + (c.cerradas === 1 ? " factura coincide" : " facturas coinciden") + " en " + textoAlcance() + ", pero " +
            (c.cerradas === 1 ? "está en un mes cerrado: no se cambia." : "están en meses cerrados: no se cambian.");
        else {
            t = c.n.toLocaleString("es-MX") + (c.n === 1 ? " factura coincide" : " facturas coinciden") + " en " + textoAlcance() +
                (varios() && c.meses ? " (" + c.meses + (c.meses === 1 ? " mes" : " meses") + ")" : "");
            if (c.cerradas) t += " · " + c.cerradas + (c.cerradas === 1 ? " está" : " están") + " en " + (c.cerradas === 1 ? "un mes cerrado y no se cambia" : "meses cerrados y no se cambian");
        }
        $("coinciden-texto").textContent = t;
        var b = $("btn-coinciden");
        b.textContent = "Marcar todas las que coinciden (" + c.n.toLocaleString("es-MX") + ")";
        // (revisión) en «Solo consulta» el servidor no deja marcar: se dice cuántas coinciden y no se ofrece el botón
        var consulta = !!(Fiscontable.soloConsulta && Fiscontable.soloConsulta());
        b.hidden = !c.n || consulta;
        b.disabled = !c.n || consulta;
        E.coinciden = consulta ? null : c;
    }

    function pintarSeleccion() {
        var n = E.sel.size;
        $("seleccion").hidden = !n || (!varios() && !!(E.datos && E.datos.candado));
        $("sel-n").textContent = n + (n === 1 ? " seleccionada" : " seleccionadas");
    }

    /* ------------------------------------------------------------ marcar: una casilla o varias facturas */
    function fila(uuid, ym) {
        var lista = varios() ? ((E.multi && E.multi.filas) || []) : ((E.datos && E.datos.filas) || []);
        return lista.find(function (f) { return f.uuid === uuid && (!ym || ymDe(f) === ym); }) || lista.find(function (f) { return f.uuid === uuid; });
    }

    function prepararModal(uuids, imp, ym, lote) {
        E.mk = { uuids: uuids, imp: imp, cuenta: null, ym: ym || null, lote: lote || null };
        var imps = impuestosDelLado(), una = !lote && uuids.length === 1 ? fila(uuids[0], ym) : null;
        $("mk-para").hidden = !!imp;
        $("mk-imp").innerHTML = '<option value="*">Todos (' + imps.map(nombre).join(", ") + ")</option>" +
            imps.map(function (k) { return '<option value="' + k + '">' + nombre(k) + "</option>"; }).join("");
        $("mk-titulo").textContent = lote ? "¿Cuentan las " + lote.n.toLocaleString("es-MX") + " que coinciden?" :
            imp ? "¿Cuenta para " + nombre(imp) + "?" : uuids.length === 1 ? "¿Cuenta esta factura?" : "¿Cuentan estas " + uuids.length + " facturas?";
        $("mk-de").innerHTML = una ? "<b>" + esc(una.folio || una.uuid.slice(0, 8)) + "</b> · " + esc(una.contraparte.nombre || "") + " · " + m(una.total) :
            lote ? esc(lote.resumen) + "<br><small>Todas las que coinciden, no solo las que se ven. Las marcadas a mano, las de meses cerrados y lo que dice la ley no se cambian.</small>" : "";
        $("mk-de").hidden = !una && !lote;
        var x = imp && una && una.marcas[imp];
        $("mk-ahora").innerHTML = x ? "Ahora: <b>" + (x.cuenta ? "sí cuenta" + (x.pct < 100 ? " (" + (Math.round(x.pct * 100) / 100) + " %)" : "") : "no cuenta") + "</b>" +
            (x.motivo ? " — " + esc(x.motivo) : "") + (x.origen === "manual" ? " · lo marcaste a mano" : x.origen === "regla" ? " · regla de la empresa" : " · automático") : "";
        $("mk-ahora").hidden = !x;
        $("mk-ahora").classList.toggle("fi-mk__ahora--ley", !!(x && x.ley));
        if (x && x.ley) $("mk-ahora").innerHTML += "<br>⚖ Es regla de ley: si la marcas que sí cuenta, solo cambia esta factura y queda un aviso.";
        // Por concepto: una factura recibida con varios conceptos
        var conc = una && E.lado === "recibidos" && una.conceptos && una.conceptos.length > 1 && (!imp || imp === "isr" || imp === "iva") ? una.conceptos : null;
        E.mk.conceptos = conc;
        $("mk-prov-clave").hidden = !(una && E.lado === "recibidos");
        $("mk-lista").innerHTML = conc ? conc.map(function (p) {
            var k = imp || "isr", pm = p.m[k] || { pct: 100 };
            return '<label class="fi-mk__concepto"><input type="checkbox" data-concepto="' + p.idx + '"' + (pm.pct > 0 ? " checked" : "") + ' data-pct="' + pm.pct + '">' +
                "<span>" + esc(p.descripcion || "Concepto") + "<small>Clave " + esc(p.clave) + (pm.pct > 0 && pm.pct < 100 ? " · cuenta " + pm.pct + " %" : "") +
                (p.sugerencia ? " · <em>" + esc(p.sugerencia) + "</em>" : "") + "</small></span><b>" + m(p.importe) + "</b></label>";
        }).join("") : "";
        $("mk-pct").value = x && x.cuenta && x.pct < 100 && !(una && una.conceptos && una.conceptos.length > 1) ? Math.round(x.pct * 100) / 100 : "";
        $("mk-motivo").value = x && x.origen === "manual" ? (x.motivo || "") : "";
        $("mk-contra").textContent = E.lado === "emitidos" ? "Siempre con este cliente" : "Siempre con este proveedor";
        document.querySelector('input[name="siempre"][value=""]').checked = true;
        document.querySelector(".fi-mk__siempre").open = false;
        // (pase 52) marcar todas las que coinciden: la regla que se ofrece es por texto del concepto; con una o varias seleccionadas,
        // las de siempre (proveedor o cliente, clave, proveedor con clave)
        $("mk-solo").textContent = lote ? "No, solo estas" : "No, solo esta vez";
        $("mk-op-contra").hidden = !!lote;
        $("mk-op-clave").hidden = !!lote;
        if (lote) $("mk-prov-clave").hidden = true;
        $("mk-op-texto").hidden = !lote;
        // (revisión) se propone lo buscado solo si alguna de las que coinciden lo dice en el concepto (si coinciden por folio, RFC…,
        // se deja vacío para que la persona escriba el texto del concepto)
        $("mk-texto").value = lote && dicenEnConcepto(E.buscar.trim().slice(0, 80)) !== 0 ? E.buscar.trim().slice(0, 80) : "";
        pintarNotaTexto();
        document.querySelectorAll('input[name="atras"]').forEach(function (r) { r.checked = false; });
        $("mk-atras-no").textContent = "No, solo de " + (E.mes ? MESES[E.mes - 1].toLowerCase() + " " + E.anio : "este mes") + " en adelante";
        $("mk-atras").hidden = true;
        $("mk-auto").hidden = !(una && (imp ? x && x.origen === "manual" : imps.some(function (k) { return una.marcas[k] && una.marcas[k].origen === "manual"; })));
        $("mk-error").hidden = true;
        elegirCuenta(null);
        $("modal-marcar").hidden = false;
    }
    function elegirCuenta(v) {
        E.mk.cuenta = v;
        document.querySelectorAll(".fi-mk__si-no [data-cuenta]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.cuenta === v)); });
        $("mk-pct-caja").hidden = v !== "1" || !!E.mk.conceptos;
        $("mk-conceptos").hidden = !(E.mk.conceptos && v === "1");
        if (v === "1" && !$("mk-pct").value && (E.mk.imp || $("mk-imp").value) === "alc" && E.datos) $("mk-pct").value = E.datos.config.alcohol_pct;
        $("mk-aplicar").disabled = v == null;
        $("mk-aplicar").title = v == null ? "Primero elige si cuentan o no" : "";   // 22-nov-2026 (barrido de botones): dice por qué
    }
    function abrirMarcar() { prepararModal(Array.from(E.sel), null); }
    function abrirCelda(uuid, imp, ym) { prepararModal([uuid], imp, ym); }
    function abrirCoinciden() {
        var c = E.coinciden;
        if (!c || !c.n || (varios() && E.buscando)) return;
        var partes = [textoAlcance().charAt(0).toUpperCase() + textoAlcance().slice(1), E.lado === "emitidos" ? "emitidas" : "recibidas"];
        if (E.buscar.trim()) partes.push("búsqueda «" + E.buscar.trim() + "»");
        if (E.porque === "__texto" && E.porqueTexto.trim()) partes.push("el por qué dice «" + E.porqueTexto.trim() + "»");
        else if (E.porque && E.porque !== "__texto") partes.push("por qué «" + E.porque + "»");
        var f = document.querySelector('[data-filtro="' + E.filtro + '"]');
        if (E.filtro !== "todos" && f) partes.push(f.textContent.replace(/\(\d+\)/, "").trim().toLowerCase());
        prepararModal([], null, null, { n: c.n, resumen: partes.join(" · ") });
    }
    // «¿Que se haga así siempre?»: con cualquier regla se pregunta «¿También hacia atrás?» (sin respuesta de fábrica)
    function alElegirSiempre() {
        var v = (document.querySelector('input[name="siempre"]:checked') || {}).value || "";
        $("mk-atras").hidden = !v;
        if (v === "concepto_texto") $("mk-texto").focus();
    }

    function errorMarca(t) { $("mk-error").textContent = t; $("mk-error").hidden = false; }
    async function aplicarMarca() {
        if (!E.mk || E.mk.cuenta == null) return;
        var imp = E.mk.imp || $("mk-imp").value, imps = imp === "*" ? impuestosDelLado() : [imp];
        var siempre = document.querySelector('input[name="siempre"]:checked').value;
        if (siempre === "contraparte") siempre = E.lado === "emitidos" ? "cliente" : "proveedor";
        // (pase 52) «¿También hacia atrás?»: «No» guarda desde = el mes que se ve (la regla toma los CFDI emitidos de ese mes en adelante)
        var atras = (document.querySelector('input[name="atras"]:checked') || {}).value || "";
        if (siempre && !atras) { errorMarca("Elige si la regla también va hacia atrás."); return; }
        if (siempre === "concepto_texto" && comparable($("mk-texto").value).length < 3) { errorMarca("Escribe al menos 3 letras o números del concepto."); return; }
        // (revisión) el servidor tampoco la aprende: ninguna de las que se van a marcar lo dice en el concepto
        if (siempre === "concepto_texto" && E.mk.lote && dicenEnConcepto($("mk-texto").value) === 0) {
            errorMarca("Ninguna de las que coinciden dice «" + $("mk-texto").value.trim() + "» en el concepto: la regla no tomaría ninguna."); return; }
        var desde = siempre && atras === "no" ? E.periodo : null;
        if (E.mk.lote) return marcarCoinciden(imp, siempre === "concepto_texto" ? $("mk-texto").value.trim() : null, desde);
        var cuenta = E.mk.cuenta === "1";
        var pct = cuenta && !$("mk-pct-caja").hidden && $("mk-pct").value !== "" ? +$("mk-pct").value : null;
        // Si desmarcó conceptos: va por concepto (lo que cuenta conserva su %, p. ej. restaurante 8.5 %)
        var conceptos = null;
        if (cuenta && E.mk.conceptos) {
            var cajas = Array.from(document.querySelectorAll("#mk-lista [data-concepto]"));
            if (cajas.some(function (c) { return !c.checked; })) {
                conceptos = {};
                cajas.forEach(function (c) { conceptos[c.dataset.concepto] = c.checked ? (pct != null ? pct : (+c.dataset.pct > 0 ? +c.dataset.pct : 100)) : 0; });
                if (!cajas.some(function (c) { return c.checked; })) { cuenta = false; conceptos = null; }
            }
        }
        // el mes que se cambia: el de la barra; fuera de «Este mes», el de la fila (una casilla) o ninguno (varias seleccionadas: los
        // meses cerrados se quedan como se cerraron, como siempre)
        var ym = varios() ? E.mk.ym : E.periodo;
        var cuerpo = { uuids: E.mk.uuids, cuenta: cuenta, pct: conceptos ? null : pct, motivo: $("mk-motivo").value.trim() || null, siempre: siempre || null,
                       anio: ym ? +ym.slice(0, 4) : null, mes: ym ? +ym.slice(5, 7) : null, desde: desde };
        $("mk-aplicar").disabled = true;
        var rfc = E.rfc;          // (revisión del pase 47) la empresa de estas facturas: si cambian la de la barra a media vuelta, no se mezcla
        try {
            var aprendidas = 0;
            for (var i = 0; i < imps.length; i++) {
                var porConcepto = conceptos && (imps[i] === "isr" || imps[i] === "iva");
                var r = await enviar("/api/fiscal/" + encodeURIComponent(rfc) + "/marcar", "POST",
                    Object.assign({ impuesto: imps[i] }, cuerpo, porConcepto ? { conceptos: conceptos } : {}));
                aprendidas += r.reglas;
            }
            $("modal-marcar").hidden = true;
            aviso("Guardado: " + (cuenta ? "sí cuenta" : "no cuenta") + (imp === "*" ? "" : " para " + esc(nombre(imp))) + " en " + cuerpo.uuids.length + " factura(s)." +
                  (aprendidas ? " Fiscontable lo hará así siempre en esta empresa" + (desde ? " de " + MESES[E.mes - 1].toLowerCase() + " " + E.anio + " en adelante" : ", también hacia atrás") +
                   " (lo ves o quitas en ⚙ Reglas)." : "") +
                  (r && r.aviso_cerrados ? " " + esc(r.aviso_cerrados) : ""));
            E.sel.clear();
            cargar();
        } catch (e) { errorMarca(e.message); $("mk-aplicar").disabled = false; }
    }

    // (pase 52) «Marcar todas las que coinciden»: el servidor vuelve a buscar con el mismo filtro y alcance y marca TODAS (no solo las
    // que se ven, sin el tope de 3,000); dice cuántas ya estaban a mano, en meses cerrados o por ley
    async function marcarCoinciden(imp, reglaTexto, desde) {
        var cuenta = E.mk.cuenta === "1";
        var pct = cuenta && $("mk-pct").value !== "" ? +$("mk-pct").value : null;
        var cuerpo = { lado: E.lado, alcance: E.alcance, anio: E.anio, mes: E.mes, buscar: E.buscar.trim(), filtro: E.filtro,
                       buscar_porque: E.porque && E.porque !== "__texto" ? E.porque : "", buscar_porque_texto: E.porque === "__texto" ? E.porqueTexto.trim() : "",
                       impuesto: imp, cuenta: cuenta, pct: pct, motivo: $("mk-motivo").value.trim() || null, regla_texto: reglaTexto, desde: desde,
                       // (revisión) las que dice el título de esta ventana: si en el servidor ya no son esas, no marca nada y lo dice
                       esperadas: E.mk.lote.n };
        $("mk-aplicar").disabled = true;
        var rfc = E.rfc;
        try {
            var r = await enviar("/api/fiscal/" + encodeURIComponent(rfc) + "/marcar-coinciden", "POST", cuerpo);
            $("modal-marcar").hidden = true;
            var t = ["Listo: " + r.marcadas.toLocaleString("es-MX") + (r.marcadas === 1 ? " factura quedó" : " facturas quedaron") + " como «" + (cuenta ? "sí cuenta" : "no cuenta") + "»" +
                     (imp === "*" ? "" : " para " + nombre(imp)) + "."];
            if (r.a_mano) t.push(r.a_mano + (r.a_mano === 1 ? " ya estaba marcada a mano y no se cambió." : " ya estaban marcadas a mano y no se cambiaron."));
            if (r.cerradas) t.push(r.cerradas + (r.cerradas === 1 ? " está en un mes cerrado y no se cambió." : " están en meses cerrados y no se cambiaron."));
            if (r.ley) t.push(r.ley + (r.ley === 1 ? " sigue lo que dice la ley." : " siguen lo que dice la ley."));
            if (r.reglas) t.push("Fiscontable lo hará así siempre que el concepto diga «" + reglaTexto + "»" +
                                 (r.regla_dicen != null && r.regla_dicen < E.mk.lote.n ? " (de estas lo dicen en el concepto " + r.regla_dicen.toLocaleString("es-MX") + ")" : "") +
                                 (desde ? ", de " + MESES[E.mes - 1].toLowerCase() + " " + E.anio + " en adelante" : ", también hacia atrás") + " (lo ves o quitas en ⚙ Reglas).");
            if (r.aviso_cerrados) t.push(r.aviso_cerrados);
            aviso(esc(t.join(" ")));
            E.sel.clear();
            cargar();
        } catch (e) {
            errorMarca(e.message); $("mk-aplicar").disabled = false;
            // la lista cambió (409): no se marcó nada; se vuelve a leer por detrás y ya no se puede aplicar con la cuenta vieja
            if (/La lista cambió/.test(e.message)) { $("mk-aplicar").disabled = true; $("mk-aplicar").title = "La lista cambió: cierra y vuelve a revisar"; cargar(true); }
        }
    }

    async function automaticoDelModal() {
        try {
            var ym = varios() ? E.mk.ym : E.periodo;
            var r = await enviar("/api/fiscal/" + encodeURIComponent(E.rfc) + "/automatico", "POST", { uuids: E.mk.uuids, impuesto: E.mk.imp || null,
                anio: ym ? +ym.slice(0, 4) : null, mes: ym ? +ym.slice(5, 7) : null });
            $("modal-marcar").hidden = true;
            aviso("Volvió a lo automático." + (r && r.aviso_cerrados ? " " + esc(r.aviso_cerrados) : ""));
            cargar();
        } catch (e) { $("mk-error").textContent = e.message; $("mk-error").hidden = false; }
    }

    async function marcarRevisado() {
        try {
            await enviar("/api/fiscal/" + encodeURIComponent(E.rfc) + "/marcar", "POST", { uuids: Array.from(E.sel), impuesto: "revisado", cuenta: true,
                anio: varios() ? null : E.anio, mes: varios() ? null : E.mes });
            aviso("Listo: ya no salen como «Por revisar».");
            E.sel.clear();
            cargar();
        } catch (e) { aviso(esc(e.message), true); }
    }

    async function volverAutomatico() {
        if (!(await Fiscontable.preguntar("Esos CFDI vuelven a lo que dicen las reglas (se quita lo marcado manualmente). Las reglas aprendidas se quedan."))) return;
        try {
            await enviar("/api/fiscal/" + encodeURIComponent(E.rfc) + "/automatico", "POST", { uuids: Array.from(E.sel), anio: varios() ? null : E.anio, mes: varios() ? null : E.mes });
            E.sel.clear();
            aviso("Volvieron a lo automático.");
            cargar();
        } catch (e) { aviso(esc(e.message), true); }
    }

    /* ------------------------------------------------------------ usar en la declaración */
    async function usar(imp, anio, mes) {
        anio = anio || E.anio; mes = mes || E.mes;
        var base = E.datos.resumen[imp].base;
        if (!(await Fiscontable.preguntar("Se llena " + nombre(imp).toLowerCase() + " de " + MESES[mes - 1] + " " + anio + " en Impuestos estatales con la base de " + m(base) +
                     " (" + E.datos.resumen[imp].cfdi + " CFDI).\n\nNo se presenta nada todavía."))) return;
        try {
            var r = await enviar("/api/fiscal/" + encodeURIComponent(E.rfc) + "/usar", "POST", { impuesto: imp, anio: anio, mes: mes });
            aviso("Listo: " + esc(nombre(imp)) + " de " + MESES[mes - 1] + " " + anio + " quedó con A = " + m(r.base) + ". " +
                  '<a class="xml-enlace" href="/herramientas/isn/estatal.html?i=' + imp + "&empresa=" + encodeURIComponent(E.rfc) + '">Abrir la declaración →</a>');
            cargar();
        } catch (e) { aviso(esc(e.message), true); }
    }

    /* ------------------------------------------------------------ reglas de la empresa */
    async function abrirConfig() {
        if (!E.rfc) return;
        var d = E.datos;
        if (!d) {
            // Sin mes en la barra de arriba (o si el mes no cargó): las reglas son de la empresa, no del mes. Se leen con el mes
            // anterior, solo para saber su configuración (no se enseña nada de ese mes).
            var h = new Date(); h.setDate(1); h.setMonth(h.getMonth() - 1);
            try { d = await api("/api/fiscal/" + encodeURIComponent(E.rfc) + "/mes?anio=" + h.getFullYear() + "&mes=" + (h.getMonth() + 1) + "&lado=" + E.lado); }
            catch (e) { aviso(esc(e.message), true); return; }
        }
        var c = d.config;
        $("cf-titulo").textContent = "Reglas · " + nombreEmpresa();
        $("cf-paquete").textContent = "Paquete por su régimen" + (c.regimen ? " (" + c.regimen + ")" : "") + ": " + c.paquete + ".";
        var momentos = [["isr", "ISR"], ["iva", "IVA"], ["prof", "Profesiones"], ["alc", "Alcohol"]];
        $("cf-momentos").innerHTML = momentos.map(function (x) {
            return "<label>" + x[1] + '<select data-momento="' + x[0] + '"><option value="cobrado"' + (c.momento[x[0]] === "cobrado" ? " selected" : "") +
                ">Cobrado / pagado (flujo)</option><option value=\"facturado\"" + (c.momento[x[0]] === "facturado" ? " selected" : "") + ">Facturado (devengado)</option></select></label>";
        }).join("");
        $("cf-prof").checked = !!c.prof;
        $("cf-alc").checked = !!c.alc;
        $("cf-alc-pct").value = c.alcohol_pct;
        $("cf-reglas").innerHTML = Object.keys(E.cat.reglas_generales).map(function (k) {
            return '<label class="isn-check"><input type="checkbox" data-regla="' + k + '"' + (c.reglas[k] ? " checked" : "") + "> " + esc(E.cat.reglas_generales[k]) + "</label>";
        }).join("");
        $("cf-error").hidden = true;
        $("modal-config").hidden = false;
        pintarAprendidas();
    }
    async function pintarAprendidas() {
        try {
            var reglas = await api("/api/fiscal/" + encodeURIComponent(E.rfc) + "/reglas");
            // 10-dic-2026 (el dueño): cada regla es de un lado y se dice («Recibidas · Clave …», «Emitidas · Cliente …»)
            var tipos = { proveedor: "Proveedor", cliente: "Cliente", clave: "Clave", proveedor_clave: "Proveedor + clave",
                          concepto_texto: "concepto que diga" };
            var lados = { recibidos: "Recibidas", emitidos: "Emitidas" };
            var decision = function (x) { return x.cuenta ? "cuenta" + (x.pct != null && x.pct !== 100 ? " al " + (+x.pct) + " %" : "") : "no cuenta"; };
            $("cf-aprendidas").innerHTML = reglas.length ? reglas.map(function (r) {
                // (pase 52) «desde junio 2026» = la regla es de ese mes en adelante; sin él, también hacia atrás
                var desde = /^\d{4}-\d{2}/.test(r.desde || "") ? " · <em>desde " + MESES[+r.desde.slice(5, 7) - 1].toLowerCase() + " " + r.desde.slice(0, 4) + "</em>" : "";
                // (revisión) lo que decía antes de ese mes sigue valiendo para los CFDI anteriores: se dice
                var antes = desde && r.antes && r.antes.length ? " · <small>antes: " + esc(decision(r.antes[r.antes.length - 1])) + "</small>" : "";
                var lado = esc(lados[r.lado] || r.lado || "") + " · ";
                // (revisión) una regla por clave de antes valía para los dos lados y su clave sale en CFDI del otro: se dice
                var otro = r.aviso === "otro_lado" ? ' · <small class="fi-aprendida__aviso">Antes también valía en ' + (r.lado === "emitidos" ? "Recibidas" : "Emitidas") +
                    ", donde hay CFDI con esta clave: ahí ya no se aplica. Si la quieres ahí, márcala también de ese lado.</small>" : "";
                var que = r.tipo === "concepto_texto" ? "<b>" + lado + tipos[r.tipo] + " «" + esc(r.nombre || r.valor) + "»</b>" :
                    "<b>" + lado + (tipos[r.tipo] || esc(r.tipo)) + " " + esc(r.valor) + "</b>" + (r.nombre ? " · " + esc(r.nombre) : "");
                return '<div class="fi-aprendida"><span>' + que + " → " + nombre(r.impuesto) + ": " +
                    esc(decision(r)) + (r.motivo ? " · " + esc(r.motivo) : "") + desde + antes + otro +
                    '</span><button type="button" data-borrar-regla="' + r.id + '" title="Olvidar esta regla">×</button></div>';
            }).join("") : '<p class="isn-nota">Todavía no hay. Cuando marques algo con «¿Siempre así?», aparece aquí.</p>';
        } catch (e) { $("cf-aprendidas").textContent = e.message; }
    }
    async function guardarConfig(restablecer) {
        var cuerpo = { momento: {}, reglas: {}, prof: $("cf-prof").checked, alc: $("cf-alc").checked, alcohol_pct: +$("cf-alc-pct").value };
        document.querySelectorAll("[data-momento]").forEach(function (s) { cuerpo.momento[s.dataset.momento] = s.value; });
        document.querySelectorAll("[data-regla]").forEach(function (c) { cuerpo.reglas[c.dataset.regla] = c.checked; });
        if (restablecer) cuerpo = { restablecer: true };
        try {
            var r = await enviar("/api/fiscal/" + encodeURIComponent(E.rfc) + "/config", "PUT", cuerpo);
            $("modal-config").hidden = true;
            aviso((restablecer ? "Se volvió al paquete de su régimen." : "Reglas guardadas.") + (r && r.aviso_cerrados ? " " + esc(r.aviso_cerrados) : ""));
            cargar();
        } catch (e) { $("cf-error").textContent = e.message; $("cf-error").hidden = false; }
    }

    /* ------------------------------------------------------------ eventos */
    function ponerLado(l, inicio) {
        E.lado = l;
        document.querySelectorAll("[data-lado]").forEach(function (b) { b.setAttribute("aria-selected", b.dataset.lado === l ? "true" : "false"); });
        if (!inicio) cargar();
    }
    function ponerFiltro(f, inicio) {
        E.filtro = f;
        document.querySelectorAll("[data-filtro]").forEach(function (b) { b.setAttribute("aria-pressed", b.dataset.filtro === f ? "true" : "false"); });
        if (inicio) return;
        if (varios()) buscarVarios(); else pintarTabla();
    }
    function eventos() {
        // «Elegir empresa» / «Elegir mes» del aviso de arriba: abre el selector de la barra (el clic no sigue, para que no lo cierre)
        $("sin-contexto").addEventListener("click", function (e) {
            var b = e.target.closest("[data-elegir]"), de = b && document.getElementById(b.dataset.elegir);
            if (!de) return;
            e.stopPropagation();
            de.click();
        });
        document.querySelectorAll("[data-lado]").forEach(function (b) { b.addEventListener("click", function () { ponerLado(b.dataset.lado); }); });
        document.querySelectorAll("[data-filtro]").forEach(function (b) { b.addEventListener("click", function () { ponerFiltro(b.dataset.filtro); }); });
        $("buscar").addEventListener("input", function () { E.buscar = this.value; alCambiarBusqueda(); });
        // (pase 52) dónde buscar y «Por qué»
        $("alcance").addEventListener("change", function () {
            E.alcance = this.value; E.multi = null; E.sel.clear();
            if (varios()) { pintar(); buscarVarios(); } else pintar();
        });
        $("porque").addEventListener("change", function () {
            E.porque = this.value;
            $("porque-texto").hidden = E.porque !== "__texto";
            if (E.porque === "__texto") $("porque-texto").focus();
            $("porque").title = E.porque && E.porque !== "__texto" ? E.porque : "El «¿Por qué?» de las marcas a mano y de las reglas";
            alCambiarBusqueda();
        });
        $("porque-texto").addEventListener("input", function () { E.porqueTexto = this.value; alCambiarBusqueda(); });
        $("btn-coinciden").addEventListener("click", abrirCoinciden);
        document.querySelectorAll('input[name="siempre"]').forEach(function (r) { r.addEventListener("change", alElegirSiempre); });
        $("mk-texto").addEventListener("input", pintarNotaTexto);
        $("mk-texto").addEventListener("focus", function () { var r = document.querySelector('input[name="siempre"][value="concepto_texto"]'); if (!r.checked) { r.checked = true; alElegirSiempre(); } });
        document.querySelectorAll('input[name="atras"]').forEach(function (r) { r.addEventListener("change", function () { $("mk-error").hidden = true; }); });
        $("tbody").addEventListener("click", function (e) {
            var tr = e.target.closest("tr[data-uuid]"); if (!tr) return;
            var c = e.target.closest("[data-celda]");
            if (c) { if (!c.disabled) abrirCelda(tr.dataset.uuid, c.dataset.celda, tr.dataset.ym); return; }
            var u = tr.dataset.uuid, chk = tr.querySelector("[data-check]");
            if (!e.target.closest("[data-check]") && e.target.closest("button, a")) return;
            if (chk.disabled) return;                       // (pase 52) fila de un mes cerrado: no se selecciona
            if (E.sel.has(u)) E.sel.delete(u); else E.sel.add(u);
            // la misma factura puede salir en dos meses (una PPD): se marcan sus renglones de meses abiertos
            document.querySelectorAll('#tbody tr[data-uuid="' + u + '"]').forEach(function (t) {
                var k = t.querySelector("[data-check]");
                if (k.disabled) return;
                t.classList.toggle("fi-sel", E.sel.has(u));
                k.checked = E.sel.has(u);
            });
            pintarSeleccion();
        });
        $("thead").addEventListener("change", function (e) {
            if (e.target.id !== "sel-todas") return;
            visibles().forEach(function (f) { if (cerradaF(f)) return; if (e.target.checked) E.sel.add(f.uuid); else E.sel.delete(f.uuid); });
            pintarTabla();
        });
        $("tarjetas").addEventListener("click", function (e) {
            var b = e.target.closest("[data-usar]"); if (b) usar(b.dataset.usar);
            if (e.target.closest("[data-ver-revisar]")) ponerFiltro("revisar");
        });
        $("avisos-cancel").addEventListener("click", function (e) {
            var b = e.target.closest("[data-actualizar]"); if (!b) return;
            usar(b.dataset.actualizar, +b.dataset.anio, +b.dataset.mes);
        });
        $("btn-marcar").addEventListener("click", abrirMarcar);
        $("btn-revisado").addEventListener("click", marcarRevisado);
        $("btn-auto").addEventListener("click", volverAutomatico);
        $("btn-limpiar").addEventListener("click", function () { E.sel.clear(); pintarTabla(); });
        $("mk-cancelar").addEventListener("click", function () { $("modal-marcar").hidden = true; });
        $("mk-aplicar").addEventListener("click", aplicarMarca);
        $("mk-imp").addEventListener("change", function () { if (E.mk) elegirCuenta(E.mk.cuenta); });
        document.querySelectorAll(".fi-mk__si-no [data-cuenta]").forEach(function (b) { b.addEventListener("click", function () { elegirCuenta(b.dataset.cuenta); }); });
        $("mk-auto").addEventListener("click", automaticoDelModal);
        $("btn-config").addEventListener("click", abrirConfig);
        // si la ventana de Configuración › Cierre de meses se abre encima de esta página por otro camino y se cierra, el mes se
        // vuelve a leer (pudo cerrarse o abrirse); aquí ya no hay botón que la abra (revisión del pase 47: no se quitó el aviso)
        window.addEventListener("fiscontable:config", function (ev) { if (ev.detail && ev.detail.seccion === "cierres") cargar(true); });
        $("cf-cancelar").addEventListener("click", function () { $("modal-config").hidden = true; });
        $("cf-guardar").addEventListener("click", function () { guardarConfig(false); });
        $("cf-restablecer").addEventListener("click", async function () { if (await Fiscontable.preguntar("¿Volver al paquete de su régimen? Lo aprendido se queda.")) guardarConfig(true); });
        $("cf-aprendidas").addEventListener("click", async function (e) {
            var b = e.target.closest("[data-borrar-regla]"); if (!b) return;
            try {
                var r = await api("/api/fiscal/" + encodeURIComponent(E.rfc) + "/reglas/" + b.dataset.borrarRegla, { method: "DELETE" });
                if (r && r.aviso_cerrados) aviso("Regla borrada. " + esc(r.aviso_cerrados));
                pintarAprendidas(); cargar();
            }
            catch (err) { $("cf-error").textContent = err.message; $("cf-error").hidden = false; }
        });
        document.querySelectorAll(".xml-modal").forEach(function (mo) { mo.addEventListener("click", function (e) { if (e.target === mo) mo.hidden = true; }); });
        document.addEventListener("keydown", function (e) { if (e.key === "Escape") { $("modal-marcar").hidden = true; $("modal-config").hidden = true; } });
    }

    document.addEventListener("DOMContentLoaded", iniciar);
})();
