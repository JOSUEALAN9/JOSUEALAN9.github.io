/**
 * paso-cliente.js — el paso "¿Para quién?" que abre cada herramienta.
 *
 * Este patrón nació en Declaraciones y ahora lo usan también Constancias
 * y Opinión. La idea: antes de pedirte archivos, contraseñas o fechas,
 * la herramienta pregunta de quién es el trabajo. Elegir un cliente del
 * directorio o subir la e.firma de alguien que no está registrado son dos
 * caminos del mismo paso, no dos módulos distintos.
 *
 * Camino "Con una e.firma": ya no se teclea el RFC. Para alguien que no
 * está en el directorio siempre hace falta su e.firma, y el .cer ya trae
 * el RFC, el nombre y la vigencia. Se lee en el navegador
 * (assets/js/comun/leer-cer.js) y el .cer viaja en `elegido.cer` para que el
 * módulo no lo vuelva a pedir. Solo si el .cer no se puede leer aparece
 * el campo para escribir el RFC a mano.
 *
 * Cuando llegas desde la ficha de un cliente (?rfc=...&cliente=...) el
 * paso se resuelve automáticamente y se colapsa a una línea. Si no, se resuelve con
 * la EMPRESA ACTIVA del selector general de la barra; "Cambiar" deja
 * elegir otro cliente o un RFC sin registrar (herramienta rápida) solo
 * para este trabajo, sin cambiar la empresa activa. Si cambias de empresa
 * en la barra, el paso se actualiza automáticamente (salvo que hayas elegido a mano).
 *
 * Con `soloRfc: true` (Descarga masiva: se puede entrar al portal con contraseña)
 * también se acepta escribir solo el RFC, sin .cer. Si el elegido no está en el
 * directorio, el botón "Registrar" lo da de alta ahí mismo (sin salir de la
 * herramienta); `alRegistrar(elegido)` avisa al módulo.
 *
 *   PasoCliente.montar({
 *       contenedor: "paso-cliente",
 *       alElegir: function (elegido) { ... },
 *           // {rfc, alias, esCliente, efirmaGuardada, ciecGuardada (contraseña del portal),
 *           //  cer (File, solo si llegó por e.firma), nombreCert, vigenteHasta}
 *       alLimpiar: function () { ... },
 *       enlace: "id"     // (pase 49 D1) dónde va «Cambiar empresa ▾» en la fila del título
 *   });
 *
 * 4-dic-2026 (pase 49 D1, el dueño eligió la opción A del tema 1): con `enlace`, el botón «Cambiar empresa» de su propia línea
 * sube a la fila del título como el enlace de todos los módulos (comun/cambiar-empresa.js): sus empresas con buscador y, al
 * final, «Otra sin registrar (con su .cer)…», que abre este paso para subir su .cer. Elegir una es solo para este trabajo;
 * si no es la de la barra, barra.js pone la franja «Trabajando con… Volver a…» (la tarjeta de aquí ya no se enseña). Solo
 * el RFC que falta dar de alta sigue enseñando su tarjeta, con «Registrar».
 */
(function () {
    "use strict";

    var API = window.Fiscontable.API;
    var PATRON_RFC = /^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/;

    var esc = window.Fiscontable.escapar;

    function fechaCorta(f) {
        return f.toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" });
    }

    /** Un RFC mexicano válido: 12 para moral, 13 para física. */
    function rfcValido(rfc) {
        return (rfc.length === 12 || rfc.length === 13) && PATRON_RFC.test(rfc);
    }

    function montar(opciones) {
        var caja = typeof opciones.contenedor === "string"
            ? document.getElementById(opciones.contenedor)
            : opciones.contenedor;
        if (!caja) return null;

        var clientes = [];
        var elegido = null;
        var enlace = null;           // (pase 49 D1) «Cambiar empresa ▾» de la fila del título

        caja.innerHTML =
            '<div class="pc-marco">' +
              '<div class="pc-abierto" id="pc-abierto">' +
                '<div class="pc-titulo">¿Para quién es este trabajo?</div>' +
                '<div class="pc-campos">' +
                  '<label class="pc-campo">' +
                    '<span class="pc-etiqueta">Uno de tus clientes</span>' +
                    '<select class="pc-control" id="pc-select" disabled>' +
                      '<option value="">Cargando tu directorio…</option></select>' +
                  "</label>" +
                  '<div class="pc-o"><span>o</span></div>' +
                  '<div class="pc-campo">' +
                    '<span class="pc-etiqueta">Alguien que no tienes registrado</span>' +
                    '<label class="pc-control" for="pc-cer" id="pc-cer-boton" tabindex="0" role="button" ' +
                      'style="display:block;box-sizing:border-box;cursor:pointer;text-align:center;font-weight:600;color:var(--acento)">' +
                      "Subir su e.firma (.cer)</label>" +
                    '<input type="file" id="pc-cer" accept=".cer" ' +
                      'style="position:absolute;width:1px;height:1px;opacity:0;pointer-events:none">' +
                    (opciones.soloRfc ? '<button type="button" class="pc-solo-rfc" id="pc-solo-rfc">o escribe solo su RFC (entrar con contraseña)</button>' : "") +
                  "</div>" +
                "</div>" +
                '<span class="pc-pista" id="pc-pista"></span>' +
                '<label class="pc-campo" id="pc-manual" style="display:none;margin-top:10px;max-width:320px">' +
                  '<span class="pc-etiqueta">Escribe su RFC</span>' +
                  '<input class="pc-control pc-rfc" id="pc-rfc" type="text" inputmode="text" ' +
                    'autocomplete="off" spellcheck="false" maxlength="13" placeholder="XAXX010101000">' +
                "</label>" +
              "</div>" +
              '<div class="pc-cerrado" id="pc-cerrado" hidden>' +
                '<div class="pc-quien">' +
                  '<span class="pc-inicial" id="pc-inicial">·</span>' +
                  '<span><span class="pc-nombre" id="pc-nombre"></span>' +
                  '<span class="pc-rfc-chico" id="pc-rfc-chico"></span></span>' +
                "</div>" +
                '<div class="pc-derecha">' +
                  '<span class="pc-sello" id="pc-sello" hidden></span>' +
                  '<button type="button" class="pc-volver" id="pc-volver" hidden></button>' +
                  '<button type="button" class="pc-registrar" id="pc-registrar" hidden title="Darlo de alta en tu directorio">Registrar</button>' +
                  '<button type="button" class="pc-cambiar" id="pc-cambiar" title="Elegir otra de tus empresas, solo para este trabajo">Cambiar empresa</button>' +
                "</div>" +
              "</div>" +
              // Alta rápida sin salir de la herramienta: nombre y tipo de sociedad (antes era una ventanita del navegador)
              '<form class="pc-alta" id="pc-alta" hidden>' +
                '<label class="pc-campo"><span class="pc-etiqueta">Nombre en tu directorio</span><input class="pc-control" id="pc-alta-nombre" maxlength="120" autocomplete="off"></label>' +
                '<label class="pc-campo"><span class="pc-etiqueta">Tipo de sociedad</span><select class="pc-control" id="pc-alta-tipo">' +
                  ["", "S.A. de C.V.", "S.A.", "S. de R.L. de C.V.", "S. de R.L.", "S.C.", "S.A.S.", "S.A.S. de C.V.", "S.A.P.I. de C.V.", "A.C.", "Persona física", "Otra"]
                    .map(function (t) { return '<option value="' + t + '">' + (t || "Elegir…") + "</option>"; }).join("") +
                "</select></label>" +
                '<div class="pc-alta__botones"><button type="submit" class="fc-btn fc-btn--principal" id="pc-alta-guardar">Registrar</button>' +
                '<button type="button" class="fc-btn fc-btn--discreto" id="pc-alta-cancelar">Cancelar</button></div>' +
                '<p class="pc-pista" id="pc-alta-error" hidden></p>' +
              "</form>" +
              // 19-nov-2026: una empresa que ya tenía accesos guardados confirma una sola vez la autorización de su titular
              '<div class="pc-autoriza" id="pc-autoriza" hidden style="margin-top:10px"></div>' +
            "</div>";

        var select = caja.querySelector("#pc-select");
        var campoRfc = caja.querySelector("#pc-rfc");
        var campoCer = caja.querySelector("#pc-cer");
        var botonCer = caja.querySelector("#pc-cer-boton");
        var bloqueManual = caja.querySelector("#pc-manual");
        var cerPendiente = null;     // .cer que no se pudo leer: viaja con el RFC tecleado
        var pista = caja.querySelector("#pc-pista");
        var abierto = caja.querySelector("#pc-abierto");
        var cerrado = caja.querySelector("#pc-cerrado");

        function limpiarPista() { pista.textContent = ""; pista.className = "pc-pista"; }

        function colapsar(datos) {
            elegido = datos;
            caja.querySelector("#pc-inicial").textContent = (datos.alias || datos.rfc).charAt(0).toUpperCase();
            caja.querySelector("#pc-nombre").textContent = datos.alias || datos.nombreCert || "RFC sin registrar";
            var linea = datos.rfc;
            if (datos.vigenteHasta) {
                var dias = Math.floor((datos.vigenteHasta - new Date()) / 86400000);
                linea += " · e.firma vigente hasta " + fechaCorta(datos.vigenteHasta) +
                    (dias <= 30 ? " (vence en " + dias + (dias === 1 ? " día)" : " días)") : "");
            }
            caja.querySelector("#pc-rfc-chico").textContent = linea;

            var sello = caja.querySelector("#pc-sello");
            if (datos.efirmaGuardada) {
                sello.textContent = "e.firma guardada";
                sello.hidden = false;
            } else if (!datos.esCliente) {
                sello.textContent = "No está en tu directorio";
                sello.hidden = false;
            } else {
                sello.hidden = true;
            }
            caja.querySelector("#pc-registrar").hidden = !!datos.esCliente;
            caja.classList.toggle("pc--empresa", !!datos.deEmpresa);
            caja.classList.toggle("pc--otro", !datos.deEmpresa);
            var volver = caja.querySelector("#pc-volver");
            volver.hidden = true;
            if (!datos.deEmpresa && window.Fiscontable.empresaActiva) {
                window.Fiscontable.empresaActiva().then(function (empresa) {
                    var activa = datosDeEmpresa(empresa);
                    if (!activa || activa.rfc === datos.rfc || elegido !== datos) return;
                    caja.querySelector("#pc-rfc-chico").textContent = linea + " · no es tu empresa activa";
                    volver.textContent = "Volver a " + (activa.alias || activa.rfc);
                    volver.hidden = false;
                    volver.onclick = function () { colapsar(activa); };
                });
            }

            abierto.hidden = true;
            cerrado.hidden = false;
            if (enlace) {
                enlace.poner(datos.rfc, datos.alias || datos.nombreCert || datos.rfc);
                caja.classList.toggle("pc--cabeza", !!datos.esCliente);       // la franja de barra.js dice para quién es
            }
            // 20-nov-2026 (el dueño: «que no acepte… lo de otro contribuyente»): solo se trabaja con empresas dadas de alta. Si el
            // RFC no está en tu directorio, primero «Registrar» (cuenta en el tope de tu plan); al registrarlo, sigue solo.
            if (!datos.esCliente) {
                sello.textContent = "Falta darlo de alta";
                sello.hidden = false;
                pista.textContent = "Para trabajar con este RFC, primero dalo de alta con «Registrar». Cuenta en el tope de empresas de tu plan.";
                pista.className = "pc-pista pc-pista--mal";
                if (opciones.alLimpiar) opciones.alLimpiar();
                return;
            }
            avisoAutorizacion(datos);
            if (opciones.alElegir) opciones.alElegir(datos);
        }

        /* El aviso amable de la autorización del titular (19-nov-2026): solo si la empresa ya tenía e.firma, contraseña o
           sellos guardados de antes y nadie lo ha confirmado. No detiene nada: se confirma una vez y ya no sale. */
        function avisoAutorizacion(datos) {
            var franja = caja.querySelector("#pc-autoriza");
            var cli = clientes.find(function (x) { return x.rfc === datos.rfc; });
            datos.autorizada = !!(cli && cli.autorizada);
            if (!franja) return;
            franja.hidden = true; franja.innerHTML = "";
            if (!cli || !cli.autorizacion_pendiente || !window.FcAutorizacion) return;
            window.FcAutorizacion.franja(franja, { rfc: cli.rfc, nombre: cli.alias, origen: opciones.origen || (location.pathname.split("/")[2] || "web"),
                alConfirmar: function () { cli.autorizada = true; cli.autorizacion_pendiente = false; datos.autorizada = true; } });
        }

        function reabrir() {
            elegido = null;
            var franja = caja.querySelector("#pc-autoriza"); if (franja) { franja.hidden = true; franja.innerHTML = ""; }
            caja.classList.remove("pc--empresa", "pc--otro");
            cerrado.hidden = true;
            abierto.hidden = false;
            select.value = "";
            campoRfc.value = "";
            campoCer.value = "";
            cerPendiente = null;
            bloqueManual.style.display = "none";
            botonCer.textContent = "Subir su e.firma (.cer)";
            limpiarPista();
            if (enlace) { enlace.poner(""); caja.classList.remove("pc--cabeza"); }
            if (opciones.alLimpiar) opciones.alLimpiar();
            select.focus();
        }

        caja.querySelector("#pc-cambiar").addEventListener("click", reabrir);

        // Darlo de alta en el directorio sin salir de la herramienta
        var alta = caja.querySelector("#pc-alta");
        caja.querySelector("#pc-registrar").addEventListener("click", function () {
            if (!elegido || elegido.esCliente) return;
            var base = (elegido.alias || elegido.nombreCert || "").trim();
            var tipo = "";
            [[/,?\s*S\.?\s*A\.?\s*DE\s*C\.?\s*V\.?$/i, "S.A. de C.V."], [/,?\s*S\.?\s*DE\s*R\.?\s*L\.?\s*DE\s*C\.?\s*V\.?$/i, "S. de R.L. de C.V."],
             [/,?\s*S\.?\s*C\.?$/i, "S.C."], [/,?\s*S\.?\s*A\.?$/i, "S.A."]].some(function (x) {
                if (x[0].test(base)) { tipo = x[1]; base = base.replace(x[0], "").trim(); return true; } return false;
            });
            caja.querySelector("#pc-alta-nombre").value = base;
            caja.querySelector("#pc-alta-tipo").value = elegido.rfc.length === 13 ? "Persona física" : tipo;
            caja.querySelector("#pc-alta-error").hidden = true;
            alta.hidden = false;
            caja.querySelector("#pc-alta-nombre").focus();
        });
        caja.querySelector("#pc-alta-cancelar").addEventListener("click", function () { alta.hidden = true; });
        alta.addEventListener("submit", async function (ev) {
            ev.preventDefault();
            var alias = caja.querySelector("#pc-alta-nombre").value.trim();
            var error = caja.querySelector("#pc-alta-error");
            if (!alias) { error.textContent = "Escribe el nombre."; error.className = "pc-pista pc-pista--mal"; error.hidden = false; return; }
            var boton = caja.querySelector("#pc-registrar"), guardar = caja.querySelector("#pc-alta-guardar");
            guardar.disabled = true;
            try {
                var r = await fetch(API + "/api/clientes", {
                    method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ rfc: elegido.rfc, alias: alias, tipo_sociedad: caja.querySelector("#pc-alta-tipo").value })
                });
                if (!r.ok) throw new Error(await window.Fiscontable.leerError(r));
                clientes.push({ rfc: elegido.rfc, alias: alias, efirma_guardada: false, ciec_guardada: false });
                elegido.esCliente = true;
                elegido.alias = alias;
                caja.querySelector("#pc-nombre").textContent = alias;
                caja.querySelector("#pc-inicial").textContent = alias.charAt(0).toUpperCase();
                caja.querySelector("#pc-sello").textContent = "Registrado";
                caja.querySelector("#pc-sello").hidden = false;
                boton.hidden = true;
                alta.hidden = true;
                limpiarPista();
                if (opciones.alRegistrar) opciones.alRegistrar(elegido);
                avisoAutorizacion(elegido);
                if (opciones.alElegir) opciones.alElegir(elegido);
            } catch (e) {
                error.textContent = "No se pudo registrar: " + (e.message || "error");
                error.className = "pc-pista pc-pista--mal"; error.hidden = false;
            }
            guardar.disabled = false;
        });

        var botonSoloRfc = caja.querySelector("#pc-solo-rfc");
        if (botonSoloRfc) botonSoloRfc.addEventListener("click", function () {
            select.value = "";
            campoCer.value = "";
            cerPendiente = null;
            botonCer.textContent = "Subir su e.firma (.cer)";
            limpiarPista();
            bloqueManual.style.display = "block";
            campoRfc.focus();
        });

        select.addEventListener("change", function () {
            if (!select.value) return;
            campoRfc.value = "";
            campoCer.value = "";
            cerPendiente = null;
            bloqueManual.style.display = "none";
            limpiarPista();
            var c = clientes.find(function (x) { return x.rfc === select.value; });
            if (!c) return;
            colapsar({
                rfc: c.rfc,
                alias: c.alias,
                esCliente: true,
                efirmaGuardada: !!c.efirma_guardada,
                ciecGuardada: !!c.ciec_guardada
            });
        });

        // El RFC suelto se confirma con Enter o al salir del campo: así no
        // se dispara media consulta por cada letra que escribes.
        function confirmarRfcSuelto() {
            var rfc = campoRfc.value.trim().toUpperCase();
            if (!rfc) { limpiarPista(); return; }

            if (!rfcValido(rfc)) {
                pista.textContent = "Un RFC lleva 12 caracteres (moral) o 13 (física). Revisa este.";
                pista.className = "pc-pista pc-pista--mal";
                return;
            }
            limpiarPista();
            var yaEsCliente = clientes.find(function (x) { return x.rfc === rfc; });
            if (yaEsCliente) {
                colapsar({
                    rfc: yaEsCliente.rfc,
                    alias: yaEsCliente.alias,
                    esCliente: true,
                    efirmaGuardada: !!yaEsCliente.efirma_guardada,
                    ciecGuardada: !!yaEsCliente.ciec_guardada
                });
                return;
            }
            colapsar({ rfc: rfc, alias: null, esCliente: false, efirmaGuardada: false, cer: cerPendiente });
        }

        /* ---- Camino "Con una e.firma" ---- */

        function pistaMal(texto) { pista.textContent = texto; pista.className = "pc-pista pc-pista--mal"; }

        botonCer.addEventListener("keydown", function (e) {
            if (e.key === "Enter" || e.key === " ") { e.preventDefault(); campoCer.click(); }
        });

        campoCer.addEventListener("change", async function () {
            var archivo = campoCer.files[0];
            if (!archivo) return;
            select.value = "";
            bloqueManual.style.display = "none";
            cerPendiente = null;
            pista.className = "pc-pista";
            pista.textContent = "Leyendo el certificado…";
            botonCer.textContent = archivo.name;

            var cert = typeof window.leerCertificado === "function" ? await window.leerCertificado(archivo) : null;

            if (!cert || !cert.rfc) {
                // Respaldo: el .cer sí se usa, pero el RFC se escribe a mano.
                cerPendiente = archivo;
                bloqueManual.style.display = "block";
                pistaMal("No pudimos leer el RFC de este archivo. Revisa que sea el .cer de la e.firma " +
                    "(no el .key ni el de sellos) o escribe el RFC abajo.");
                campoRfc.focus();
                return;
            }
            if (cert.vencido) {
                campoCer.value = "";
                botonCer.textContent = "Subir su e.firma (.cer)";
                pistaMal("La e.firma de " + (cert.nombre || cert.rfc) + " venció el " + fechaCorta(cert.vigenteHasta) +
                    ". El SAT no la va a aceptar; hace falta la e.firma vigente.");
                return;
            }

            limpiarPista();
            var c = clientes.find(function (x) { return x.rfc === cert.rfc; });
            colapsar({
                rfc: cert.rfc,
                alias: c ? c.alias : null,
                esCliente: !!c,
                efirmaGuardada: !!(c && c.efirma_guardada),
                ciecGuardada: !!(c && c.ciec_guardada),
                cer: archivo,
                nombreCert: cert.nombre,
                vigenteHasta: cert.vigenteHasta
            });
        });

        campoRfc.addEventListener("input", function () {
            campoRfc.value = campoRfc.value.toUpperCase();
            limpiarPista();
        });
        campoRfc.addEventListener("blur", confirmarRfcSuelto);
        campoRfc.addEventListener("keydown", function (e) {
            if (e.key === "Enter") { e.preventDefault(); confirmarRfcSuelto(); }
        });

        async function cargarClientes() {
            try {
                var resp = await fetch(API + "/api/clientes", { credentials: "include" });
                if (!resp.ok) throw new Error();
                clientes = await resp.json();
            } catch (e) {
                clientes = [];
                select.innerHTML = '<option value="">No pudimos cargar tu directorio</option>';
                pista.textContent = "Puedes seguir subiendo la e.firma mientras tanto.";
                pista.className = "pc-pista";
                resolverParametros();
                return;
            }

            select.disabled = false;
            select.innerHTML = '<option value="">Selecciona un cliente…</option>' +
                clientes.map(function (c) {
                    return '<option value="' + esc(c.rfc) + '">' + esc(c.alias) + " · " + esc(c.rfc) + "</option>";
                }).join("");

            if (!clientes.length) {
                select.innerHTML = '<option value="">Todavía no tienes clientes registrados</option>';
                select.disabled = true;
            }
            resolverParametros();
        }

        // Llegada desde la ficha de un cliente. Antes, si el RFC de la URL
        // no estaba en la lista, el select quedaba vacío y no pasaba nada
        // ni se avisaba; ahora cae al camino de RFC suelto.
        function resolverParametros() {
            var p = new URLSearchParams(window.location.search);
            var rfc = (p.get("rfc") || "").trim().toUpperCase();
            if (!rfc) { aplicarEmpresaActiva(); return; }

            var c = clientes.find(function (x) { return x.rfc === rfc; });
            if (c) {
                colapsar({ rfc: c.rfc, alias: c.alias, esCliente: true, efirmaGuardada: !!c.efirma_guardada, ciecGuardada: !!c.ciec_guardada });
                return;
            }
            if (rfcValido(rfc)) {
                colapsar({ rfc: rfc, alias: p.get("cliente") || null, esCliente: false, efirmaGuardada: false });
                return;
            }
            pista.textContent = "El RFC de la liga (" + esc(rfc) + ") no tiene forma válida. Elige al cliente o sube su e.firma.";
            pista.className = "pc-pista pc-pista--mal";
        }

        // Empresa activa del selector general
        function datosDeEmpresa(empresa) {
            var c = empresa && clientes.find(function (x) { return x.rfc === empresa.rfc; });
            return c ? { rfc: c.rfc, alias: c.alias, esCliente: true, efirmaGuardada: !!c.efirma_guardada, ciecGuardada: !!c.ciec_guardada, deEmpresa: true } : null;
        }
        function aplicarEmpresaActiva() {
            if (!window.Fiscontable.empresaActiva) return;
            window.Fiscontable.empresaActiva().then(function (empresa) {
                var datos = datosDeEmpresa(empresa);
                if (datos && !elegido) colapsar(datos);
            });
        }
        window.addEventListener("fiscontable:empresa", function (e) {
            if (elegido && !elegido.deEmpresa) return;     // eligió a mano para este trabajo: no se le mueve
            var datos = datosDeEmpresa(e.detail);
            if (datos) colapsar(datos);
            else if (elegido) reabrir();
        });

        if (opciones.enlace && window.FcEmpresa) {
            var lugar = typeof opciones.enlace === "string" ? document.getElementById(opciones.enlace) : opciones.enlace;
            var deCliente = function (c) {
                return { rfc: c.rfc, alias: c.alias, esCliente: true, efirmaGuardada: !!c.efirma_guardada, ciecGuardada: !!c.ciec_guardada };
            };
            if (lugar) enlace = FcEmpresa.enlace({
                lugar: lugar,
                lista: async function () { return clientes; },
                extra: [{ texto: "Otra sin registrar (con su .cer)…", sub: "Solo para este trabajo", alClic: reabrir }],
                alElegir: function (c) {
                    var x = clientes.find(function (y) { return y.rfc === c.rfc; });
                    if (!x) return;
                    window.Fiscontable.empresaActiva().then(function (a) {
                        var d = deCliente(x);
                        d.deEmpresa = !!(a && a.rfc === x.rfc);
                        colapsar(d);
                    });
                },
                alVolver: function () { window.Fiscontable.empresaActiva().then(function (a) { var d = datosDeEmpresa(a); if (d) colapsar(d); }); }
            });
            caja.querySelector("#pc-cambiar").hidden = true;
        }

        cargarClientes();

        return {
            elegido: function () { return elegido; },
            reabrir: reabrir,
            fijar: colapsar,
            enlace: function () { return enlace; }
        };
    }

    window.PasoCliente = { montar: montar, rfcValido: rfcValido };
})();
