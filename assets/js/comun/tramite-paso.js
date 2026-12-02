/*
 * comun/tramite-paso.js — «Trámite de paso» en Constancia y Opinión (pase 48, 2-dic-2026; backend
 * modulos/constancias_opinion/paso.py). Constancia y/u opinión de un RFC SIN darlo de alta: la e.firma no se guarda y no
 * cuenta en el tope de empresas; el resultado es UN ZIP en Mis descargas. «Una» (sube .cer, .key y contraseña) o «En lote»
 * (la misma carpeta de «Varios a la vez»: directorio.xlsx con los .cer y .key).
 * Solo aparece si el despacho lo tiene prendido (lo prende el administrador): GET /api/tramite-paso/estado. El botón va en
 * la cabeza del módulo como acción secundaria: <button data-tramite-paso hidden>.
 * 2-dic-2026 (pase 48 B): también con la contraseña del SAT (CIEC) y captcha. Una: RFC + contraseña. En lote: la misma
 * plantilla con la contraseña en la columna «Contraseña» (basta el directorio.xlsx). El captcha sale en la ventana común
 * (assets/js/comun/captcha.js), uno tras otro, encima de esta ventana. Nada se guarda.
 */
(function () {
    "use strict";
    var API = window.Fiscontable && Fiscontable.API, esc = Fiscontable.escapar;
    var boton = document.querySelector("[data-tramite-paso]");
    if (!boton || !API) return;
    var estado = null, dlg = null, pest = "una", acceso = "efirma", archivosLote = [], siguiendo = null;
    var NOMBRE = { csf: "Constancia", opinion: "Opinión" };

    function q(sel) { return dlg.querySelector(sel); }

    async function revisar() {
        try {
            var r = await fetch(API + "/api/tramite-paso/estado", { credentials: "include" });
            estado = r.ok ? await r.json() : null;
        } catch (e) { estado = null; }
        boton.hidden = !(estado && estado.disponible);
    }

    function casillas(prefijo) {
        return '<fieldset class="ui-campo" style="border:0;padding:0;margin:0"><legend class="ui-etiqueta" style="margin-bottom:8px">Qué documentos</legend>' +
            '<div style="display:flex;gap:18px;flex-wrap:wrap">' + (estado.tipos || []).map(function (t) {
                return '<label class="ui-check"><input type="checkbox" data-tipo="' + t + '" name="' + prefijo + '-tipo" checked> ' + NOMBRE[t] + "</label>";
            }).join("") + "</div></fieldset>";
    }

    function conCiec() { return !!(estado && (estado.accesos || []).indexOf("ciec") !== -1); }

    function armar() {
        dlg = document.createElement("dialog");
        dlg.className = "fc-modal fc-modal--fija";
        dlg.setAttribute("aria-labelledby", "tp-titulo");
        dlg.innerHTML =
            '<div class="fc-modal__cabeza"><div><h2 id="tp-titulo">Trámite de paso</h2>' +
            "<p>Constancia y opinión de un RFC sin darlo de alta: no se guarda la e.firma y no cuenta en tu tope de empresas. " +
            "Los PDF quedan en un ZIP en Mis descargas.</p></div>" +
            '<button type="button" class="fc-modal__cerrar" data-tp-cerrar aria-label="Cerrar">×</button></div>' +
            // las pestañas fuera del cuerpo (no se van con el desplazamiento), como en Mi despacho › Permisos
            '<div style="padding:14px var(--modal-pad) 0;flex:none;overflow-x:auto;scrollbar-width:none">' +
            '<div class="fc-vista" role="tablist" aria-label="Forma del trámite">' +
            '<button type="button" role="tab" data-tp-pest="una" aria-selected="true" style="flex:none">Una</button>' +
            '<button type="button" role="tab" data-tp-pest="lote" aria-selected="false" style="flex:none">En lote</button></div></div>' +
            '<form class="fc-modal__cuerpo" novalidate>' +
            // 2-dic-2026 (pase 48 B): cómo entrar al SAT, con el mismo selector de la Descarga masiva (ctx-segmento)
            (conCiec() ? '<div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap"><span class="ui-etiqueta" style="margin:0">Entrar con</span>' +
                '<div class="ctx-segmento" role="group" aria-label="Cómo entrar al SAT">' +
                '<button type="button" data-tp-acceso="efirma" aria-pressed="true">e.firma</button>' +
                '<button type="button" data-tp-acceso="ciec" aria-pressed="false">Contraseña</button></div></div>' : "") +
            '<div data-tp-panel="una" style="display:flex;flex-direction:column;gap:18px">' +
            '<label class="ui-campo"><span class="ui-etiqueta">RFC</span><input class="ui-input" data-tp="rfc" maxlength="13" autocomplete="off" ' +
            'placeholder="AAA010101AAA" style="text-transform:uppercase"></label>' +
            '<div data-tp-con="efirma" style="display:flex;flex-direction:column;gap:18px">' +
            '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:18px">' +
            '<label class="ui-campo" style="min-width:0"><span class="ui-etiqueta">Certificado (.cer)</span><input type="file" accept=".cer" data-tp="cer" class="campo__archivo"></label>' +
            '<label class="ui-campo" style="min-width:0"><span class="ui-etiqueta">Clave privada (.key)</span><input type="file" accept=".key" data-tp="key" class="campo__archivo"></label></div>' +
            '<label class="ui-campo"><span class="ui-etiqueta">Contraseña de la e.firma</span><input class="ui-input" type="password" data-tp="password" autocomplete="new-password"></label></div>' +
            '<div data-tp-con="ciec" hidden style="display:flex;flex-direction:column;gap:18px">' +
            '<label class="ui-campo"><span class="ui-etiqueta">Contraseña del SAT (CIEC)</span><input class="ui-input" type="password" data-tp="ciec" autocomplete="new-password"></label>' +
            '<p class="ui-ayuda" style="margin:0">El SAT pide un captcha: te lo enseñamos aquí para que lo escribas. La contraseña no se guarda.</p></div>' +
            casillas("una") + "</div>" +
            '<div data-tp-panel="lote" hidden style="display:flex;flex-direction:column;gap:18px">' +
            '<p class="ui-ayuda" data-tp-con="efirma" style="font-size:13.5px;line-height:1.5;margin:0">La misma carpeta de «Varios a la vez»: la <a href="/assets/plantillas/directorio.xlsx" download ' +
            'style="color:var(--acento);text-decoration:underline">plantilla del lote</a> (RFC, Contraseña, Archivo_CER y Archivo_KEY) con todos los .cer y .key. Hasta ' +
            esc(String(estado.max_rfc || 20)) + " RFC, uno tras otro.</p>" +
            '<p class="ui-ayuda" data-tp-con="ciec" hidden style="font-size:13.5px;line-height:1.5;margin:0">La <a href="/assets/plantillas/directorio.xlsx" download ' +
            'style="color:var(--acento);text-decoration:underline">plantilla del lote</a> con el RFC y, en «Contraseña», la contraseña del SAT (CIEC); sin .cer ni .key. Hasta ' +
            esc(String(estado.max_rfc || 20)) + " RFC: te enseñamos un captcha por RFC, uno tras otro.</p>" +
            '<div class="dropzone" data-tp="zona" role="button" tabindex="0"><input type="file" data-tp="carpeta" multiple hidden>' +
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z"/></svg>' +
            '<p class="dropzone__titulo" data-tp="zona-titulo">Arrastra aquí la carpeta completa</p>' +
            '<p class="dropzone__sub" data-tp="zona-sub">O haz clic para elegirla</p></div>' +
            casillas("lote") + "</div>" +
            '<div data-tp="resultado" hidden style="display:flex;flex-direction:column;gap:18px"></div>' +
            "</form>" +
            '<div class="fc-modal__pie"><span class="ui-ayuda" data-tp="nota" role="status" style="flex:1 1 200px;min-width:0;overflow-wrap:anywhere"></span>' +
            '<button type="button" class="ui-btn ui-btn--secundario ui-btn--36" data-tp-cerrar>Cerrar</button>' +
            '<button type="button" class="ui-btn ui-btn--primario ui-btn--36" data-tp="ir">Sacar documentos</button></div>';
        document.body.appendChild(dlg);
        dlg.addEventListener("click", function (e) {
            if (e.target.closest("[data-tp-cerrar]") || e.target === dlg) cerrar();
            var p = e.target.closest("[data-tp-pest]");
            if (p) mostrar(p.dataset.tpPest);
            var a = e.target.closest("[data-tp-acceso]");
            if (a) ponerAcceso(a.dataset.tpAcceso);
        });
        dlg.addEventListener("cancel", function () { limpiarSecretos(); });
        q('[data-tp="ir"]').addEventListener("click", mandar);
        q("form").addEventListener("submit", function (e) { e.preventDefault(); mandar(); });
        prepararZona();
    }

    function ponerAcceso(cual) {
        acceso = cual === "ciec" && conCiec() ? "ciec" : "efirma";
        dlg.querySelectorAll("[data-tp-acceso]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.tpAcceso === acceso)); });
        dlg.querySelectorAll("[data-tp-con]").forEach(function (x) { x.hidden = x.dataset.tpCon !== acceso; });
        // con contraseña basta el Excel: se puede elegir el archivo solo (o la carpeta, arrastrándola)
        var input = q('[data-tp="carpeta"]'), carpeta = acceso === "efirma" && !/Android|iPhone|iPad/i.test(navigator.userAgent);
        if (carpeta) { input.setAttribute("webkitdirectory", ""); input.setAttribute("directory", ""); input.removeAttribute("accept"); }
        else { input.removeAttribute("webkitdirectory"); input.removeAttribute("directory"); if (acceso === "ciec") input.setAttribute("accept", ".xlsx"); }
        limpiarSecretos();
        nota("");
    }

    function mostrar(cual) {
        pest = cual;
        dlg.querySelectorAll("[data-tp-pest]").forEach(function (b) { b.setAttribute("aria-selected", String(b.dataset.tpPest === cual)); });
        dlg.querySelectorAll("[data-tp-panel]").forEach(function (p) { p.hidden = p.dataset.tpPanel !== cual; });
        nota("");
    }

    function nota(texto, mal) {
        var n = q('[data-tp="nota"]');
        n.textContent = texto || "";
        n.hidden = !texto;            // vacía no ocupa lugar: en el celular los dos botones caben en un renglón
        n.classList.toggle("ui-ayuda--error", !!mal);
    }

    function limpiarSecretos() {
        // la contraseña y los archivos de la e.firma no se quedan en la ventana
        ["password", "ciec", "cer", "key", "carpeta"].forEach(function (k) { var c = q('[data-tp="' + k + '"]'); if (c) c.value = ""; });
        archivosLote = [];
        var t = q('[data-tp="zona-titulo"]'); if (t) t.textContent = acceso === "ciec" ? "Arrastra aquí el directorio.xlsx" : "Arrastra aquí la carpeta completa";
        var s = q('[data-tp="zona-sub"]'); if (s) s.textContent = acceso === "ciec" ? "O haz clic para elegirlo" : "O haz clic para elegirla";
    }

    function cerrar() {
        limpiarSecretos();
        dlg.close();
    }

    function prepararZona() {
        var zona = q('[data-tp="zona"]'), input = q('[data-tp="carpeta"]');
        if (!/Android|iPhone|iPad/i.test(navigator.userAgent)) { input.setAttribute("webkitdirectory", ""); input.setAttribute("directory", ""); }
        zona.addEventListener("click", function () { input.click(); });
        zona.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); input.click(); } });
        input.addEventListener("change", function () { elegir(Array.from(input.files || [])); });
        ["dragenter", "dragover", "dragleave", "drop"].forEach(function (ev) { zona.addEventListener(ev, function (e) { e.preventDefault(); e.stopPropagation(); }); });
        ["dragenter", "dragover"].forEach(function (ev) { zona.addEventListener(ev, function () { zona.classList.add("dropzone--activa"); }); });
        ["dragleave", "drop"].forEach(function (ev) { zona.addEventListener(ev, function () { zona.classList.remove("dropzone--activa"); }); });
        zona.addEventListener("drop", async function (e) {
            var archivos = [], items = e.dataTransfer.items || [];
            for (var i = 0; i < items.length; i++) {
                var entrada = items[i].webkitGetAsEntry && items[i].webkitGetAsEntry();
                if (entrada) archivos = archivos.concat(await leerEntrada(entrada));
            }
            elegir(archivos);
        });
    }

    async function leerEntrada(entrada) {
        if (entrada.isFile) return [await new Promise(function (r) { entrada.file(r); })];
        if (!entrada.isDirectory) return [];
        var lector = entrada.createReader(), todos = [], tanda;
        do {
            tanda = await new Promise(function (r) { lector.readEntries(r); });
            todos = todos.concat(tanda);
        } while (tanda.length);
        var archivos = [];
        for (var i = 0; i < todos.length; i++) archivos = archivos.concat(await leerEntrada(todos[i]));
        return archivos;
    }

    function elegir(archivos) {
        archivosLote = archivos.filter(function (f) { return /\.(cer|key|xlsx)$/i.test(f.name); });
        var excel = archivosLote.some(function (f) { return f.name.toLowerCase() === "directorio.xlsx"; });
        var n = archivosLote.filter(function (f) { return /\.cer$/i.test(f.name); }).length;
        q('[data-tp="zona-titulo"]').textContent = !excel ? "Falta el directorio.xlsx" : acceso === "ciec" ? "Listo: directorio.xlsx" :
            "Carpeta lista: directorio.xlsx y " + n + " certificado" + (n === 1 ? "" : "s");
        q('[data-tp="zona-sub"]').textContent = excel ? "Haz clic para elegir otro" : acceso === "ciec" ? "Elige el directorio.xlsx con el RFC y la contraseña de cada uno" :
            "Elige la carpeta con el directorio.xlsx y los .cer y .key";
        nota(excel ? "" : "No encontramos directorio.xlsx en lo que elegiste.", !excel);
    }

    function tipos(prefijo) {
        var forma = new FormData();
        dlg.querySelectorAll('input[name="' + prefijo + '-tipo"]').forEach(function (c) { forma.append(c.dataset.tipo === "csf" ? "constancia" : "opinion", c.checked ? "true" : "false"); });
        return forma;
    }

    async function mandar() {
        var ir = q('[data-tp="ir"]');
        if (ir.disabled) return;
        var forma, ruta;
        if (pest === "una") {
            var rfc = q('[data-tp="rfc"]').value.trim().toUpperCase(), cer = q('[data-tp="cer"]').files[0], key = q('[data-tp="key"]').files[0];
            var pw = q('[data-tp="password"]').value, ciec = q('[data-tp="ciec"]').value;
            if (!/^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/.test(rfc)) return nota("Escribe el RFC (12 o 13 caracteres).", true);
            forma = tipos("una");
            forma.append("rfc", rfc);
            if (acceso === "ciec") {
                if (!ciec) return nota("Escribe la contraseña del SAT (CIEC) de ese RFC.", true);
                forma.append("ciec", ciec); forma.append("acceso", "ciec");
            } else {
                if (!cer || !key || !pw) return nota("Sube el .cer y el .key, y escribe la contraseña de la e.firma.", true);
                forma.append("password", pw); forma.append("cer", cer); forma.append("key", key); forma.append("acceso", "efirma");
            }
            ruta = "/api/tramite-paso/una";
        } else {
            if (!archivosLote.some(function (f) { return f.name.toLowerCase() === "directorio.xlsx"; })) return nota("Elige la carpeta con el directorio.xlsx.", true);
            forma = tipos("lote");
            archivosLote.forEach(function (f) { if (acceso === "efirma" || /\.xlsx$/i.test(f.name)) forma.append("archivos_lote", f, f.name); });
            forma.append("acceso", acceso);
            ruta = "/api/tramite-paso/lote";
        }
        if (forma.get("constancia") !== "true" && forma.get("opinion") !== "true") return nota("Elige Constancia, Opinión o las dos.", true);
        ir.disabled = true; ir.classList.add("ui-btn--cargando");
        nota("Enviando…");
        try {
            var r = await fetch(API + ruta, { method: "POST", credentials: "include", body: forma });
            if (!r.ok) throw new Error(await Fiscontable.leerError(r));
            var d = await r.json();
            limpiarSecretos();
            nota(acceso === "ciec" ? "Empezó: " + d.total + " RFC. Ten a la mano esta pantalla: te enseñamos un captcha por RFC." :
                "Empezó: " + d.total + " RFC. Puedes cerrar esta ventana; el ZIP queda en Mis descargas.");
            if (acceso === "ciec" && window.FcCaptcha) FcCaptcha.vigilar([d.job_id]);
            Fiscontable.refrescarDescargas && Fiscontable.refrescarDescargas();
            seguir(d.job_id);
        } catch (e) {
            nota(e.message || "No se pudo empezar el trámite.", true);
            ir.disabled = false;
        } finally { ir.classList.remove("ui-btn--cargando"); }
    }

    function seguir(jobId) {
        clearTimeout(siguiendo);
        var ir = q('[data-tp="ir"]');
        (async function vuelta() {
            try {
                var r = await fetch(API + "/api/tramite-paso/" + encodeURIComponent(jobId), { credentials: "include" });
                if (!r.ok) throw new Error(await Fiscontable.leerError(r));
                var t = await r.json();
                if (t.estado === "procesando") {
                    nota(t.progreso ? (/captcha/i.test(t.progreso) ? t.progreso : "Sacando: " + t.progreso) : "Sacando los documentos…");
                    siguiendo = setTimeout(vuelta, 2500);
                    return;
                }
                pintarResultado(t);
                Fiscontable.refrescarDescargas && Fiscontable.refrescarDescargas();
            } catch (e) {
                nota((e.message || "Se perdió el avance") + " Búscalo en Mis descargas.", true);
            }
            ir.disabled = false;
        })();
    }

    function pintarResultado(t) {
        var caja = q('[data-tp="resultado"]'), ren = t.renglones || [];
        var bien = ren.filter(function (x) { return x.ok; }).length;
        caja.hidden = false;
        caja.innerHTML =
            '<div class="' + (t.estado === "completado" && bien === ren.length ? "fc-aviso fc-aviso--bien" : "fc-aviso") + '" role="status" style="margin:0">' +
            (t.estado === "completado" ? esc(bien + " de " + ren.length + (bien === 1 ? " RFC listo" : " RFC listos") + ". El ZIP también queda en Mis descargas.") :
                t.estado === "cancelado" ? "Se canceló: no se entregó nada." :
                esc(t.mensaje_error || "No salió ningún documento.")) + "</div>" +
            (ren.length ? '<div class="fc-ic-tabla-caja"><table class="fc-ic-tabla"><thead><tr><th>RFC</th><th>Resultado</th></tr></thead><tbody>' +
                ren.map(function (x) {
                    return "<tr><td>" + esc(x.rfc) + "</td><td>" + (x.ok ? '<span class="fc-ic-chip fc-ic-chip--nuevo">Bien</span>' :
                        '<span class="fc-ic-chip fc-ic-chip--falta" style="margin-left:0">No salió</span> <small style="display:inline;font-family:inherit">' + esc(x.motivo || "") + "</small>") + "</td></tr>";
                }).join("") + "</tbody></table></div>" : "") +
            (t.url_descarga ? '<div><button type="button" class="ui-btn ui-btn--secundario ui-btn--36" data-tp="bajar">Descargar ZIP</button></div>' : "");
        var b = q('[data-tp="bajar"]');
        if (b) b.addEventListener("click", async function () {
            b.disabled = true;
            try {
                var r = await fetch(API + t.url_descarga, { credentials: "include" });
                if (!r.ok) throw new Error(await Fiscontable.leerError(r));
                var m = /filename="?([^";]+)"?/i.exec(r.headers.get("Content-Disposition") || "");
                Fiscontable.guardarArchivo(await r.blob(), (m && m[1]) || t.nombre_descarga || "Tramite_de_paso.zip");
            } catch (e) { nota(e.message || "No se pudo descargar: búscalo en Mis descargas.", true); }
            b.disabled = false;
        });
        nota("");
        caja.scrollIntoView({ block: "nearest" });
    }

    boton.addEventListener("click", function () {
        if (!estado || !estado.disponible) return;
        if (!dlg) armar();
        q('[data-tp="resultado"]').hidden = true;
        mostrar(pest);
        dlg.showModal();
        var primero = q(pest === "una" ? '[data-tp="rfc"]' : '[data-tp="zona"]');
        if (primero) primero.focus();
    });

    revisar();
})();
