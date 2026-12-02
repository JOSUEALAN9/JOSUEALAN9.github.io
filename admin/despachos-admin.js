/*
 * admin/despachos-admin.js — Pestaña Despachos de Administración: crear despachos (con su titular y SIEMPRE ligados a una
 * clave de despacho disponible: decisión del dueño del 19-nov-2026), ver su licencia, su equipo y cuántas empresas tienen,
 * el tope de empresas del espacio personal y activar o desactivar.
 * 2-dic-2026 (pase 48): «Ajustes» de cada despacho (solo el administrador): RFC extra encima del plan (tope = plan + extra) y
 * el interruptor del «Trámite de paso».
 * El titular administra su equipo desde /despacho/ (modulos/despacho/router.py).
 */
(function () {
    "use strict";
    var API = Fiscontable.API, esc = Fiscontable.escapar;
    var $ = function (id) { return document.getElementById(id); };
    var lista = [], claves = [];

    async function api(ruta, metodo, cuerpo) {
        var r = await fetch(API + ruta, { method: metodo || "GET", credentials: "include",
            headers: cuerpo ? { "Content-Type": "application/json" } : undefined, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
        if (!r.ok) throw new Error(await Fiscontable.leerError(r));
        return r.json();
    }
    function avisar(tipo, texto) { if (typeof mostrarAlerta === "function") mostrarAlerta(tipo, texto); else Fiscontable.avisar(texto); }

    async function cargar() {
        try { var r = await api("/api/admin/despachos"); lista = r.despachos; claves = r.claves || []; } catch (e) { avisar("error", e.message); return; }
        pintar();
    }

    function fecha(iso) {
        var d = new Date(iso);
        return isNaN(d) ? "" : d.toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" });
    }
    function licencia(d) {
        if (d.cancelada) return '<span class="text-red-700">Licencia cancelada</span>';
        if (!d.licencia) return '<span class="text-amber-700">Sin licencia (de antes)</span>';
        var lug = d.ajustes && d.ajustes.asientos;
        var vencio = d.vence && new Date(d.vence) < new Date();
        return (lug ? lug + " lugares · " : "") + (d.vence ? (vencio ? '<span class="text-amber-700">venció el ' + fecha(d.vence) + "</span>" : "hasta el " + fecha(d.vence)) : "");
    }

    function pintar() {
        $("cuenta-despachos").textContent = lista.length ? "(" + lista.length + ")" : "";
        $("dsa-vacio").classList.toggle("hidden", lista.length > 0);
        $("dsa-lista").innerHTML = lista.map(function (d) {
            var tope = d.ajustes && d.ajustes.empresas_personales;
            // 22-nov-2026, el dueño: si la cuenta propia de un despacho activo se desactivó (Usuarios), nadie del despacho trabaja
            var apagada = d.activo && d.cuenta_activa === false;
            return '<tr class="border-t border-gray-100' + (d.activo ? "" : " opacity-60") + '">' +
                '<td class="p-4"><b class="text-slate-800">' + esc(d.nombre) + "</b>" +
                    '<div class="text-xs text-slate-500">' + (d.interna ? "Cuenta propia del despacho" : "Cuenta de " + esc(d.cuenta)) + (d.activo ? "" : " · desactivado") + "</div>" +
                    '<div class="text-xs text-slate-500">' + licencia(d) + "</div>" +
                    (apagada ? '<div class="text-xs font-bold text-red-700 mt-1 dsa-cuenta-apagada">La cuenta del despacho está desactivada: nadie puede trabajar ' +
                        '<button type="button" class="ui-btn ui-btn--primario ui-btn--28 ml-1" data-reactivar="' + esc(d.cuenta) + '" title="Volver a activarla sin cambiarle rol, vigencia ni ajustes">Reactivar</button></div>' : "") +
                    "</td>" +
                '<td class="p-4">' + esc(d.titulares || "—") + "</td>" +
                '<td class="p-4">' + d.n_miembros + (d.n_invitados ? ' <span class="text-xs text-amber-700">+' + d.n_invitados + " invitados</span>" : "") + "</td>" +
                // 2-dic-2026 (pase 48): «50 de 63» y, con RFC extra, de dónde sale (50 del plan + 13 extra)
                '<td class="p-4">' + empresas(d) + "</td>" +
                '<td class="p-4"><button type="button" class="cra-enlace" data-tope="' + d.id + '" title="Empresas que puede tener en Mi espacio quien no tiene licencia propia">' +
                    (tope === null || tope === undefined ? "Sin tope" : "Hasta " + tope) + "</button></td>" +
                '<td class="p-4 text-right whitespace-nowrap">' +
                    '<button type="button" class="ui-btn ui-btn--secundario ui-btn--28" data-ajustes="' + d.id + '" title="RFC extra y trámite de paso">Ajustes</button> ' +
                    '<button type="button" class="ui-btn ui-btn--secundario ui-btn--28" data-ver-cuenta="' + esc(d.cuenta) + '" title="Ver sus empresas como la cuenta del despacho (solo lectura)">Ver como</button> ' +
                    '<button type="button" class="ui-btn ui-btn--terciario ui-btn--28" data-activo="' + d.id + '" data-valor="' + (d.activo ? "0" : "1") + '">' + (d.activo ? "Desactivar" : "Activar") + "</button></td></tr>";
        }).join("");
    }

    function empresas(d) {
        var t = d.tope;
        if (!t) return String(d.n_empresas) + '<div class="text-xs text-slate-500">sin tope (sin plan)</div>';
        var pasado = d.n_empresas > t.total;
        return '<span class="' + (pasado ? "text-red-700 font-bold" : "") + '">' + d.n_empresas + " de " + t.total + "</span>" +
            (t.extra ? '<div class="text-xs text-slate-500">' + t.plan + " del plan + " + t.extra + " extra</div>" : "") +
            (d.tramite_paso ? '<div class="text-xs text-slate-500">Trámite de paso prendido · lote de ' + (d.paso_max_rfc || 20) + " RFC</div>" : "");
    }

    var ajustando = null;
    function textoTope() {
        var d = ajustando, t = d && d.tope, extra = Math.max(0, parseInt($("dsa-aj-extra").value, 10) || 0);
        $("dsa-aj-tope").textContent = t ? (t.plan + " del plan" + (t.nombre ? " «" + t.nombre + "»" : "") + " + " + extra + " extra = " + (t.plan + extra) +
            " empresas. Lleva " + d.n_empresas + ". Solo este despacho; los demás con el mismo plan no cambian.")
            : "Este despacho no tiene plan asignado: no tiene tope y el extra no suma nada.";
    }
    function abrirAjustes(id) {
        ajustando = lista.filter(function (x) { return x.id === +id; })[0];
        if (!ajustando) return;
        $("dsa-aj-sub").textContent = ajustando.nombre;
        $("dsa-aj-extra").value = ajustando.rfc_extra || 0;
        $("dsa-aj-paso").checked = !!ajustando.tramite_paso;
        $("dsa-aj-paso-max").value = ajustando.paso_max_rfc || 20;          // 2-dic-2026 (pase 48 B)
        $("dsa-aj-error").hidden = true;
        textoTope();
        $("dsa-aj-dlg").showModal();
        $("dsa-aj-extra").focus();
    }
    async function guardarAjustes() {
        var v = $("dsa-aj-extra").value.trim(), b = $("dsa-aj-guardar");
        function error(t) { $("dsa-aj-error").textContent = t; $("dsa-aj-error").hidden = false; }
        if (!/^\d{1,4}$/.test(v) || +v > 1000) return error("Los RFC extra son un número de 0 a 1000.");
        var maxPaso = $("dsa-aj-paso-max").value.trim();
        if (!/^\d{1,3}$/.test(maxPaso) || +maxPaso < 1 || +maxPaso > 100) return error("El trámite de paso en lote lleva de 1 a 100 RFC.");
        b.classList.add("ui-btn--cargando"); b.disabled = true;
        try {
            await api("/api/admin/despachos/" + ajustando.id, "PUT", { rfc_extra: +v, tramite_paso: $("dsa-aj-paso").checked, paso_max_rfc: +maxPaso });
            $("dsa-aj-dlg").close();
            avisar("success", "Listo: «" + ajustando.nombre + "» queda con " + v + " RFC extra y el trámite de paso " + ($("dsa-aj-paso").checked ? "prendido" : "apagado") +
                " (lote de " + maxPaso + " RFC).");
            cargar();
        } catch (e) { error(e.message); } finally { b.classList.remove("ui-btn--cargando"); b.disabled = false; }
    }

    function abrirNuevo() {
        $("dsa-forma").reset();
        $("dsa-cuenta").hidden = true;
        $("dsa-error").hidden = true;
        // Un despacho siempre lleva licencia: sin claves de despacho disponibles no se puede crear
        $("dsa-clave").innerHTML = claves.map(function (c) {
            return '<option value="' + c.id + '">…' + esc(c.clave.slice(-4)) + " · " + c.asientos + " lugares · " + c.meses + " meses" +
                (c.nota ? " · " + esc(c.nota) : "") + "</option>";
        }).join("");
        var hay = claves.length > 0;
        $("dsa-campo-clave").hidden = !hay;
        $("dsa-sin-claves").hidden = hay;
        $("dsa-crear").disabled = !hay;
        $("dsa-dlg").showModal();
        (hay ? $("dsa-nombre") : $("dsa-ir-licencias")).focus();
    }

    async function crear() {
        var existente = document.querySelector('input[name="dsa-cuenta"]:checked').value === "existente";
        var cuerpo = { nombre: $("dsa-nombre").value.trim(), titular: $("dsa-titular").value.trim().toLowerCase(),
                       cuenta: existente ? $("dsa-cuenta").value.trim().toLowerCase() : "", licencia_id: +$("dsa-clave").value || null };
        function error(t) { $("dsa-error").textContent = t; $("dsa-error").hidden = false; }
        if (!cuerpo.licencia_id) return error("Elige la clave de despacho.");
        if (!cuerpo.nombre) return error("Ponle nombre al despacho.");
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cuerpo.titular)) return error("Escribe el correo del titular.");
        if (existente && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cuerpo.cuenta)) return error("Escribe el correo de la cuenta donde están sus empresas.");
        var b = $("dsa-crear");
        b.classList.add("ui-btn--cargando");
        try {
            var d = await api("/api/admin/despachos", "POST", cuerpo);
            $("dsa-dlg").close();
            var l = d.licencia || {};
            avisar("success", "Despacho «" + cuerpo.nombre + "» creado con " + (l.asientos || "sus") + " lugares hasta el " + fecha(l.vence) +
                (l.timbres ? " y " + l.timbres + " timbres" : "") + ". " + cuerpo.titular + " ya lo administra desde Mi despacho (menú con su nombre).");
            cargar();
        } catch (e) { error(e.message); } finally { b.classList.remove("ui-btn--cargando"); }
    }

    async function cambiarTope(id) {
        var d = lista.filter(function (x) { return x.id === +id; })[0];
        var actual = d.ajustes && d.ajustes.empresas_personales;
        var v = prompt("¿Cuántas empresas puede tener en Mi espacio quien usa la licencia del despacho? (vacío = sin tope)", actual == null ? "" : actual);
        if (v === null) return;
        v = v.trim();
        if (v && !/^\d{1,4}$/.test(v)) return avisar("error", "Escribe un número, o déjalo vacío para no poner tope.");
        try { await api("/api/admin/despachos/" + id, "PUT", { empresas_personales: v }); cargar(); } catch (e) { avisar("error", e.message); }
    }

    async function activar(id, valor) {
        if (valor === "0" && !(await Fiscontable.preguntar("¿Desactivar el despacho? Su equipo deja de ver sus empresas (nada se borra) y cada quien queda en su Mi espacio."))) return;
        try { await api("/api/admin/despachos/" + id, "PUT", { activo: valor === "1" }); cargar(); } catch (e) { avisar("error", e.message); }
    }

    async function reactivar(cuenta, boton) {
        if (typeof reactivarCuenta === "function") return reactivarCuenta(cuenta, boton);     // admin.js: aviso y recarga ambas listas
        boton.disabled = true;
        try { await api("/api/usuarios/" + encodeURIComponent(cuenta) + "/reactivar", "POST"); avisar("success", "Listo: la cuenta del despacho está activa otra vez."); cargar(); }
        catch (e) { avisar("error", e.message); boton.disabled = false; }
    }

    async function verComo(cuenta) {
        try { await api("/api/admin/ver-como", "POST", { correo: cuenta }); location.href = "/clientes/"; } catch (e) { avisar("error", e.message); }
    }

    $("dsa-nuevo").addEventListener("click", abrirNuevo);
    $("dsa-ir-licencias").addEventListener("click", function () { $("dsa-dlg").close(); if (typeof abrirPestana === "function") abrirPestana("licencias"); });
    $("dsa-crear").addEventListener("click", crear);
    $("dsa-forma").addEventListener("submit", function (e) { e.preventDefault(); crear(); });
    $("dsa-forma").addEventListener("change", function (e) {
        if (e.target.name === "dsa-cuenta") $("dsa-cuenta").hidden = e.target.value !== "existente";
    });
    $("dsa-dlg").addEventListener("click", function (e) { if (e.target.closest("[data-dsa-cerrar]") || e.target === this) this.close(); });
    $("dsa-aj-extra").addEventListener("input", textoTope);
    $("dsa-aj-guardar").addEventListener("click", guardarAjustes);
    $("dsa-aj-forma").addEventListener("submit", function (e) { e.preventDefault(); guardarAjustes(); });
    $("dsa-aj-dlg").addEventListener("click", function (e) { if (e.target.closest("[data-dsa-aj-cerrar]") || e.target === this) this.close(); });
    $("dsa-lista").addEventListener("click", function (e) {
        var b = e.target.closest("[data-tope],[data-activo],[data-ver-cuenta],[data-reactivar],[data-ajustes]");
        if (!b) return;
        if (b.dataset.ajustes) abrirAjustes(b.dataset.ajustes);
        else if (b.dataset.reactivar) reactivar(b.dataset.reactivar, b);
        else if (b.dataset.tope) cambiarTope(b.dataset.tope);
        else if (b.dataset.activo) activar(b.dataset.activo, b.dataset.valor);
        else verComo(b.dataset.verCuenta);
    });

    window.DespachosAdmin = { cargar: cargar };
})();
