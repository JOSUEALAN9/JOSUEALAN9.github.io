/**
 * visores-panel.js — El módulo nuevo de Visores (15-nov, maqueta aprobada): una empresa, un año y cinco pestañas.
 *   Resumen · SAT contra tus XML · Facturas · Nómina · Cambios.
 * Todo sale de GET /api/visores/panel (modulos/visores/panel.py): la última lectura de cada visor del SAT para ese año.
 * «Leer ahora» pide el visor de facturas y el de nómina del patrón (solo consulta, con la e.firma guardada).
 * La gráfica y las tarjetas de tus XML siguen en visores.js; las lecturas con sus capturas, en visores-sat.js (Cambios).
 * 3-dic-2026 (pase 48 I, el dueño: «así, como en Descarga masiva»): junto a «Leer ahora ▾», el selector «Contraseña | e.firma»
 * (assets/js/comun/acceso-sat.js); «Leer ahora» usa lo elegido (antes, «Facturas / Nómina con contraseña» en el menú). Con
 * Contraseña es un visor a la vez (pide captcha). Se recuerda por persona (acceso_visores).
 * 3-dic-2026 (pase 48 J): «Leer este visor» (Cambios, visores-sat.js) usa ese MISMO selector: window.FcVisoresAcceso.
 */
(function () {
    "use strict";
    var API = Fiscontable.API, esc = Fiscontable.escapar;
    var $ = function (id) { return document.getElementById(id); };
    var P = { empresa: null, datos: null, vista: "resumen", cruce: 0, celda: 0, reloj: null, tablas: {} };
    var VISTAS = ["resumen", "cruce", "facturas", "nomina", "cambios"];
    var NOMBRE_VISOR = { facturas: "facturas", nomina_patron: "nómina del patrón" };
    // 3-dic-2026 (pase 48 I): cómo entrar al SAT en «Leer ahora»; P.llaves = lo guardado de la empresa (e.firma, contraseña)
    var acceso = window.FcAcceso ? FcAcceso.crear({ clave: "acceso_visores", alCambiar: function () { pintarAcceso(); respaldo(""); } }) : null;
    function conCiec() { return !!(acceso && acceso.valor() === "ciec"); }
    function pintarAcceso() {
        var ciec = conCiec(), dos = document.querySelector('#vn-leer-menu [data-leer="facturas,nomina_patron"]');
        if (dos) dos.hidden = ciec;
        $("vn-leer").title = ciec ? "Lee del SAT ahora, con la contraseña: un visor a la vez, pide captcha (solo consulta)"
            : "Lee del SAT ahora, con la e.firma guardada (solo consulta)";
        // 3-dic-2026 (pase 48 J): «Leer este visor» de Cambios va con lo mismo
        if ($("vs-leer")) $("vs-leer").title = ciec ? "Con la contraseña: pide captcha (solo consulta)" : "Con la e.firma guardada (solo consulta)";
    }

    function dinero(v) { return v == null ? "—" : "$" + Number(v).toLocaleString("es-MX", { maximumFractionDigits: 0 }); }
    function num(v) { return v == null ? "—" : Number(v).toLocaleString("es-MX"); }
    function cuando(iso) {
        if (!iso) return "";
        var x = new Date(/Z$/.test(iso) ? iso : iso + "Z");
        return isNaN(x) ? "" : x.toLocaleString("es-MX", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
    }
    function dia(iso) { var x = new Date(/Z$/.test(iso) ? iso : iso + "Z"); return isNaN(x) ? "" : x.toLocaleDateString("es-MX", { day: "numeric", month: "short" }); }
    function pill(texto, clase) { return '<span class="vn-pill vn-pill--' + clase + '">' + esc(texto) + "</span>"; }
    function vacio(titulo, texto) { return '<div class="vn-vacio"><b>' + esc(titulo) + "</b><span>" + esc(texto) + "</span></div>"; }
    async function api(ruta, op) {
        var r = await fetch(API + ruta, Object.assign({ credentials: "include" }, op || {}));
        if (!r.ok) throw new Error(await Fiscontable.leerError(r));
        return r;
    }
    function anio() { return Number($("vi-anio").value) || new Date().getFullYear(); }

    /* ---------- estado: cuándo se leyó y si hay una lectura en curso */
    function pintarEstado() {
        var d = P.datos, caja = $("vn-estado");
        if (!d) { caja.innerHTML = ""; return; }
        var curso = (d.en_curso || []).filter(function (x) { return Number(x.ejercicio) === d.anio; });
        if (curso.length) {
            caja.innerHTML = '<span class="vn-punto vn-punto--curso"></span>Leyendo ' + curso.map(function (x) { return NOMBRE_VISOR[x.visor] || x.visor; }).join(" y ") +
                " en el SAT… puedes seguir trabajando; se actualiza solo.";
            $("vn-leer").disabled = true; $("vn-leer-caja").classList.add("vn-leer--ocupado");
            return;
        }
        $("vn-leer").disabled = false; $("vn-leer-caja").classList.remove("vn-leer--ocupado");
        var partes = [], f = d.lecturas.facturas, n = d.lecturas.nomina_patron;
        if (f) partes.push("facturas el " + cuando(f.terminada || f.creada));
        if (n) partes.push("nómina el " + cuando(n.terminada || n.creada));
        var punto = !partes.length ? "nada" : "bien";
        caja.innerHTML = '<span class="vn-punto vn-punto--' + punto + '"></span>' + (partes.length ? "Leído del SAT: " + partes.join(" · ") : "Todavía no se lee el visor del SAT de " + d.anio + " para esta empresa: pulsa «Leer ahora».");
    }

    /* ---------- Resumen */
    function cifra(titulo, valor, nota, clase, vista) {
        return '<button type="button" class="vi-cifra vi-cifra--btn"' + (vista ? ' data-ir="' + vista + '"' : "") + "><small>" + esc(titulo) + "</small><b>" + esc(valor) + "</b><span" + (clase ? ' class="' + clase + '"' : "") + ">" + nota + "</span></button>";
    }
    function notaXml(lado) {
        if (!lado || !lado.xml) return "tus XML: sin cruce todavía";
        var dn = lado.xml.vigentes - lado.vigentes;
        if (lado.xml.parcial) return "tus XML: " + num(lado.xml.vigentes) + " · no comparable (el SAT cuenta solo una parte)";   // 17-nov
        if (!lado.xml.meses_con_diferencia) return "tus XML: cuadra";
        return "tus XML: " + num(lado.xml.vigentes) + (dn ? " (" + (dn > 0 ? "+" : "") + dn + ")" : "") + " · " + lado.xml.meses_con_diferencia + " mes(es) con diferencia";
    }
    function pintarResumen() {
        var d = P.datos, r = d.resumen, h = "";
        if (!r.emitidas && !r.recibidas && !r.nomina) {
            $("vn-resumen").innerHTML = '<div style="grid-column:1/-1">' + vacio("Sin lecturas del SAT para " + d.anio, "Pulsa «Leer ahora»: Fiscontable entra a los visores del SAT y aquí sale lo que dice el SAT junto a tus XML.") + "</div>";   // (revisión 3-dic) sin «con la e.firma»: puede ser con contraseña
            return;
        }
        var bien = function (x) { return x && x.xml && !x.xml.meses_con_diferencia ? "vn-bien" : "vn-ojo"; };
        var sinDatos = "La última lectura de facturas no trajo datos del SAT: dale «Leer ahora»";
        var lado = function (x, titulo) {
            if (!x) return "";
            if (x.sin_datos) return cifra(titulo, "Sin datos", esc(sinDatos), "vn-ojo", "cambios");
            return cifra(titulo, dinero(x.neto), esc(num(x.vigentes) + " facturas · " + notaXml(x)), bien(x), "cruce");
        };
        h += lado(r.emitidas, "Emitidas vigentes (SAT)") + lado(r.recibidas, "Recibidas vigentes (SAT)");
        if (r.emitidas && !r.emitidas.sin_datos) h += cifra("IVA trasladado (SAT)", dinero(r.emitidas.iva), "en tus facturas emitidas de ingreso", "", "facturas");
        if (r.nomina && (r.nomina.sueldos || r.nomina.asimilados)) {
            var rn = r.nomina, sin = (rn.sin_enterar >= 1 ? rn.sin_enterar : 0) + (rn.no_declarado || 0), mas = rn.de_mas || 0;
            h += cifra("Nómina (SAT)", dinero((rn.sueldos || 0) + (rn.asimilados || 0)),
                esc("ISR retenido " + dinero(rn.isr_retenido) + (sin >= 1 ? " · sin enterar " + dinero(sin) : mas >= 1 ? " · enterado de más " + dinero(mas) : " · lo declarado está enterado") +
                    (rn.por_declarar ? " · por declarar " + dinero(rn.por_declarar) : "")), sin >= 1 ? "vn-mal" : mas >= 1 ? "vn-ojo" : "vn-bien", "nomina");
        } else if (d.lecturas.facturas) {
            h += cifra("Nómina (SAT)", "—", "Sin lectura de nómina este año", "", "nomina");
        }
        $("vn-resumen").innerHTML = h;
    }

    // La marca de cada mes del cruce, en palabras (la misma en la pantalla y en «Esta tabla»)
    function textoMarca(f) {
        if (f.no_comparable) return "No comparable";          // 17-nov: el SAT cuenta solo una parte de las recibidas
        if (!f.diferencia) return "Cuadra";
        if (f.dif_vigentes < 0) return "Faltan " + Math.abs(f.dif_vigentes) + " XML";
        if (f.dif_vigentes > 0) return "Sobran " + f.dif_vigentes + " XML";
        return "Importe distinto";
    }
    /* 24-nov-2026 (decisión A del dueño, Avance 2): un solo «Descargar Excel» por pestaña; donde hay un reporte completo que el
       contador usa (el Excel del cruce, la copia de lo que leyó el visor), con dos opciones, como en Conciliación. «Esta tabla»
       la arma el servidor con la tabla que se ve (POST /api/visores/excel/tabla), con el encabezado y el nombre de siempre. */
    function botonesExcel(pantalla, atributoCompleto, tituloCompleto) {
        return '<span class="vn-excel" role="group" aria-label="Descargar Excel"><span class="vn-excel__t">Descargar Excel</span>' +
            '<button type="button" class="ui-btn ui-btn--secundario ui-btn--32" ' + atributoCompleto + ' title="' + esc(tituloCompleto) + '">Reporte completo</button>' +
            '<button type="button" class="ui-btn ui-btn--secundario ui-btn--32" data-excel-tabla="' + pantalla + '" title="Una hoja con la tabla que ves, como la ves">Esta tabla</button></span>';
    }
    async function excelTabla(pantalla, boton) {
        var t = P.tablas[pantalla];
        if (!t || !P.empresa || boton.disabled) return;
        var texto = boton.textContent;
        boton.disabled = true; boton.textContent = "Generando…";
        try {
            var r = await api("/api/visores/excel/tabla", { method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ rfc: P.empresa.rfc, anio: anio(), pantalla: pantalla, nombre: P.empresa.alias || P.empresa.nombre || "",
                    hoja: t.hoja, sub: t.sub || "", totales: true, vista: "Fiscontable",
                    columnas: t.columnas.map(function (c) { return { titulo: c[0], tipo: c[1] }; }),
                    filas: t.filas.map(function (f) { return f.map(function (v) { return v === undefined || v === null ? "" : v; }); }) }) });
            var nombre = (/filename="([^"]+)"/.exec(r.headers.get("Content-Disposition") || "") || [])[1] || "Visor.xlsx";
            Fiscontable.guardarArchivo(await r.blob(), nombre);
        } catch (e) { Fiscontable.toast(e.message); }
        boton.disabled = false; boton.textContent = texto;
    }

    /* ---------- SAT contra tus XML */
    function pintarCruce() {
        var c = P.datos.cruce, caja = $("vn-cruce");
        if (!c || !c.secciones || !c.secciones.length) { caja.innerHTML = vacio("Sin cruce todavía", "Sale cuando se lee el visor de facturas del SAT de este año."); return; }
        var s = c.secciones[Math.min(P.cruce, c.secciones.length - 1)];
        var seg = '<div class="ctx-segmento vn-seg" role="group" aria-label="Qué cruzar">' + c.secciones.map(function (x, i) {
            return '<button type="button" data-cruce="' + i + '" aria-pressed="' + (i === P.cruce) + '">' + esc(x.lado + " · " + x.tipo) + (x.diferencias ? " (" + x.diferencias + ")" : "") + "</button>";
        }).join("") + "</div>";
        var marca = function (f) { return pill(textoMarca(f), f.no_comparable || f.diferencia ? "ojo" : "bien"); };
        var ingreso = s.tipo === "Ingreso";
        P.tablas.cruce = { hoja: s.lado + " · " + s.tipo, sub: s.lado + " · " + s.tipo,
            columnas: [["Mes", "texto"], ["Vigentes SAT", "numero"], ["Vigentes tus XML", "numero"], ["Subtotal SAT", "moneda"], ["Subtotal tus XML", "moneda"],
                       ["IVA SAT", "moneda"], ["IVA tus XML", "moneda"]].concat(ingreso ? [["Papel de IVA", "moneda"]] : []).concat([["Resultado", "texto"]]),
            filas: s.filas.map(function (f) {
                return [f.nombre.charAt(0).toUpperCase() + f.nombre.slice(1), f.sat_vigentes, f.xml_vigentes, f.sat_subtotal, f.xml_subtotal, f.sat_iva, f.xml_iva]
                    .concat(ingreso ? [f.iva_papel] : []).concat([textoMarca(f)]);
            }) };
        caja.innerHTML = seg + (s.consejo ? '<p class="vs-cruce__consejo">' + esc(s.consejo) + "</p>" : "") +
            '<div class="vs-tabla__caja"><table class="vs-tabla"><thead><tr><th>Mes</th><th class="vs-num">Vigentes SAT</th><th class="vs-num">Tus XML</th>' +
            '<th class="vs-num">Subtotal SAT</th><th class="vs-num">Tus XML</th><th class="vs-num">IVA SAT</th><th class="vs-num">Tus XML</th>' +
            (s.tipo === "Ingreso" ? '<th class="vs-num">Papel de IVA</th>' : "") + "<th></th></tr></thead><tbody>" +
            s.filas.map(function (f) {
                return "<tr><td>" + esc(f.nombre.charAt(0).toUpperCase() + f.nombre.slice(1)) + '</td><td class="vs-num">' + num(f.sat_vigentes) + '</td><td class="vs-num">' + num(f.xml_vigentes) +
                    '</td><td class="vs-num">' + dinero(f.sat_subtotal) + '</td><td class="vs-num">' + dinero(f.xml_subtotal) + '</td><td class="vs-num">' + dinero(f.sat_iva) +
                    '</td><td class="vs-num">' + dinero(f.xml_iva) + "</td>" + (s.tipo === "Ingreso" ? '<td class="vs-num">' + dinero(f.iva_papel) + "</td>" : "") + "<td>" + marca(f) + "</td></tr>";
            }).join("") + "</tbody></table></div>" +
            '<div class="vn-acciones">' + botonesExcel("cruce", "data-cruce-excel", "Todas las hojas del cruce (emitidas, recibidas y nómina) con sus diferencias") + "</div>" +
            '<p class="vi-nota">' + esc(c.nota || "") + (s.parcial ? "" : " Faltan: descárgalos en Descarga masiva. Sobran: revisa si se cancelaron (Administración de XML).") + "</p>";
    }

    /* ---------- Facturas */
    function pintarFacturas() {
        var f = P.datos.facturas, caja = $("vn-facturas");
        if (!f.celdas.length) { caja.innerHTML = vacio("Sin lectura de facturas", "Pulsa «Leer ahora» para traer del SAT las emitidas y recibidas de " + P.datos.anio + "."); return; }
        var sel = f.celdas[Math.min(P.celda, f.celdas.length - 1)];
        var partes = function (c) {
            var m = c.metodos, x = [];
            if (m.PUE) x.push("PUE " + dinero(m.PUE.neto));
            if (m.PPD) x.push("PPD " + dinero(m.PPD.neto));
            if (!x.length) x.push(num(c.todos.vigentes) + " CFDI");
            return x.map(function (t) { return "<em>" + esc(t) + "</em>"; }).join("");
        };
        var html = '<div class="vn-matriz">' + f.celdas.map(function (c, i) {
            return '<button type="button" class="vn-celda" data-celda="' + i + '" aria-pressed="' + (c === sel) + '"><small>' + esc(c.lado + " · " + c.tipo) + "</small><b>" +
                esc(c.tipo === "Pago" ? num(c.todos.vigentes) + " CFDI" : dinero(c.todos.neto)) + "</b><span>" + partes(c) + "</span></button>";
        }).join("") + "</div>";
        var metodos = Object.keys(sel.metodos);
        html += '<div class="vn-sub"><h2>' + esc(sel.lado + " · " + sel.tipo) + "</h2><span class=\"vi-nota\" style=\"margin:0\">Por mes, como lo muestra el SAT (vigentes, sin IVA)</span></div>" +
            '<div class="vs-tabla__caja"><table class="vs-tabla"><thead><tr><th>Mes</th>' + metodos.map(function (m) {
                return '<th class="vs-num">' + esc(m === "Todos" ? "Todas" : m) + ' · núm.</th><th class="vs-num">' + esc(m === "Todos" ? "Todas" : m) + " · importe</th>";
            }).join("") + "</tr></thead><tbody>";
        var meses = {};
        metodos.forEach(function (m) { sel.metodos[m].meses.forEach(function (x) { (meses[x.mes] = meses[x.mes] || { nombre: x.nombre })[m] = x; }); });
        html += Object.keys(meses).sort(function (a, b) { return a - b; }).map(function (k) {
            var fila = meses[k];
            return "<tr><td>" + esc(fila.nombre.charAt(0).toUpperCase() + fila.nombre.slice(1)) + "</td>" + metodos.map(function (m) {
                var x = fila[m]; return '<td class="vs-num">' + (x ? num(x.vigentes) : "—") + '</td><td class="vs-num">' + (x ? dinero(x.neto) : "—") + "</td>";
            }).join("") + "</tr>";
        }).join("") + "</tbody></table></div>";
        P.tablas.facturas = { hoja: sel.lado + " · " + sel.tipo, sub: sel.lado + " · " + sel.tipo + " · como lo muestra el SAT (vigentes, sin IVA)",
            columnas: [["Mes", "texto"]].concat([].concat.apply([], metodos.map(function (m) {
                var t = m === "Todos" ? "Todas" : m; return [[t + " · núm.", "numero"], [t + " · importe", "moneda"]]; }))),
            filas: Object.keys(meses).sort(function (a, b) { return a - b; }).map(function (k) {
                var fila = meses[k];
                return [fila.nombre.charAt(0).toUpperCase() + fila.nombre.slice(1)].concat([].concat.apply([], metodos.map(function (m) {
                    var x = fila[m]; return x ? [x.vigentes, x.neto] : ["", ""]; })));
            }) };
        html += '<div class="vn-acciones">' + botonesExcel("facturas", 'data-excel="facturas"', "Todas las pantallas que leyó el visor de facturas del SAT, una hoja por pantalla") +
            (f.dudosas ? '<span class="vi-nota" style="margin:0">' + f.dudosas + " consulta(s) no terminaron de cargar en el SAT y no se usan.</span>" : "") + "</div>";
        caja.innerHTML = html;
    }

    /* ---------- Nómina */
    // 15-nov (pruebas 1 del dueño): tus XML separados en sueldos y asimilados, la diferencia del SAT con su signo (entre
    // paréntesis en el SAT = enteraste DE MÁS) y el Excel del SAT o por qué no salió.
    /* 19-nov (el dueño: «los meses no enterados deben decir no enterado en lugar de Cuadra»): lo retenido de un mes que ya
       venció (día 17 del mes siguiente) y el SAT no ve declarado también es «sin enterar»; lo que todavía no vence, «por declarar». */
    function tarjetaDiferencia(t) {
        var meses = function (l) { return (l || []).join(", "); };
        var extra = t.por_declarar ? " · por declarar " + dinero(t.por_declarar) : "";
        var noDecl = t.no_declarado || 0;
        if (t.sin_enterar >= 1 || noDecl >= 1)
            return cifra("Retenido sin enterar", dinero((t.sin_enterar >= 1 ? t.sin_enterar : 0) + noDecl), esc(
                (t.sin_enterar >= 1 ? "en " + meses(t.meses_sin_enterar) + ": revisa esos pagos" : "") +
                (noDecl >= 1 ? (t.sin_enterar >= 1 ? " · " : "") + "sin declarar en " + meses(t.meses_no_declarado) + " (ya venció)" : "") +
                (t.de_mas >= 1 ? " · enterado de más " + dinero(t.de_mas) : "") + extra), "vn-mal");
        if (t.de_mas >= 1)
            return cifra("Enterado de más", dinero(t.de_mas), esc("en " + meses(t.meses_de_mas) + ": pagaste más de lo retenido" + extra), "vn-ojo");
        return cifra("Retenido sin enterar", dinero(0), esc("lo declarado está enterado" + extra), "vn-bien");
    }
    /* 18-nov (el dueño: «imagina que me dé una diferencia por pagar; analizando las nóminas me va a decir duplicado y esta es la
       diferencia»): por cada mes con recibos repetidos, cuánto de la diferencia del SAT (retenido − enterado) son esos recibos
       y cuánto queda. Se marcan en Recibos de nómina; lo marcado «no es duplicado» ya no llega aquí. */
    function exacto(v) { return "$" + Number(v || 0).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
    function bloqueDuplicados(n) {
        var meses = n.meses.filter(function (f) { return f.duplicados; }), rv = n.revision || {};
        if (!meses.length) return rv.descartados ? '<p class="vi-nota">Sin recibos repetidos pendientes (' + num(rv.descartados) + " grupo(s) marcados «no es duplicado»).</p>" : "";
        var renglones = meses.map(function (f) {
            var d = f.duplicados, mes = f.nombre.charAt(0).toUpperCase() + f.nombre.slice(1);
            var rec = num(d.recibos_de_mas) + " recibo" + (d.recibos_de_mas === 1 ? " repetido" : "s repetidos"), frase, clase = "ojo", sello;
            if (d.diferencia_sat == null) { sello = "sin declarar"; frase = rec + " con " + exacto(d.isr) + " de ISR. El SAT todavía no ve declarado ese mes."; }
            else if (d.explica) { sello = "es la diferencia"; clase = "bien";
                frase = "La diferencia por pagar de <strong>" + exacto(d.diferencia_sat) + "</strong> es justo el ISR de " + rec + ". Al cancelar " + (d.recibos_de_mas === 1 ? "el que sobra" : "los que sobran") + " queda en $0.00."; }
            else if (d.diferencia_sat >= 1 && d.queda >= 1) { sello = "explica una parte";
                frase = "De <strong>" + exacto(d.diferencia_sat) + "</strong> de diferencia por pagar, <strong>" + exacto(d.isr) + "</strong> son de " + rec + "; quedan <strong>" + exacto(d.queda) + "</strong> por otra causa."; }
            else if (d.diferencia_sat >= 1) { sello = "más que la diferencia";
                frase = "La diferencia por pagar es de <strong>" + exacto(d.diferencia_sat) + "</strong> y hay " + rec + " con <strong>" + exacto(d.isr) + "</strong> de ISR: al cancelarlos quedarían " + exacto(-d.queda) + " enterados de más."; }
            else { sello = "sin diferencia";
                frase = rec + " con <strong>" + exacto(d.isr) + "</strong> de ISR. El SAT no marca diferencia por pagar: ese ISR ya se enteró" + (d.diferencia_sat <= -1 ? " (hay " + exacto(-d.diferencia_sat) + " enterados de más)" : "") + "."; }
            return "<li><b>" + esc(mes) + "</b>" + pill(sello, clase) + "<span>" + frase + "</span></li>";
        }).join("");
        var url = "/herramientas/xml/?vista=nomina&rfc=" + encodeURIComponent(P.empresa.rfc) + "&anio=" + anio() + "&meses=" + meses.map(function (f) { return String(f.mes).padStart(2, "0"); }).join(",") + "&duplicados=1";
        return '<section class="vn-dup" aria-label="Recibos repetidos"><h3>Recibos repetidos y la diferencia</h3>' +
            '<p class="vn-dup__sub">Mismo trabajador, fecha de pago, periodo e importes. El SAT cuenta el ISR de todos los recibos vigentes, aunque sean el mismo pago.</p>' +
            "<ul>" + renglones + "</ul>" +
            '<div class="vn-acciones"><a class="ui-btn ui-btn--primario ui-btn--32" href="' + esc(url) + '">Revisar y marcar duplicados</a>' +
            '<span class="vi-nota vn-dup__pie">' + (rv.confirmados ? num(rv.confirmados) + " ya marcado(s) «es duplicado», falta cancelarlos. " : "") +
            (rv.descartados ? num(rv.descartados) + " marcado(s) «no es duplicado» ya no cuentan. " : "") + "El detalle va también en el reporte completo de «SAT contra tus XML» (Descargar Excel), hoja «Recibos duplicados».</span></div></section>";
    }
    function pintarNomina() {
        var n = P.datos.nomina, caja = $("vn-nomina"), t = n.totales || {};
        if (!n.meses.length) { caja.innerHTML = vacio("Sin lectura de nómina", "Pulsa «Leer ahora» para traer del SAT la nómina del patrón de " + P.datos.anio + " (ISR retenido contra enterado, por mes)."); return; }
        var hayAsim = n.meses.some(function (f) { return f.asimilados || f.xml_asimilados; });
        var grupo = hayAsim && P.nomGrupo === "asimilados" ? "asimilados" : "sueldos";
        var html = '<div class="vi-tarjetas">' +
            cifra("Sueldos y salarios (SAT)", dinero(t.sueldos), esc((t.trabajadores_sueldos || 0) + " trabajadores en el mes con más"), "") +
            cifra("Asimilados (SAT)", dinero(t.asimilados), esc((t.trabajadores_asimilados || 0) + " personas en el mes con más"), "") +
            cifra("ISR retenido (SAT)", dinero(t.isr_retenido), esc("enterado " + dinero(t.isr_enterado)), "") +
            tarjetaDiferencia(t) + "</div>";
        if (hayAsim) html += '<div class="ctx-segmento vn-seg" role="group" aria-label="Qué nómina ver">' +
            [["sueldos", "Sueldos y salarios"], ["asimilados", "Asimilados"]].map(function (g) {
                return '<button type="button" data-nomgrupo="' + g[0] + '" aria-pressed="' + (g[0] === grupo) + '">' + g[1] + "</button>";
            }).join("") + "</div>";
        var difSat = function (d) {
            if (d == null) return '<td class="vs-num">—</td>';
            if (d >= 1) return '<td class="vs-num vs-dif" title="Retenido que el SAT no ve enterado">' + dinero(d) + "</td>";
            if (d <= -1) return '<td class="vs-num vn-de-mas" title="Enteraste más de lo retenido">−' + dinero(-d) + "</td>";
            return '<td class="vs-num">' + dinero(0) + "</td>";
        };
        var hayMixto = null;          // 17-nov: un mes que cuadra porque el SAT cuenta en sueldos el ISR de asimilados de quien también cobró sueldo
        html += '<div class="vs-tabla__caja"><table class="vs-tabla"><thead><tr><th rowspan="2">Mes</th><th colspan="3">SAT</th><th colspan="3">Tus recibos (XML)</th></tr>' +
            '<tr><th class="vs-num">ISR retenido</th><th class="vs-num">Enterado</th><th class="vs-num">Diferencia</th>' +
            '<th class="vs-num">ISR retenido</th><th class="vs-num">Contra el SAT</th><th></th></tr></thead><tbody>' +
            n.meses.map(function (f) {
                var x = f[grupo] || null, xml = f["xml_" + grupo], dx = f["dif_xml_" + grupo], cu = f["cuadra_" + grupo];
                // 19-nov: la marca la arma el servidor (la misma del Excel del cruce): «Cuadra» solo si tus recibos = el SAT y
                // lo enterado = lo retenido; sin enterado, «Sin enterar» (ya venció) o «Por enterar» (todavía no)
                var res = f["resultado_" + grupo];
                var estado = res ? pill(res.texto, res.tono) :
                    cu == null ? (xml == null ? pill("sin recibos", "ojo") : (x ? "" : pill("sin SAT", "ojo"))) : cu ? pill(f.mixto ? "Cuadra *" : "Cuadra", "bien") : pill("No cuadra", "mal");
                if (f.mixto) hayMixto = f.mixto;
                return "<tr><td>" + esc(f.nombre.charAt(0).toUpperCase() + f.nombre.slice(1)) + "</td>" +
                    '<td class="vs-num">' + (x ? dinero(x.isr_retenido) : "—") + "</td>" +
                    '<td class="vs-num">' + (!x ? "—" : x.isr_enterado == null ? (res && /por enterar/i.test(res.texto) ? pill("por enterar", "info") : pill("sin enterar", "ojo")) : dinero(x.isr_enterado)) + "</td>" +
                    (x ? difSat(x.isr_enterado == null ? null : x.diferencia) : '<td class="vs-num">—</td>') +
                    '<td class="vs-num" title="' + esc((f["recibos_" + grupo] || 0) + " recibo(s)") + '">' + (xml == null ? "—" : dinero(xml)) + "</td>" +
                    '<td class="vs-num' + (dx != null && Math.abs(dx) >= 1 && xml != null && x ? " vs-dif" : "") + '">' + (dx == null || xml == null || !x ? "—" : dinero(dx)) + "</td>" +
                    "<td>" + estado + "</td></tr>";
            }).join("") + "</tbody></table></div>";
        P.tablas.nomina = { hoja: grupo === "asimilados" ? "Asimilados" : "Sueldos y salarios", sub: grupo === "asimilados" ? "Asimilados" : "Sueldos y salarios",
            columnas: [["Mes", "texto"], ["ISR retenido (SAT)", "moneda"], ["Enterado (SAT)", "moneda"], ["Diferencia (SAT)", "moneda"],
                       ["ISR retenido (tus recibos)", "moneda"], ["Tus recibos contra el SAT", "moneda"], ["Resultado", "texto"]],
            filas: n.meses.map(function (f) {
                var x = f[grupo] || null, xml = f["xml_" + grupo], dx = f["dif_xml_" + grupo], cu = f["cuadra_" + grupo], res = f["resultado_" + grupo];
                return [f.nombre.charAt(0).toUpperCase() + f.nombre.slice(1), x ? x.isr_retenido : "", x && x.isr_enterado != null ? x.isr_enterado : "",
                        // la diferencia como en la pantalla (difSat): menos de un peso es 0
                        x && x.isr_enterado != null && x.diferencia != null ? (Math.abs(x.diferencia) < 1 ? 0 : x.diferencia) : "", xml == null ? "" : xml, dx == null || xml == null || !x ? "" : dx,
                        res ? res.texto : cu == null ? (xml == null ? "Sin recibos" : (x ? "" : "Sin SAT")) : cu ? "Cuadra" : "No cuadra"];
            }) };
        // 24-nov-2026: el Excel que da el SAT en el detalle mensual es un documento del SAT: va aparte (como el PDF en otras pantallas)
        html += '<div class="vn-acciones">' + botonesExcel("nomina", 'data-excel="nomina_patron"', "Todas las pantallas que leyó el visor de nómina del SAT, una hoja por pantalla") +
            (n.archivo ? '<button type="button" class="ui-btn ui-btn--secundario ui-btn--32" data-archivo title="El archivo que da el SAT en el Detalle mensual">Excel del SAT (detalle mensual)</button>' : "") + "</div>" +
            (!n.archivo && n.excel_motivo ? '<p class="vi-nota vn-aviso">El Excel del SAT no salió en esta lectura: ' + esc(n.excel_motivo) + ".</p>" : "") +
            bloqueDuplicados(n) +
            (n.revision && !n.revision.duplicados && n.revision.mixtos ? '<p class="vi-nota">Sin recibos duplicados. ' + num(n.revision.mixtos) + " caso(s) de sueldo y asimilado en el mismo mes: están en el reporte completo de «SAT contra tus XML» (Descargar Excel), hoja «Sueldo y asimilado».</p>" : "") +
            (hayMixto ? '<p class="vi-nota">* Tus recibos cuadran: el SAT cuenta en sueldos ' + dinero(hayMixto.isr_asimilados) + " de ISR de asimilados de " + num(hayMixto.trabajadores) +
                " trabajador(es) que ese mes también cobraron sueldo (su renglón de asimilados es solo de pagos exclusivos de asimilados).</p>" : "") +
            '<p class="vi-nota">Retenido: el ISR de los CFDI de nómina que timbraste. Enterado: el que pagaste en tus declaraciones. Diferencia en rojo: retenido que el SAT no ve pagado; con signo menos: enteraste más de lo retenido (el SAT la pone entre paréntesis). «Cuadra»: tus recibos = lo retenido y lo enterado = lo retenido; sin enterado, «Sin enterar» si ya venció (día 17 del mes siguiente) o «Por enterar» si todavía no. «Tus recibos» suma el ISR de tus XML de nómina de ' +
            (grupo === "asimilados" ? "asimilados (régimen 05 a 11)" : "sueldos y salarios") + ", por mes de pago.</p>";
        caja.innerHTML = html;
    }

    /* ---------- Cambios */
    function pintarCambios() {
        var c = P.datos.cambios || [], caja = $("vn-cambios"), ant = P.datos.anteriores || {};
        if (!c.length) {
            caja.innerHTML = vacio(ant.facturas || ant.nomina_patron ? "Sin cambios" : "Todavía no hay con qué comparar",
                ant.facturas || ant.nomina_patron ? "Entre las dos últimas lecturas el SAT dice lo mismo." : "Cuando haya dos lecturas del mismo visor, aquí sale solo lo que cambió en el SAT.");
            return;
        }
        caja.innerHTML = '<ul class="vn-tiempo">' + c.map(function (x) { return "<li><time>" + esc(dia(x.fecha)) + "</time><span>" + esc(x.texto) + "</span></li>"; }).join("") + "</ul>";
    }

    function pintar() {
        if (!P.datos) return;
        pintarEstado(); pintarResumen(); pintarCruce(); pintarFacturas(); pintarNomina(); pintarCambios();
    }
    function ver(vista) {
        if (VISTAS.indexOf(vista) < 0) vista = "resumen";
        P.vista = vista;
        document.querySelectorAll("#vn-pestanas [data-vn]").forEach(function (b) { b.setAttribute("aria-selected", String(b.dataset.vn === vista)); });
        document.querySelectorAll(".vn-panel").forEach(function (s) { s.hidden = s.dataset.panel !== vista; });
        Fiscontable.url({ vista: vista === "resumen" ? null : vista });
    }

    async function cargar() {
        clearTimeout(P.reloj);
        var turno = P.turno = (P.turno || 0) + 1;            // 25-dic-2026: si cambian la empresa o el año a media carga, cuenta la última
        P.empresa = await Fiscontable.empresaActiva().catch(function () { return null; });
        if (turno !== P.turno) return;
        if (!P.empresa) { P.datos = null; pintarEstado(); return; }
        try {
            var d = await (await api("/api/visores/panel?rfc=" + encodeURIComponent(P.empresa.rfc) + "&anio=" + anio())).json();
            if (turno !== P.turno) return;
            await llaves(P.empresa.rfc);
            if (turno !== P.turno) return;
            P.datos = d; ver(P.vista); pintar();
            if ((d.en_curso || []).length) P.reloj = setTimeout(vigilar, 8000);     // mientras lee, se actualiza solo
            else respaldo("");                   // 2-dic-2026 (pase 48 D): sin e.firma o si falla, se ofrece la contraseña
        } catch (e) {
            if (turno !== P.turno) return;
            if (P.datos && P.datos.rfc !== P.empresa.rfc) {          // no se quedan los números de la anterior
                P.datos = null; document.querySelectorAll(".vn-panel").forEach(function (s) { s.hidden = true; });
            }
            $("vn-estado").innerHTML = '<span class="vn-punto vn-punto--viejo"></span>' + esc(e.message);
        }
    }

    // 23-nov-2026 (auditoría conc_visores-5): mientras el SAT lee (10 a 15 min), solo se pregunta si sigue leyendo (ruta
    // ligera); el panel completo, que rehace el cruce del año, se pide una vez, cuando termina (o empieza) una lectura.
    async function vigilar() {
        clearTimeout(P.reloj);
        if (!P.empresa || !P.datos) return;
        var rfc = P.empresa.rfc, ids = function (l) { return (l || []).map(function (x) { return x.id; }).sort().join(","); };
        try {
            var e = await (await api("/api/visores/panel/estado?rfc=" + encodeURIComponent(rfc))).json();
            if (!P.empresa || P.empresa.rfc !== rfc || !P.datos) return;
            if (ids(e.en_curso) !== ids(P.datos.en_curso)) { cargar(); return; }
            P.datos.en_curso = e.en_curso; pintarEstado();
            P.reloj = setTimeout(vigilar, 8000);
        } catch (err) { P.reloj = setTimeout(vigilar, 15000); }
    }

    /* «Leer ahora ▾» (15-nov, el dueño: «un desplegable de selección rápida: le paso el puntero o doy clic y sale ahí mismo»):
       facturas y nómina, solo facturas o solo nómina; al elegir, empieza a leer. */
    function menuLeer(abrir) {
        var caja = $("vn-leer-caja");
        caja.classList.toggle("vn-leer--abierto", abrir);
        $("vn-leer").setAttribute("aria-expanded", String(abrir));
    }
    async function leerAhora(visores) {
        if (!P.empresa || !visores.length) return;
        menuLeer(false);
        // 15-nov (el dueño): si ya se leyó hoy, preguntar antes de volver a entrar al SAT (cada lectura cuenta para el tope)
        var d = P.datos || {}, hoy = new Date().toDateString();
        var deHoy = visores.filter(function (v) {
            var l = (d.lecturas || {})[v], t = l && (l.terminada || l.creada);
            return t && new Date(/([zZ]|[+-]\d\d:\d\d)$/.test(t) ? t : t + "Z").toDateString() === hoy;
        });
        if (deHoy.length) {
            var lleva = d.lecturas_hoy || 0, tope = d.tope_diario || 0;
            var si = await Fiscontable.confirmar({
                titulo: "Ya leíste hoy",
                texto: ("Ya leíste " + deHoy.map(function (v) { var l = d.lecturas[v]; return NOMBRE_VISOR[v] + " el " + cuando(l.terminada || l.creada); }).join(" y ")).replace(/\.?$/, ".") +
                    " ¿Leer otra vez? Llevas " + lleva + (tope ? " de " + tope : "") + " lecturas de esta empresa en las últimas 24 horas" +
                    (visores.length > 1 ? "; esta cuenta " + visores.length : "") + ".",
                si: "Leer otra vez", no: "No" });
            if (!si) return;
        }
        $("vn-leer").disabled = true; $("vn-leer-caja").classList.add("vn-leer--ocupado");
        var errores = [];
        for (var visor of visores) {
            try {
                await api("/api/visores/sat/leer", { method: "POST", headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ rfc: P.empresa.rfc, ejercicio: anio(), visor: visor }) });
            } catch (e) { errores.push(NOMBRE_VISOR[visor] + ": " + e.message); }
        }
        $("vn-leer-caja").classList.remove("vn-leer--ocupado");
        if (errores.length) respaldo(errores.join(" · "));        // 2-dic-2026 (pase 48 D): si fue la e.firma, la contraseña
        if (errores.length) Fiscontable.toast(errores.join(" · "));
        else Fiscontable.toast("Leyendo " + visores.map(function (v) { return NOMBRE_VISOR[v]; }).join(" y ") + " del SAT" +
            (visores.length > 1 ? ", uno después del otro" : "") + ". Al terminar se actualizan aquí todas las pestañas y te llega a la campana.");
        $("vn-leer").disabled = false;
        cargar();
    }

    /* 3-dic-2026 (pase 48 I): qué tiene guardado la empresa (para la caída sin error: sin e.firma guardada, Contraseña) */
    async function llaves(rfc) {
        var k = P.llaves && P.llaves.rfc === rfc ? P.llaves : null;
        if (!k) {
            k = { rfc: rfc, efirma: true, ciec: false };
            try {
                var r = await fetch(API + "/api/clientes/" + encodeURIComponent(rfc) + "/efirma-estado", { credentials: "include" });
                if (r.ok) { var e = await r.json(); k.efirma = !!e.efirma_guardada; k.ciec = !!e.ciec_guardada; }
            } catch (e) { /* sin respuesta: se queda lo elegido */ }
            P.llaves = k;
        }
        // solo al cambiar de empresa: lo que la persona escogió en esta pantalla no se le cambia cada vez que se recarga el panel
        if (acceso && P.accesoRfc !== rfc) { P.accesoRfc = rfc; acceso.empresa({ rfc: rfc, efirma: k.efirma, alta: true }); pintarAcceso(); }   // (M2) por empresa
        return k;
    }

    /* 2-dic-2026 (pase 48 D): un visor con la contraseña del SAT (pide captcha) y la CIEC de respaldo cuando la e.firma falla.
       3-dic-2026 (pase 48 I): el respaldo solo con e.firma elegida; «Usar contraseña» cambia el selector y abre «Leer ahora ▾» */
    function respaldo(texto) {
        if (!window.FcConContrasena || !P.empresa) return;
        if (conCiec()) { $("vn-respaldo").hidden = true; return; }
        FcConContrasena.respaldo($("vn-respaldo"), { rfc: P.empresa.rfc, tramite: "visores", texto: texto || "",
            // (revisión 3-dic) el menú se abre después del clic: si no, el clic que sube al documento lo cerraba al momento
            abrir: function () { if (acceso) acceso.poner("ciec"); setTimeout(function () { menuLeer(true); $("vn-leer").focus(); }, 0); } }).then(function () { if (conCiec()) $("vn-respaldo").hidden = true; });
    }
    // despues (3-dic-2026, pase 48 J): lo que hace «Leer este visor» de Cambios cuando ya se pidió (repintar su lista)
    async function leerCiec(visor, info, despues) {
        menuLeer(false);
        if (!P.empresa || !window.FcConContrasena) return;
        var empresa = P.empresa, ej = anio(), guardada = info ? !!info.ciec_guardada : false;
        if (!info) guardada = !!(await llaves(empresa.rfc)).ciec;
        FcConContrasena.abrir({
            rfc: empresa.rfc, nombre: empresa.alias || empresa.nombre || empresa.rfc, que: (NOMBRE_VISOR[visor] || "visor") + " " + ej, guardada: guardada,
            nota: "El SAT pide un captcha. Solo consulta: se lee el visor y queda guardado.",
            enviar: async function (ciec) {
                var d = await (await api("/api/visores/sat/leer-ciec", { method: "POST", headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ rfc: empresa.rfc, ejercicio: ej, visor: visor, ciec: ciec }) })).json();
                return [d.job_id];
            },
            alEmpezar: function () {
                $("vn-respaldo").hidden = true;
                Fiscontable.toast("Leyendo " + (NOMBRE_VISOR[visor] || "el visor") + " con la contraseña. Escribe el captcha cuando aparezca.");
                cargar();
                if (despues) despues();
            }
        });
    }

    // 3-dic-2026 (pase 48 J): el selector de la pantalla, para «Leer este visor» (visores-sat.js)
    window.FcVisoresAcceso = { conCiec: conCiec, leerCiec: function (visor, despues) { return leerCiec(visor, null, despues); } };

    async function bajar(ruta, nombrePorDefecto) {
        try {
            var r = await api(ruta);
            var nombre = (/filename="([^"]+)"/.exec(r.headers.get("Content-Disposition") || "") || [])[1] || nombrePorDefecto;
            var a = document.createElement("a"); a.href = URL.createObjectURL(await r.blob()); a.download = nombre; a.click();
            setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
        } catch (e) { Fiscontable.toast(e.message); }
    }

    async function arrancar() {
        if (!$("vn-leer") || !(await Fiscontable.exigirModulo("iva"))) return;
        $("vn-pestanas").addEventListener("click", function (e) { var b = e.target.closest("[data-vn]"); if (b) ver(b.dataset.vn); });
        $("vn-leer").addEventListener("click", function (e) { e.stopPropagation(); menuLeer(!$("vn-leer-caja").classList.contains("vn-leer--abierto")); });
        if (acceso) $("vn-acceso").replaceWith(acceso.el);
        pintarAcceso();
        $("vn-leer-menu").addEventListener("click", function (e) {
            var b = e.target.closest("[data-leer]"); if (!b) return;
            e.stopPropagation();
            // 3-dic-2026 (pase 48 I): con Contraseña, un visor a la vez (la ventana común y su captcha)
            if (acceso) acceso.usado();             // 3-dic-2026 (pase 48 M2): esa empresa recuerda con qué se leyó
            if (conCiec()) leerCiec(b.dataset.leer.split(",")[0], null);
            else leerAhora(b.dataset.leer.split(","));
        });
        document.addEventListener("click", function (e) { if (!e.target.closest("#vn-leer-caja")) menuLeer(false); });
        document.addEventListener("keydown", function (e) { if (e.key === "Escape") menuLeer(false); });
        $("vi-anio").addEventListener("change", cargar);
        document.querySelector(".mod-pagina").addEventListener("click", function (e) {
            var ir = e.target.closest("[data-ir]"); if (ir) { ver(ir.dataset.ir); return; }
            var c = e.target.closest("[data-cruce]"); if (c) { P.cruce = Number(c.dataset.cruce); pintarCruce(); return; }
            var cel = e.target.closest("[data-celda]"); if (cel) { P.celda = Number(cel.dataset.celda); pintarFacturas(); return; }
            var ng = e.target.closest("[data-nomgrupo]"); if (ng) { P.nomGrupo = ng.dataset.nomgrupo; pintarNomina(); return; }
            if (e.target.closest("[data-cruce-excel]") && P.empresa) {
                bajar("/api/visores/cruce/excel?rfc=" + encodeURIComponent(P.empresa.rfc) + "&anio=" + anio(), P.empresa.rfc + "_Cruce-SAT_" + anio() + ".xlsx"); return;
            }
            var xt = e.target.closest("[data-excel-tabla]"); if (xt) { excelTabla(xt.dataset.excelTabla, xt); return; }
            var x = e.target.closest("[data-excel]");
            if (x && P.datos) { var l = P.datos.lecturas[x.dataset.excel]; if (l) bajar("/api/visores/sat/" + encodeURIComponent(l.id) + "/excel", "Visor-SAT.xlsx"); return; }
            if (e.target.closest("[data-archivo]") && P.datos && P.datos.nomina.archivo) {
                var a = P.datos.nomina.archivo; bajar("/api/visores/sat/" + encodeURIComponent(a.lid) + "/archivo/" + a.n, a.nombre);
            }
        });
        window.addEventListener("fiscontable:empresa", function () { P.cruce = 0; P.celda = 0; cargar(); });
        ver(Fiscontable.url("vista") || (Fiscontable.url("sat") ? "cambios" : "resumen"));
        if (Fiscontable.url("sat")) { var det = document.querySelector('[data-panel="cambios"] details'); if (det) det.open = true; }   // aviso de la campana
        cargar();
    }
    arrancar();
})();
