/**
 * barra.js — el marco de Fiscontable, en un solo lugar (antes app-header.js).
 * Requiere assets/js/nucleo.js cargado antes.
 *
 * Antes cada página dibujaba su propia navegación: el mismo botón se
 * llamaba "Inicio", "Menú", "Volver" o "Clientes" según dónde estuvieras,
 * y sólo la portada tenía perfil y descargas. Ahora las doce páginas
 * montan esto y se comportan igual.
 *
 * Cómo se usa — una línea en el <body> y una en el <head>:
 *
 *   <div id="app-header"
 *        data-modulo="constancias"
 *        data-titulo="Constancias de Situación Fiscal"
 *        data-migas="Herramientas|/herramientas/"></div>
 *
 * data-modulo   clave del módulo: fija el color de acento y el permiso.
 * data-titulo   nombre de la página (último tramo de la ruta de migas).
 * data-migas    tramos anteriores, "Texto|ruta" separados por ";".
 *               La portada se agrega sola al principio; omítelo en ella.
 *
 * Lo que queda disponible para las páginas:
 *   Fiscontable.perfil()             -> Promise<perfil|null>  (se pide una vez)
 *   Fiscontable.exigirModulo(clave)  -> Promise<bool>  bloquea la vista si no
 *   Fiscontable.bloquear(mensaje)
 *   Fiscontable.aviso(mensaje, {acciones})
 *   Fiscontable.ocultarAviso()
 *   Fiscontable.abrirDescargas() / cerrarDescargas()
 *   Fiscontable.refrescarDescargas()   úsalo al lanzar un proceso nuevo
 *   Fiscontable.API                    la URL base del backend
 */
(function () {
    "use strict";

    var API = window.Fiscontable.API;

    // Los últimos errores de JavaScript de esta página: van (si la persona lo deja marcado) con «Informar un error»
    var ERRORES_JS = [];
    function anotarErrorJs(texto) {
        texto = String(texto || "").slice(0, 400);
        if (texto && ERRORES_JS[ERRORES_JS.length - 1] !== texto) ERRORES_JS.push(texto);
        if (ERRORES_JS.length > 10) ERRORES_JS.shift();
    }
    window.addEventListener("error", function (e) {
        anotarErrorJs((e.message || "Error") + (e.filename ? " · " + String(e.filename).split("/").pop().split("?")[0] + ":" + (e.lineno || 0) : ""));
    });
    window.addEventListener("unhandledrejection", function (e) {
        var r = e.reason; anotarErrorJs("Promesa: " + (r && r.message ? r.message : String(r)));
    });

    /* 23-nov-2026 (el dueño: «me sale que el servidor no pudo… ¿cómo puedes saber qué pasó?»): cada error inesperado del
       servidor trae un código corto (E-7F3A, core/error_500.py). El último que vio ESTA pestaña se guarda (sessionStorage:
       es de la pestaña) y «Informar un error» lo manda solo, para encontrarlo en Administración › Sistema › Errores del servidor. */
    var LLAVE_ULTIMO_ERROR = "fc:ultimo-error-servidor";
    function anotarCodigoError(codigo) {
        if (!/^E-[0-9A-F]{4}$/.test(String(codigo || ""))) return;
        try { sessionStorage.setItem(LLAVE_ULTIMO_ERROR, JSON.stringify({ codigo: codigo, cuando: Date.now(), pagina: location.pathname })); } catch (e) { /* sin almacenamiento */ }
    }
    function ultimoCodigoError() {
        try {
            var x = JSON.parse(sessionStorage.getItem(LLAVE_ULTIMO_ERROR) || "null");
            return x && /^E-[0-9A-F]{4}$/.test(x.codigo) && Date.now() - x.cuando < 24 * 3600e3 ? x : null;
        } catch (e) { return null; }
    }

    // Un solo lugar donde vive la identidad de cada módulo: nombre,
    // color y clave de permiso. Agregar un módulo nuevo es una línea.
    var MODULOS = {
        portada:       { nombre: "Fiscontable",           permiso: null },
        clientes:      { nombre: "Clientes",          permiso: null },
        vencimientos:  { nombre: "Vencimientos",          permiso: "clientes" },     // e.firma y sellos de todas las empresas (23-nov-2026)
        herramientas:  { nombre: "Herramientas",          permiso: null },
        conciliacion:  { nombre: "Conciliación de pagos", permiso: "conciliacion" },
        recibos_nomina: { nombre: "Recibos de nómina",    permiso: "validador" },
        envios:        { nombre: "Envíos por correo",     permiso: "envios" },
        iva:           { nombre: "Papel de trabajo de IVA", permiso: "iva" },
        // 21-dic-2026: lo retenido en facturas recibidas (a enterar) y emitidas; los mismos permisos que el papel de IVA
        ret_facturas:  { nombre: "Retenciones en facturas", permiso: "iva" },
        visores:       { nombre: "Visores del SAT",       permiso: "iva" },
        tipo_cambio:   { nombre: "Tipo de cambio",        permiso: null },          // 23-nov-2026 (decisión F): para todas las cuentas
        cierre:        { nombre: "Cierre del mes",        permiso: null },
        validador:     { nombre: "Validador SAT",         permiso: "validador" },
        xml:           { nombre: "Administración de XML", permiso: "validador" },
        constancias:   { nombre: "Constancias",           permiso: "constancias" },
        opinion:       { nombre: "Opinión 32-D",          permiso: "opinion" },
        voucheo:       { nombre: "Voucheo",               permiso: "voucheo" },
        isn:           { nombre: "Impuestos estatales",   permiso: "isn" },
        // 3-dic-2026 (pase 48 K, el dueño): «Declaraciones presentadas» (con «Declarar» a un lado se confundían). Declarar (clave
        // «presentar») abre con el mismo permiso; su primera función es la DIOT en ceros
        declaraciones: { nombre: "Declaraciones presentadas", permiso: "declaraciones" },
        // 4-dic-2026 (pase 49 D3, el dueño): «Declarar» se llama «Presentar declaraciones» (la dirección sigue igual)
        presentar:     { nombre: "Presentar declaraciones", permiso: "declaraciones" },
        descarga_xml:  { nombre: "Descarga masiva de XML", permiso: "descarga_xml" },
        retenciones:   { nombre: "CFDI de Retenciones",   permiso: "descarga_xml" },
        facturar:      { nombre: "Facturar",              permiso: "facturacion" },
        documentos:    { nombre: "Documentos",            permiso: "documentos" },
        buzon:         { nombre: "Buzón Tributario",      permiso: "buzon" },
        descargas:     { nombre: "Mis descargas",         permiso: null },
        creditos:      { nombre: "Mis créditos",          permiso: null },
        admin:         { nombre: "Administración",        permiso: null },
        configuracion: { nombre: "Configuración",         permiso: null }
    };

    // "¿Cómo se usa?": pocos pasos por herramienta (clave = data-ayuda o data-modulo)
    var AYUDA = {   // 20-nov-2026: revisadas contra cada pantalla (auditoría de las guías «Cómo se usa»)
        clientes: ["+ Registrar empresa: sube su e.firma (el RFC se obtiene automáticamente del certificado), su nombre y tipo de sociedad; la contraseña del SAT es opcional.",
                   "Toca la tarjeta (o ⋯ → Abrir ficha) para ver su ficha: datos, e.firma y contraseña, sus clientes, descarga de XML y obligaciones. También desde el lápiz ✎ del menú de empresa, arriba.",
                   "En ⋯ de cada empresa: Trabajar con esta empresa o abrir directo su constancia, opinión, declaraciones, XML o impuestos estatales.",
                   "Arriba: Subir constancias y opiniones (se guardan y dan de alta a las que falten). Con «Sacar de los que ves ▾» pides constancias u opiniones de todas las que estás viendo."],
        constancias: ["Arriba eliges Una empresa o Todos los clientes.",
                      "Una empresa: toma la empresa activa (o «Cambiar empresa»), su e.firma o la guardada, y Generar. Si ya tienes la del mes, puedes verla, bajarla, mandarla por correo o pedir una nueva.",
                      "Todos los clientes: ya vienen marcados los que tienen e.firma guardada; quita los que no quieras y Generar. Para quien no la tiene guardada, abre «Con una carpeta» y arrastra la plantilla con sus .cer y .key.",
                      "Programar una vez la deja para la noche. Lo que corre solo y lo programado está abajo, en «Automático y programado». Todo queda en Mis descargas."],
        opinion: ["Arriba eliges Una empresa o Todos los clientes.",
                  "Una empresa: toma la empresa activa (o «Cambiar empresa»), su e.firma o la guardada, y Generar. Si ya tienes la del mes, puedes verla, bajarla, mandarla por correo o pedir una nueva.",
                  "Todos los clientes: ya vienen marcados los que tienen e.firma guardada; quita los que no quieras y Generar. Para quien no la tiene guardada, abre «Con una carpeta» y arrastra la plantilla con sus .cer y .key.",
                  "Programar una vez la deja para la noche. Lo que corre solo y lo programado está abajo, en «Automático y programado». Todo queda en Mis descargas."],
        declaraciones: ["Toma la empresa activa (o «Cambiar empresa»). Solo empresas dadas de alta.",
                        "Si no tiene e.firma guardada, súbela. Elige persona moral o física, el año y los portales (nuevo o anterior).",
                        "Buscar y descargar baja solo lo que aún no tienes. Todo queda en «Declaraciones guardadas»: ahí filtras por mes y documento y bajas en ZIP lo que ves.",
                        "Programar una vez la deja para la noche. Lo que corre solo y lo programado está abajo, en «Automático y programado»."],
        // 3-dic-2026 (pase 48 K): Declarar, con la DIOT en ceros (antes en Declaraciones)
        // 4-dic-2026 (pase 49 D3): con el acomodo de Impuestos estatales (pestañas de arriba, «Una empresa | Todas mis empresas»)
        presentar: ["Arriba eliges la declaración (hoy, la DIOT en ceros) y si trabajas con una empresa o con todas.",
                    "Una empresa: los meses del año; clic en un mes para presentarlo o ver su acuse. Todas mis empresas: marca hasta 20 de un mes y «Presentar marcadas».",
                    "La ventana te enseña lo que bloquea y lo que avisa (facturas con IVA pagadas en el mes). Confirmas con «Revisé la vista previa» y tu PIN; cada acuse queda en Declaraciones presentadas."],
        facturar: ["Elige arriba la empresa que factura. La primera vez sigue «Activar facturación» o entra a Configurar: régimen, C.P., series, CSD y timbres.",
                   "Nueva factura va en 4 pasos: datos y receptor, relacionados, conceptos (también desde Excel o XML) y revisar y timbrar.",
                   "Antes de timbrar se revisa todo sin gastar timbre; al confirmar se manda al SAT.",
                   "En Emitidas bajas el XML, imprimes el PDF o cancelas desde ⋯. Una nota de crédito se relaciona con su factura.",
                   "En Pagos timbras el recibo de pago de tus facturas PPD. En Cotizaciones guardas presupuestos sin gastar timbres y luego los facturas."],
        descarga_xml: ["Elige una de tus empresas (o «Cambiar empresa») y entra con su e.firma o su contraseña. Para otro RFC, primero dalo de alta.",
                       "De fábrica usa el web service: Solicitar descarga y el SAT la prepara; la sigues en «Solicitudes al SAT», abajo.",
                       "Si la quieres al momento, cambia el Método a Portal del SAT (contraseña y captcha, o e.firma).",
                       "Los XML entran solos a Administración de XML; los de retenciones, a CFDI de Retenciones.",
                       "Descarga automática: la deja corriendo cada noche."],
        xml: ["Elige empresa y periodo arriba.",
              "Carga XML o tráelos con Descarga masiva.",
              "Revisa Recibidos o Emitidos, filtra y descarga a Excel. La nómina y los complementos de pago están en «Ir a ▾».",
              "Con lo que ves (o lo que marques): Validar estado SAT, Descargar ▾ (Excel, PDF, ZIP) o Compartir por enlace. «Ir a ▾» abre Marcas fiscales, Cancelaciones o Listas del SAT.",
              "Reportes ▾: reporte por conceptos y posibles duplicados."],
        recibos_nomina: ["Elige empresa y periodo: aquí están los recibos de nómina timbrados.",
                         "Filtra, valida ante el SAT y descarga Excel, PDF o ZIP.",
                         "Reportes ▾ → Posibles duplicados encuentra recibos timbrados dos veces."],
        validador: ["De entrada ves los XML de tu empresa (Recibidos o Emitidos). Para otros, usa Cargar XML externos: no se guardan.",
                    "Validar en el SAT: te dice si cada uno está vigente o cancelado.",
                    "Descarga el resultado en Excel."],
        listas: ["Consultar ▾ → Buscar un RFC: cualquiera, aunque no esté en tus XML.",
                 "Elige empresa y periodo: ves qué proveedores (recibidos) o clientes (emitidos) aparecen en cada lista.",
                 "Las listas se revisan con el SAT cada día hábil; en «Fecha de cada lista» ves de cuándo es cada una.",
                 "Descargar ▾: Excel de hallazgos o los acuses en PDF para dejar constancia."],
        conciliacion: ["Elige empresa y periodo arriba.",
                       "Usa las pestañas (Facturas PPD, Complementos de pago, Inconsistencias, IVA del periodo) y escoge Facturas emitidas o recibidas.",
                       "Cruza cada factura con sus pagos y notas de crédito (en pesos, al tipo de cambio del XML; con «Importes» eliges el del DOF).",
                       "El periodo es por fecha de cobro (para el IVA) o por fecha de emisión (para saber qué te deben).",
                       "Descargar ▾: Excel de la tabla o del periodo completo."],
        visores: ["Elige empresa y año arriba.",
                  "Facturado = por fecha de emisión; cobrado y pagado = flujo (PUE del mes + pagos por su fecha − notas).",
                  "Leer ahora ▾ trae lo que dice el visor del SAT (con la e.firma guardada); en «SAT contra tus XML» ves qué falta o sobra.",
                  "Clic en un mes para abrir su papel de trabajo de IVA."],
        iva: ["Elige empresa y periodo arriba.",
              "Emitidos = IVA cobrado; recibidos = IVA acreditable (respeta tus Marcas fiscales).",
              "Abre «Ver el detalle CFDI por CFDI» y revisa los avisos (PPD sin pago, proveedores en listas).",
              "Descargar ▾: Excel del papel de trabajo, CFDI por CFDI.",
              "Ver en formato SAT lo acomoda como la declaración de IVA. Escribe tu saldo a favor de meses anteriores si tienes."],
        ret_facturas: ["Elige empresa y periodo arriba.",
                       "Declaración: lo que retuviste en facturas recibidas, por renglón, listo para capturar (en pesos).",
                       "Detalle: cada factura, pago o nota que cuenta; Debió retenerse: lo que faltó o sobró retener.",
                       "Bóveda: cierra el mes con su número de operación y te avisa si después llega o se cancela algo.",
                       "Descargar Excel: el papel completo con el formato del papel de IVA."],
        isn: ["Arriba eliges el impuesto: ISN, hospedaje, informativa de hospedaje, profesiones o alcohol.",
              "Por empresa: Nuevo periodo (o Plantilla → Cargar Excel), revisa y Presentar.",
              "Masivo: elige el mes, marca empresas, Plantilla de las marcadas, llénala y Cargar Excel.",
              "Revisar en el portal te dice cuáles ya están presentadas; Presentar manda solo las marcadas que falten.",
              "El acuse queda en cada periodo; el pago en ceros solo si lo pides."],
        voucheo: ["Suelta los acuses estatales en PDF (Quintana Roo o BCS): cada uno va al papel de trabajo de su empresa y año.",
                  "O elige empresa y año y pulsa Actualizar para cargar los acuses que ya están en Impuestos estatales.",
                  "Baja cada papel en «Papeles de trabajo». Si ya tienes tu Excel con captura bancaria, súbelo y los acuses nuevos se cargan encima."],
        buzon: ["Todas mis empresas: lo que hay que atender en cada una (pendientes, cancelaciones por responder, nuevos).",
                "Marca empresas y Revisar ahora. La revisión automática se cambia con «Cambiar» (Configuración › Lo automático).",
                "Abrir (o Por empresa): comunicados completos, solicitudes de cancelación con su fecha límite y notificaciones con sus PDF.",
                "Las notificaciones nunca se abren solas: abrirlas te da por notificado. Si tienes permiso, usa «Abrir y quedar notificado»; si no, ábrela en el SAT y luego Revisar ahora."],
        marcas: ["Elige empresa, mes y Emitidas o Recibidas.",
                 "Casi todo se marca automáticamente y dice por qué; revisa «Por revisar».",
                 "Toca la casilla de un impuesto para decir si cuenta o no; el folio abre la factura.",
                 "⚙ Reglas: momento de cada impuesto, alcohol y lo aprendido. Cuando ya presentaste, cierra el mes en Configuración › Cierre de meses (con tu PIN)."],
        cancelaciones: ["«Por responder»: Buscar en el SAT y aceptar o rechazar una por una (72 horas).",
                        "«Cancelar emitidas»: elige el mes y Cancelar… en la factura (necesita el CSD en Facturar).",
                        "«Historial»: lo enviado, su resultado, Revisar en el SAT y el acuse."],
        documentos: ["Elige el tipo (SAT, Actas, IMSS, INFONAVIT) y el documento.",
                     "Escribe la CURP, RFC o NSS que pide y Solicitar. Se apartan los créditos que cuesta.",
                     "Llega en minutos u horas: queda en Mis solicitudes para bajarlo cuando quieras.",
                     "Si no se puede obtener, se te regresan los créditos."],
        creditos: ["1 crédito = $1. Con ellos se pagan los documentos (actas, constancias, IMSS…).",
                   "Para recargar: deposita o transfiere a una de las cuentas y reporta tu pago (banco, clave de rastreo y comprobante).",
                   "Cuando se valida, los créditos aparecen en tu saldo. Si un trámite falla, se reembolsan automáticamente.",
                   "Llena una vez «Datos para tu factura»: con ellos se factura cada recarga aprobada."],
        descargas: ["Aquí queda todo lo que descargan las herramientas y los procesos programados.",
                    "Descarga cada archivo o reintenta los que fallaron."],
        envios: ["+ Nuevo envío: a quién, de qué empresas, qué lleva, cada cuándo y dónde queda, en 5 pasos.",
                 "Se manda solo a las 7 de la mañana del día que toque; «Enviar ahora» lo manda en ese momento.",
                 "En «Empresas de cada envío» marcas en qué envío va cada empresa."],
        cierre: ["Elige el mes arriba: una fila por empresa y un cuadro por paso (XML, validados, constancia, 32-D, buzón, estatales, voucheo, declaración).",
                 "Clic en un cuadro abre ese módulo con la empresa elegida.",
                 "En un despacho, «Solo los míos» deja las empresas que tienes a cargo."],
        retenciones: ["Elige el periodo (meses o fechas) y Recibidas o Emitidas, como en Administración de XML.",
                      "Busca, filtra y elige columnas o una vista; clic en una retención abre su detalle y su PDF. Papel de trabajo es el resumen del año.",
                      "Descargar Excel sale como ves la tabla. Pedir al SAT las trae de Descarga masiva; también puedes Subir XML."],
        vencimientos: ["Arriba, cuántas e.firmas y sellos están vencidos, vencen en 30 o en 90 días, siguen vigentes o no tienen fecha. Pica uno para ver solo esos.",
                       "La línea de tiempo enseña los próximos 12 meses: cada círculo es una e.firma y cada rombo un sello. Pasa el cursor (o toca) para ver de quién es; pica un mes para filtrar.",
                       "En la tabla, «Renovar» o «Subir» te lleva a la ficha de Clientes (e.firma) o a Facturar › Sello digital. Si el sello no está en Facturar, sale el de su última factura emitida.",
                       "«Descargar Excel» baja lo que ves. Los días de aviso se cambian en Configuración › Avisos."],
        despacho: ["Equipo: quién está y con qué papel; el titular invita y cambia Permisos.",
                   "Solicitudes, Trámites y Bitácora: lo que piden, lo que está en curso y quién hizo qué.",
                   "Ajustes: nombre, correo de avisos y si las personas nuevas tienen su propio espacio."]
    };

    // Todos los módulos en un solo lugar: el botón «Módulos» de la barra, la portada y los recientes salen de aquí.
    var I = {
        xml: "M14 3H6a2 2 0 00-2 2v14a2 2 0 002 2h12a2 2 0 002-2V9zM14 3v6h6M10 12l-2 2.5 2 2.5M14 12l2 2.5-2 2.5",
        nube: "M7 17a4 4 0 01-.9-7.9 5 5 0 019.7-1.3A4 4 0 0117 17M12 12v8m-3-3l3 3 3-3",
        retencion: "M6 3h9l3 3v15H6zM9 9h6M9 13h6M9 17h3",
        medalla: "M12 14a5 5 0 100-10 5 5 0 000 10zM8.5 12.6L7 21l5-2.5 5 2.5-1.5-8.4",
        archivo: "M3 5a1 1 0 011-1h16a1 1 0 011 1v3H3zM5 8v11a1 1 0 001 1h12a1 1 0 001-1V8M10 12h4",
        cruce: "M4 8h13m0 0l-3-3m3 3l-3 3M20 16H7m0 0l3-3m-3 3l3 3",
        porciento: "M19 5L5 19M7 9a2 2 0 100-4 2 2 0 000 4zM17 19a2 2 0 100-4 2 2 0 000 4z",
        enviar: "M4 12l16-8-6 16-3-7zM11 13l9-9",
        doc: "M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z",
        escudo: "M9 12l2 2 4-4m5.6-4A11.9 11.9 0 0112 2.9 11.9 11.9 0 013.4 6 12 12 0 003 9c0 5.6 3.8 10.3 9 11.6 5.2-1.3 9-6 9-11.6 0-1-.1-2-.4-3z",
        bajarDoc: "M12 10v6m0 0l-3-3m3 3l3-3M7 21h10a2 2 0 002-2V7.4a1 1 0 00-.3-.7l-3.4-3.4a1 1 0 00-.7-.3H7a2 2 0 00-2 2v14a2 2 0 002 2z",
        bajar: "M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4",
        buzon: "M20 13V7a2 2 0 00-2-2H6a2 2 0 00-2 2v6m16 0v4a2 2 0 01-2 2H6a2 2 0 01-2-2v-4m16 0h-2.6a1 1 0 00-.7.3l-2.4 2.4a1 1 0 01-.7.3h-3.2a1 1 0 01-.7-.3l-2.4-2.4a1 1 0 00-.7-.3H4",
        ticket: "M9 14l6-6m-5.5.5h.01m4.99 5h.01M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16l3.5-2 3.5 2 3.5-2 3.5 2z",
        gente: "M17 20h5v-2a3 3 0 00-5.4-1.8M17 20H7m10 0v-2c0-.7-.1-1.3-.4-1.8M7 20H2v-2a3 3 0 015.4-1.8M7 20v-2c0-.7.1-1.3.4-1.8m0 0a5 5 0 019.2 0M15 7a3 3 0 11-6 0 3 3 0 016 0z",
        grafica: "M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z",
        recibo: "M9 7h6m-6 4h6m-6 4h3M5 3h14a1 1 0 011 1v16l-3-2-2 2-2-2-2 2-2-2-3 2V4a1 1 0 011-1z",
        alerta: "M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z",
        palomita: "M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z",
        lista: "M4 6.5l1.5 1.5L8 5.5M4 12.5l1.5 1.5L8 11.5M4 18.5l1.5 1.5L8 17.5M12 7h8M12 13h8M12 19h8",
        credencial: "M10 6H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V8a2 2 0 00-2-2h-5m-4 0V5a2 2 0 114 0v1m-4 0a2 2 0 104 0m-5 8a2 2 0 100-4 2 2 0 000 4zm0 0c1.306 0 2.417.835 2.83 2M9 14a3.001 3.001 0 00-2.83 2M15 11h3m-3 4h2",
        clientes: "M17 20h5v-2a4 4 0 00-3-3.87M9 20H4v-2a4 4 0 013-3.87m6-1.13a4 4 0 10-4-4 4 4 0 004 4zm6 0a4 4 0 10-4-4",
        balanza: "M12 3v18m0-18l-7 3m7-3l7 3M5 6l-3 7a3 3 0 006 0L5 6zm14 0l-3 7a3 3 0 006 0l-3-7zM8 21h8",
        prohibido: "M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636",
        moneda: "M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z",
        calendario: "M8 7V3m8 4V3M4 11h16M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2zM12 14.5V17l1.5 1"
    };
    // Menú agrupado por el trabajo del contador (aprobado el 9 nov 2026). Las direcciones no cambian.
    // cuenta: true = no va en el menú (Descargas y Créditos viven en la barra y en el menú de usuario).
    // Íconos de un solo color: el color es solo para estados, nunca para distinguir módulos.
    var GRUPOS = ["Clientes", "Comprobantes", "Cierre del mes", "Cumplimiento", "Nómina", "Facturación", "Documentos"];
    var CATALOGO = [
        { clave: "clientes", grupo: "Clientes", nombre: "Clientes", desc: "Empresas, e.firma y obligaciones", url: "/clientes/", permiso: null, icono: I.clientes, tono: "rgb(var(--g-700))", suave: "rgb(var(--g-100))" },
        // 23-nov-2026: la e.firma y el sello digital de cada empresa con su fecha de vencimiento (mismo permiso que Clientes)
        { clave: "vencimientos", grupo: "Clientes", nombre: "Vencimientos", alias: "vencimientos efirma e.firma fiel sello sellos csd sello digital certificado caducidad vigencia vence vencida expiracion renovar recordatorio", desc: "e.firma y sellos de tus empresas, con su fecha", url: "/herramientas/vencimientos/", permiso: "clientes", icono: I.calendario, tono: "rgb(var(--g-700))", suave: "rgb(var(--g-100))" },

        { clave: "xml", grupo: "Comprobantes", nombre: "Administración de XML", alias: "xml comprobantes", desc: "Tus XML por tipo, con reportes en Excel", url: "/herramientas/xml/", permiso: "validador", icono: I.xml, tono: "rgb(var(--g-700))", suave: "rgb(var(--g-100))" },
        { clave: "recibos_nomina", grupo: "Comprobantes", nombre: "Recibos de nómina", alias: "nomina recibos timbrados cfdi de nomina sueldos asimilados", desc: "Los recibos de nómina timbrados, con su Excel", url: "/herramientas/xml/?vista=nomina", permiso: "validador", icono: I.gente, tono: "rgb(var(--g-700))", suave: "rgb(var(--g-100))" },
        { clave: "descarga_xml", grupo: "Comprobantes", nombre: "Descarga masiva", alias: "descarga masiva de xml web service portal", desc: "Emitidos y recibidos de un periodo", url: "/herramientas/descarga-xml/", permiso: "descarga_xml", icono: I.nube, tono: "rgb(var(--g-700))", suave: "rgb(var(--g-100))" },
        { clave: "retenciones", grupo: "Comprobantes", nombre: "CFDI de Retenciones", alias: "retenciones cfdi de retenciones e información de pagos constancia de retenciones isr iva dividendos intereses", desc: "CFDI de retenciones emitidos y recibidos", url: "/herramientas/retenciones/", permiso: "descarga_xml", icono: I.retencion, tono: "rgb(var(--g-700))", suave: "rgb(var(--g-100))" },
        { clave: "envios", grupo: "Comprobantes", reservado: true, nombre: "Envíos por correo", alias: "envios por correo enviar xml pdf excel automatico programado zip despacho clientes semanal mensual", desc: "XML, PDF y Excel de tus empresas, solos por correo", url: "/herramientas/envios/", permiso: "envios", icono: I.enviar, tono: "rgb(var(--g-700))", suave: "rgb(var(--g-100))" },
        { clave: "validador", grupo: "Comprobantes", nombre: "Validador", alias: "validador de xml vigente cancelado", desc: "¿Vigente o cancelado ante el SAT?", url: "/herramientas/validador/", permiso: "validador", icono: I.palomita, tono: "rgb(var(--g-700))", suave: "rgb(var(--g-100))" },
        { clave: "marcas", grupo: "Comprobantes", nombre: "Marcas fiscales", desc: "Para qué impuesto cuenta cada CFDI y por qué", url: "/herramientas/xml/fiscal.html", permiso: "marcas", icono: I.balanza, tono: "rgb(var(--g-700))", suave: "rgb(var(--g-100))" },
        { clave: "cancelaciones", grupo: "Comprobantes", nombre: "Cancelaciones", desc: "Cancela emitidas y responde las que te piden", url: "/herramientas/xml/cancelaciones.html", permiso: "cancelaciones", icono: I.prohibido, tono: "rgb(var(--g-700))", suave: "rgb(var(--g-100))" },

        { clave: "cierre", grupo: "Cierre del mes", nombre: "Avance por cliente", alias: "cierre del mes cartera avance tablero clientes pendientes", desc: "Qué tiene listo cada cliente y qué le falta", url: "/herramientas/cierre/", permiso: null, icono: I.lista, tono: "rgb(var(--g-700))", suave: "rgb(var(--g-100))" },
        { clave: "visores", grupo: "Cierre del mes", nombre: "Visores del SAT", alias: "visor visores sat facturado cobrado ingresos egresos nomina isr retenido enterado cruce xml", desc: "Lo que dice el SAT contra tus XML, facturas y nómina", url: "/herramientas/visores/", permiso: "iva", icono: I.grafica, tono: "rgb(var(--g-700))", suave: "rgb(var(--g-100))" },
        { clave: "tipo_cambio", grupo: "Cierre del mes", nombre: "Tipo de cambio", alias: "tipo de cambio dolar usd dof fix banxico paridad", desc: "El del DOF de cada día y la serie FIX de Banxico, con Excel", url: "/herramientas/tipo-cambio/", permiso: null, icono: I.moneda, tono: "rgb(var(--g-700))", suave: "rgb(var(--g-100))" },
        { clave: "conciliacion", grupo: "Cierre del mes", nombre: "Conciliación de pagos", alias: "conciliacion ppd complementos de pago cobranza", num: 1, desc: "Facturas a crédito contra sus complementos de pago", url: "/herramientas/conciliacion/", permiso: "conciliacion", icono: I.cruce, tono: "rgb(var(--g-700))", suave: "rgb(var(--g-100))" },
        { clave: "iva", grupo: "Cierre del mes", nombre: "Papel de trabajo IVA", num: 2, alias: "papel de trabajo de iva", desc: "IVA cobrado y pagado del mes", url: "/herramientas/iva/", permiso: "iva", icono: I.porciento, tono: "rgb(var(--g-700))", suave: "rgb(var(--g-100))" },
        // 21-dic-2026: junto al papel de IVA. No confundir con «CFDI de Retenciones» (Comprobantes): aquí salen de las FACTURAS
        { clave: "ret_facturas", grupo: "Cierre del mes", nombre: "Retenciones en facturas", num: 3, alias: "papel de trabajo de retenciones isr iva retenido honorarios arrendamiento resico fletes enterar declaracion retenciones", desc: "ISR e IVA retenido a enterar y lo que te retuvieron", url: "/herramientas/ret-facturas/", permiso: "iva", icono: I.retencion, tono: "rgb(var(--g-700))", suave: "rgb(var(--g-100))" },
        { clave: "isn", grupo: "Cierre del mes", nombre: "Impuestos estatales", num: 4, alias: "isn nominas hospedaje", desc: "ISN, hospedaje, profesiones y alcohol (Q. Roo)", url: "/herramientas/isn/", permiso: "isn", icono: I.gente, tono: "rgb(var(--g-700))", suave: "rgb(var(--g-100))" },
        // 3-dic-2026 (pase 48 K, el dueño): Declarar deja de ser «Pronto»; su primera función es la DIOT en ceros (mismo permiso que
        // Declaraciones presentadas). 4-dic-2026 (pase 49 D3, el dueño): se llama «Presentar declaraciones» («declarar» sigue en el alias)
        { clave: "presentar", grupo: "Cierre del mes", num: 5, nombre: "Presentar declaraciones", alias: "declarar presentar declaraciones diot en ceros sin operaciones", desc: "DIOT en ceros de una o varias empresas", url: "/herramientas/declarar/", permiso: "declaraciones", icono: I.enviar, tono: "rgb(var(--g-700))", suave: "rgb(var(--g-100))" },
        { clave: "voucheo", grupo: "Cierre del mes", nombre: "Voucheo", num: 6, alias: "voucheo de impuestos acuses", desc: "Acuses estatales a tu papel de trabajo", url: "/herramientas/voucheo/", permiso: "voucheo", icono: I.ticket, tono: "rgb(var(--g-700))", suave: "rgb(var(--g-100))" },

        { clave: "opinion", grupo: "Cumplimiento", nombre: "Opinión 32-D", alias: "opinion de cumplimiento", desc: "De una empresa o de varias a la vez", url: "/herramientas/opinion/", permiso: "opinion", icono: I.escudo, tono: "rgb(var(--g-700))", suave: "rgb(var(--g-100))" },
        { clave: "constancias", grupo: "Cumplimiento", nombre: "Constancia fiscal", alias: "constancia de situacion fiscal csf", desc: "De una empresa o de varias a la vez", url: "/herramientas/constancias/", permiso: "constancias", icono: I.medalla, tono: "rgb(var(--g-700))", suave: "rgb(var(--g-100))" },
        { clave: "buzon", grupo: "Cumplimiento", nombre: "Buzón Tributario", desc: "Comunicados, cancelaciones y notificaciones", url: "/herramientas/buzon/", permiso: "buzon", icono: I.buzon, tono: "rgb(var(--g-700))", suave: "rgb(var(--g-100))" },
        { clave: "listas", grupo: "Cumplimiento", nombre: "Listas del SAT", desc: "69, 69-B y demás listas negras", url: "/herramientas/listas-sat/", permiso: "validador", icono: I.alerta, tono: "rgb(var(--g-700))", suave: "rgb(var(--g-100))" },
        { clave: "declaraciones", grupo: "Cumplimiento", nombre: "Declaraciones presentadas", alias: "declaraciones presentadas acuses guardadas", desc: "Acuses, pagos y recibos", url: "/herramientas/declaraciones/", permiso: "declaraciones", icono: I.archivo, tono: "rgb(var(--g-700))", suave: "rgb(var(--g-100))" },

        // Nómina en laboratorio: solo el administrador la ve (soloAdmin) y el servidor solo a él le entrega la página
        { clave: "nomina", grupo: "Nómina", soloAdmin: true, nombre: "Nómina", alias: "nomina motor prueba recibos imss isr", desc: "Prueba del motor de cálculo (solo administrador)", url: "/herramientas/nomina/", permiso: null, icono: "M9 7a3 3 0 106 0 3 3 0 00-6 0zM5 21v-1a5 5 0 015-5h4a5 5 0 015 5v1M17 4.5a3 3 0 010 5.5M19.5 15.5A4.5 4.5 0 0122 19.5V21", tono: "rgb(var(--g-700))", suave: "rgb(var(--g-100))" },

        { clave: "facturar", grupo: "Facturación", nombre: "Facturar", desc: "Facturas, notas de crédito y recibos de pago", url: "/herramientas/facturar/", permiso: "facturacion", icono: I.recibo, tono: "rgb(var(--g-700))", suave: "rgb(var(--g-100))" },

        // Documentos todavía no se publica: solo lo ve el administrador (como Nómina) hasta que esté listo
        { clave: "documentos", grupo: "Documentos", reservado: true, nombre: "Documentos", desc: "Actas, constancias, IMSS e INFONAVIT", url: "/herramientas/documentos/", permiso: "documentos", icono: I.credencial, tono: "rgb(var(--g-700))", suave: "rgb(var(--g-100))" },

        { clave: "descargas", grupo: "Tu cuenta", cuenta: true, nombre: "Mis descargas", alias: "descargas", desc: "Todo lo que descargan las herramientas", url: "/descargas/", permiso: null, icono: I.bajar, tono: "rgb(var(--g-700))", suave: "rgb(var(--g-100))" },
        { clave: "creditos", grupo: "Tu cuenta", cuenta: true, reservado: "documentos", nombre: "Mis créditos", alias: "creditos saldo recargar", desc: "Saldo y recargas", url: "/creditos/", permiso: null, icono: I.moneda, tono: "rgb(var(--g-700))", suave: "rgb(var(--g-100))" }
    ];

    // Lo último que usaste (para el menú «Módulos» y la portada)
    function recientes() {
        try { return JSON.parse(localStorage.getItem("fc-recientes") || "[]").filter(function (c) { return CATALOGO.some(function (m) { return m.clave === c; }); }); }
        catch (e) { return []; }
    }
    function anotarReciente(c) {
        if (!CATALOGO.some(function (m) { return m.clave === c; })) return;
        try { localStorage.setItem("fc-recientes", JSON.stringify([c].concat(recientes().filter(function (x) { return x !== c; })).slice(0, 6))); }
        catch (e) { /* sin almacenamiento: no pasa nada */ }
    }

    // Abierta dentro de la ventana de Configuración: sin barra superior (la ventana pone la suya)
    // «incrustado» solo vale DENTRO de un marco de la propia app (auditoría 16-nov): escrito a mano en la barra de
    // direcciones dejaba la página sin el bloqueo por inactividad.
    var enMarco = false; try { enMarco = window.top !== window.self; } catch (e) { enMarco = true; }
    if (enMarco && /[?&]incrustado=1\b/.test(location.search)) document.documentElement.classList.add("fc-incrustado");
    // Densidad de las tablas (Configuración › Mi perfil): cada quien en su navegador
    try { if (localStorage.getItem("fc-densidad") === "compacta") document.documentElement.classList.add("fc-compacta"); } catch (e) { /* sin almacenamiento */ }
    // …y además dentro de la página de Configuración (que ya pone título y pestañas): sin su propio encabezado
    if (/[?&]dentro=1\b/.test(location.search)) document.documentElement.classList.add("fc-dentro");
    // Opción visual elegida en /ui/ (A por defecto). Solo en este navegador, mientras se decide.
    try { var tema = localStorage.getItem("fc-tema"); if (tema === "b") document.documentElement.dataset.tema = "b"; } catch (e) { /* sin almacenamiento */ }
    // Barra de arriba oscura (por defecto) o clara: se elige en /ui/
    try { if (localStorage.getItem("fc-barra") === "clara") document.documentElement.dataset.barra = "clara"; } catch (e) { /* sin almacenamiento */ }
    var INICIO = "/inicio/";       // el tablero; la portada del dominio («/») es la página pública
    var ancla = document.getElementById("app-header");
    if (!ancla) return;

    /* 23-nov-2026 (el dueño, Avance 1 · I.1, cierre de sesión seguro): «Cerrar sesión» (y el cierre por muchas horas sin
       actividad) deja en este navegador la marca «fc-salio». Con ella, cualquier página de la app va directo a «Iniciar
       sesión» SIN pintar nada (ni la barra con lo de la vez pasada) y sin esperar al servidor: antes, al dar F5 o abrir un
       marcador, se veían unos segundos el nombre y el aviso de quien salió. La marca se quita al entrar (login.js) o cuando
       /api/mi-perfil contesta bien. Las demás pestañas se enteran por el evento «storage» y se van también; al volver con
       Atrás (página guardada por el navegador) se revisa otra vez (pageshow). Dentro de un marco no se navega: lo hace la de
       arriba. Lo personal que quedaba guardado en el navegador se borra con olvidarCuenta(). */
    var LLAVE_SALIO = "fc-salio";
    function marcaSalio() {
        try { var v = localStorage.getItem(LLAVE_SALIO); return v ? (JSON.parse(v) || { motivo: "salio" }) : null; }
        catch (e) { return null; }
    }
    function irALoginPorSalida(m) {
        document.documentElement.style.visibility = "hidden";          // nada de lo que había se vuelve a ver
        if (enMarco) return;
        // 21-dic-2026: el cierre por inactividad dice por qué y tras cuántas horas («Tu sesión se cerró porque pasaron 24 horas…»;
        // antes, el genérico «Tu sesión terminó»). Solo un motivo fijo y un número revisado; nunca un texto del servidor.
        var inactividad = !!(m && m.motivo === "inactividad");
        var datos = { motivo: inactividad ? "inactividad" : "salio", volver: location.origin + INICIO, en: Date.now() };
        if (inactividad && horasCierre(m.horas)) datos.horas = horasCierre(m.horas);
        // Después de salir, la siguiente entrada abre Inicio (no la última página de quien salió)
        try { sessionStorage.setItem("fc-entrar-datos", JSON.stringify(datos)); }
        catch (e) { /* sin almacenamiento */ }
        location.replace("/login");
    }
    /* 21-dic-2026 (el dueño: «déjalo en 24 horas»; docs/prd/bloqueo_como_netsuite.md, decisión 5): el servidor también cierra la
       sesión tras sus horas sin actividad real y contesta 403 «Tu sesión se cerró porque pasaron N horas sin actividad…»
       (core/auth.MENSAJE_CERRADA), una sola vez: borra la cookie y lo siguiente ya es 401. Esa respuesta se reconoce por su frase
       (en /api/mi-perfil o en cualquier otra consulta) y se hace lo mismo que el cierre de la página: se olvida lo personal, la marca
       de salida manda a TODAS las pestañas a «Iniciar sesión» (la cookie ya no sirve en ninguna) y ahí se lee el porqué. */
    var CIERRE_SERVIDOR = /se cerr[oó] porque pasaron (\d{1,3}) horas sin actividad/i;
    function horasCierre(h) { h = +h; return h >= 1 && h <= 720 && Math.floor(h) === h ? h : 0; }
    function cierreDelServidor(texto) {                 // las horas del cierre, o 0 si el texto no es ese cierre
        var m = typeof texto === "string" ? CIERRE_SERVIDOR.exec(texto) : null;
        return m ? (horasCierre(m[1]) || 24) : 0;
    }
    var yendoPorCierre = false;
    function sesionCerradaPorInactividad(horas) {
        if (yendoPorCierre) return;
        yendoPorCierre = true;
        olvidarCuenta(); ponerMarcaSalio("inactividad", horas);
        irALoginPorSalida({ motivo: "inactividad", horas: horas });
    }
    if (marcaSalio()) { irALoginPorSalida(marcaSalio()); return; }
    window.addEventListener("storage", function (e) {
        // Cerró sesión en otra pestaña: esta también olvida lo suyo (lo de la pestaña no lo borra la otra) y se va
        if (e.key === LLAVE_SALIO && e.newValue) { olvidarCuenta(); irALoginPorSalida(marcaSalio()); }
    });

    var clave = ancla.dataset.modulo || "portada";
    var modulo = MODULOS[clave] || MODULOS.portada;

    // Un solo acento para toda la app (tokens en common.css): el módulo ya no cambia el color

    /* ---------------------------------------------------------- útiles */

    var esc = window.Fiscontable.escapar;

    // El símbolo de Fiscontable (hoja con la esquina verde y una F). Un solo dibujo en assets/marca/simbolos.svg;
    // los colores salen de CSS (--fc-hoja, --fc-letra, --fc-esquina) según dónde se pinte.
    function simboloMarca(clase) {
        var v = (window.Fiscontable && window.Fiscontable.VERSION) || "";
        return '<svg class="fc-simbolo' + (clase ? " " + clase : "") + '" viewBox="0 0 64 64" aria-hidden="true" focusable="false">' +
               '<use href="/assets/marca/simbolos.svg?v=' + v + '#fiscontable"></use></svg>';
    }

    function ico(d, ancho) {
        return '<svg fill="none" stroke="currentColor" stroke-width="' + (ancho || 2) +
            '" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><path d="' + d + '"/></svg>';
    }

    var D = {
        ayuda:    "M12 21a9 9 0 100-18 9 9 0 000 18zM9.5 9.5a2.5 2.5 0 114.2 1.8c-.8.7-1.7 1.2-1.7 2.4M12 17h.01",
        sobre:    "M3 7a2 2 0 012-2h14a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2V7zm0 .5l9 6 9-6",
        idea:     "M9 18h6M10 21h4M12 3a6 6 0 00-3.6 10.8c.6.5 1 1.2 1.1 2h5c.1-.8.5-1.5 1.1-2A6 6 0 0012 3z",
        rayo:     "M13 10V3L4 14h7v7l9-11h-7z",
        edificio: "M3 21h18M5 21V7l7-4 7 4v14M9 9h1m-1 4h1m4-4h1m-1 4h1M10 21v-4h4v4",
        descarga: "M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4",
        campana:  "M15 17h5l-1.4-1.4A2 2 0 0118 14.2V11a6 6 0 00-4-5.7V5a2 2 0 10-4 0v.3A6 6 0 006 11v3.2a2 2 0 01-.6 1.4L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9",
        engrane:  "M10.3 4.3c.4-1.7 2.9-1.7 3.4 0a1.7 1.7 0 002.5 1.1c1.6-.9 3.3.8 2.4 2.4a1.7 1.7 0 001.1 2.5c1.7.4 1.7 2.9 0 3.4a1.7 1.7 0 00-1.1 2.5c.9 1.6-.8 3.3-2.4 2.4a1.7 1.7 0 00-2.5 1.1c-.4 1.7-2.9 1.7-3.4 0a1.7 1.7 0 00-2.5-1.1c-1.6.9-3.3-.8-2.4-2.4a1.7 1.7 0 00-1.1-2.5c-1.7-.4-1.7-2.9 0-3.4a1.7 1.7 0 001.1-2.5c-.9-1.6.8-3.3 2.4-2.4 1 .6 2.3.1 2.5-1.1zM15 12a3 3 0 11-6 0 3 3 0 016 0z",
        persona:  "M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z",
        rejilla:  "M4 5a1 1 0 011-1h4a1 1 0 011 1v4a1 1 0 01-1 1H5a1 1 0 01-1-1V5zm10 0a1 1 0 011-1h4a1 1 0 011 1v4a1 1 0 01-1 1h-4a1 1 0 01-1-1V5zM4 15a1 1 0 011-1h4a1 1 0 011 1v4a1 1 0 01-1 1H5a1 1 0 01-1-1v-4zm10 0a1 1 0 011-1h4a1 1 0 011 1v4a1 1 0 01-1 1h-4a1 1 0 01-1-1v-4z",
        salir:    "M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1",
        cerrar:   "M6 18L18 6M6 6l12 12",
        pc:       "M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z",
        alerta:   "M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z",
        candado:  "M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2z M16 11V7a4 4 0 00-8 0v4",
        flecha:   "M9 18l6-6-6-6",
        casa:     "M3 11l9-7 9 7M5 10v10h5v-6h4v6h5V10",
        lapiz:    "M15.2 5.2l3.6 3.6M4 20h4L19.5 8.5a2.5 2.5 0 00-3.6-3.6L4 16.4V20z",
        basura:   "M4 7h16M10 11v6m4-6v6M6 7l1 12a2 2 0 002 2h6a2 2 0 002-2l1-12M9 7V5a1 1 0 011-1h4a1 1 0 011 1v2",
        palomita: "M5 12.5l4.5 4.5L19 7.5",
        copiar:   "M8 8V5a1 1 0 011-1h10a1 1 0 011 1v10a1 1 0 01-1 1h-3M5 8h10a1 1 0 011 1v10a1 1 0 01-1 1H5a1 1 0 01-1-1V9a1 1 0 011-1z",
        mas:      "M12 5v14M5 12h14",
        subir:    "M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1M16 8l-4-4m0 0L8 8m4-4v12",
        carpeta:  "M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z",
        documento: "M14 3H6a2 2 0 00-2 2v14a2 2 0 002 2h12a2 2 0 002-2V9zM14 3v6h6",
        llave:    "M15 7a4 4 0 11-4.9 3.9L3 18v3h3v-2h2v-2h2l1.1-1.1A4 4 0 0115 7z",
        moneda2:  "M12 3v18M17 7H9.5a3 3 0 000 6h5a3 3 0 010 6H6",
        contraer: "M11 17l-5-5 5-5M18 17l-5-5 5-5",
        estrella: "M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z",
        calendario: "M8 7V3m8 4V3M4 11h16M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z",
        luna:     "M20.4 14.5A8.5 8.5 0 019.5 3.6a8.5 8.5 0 1010.9 10.9z",
        abajo:    "M6 9l6 6 6-6",
        equipo:   "M17 20h5v-2a3 3 0 00-5.4-1.8M17 20H7m10 0v-2c0-.7-.1-1.3-.4-1.8M7 20H2v-2a3 3 0 015.4-1.8M7 20v-2c0-.7.1-1.3.4-1.8m0 0a5 5 0 019.2 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z"
    };

    /* ------------------------------------------------------- la barra */

    function migasDesdeDatos() {
        var tramos = [];
        (ancla.dataset.migas || "").split(";").forEach(function (t) {
            if (!t.trim()) return;
            var p = t.split("|");
            tramos.push({ texto: p[0].trim(), href: (p[1] || INICIO).trim() });
        });
        return tramos;
    }

    function pintarBarra() {
        var tramos = migasDesdeDatos();
        var titulo = ancla.dataset.titulo || modulo.nombre;

        // En el teléfono no cabe la ruta completa, así que el último
        // tramo (el "padre") se convierte en una flecha de regresar y el
        // resto se esconde. En pantalla grande se ve la ruta entera.
        if (clave !== "portada" && !tramos.length) tramos.push({ texto: "Inicio", href: INICIO });
        var migas = tramos.map(function (t, i) {
            var esPadre = i === tramos.length - 1;
            // En computadora el botón «Módulos» ya lleva a cualquier herramienta: "Herramientas" e "Inicio" sobran
            var soloMovil = t.href === "/herramientas/" || t.href === INICIO;
            return '<a class="fc-miga' + (esPadre ? " fc-miga--padre" : "") + (soloMovil ? " fc-miga--solo-movil" : "") + '" href="' + esc(t.href) + '"' +
                (esPadre ? ' aria-label="Regresar a ' + esc(t.texto) + '"' : "") + ">" +
                '<span class="fc-miga__sep">' + ico(D.flecha, 2.2) + "</span>" +
                "<span>" + esc(t.texto) + "</span></a>";
        }).join("");

        if (clave !== "portada") {
            migas += '<span class="fc-miga fc-miga--actual">' +
                '<span class="fc-miga__sep">' + ico(D.flecha, 2.2) + "</span>" +
                "<span>" + esc(titulo) + "</span></span>";
        }
        if (AYUDA[ancla.dataset.ayuda || clave]) {
            migas += '<button type="button" class="fc-ayuda" id="fc-ayuda" title="Cómo se usa"><span class="fc-ayuda__icono">?</span><span class="fc-ayuda__texto">Cómo se usa</span></button>';
        }

        // 19-nov-2026 (el «brinquito»): los selectores de la barra y tu nombre llegan con el perfil y ensanchaban la barra
        // (lo de la izquierda se recorría). Nacen apartando su lugar con lo de la vez pasada (invisibles hasta confirmarlo).
        var bc = barraGuardada();
        if (!bc.empresa && !bc.periodo && !bc.nombre) bc = { empresa: "Elegir empresa", periodo: "Elegir periodo" };   // primera vez: siempre salen
        ancla.outerHTML =
            '<header class="fc-barra">' +
              '<div class="fc-barra__interior">' +
                '<a class="fc-marca" href="' + INICIO + '" title="Inicio">' +
                  '<span class="fc-marca__sello">' + simboloMarca() + "</span>" +
                  '<span class="fc-marca__nombre">fiscontable<span class="fc-marca__app">app</span></span>' +
                "</a>" +
                '<button type="button" class="fc-modulos-btn" id="fc-btn-modulos" aria-haspopup="dialog" aria-expanded="false" title="Ir a otro módulo (Ctrl+K)">' +
                  ico(D.rejilla) + '<span class="fc-modulos-btn__texto">Módulos</span></button>' +
                // La casita: Inicio siempre a la mano, también donde no hay barra lateral (celular, Configuración…)
                '<a class="fc-casa" href="' + INICIO + '" title="Inicio" aria-label="Inicio"' + (clave === "portada" ? ' aria-current="page"' : "") + ">" + ico(D.casa, 1.9) + "</a>" +
                '<nav class="fc-migas" aria-label="Ruta">' + migas + "</nav>" +
                '<div class="fc-acciones">' +
                  // Despacho (core/despachos.py del servidor): en qué espacio trabajas, siempre a la vista
                  '<button type="button" class="fc-accion fc-espacio' + (bc.espacio ? " fc-accion--reservada" : "") + '" id="fc-btn-espacio" aria-haspopup="menu" aria-expanded="false"' + (bc.espacio ? "" : " hidden") + ">" +
                    '<span class="fc-espacio__ico" id="fc-espacio-ico"></span>' +
                    '<span class="fc-accion__etiqueta fc-espacio__nombre" id="fc-espacio-nombre">' + esc(bc.espacio || "") + "</span>" +
                    '<span class="fc-empresa__flecha" aria-hidden="true">▾</span>' +
                    '<span class="fc-contador" id="fc-espacio-contador" hidden>0</span>' +
                  "</button>" +
                  '<button type="button" class="fc-accion fc-empresa' + (bc.empresa ? " fc-accion--reservada" : "") + '" id="fc-btn-empresa" aria-haspopup="menu" aria-expanded="false"' + (bc.empresa ? "" : " hidden") + ">" +
                    ico(D.edificio) +
                    '<span class="fc-accion__etiqueta fc-empresa__nombre" id="fc-empresa-nombre">' + esc(bc.empresa || "Elegir empresa") + "</span>" +
                    '<span class="fc-empresa__flecha" aria-hidden="true">▾</span>' +
                  "</button>" +
                  '<button type="button" class="fc-accion fc-empresa fc-empresa--vacia' + (bc.periodo ? " fc-accion--reservada" : "") + '" id="fc-btn-periodo" aria-haspopup="dialog" aria-expanded="false"' + (bc.periodo ? "" : " hidden") + ">" +
                    ico(D.calendario) +
                    '<span class="fc-accion__etiqueta fc-empresa__nombre" id="fc-periodo-nombre">' + esc(bc.periodo || "Elegir periodo") + "</span>" +
                    '<span class="fc-empresa__flecha" aria-hidden="true">▾</span>' +
                  "</button>" +
                  '<button type="button" class="fc-accion" id="fc-btn-actividad" aria-haspopup="dialog" aria-label="Avisos" title="Avisos">' +
                    ico(D.campana) +
                    '<span class="fc-contador" id="fc-act-contador" hidden>0</span>' +
                  "</button>" +
                  '<button type="button" class="fc-accion" id="fc-btn-descargas" aria-haspopup="dialog" aria-label="Mis descargas" title="Mis descargas">' +
                    ico(D.descarga) +
                    '<span class="fc-accion__etiqueta">Descargas</span>' +
                    '<span class="fc-contador" id="fc-contador" hidden>0</span>' +
                  "</button>" +
                  '<a class="fc-accion" id="fc-enlace-admin" href="/configuracion/" title="Configuración">' +
                    ico(D.engrane) + '<span class="fc-accion__etiqueta">Configuración</span>' +
                  "</a>" +
                  '<button type="button" class="fc-accion" id="fc-btn-perfil" aria-haspopup="menu" aria-expanded="false">' +
                    '<span class="fc-avatar" id="fc-avatar">·</span>' +
                    // 23-nov-2026 (I.1): el nombre de la vez pasada solo aparta su lugar; se ve cuando /api/mi-perfil lo confirma
                    '<span class="fc-accion__etiqueta' + (bc.nombre ? " fc-accion--reservada" : "") + '" id="fc-nombre-corto">' + esc(bc.nombre || "") + "</span>" +
                  "</button>" +
                "</div>" +
                menuPerfilHTML() + menuEspaciosHTML() + menuEmpresasHTML() + menuModulosHTML() +
              "</div>" +
            "</header>" +
            avisoHTML();
    }

    function menuPerfilHTML() {
        return '<div class="fc-menu" id="fc-menu" role="menu" hidden>' +
            '<div class="fc-menu__cabeza">' +
              // 23-nov-2026, el dueño: tu foto también aquí, y al picarla se abre en grande (solo si tienes foto)
              '<button type="button" class="fc-menu__foto" id="fc-menu-foto" role="menuitem" aria-label="Ver tu foto en grande" title="Ver en grande" hidden></button>' +
              '<div class="fc-menu__quien">' +
                '<div class="fc-menu__nombre" id="fc-menu-nombre">—</div>' +
                '<div class="fc-menu__dato" id="fc-menu-correo"></div>' +
                '<div class="fc-menu__dato" id="fc-menu-telefono"></div>' +
              "</div>" +
            "</div>" +
            '<div class="fc-menu__fila"><span>Plan</span><span class="fc-menu__plan" id="fc-menu-plan">—</span></div>' +
            '<div class="fc-menu__fila"><span>Vigencia</span><span class="fc-menu__valor" id="fc-menu-vigencia">—</span></div>' +
            '<a class="fc-menu__fila fc-menu__creditos" href="/creditos/" role="menuitem"><span>Créditos</span>' +
              '<span class="fc-menu__valor"><span id="fc-menu-creditos">—</span> · <u>Recargar</u></span></a>' +
            '<div class="fc-menu__acciones">' +
              '<button type="button" class="fc-menu__boton" id="fc-btn-editar-perfil" role="menuitem">' +
                ico(D.persona) + "Editar mi perfil</button>" +
              '<a class="fc-menu__boton" href="/agente/" role="menuitem">' +
                ico(D.pc) + "Conectar esta PC</a>" +
              '<a class="fc-menu__boton" href="/despacho/" id="fc-menu-despacho" role="menuitem" hidden>' +
                ico(D.equipo) + "Mi despacho</a>" +
              // Ayuda y contacto: las instrucciones y dos atajos de correo (soporte y sugerencias). 24-nov-2026 (auditoría contradicciones-8): un solo correo
              // de ayuda, el de las páginas públicas (contacto-publico.js) y de los correos del servidor (core/contacto.py).
              // 11-dic-2026 (el dueño): el de soporte es soporte@ (el mismo de la página de Ayuda); las sugerencias siguen a contacto@.
              '<a class="fc-menu__boton" href="/soporte/" target="_blank" rel="noopener" role="menuitem">' +
                ico(D.ayuda) + "Ayuda e instrucciones</a>" +
              // 11-dic-2026: «Conecta tu PC», el recorrido guiado (sale solo la primera vez; aquí se repite cuando quieras)
              '<button type="button" class="fc-menu__boton" id="fc-menu-conecta" role="menuitem">' +
                ico(D.pc) + "Recorrido: conecta tu PC</button>" +
              '<a class="fc-menu__boton" id="fc-menu-soporte" href="mailto:soporte@fiscontable.app?subject=' + encodeURIComponent("Soporte Fiscontable") + '" role="menuitem">' +
                ico(D.sobre) + "Escribir a soporte</a>" +
              '<a class="fc-menu__boton" id="fc-menu-sugerencia" href="mailto:contacto@fiscontable.app?subject=' + encodeURIComponent("Sugerencia para Fiscontable") + '" role="menuitem">' +
                ico(D.idea) + "Enviar una sugerencia</a>" +
              '<button type="button" class="fc-menu__boton" id="fc-menu-error" data-informar-error role="menuitem">' +
                ico(D.alerta) + "Informar un error</button>" +
              '<a class="fc-menu__boton fc-menu__boton--salir" href="' + API + '/cdn-cgi/access/logout" role="menuitem">' +
                ico(D.salir) + "Cerrar sesión</a>" +
            "</div></div>";
    }

    /* --------------------------------------------- menú «Módulos» (y Ctrl+K) */
    // El módulo de esta página, por su dirección (Listas y Validador comparten permiso, no dirección)
    // 18-nov: una página puede abrirse como parte de otro módulo (Administración de XML como «Recibos de nómina» o como
    // pestaña de Conciliación de pagos; ver herramientas/xml/vista.js): entonces manda el módulo que ella dice.
    var aqui = (ancla.dataset.moduloFijo && CATALOGO.filter(function (m) { return m.clave === clave; })[0]) ||
        CATALOGO.filter(function (m) { return m.url && location.pathname.indexOf(m.url) === 0; })
        .sort(function (a, b) { return b.url.length - a.url.length; })[0] || null;

    function menuModulosHTML() {
        return '<div class="fc-menu fc-modulos" id="fc-modulos" role="dialog" aria-label="Buscar en Fiscontable" hidden>' +
            '<input type="search" class="fc-modulos__buscar" id="fc-modulos-buscar" placeholder="Buscar en Fiscontable… (Ctrl+K)" autocomplete="off">' +
            '<div class="fc-modulos__cuerpo" id="fc-modulos-cuerpo"></div></div>';
    }

    // Lo que está en laboratorio (soloAdmin) no aparece para nadie más. Lo reservado (Documentos y sus créditos) solo lo
    // ve el administrador y la persona a quien él le asignó ese módulo: para los demás no existe (ni menú, ni buscador, ni recorrido).
    function verModulo(m) {
        var p = perfilActual, admin = !!(p && p.rol === "admin");
        if (quitado(m)) return false;
        if (m.soloAdmin) return admin;
        if (m.reservado) {
            var permiso = m.reservado === true ? m.permiso : m.reservado;
            return admin || !!(p && !p._error && (!p.solo_lectura || soloConsulta(p)) && (p.modulos_permitidos || []).indexOf(permiso) !== -1);
        }
        return true;
    }
    // 19-nov (pruebas reales): en un despacho, lo que el plan sí trae pero el titular no le dio a esta persona
    // (perfil.modulos_quitados) no es «mejora tu plan»: no se muestra en ningún lado (menú, Herramientas, buscador).
    // 23-nov-2026, el dueño: lo que el administrador le quitó a la cuenta en «personalizado» (perfil.modulos_ocultos) tampoco
    // se ve con candado: no aparece en ningún lado. Si alguien abre su dirección, sale el aviso normal del plan.
    function quitado(m) {
        var p = perfilActual, q = p && p.modulos_quitados, o = p && p.modulos_ocultos;
        if (!m || !m.permiso) return false;
        return !!((q && q.length && q.indexOf(m.permiso) !== -1) || (o && o.length && o.indexOf(m.permiso) !== -1));
    }
    function nombreTitular(p) {
        var d = p && p.espacio && p.espacio.despacho;
        return (d && d.titular_nombre) || "el titular del despacho";
    }
    // Invitación pendiente a un despacho (la cuenta nueva que crea el enlace nace como demo vencida: mientras no
    // acepte, lo primero es la invitación, no «Tu acceso venció»)
    function invitacionPendiente(p) {
        p = p || perfilActual;
        return (p && !p._error && !p.viendo_como && p.despacho && p.despacho.invitacion) || null;
    }
    function quienInvito(inv) { return (inv && (inv.invito_nombre || inv.invito)) || ""; }
    /* 22-nov-2026 (auditoría despacho-1): «Solo puede consultar» no es «venció». Quien tiene ese permiso en el despacho (con la
       licencia vigente) y el administrador en «Ver como» ven los módulos con el letrero de solo consulta; el bloqueo y el
       aviso de «Tu acceso venció» son solo para cuando la licencia de verdad no está vigente (p.vigente === false). */
    var MOTIVO_SOLO_CONSULTA = "Solo consulta: puedes ver y descargar; el titular decide los cambios.";
    function soloConsulta(p) {
        p = p || perfilActual;
        return !!(p && !p._error && p.solo_lectura && !p.sin_agente && p.vigente !== false && !p.despacho_suspendido);
    }
    function vencido(p) { return !!(p && !p._error && p.solo_lectura && !p.sin_agente && !soloConsulta(p)); }
    function motivoSoloConsulta(p) {
        p = p || perfilActual;
        if (p && p.viendo_como) return "Vista de solo lectura: estás viendo como " + (p.viendo_como.correo || "otra persona") + ". Sal de «Ver como» para hacer cambios.";
        return MOTIVO_SOLO_CONSULTA;
    }
    // 11-dic-2026: la cuenta de revisión de Microsoft Store es de solo lectura (el servidor contesta 403 a lo que no es consulta:
    // core/revision_lectura.py). Ya se le dice en su letrero (pintarLetreros); además, lo que cambia algo se apaga igual que en
    // «Solo consulta» (data-fc-cambia y lo que pregunta Fiscontable.soloConsulta()).
    var MOTIVO_REVISION = "Cuenta de revisión: puedes ver todo, pero no guardar cambios ni hacer trámites. Las empresas son de ejemplo.";
    function revisionSoloLectura(p) {
        p = p || perfilActual;
        return !!(p && !p._error && !p.viendo_como && esRevision(p));
    }
    function motivoSinCambios() { return soloConsulta() ? motivoSoloConsulta() : revisionSoloLectura() ? MOTIVO_REVISION : null; }
    // Botones de las páginas que cambian algo: con data-fc-cambia se deshabilitan solos en solo consulta, con el motivo.
    function marcarSoloConsulta(raiz) {
        var motivo = motivoSinCambios();
        if (!motivo) return;
        (raiz || document).querySelectorAll("[data-fc-cambia]").forEach(function (x) {
            if ("disabled" in x) x.disabled = true; else x.setAttribute("aria-disabled", "true");
            x.title = motivo;
        });
    }
    var vigiaSoloConsulta = null;
    function vigilarSoloConsulta() {
        var sinCambios = !!motivoSinCambios();
        document.documentElement.classList.toggle("fc-solo-consulta", sinCambios);
        if (!sinCambios) { if (vigiaSoloConsulta) { vigiaSoloConsulta.disconnect(); vigiaSoloConsulta = null; } return; }
        marcarSoloConsulta();
        if (!vigiaSoloConsulta && window.MutationObserver && document.body) {
            vigiaSoloConsulta = new MutationObserver(function () { marcarSoloConsulta(); });
            vigiaSoloConsulta.observe(document.body, { childList: true, subtree: true });
        }
    }
    function permitido(m) {
        if (!m.permiso) return true;
        var p = perfilActual;
        if (!p || p._error) return true;            // mientras carga no se ve nada como bloqueado
        // Standard sin Agente y «Solo consulta»: ven sus módulos (solo consulta); lo vencido, no
        return !vencido(p) && (p.modulos_permitidos || []).indexOf(m.permiso) !== -1;
    }

    function itemModulo(m) {
        var ok = permitido(m), actual = aqui && m.clave === aqui.clave;
        return '<a class="fc-modulos__item' + (ok ? "" : " fc-modulos__item--vedado") + (actual ? " fc-modulos__item--actual" : "") + '" href="' + esc(m.url) + '"' +
            ' style="--tono:' + m.tono + ';--tono-suave:' + m.suave + '"' + (ok ? "" : ' data-plan="' + m.clave + '" title="No incluido en tu plan"') + ">" +
            '<span class="fc-modulos__icono">' + ico(m.icono, 1.7) + "</span>" +
            '<span class="fc-modulos__texto"><strong>' + esc(m.nombre) + (ok ? "" : " 🔒") + "</strong><small>" +
            (ok ? esc(m.desc) : '<em class="fc-plan-chip">No incluido en tu plan</em>') + "</small></span></a>";
    }

    /* Todo lo que se puede abrir además de los módulos: ajustes, despacho, administración, ayuda y acciones.
       Cada quien ve solo lo que le toca (igual que en los menús). {g: grupo, n: nombre, d: descripción, u: dirección, a: otras palabras}. */
    function destinos() {
        var p = perfilActual || {}, admin = p.rol === "admin" && !p.viendo_como, mods = p.modulos_permitidos || [];
        var desp = p.despacho && p.despacho.id ? p.despacho : null, titular = !!(desp && desp.papel === "titular");
        var cfg = "/configuracion/?seccion=", adm = "/configuracion/?seccion=admin&sub=";
        var con = function (m) { return mods.indexOf(m) !== -1; };
        var L = [
            { g: "Inicio", i: D.casa, n: "Inicio", d: "Tu tablero", u: INICIO, a: "tablero portada resumen principal" },
            { g: "Tu cuenta", i: D.engrane, n: "Configuración", d: "Todos los ajustes", u: "/configuracion/", a: "ajustes preferencias opciones" },
            { g: "Tu cuenta", i: D.persona, n: "Mi perfil", d: "Nombre, teléfono, foto y tablas", u: cfg + "perfil", a: "foto imagen densidad compacta datos" },
            { g: "Tu cuenta", i: D.candado, n: "Seguridad", d: "Contraseña, dos pasos, sesiones y PIN", u: cfg + "seguridad", a: "clave verificacion codigo sesiones abiertas equipos de confianza bloqueo inactividad" },
            { g: "Tu cuenta", i: D.estrella, n: "Plan y licencia", d: "Tu plan y su vigencia", u: cfg + "plan", a: "licencia pago renovar vigencia saldo" },
            { g: "Tu cuenta", i: D.campana, n: "Avisos", d: "Qué te llega por correo", u: cfg + "avisos", a: "correo notificaciones resumen semanal" },
            // 26-nov-2026 (el dueño, k1): el correo de la mañana reemplazó al informe diario por empresa (uno por persona, no por empresa)
            // 26-nov-2026 (el dueño, tercera vuelta): una sola entrada. Los correos de antes que hoy son secciones del correo de la
            // mañana (cierre del mes, e.firma y sellos, vencimientos de obligaciones, timbres, trámites que no salieron) ya no salen
            // sueltos: se encuentran escribiendo su nombre de antes y todos abren Configuración › Avisos › «Correo de la mañana».
            { g: "Avisos por correo", i: D.campana, n: "Correo de la mañana", d: "Configuración › Avisos › Correo de la mañana: uno al día con lo de tus empresas", u: cfg + "avisos&sub=manana",
              a: "correo manana diario informe diario por empresa requiere atencion buzon listas cfdi opinion secciones · correo del cierre del mes pendientes estatales declaracion · " +
                 "correo de e.firma y sellos por vencer efirma csd vencimiento renovar dias · correo de vencimientos de obligaciones 17 anual pagos provisionales · " +
                 "correo de timbres por acabarse facturar pocos · correo de tramites que no salieron fallidos error sat" },
            { g: "Avisos por correo", i: D.campana, n: "Horario de los correos", d: "Avisos · desde qué hora y qué días llegan", u: cfg + "avisos", a: "correo horario hora madrugada sabado domingo urgente" },
            { g: "Avisos por correo", i: D.campana, n: "A quién le llegan los avisos", d: "Avisos · copias, responsables y cliente", u: cfg + "avisos", a: "correo copias destinatarios cliente responsable importes" },
            { g: "Tu cuenta", i: D.calendario, n: "Lo automático", d: "XML y retenciones de madrugada, Buzón y lo programado", u: cfg + "automatico", a: "automatico automaticos automatica programar programaciones madrugada solos" },
            { g: "Tu cuenta", i: D.calendario, n: "XML de madrugada", d: "Qué empresas bajan solas sus XML y retenciones", u: cfg + "automatico&sub=xml", a: "descarga masiva xml retenciones bajar solos", si: con("descarga_xml") },
            { g: "Tu cuenta", i: D.calendario, n: "Revisión del Buzón", d: "Qué empresas y cada cuánto (en Lo automático)", u: cfg + "automatico&sub=xml", a: "buzon tributario notificaciones frecuencia revisar", si: con("buzon") },
            { g: "Tu cuenta", i: D.calendario, n: "Lo programado", d: "Constancias, opiniones y declaraciones que tocan", u: cfg + "automatico&sub=programado", a: "programaciones constancia opinion declaraciones calendario" },
            { g: "Tu cuenta", i: D.pc, n: "Conectar esta PC", d: "Fiscontable Agente para Windows", u: "/agente/", a: "agente windows instalar descargar computadora pcs conectadas" },
            { g: "Ajustes de módulos", i: D.engrane, n: "Ajustes de Facturar", d: "Emisor, series, sello, logo y correo", u: cfg + "facturacion", a: "csd timbres folio serie smtp", si: con("facturacion") },
            // 25-nov-2026 (el dueño: «DIOT en ceros: ¿dónde está eso?»): abre la ventana de la DIOT (diot.js, #diot). 3-dic-2026 (pase 48 K):
            // ahora en Declarar
            { g: "Herramientas", i: D.documento, n: "DIOT en ceros", d: "Presentar declaraciones · la DIOT sin operaciones de una o varias empresas", u: "/herramientas/declarar/#diot", a: "diot ceros sin operaciones presentar declaracion informativa terceros proveedores", si: con("declaraciones") },
            { g: "Ajustes de módulos", i: D.engrane, n: "Impuestos por empresa", d: "Flujo o devengado, estatales y reglas", u: cfg + "impuestos", a: "reglas fiscales isr iva diot", si: con("marcas") },
            // 26-nov-2026 (el dueño, k1: «no aparece en la búsqueda de Ctrl+K»)
            { g: "Ajustes de módulos", i: D.candado, n: "Cierre de meses", d: "Configuración › Cierre de meses: cerrar o abrir meses por empresa, con PIN", u: cfg + "cierres", a: "cierre cerrar mes meses cerrados abrir candado bloquear congelar marcas fiscales pin", si: con("marcas") },
            { g: "Mi despacho", i: D.equipo, n: "Equipo del despacho", d: desp ? desp.nombre : "", u: "/despacho/", a: "despacho miembros invitar permisos", si: !!desp },
            { g: "Mi despacho", i: D.equipo, n: "Solicitudes del despacho", d: "Accesos por aprobar", u: "/despacho/?vista=solicitudes", a: "despacho aprobar acceso", si: !!desp },
            { g: "Mi despacho", i: D.equipo, n: "Bitácora del despacho", d: "Quién hizo qué", u: "/despacho/?vista=bitacora", a: "despacho registro historial", si: titular },
            { g: "Mi despacho", i: D.equipo, n: "Ajustes del despacho", d: "Nombre, reglas y migración", u: "/despacho/?vista=ajustes", a: "despacho migrar empresas", si: titular },
            { g: "Administración", i: D.llave, n: "Administración", d: "Panel del administrador", u: cfg + "admin", a: "admin panel", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "Valores de fábrica", d: "Lo que les sale por defecto a todas las cuentas", u: cfg + "fabrica", a: "admin fabrica defecto ajustes clientes bloquear", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "Informe diario por empresa", d: "Valores de fábrica · Correos", u: cfg + "fabrica&sub=correo.informe", a: "fabrica defecto informe diario empresa", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "Días en que sale el informe", d: "Valores de fábrica · Cuándo salen", u: cfg + "fabrica&sub=informe.dias", a: "fabrica defecto informe dias semana lunes viernes", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "Calendario del mes (cuándo vencen)", d: "Valores de fábrica · Correos", u: cfg + "fabrica&sub=correo.calendario", a: "fabrica defecto calendario vencimientos inicio mes 10 17", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "Recordatorio del cierre estatal", d: "Valores de fábrica · Correos", u: cfg + "fabrica&sub=correo.cierre_estatal", a: "fabrica defecto cierre estatal isn recordatorio 10", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "Recordatorio del cierre federal", d: "Valores de fábrica · Correos", u: cfg + "fabrica&sub=correo.cierre_federal", a: "fabrica defecto cierre federal declaracion acuse pago 17", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "Resumen del cierre del mes", d: "Valores de fábrica · Correos", u: cfg + "fabrica&sub=correo.cierre_resumen", a: "fabrica defecto resumen cierre cerro quien", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "Impuestos estatales: día de vencimiento", d: "Valores de fábrica · Cuándo salen", u: cfg + "fabrica&sub=cierre.estatal_dia", a: "fabrica defecto estatal vence dia 10 quintana roo", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "Recordatorio estatal: días hábiles antes", d: "Valores de fábrica · Cuándo salen", u: cfg + "fabrica&sub=cierre.estatal_aviso", a: "fabrica defecto recordatorio estatal dias habiles antes", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "Impuestos federales: día de vencimiento", d: "Valores de fábrica · Cuándo salen", u: cfg + "fabrica&sub=cierre.federal_dia", a: "fabrica defecto federal vence dia 17", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "Recordatorio federal: días hábiles antes", d: "Valores de fábrica · Cuándo salen", u: cfg + "fabrica&sub=cierre.federal_aviso", a: "fabrica defecto recordatorio federal dias habiles antes", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "Recordatorio de la DIOT: días hábiles antes", d: "Valores de fábrica · Cuándo salen", u: cfg + "fabrica&sub=cierre.diot_aviso", a: "fabrica defecto recordatorio diot dias habiles antes", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "Resumen del mes: cuándo sale", d: "Valores de fábrica · Cuándo salen", u: cfg + "fabrica&sub=cierre.resumen_dias", a: "fabrica defecto resumen cierre dias despues 17", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "Qué cuenta para dar el cierre por hecho", d: "Valores de fábrica · Cuándo salen", u: cfg + "fabrica&sub=cierre.cuenta", a: "fabrica defecto cierre cuenta acuse pago xml voucheo constancia opinion buzon", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "e.firma y sellos por vencer", d: "Valores de fábrica · Correos", u: cfg + "fabrica&sub=correo.vencimientos", a: "fabrica defecto efirma sellos csd vencer", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "e.firma y sellos: días de aviso", d: "Valores de fábrica · Cuándo salen", u: cfg + "fabrica&sub=vencimientos.dias", a: "fabrica defecto efirma sellos dias escalones aviso faltan", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "Declaraciones anuales", d: "Valores de fábrica · Correos", u: cfg + "fabrica&sub=correo.obligaciones", a: "fabrica defecto anual morales fisicas marzo abril", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "Anuales: días de anticipación", d: "Valores de fábrica · Cuándo salen", u: cfg + "fabrica&sub=obligaciones.dias_anual", a: "fabrica defecto anual morales fisicas marzo abril anticipacion", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "Timbres por acabarse", d: "Valores de fábrica · Correos", u: cfg + "fabrica&sub=correo.cuenta", a: "fabrica defecto timbres", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "Timbres: cuántos quedan para avisar", d: "Valores de fábrica · Cuándo salen", u: cfg + "fabrica&sub=cuenta.timbres", a: "fabrica defecto timbres umbral pocos cantidad", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "Trámites que no salieron (usuarios)", d: "Valores de fábrica · Correos", u: cfg + "fabrica&sub=correo.tramites", a: "fabrica defecto tramites fallidos", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "Avisos también al responsable de la empresa", d: "Valores de fábrica · Correos", u: cfg + "fabrica&sub=correo.responsables", a: "fabrica defecto despacho responsable asignado", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "Informe también al cliente", d: "Valores de fábrica · Correos", u: cfg + "fabrica&sub=correo.cliente", a: "fabrica defecto cliente informe correo ficha", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "Correos con importes", d: "Valores de fábrica · Correos", u: cfg + "fabrica&sub=correo.importes", a: "fabrica defecto importes montos facturas", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "Avisos de la campana también por correo", d: "Valores de fábrica · Correos", u: cfg + "fabrica&sub=correo.al_momento", a: "fabrica defecto avisos al momento campana correo buzon listas opinion", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "Avisarme de los trámites que no salieron", d: "Valores de fábrica · Para ti", u: cfg + "fabrica&sub=admin.tramites", a: "fabrica defecto administrador tramites fallidos aviso hora", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "Avisarme también de madrugada", d: "Valores de fábrica · Para ti", u: cfg + "fabrica&sub=admin.tramites_noche", a: "fabrica defecto administrador madrugada noche", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "Horario de los correos: desde", d: "Valores de fábrica · Horario", u: cfg + "fabrica&sub=horario.inicio", a: "fabrica defecto horario hora inicio mañana", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "Horario de los correos: hasta", d: "Valores de fábrica · Horario", u: cfg + "fabrica&sub=horario.fin", a: "fabrica defecto horario hora fin noche", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "Correos también los sábados", d: "Valores de fábrica · Horario", u: cfg + "fabrica&sub=horario.sabado", a: "fabrica defecto sabado fin de semana", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "Correos también los domingos", d: "Valores de fábrica · Horario", u: cfg + "fabrica&sub=horario.domingo", a: "fabrica defecto domingo fin de semana", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "Lo urgente al momento", d: "Valores de fábrica · Horario", u: cfg + "fabrica&sub=horario.urgentes", a: "fabrica defecto urgente buzon revocada inmediato", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "Al guardar la e.firma: bajar sus XML", d: "Valores de fábrica · Lo automático", u: cfg + "fabrica&sub=auto.xml", a: "fabrica defecto xml automatico descarga madrugada", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "Al guardar la e.firma: qué XML", d: "Valores de fábrica · Lo automático", u: cfg + "fabrica&sub=auto.xml_tipo", a: "fabrica defecto xml emitidos recibidos ambos", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "Al guardar la e.firma: cada cuándo", d: "Valores de fábrica · Lo automático", u: cfg + "fabrica&sub=auto.xml_frecuencia", a: "fabrica defecto xml frecuencia diaria semanal mensual", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "Al guardar la e.firma: retenciones", d: "Valores de fábrica · Lo automático", u: cfg + "fabrica&sub=auto.retenciones", a: "fabrica defecto retenciones automatico", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "Al guardar la e.firma: revisar el Buzón", d: "Valores de fábrica · Lo automático", u: cfg + "fabrica&sub=auto.buzon", a: "fabrica defecto buzon tributario automatico", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "Al guardar la e.firma: el sentido de su opinión", d: "Valores de fábrica · Lo automático", u: cfg + "fabrica&sub=auto.opinion", a: "fabrica defecto opinion cumplimiento 32d sentido positiva negativa", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "Opinión: cada cuándo y qué día se revisa su sentido", d: "Valores de fábrica · Lo automático", u: cfg + "fabrica&sub=auto.opinion_frecuencia", a: "fabrica defecto opinion cumplimiento 32d semanal quincenal diaria lunes dia", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "Programar constancia, opinión y declaraciones", d: "Valores de fábrica · Lo automático", u: cfg + "fabrica&sub=auto.programado", a: "fabrica defecto programaciones programado constancia opinion declaraciones todas", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "Constancia y opinión: día del mes", d: "Valores de fábrica · Lo automático", u: cfg + "fabrica&sub=programado.dia_docs", a: "fabrica defecto programaciones constancia csf opinion dia", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "Declaraciones: día del mes", d: "Valores de fábrica · Lo automático", u: cfg + "fabrica&sub=programado.dia_decl", a: "fabrica defecto programaciones declaraciones acuses dia", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "Lecturas de visores por empresa al día", d: "Valores de fábrica · Seguridad", u: cfg + "fabrica&sub=visores.lecturas_dia", a: "fabrica visores tope limite lecturas dia leer ahora", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "Bloqueo de pantalla (minutos)", d: "Valores de fábrica · Seguridad", u: cfg + "fabrica&sub=seguridad.bloqueo_min", a: "fabrica defecto bloqueo pantalla inactividad minutos", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "Intentos de PIN antes de pausar", d: "Valores de fábrica · Seguridad", u: cfg + "fabrica&sub=seguridad.pin_fallos", a: "fabrica defecto pin intentos fallidos", si: admin },
            { g: "Valores de fábrica", i: D.llave, n: "Minutos de pausa tras fallar el PIN", d: "Valores de fábrica · Seguridad", u: cfg + "fabrica&sub=seguridad.pin_pausa", a: "fabrica defecto pin pausa minutos freno", si: admin },
            { g: "Administración", i: D.llave, n: "Usuarios", d: "Cuentas, accesos y migraciones", u: adm + "usuarios", a: "admin cuentas migrar ver como", si: admin },
            { g: "Administración", i: D.llave, n: "Despachos", d: "Despachos y sus miembros", u: adm + "despachos", a: "admin", si: admin },
            { g: "Administración", i: D.llave, n: "Permisos por rol", d: "Qué módulos tiene cada plan", u: adm + "permisos", a: "admin roles planes modulos", si: admin },
            { g: "Administración", i: D.llave, n: "Demos", d: "Solicitudes de demo", u: adm + "demos", a: "admin prospectos ventas", si: admin },
            { g: "Administración", i: D.llave, n: "Licencias", d: "Emitir y revisar licencias", u: adm + "licencias", a: "admin claves ventas planes precios", si: admin },
            { g: "Administración", i: D.llave, n: "Créditos (administración)", d: "Pagos por revisar y saldos", u: adm + "creditos", a: "admin pagos paquetes cuentas", si: admin },
            { g: "Administración", i: D.llave, n: "Actividad", d: "Lo más reciente del sistema", u: adm + "actividad", a: "admin registro trabajadores", si: admin },
            { g: "Administración", i: D.llave, n: "Documentos (administración)", d: "Catálogo, precios y pedidos", u: adm + "documentos", a: "admin pedidos", si: admin },
            { g: "Administración", i: D.llave, n: "Sistema", d: "Estado, SAT, portal, log y plazos", u: adm + "sistema", a: "admin servidor respaldo bitacora listas", si: admin },
            { g: "Administración", i: D.llave, n: "Registro de trámites", d: "Quién hizo cada trámite: Vostro sin navegador, VPS o PC", u: adm + "registro", a: "ver registro trabajadores http sin navegador quien hizo agente pc vps robot", si: admin },
            { g: "Administración", i: D.llave, n: "Registro de auditoría", d: "Baja un ZIP con lo que hizo el sistema: trámites, visores, correos y tu bitácora", u: adm + "reporte", a: "auditoria auditar registro reporte claude prueba pruebas zip revisar visto bueno diagnostico", si: admin },
            { g: "Administración", i: D.llave, n: "Cuentas vencidas", d: "Planes vencidos y sus plazos", u: adm + "vencidas", a: "admin vencimiento", si: admin },
            { g: "Administración", i: D.llave, n: "Tareas automáticas y madrugada", d: "Si cada tarea salió, cuánto tardó, «Correr ahora» y la carga de la madrugada", u: adm + "tareas", a: "admin programador tareas automaticas madrugada fallas reintentar no alcanzo respaldo vps carriles", si: admin },
            { g: "Administración", i: D.llave, n: "Laboratorio", d: "Pruebas con el SAT", u: "/admin/laboratorio/", a: "admin pruebas sin navegador grabacion", si: admin },
            // 25-nov-2026 (el dueño: «no me especificaste bien dónde»): el camino completo en la descripción
            { g: "Administración", i: D.llave, n: "Probar todo", d: "Administración › Sistema, junto a Laboratorio: prueba todo con tus empresas", u: "/admin/probar/", a: "admin probar todo prueba pruebas revisar antes de produccion laboratorio sat", si: admin },
            // 26-nov-2026 (k1): lo nuevo del 25-nov también se encuentra
            { g: "Administración", i: D.llave, n: "Probar con errores", d: "Administración › Sistema, junto a Probar todo: cómo responde Fiscontable cuando algo falla", u: "/admin/probar/errores/", a: "admin probar errores escenarios fallas falla simular prueba pruebas", si: admin },
            { g: "Administración", i: D.llave, n: "Días inhábiles del SAT", d: "Administración › Sistema: los que declara el SAT, para los plazos del Buzón", u: adm + "inhabiles", a: "admin dias inhabiles festivos vacaciones diciembre julio plazos buzon notificada", si: admin },
            // 25-nov-2026 (el dueño: «Preparar reinicio… no sé dónde es eso»): directo a Sistema › Portal y acciones (admin.js, #portal)
            { g: "Administración", i: D.llave, n: "Preparar reinicio", d: "Sistema › Portal y acciones: avisa con cuenta regresiva antes de reiniciar", u: adm + "portal", a: "reiniciar reinicio avisar cuenta regresiva mantenimiento pase servidor 5 minutos", si: admin },
            { g: "Administración", i: D.llave, n: "¿Puedo reiniciar?", d: "Sistema › Portal y acciones: quién está conectado y qué se cortaría", u: adm + "portal", a: "puedo reiniciar reinicio semaforo conectados pase servidor", si: admin },
            { g: "Ayuda", i: D.ayuda, n: "Ayuda e instrucciones", d: "Cómo se usa cada parte", u: "/soporte/", a: "soporte dudas manual contacto" },
            { g: "Ayuda", i: D.alerta, n: "Informar un error", d: "Cuéntanos qué falló; llega a soporte", u: "#informar-error", a: "reportar falla bug problema no funciona soporte" },
            { g: "Administración", i: D.llave, n: "Errores informados", d: "Lo que las personas reportaron con «Informar un error»", u: adm + "errores", a: "reportes fallas bugs soporte", si: admin },
            { g: "Ayuda", i: D.documento, n: "Términos y condiciones", d: "", u: "/terminos/", a: "legal contrato" },
            { g: "Ayuda", i: D.documento, n: "Aviso de privacidad", d: "", u: "/privacidad/", a: "legal datos personales arco" },
            { g: "Ayuda", i: D.salir, n: "Cerrar sesión", d: "", u: API + "/cdn-cgi/access/logout", a: "salir desconectar" }
        ];
        return L.filter(function (x) { return x.si !== false; });
    }
    function sinAcentos(s) { return String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""); }
    /* 9-dic-2026 (pase 51, el dueño: «una ventana abierta NUNCA cambia de tamaño mientras se usa»): la lista de un menú con buscador
       se queda con el alto con el que abrió (el de su contenido, con su tope de CSS); al buscar no se encoge. Con «alto» = false
       la suelta (al cerrar, para medirla otra vez la próxima). */
    function fijarAlto(lista, alto) {
        if (!lista) return;
        lista.style.height = "";
        if (alto !== false && lista.getClientRects().length) lista.style.height = getComputedStyle(lista).height;
    }
    // 0 si no coincide; más alto, mejor: el nombre empieza así > una palabra del nombre empieza así > el nombre lo contiene >
    // una palabra de la descripción empieza así > la descripción lo contiene. Con menos de 4 letras solo cuenta el inicio de
    // palabra (si no, «pin» traería «Opinión» e «iva», «masiva»).
    function puntos(q, nombre, resto) {
        var limpio = function (s) { return " " + sinAcentos(s).replace(/[^a-z0-9ñ]+/g, " ").trim(); };
        var n = limpio(nombre), r = limpio(resto), largo = q.length >= 4;
        q = limpio(q).slice(1);
        if (!q) return 0;
        if (n.indexOf(" " + q) === 0) return 5;
        if (n.indexOf(" " + q) !== -1) return 4;
        if (largo && n.indexOf(q) !== -1) return 3;
        if (r.indexOf(" " + q) !== -1) return 2;
        return largo && r.indexOf(q) !== -1 ? 1 : 0;
    }
    function itemDestino(x) {
        return '<a class="fc-modulos__item fc-modulos__item--fila" href="' + esc(x.u) + '"' + (x.rfc ? ' data-empresa="' + esc(x.rfc) + '"' : "") +
            ' style="--tono:rgb(var(--g-700));--tono-suave:rgb(var(--g-100))">' +
            '<span class="fc-modulos__icono">' + ico(x.i, 1.7) + "</span>" +
            '<span class="fc-modulos__texto"><strong>' + esc(x.n) + "</strong>" + (x.d ? "<small>" + esc(x.d) + "</small>" : "") + "</span></a>";
    }

    function pintarModulos() {
        var q = sinAcentos((document.getElementById("fc-modulos-buscar").value || "").trim());
        var cuerpo = document.getElementById("fc-modulos-cuerpo");
        if (q) {
            // Busca en todo: módulos, ajustes, despacho, administración, ayuda y tus empresas
            var porPuntos = function (a, b) { return b.p - a.p; };
            var mods = CATALOGO.map(function (m) { return { m: m, p: !m.pronto && verModulo(m) ? puntos(q, m.nombre, m.desc + " " + m.grupo + " " + (m.alias || "")) : 0 }; })
                .filter(function (x) { return x.p; }).sort(porPuntos);
            var otros = destinos().map(function (x) { x.p = puntos(q, x.n, x.d + " " + x.g + " " + x.a); return x; }).filter(function (x) { return x.p; }).sort(porPuntos);
            var empresas = q.length < 2 ? [] : (clientesCache || []).map(function (c) {
                return { g: "Empresas", i: D.edificio, n: c.alias || c.razon_social || c.rfc, d: c.rfc, u: "#", rfc: c.rfc, p: puntos(q, (c.alias || "") + " " + c.rfc, c.razon_social || "") };
            }).filter(function (x) { return x.p; }).sort(porPuntos).slice(0, 6);
            var salida = mods.length ? '<div class="fc-modulos__grupo">Módulos</div><div class="fc-modulos__rejilla">' + mods.map(function (x) { return itemModulo(x.m); }).join("") + "</div>" : "";
            var orden = [];
            otros.forEach(function (x) { if (orden.indexOf(x.g) === -1) orden.push(x.g); });
            orden.forEach(function (g) {
                salida += '<div class="fc-modulos__grupo">' + esc(g) + '</div><div class="fc-modulos__rejilla">' + otros.filter(function (x) { return x.g === g; }).map(itemDestino).join("") + "</div>";
            });
            if (empresas.length) salida += '<div class="fc-modulos__grupo">Empresas · cambiar a</div><div class="fc-modulos__rejilla">' + empresas.map(itemDestino).join("") + "</div>";
            cuerpo.innerHTML = salida || '<p class="fc-empresas__nada">Nada coincide con «' + esc(q) + "».</p>";
            return;
        }
        var html = "";
        var rec = recientes().filter(function (c) { return !aqui || c !== aqui.clave; })
            .map(function (c) { return CATALOGO.filter(function (m) { return m.clave === c; })[0]; })
            .filter(function (m) { return m && verModulo(m); }).slice(0, 4);
        if (rec.length) {
            html += '<div class="fc-modulos__grupo">Recientes</div><div class="fc-modulos__rejilla">' +
                rec.map(itemModulo).join("") + "</div>";
        }
        GRUPOS.concat(["Tu cuenta"]).forEach(function (g) {
            var ms = CATALOGO.filter(function (m) { return m.grupo === g && !m.pronto && verModulo(m); });
            if (ms.length) html += '<div class="fc-modulos__grupo">' + esc(g) + '</div><div class="fc-modulos__rejilla">' + ms.map(itemModulo).join("") + "</div>";
        });
        html += '<p class="fc-modulos__pista">Escribe para buscar en todo: módulos, ajustes, ' + (perfilActual && perfilActual.rol === "admin" ? "administración, " : "") + "empresas y ayuda.</p>";
        cuerpo.innerHTML = html;
    }

    /* --------------------------------------------- riel: la barra lateral compartida
       Una sola pieza para la barra de módulos y el menú de Ajustes (si son iguales, son la misma).
       - Abierta con nombres la primera vez; si la persona la pliega, queda en íconos y se recuerda (para las dos).
       - Plegada: solo íconos, el nombre sale a un lado al pasar el cursor, sin ensanchar la barra. Una línea
         delgada separa los grupos. Nada cambia de lugar al plegar: solo el ancho (sin saltos).
       - Cada grupo se pliega con un clic en su título y se recuerda. En pantallas bajas solo queda abierto el
         grupo de la página actual.
       Uso: Fiscontable.riel(nav, { id, cabeza, buscar, grupos, alElegir }) → { pintar(grupos) } (ver /ui/). */
    var CLAVE_CHICO = "fc-lateral";
    function lateralChico() { try { return localStorage.getItem(CLAVE_CHICO) === "chico"; } catch (e) { return false; } }
    function ponerChico(chico) {
        try { localStorage.setItem(CLAVE_CHICO, chico ? "chico" : "grande"); } catch (e) { /* sin almacenamiento */ }
        document.documentElement.classList.toggle("fc-lateral-chico", chico);
        document.querySelectorAll(".ui-riel__plegar").forEach(function (b) {
            b.setAttribute("aria-label", chico ? "Mostrar nombres" : "Plegar a íconos");
            b.dataset.nombre = chico ? "Mostrar nombres" : "Plegar a íconos";
        });
    }
    D.buscar = "M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-4-4";
    D.abajo = "M6 9l6 6 6-6";

    // 25-dic-2026: lo elegido a la vista. Mueve solo su barra (nunca la página) y solo si lo elegido quedó fuera
    function asomar(barra, elegido) {
        if (!barra || !elegido) return;
        var b = barra.getBoundingClientRect(), r = elegido.getBoundingClientRect(), aire = 16;
        if (!b.width || !r.width) return;
        if (r.right > b.right) barra.scrollLeft += r.right - b.right + aire; else if (r.left < b.left) barra.scrollLeft -= b.left - r.left + aire;
        if (r.bottom > b.bottom) barra.scrollTop += r.bottom - b.bottom + aire; else if (r.top < b.top) barra.scrollTop -= b.top - r.top + aire;
    }
    // Las pestañas que se deslizan (teléfono): «Cotizaciones» elegida salía cortada
    new MutationObserver(function (cambios) {
        cambios.forEach(function (c) {
            if (c.target.getAttribute("aria-selected") !== "true") return;
            var barra = c.target.closest('[role="tablist"]');
            if (!barra) return;
            if (barra._fcMira) barra._fcMira.disconnect();              // también si crece después (le llega su número)
            barra._fcMira = new ResizeObserver(function () { if (barra.scrollWidth > barra.clientWidth + 1) asomar(barra, c.target); });
            barra._fcMira.observe(c.target);
        });
    }).observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ["aria-selected"] });

    function riel(nav, op) {
        var CLAVE_GRUPOS = "fc-riel-grupos:" + (op.id || "menu"), tocados = {};
        document.documentElement.classList.toggle("fc-lateral-chico", lateralChico());
        nav.classList.add("ui-riel");
        function guardados() { try { return JSON.parse(localStorage.getItem(CLAVE_GRUPOS) || "{}"); } catch (e) { return {}; } }
        function plegado(g, conActual) {
            if (g in tocados) return tocados[g];
            if (window.innerHeight < 760) return !conActual;             // pantalla baja: solo el grupo actual abierto
            return !!guardados()[g];
        }
        function icono(it) { return it.svg || ico(it.icono, 1.7); }
        function item(it) {
            var etiqueta = (it.num ? it.num + ". " : "") + it.nombre;
            var dentro = icono(it) + '<span class="ui-riel__texto">' + (it.num ? '<b class="ui-riel__num">' + it.num + "</b>" : "") + esc(it.nombre) + "</span>" +
                (it.pronto ? '<em class="ui-riel__pronto">Pronto</em>' : "") +
                (it.vedado ? '<i class="ui-riel__candado" title="No incluido en tu plan">' + ico(D.candado, 2) + "</i>" : "");
            var clase = "ui-riel__item" + (it.actual ? " ui-riel__item--actual" : "") + (it.vedado ? " ui-riel__item--vedado" : "") + (it.pronto ? " ui-riel__item--pronto" : "");
            var datos = ' data-nombre="' + esc(etiqueta + (it.pronto ? " (pronto)" : "")) + '"' + (it.id ? ' data-riel="' + esc(it.id) + '"' : "") + (it.plan ? ' data-plan="' + esc(it.plan) + '"' : "") +
                (it.actual ? ' aria-current="page"' : "");
            if (it.pronto) return '<span class="' + clase + '" aria-disabled="true"' + datos + ">" + dentro + "</span>";
            if (it.href) return '<a class="' + clase + '" href="' + esc(it.href) + '"' + datos + ">" + dentro + "</a>";
            return '<button type="button" class="' + clase + '"' + datos + ">" + dentro + "</button>";
        }
        function lista(grupos) {
            return grupos.map(function (g) {
                if (!g.titulo) return (g.separador ? '<div class="ui-riel__sep"></div>' : "") + g.items.map(item).join("");
                var conActual = g.items.some(function (x) { return x.actual; }), cerrado = plegado(g.titulo, conActual);
                // Plegada, el grupo es UN ícono (marcado si estás en uno de sus módulos) con su menú flotante
                return '<section class="ui-riel__grupo' + (cerrado ? " ui-riel__grupo--plegado" : "") + (conActual ? " ui-riel__grupo--actual" : "") + '" data-grupo="' + esc(g.titulo) + '">' +
                    '<button type="button" class="ui-riel__titulo" aria-expanded="' + !cerrado + '"><span>' + esc(g.titulo) + "</span>" + ico(D.abajo, 2) + "</button>" +
                    '<button type="button" class="ui-riel__grupo-ico' + (conActual ? " ui-riel__grupo-ico--actual" : "") + '" aria-haspopup="true" aria-expanded="false" aria-label="' + esc(g.titulo) + '">' +
                    (g.svg || ico(g.icono || D.rejilla, 1.7)) + "</button>" +
                    '<div class="ui-riel__items"><p class="ui-riel__flotante-titulo">' + esc(g.titulo) + "</p>" + g.items.map(item).join("") + "</div></section>";
            }).join("") || (op.vacio ? '<p class="ui-riel__vacio">' + esc(op.vacio) + "</p>" : "");
        }
        var b = op.buscar, chico = lateralChico();
        // Contraer siempre abajo (en los dos estados); buscar siempre arriba
        var plegar = '<button type="button" class="ui-riel__plegar" aria-label="' + (chico ? "Mostrar nombres" : "Plegar a íconos") + '" data-nombre="' + (chico ? "Mostrar nombres" : "Plegar a íconos") + '">' +
            ico(D.contraer, 1.8) + '<span class="ui-riel__texto">Contraer</span></button>';
        nav.innerHTML = (op.cabeza ? '<div class="ui-riel__cabeza"><div class="ui-riel__titulo-riel">' + op.cabeza + "</div></div>" : "") +
            (!b ? "" : b.campo
                ? '<label class="ui-riel__buscar" data-nombre="' + esc(b.texto) + '">' + ico(D.buscar, 2) + '<input type="search" autocomplete="off" placeholder="' + esc(b.texto) + '" aria-label="' + esc(b.texto) + '"></label>'
                : '<button type="button" class="ui-riel__buscar" data-nombre="' + esc(b.texto + (b.atajo ? " (" + b.atajo + ")" : "")) + '">' + ico(D.buscar, 2) +
                  '<span class="ui-riel__texto">' + esc(b.texto) + "</span>" + (b.atajo ? "<kbd>" + esc(b.atajo) + "</kbd>" : "") + "</button>") +
            '<div class="ui-riel__lista">' + lista(op.grupos || []) + "</div>" +
            // «Informar un error» siempre a la vista (computadora): al pie de la barra, sobre «Contraer»
            '<button type="button" class="ui-riel__plegar ui-riel__reportar" data-informar-error aria-label="Informar un error" data-nombre="Informar un error">' +
            ico(D.alerta, 1.8) + '<span class="ui-riel__texto">Informar un error</span></button>' + plegar;
        var caja = nav.querySelector(".ui-riel__lista"), entrada = nav.querySelector(".ui-riel__buscar input");
        // Menú flotante del grupo (plegada): sale junto a su ícono al pasar el cursor, con Tab o con un toque
        function cerrarFlotantes(salvo) {
            nav.querySelectorAll(".ui-riel__grupo--flotando").forEach(function (sec) {
                if (sec === salvo) return;
                sec.classList.remove("ui-riel__grupo--flotando"); sec.querySelector(".ui-riel__grupo-ico").setAttribute("aria-expanded", "false");
            });
        }
        function abrirFlotante(sec) {
            if (!lateralChico() || !sec) return;
            var icoG = sec.querySelector(".ui-riel__grupo-ico"), r = icoG.getBoundingClientRect();
            sec.style.setProperty("--flot-top", Math.max(8, r.top - 6) + "px");
            nav.style.setProperty("--riel-x", nav.getBoundingClientRect().right + "px");
            cerrarFlotantes(sec);
            sec.classList.add("ui-riel__grupo--flotando"); icoG.setAttribute("aria-expanded", "true");
        }
        // Con el cursor hay margen de tiempo: cruzar el hueco hasta el menú, o pasar en diagonal por el ícono de otro
        // grupo camino al menú abierto, no lo cierra ni lo cambia. Solo cambia si el cursor se queda en el otro ícono.
        var tCerrar = null, tCambiar = null;
        function esperar(fn, ms) { clearTimeout(tCambiar); tCambiar = setTimeout(fn, ms); }
        caja.addEventListener("mouseover", function (e) {
            clearTimeout(tCerrar);
            var sec = e.target.closest(".ui-riel__grupo"), abierta = nav.querySelector(".ui-riel__grupo--flotando");
            if (e.target.closest(".ui-riel__grupo--flotando > .ui-riel__items")) { clearTimeout(tCambiar); return; }   // ya llegó al menú
            if (sec && e.target.closest(".ui-riel__grupo-ico")) {
                if (!abierta || abierta === sec) { clearTimeout(tCambiar); abrirFlotante(sec); }
                else esperar(function () { abrirFlotante(sec); }, 280);
            } else if (!sec && abierta) esperar(function () { cerrarFlotantes(null); }, 280);   // sobre Inicio, Clientes…
        });
        caja.addEventListener("mouseleave", function () {
            clearTimeout(tCambiar); clearTimeout(tCerrar);
            tCerrar = setTimeout(function () { cerrarFlotantes(null); }, 450);
        });
        caja.addEventListener("focusin", function (e) { if (e.target.closest(".ui-riel__grupo-ico")) abrirFlotante(e.target.closest(".ui-riel__grupo")); });
        caja.addEventListener("focusout", function (e) { if (!caja.contains(e.relatedTarget)) cerrarFlotantes(null); });
        caja.addEventListener("keydown", function (e) { if (e.key === "Escape") cerrarFlotantes(null); });
        document.addEventListener("pointerdown", function (e) { if (!nav.contains(e.target)) cerrarFlotantes(null); });
        // El nombre que sale al pasar el cursor (plegada) se pone junto al borde derecho de esta barra, esté donde esté
        nav.addEventListener("mouseover", function () { nav.style.setProperty("--riel-x", nav.getBoundingClientRect().right + "px"); });
        nav.addEventListener("click", function (e) {
            if (e.target.closest(".ui-riel__plegar")) { cerrarFlotantes(null); ponerChico(!lateralChico()); return; }
            var gi = e.target.closest(".ui-riel__grupo-ico");
            if (gi) { var sg = gi.closest(".ui-riel__grupo"); if (sg.classList.contains("ui-riel__grupo--flotando") && e.pointerType !== "mouse") cerrarFlotantes(null); else abrirFlotante(sg); return; }
            var t = e.target.closest(".ui-riel__titulo");
            if (t) {
                var sec = t.parentElement, g = sec.dataset.grupo, cerrar = !sec.classList.contains("ui-riel__grupo--plegado");
                sec.classList.toggle("ui-riel__grupo--plegado", cerrar); t.setAttribute("aria-expanded", String(!cerrar));
                tocados[g] = cerrar;
                if (window.innerHeight >= 760) { var m = guardados(); if (cerrar) m[g] = true; else delete m[g]; try { localStorage.setItem(CLAVE_GRUPOS, JSON.stringify(m)); } catch (err) { /* sin almacenamiento */ } }
                return;
            }
            var bus = e.target.closest(".ui-riel__buscar");
            if (bus) {
                if (entrada) { if (lateralChico()) ponerChico(false); entrada.focus(); }
                else if (b && b.alAbrir) b.alAbrir(bus);
                return;
            }
            var it = e.target.closest("button.ui-riel__item[data-riel]");
            if (it && op.alElegir) op.alElegir(it.dataset.riel, e);
        });
        if (entrada && b.alEscribir) entrada.addEventListener("input", function () { b.alEscribir(entrada.value); });
        var desliza = false;
        ["wheel", "touchmove", "pointerdown", "keydown"].forEach(function (x) { caja.addEventListener(x, function () { desliza = true; }, { passive: true }); });
        function verActual() { if (!desliza) asomar(caja, caja.querySelector(".ui-riel__item--actual")); }     // dónde estás, a la vista (si nadie lo movió)
        verActual();
        return {
            nav: nav, entrada: entrada,
            pintar: function (grupos) { caja.innerHTML = lista(grupos); verActual(); }
        };
    }

    /* --------------------------------------------- barra lateral de módulos (computadora; en el teléfono, «Módulos») */
    var conLateral = !document.documentElement.classList.contains("fc-incrustado") && clave !== "configuracion";
    // Ajustes trae su propia barra (la misma pieza): misma estructura de página desde el primer pintado
    if (clave === "configuracion" && !document.documentElement.classList.contains("fc-incrustado")) document.documentElement.classList.add("fc-con-riel");
    var rielModulos = null;
    // «Informar un error» siempre a la vista en el teléfono (en computadora va al pie de la barra lateral)
    if (document.getElementById("app-header") && !document.documentElement.classList.contains("fc-incrustado") && !document.getElementById("fc-reportar")) {
        var reportar = document.createElement("button");
        reportar.type = "button"; reportar.id = "fc-reportar"; reportar.className = "fc-reportar";
        reportar.setAttribute("data-informar-error", ""); reportar.setAttribute("aria-label", "Informar un error"); reportar.title = "Informar un error";
        reportar.innerHTML = ico(D.alerta, 1.9);
        document.body.appendChild(reportar);
    }
    // Íconos de grupo (barra plegada): distintos entre sí y de los de sus módulos
    // 26-nov-2026 (el dueño: «¿por qué se cambió el panel de la izquierda?»): «Clientes» ya tiene dos módulos (Clientes y
    // Vencimientos) y por eso lleva título e ícono de grupo: el de personas, como se ve en producción.
    var ICONO_GRUPO = {
        "Clientes": I.clientes,
        "Comprobantes": "M14 3H6a2 2 0 00-2 2v14a2 2 0 002 2h12a2 2 0 002-2V9zM14 3v6h6M10 12l-2 2.5 2 2.5M14 12l2 2.5-2 2.5",
        "Cierre del mes": "M8 3v3m8-3v3M4 9h16M5 5h14a1 1 0 011 1v13a1 1 0 01-1 1H5a1 1 0 01-1-1V6a1 1 0 011-1zM9 14.5l2 2 4-4",
        "Cumplimiento": "M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6zM9 12l2 2 4-4",
        "Facturación": "M7 3h10a1 1 0 011 1v17l-3-2-3 2-3-2-3 2V4a1 1 0 011-1zM9 8h6M9 12h6M9 16h3",
        "Documentos": "M4 6h16a1 1 0 011 1v10a1 1 0 01-1 1H4a1 1 0 01-1-1V7a1 1 0 011-1zM9 13a2 2 0 100-4 2 2 0 000 4zM6 16a3 3 0 016 0M14 10h4M14 13h3"
    };
    function gruposModulos() {
        var inicio = { titulo: null, items: [{ nombre: "Inicio", icono: D.casa, href: INICIO, actual: clave === "portada" }] };
        return [inicio].concat(GRUPOS.map(function (g) {
            var ms = CATALOGO.filter(function (m) { return m.grupo === g && verModulo(m); });
            if (!ms.length) return null;
            var items = ms.map(function (m) {
                var ok = m.pronto || permitido(m);
                return { nombre: m.nombre, num: m.num, icono: m.icono, href: m.url, pronto: m.pronto, actual: aqui && m.clave === aqui.clave, vedado: !ok, plan: ok ? null : m.clave };
            });
            // Un grupo de un solo módulo no lleva título (sería «Clientes › Clientes»): solo la línea que separa
            return ms.length > 1 ? { titulo: g, icono: ICONO_GRUPO[g], items: items } : { titulo: null, separador: true, items: items };
        }).filter(Boolean));
    }
    function pintarLateral() {
        if (!conLateral) return;
        document.documentElement.classList.add("fc-con-lateral");
        var nav = document.getElementById("fc-lateral");
        if (!nav) {
            nav = document.createElement("nav");
            nav.id = "fc-lateral"; nav.className = "fc-lateral"; nav.setAttribute("aria-label", "Módulos");
            document.body.appendChild(nav);
            rielModulos = riel(nav, { id: "modulos", grupos: gruposModulos(),
                buscar: { texto: "Buscar…", atajo: "Ctrl K", alAbrir: function (boton) { abrirModulos(boton); } } });
        } else rielModulos.pintar(gruposModulos());
    }

    var origenModulos = null;                     // el botón que abrió el buscador: ahí vuelve el foco al cerrarlo
    function abrirModulos(origen) {
        var panel = document.getElementById("fc-modulos"), boton = origen || document.getElementById("fc-btn-modulos");
        origenModulos = boton;
        cerrarEmpresas();
        document.getElementById("fc-menu").hidden = true;
        var buscar = document.getElementById("fc-modulos-buscar");
        buscar.value = "";
        pintarModulos();
        panel.hidden = false;
        boton.setAttribute("aria-expanded", "true");
        var interior = panel.parentElement.getBoundingClientRect(), r = boton.getBoundingClientRect();
        panel.style.left = Math.max(12, (r.width ? r.left : 12) - interior.left) + "px";
        if (window.innerWidth > 700) buscar.focus();
        if (clientesCache === null) {                                     // para buscar también entre tus empresas
            fetch(API + "/api/clientes", { credentials: "include" }).then(function (x) { return x.ok ? x.json() : []; })
                .then(function (lista) { if (clientesCache === null) clientesCache = lista; if (!panel.hidden && buscar.value) pintarModulos(); })
                .catch(function () { /* sin empresas en la búsqueda */ });
        }
    }

    function cerrarModulos() {
        var panel = document.getElementById("fc-modulos");
        if (!panel || panel.hidden) return false;
        // 22-nov-2026 (barrido de botones): al cerrar con Esc el foco se perdía en la página; vuelve al botón que lo abrió
        // (solo si el foco estaba dentro del buscador: si la persona hizo clic en otra cosa, ahí se queda)
        var a = document.activeElement, devolver = !a || a === document.body || panel.contains(a);
        panel.hidden = true;
        document.getElementById("fc-btn-modulos").setAttribute("aria-expanded", "false");
        if (devolver && origenModulos && origenModulos.isConnected) try { origenModulos.focus({ preventScroll: true }); } catch (e) { /* sin foco */ }
        return true;
    }

    function prepararModulos() {
        var boton = document.getElementById("fc-btn-modulos"), panel = document.getElementById("fc-modulos");
        boton.addEventListener("click", function (e) { e.stopPropagation(); if (panel.hidden) abrirModulos(); else cerrarModulos(); });
        panel.addEventListener("click", function (e) {
            var a = e.target.closest(".fc-modulos__item--vedado");
            if (a) { e.preventDefault(); return; }
            var emp = e.target.closest("[data-empresa]");                 // una empresa: se cambia a ella sin salir de la página
            if (emp) { e.preventDefault(); cerrarModulos(); elegirEmpresa(emp.dataset.empresa); }
        });
        var buscar = document.getElementById("fc-modulos-buscar");
        buscar.addEventListener("input", pintarModulos);
        buscar.addEventListener("keydown", function (e) {
            if (e.key === "Enter") {
                e.preventDefault();
                var primero = panel.querySelector(".fc-modulos__item:not(.fc-modulos__item--vedado)");
                if (primero) primero.click();
            } else if (e.key === "ArrowDown") {
                var p = panel.querySelector(".fc-modulos__item"); if (p) { e.preventDefault(); p.focus(); }
            }
        });
        panel.addEventListener("keydown", function (e) {
            if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
            var items = [].slice.call(panel.querySelectorAll(".fc-modulos__item")), i = items.indexOf(document.activeElement);
            if (i === -1) return;
            e.preventDefault();
            var sig = items[i + (e.key === "ArrowDown" ? 1 : -1)];
            if (sig) sig.focus(); else if (e.key === "ArrowUp") buscar.focus();
        });
        document.addEventListener("pointerdown", function (e) {
            if (!panel.hidden && !panel.contains(e.target) && !boton.contains(e.target) && !(e.target.closest && e.target.closest(".ui-riel__buscar"))) cerrarModulos();
        });
        document.addEventListener("keydown", function (e) {
            if ((e.ctrlKey || e.metaKey) && (e.key === "k" || e.key === "K")) {
                e.preventDefault();
                // Dentro de un marco (Administración en Configuración): el buscador es el de la página de afuera
                if (window.top !== window.self) { try { window.top.postMessage({ fiscontable: "buscar" }, location.origin); } catch (x) { /* nada */ } return; }
                if (panel.hidden) abrirModulos(); else cerrarModulos();
            }
        });
        window.addEventListener("message", function (e) {
            if (e.origin !== location.origin || !e.data || e.data.fiscontable !== "buscar" || window.top !== window.self) return;
            if (panel.hidden) abrirModulos(); else cerrarModulos();
        });
        if (aqui) anotarReciente(aqui.clave);
    }

    /* --------------------------------------------- selector de empresa */
    /* La empresa en la que estás trabajando. Se guarda en el servidor
       (te sigue en cualquier PC) y los módulos la usan para resolver solos
       el paso "¿Para quién?". Las herramientas rápidas (un RFC sin
       registrar) siguen disponibles en cada módulo sin tocar este selector. */
    function menuEmpresasHTML() {
        return '<div class="fc-menu fc-empresas" id="fc-empresas" role="menu" hidden>' +
            '<div class="fc-empresas__cabeza"><div class="fc-menu__nombre">¿En qué empresa trabajas?</div>' +
              '<input type="search" class="fc-empresas__buscar" id="fc-empresas-buscar" placeholder="Buscar por nombre o RFC…" autocomplete="off"></div>' +
            '<div class="fc-empresas__lista" id="fc-empresas-lista"></div>' +
            '<div class="fc-empresas__pie">' +
              '<button type="button" class="fc-empresas__ninguna" id="fc-empresa-ninguna">Quitar empresa activa</button>' +
              '<a class="fc-empresas__nueva" href="/clientes/?nuevo=1">+ Registrar empresa</a>' +
            "</div></div>";
    }

    var clientesCache = null;

    function pintarEmpresa() {
        var e = perfilActual && perfilActual.empresa_activa;
        if (e && !cambio) ponerTitulo(e.alias || e.nombre || e.rfc);
        var boton = document.getElementById("fc-btn-empresa");
        if (!boton) return;
        boton.hidden = false;
        boton.classList.toggle("fc-empresa--vacia", !e);
        document.getElementById("fc-empresa-nombre").textContent = e ? (e.alias || e.rfc) : "Elegir empresa";
        boton.title = e ? (e.alias || "") + " · " + e.rfc + " — cambiar de empresa" : "Elige la empresa en la que vas a trabajar";
        document.getElementById("fc-empresa-ninguna").hidden = !e;
    }

    /* Selector único de empresa (G-02): Favoritos (se guardan en el servidor), Recientes (este navegador) y Todas.
       Busca por nombre o RFC parcial; con flechas y Enter se elige sin ratón. */
    function empresasRecientes() { try { return JSON.parse(localStorage.getItem("fc-empresas-recientes") || "[]"); } catch (e) { return []; } }
    function anotarEmpresaReciente(rfc) {
        if (!rfc) return;
        try { localStorage.setItem("fc-empresas-recientes", JSON.stringify([rfc].concat(empresasRecientes().filter(function (x) { return x !== rfc; })).slice(0, 5))); }
        catch (e) { /* sin almacenamiento */ }
    }
    function filaEmpresa(c, activa) {
        var chips = (c.efirma_guardada ? '<i class="fc-empresas__chip fc-empresas__chip--ok" title="e.firma guardada">e.firma</i>' : '<i class="fc-empresas__chip" title="Sin e.firma guardada">sin e.firma</i>') +
            (c.ciec_guardada ? '<i class="fc-empresas__chip fc-empresas__chip--ok" title="Contraseña del SAT guardada">CIEC</i>' : "");
        var listo = c.logo && logosListos[c.rfc];          // (revisión de Fable) el logo que ya cargó sale con el renglón: al buscar no parpadea la inicial
        return '<div class="fc-empresas__fila"><button type="button" class="fc-empresas__item' + (c.rfc === activa ? " fc-empresas__item--activa" : "") + '" data-rfc="' + esc(c.rfc) + '" role="menuitem">' +
            '<span class="fc-empresas__inicial' + (listo ? " fc-empresas__inicial--logo" : "") + '"' + (c.logo ? ' data-logo="' + esc(c.rfc) + '"' : "") + ">" +
            esc((c.alias || c.rfc).charAt(0).toUpperCase()) + (listo ? '<img alt="" src="' + esc(listo) + '">' : "") + "</span>" +
            '<span class="fc-empresas__texto"><strong>' + esc(c.alias) + "</strong><small>" + esc(c.rfc) + " " + chips + "</small></span>" +
            (c.rfc === activa ? '<span class="fc-empresas__check">' + ico(D.palomita, 2.2) + "</span>" : "") + "</button>" +
            '<button type="button" class="fc-empresas__estrella' + (c.favorito ? " fc-empresas__estrella--si" : "") + '" data-favorito="' + esc(c.rfc) + '" aria-pressed="' + !!c.favorito + '" title="' +
            (c.favorito ? "Quitar de favoritos" : "Agregar a favoritos") + '" aria-label="' + (c.favorito ? "Quitar de favoritos" : "Agregar a favoritos") + '">' + ico(D.estrella, 1.8) + "</button>" +
            '<a class="fc-empresas__editar" href="/clientes/?editar=' + encodeURIComponent(c.rfc) + '" title="Editar ' + esc(c.alias || c.rfc) +
            ' (e.firma, obligaciones…)" aria-label="Editar ' + esc(c.alias || c.rfc) + '">' + ico(D.lapiz, 1.8) + "</a></div>";
    }
    /* 9-dic-2026 (el dueño: «aquí no salen los logos de las empresas?»): la empresa con logo (el de Clientes y sus facturas) lo
       enseña en lugar de la inicial. Se pide solo cuando su renglón se ve (una lista de cientos no pide cientos de golpe) y una
       vez por página; si no se puede (sin el módulo Clientes, sin red), se queda la inicial. El cuadro mide lo mismo. */
    var logosEmpresas = {}, logosListos = {}, miraLogos = null;
    function logoEmpresa(rfc) {
        if (!(rfc in logosEmpresas)) logosEmpresas[rfc] = fetch(API + "/api/clientes/" + encodeURIComponent(rfc) + "/logo", { credentials: "include" })
            .then(function (r) { return r.ok ? r.blob() : null; })
            .then(function (b) { return b && b.size ? URL.createObjectURL(b) : null; })
            .catch(function () { return null; });
        return logosEmpresas[rfc];
    }
    function ponerLogo(el) {
        var rfc = el.getAttribute("data-logo"), pedido = logoEmpresa(rfc);
        pedido.then(function (url) {
            if (!url || !el.isConnected || el.querySelector("img")) return;
            var i = new Image(); i.alt = ""; i.decoding = "async";
            i.onload = function () { el.classList.add("fc-empresas__inicial--logo"); if (logosEmpresas[rfc] === pedido) logosListos[rfc] = url; };
            i.src = url; el.appendChild(i);
        });
    }
    function pintarLogosEmpresas(caja) {
        if (miraLogos) { miraLogos.disconnect(); miraLogos = null; }          // (revisión de Fable) el anterior se suelta siempre: miraba renglones que ya no están
        var marcas = caja.querySelectorAll(".fc-empresas__inicial[data-logo]:not(.fc-empresas__inicial--logo)");
        if (!marcas.length) return;
        if (!("IntersectionObserver" in window)) { Array.prototype.forEach.call(marcas, ponerLogo); return; }
        var mira = miraLogos = new IntersectionObserver(function (vistos) {
            vistos.forEach(function (v) { if (v.isIntersecting) { mira.unobserve(v.target); ponerLogo(v.target); } });
        }, { root: caja, rootMargin: "120px 0px" });
        Array.prototype.forEach.call(marcas, function (el) { mira.observe(el); });
    }
    // (revisión de Fable) Clientes avisa cuando se sube o se quita un logo: se olvida el guardado para que el menú no enseñe el de antes
    window.addEventListener("fiscontable:logo", function (ev) {
        var d = ev.detail || {}, viejo = logosEmpresas[d.rfc], panel = document.getElementById("fc-empresas");
        if (!d.rfc) return;
        delete logosEmpresas[d.rfc]; delete logosListos[d.rfc];
        (clientesCache || []).forEach(function (c) { if (c.rfc === d.rfc) c.logo = !!d.logo; });
        if (panel && !panel.hidden) pintarListaEmpresas();
        if (viejo) viejo.then(function (u) { if (u) URL.revokeObjectURL(u); });
    });
    function pintarListaEmpresas() {
        pintarListaEmpresasTexto();
        pintarLogosEmpresas(document.getElementById("fc-empresas-lista"));
    }
    function pintarListaEmpresasTexto() {
        var q = (document.getElementById("fc-empresas-buscar").value || "").trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
        var activa = perfilActual && perfilActual.empresa_activa ? perfilActual.empresa_activa.rfc : null;
        var caja = document.getElementById("fc-empresas-lista");
        if (clientesCache === null) { caja.innerHTML = '<p class="fc-empresas__nada">Cargando tu directorio…</p>'; return; }
        if (!clientesCache.length) {
            caja.innerHTML = '<p class="fc-empresas__nada">Todavía no tienes empresas registradas. Regístralas en <a href="/clientes/">Clientes</a>.</p>';
            return;
        }
        var fila = function (c) { return filaEmpresa(c, activa); };
        if (q) {
            var hallados = clientesCache.filter(function (c) {
                return (c.alias + " " + c.rfc + " " + (c.razon_social || "")).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").indexOf(q) !== -1;
            });
            caja.innerHTML = hallados.length ? hallados.map(fila).join("") : '<p class="fc-empresas__nada">Ninguna coincide con la búsqueda.</p>';
            return;
        }
        var porRfc = {}; clientesCache.forEach(function (c) { porRfc[c.rfc] = c; });
        var fav = clientesCache.filter(function (c) { return c.favorito; });
        var rec = empresasRecientes().map(function (r) { return porRfc[r]; }).filter(function (c) { return c && !c.favorito; }).slice(0, 4);
        var seccion = function (titulo, lista) { return lista.length ? '<p class="fc-empresas__grupo">' + titulo + "</p>" + lista.map(fila).join("") : ""; };
        caja.innerHTML = seccion("Favoritas", fav) + seccion("Recientes", rec) +
            seccion(fav.length || rec.length ? "Todas" : "", clientesCache);
    }
    async function marcarFavorita(rfc, boton) {
        var c = (clientesCache || []).filter(function (x) { return x.rfc === rfc; })[0];
        if (!c) return;
        c.favorito = !c.favorito;
        pintarListaEmpresas();
        try {
            var r = await fetch(API + "/api/clientes/" + encodeURIComponent(rfc) + "/favorito", { method: "PUT", credentials: "include",
                headers: { "Content-Type": "application/json" }, body: JSON.stringify({ favorito: c.favorito }) });
            if (!r.ok) throw new Error();
            window.dispatchEvent(new CustomEvent("fiscontable:favoritos"));
        } catch (e) { c.favorito = !c.favorito; pintarListaEmpresas(); brindis("No se pudo guardar el favorito."); }
    }

    /* --------------------------------------------- espacio: Mi espacio / Despacho
       Quien es de un despacho trabaja en las empresas compartidas o en las suyas. El servidor guarda cuál eligió; al
       cambiar se recarga la página (todo lo que se ve cambia). Lo de cada espacio (empresa y periodo activos) se guarda aparte. */
    function menuEspaciosHTML() {
        return '<div class="fc-menu fc-espacios" id="fc-espacios" role="menu" hidden>' +
            '<div class="fc-empresas__cabeza"><div class="fc-menu__nombre">¿Dónde trabajas?</div>' +
              '<div class="fc-menu__dato" id="fc-espacios-sub"></div></div>' +
            '<div class="fc-espacios__lista" id="fc-espacios-lista"></div>' +
            '<div class="fc-empresas__pie"><a class="fc-empresas__nueva" href="/despacho/" id="fc-espacios-ver">Ver mi despacho</a></div>' +
            "</div>";
    }

    function pintarEspacio(p) {
        var boton = document.getElementById("fc-btn-espacio");
        if (!boton) return;
        var e = p && !p._error && !p.viendo_como ? p.espacio : null;
        boton.hidden = !e;
        var enlace = document.getElementById("fc-menu-despacho");
        if (enlace) enlace.hidden = !(p && p.despacho && p.despacho.id);
        if (!e) return;
        var enDespacho = e.tipo === "despacho", d = e.despacho || {};
        boton.classList.toggle("fc-espacio--despacho", enDespacho);
        boton.classList.toggle("fc-espacio--personal", !enDespacho);
        document.getElementById("fc-espacio-ico").innerHTML = ico(enDespacho ? D.equipo : D.persona, 1.9);
        document.getElementById("fc-espacio-nombre").textContent = enDespacho ? d.nombre : "Mi espacio";
        boton.title = (enDespacho ? "Trabajas en el despacho «" + d.nombre + "»" : "Trabajas en Mi espacio: solo tú lo ves") +
            (e.puede_cambiar ? ". Clic para cambiar." : ".");
        var pend = (p.despacho && p.despacho.pendientes) || 0;
        var cont = document.getElementById("fc-espacio-contador");
        cont.hidden = !pend; cont.textContent = pend;
        document.getElementById("fc-espacios-sub").textContent = (d.nombre_papel || "") + (d.propia ? " · tu cuenta es la del despacho" : "");
        var opciones = [{ clave: "despacho", titulo: d.nombre, desc: "Empresas compartidas con tu equipo", icono: D.equipo }];
        if (e.puede_cambiar) opciones.push({ clave: "personal", titulo: "Mi espacio", desc: "Tus clientes extra. Solo tú los ves.", icono: D.persona });
        document.getElementById("fc-espacios-lista").innerHTML = opciones.map(function (o) {
            var activo = o.clave === e.tipo;
            return '<button type="button" class="fc-espacios__item fc-espacios__item--' + o.clave + (activo ? " fc-espacios__item--activo" : "") +
                '" data-espacio="' + o.clave + '" role="menuitemradio" aria-checked="' + activo + '">' +
                '<span class="fc-espacios__ico">' + ico(o.icono, 1.9) + "</span>" +
                '<span class="fc-empresas__texto"><strong>' + esc(o.titulo) + "</strong><small>" + esc(o.desc) + "</small></span>" +
                (activo ? '<span class="fc-empresas__check">' + ico(D.palomita, 2.2) + "</span>" : "") + "</button>";
        }).join("");
        document.getElementById("fc-espacios-ver").textContent = "Ver mi despacho" + (pend ? " · " + pend + " por aprobar" : "");
        try {
            if (sessionStorage.getItem("fc-espacio-cambio")) {
                sessionStorage.removeItem("fc-espacio-cambio");
                boton.classList.add("fc-espacio--recien");
                setTimeout(function () { boton.classList.remove("fc-espacio--recien"); }, 2400);
            }
        } catch (er) { /* sin almacenamiento */ }
    }

    // 9-dic-2026: en el celular (≤ 620 px) el menú de empresas y el de espacios van de orilla a orilla (common.css: left y right de
    // 12 px); con la orilla derecha a la altura del botón quedaban de 200 px y el nombre, la palomita y la estrella se encimaban.
    // (revisión de Fable) También al girar el teléfono o cambiar el ancho de la ventana con el menú abierto: si no, se quedaba la
    // orilla de la pantalla ancha y el menú volvía a quedar angosto.
    function orillaMenu(panel, boton) {
        var interior = panel.parentElement.getBoundingClientRect(), r = boton.getBoundingClientRect();
        panel.style.right = window.innerWidth <= 620 ? "" : Math.max(12, interior.right - r.right) + "px";
    }
    window.addEventListener("resize", function () {
        [["fc-espacios", "fc-btn-espacio"], ["fc-empresas", "fc-btn-empresa"]].forEach(function (x) {
            var panel = document.getElementById(x[0]), boton = document.getElementById(x[1]);
            if (panel && boton && !panel.hidden) orillaMenu(panel, boton);
        });
    });
    function abrirEspacios() {
        var panel = document.getElementById("fc-espacios"), boton = document.getElementById("fc-btn-espacio");
        document.getElementById("fc-menu").hidden = true;
        cerrarEmpresas(); cerrarModulos();
        panel.hidden = false;
        boton.setAttribute("aria-expanded", "true");
        orillaMenu(panel, boton);
        var activo = panel.querySelector(".fc-espacios__item--activo") || panel.querySelector("[data-espacio]");
        if (activo && window.innerWidth > 700) activo.focus();
    }

    // 22-nov-2026 (barrido de botones): al cerrar un menú de la barra con Esc el foco se perdía en la página; vuelve a su botón
    // (solo si el foco estaba dentro del menú o perdido: si la persona hizo clic en otra cosa, ahí se queda)
    function devolverFoco(panel, boton) {
        var a = document.activeElement;
        if (boton && (!a || a === document.body || panel.contains(a))) try { boton.focus({ preventScroll: true }); } catch (e) { /* sin foco */ }
    }

    function cerrarEspacios() {
        var panel = document.getElementById("fc-espacios");
        if (!panel || panel.hidden) return;
        var boton = document.getElementById("fc-btn-espacio"), dentro = panel.contains(document.activeElement) || document.activeElement === document.body;
        panel.hidden = true;
        boton.setAttribute("aria-expanded", "false");
        if (dentro) devolverFoco(panel, boton);
    }

    async function cambiarEspacio(clave) {
        var e = perfilActual && perfilActual.espacio;
        cerrarEspacios();
        if (!e || e.tipo === clave) return;
        try {
            var resp = await fetch(API + "/api/mi-perfil/espacio", {
                method: "PUT", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ espacio: clave })
            });
            if (!resp.ok) throw new Error(await window.Fiscontable.leerError(resp));
            try { sessionStorage.setItem("fc-espacio-cambio", clave); } catch (er) { /* sin almacenamiento */ }
            mostrarCambio(clave === "personal" ? "Mi espacio" : (e.despacho && e.despacho.nombre) || "el despacho", "");
            location.reload();
        } catch (er) {
            aviso(er.message || "No se pudo cambiar de espacio.");
        }
    }

    function prepararEspacios() {
        var boton = document.getElementById("fc-btn-espacio");
        if (!boton) return;
        boton.addEventListener("click", function (ev) {
            ev.stopPropagation();
            if (document.getElementById("fc-espacios").hidden) abrirEspacios(); else cerrarEspacios();
        });
        var panel = document.getElementById("fc-espacios");
        panel.addEventListener("click", function (ev) {
            ev.stopPropagation();
            var b = ev.target.closest("[data-espacio]");
            if (b) cambiarEspacio(b.dataset.espacio);
        });
        panel.addEventListener("keydown", function (ev) {
            if (ev.key !== "ArrowDown" && ev.key !== "ArrowUp") return;
            var items = [].slice.call(panel.querySelectorAll("[data-espacio]")), i = items.indexOf(document.activeElement);
            var sig = items[i + (ev.key === "ArrowDown" ? 1 : -1)];
            if (sig) { ev.preventDefault(); sig.focus(); }
        });
        document.addEventListener("click", cerrarEspacios);
        document.addEventListener("keydown", function (ev) { if (ev.key === "Escape") cerrarEspacios(); });
        // Otra pestaña cambió de espacio: al volver a esta, se recarga para no mezclar lo que se ve
        document.addEventListener("visibilitychange", async function () {
            if (document.visibilityState !== "visible" || !perfilActual || !perfilActual.espacio) return;
            try {
                var r = await fetch(API + "/api/mi-perfil", { credentials: "include", cache: "no-store" });
                if (!r.ok) return;
                var p = await r.json();
                if (p.espacio && p.espacio.tipo !== perfilActual.espacio.tipo) location.reload();
            } catch (er) { /* sin red: se revisa la próxima vez */ }
        });
    }

    async function abrirEmpresas() {
        var panel = document.getElementById("fc-empresas");
        var boton = document.getElementById("fc-btn-empresa");
        document.getElementById("fc-menu").hidden = true;
        cerrarModulos(); cerrarEspacios();
        panel.hidden = false;
        boton.setAttribute("aria-expanded", "true");
        orillaMenu(panel, boton);
        var buscar = document.getElementById("fc-empresas-buscar"), lista = document.getElementById("fc-empresas-lista");
        buscar.value = "";
        fijarAlto(lista, false);
        pintarListaEmpresas();
        if (window.innerWidth > 700) buscar.focus();
        if (clientesCache === null) {
            try {
                var resp = await fetch(API + "/api/clientes", { credentials: "include" });
                clientesCache = resp.ok ? await resp.json() : [];
            } catch (e) { clientesCache = []; }
            if (panel.hidden) { pintarListaEmpresas(); return; }
            // (revisión de Fable) si ya escribió mientras cargaba: se mide sin la búsqueda y luego se filtra con lo escrito
            var escrito = buscar.value;
            buscar.value = "";
            pintarListaEmpresas();
            fijarAlto(lista);
            if (escrito) { buscar.value = escrito; pintarListaEmpresas(); }
            return;
        }
        fijarAlto(lista);          // 9-dic-2026 (pase 51): ya con sus empresas, el alto se queda mientras esté abierto
    }

    function cerrarEmpresas() {
        var panel = document.getElementById("fc-empresas");
        if (!panel || panel.hidden) return;
        var boton = document.getElementById("fc-btn-empresa"), dentro = panel.contains(document.activeElement) || document.activeElement === document.body;
        panel.hidden = true;
        boton.setAttribute("aria-expanded", "false");
        fijarAlto(document.getElementById("fc-empresas-lista"), false);
        if (dentro) devolverFoco(panel, boton);
    }

    /* ---------- Visor de PDF de Fiscontable (PDF.js) ----------
       El de Chrome dentro de una página se ve oscuro y en el teléfono casi nunca abre. Este dibuja cada página como
       imagen, igual en todos lados, con zoom, descargar e imprimir. verPdf(blob|url, {titulo, nombre}) abre la ventana;
       pdfEn(elemento, blob) lo pinta dentro de una caja (por ejemplo, la vista previa del último paso). */
    var PDFJS = "/assets/js/terceros/pdfjs/";            // PDF.js 3.11.174, en nuestro propio sitio
    var pdfjsListo = null;
    function cargarPdfjs() {
        if (!pdfjsListo) {
            pdfjsListo = new Promise(function (ok, mal) {
                var s = document.createElement("script");
                s.src = PDFJS + "pdf.min.js";
                s.onload = function () { window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + "pdf.worker.min.js"; ok(window.pdfjsLib); };
                s.onerror = function () { pdfjsListo = null; mal(new Error("No se pudo cargar el visor de PDF.")); };
                document.head.appendChild(s);
            });
        }
        return pdfjsListo;
    }

    async function abrirDoc(fuente) {
        var lib = await cargarPdfjs();
        var datos = fuente instanceof Blob ? new Uint8Array(await fuente.arrayBuffer()) : null;
        // isEvalSupported: false → PDF.js no ejecuta código que venga dentro de un PDF (CVE-2024-4367), aunque faltara la CSP
        // standardFontDataUrl: las letras estándar (Helvetica, Courier, Times…) que muchos PDF usan sin incrustar, como la constancia del SAT.
        // Sin ellas PDF.js las cambiaba por la letra que tuviera el navegador y la vista previa se veía «rara».
        var base = { isEvalSupported: false, standardFontDataUrl: PDFJS + "standard_fonts/" };
        return lib.getDocument(Object.assign(base, datos ? { data: datos } : { url: fuente, withCredentials: true })).promise;
    }

    async function pintarPaginas(doc, cont, escala, ancho) {
        cont.innerHTML = "";
        for (var n = 1; n <= doc.numPages; n++) {
            var pag = await doc.getPage(n);
            var base = pag.getViewport({ scale: 1 });
            var zoom = ancho ? Math.max(0.3, (ancho - 24) / base.width) : escala;
            var vista = pag.getViewport({ scale: zoom });
            var px = window.devicePixelRatio || 1;
            // La página es una imagen (canvas) con una capa de texto invisible encima: así se puede seleccionar y copiar
            var hoja = document.createElement("div");
            hoja.className = "fc-pdf__pagina";
            hoja.style.width = Math.floor(vista.width) + "px"; hoja.style.height = Math.floor(vista.height) + "px";
            var lienzo = document.createElement("canvas");
            lienzo.width = Math.floor(vista.width * px); lienzo.height = Math.floor(vista.height * px);
            lienzo.style.width = Math.floor(vista.width) + "px"; lienzo.style.height = Math.floor(vista.height) + "px";
            hoja.appendChild(lienzo);
            cont.appendChild(hoja);
            await pag.render({ canvasContext: lienzo.getContext("2d"), viewport: vista, transform: px !== 1 ? [px, 0, 0, px, 0, 0] : null }).promise;
            try {
                var capa = document.createElement("div");
                capa.className = "textLayer";
                capa.style.setProperty("--scale-factor", vista.scale);
                hoja.appendChild(capa);
                await window.pdfjsLib.renderTextLayer({ textContentSource: pag.streamTextContent(), container: capa, viewport: vista, textDivs: [] }).promise;
            } catch (e) { /* sin capa de texto: la página se ve igual, solo no se puede copiar */ }
        }
    }

    async function pdfEn(elemento, fuente) {
        elemento.classList.add("fc-pdf__hoja");
        elemento.innerHTML = '<p class="fc-pdf__cargando">Cargando vista previa…</p>';
        try {
            var doc = await abrirDoc(fuente);
            await pintarPaginas(doc, elemento, 1, elemento.clientWidth || 700);
        } catch (e) { elemento.innerHTML = '<p class="fc-pdf__cargando">No se pudo mostrar el PDF (' + (e.message || "error") + ").</p>"; }
    }

    function verPdf(fuente, opciones) {
        opciones = opciones || {};
        var dlg = document.getElementById("fc-pdf");
        if (!dlg) {
            dlg = document.createElement("dialog");
            dlg.id = "fc-pdf"; dlg.className = "fc-pdf";
            dlg.setAttribute("data-fc-solo-ver", "");          // solo enseña: el aviso de versión nueva no lo espera (motivoParaEsperar)
            dlg.innerHTML = '<div class="fc-pdf__barra"><span class="fc-pdf__titulo" id="fc-pdf-titulo"></span><span class="fc-pdf__paginas" id="fc-pdf-paginas"></span>' +
                '<div class="fc-pdf__zoom"><button type="button" data-zoom="-1" aria-label="Alejar">−</button><button type="button" data-zoom="0" title="Ajustar al ancho">Ajustar</button><button type="button" data-zoom="1" aria-label="Acercar">+</button></div>' +
                '<button type="button" class="fc-pdf__accion" id="fc-pdf-imprimir">Imprimir</button><button type="button" class="fc-pdf__accion fc-pdf__accion--principal" id="fc-pdf-bajar">Descargar</button>' +
                '<button type="button" class="fc-pdf__cerrar" aria-label="Cerrar">✕</button></div><div class="fc-pdf__cuerpo" id="fc-pdf-cuerpo"></div>';
            document.body.appendChild(dlg);
            dlg.querySelector(".fc-pdf__cerrar").addEventListener("click", function () { dlg.close(); });
            dlg.addEventListener("click", function (ev) { if (ev.target === dlg) dlg.close(); });
            dlg.querySelectorAll("[data-zoom]").forEach(function (b) {
                b.addEventListener("click", function () {
                    var d = +b.dataset.zoom;
                    dlg._escala = d === 0 ? null : Math.min(3, Math.max(0.4, (dlg._escala || dlg._ajuste || 1) + d * 0.25));
                    redibujar();
                });
            });
            dlg.querySelector("#fc-pdf-bajar").addEventListener("click", function () {
                if (dlg._blob) window.Fiscontable.guardarArchivo(dlg._blob, dlg._nombre);
            });
            dlg.querySelector("#fc-pdf-imprimir").addEventListener("click", function () {
                if (!dlg._url) return;
                var marco = document.getElementById("fc-pdf-impresion") || document.body.appendChild(Object.assign(document.createElement("iframe"), { id: "fc-pdf-impresion" }));
                marco.style.cssText = "position:fixed;width:0;height:0;border:0;right:0;bottom:0";
                marco.onload = function () { try { marco.contentWindow.focus(); marco.contentWindow.print(); } catch (e) { window.open(dlg._url, "_blank"); } };
                marco.src = dlg._url;
            });
        }
        var cuerpo = dlg.querySelector("#fc-pdf-cuerpo");
        async function redibujar() {
            if (!dlg._doc) return;
            var ancho = Math.min(cuerpo.clientWidth, 1100);
            dlg._ajuste = (ancho - 24) / (await dlg._doc.getPage(1)).getViewport({ scale: 1 }).width;
            await pintarPaginas(dlg._doc, cuerpo, dlg._escala || dlg._ajuste, null);
        }
        dlg.querySelector("#fc-pdf-titulo").textContent = opciones.titulo || opciones.nombre || "Documento";
        dlg.querySelector("#fc-pdf-paginas").textContent = "";
        cuerpo.innerHTML = '<p class="fc-pdf__cargando">Abriendo…</p>';
        dlg._escala = null; dlg._doc = null;
        dlg._nombre = opciones.nombre || "documento.pdf";
        if (!dlg.open) dlg.showModal();
        (async function () {
            try {
                var blob = fuente;
                if (!(fuente instanceof Blob)) {
                    // 8-dic-2026 (revisión de Fable): si el servidor dice que no (ya no está, sesión vencida), su mensaje y no
                    // «Invalid PDF structure»
                    var resp = await fetch(fuente, { credentials: "include" });
                    if (!resp.ok) {
                        var det = "";
                        try { det = (await resp.json()).detail || ""; } catch (e2) { det = ""; }
                        throw new Error(typeof det === "string" && det ? det : "el servidor respondió " + resp.status);
                    }
                    blob = await resp.blob();
                }
                if (dlg._url) URL.revokeObjectURL(dlg._url);
                dlg._blob = blob; dlg._url = URL.createObjectURL(blob);
                dlg._doc = await abrirDoc(blob);
                dlg.querySelector("#fc-pdf-paginas").textContent = dlg._doc.numPages + (dlg._doc.numPages === 1 ? " página" : " páginas");
                await redibujar();
            } catch (e) { cuerpo.innerHTML = '<p class="fc-pdf__cargando">No se pudo abrir el PDF (' + (e.message || "error") + ").</p>"; }
        })();
    }

    var SECCIONES_CONFIG = {
        facturacion: function (sub) { return "/herramientas/facturar/?vista=config&incrustado=1" + (sub ? "&sub=" + encodeURIComponent(sub) : ""); }
    };
    function abrirConfiguracion(seccion, sub) {
        var url = SECCIONES_CONFIG[seccion] ? SECCIONES_CONFIG[seccion](sub) : "/configuracion/?incrustado=1&seccion=" + encodeURIComponent(seccion || "") + (sub ? "&sub=" + encodeURIComponent(sub) : "");
        var dlg = document.getElementById("fc-config");
        if (!dlg) {
            dlg = document.createElement("dialog");
            dlg.id = "fc-config";
            dlg.className = "fc-config";
            dlg.innerHTML = '<div class="fc-config__barra"><span class="fc-config__titulo">' + ico(D.engrane) + 'Configuración</span>' +
                '<a class="fc-config__todo" href="/configuracion/" title="Abrir toda la configuración">Toda la configuración ↗</a>' +
                '<button type="button" class="fc-config__cerrar" aria-label="Cerrar">✕</button></div><iframe class="fc-config__marco" title="Configuración"></iframe>';
            document.body.appendChild(dlg);
            var cerrar = function () { if (dlg.open) dlg.close(); };
            dlg.querySelector(".fc-config__cerrar").addEventListener("click", cerrar);
            dlg.addEventListener("click", function (ev) { if (ev.target === dlg) cerrar(); });
            dlg.addEventListener("close", function () {
                window.dispatchEvent(new CustomEvent("fiscontable:config", { detail: { seccion: dlg.dataset.seccion } }));
                dlg.querySelector("iframe").src = "about:blank";
            });
            window.addEventListener("message", function (ev) {
                if (ev.origin === location.origin && ev.data && ev.data.fiscontable === "config-listo") cerrar();
            });
            // 25-nov-2026 (el dueño: «la ventana de configuración no me deja cerrar con Esc»): en cuanto se hace clic adentro, el
            // teclado lo recibe la página del iframe y la tecla Esc ya no le llega a esta ventana. Se escucha también ahí (es del
            // mismo sitio). Si adentro hay algo abierto (otra ventana, un menú, un selector) o un buscador con texto, ese Esc es
            // para eso: se mira ANTES de que la página de adentro lo atienda (fase de captura) y, si nadie lo canceló, cierra.
            dlg.querySelector("iframe").addEventListener("load", function () {
                var w; try { w = this.contentWindow; if (!w || !w.document) return; } catch (e) { return; }
                var abierto = false;
                w.addEventListener("keydown", function (e) {
                    if (e.key !== "Escape") return;
                    var d = w.document, a = d.activeElement;
                    abierto = !!d.querySelector("dialog[open], [aria-haspopup][aria-expanded=\"true\"], .xml-modal:not([hidden]), .xml-panel:not([hidden]), " +
                        ".xml-menu__lista:not([hidden]), .mod-menu__lista:not([hidden]), .fc-panel:not([hidden]), .fc-periodo:not([hidden]), .fc-globo-caja--abierta") ||
                        !!(a && a.matches && a.matches("input[type=search], textarea") && a.value);
                }, true);
                w.addEventListener("keydown", function (e) {
                    if (e.key !== "Escape" || abierto || e.defaultPrevented) return;
                    e.preventDefault();
                    cerrar();
                });
            });
        }
        dlg.dataset.seccion = seccion || "";
        dlg.querySelector("iframe").src = url;
        dlg.showModal();
    }

    /* ------------------------------------------------ cambio de empresa: que se note
       Al cambiar de empresa (arriba o en el selector del módulo) se cubre el contenido con «Cargando datos de…» hasta
       que terminan las consultas al servidor que dispara el cambio (mínimo medio segundo, máximo 8), aparece con un
       destello suave, sale un aviso con la empresa y la pestaña del navegador dice cuál es. */
    var enCurso = [];                      // inicio (ms) de cada consulta al servidor que no ha terminado
    function pendientesDesde(t) { return enCurso.filter(function (x) { return x >= t; }).length; }
    (function vigilarConsultas() {
        var original = window.fetch;
        if (!original || original.__fc) return;
        var envuelto = function (recurso, opciones) {
            var url = typeof recurso === "string" ? recurso : (recurso && recurso.url) || "";
            var nuestra = url.indexOf(API) === 0;
            var marca = Date.now();
            if (nuestra) enCurso.push(marca);
            var p = original.apply(this, arguments);
            var fin = function () { var i = enCurso.indexOf(marca); if (i !== -1) enCurso.splice(i, 1); };
            if (nuestra) p.then(fin, fin);
            if (nuestra) p.then(function (r) {
                if (r && r.status === 401 && document.documentElement.classList.contains("fc-bloqueada")) window.__fcPerdioPorBloqueo = true;
                // 21-dic-2026: el 403 del cierre por inactividad puede llegarle a cualquier consulta (un sondeo, el módulo), no solo
                // al perfil, y es el único que trae el porqué: se lee aquí (de una copia; quien pidió lee la suya)
                if (r && r.status === 403 && !yendoPorCierre) {
                    try { r.clone().json().then(function (d) { var h = cierreDelServidor(d && d.detail); if (h) sesionCerradaPorInactividad(h); }, function () {}); }
                    catch (e) { /* sin cuerpo */ }
                }
                if (r && r.status === 423) {
                    window.__fcPerdioPorBloqueo = true;      // algo de la página no cargó por el bloqueo: al desbloquear se recarga
                    if (window.Fiscontable.bloquearPantalla) window.Fiscontable.bloquearPantalla(true);
                }
                if (r && r.status === 500) {                 // el código del error (E-7F3A) para «Informar un error»
                    try { r.clone().json().then(function (d) { anotarCodigoError(d && d.codigo_error); }, function () {}); } catch (e) { /* sin cuerpo */ }
                }
            }, function () {});
            if (nuestra) return p.then(function (r) {
                if (!r || r.status !== 428 || !r.headers.get("X-Fc-Confirmar")) return r;
                return confirmarYRepetir(r, function (u, o) { return original.call(window, u, o); }, url, opciones);
            });
            return p;
        };
        envuelto.__fc = true;
        window.fetch = envuelto;
    })();

    var cambio = null;
    function mostrarCambio(nombre, rfc) {
        var velo = document.getElementById("fc-cambio");
        if (!velo) {
            velo = document.createElement("div");
            velo.id = "fc-cambio"; velo.className = "fc-cambio"; velo.setAttribute("role", "status"); velo.setAttribute("aria-live", "polite");
            velo.innerHTML = '<div class="fc-cambio__caja"><span class="fc-cambio__giro" aria-hidden="true"></span><p>Cargando datos de <b></b></p><small></small></div>';
            document.body.appendChild(velo);
        }
        velo.querySelector("b").textContent = nombre || rfc || "la empresa";
        velo.querySelector("small").textContent = rfc && nombre && nombre !== rfc ? rfc : "";
        velo.hidden = false;
        requestAnimationFrame(function () { velo.classList.add("fc-cambio--ve"); });
        ponerTitulo(nombre || rfc);
        var yo = cambio = { inicio: Date.now(), nombre: nombre, rfc: rfc, quieto: 0 };
        (function revisar() {
            if (cambio !== yo) return;
            var t = Date.now() - yo.inicio;
            yo.quieto = pendientesDesde(yo.inicio - 50) ? 0 : yo.quieto + 1;     // solo lo que pidió el cambio, no lo de fondo
            if ((t >= 500 && yo.quieto >= 3) || t > 8000) return terminarCambio(yo);
            setTimeout(revisar, 60);
        })();
    }
    function terminarCambio(yo) {
        cambio = null;
        var velo = document.getElementById("fc-cambio");
        velo.classList.remove("fc-cambio--ve");
        setTimeout(function () { if (!cambio) velo.hidden = true; }, 200);
        var main = document.querySelector("main");
        if (main) { main.classList.remove("fc-recien"); void main.offsetWidth; main.classList.add("fc-recien"); }
        brindis("Ahora ves: <b>" + esc(yo.nombre || yo.rfc || "") + "</b>" + (yo.rfc && yo.nombre && yo.nombre !== yo.rfc ? " · " + esc(yo.rfc) : ""));
    }
    /* 26-nov-2026 (el dueño: «Vista "Isita" guardada.» nunca se quitó, salió hasta arriba, lejos de donde trabajaba, y con el
       ícono ámbar de advertencia para algo que salió bien). Lo que «se hizo» (guardado, copiado, enviado, atendido) es discreto,
       verde, sale junto a lo que se pulsó y se quita solo a los 3 s. Las advertencias y los errores siguen en su caja de arriba.
       cerca: el elemento junto al que sale (si no se da, el último botón que se pulsó; si no se ve, abajo al centro). */
    var ultimoToque = null;
    document.addEventListener("pointerdown", function (e) { ultimoToque = e.target && e.target.closest ? (e.target.closest("button, a, label, [role=button], input, select") || e.target) : null; }, true);
    document.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") ultimoToque = document.activeElement; }, true);
    function brindis(html, cerca, bien) {
        var t = document.getElementById("fc-brindis");
        if (!t) {
            t = document.createElement("div");
            t.id = "fc-brindis"; t.className = "fc-brindis"; t.setAttribute("role", "status"); t.setAttribute("aria-live", "polite");
            document.body.appendChild(t);
        }
        t.innerHTML = (bien ? '<span aria-hidden="true">✓</span> ' : "") + html;
        t.classList.toggle("fc-brindis--bien", !!bien);           // verde solo lo que salió bien; lo demás, el gris de siempre
        var ancla = cerca && cerca.isConnected ? cerca : (ultimoToque && ultimoToque.isConnected ? ultimoToque : null);
        var r = ancla && ancla.getBoundingClientRect ? ancla.getBoundingClientRect() : null;
        t.classList.remove("fc-brindis--ve", "fc-brindis--cerca"); t.style.left = t.style.top = t.style.bottom = "";
        if (r && r.width && r.bottom > 0 && r.top < window.innerHeight) {
            t.classList.add("fc-brindis--cerca");
            var ancho = Math.min(t.offsetWidth || 260, window.innerWidth - 24);
            var x = Math.max(12, Math.min(r.left + r.width / 2 - ancho / 2, window.innerWidth - ancho - 12));
            var y = r.bottom + 8 + 40 < window.innerHeight ? r.bottom + 8 : Math.max(8, r.top - 48);
            t.style.left = x + "px"; t.style.top = y + "px";
        }
        void t.offsetWidth; t.classList.add("fc-brindis--ve");
        clearTimeout(t._reloj);
        t._reloj = setTimeout(function () { t.classList.remove("fc-brindis--ve"); }, 3000);
    }
    function listo(texto, cerca) { brindis(esc(String(texto || "Listo.").replace(/^\s*✓\s*/, "")), cerca, true); }
    // ¿El mensaje dice que algo salió bien? (sin acciones y sin palabras de error o advertencia)
    /* (revisión, 26-nov-2026) Un error NUNCA sale verde. Con solo buscar «guardada», «enviado»… salían verdes (y se quitaban a los
       3 s) errores del servidor como «Este cliente no tiene una e.firma guardada.», «La constancia guardada es de otro RFC.» o
       «Ese documento no está guardado.». Ahora es «se hizo» solo si: empieza con «Listo», «✓», «Atendido» o «Ya quedó»; o el
       participio es lo que se afirma (empieza con él o cierra una frase: «Vista «X» guardada.», «Enlace copiado.») y no trae
       negación ni condición (no, sin, ningún, otro, falta, todavía, antes, solo, pero, una pregunta) ni es una instrucción. Ante
       la duda, la caja de arriba, como antes. */
    var PART = "(?:guardad[oa]s?|copiad[oa]s?|enviad[oa]s?|actualizad[oa]s?|borrad[oa]s?|renombrad[oa]s?|compartid[oa]s?|agregad[oa]s?|quitad[oa]s?|aplicad[oa]s?)";
    var LETRA = "[A-Za-z0-9_áéíóúüñÁÉÍÓÚÜÑ]";
    var BIEN_SEGURO = /^\s*(?:✓|listo(?![a-záéíóúñ])|ya qued[oó](?![a-záéíóúñ])|atendid[oa]s?(?![a-záéíóúñ]))/i;
    var BIEN_INICIO = new RegExp("^\\s*" + PART + "(?!" + LETRA + ")", "i");
    var BIEN_FINAL = new RegExp("(?:^|[^A-Za-z0-9_áéíóúüñÁÉÍÓÚÜÑ])" + PART + "(?:\\s+(?:al|en el) portapapeles)?\\s*(?:[.!✓]|$)", "i");
    var NIEGA = new RegExp("(?:^|[^A-Za-z0-9_áéíóúüñÁÉÍÓÚÜÑ])(?:no|sin|ni|nunca|ning[uú]n[oa]?s?|nada|nadie|faltan?|incomplet[oa]s?|otr[oa]s?|antes|todav[ií]a|a[uú]n|pero|tope|s[oó]lo)(?!" + LETRA + ")|[?¿]|^\\s*(?:escribe|elige|sube|s[uú]bel[oa]|pon|marca|selecciona|primero|vuelve)(?!" + LETRA + ")", "i");
    var MAL = /no se pudo|no pudimos|error|fall[oó]|no sali[oó]|no se guard|no se mand|rechaz|espera|revisa|vence|venci[oó]|sin permiso|no tienes|ojo|cuidado|todav[ií]a no|\bno\b.*\bpuede|inv[aá]lid|incorrect|caduc|bloque|imposible|problema/i;
    function esDeBien(m) {
        var t = String(m || "");
        if (t.length > 160 || MAL.test(t)) return false;
        if (BIEN_SEGURO.test(t)) return true;
        return (BIEN_INICIO.test(t) || BIEN_FINAL.test(t)) && !NIEGA.test(t);
    }
    var tituloBase = document.title;
    function ponerTitulo(nombre) {
        var m = /^(.*?)\s*([·|])\s*Fiscontable$/.exec(tituloBase);
        document.title = nombre && m ? m[1] + " · " + nombre + " " + m[2] + " Fiscontable" : tituloBase;
    }
    // El selector de empresa propio de cada módulo (#menu-empresa) también avisa, aunque la empresa no esté registrada
    document.addEventListener("click", function (e) {
        var b = e.target.closest && e.target.closest(".xml-menu__lista--otra [data-rfc], .xml-menu__lista--otra [data-empresa], .xml-menu__lista--otra [data-otra]");
        if (!b || b.classList.contains("xml-activa")) return;
        var span = b.querySelector("span");
        var nombre = (b.textContent.replace(span ? span.textContent : "", "") || "").trim();
        mostrarCambio(nombre, b.dataset.rfc || b.dataset.empresa || b.dataset.otra);
    }, true);

    /* 1-dic-2026 (revisión del pase 47, parte C). «Ver como» es de solo lectura: el servidor no guarda la empresa ni el periodo
       de la barra (contesta 403 «solo lectura»). Mientras Marcas fiscales y Cancelaciones traían su propio selector eso no les
       estorbaba; desde que siguen a la barra, sin esto el administrador ya no podría ver ahí otra empresa ni otro mes de la
       persona. Mientras dura «Ver como», lo que se elige en la barra vale en ESTA pestaña (sessionStorage) y no se manda al
       servidor: a la persona no se le mueve nada. Al salir de «Ver como», o al ver como otra persona, se olvida. */
    var LLAVE_VC = "fc-ver-como-barra";
    function leerVerComo(p) {
        try {
            var x = JSON.parse(sessionStorage.getItem(LLAVE_VC) || "null");
            return x && p && p.viendo_como && x.de === p.viendo_como.correo ? x : null;
        } catch (e) { return null; }
    }
    function aplicarVerComo(p) {
        if (!p || p._error) return p;
        if (!p.viendo_como) { try { sessionStorage.removeItem(LLAVE_VC); } catch (e) { /* sin almacenamiento */ } return p; }
        var x = leerVerComo(p);
        if (x && "empresa" in x) p.empresa_activa = x.empresa;
        if (x && "periodo" in x) p.periodo_activo = x.periodo;
        return p;
    }
    function guardarVerComo(cambios) {
        var x = leerVerComo(perfilActual) || { de: perfilActual.viendo_como.correo };
        Object.keys(cambios).forEach(function (k) { x[k] = cambios[k]; });
        try { sessionStorage.setItem(LLAVE_VC, JSON.stringify(x)); } catch (e) { /* sin almacenamiento: vale hasta salir de la página */ }
    }
    async function elegirEmpresaVerComo(rfc, propio) {
        var c = null, previa = perfilActual.empresa_activa, turno = ++turnoEmpresa;
        if (rfc) {
            if (clientesCache === null) {
                try {
                    var resp = await fetch(API + "/api/clientes", { credentials: "include" });
                    if (resp.ok) clientesCache = await resp.json();
                } catch (e) { /* sin red: abajo se dice */ }
            }
            if (turno !== turnoEmpresa) return;
            c = (clientesCache || []).filter(function (x) { return x.rfc === rfc; })[0];
            if (!c) { aviso("Esa empresa no está en el directorio de clientes de esta persona."); return; }
        }
        var e = c ? { rfc: c.rfc, alias: c.alias, razon_social: c.razon_social || null } : null;
        guardarVerComo({ empresa: e });
        perfilActual.empresa_activa = e;
        promesaPerfil = Promise.resolve(perfilActual);
        pintarEmpresa();
        if (e && (!previa || previa.rfc !== e.rfc) && !(cambio && cambio.rfc === e.rfc)) mostrarCambio(e.alias || e.rfc, e.rfc);
        else if (e) ponerTitulo(e.alias || e.rfc);
        anunciarCambio("fiscontable:empresa", e, propio);
    }

    /* 25-dic-2026 (revisión): los módulos se ponen a escuchar la empresa y el periodo cuando terminan de abrir. Lo que se elegía arriba mientras
       tanto se perdía: la barra decía B y el módulo seguía con A («Trabajando con A. No es tu empresa activa»). A quien llega tarde se le repite
       el último cambio que hizo la persona (no el que pidió el propio módulo: ese ya lo sabe). */
    var ultimoCambio = {};
    function anunciarCambio(tipo, detalle, propio) {
        ultimoCambio[tipo] = propio ? null : { detail: detalle };
        window.dispatchEvent(new CustomEvent(tipo, { detail: detalle }));
    }
    (function () {
        var poner = window.addEventListener;
        window.addEventListener = function (tipo, fn) {
            poner.apply(window, arguments);
            if (!/^fiscontable:(empresa|periodo)$/.test(tipo) || !ultimoCambio[tipo] || typeof fn !== "function") return;
            setTimeout(function () { if (ultimoCambio[tipo]) fn.call(window, new CustomEvent(tipo, ultimoCambio[tipo])); }, 0);
        };
    })();

    // La primera de dos contestó al final: quizá también se guardó al final. Se vuelve a dejar en el servidor lo último elegido
    function reponer(que, cuerpo) {
        fetch(API + "/api/mi-perfil/" + que, { method: "PUT", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) })
            .catch(function () { /* sin red: la siguiente página dirá cuál quedó */ });
    }
    var turnoEmpresa = 0, empresaPuesta = 0;          // dos cambios seguidos: la respuesta del primero no pisa al segundo si llega al final
    async function elegirEmpresa(rfc, propio) {
        if (perfilActual && perfilActual.viendo_como) { cerrarEmpresas(); return elegirEmpresaVerComo(rfc, propio); }
        anotarEmpresaReciente(rfc);
        cerrarEmpresas();
        var turno = ++turnoEmpresa;
        try {
            var resp = await fetch(API + "/api/mi-perfil/empresa", {
                method: "PUT", credentials: "include",
                headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rfc: rfc })
            });
            if (!resp.ok) throw new Error(await window.Fiscontable.leerError(resp));
            var r = await resp.json();
            if (turno < empresaPuesta) { reponer("empresa", { rfc: (perfilActual.empresa_activa || {}).rfc || null }); return; }
            empresaPuesta = turno;
            var previa = perfilActual.empresa_activa;
            perfilActual.empresa_activa = r.empresa_activa;
            promesaPerfil = Promise.resolve(perfilActual);
            pintarEmpresa();
            var e = r.empresa_activa;
            // 25-dic-2026: si se elige otra mientras la anterior todavía carga, el velo y «Ahora ves…» dicen la última (decían la primera)
            if (e && (!previa || previa.rfc !== e.rfc) && !(cambio && cambio.rfc === e.rfc)) mostrarCambio(e.alias || e.nombre || e.rfc, e.rfc);
            else if (e) ponerTitulo(e.alias || e.nombre || e.rfc);
            anunciarCambio("fiscontable:empresa", r.empresa_activa, propio);
        } catch (e) {
            aviso(e.message || "No se pudo cambiar de empresa.");
        }
    }

    function prepararEmpresas() {
        var boton = document.getElementById("fc-btn-empresa");
        if (!boton) return;
        boton.addEventListener("click", function (e) {
            e.stopPropagation();
            if (document.getElementById("fc-empresas").hidden) abrirEmpresas(); else cerrarEmpresas();
        });
        var panel = document.getElementById("fc-empresas");
        panel.addEventListener("click", function (e) {
            e.stopPropagation();
            var est = e.target.closest("[data-favorito]");
            if (est) { marcarFavorita(est.dataset.favorito, est); return; }
            var item = e.target.closest("[data-rfc]");
            if (item) elegirEmpresa(item.dataset.rfc);
        });
        document.getElementById("fc-empresas-buscar").addEventListener("input", pintarListaEmpresas);
        document.getElementById("fc-empresas-buscar").addEventListener("keydown", function (e) {
            if (e.key === "Enter") { e.preventDefault(); var primero = panel.querySelector("[data-rfc]"); if (primero) elegirEmpresa(primero.dataset.rfc); }
            else if (e.key === "ArrowDown") { var p1 = panel.querySelector("[data-rfc]"); if (p1) { e.preventDefault(); p1.focus(); } }
        });
        // Flechas entre empresas (sin ratón)
        panel.addEventListener("keydown", function (e) {
            if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
            var items = [].slice.call(panel.querySelectorAll("[data-rfc]")), i = items.indexOf(document.activeElement);
            if (i === -1) return;
            e.preventDefault();
            var sig = items[i + (e.key === "ArrowDown" ? 1 : -1)];
            if (sig) sig.focus(); else if (e.key === "ArrowUp") document.getElementById("fc-empresas-buscar").focus();
        });
        document.getElementById("fc-empresa-ninguna").addEventListener("click", function () { elegirEmpresa(null); });
        document.addEventListener("click", cerrarEmpresas);
        document.addEventListener("keydown", function (e) { if (e.key === "Escape") cerrarEmpresas(); });
    }

    /* --------------------------------------------- selector de periodo */
    /* Componente único para elegir periodo. Lo usa el selector general de la
       barra (solo mes y año) y lo reutiliza cualquier módulo con opciones
       extra (todo el año, todos los periodos, cuántos XML hay por mes):

         var sel = Fiscontable.selectorPeriodo({
             boton: el, etiqueta: el,          // el botón y dónde escribir el texto
             valor: "m:2025-10",               // "m:AAAA-MM" | "a:AAAA" | "t:" | "r:AAAA-MM-DD|AAAA-MM-DD" | null
             permitirAnio: true, permitirTodos: true, permitirQuitar: false,
             permitirRango: true,              // "Rango de fechas": del día X al día Y
             conteos: { "2025-10": 12 },       // opcional: se muestran en cada mes
             general: "2025-10",               // opcional: ofrece "volver al general"
             alCambiar: function (valor) {}
         });
         sel.poner(v); sel.conteos(obj); sel.general(p); sel.valor(); sel.abrir();
    */
    var MESES_LARGOS = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
    var MESES_CORTOS = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

    function textoPeriodo(v) {
        if (!v) return "Elegir periodo";
        if (v === "t:") return "Todos los periodos";
        if (v.indexOf("a:") === 0) return "Todo " + v.slice(2);
        if (v.indexOf("m:") === 0) return MESES_LARGOS[+v.slice(7, 9) - 1] + " " + v.slice(2, 6);
        if (v.indexOf("r:") === 0) return textoRango(v.slice(2).split("|"));
        return v;
    }

    /** "3 ene – 15 mar 2026", "20 dic 2025 – 10 ene 2026", "Desde 1 ene 2026"… */
    function textoRango(r) {
        function dia(f, conAnio) {
            return +f.slice(8, 10) + " " + MESES_CORTOS[+f.slice(5, 7) - 1].toLowerCase() + (conAnio ? " " + f.slice(0, 4) : "");
        }
        var d = r[0] || "", h = r[1] || "";
        if (d && h) return dia(d, d.slice(0, 4) !== h.slice(0, 4)) + " – " + dia(h, true);
        if (d) return "Desde " + dia(d, true);
        if (h) return "Hasta " + dia(h, true);
        return "Rango de fechas";
    }

    function selectorPeriodo(o) {
        var st = { valor: o.valor || null, conteos: o.conteos || {}, general: o.general || null, anio: null };
        var pop = document.createElement("div");
        pop.className = "fc-periodo";
        pop.setAttribute("role", "dialog");
        pop.setAttribute("aria-label", "Elegir periodo");
        pop.hidden = true;
        document.body.appendChild(pop);

        function anioInicial() {
            var v = st.valor;
            if (v && (v.indexOf("m:") === 0 || v.indexOf("a:") === 0)) return +v.slice(2, 6);
            if (v && v.indexOf("r:") === 0 && /^\d{4}/.test(v.slice(2))) return +v.slice(2, 6);
            var llaves = Object.keys(st.conteos).sort();
            return llaves.length ? +llaves[llaves.length - 1].slice(0, 4) : new Date().getFullYear();
        }

        function pintar() {
            var a = st.anio, hayConteos = Object.keys(st.conteos).length > 0, totalAnio = 0;
            var meses = MESES_CORTOS.map(function (nombre, i) {
                var clave = a + "-" + String(i + 1).padStart(2, "0");
                var n = st.conteos[clave] || 0;
                totalAnio += n;
                var activo = st.valor === "m:" + clave;
                return '<button type="button" class="fc-periodo__mes' + (activo ? " fc-periodo__mes--activo" : "") +
                    (hayConteos && !n ? " fc-periodo__mes--vacio" : "") + '" data-mes="' + clave + '"' +
                    ' title="' + MESES_LARGOS[i] + " " + a + (hayConteos ? " · " + n + " XML" : "") + '">' +
                    "<span>" + nombre + "</span>" + (hayConteos && n ? "<small>" + n.toLocaleString("es-MX") + "</small>" : "") + "</button>";
            }).join("");
            var pie = [];
            if (o.permitirAnio) pie.push('<button type="button" class="fc-periodo__opcion' + (st.valor === "a:" + a ? " fc-periodo__opcion--activa" : "") +
                '" data-anio-completo="' + a + '">Todo ' + a + (hayConteos && totalAnio ? " <small>" + totalAnio.toLocaleString("es-MX") + "</small>" : "") + "</button>");
            if (o.permitirTodos) pie.push('<button type="button" class="fc-periodo__opcion' + (st.valor === "t:" ? " fc-periodo__opcion--activa" : "") +
                '" data-todos>Todos los periodos</button>');
            if (st.general && st.valor !== "m:" + st.general) pie.push('<button type="button" class="fc-periodo__general" data-general>' +
                "Volver al periodo general · " + esc(textoPeriodo("m:" + st.general)) + "</button>");
            if (o.permitirQuitar && st.valor) pie.push('<button type="button" class="fc-periodo__quitar" data-quitar>Quitar periodo</button>');
            if (o.permitirRango) {
                // Días exactos, en el mismo lugar que los meses: así no hay un segundo
                // filtro de fechas en otro panel que choque con el periodo.
                var r = st.valor && st.valor.indexOf("r:") === 0 ? st.valor.slice(2).split("|") : rangoDe(st.valor, a);
                pie.push('<div class="fc-periodo__rango' + (st.valor && st.valor.indexOf("r:") === 0 ? " fc-periodo__rango--activo" : "") + '">' +
                    "<span>Rango de fechas</span>" +
                    '<label><small>Del</small><input type="date" data-rango-desde value="' + esc(r[0] || "") + '"></label>' +
                    '<label><small>al</small><input type="date" data-rango-hasta value="' + esc(r[1] || "") + '"></label>' +
                    '<button type="button" class="fc-periodo__aplicar" data-rango>Aplicar</button></div>');
            }
            pop.innerHTML =
                '<div class="fc-periodo__cabeza">' +
                  '<button type="button" class="fc-periodo__flecha" data-anio="-1" aria-label="Año anterior">‹</button>' +
                  "<strong>" + a + "</strong>" +
                  '<button type="button" class="fc-periodo__flecha" data-anio="1" aria-label="Año siguiente">›</button>' +
                "</div>" +
                '<div class="fc-periodo__meses">' + meses + "</div>" +
                (pie.length ? '<div class="fc-periodo__pie">' + pie.join("") + "</div>" : "");
        }

        /** Fechas con las que se abre el rango: las del mes o año elegido, o el año que se ve. */
        function rangoDe(v, anio) {
            if (v && v.indexOf("m:") === 0) {
                var y = +v.slice(2, 6), m = +v.slice(7, 9);
                return [v.slice(2) + "-01", v.slice(2) + "-" + String(new Date(y, m, 0).getDate()).padStart(2, "0")];
            }
            if (v && v.indexOf("a:") === 0) return [v.slice(2) + "-01-01", v.slice(2) + "-12-31"];
            return [anio + "-01-01", anio + "-12-31"];
        }

        function aplicarRango() {
            var d = pop.querySelector("[data-rango-desde]").value, h = pop.querySelector("[data-rango-hasta]").value;
            if (!d && !h) return;
            if (d && h && d > h) { var t = d; d = h; h = t; }
            elegir("r:" + d + "|" + h);
        }

        function posicionar() {
            var r = o.boton.getBoundingClientRect();
            var ancho = pop.offsetWidth || 300;
            pop.style.top = Math.round(r.bottom + 6) + "px";
            pop.style.left = Math.round(Math.max(12, Math.min(r.left, window.innerWidth - ancho - 12))) + "px";
        }

        function abrir() {
            st.anio = anioInicial();
            pintar();
            pop.hidden = false;
            o.boton.setAttribute("aria-expanded", "true");
            posicionar();
            if (o.alAbrir) o.alAbrir();
        }
        function cerrar() {
            if (pop.hidden) return;
            pop.hidden = true;
            o.boton.setAttribute("aria-expanded", "false");
        }
        function etiqueta() {
            if (o.etiqueta) o.etiqueta.textContent = textoPeriodo(st.valor);
            o.boton.classList.toggle("fc-sin-periodo", !st.valor);
        }
        function elegir(v) {
            st.valor = v;
            cerrar();
            etiqueta();
            if (o.alCambiar) o.alCambiar(v);
        }

        o.boton.addEventListener("click", function () { if (pop.hidden) abrir(); else cerrar(); });
        pop.addEventListener("click", function (e) {
            var b = e.target.closest("button");
            if (!b) return;
            if (b.dataset.anio) { st.anio += +b.dataset.anio; pintar(); return; }
            if (b.dataset.mes) { elegir("m:" + b.dataset.mes); return; }
            if (b.dataset.anioCompleto) { elegir("a:" + b.dataset.anioCompleto); return; }
            if (b.hasAttribute("data-todos")) { elegir("t:"); return; }
            if (b.hasAttribute("data-general")) { elegir("m:" + st.general); return; }
            if (b.hasAttribute("data-quitar")) { elegir(null); return; }
            if (b.hasAttribute("data-rango")) aplicarRango();
        });
        pop.addEventListener("keydown", function (e) {
            if (e.key === "Enter" && e.target.matches("[data-rango-desde], [data-rango-hasta]")) { e.preventDefault(); aplicarRango(); }
        });
        // pointerdown (no click): así se cierra aunque otro menú detenga el clic
        document.addEventListener("pointerdown", function (e) {
            if (!pop.hidden && !pop.contains(e.target) && !o.boton.contains(e.target)) cerrar();
        }, true);
        document.addEventListener("keydown", function (e) { if (e.key === "Escape") cerrar(); });
        window.addEventListener("resize", cerrar);
        etiqueta();

        return {
            poner: function (v) { st.valor = v || null; etiqueta(); },
            valor: function () { return st.valor; },
            conteos: function (c) { st.conteos = c || {}; },
            general: function (g) { st.general = g || null; },
            abrir: abrir,
            cerrar: cerrar
        };
    }

    /* El periodo general (mes y año) se guarda en el servidor, igual que la
       empresa: te sigue en cualquier PC. Los módulos lo precargan; cambiar el
       periodo dentro de un módulo NO lo toca. */
    var selectorGeneral = null;

    function pintarPeriodo() {
        var boton = document.getElementById("fc-btn-periodo");
        if (!boton) return;
        var p = perfilActual && perfilActual.periodo_activo;
        boton.hidden = false;
        boton.classList.toggle("fc-empresa--vacia", !p);
        boton.title = p ? "Periodo general: " + textoPeriodo("m:" + p) + " — cambiar" : "Elige el periodo en el que vas a trabajar";
        if (!selectorGeneral) {
            selectorGeneral = selectorPeriodo({
                boton: boton, etiqueta: document.getElementById("fc-periodo-nombre"),
                valor: p ? "m:" + p : null, permitirQuitar: true,
                alAbrir: function () { cerrarEmpresas(); cerrarModulos(); var m = document.getElementById("fc-menu"); if (m) m.hidden = true; },
                alCambiar: elegirPeriodoGeneral
            });
        } else {
            selectorGeneral.poner(p ? "m:" + p : null);
        }
    }

    var turnoPeriodo = 0, periodoPuesto = 0;
    async function elegirPeriodoGeneral(valor, propio) {
        var periodo = valor && valor.indexOf("m:") === 0 ? valor.slice(2) : null;
        if (perfilActual && perfilActual.viendo_como) {          // solo lectura: vale en esta pestaña y no se guarda (ver elegirEmpresa)
            guardarVerComo({ periodo: periodo });
            perfilActual.periodo_activo = periodo;
            promesaPerfil = Promise.resolve(perfilActual);
            pintarPeriodo();
            anunciarCambio("fiscontable:periodo", periodo, propio);
            return;
        }
        var turno = ++turnoPeriodo;
        try {
            var resp = await fetch(API + "/api/mi-perfil/periodo", {
                method: "PUT", credentials: "include",
                headers: { "Content-Type": "application/json" }, body: JSON.stringify({ periodo: periodo })
            });
            if (!resp.ok) throw new Error(await window.Fiscontable.leerError(resp));
            var r = await resp.json();
            if (turno < periodoPuesto) { reponer("periodo", { periodo: perfilActual.periodo_activo || null }); return; }          // ya eligió otro mes
            periodoPuesto = turno;
            perfilActual.periodo_activo = r.periodo_activo;
            promesaPerfil = Promise.resolve(perfilActual);
            pintarPeriodo();
            anunciarCambio("fiscontable:periodo", r.periodo_activo, propio);
        } catch (e) {
            if (turno !== turnoPeriodo) return;
            pintarPeriodo();      // regresa el botón al valor que sí quedó guardado
            aviso(e.message || "No se pudo cambiar el periodo.");
        }
    }

    function avisoHTML() {
        // 26-nov-2026 (el dueño: avisos que se quedan pegados): la advertencia se quita con ✕
        return '<div class="fc-aviso" id="fc-aviso" role="status" hidden>' +
            '<span style="flex:none;width:18px;height:18px;margin-top:1px">' + ico(D.alerta) + "</span>" +
            '<div style="flex:1"><div id="fc-aviso-texto"></div>' +
            '<div class="fc-aviso__acciones" id="fc-aviso-acciones"></div></div>' +
            '<button type="button" class="fc-aviso__cerrar" aria-label="Quitar este aviso">' + ico(D.cerrar) + "</button></div>";
    }

    /* --------------------------------------------- panel de descargas */

    function pintarPanel() {
        var envoltorio = document.createElement("div");
        envoltorio.innerHTML =
            '<div class="fc-velo" id="fc-velo" hidden></div>' +
            '<aside class="fc-panel" id="fc-panel" role="dialog" aria-modal="true" aria-label="Mis descargas" hidden>' +
              '<div class="fc-panel__cabeza">' +
                "<div><div class=\"fc-panel__titulo\">Mis descargas</div>" +
                '<div class="fc-panel__sub" id="fc-panel-sub">Lo que pediste y lo que ya está listo</div></div>' +
                '<button type="button" class="fc-panel__cerrar" id="fc-panel-cerrar" aria-label="Cerrar">' + ico(D.cerrar) + "</button>" +
              "</div>" +
              // 25-nov-2026 (el dueño): «Mis pedidos · Automáticas» y el alcance, arriba del cajón (sin botones nuevos en la barra)
              '<div class="fc-dsc-barra" id="fc-dsc-barra"></div>' +
              '<div class="fc-panel__cuerpo" id="fc-panel-cuerpo"></div>' +
              '<div class="fc-panel__pie"><a class="fc-btn" id="fc-dsc-historial" href="/descargas/" style="width:100%;justify-content:center">Ver el historial completo</a></div>' +
            "</aside>";
        envoltorio.innerHTML +=
            '<div class="fc-velo" id="fc-act-velo" hidden></div>' +
            '<aside class="fc-panel fc-av" id="fc-act-panel" role="dialog" aria-modal="true" aria-label="Avisos" hidden>' +
              '<div class="fc-panel__cabeza">' +
                '<div><div class="fc-panel__titulo" id="fc-av-titulo">Avisos</div></div>' +
                '<span class="fc-av-cabeza__der"><a class="fc-panel__cerrar" href="/configuracion/?seccion=avisos" title="Qué me llega por correo" aria-label="Qué me llega por correo">' +
                  ico(D.engrane, 1.8) + "</a>" +
                '<button type="button" class="fc-panel__cerrar" id="fc-act-cerrar" aria-label="Cerrar">' + ico(D.cerrar) + "</button></span>" +
              "</div>" +
              '<div class="fc-av-alcance" id="fc-av-alcance"></div>' +
              '<div class="fc-panel__cuerpo" id="fc-act-cuerpo"></div>' +
              '<div class="fc-panel__pie fc-act-pie">' +
                '<button type="button" class="ui-btn ui-btn--secundario ui-btn--32" id="fc-act-leidas">Marcar leídos</button>' +
                '<button type="button" class="ui-btn ui-btn--terciario ui-btn--32" id="fc-act-limpiar" title="Quitar de la lista los avisos que ya leíste">Limpiar</button>' +
                '<a class="fc-av-ir" href="/descargas/">Ir a Mis descargas →</a>' +
              "</div>" +
            "</aside>";
        while (envoltorio.firstChild) document.body.appendChild(envoltorio.firstChild);
    }

    /* --------------------------------------------- La campana (avisos)
       25-nov-2026 (el dueño, paquete avi; docs/prd/avance4_avisos.md): al abrirla, arriba «Requiere atención» (solo si hay
       algo, en rojo tenue, cada renglón con su enlace) y abajo seis círculos (Buzón, CFDI, Automáticos, Cumplimiento, Envíos,
       Despacho) con lo nuevo de cada uno; en gris y sin número si están en 0. Tocar un círculo cambia el MISMO panel a su
       detalle («← Automáticos»). El numerito rojo de la campana cuenta SOLO lo de «Requiere atención». Arriba, el alcance:
       «Mis asignadas · Todas · Una empresa…» (esta última lleva a la ficha de la empresa, pestaña «Avisos»: el único lugar de
       los avisos de una empresa). Las reglas (grupo, urgente, quién ve qué) son las del servidor
       (core/avisos_reglas.py), las mismas de Inicio, la ficha de la empresa y el correo de la mañana.
       Antes (G-13): una lista larga con las corridas juntas por 3 horas; cada programación salía suelta y lo urgente quedaba
       hasta abajo. */
    var actividad = { datos: null, abierta: false, version: 0, abiertos: {}, vista: "inicio", grupo: null, detalle: null,
                      modo: null, empresas: null, buscar: "", eligiendo: false, todos: false, elegidos: {},
                      atendiendo: false, desplegoAtender: false,       // (26-nov) el modo de selección de «Atender…»
                      desplegados: {} };          // (2-dic-2026, pase 48 C2) los renglones juntados de la franja que están abiertos
    var ICONO_AVISO = { programacion: "calendario", validacion: "alerta", listas: "alerta", buzon: "documento", descarga: "descarga", aviso: "campana" };
    // Los seis círculos: su ícono (mismo grosor que el resto de la barra)
    // 26-nov-2026: se llamaba ICONO_GRUPO, igual que los íconos de grupo del riel de módulos (arriba, mismo ámbito): este «var»
    // pisaba al otro y el riel plegado salía con cuatro rejillas iguales. Cada uno con su nombre.
    var ICONO_CIRCULO = {
        buzon: "M4 13h4l2 3h4l2-3h4M5 5h14l1 8v5a2 2 0 01-2 2H6a2 2 0 01-2-2v-5l1-8z",
        cfdi: "M14 3H6a2 2 0 00-2 2v14a2 2 0 002 2h12a2 2 0 002-2V9zM14 3v6h6M8 13h8M8 17h5",
        automaticos: "M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z",
        cumplimiento: "M9 12l2 2 4-4m5.6-4A11.9 11.9 0 0112 2.9 11.9 11.9 0 013.4 6 12 12 0 003 9c0 5.6 3.8 10.3 9 11.6 5.2-1.3 9-6 9-11.6 0-1-.1-2-.4-3z",
        envios: "M4 12l16-8-6 16-3-7zM11 13l9-9",
        despacho: "M17 20h5v-2a3 3 0 00-5.4-1.8M17 20H7m10 0v-2c0-.7-.1-1.3-.4-1.8M7 20H2v-2a3 3 0 015.4-1.8M7 20v-2c0-.7.1-1.3.4-1.8m0 0a5 5 0 019.2 0M15 7a3 3 0 11-6 0 3 3 0 016 0z"
    };
    var IR_GRUPO = { buzon: ["Buzón Tributario", "/herramientas/buzon/"], cfdi: ["Administración de XML", "/herramientas/xml/"],
                     cumplimiento: ["Vencimientos", "/herramientas/vencimientos/"], envios: ["Envíos", "/herramientas/envios/"], despacho: ["Mi despacho", "/despacho/"] };
    // 19-nov-2026 (el dueño: «marco como visto y al ratito va de nuevo»): cada cambio (marcar leído, limpiar) sube la versión; un
    // sondeo que salió antes del cambio y contesta después ya no vuelve a pintar el número viejo. Las demás pestañas (y el
    // marco de Configuración) se enteran al momento por localStorage («fc:actividad-cambio») en vez de esperar su minuto.
    var LLAVE_ACT_CAMBIO = "fc:actividad-cambio";
    var LLAVE_MODO = "fc-avisos-modo";              // «asignadas» o «todas» (por navegador; «Una empresa…» no se guarda)

    function modoGuardado() {
        try { var m = localStorage.getItem(LLAVE_MODO); return m === "asignadas" || m === "todas" ? m : null; } catch (e) { return null; }
    }
    function modoActual() { return actividad.modo || modoGuardado() || ""; }
    function esRfc(m) { return /^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/.test(m || ""); }

    function pintarContadorActividad() {
        var c = document.getElementById("fc-act-contador"), d = actividad.datos;
        if (!c || !d) return;
        var n = d.rojo || 0;
        c.textContent = n > 99 ? "99+" : n;
        c.hidden = !n;
        c.classList.add("fc-contador--rojo");
        var b = document.getElementById("fc-btn-actividad");
        if (b) b.setAttribute("aria-label", n ? "Avisos — " + n + (n === 1 ? " requiere atención" : " requieren atención") : "Avisos");
    }
    function avisarOtrasPestanas(llave) {
        try { localStorage.setItem(llave, String(Date.now()) + ":" + Math.random().toString(36).slice(2, 6)); } catch (e) { /* sin almacenamiento */ }
    }

    async function sondearActividad() {
        if ((bloqueo && bloqueo.activa) || document.hidden) return;
        var version = actividad.version, modo = modoActual();
        try {
            var r = await fetch(API + "/api/actividad/campana?modo=" + encodeURIComponent(modo) + (actividad.eligiendo && !actividad.empresas ? "&empresas=1" : ""),
                                { credentials: "include" });
            if (!r.ok) {
                // la empresa elegida ya no es suya (403/404): de vuelta al alcance de siempre
                if (esRfc(modo) && (r.status === 403 || r.status === 404)) { actividad.modo = null; sondearActividad(); }
                return;
            }
            var d = await r.json(), antes = actividad.datos ? actividad.datos.sin_leer : null;
            if (version !== actividad.version || modo !== modoActual()) return;     // llegó tarde: hubo un cambio mientras preguntaba
            if (d.empresas) actividad.empresas = d.empresas;
            actividad.datos = d;
            avisoReinicio(d.reinicio);
            pintarContadorActividad();
            if (antes !== null && d.sin_leer > antes && d.ultimo) avisarNavegador(d.ultimo.titulo, d.ultimo.detalle || "");
            if (actividad.abierta) {
                if (actividad.vista === "grupo") cargarGrupo(actividad.grupo, true); else pintarActividad();
            }
        } catch (e) { /* sin red: se vuelve a intentar */ }
    }
    function hace(iso) {
        var f = new Date(String(iso).length <= 19 ? iso + "Z" : iso), m = Math.round((Date.now() - f) / 60000);
        if (m < 1) return "ahora";
        if (m < 60) return "hace " + m + " min";
        if (m < 1440) return "hace " + Math.round(m / 60) + " h";
        return f.toLocaleDateString("es-MX", { day: "numeric", month: "short" });
    }
    function itemAviso(a, clase) {
        // 25-nov-2026 (paquete xml, «Proponer al despacho»): un aviso puede traer botones («Aprobar», «Rechazar»); entonces no
        // es un enlace (un botón no va dentro de un enlace). Los quita el servidor al contestar.
        var botones = a.acciones && a.acciones.length ? '<p class="fc-act-acciones">' + a.acciones.map(function (x, i) {
            return '<button type="button" class="ui-btn ui-btn--28 ' + (x.primario ? "ui-btn--primario" : "ui-btn--secundario") + '" data-act-accion="' + i +
                '" data-act-aviso="' + esc(a.id) + '">' + esc(x.texto) + "</button>";
        }).join("") + "</p>" : "";
        var urgente = (a.urgente && !a.leida) || !!a.por_atender;       // 25-nov-2026 (avi-2): abrirlo no es atenderlo
        var dentro = ico(D[ICONO_AVISO[a.tipo]] || D.campana, 1.8) + "<div>" + (urgente ? '<em class="fc-av-marca">Requiere atención</em>' : "") +
            "<b>" + esc(a.titulo) + "</b>" + (a.detalle ? "<span>" + esc(a.detalle).replace(/\n/g, "<br>") + "</span>" : "") +
            (a.motivo && !a.urgente ? '<span class="fc-av-motivo">' + esc(a.motivo) + "</span>" : "") + botones +
            "<small>" + esc(hace(a.creada)) + (a.alias ? " · " + esc(a.alias) : "") + "</small></div>";
        var ids = ' data-ids="' + esc((a.ids || [a.id]).join(",")) + '"';
        clase += urgente ? " fc-act-item--urgente" : "";
        return !botones && a.enlace && a.enlace.charAt(0) === "/" ? '<a class="' + clase + '" href="' + esc(a.enlace) + '"' + ids + ">" + dentro + "</a>"
            : '<div class="' + clase + '"' + ids + ">" + dentro + "</div>";
    }
    function avisoPorId(id) {
        var d = actividad.detalle, lista = (d && d.avisos) || [];
        for (var i = 0; i < lista.length; i++) if (lista[i].id === id) return lista[i];
        return null;
    }
    async function accionAviso(b) {
        var id = Number(b.dataset.actAviso), a = avisoPorId(id), x = a && a.acciones && a.acciones[Number(b.dataset.actAccion)];
        if (!x || !/^\/api\//.test(String(x.post || ""))) return;
        if (x.confirmar && !(await confirmar({ titulo: x.confirmar, si: x.texto, peligro: !x.primario }))) return;
        var hermanos = b.parentNode.querySelectorAll("button");
        hermanos.forEach(function (y) { y.disabled = true; });
        b.classList.add("ui-btn--cargando");
        actividad.version++;
        try {
            var r = await fetch(API + x.post, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
                body: JSON.stringify(x.cuerpo || {}) });
            if (!r.ok) throw new Error(await window.Fiscontable.leerError(r));
            var d = {};
            try { d = await r.json(); } catch (e) { /* sin cuerpo */ }
            a.acciones = null; a.leida = 1; a.urgente = false;
            if (actividad.abierta) pintarActividad();
            aviso(d.mensaje || "Listo.");
            avisarOtrasPestanas(LLAVE_ACT_CAMBIO);
        } catch (e) {
            aviso(e.message || "No se pudo. Intenta de nuevo.");
            hermanos.forEach(function (y) { y.disabled = false; });
            b.classList.remove("ui-btn--cargando");
        }
        actividad.version++;
        sondearActividad();
    }

    /* El alcance: «Mis asignadas · Todas · Una empresa…» */
    /* 26-nov-2026 (el dueño: «pensé que filtraba lo de abajo, pero "Una empresa…" me saca a la ficha»): sin «Una empresa…».
       El titular y el contador individual no llevan selector; el integrante, solo «Mis asignadas · Todas» si tiene más empresas
       permitidas que asignadas (el servidor lo dice en d.modos). A la derecha, «Por empresa ›»: Inicio › Mis empresas, donde se ve
       cada empresa con su «Qué atender». */
    function pintarAlcance() {
        var caja = document.getElementById("fc-av-alcance"), d = actividad.datos;
        if (!caja) return;
        if (!d) { caja.innerHTML = ""; return; }
        var modo = d.modo, modos = d.modos || [], h = "";
        if (esRfc(modo)) {
            // Sin el módulo Clientes no hay ficha: un chip de Inicio (Fiscontable.abrirAvisos) abre aquí los avisos de esa empresa
            // (avi-2). Se dice cuál, y con ✕ se regresa a lo de siempre.
            var alias = (d.empresa && d.empresa.alias) || modo;
            h = '<div class="ctx-segmento fc-av-modos" role="group" aria-label="De qué empresas"><button type="button" class="fc-av-modos__una" data-av-modo="" ' +
                'aria-pressed="true" title="Quitar: volver a todas tus empresas">' + esc(alias) + " ✕</button></div>";
        } else if (modos.length > 1) {
            h = '<div class="ctx-segmento fc-av-modos" role="group" aria-label="De qué empresas">' + modos.map(function (m) {
                return '<button type="button" data-av-modo="' + esc(m.valor) + '" aria-pressed="' + (modo === m.valor) + '">' + esc(m.texto) + "</button>";
            }).join("") + "</div>";
        }
        // Inicio › Mis empresas necesita el módulo Clientes (como la ficha): sin él, no se ofrece
        if (d.ficha !== false)
            h += '<a class="fc-av-por-empresa" href="/inicio/?vista=despacho" title="Inicio › Mis empresas: cada empresa con lo que tiene por atender">Por empresa ›</a>';
        caja.innerHTML = h;
    }
    // 25-nov-2026 (el dueño): los avisos de una empresa viven en UN solo lugar, su ficha (Clientes › la empresa › Avisos).
    // «Una empresa…» y los chips de Inicio llevan ahí; la campana ya no arma otra lista con lo mismo.
    function irAvisosEmpresa(rfc) { location.href = "/clientes/?editar=" + encodeURIComponent(rfc) + "&ficha=avisos"; }
    // 25-nov-2026 (el dueño, avi-2): sin el módulo Clientes no hay ficha; entonces «Una empresa…» y los chips de Inicio enseñan
    // los avisos de esa empresa aquí mismo, en la campana (como respaldo). El servidor dice si hay ficha (campana.ficha).
    function tieneFicha() {
        if (actividad.datos && typeof actividad.datos.ficha === "boolean") return actividad.datos.ficha;
        var p = perfilActual || {};
        return p.rol === "admin" || !p.modulos_permitidos || p.modulos_permitidos.indexOf("clientes") !== -1;
    }
    function elegirModo(modo) {
        if (esRfc(modo) && tieneFicha()) { actividad.eligiendo = false; actividad.buscar = ""; irAvisosEmpresa(modo); return; }
        actividad.eligiendo = false; actividad.buscar = "";
        actividad.modo = modo;
        if (modo === "asignadas" || modo === "todas") { try { localStorage.setItem(LLAVE_MODO, modo); } catch (e) { /* */ } }
        actividad.version++;
        if (actividad.datos) { actividad.datos.modo = modo; actividad.datos.empresa = esRfc(modo) ? { rfc: modo, alias: aliasDe(modo) } : null; }
        pintarAlcance();
        document.getElementById("fc-act-cuerpo").innerHTML = '<span class="ui-skel" style="width:70%"></span>';
        if (actividad.vista === "grupo") cargarGrupo(actividad.grupo);
        sondearActividad();
    }
    function aliasDe(rfc) {
        var e = (actividad.empresas || []).filter(function (x) { return x.rfc === rfc; })[0];
        return e ? e.alias : rfc;
    }
    function clicAlcance(e) {
        var m = e.target.closest("[data-av-modo]");
        if (m) {
            if (m.dataset.avModo === "") { actividad.modo = null; elegirModo(modoGuardado() || ""); return; }      // (26-nov) ✕ de la empresa
            if (m.dataset.avModo === "una") {
                actividad.eligiendo = !actividad.eligiendo;
                pintarAlcance();
                if (actividad.eligiendo && !actividad.empresas) cargarEmpresasAvisos();
                var i = document.getElementById("fc-av-buscar"); if (i) i.focus();
                return;
            }
            elegirModo(m.dataset.avModo);
            return;
        }
        var emp = e.target.closest("[data-av-empresa]");
        if (emp) elegirModo(emp.dataset.avEmpresa);
    }
    async function cargarEmpresasAvisos() {
        try {
            var r = await fetch(API + "/api/actividad/campana?empresas=1&modo=" + encodeURIComponent(modoActual()), { credentials: "include" });
            if (!r.ok) return;
            actividad.empresas = (await r.json()).empresas || [];
            if (actividad.eligiendo) {
                pintarAlcance();
                var i = document.getElementById("fc-av-buscar"); if (i) i.focus();
            }
        } catch (e) { /* sin red */ }
    }

    /* «Requiere atención»: rojo tenue, cada renglón con su enlace (los primeros 4; «Ver las N» despliega el resto: con 5 la
       segunda fila de círculos quedaba cortada a 1280×860 y escondida en el celular) */
    // lista: los renglones de la franja (lo mismo en 3 empresas o más viene junto: «Declaración de octubre sin presentar · 12
    // empresas»); total: cuántas cosas son (el número rojo)
    // 26-nov-2026: la llave de un renglón que se puede atender: el id del aviso o, de un proveedor o cliente en listas del SAT,
    // su clave («listas:EMPRESA:RFC»; no es un aviso de la campana sino un estado vivo; 2-dic-2026: también «noencontrado:…»)
    function llaveAt(x) { return x && x.atender ? (x.aviso_id ? String(x.aviso_id) : String(x.atender.clave || "")) : ""; }
    /* 26-nov-2026 (el dueño: con la franja llena, los seis círculos quedaban tapados por «Marcar leídos · Limpiar» y no los
       encontró): la lista con tope de alto (~40 % del panel, se desliza adentro con «Ver las N»).
       26-nov-2026, tercera vuelta (el dueño: «ahora no veo qué es lo que tengo que atender; lo del botón y el check le quitó mucho
       espacio… quizá arriba y no en ese mismo apartado, o solo un botón y que yo seleccione»): cada renglón sin casilla ni botón,
       en dos líneas (arriba, de quién o qué es; abajo, chico y gris, qué pasó y en qué empresa: «quien» y «que» del servidor) y
       todo el renglón abre el aviso. Arriba, junto al contador, UN botón de texto «Atender…»: entra al modo de selección (salen
       las casillas de los que se pueden dar por atendidos; los estados vivos no llevan) y el encabezado cambia a
       «Ya los atendí (n)» · «Todos» · «Cancelar». Las reglas son las de antes: un solo PIN si alguno es de un mes cerrado o
       declarado, vale para todo el despacho, queda en la bitácora. */
    /* 2-dic-2026 (pase 48 C2, el dueño: «me gusta más uno general; dándole se despliega o se ve el detalle»): «XML que el SAT no
       encuentra» en 3 empresas o más llega en UN renglón con «partes» (core/avisos_reglas.franja). Al picarlo se despliega (como
       las corridas de un círculo: fc-plegar y una lista con raya a la izquierda) y enseña cada empresa con su detalle, su enlace y
       su propio «Ya lo atendí»; en «Atender…» sale desplegado y cada empresa lleva su casilla («Todos» las marca también). */
    function atendiblesDe(lista) {
        var salida = [];
        (lista || []).forEach(function (x) { (x.partes || [x]).forEach(function (y) { if (llaveAt(y)) salida.push(y); }); });
        return salida;
    }
    function htmlUrgentes(lista, total, empresa) {
        if (!lista || !lista.length) return "";
        var todos = atendiblesDe(lista), modo = actividad.atendiendo && todos.length > 0;
        if (!modo) actividad.atendiendo = false;                        // ya no queda nada que atender: se sale del modo
        var vis = actividad.todos ? lista : lista.slice(0, 4);
        var elegidos = todos.filter(function (x) { return actividad.elegidos[llaveAt(x)]; });
        var abierto = function (x) { return !!(x.partes && (modo || actividad.desplegados[x.clave])); };
        // un renglón (o una empresa de un renglón desplegado: «parte», con su «Ya lo atendí» a la derecha)
        function renglon(x, parte) {
            // con «Una empresa…» el nombre de la empresa ya está arriba: no se repite en cada renglón
            var titulo = empresa && x.alias ? String(x.titulo).replace(" · " + x.alias, "") : x.titulo;
            var completo = titulo + (x.detalle ? " — " + x.detalle : "");
            var uno = x.quien || titulo, dos = x.quien ? (x.que || "") : (x.detalle || "");
            if (empresa && x.alias && uno === x.alias) { uno = titulo; dos = x.detalle || ""; }
            var dentro = '<span class="fc-av-urg__txt"><b>' + esc(uno) + "</b>" + (dos ? "<span>" + esc(dos) + "</span>" : "") + "</span>";
            var llave = llaveAt(x);
            if (x.partes) {
                var ab = abierto(x);
                var cabeza = modo ? '<div class="fc-av-urg fc-av-urg--fijo" title="' + esc(completo) + '">' + dentro + "</div>"
                    : '<button type="button" class="fc-av-urg" data-av-desplegar="' + esc(x.clave) + '" aria-expanded="' + ab + '" title="' + esc(completo) + '">' +
                      dentro + '<i class="fc-plegar">' + ico(D.abajo) + "</i></button>";
                return cabeza + (ab ? '<div class="fc-bloque__filas fc-av-urg-partes">' + x.partes.map(function (y) { return renglon(y, true); }).join("") + "</div>" : "");
            }
            // modo de selección: el renglón que se puede atender es su casilla (no abre el aviso); los demás, como siempre
            if (modo && llave) return '<label class="fc-av-urg fc-av-urg--elegir" title="' + esc(completo) + '"><input type="checkbox" data-av-elegir="' + esc(llave) + '"' +
                (actividad.elegidos[llave] ? " checked" : "") + (x.atender.pin ? ' data-pin="1"' : "") + ">" + dentro + "</label>";
            // 25-nov-2026 (el dueño, avi-2): abrir un aviso no es atenderlo. Lo urgente que es un hecho (CFDI cancelado de un mes
            // cerrado o declarado, envío que falló, algo por aprobar) sigue aquí hasta que se resuelve o alguien lo da por atendido
            var marca = x.aviso_id ? ' data-ids="' + esc(x.aviso_id) + '"' : "";
            var clase = "fc-av-urg" + (modo ? " fc-av-urg--fijo" : "");
            var r = x.enlace && x.enlace.charAt(0) === "/" ? '<a class="' + clase + '"' + marca + ' href="' + esc(x.enlace) + '" title="' + esc(completo) + '">' + dentro + ico(D.flecha, 2) + "</a>"
                : '<div class="' + clase + '"' + marca + ' title="' + esc(completo) + '">' + dentro + "</div>";
            return parte && llave ? '<div class="fc-av-urg-parte">' + r + '<button type="button" class="fc-av-urgente__mas" data-av-atender-uno="' + esc(llave) +
                '" title="Se quita de aquí para todo el despacho">Ya lo atendí</button></div>' : r;
        }
        var cabeza = modo
            ? '<div class="fc-av-urgente__titulo fc-av-urgente__titulo--elegir"><button type="button" class="ui-btn ui-btn--primario ui-btn--28" data-av-atender-varios' +
              (elegidos.length ? "" : " disabled") + ">Ya los atendí (" + elegidos.length + ')</button><button type="button" class="fc-av-urgente__mas" data-av-elegir-todos>' +
              (elegidos.length === todos.length ? "Ninguno" : "Todos") + '</button><button type="button" class="fc-av-urgente__mas fc-av-urgente__cancelar" data-av-atendiendo="0">Cancelar</button></div>'
            : '<div class="fc-av-urgente__titulo">' + ico(D.alerta, 2) + "<span>Requiere atención</span><b>" + (total || lista.length) + "</b>" +
              (todos.length ? '<button type="button" class="fc-av-urgente__mas fc-av-urgente__atender" data-av-atendiendo="1" title="Elegir los que ya atendiste: se quitan de aquí para todo el despacho">Atender…</button>' : "") + "</div>";
        return '<section class="fc-av-urgente' + (modo ? " fc-av-urgente--elegir" : "") + '" aria-label="Requiere atención">' + cabeza +
            // (2-dic-2026) con un renglón desplegado la lista también lleva tope de alto y se desliza adentro (con 30 empresas)
            '<div class="fc-av-urg-lista' + (actividad.todos || vis.some(abierto) ? " fc-av-urg-lista--todas" : "") + '">' +
            vis.map(function (x) { return renglon(x, false); }).join("") + "</div>" +
            (lista.length > 4 ? '<div class="fc-av-urgente__pie"><button type="button" class="fc-av-urgente__mas" data-av-todos>' + (actividad.todos ? "Ver menos" : "Ver las " + lista.length) + "</button></div>" : "") +
            "</section>";
    }
    // «Atender…» / «Cancelar»: entra o sale del modo de selección. Si alguno de los que se pueden atender no está entre los 4
    // primeros, la lista se despliega completa (se desliza adentro) para poder elegirlo; al salir vuelve a como estaba.
    function modoAtender(entra) {
        var d = actividad.datos, lista = d ? (d.franja || d.urgentes || []) : [];
        actividad.elegidos = {};
        if (entra) {
            actividad.atendiendo = true;
            actividad.desplegoAtender = !actividad.todos && atendiblesDe(lista.slice(4)).length > 0;
            if (actividad.desplegoAtender) actividad.todos = true;
        } else {
            actividad.atendiendo = false;
            if (actividad.desplegoAtender) actividad.todos = false;
            actividad.desplegoAtender = false;
        }
        pintarActividad();
        var foco = document.querySelector(entra ? ".fc-av-urgente [data-av-elegir]" : ".fc-av-urgente__atender");
        if (foco) try { foco.focus({ preventScroll: true }); } catch (e) { /* sin foco */ }
    }
    function htmlCirculos(grupos) {
        return '<div class="fc-av-circulos">' + grupos.map(function (g) {
            var n = g.sin_leer || 0;
            return '<button type="button" class="fc-av-circulo' + (n ? "" : " fc-av-circulo--cero") + '" data-av-grupo="' + esc(g.clave) + '" aria-label="' +
                esc(g.nombre + (n ? ": " + n + " sin leer" : ": nada nuevo")) + '"><span class="fc-av-circulo__ico">' + ico(ICONO_CIRCULO[g.clave] || D.campana, 1.7) +
                (n ? '<i class="fc-av-globo">' + (n > 99 ? "99+" : n) + "</i>" : "") + '</span><span class="fc-av-circulo__nombre">' + esc(g.nombre) + "</span></button>";
        }).join("") + "</div>";
    }
    function htmlEnCurso(lista) {
        if (!lista || !lista.length) return "";
        return '<p class="fc-act-grupo">En curso</p>' + lista.slice(0, 4).map(function (p) {
            // 24-nov-2026: lo de la madrugada llega en un solo renglón con enlace a «Lo automático» (modulos/actividad en_curso)
            // 25-nov-2026: lo que todavía no empieza (programado para la madrugada, o en fila detrás de otro) va en ámbar, «esperando»
            var espera = /^(Programado|En (fila|cola)\b)/.test(String(p.progreso || ""));
            var clase = "fc-act-item fc-act-item--curso" + (espera ? " fc-act-item--fila" : "");
            var dentro = ico(D.reloj || D.calendario, 1.8) + "<div><b>" + esc(p.titulo) + "</b><span>" + esc(window.Fiscontable.enFila(p.progreso)) + "</span></div>";
            return p.enlace && p.enlace.charAt(0) === "/" ? '<a class="' + clase + '" href="' + esc(p.enlace) + '">' + dentro + "</a>"
                : '<div class="' + clase + '">' + dentro + "</div>";
        }).join("");
    }
    function pintarActividad() {
        var cuerpo = document.getElementById("fc-act-cuerpo"), d = actividad.datos;
        var limpiar = document.getElementById("fc-act-limpiar"), leidas = document.getElementById("fc-act-leidas");
        pintarAlcance();
        if (!d) { cuerpo.innerHTML = '<span class="ui-skel" style="width:70%"></span>'; return; }
        if (limpiar) limpiar.disabled = !(d.leidas > 0);
        if (actividad.vista === "grupo") { pintarGrupo(); return; }
        var g = d.grupos || [];
        // «Marcar leídos» no toca lo urgente sin leer (y lo urgente que es un hecho sigue en «Requiere atención» hasta resolverse o
        // que alguien pique «Ya lo atendí»): si solo queda eso, el botón se apaga
        if (leidas) leidas.disabled = typeof d.por_marcar === "number" ? !d.por_marcar : !g.some(function (x) { return x.sin_leer > 0; });
        var h = [];
        h.push(htmlUrgentes(d.franja || d.urgentes, d.rojo, !!d.empresa));
        if (!(d.urgentes || []).length) h.push('<p class="fc-av-tranquilo">' + ico(D.palomita, 2.2) + "Nada requiere atención" + (d.empresa ? " en esta empresa" : "") + ".</p>");
        h.push(htmlCirculos(g));
        h.push(htmlEnCurso(d.en_curso));
        if ("Notification" in window && Notification.permission === "default")
            h.push('<div class="fc-act-navegador"><span>¿Avisos del navegador cuando termine algo?</span><button type="button" class="ui-btn ui-btn--secundario ui-btn--28" id="fc-act-permiso">Activar</button></div>');
        // (26-nov-2026) la lista de «Requiere atención» desplegada se desliza adentro: al volver a pintar (marcar una casilla, el
        // sondeo de cada minuto) se queda donde iba
        var listaUrg = cuerpo.querySelector(".fc-av-urg-lista"), lugar = listaUrg ? listaUrg.scrollTop : 0;
        cuerpo.innerHTML = h.join("");
        if (lugar && (listaUrg = cuerpo.querySelector(".fc-av-urg-lista"))) listaUrg.scrollTop = lugar;
        var permiso = document.getElementById("fc-act-permiso");
        if (permiso) permiso.addEventListener("click", function () { Notification.requestPermission().then(pintarActividad); });
    }

    /* El detalle de un círculo, en el mismo panel */
    async function cargarGrupo(clave, callado) {
        actividad.vista = "grupo"; actividad.grupo = clave;
        if (!callado) { actividad.detalle = null; pintarActividad(); }
        var version = actividad.version, modo = modoActual();
        try {
            var r = await fetch(API + "/api/actividad/grupo?clave=" + encodeURIComponent(clave) + "&modo=" + encodeURIComponent(modo), { credentials: "include" });
            if (!r.ok) throw new Error(await window.Fiscontable.leerError(r));
            var d = await r.json();
            if (version !== actividad.version || actividad.grupo !== clave || actividad.vista !== "grupo") return;
            actividad.detalle = d;
            pintarActividad();
        } catch (e) {
            if (!callado) document.getElementById("fc-act-cuerpo").innerHTML = '<div class="ui-falla">' + ico(D.alerta, 1.6) + "<b>No se pudo cargar</b><span>" +
                esc(e.message || "Revisa tu conexión.") + "</span></div>";
        }
    }
    function nombreGrupo(clave) {
        var g = ((actividad.datos && actividad.datos.grupos) || []).filter(function (x) { return x.clave === clave; })[0];
        return g ? g.nombre : clave;
    }
    function pintarGrupo() {
        var cuerpo = document.getElementById("fc-act-cuerpo"), d = actividad.detalle, clave = actividad.grupo;
        var leidas = document.getElementById("fc-act-leidas");
        var ir = IR_GRUPO[clave];
        if (clave === "despacho" && !((actividad.datos && actividad.datos.modos) || []).some(function (m) { return m.valor === "asignadas"; })) ir = null;   // sin despacho
        var h = ['<div class="fc-av-detalle__cabeza"><button type="button" class="fc-av-volver" data-av-volver>' + "← " + esc(nombreGrupo(clave)) + "</button>" +
                 (ir ? '<a href="' + esc(ir[1]) + '">Ir a ' + esc(ir[0]) + " ›</a>" : "") + "</div>"];
        if (!d) { cuerpo.innerHTML = h.join("") + '<span class="ui-skel" style="width:70%"></span>'; return; }
        if (clave === "automaticos") {
            if (leidas) leidas.disabled = !d.rondas.some(function (x) { return !x.leida; });
            h.push(htmlEnCurso(d.en_curso));
            if (!d.rondas.length) h.push('<div class="ui-vacio">' + ico(ICONO_CIRCULO.automaticos, 1.6) + "<b>Nada automático todavía</b><span>Aquí sale una tarjeta por noche con lo que hizo Fiscontable solo.</span></div>");
            d.rondas.forEach(function (x) {
                h.push('<article class="fc-av-ronda' + (x.leida ? "" : " fc-av-ronda--nueva") + '" data-ids="' + esc(x.ids.join(",")) + '">' +
                    '<p class="fc-av-ronda__titulo"><b>' + esc(x.titulo) + "</b></p>" +
                    (x.lineas.length ? '<ul class="fc-av-ronda__lineas">' + x.lineas.map(function (l) {
                        return '<li><i class="fc-av-punto fc-av-punto--' + esc(l.color) + '" aria-hidden="true"></i><span>' + esc(l.nombre) + "</span><small>" + esc(l.texto) + "</small></li>";
                    }).join("") + "</ul>" : "") +
                    (x.otros.length ? '<ul class="fc-av-ronda__otros">' + x.otros.map(function (o) { return "<li>" + esc(o.titulo) + "</li>"; }).join("") + "</ul>" : "") +
                    '<p class="fc-av-ronda__enlaces">' + x.enlaces.map(function (e) { return '<a href="' + esc(e.url) + '">' + esc(e.texto) + " ›</a>"; }).join("") +
                    '<a href="' + esc(x.resumen) + '">Ver resumen por empresa ›</a></p></article>');
            });
            // (revisión) sin otro «Ir a Mis descargas →» aquí: ya está abajo, en el pie del panel
            cuerpo.innerHTML = h.join("");
            return;
        }
        if (leidas) leidas.disabled = !d.avisos.some(function (a) { return !a.leida && !a.fijo; });
        if (!d.avisos.length) h.push('<div class="ui-vacio">' + ico(ICONO_CIRCULO[clave] || D.campana, 1.6) + "<b>Sin avisos de " + esc(nombreGrupo(clave)) + "</b><span>" +
            (d.modo && esRfc(d.modo) ? "Nada de esta empresa aquí." : "Aquí verás lo que pase.") + "</span></div>");
        d.avisos.forEach(function (a) {
            var clase = "fc-act-item" + (a.leida ? "" : " fc-act-item--nuevo");
            if (!a.corrida) { h.push(itemAviso(a, clase)); return; }
            // Varias empresas del mismo proceso automático: un solo renglón que se abre
            var abierto = !!actividad.abiertos[a.id];
            h.push('<div class="fc-act-corrida' + (abierto ? " fc-act-corrida--abierta" : "") + '">' +
                '<button type="button" class="' + clase + ' fc-act-item--grupo" data-corrida="' + esc(a.id) + '" aria-expanded="' + abierto + '">' +
                ico(D[ICONO_AVISO[a.tipo]] || D.campana, 1.8) + "<div><b>" + esc(a.titulo) + "</b>" +
                "<small>" + esc(hace(a.creada)) + " · " + (abierto ? "ocultar" : "ver cada una") + "</small></div></button>" +
                (abierto ? '<div class="fc-act-partes">' + (a.partes || []).map(function (x) {
                    return itemAviso(Object.assign({ tipo: a.tipo }, x), "fc-act-item fc-act-item--parte" + (x.leida ? "" : " fc-act-item--nuevo"));
                }).join("") + "</div>" : "") + "</div>");
        });
        cuerpo.innerHTML = h.join("");
    }
    function volverAvisos() {
        actividad.vista = "inicio"; actividad.grupo = null; actividad.detalle = null;
        pintarActividad();
        sondearActividad();
    }

    /* Abrir la campana; Fiscontable.abrirAvisos({rfc, grupo}) la abre en una empresa o en un círculo (Inicio, la ficha) */
    function abrirActividad(opciones) {
        var velo = document.getElementById("fc-act-velo"), panel = document.getElementById("fc-act-panel");
        var o = opciones && !(opciones instanceof Event) ? opciones : {};
        var rfcPedido = o.rfc && esRfc(String(o.rfc).toUpperCase()) ? String(o.rfc).toUpperCase() : "";
        if (rfcPedido && !actividad.datos && !o._esperado) {          // todavía no se sabe si hay ficha: se pregunta una vez
            sondearActividad().then(function () { abrirActividad(Object.assign({}, o, { _esperado: true })); });
            return;
        }
        if (rfcPedido && tieneFicha()) { irAvisosEmpresa(rfcPedido); return; }
        actividad.vista = "inicio"; actividad.grupo = null; actividad.detalle = null; actividad.todos = false; actividad.eligiendo = false;
        actividad.atendiendo = false; actividad.desplegoAtender = false; actividad.elegidos = {}; actividad.desplegados = {};
        if (rfcPedido) { actividad.modo = rfcPedido; actividad.version++; if (actividad.datos) { actividad.datos.modo = rfcPedido; actividad.datos.empresa = { rfc: rfcPedido, alias: aliasDe(rfcPedido) }; } }
        velo.hidden = false; panel.hidden = false;
        requestAnimationFrame(function () { velo.classList.add("abierto"); panel.classList.add("abierto"); });
        document.body.classList.add("fc-sin-scroll");
        actividad.abierta = true;
        if (o.grupo) cargarGrupo(o.grupo); else pintarActividad();
        sondearActividad();
        document.getElementById("fc-act-cerrar").focus();
    }
    function cerrarActividad() {
        var velo = document.getElementById("fc-act-velo"), panel = document.getElementById("fc-act-panel");
        velo.classList.remove("abierto"); panel.classList.remove("abierto");
        document.body.classList.remove("fc-sin-scroll");
        actividad.abierta = false;
        setTimeout(function () { if (!actividad.abierta) { velo.hidden = true; panel.hidden = true; } }, 260);
        var b = document.getElementById("fc-btn-actividad"); if (b) b.focus();
        // «Una empresa…» es para mirar: al cerrar, el número rojo vuelve a contar el alcance de siempre
        if (esRfc(actividad.modo)) { actividad.modo = null; actividad.version++; sondearActividad(); }
    }
    // Lo marca en la pantalla al momento (el número baja ya) y luego en el servidor; si el servidor falla, lo dice.
    async function cambiarActividad(ruta, cuerpo, local, mensajeError) {
        actividad.version++;
        if (actividad.datos) { local(actividad.datos); pintarContadorActividad(); if (actividad.abierta) pintarActividad(); }
        try {
            var r = await fetch(API + ruta, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
                body: JSON.stringify(cuerpo || {}), keepalive: true });
            if (!r.ok) throw new Error(await window.Fiscontable.leerError(r));
            avisarOtrasPestanas(LLAVE_ACT_CAMBIO);
        } catch (e) { aviso(e.message || mensajeError); }
        actividad.version++;
        sondearActividad();
        if (actividad.vista === "grupo") cargarGrupo(actividad.grupo, true);
    }
    // «Marcar leídos»: lo que se ve con este alcance (en un círculo, solo lo de ese círculo). Lo urgente que es un estado (una
    // notificación sin abrir) sigue en «Requiere atención» hasta que se resuelva.
    function marcarActividadLeida() {
        var grupo = actividad.vista === "grupo" ? actividad.grupo : null;
        cambiarActividad("/api/actividad/leidas-alcance", { modo: modoActual(), grupo: grupo }, function (d) {
            // lo urgente sin leer NO se marca con el botón (el servidor tampoco lo marca): sale al abrirlo o al resolverse
            var urgentesDe = {};
            (d.urgentes || []).forEach(function (x) { if (x.aviso_id) urgentesDe[x.grupo] = (urgentesDe[x.grupo] || 0) + 1; });
            (d.grupos || []).forEach(function (g) { if (!grupo || g.clave === grupo) g.sin_leer = Math.min(g.sin_leer || 0, urgentesDe[g.clave] || 0); });
            if (!grupo) d.por_marcar = 0;
            var det = actividad.detalle;
            if (det && det.avisos) det.avisos.forEach(function (a) { if (a.fijo) return; a.leida = 1; (a.partes || []).forEach(function (x) { x.leida = 1; }); });
            if (det && det.rondas) det.rondas.forEach(function (x) { x.leida = true; });
        }, "No se pudieron marcar como leídos.");
    }
    /* «Ya lo atendí» (25-nov-2026, el dueño, avi-2): lo quita de «Requiere atención» para todo el despacho y queda en la bitácora
       con quién y cuándo. Solo marca (no cancela, no reenvía, no aprueba): sin PIN, salvo el CFDI cancelado de un mes cerrado o
       declarado, que pide tu PIN (como cerrar o abrir un mes). El servidor revisa que la empresa sea tuya. */
    // Fiscontable.atenderAviso(id, {pin, titulo, boton}) → la respuesta del servidor, o null si se canceló (también la ficha).
    // 26-nov-2026: id puede ser la clave de un proveedor o cliente en listas del SAT («listas:EMPRESA:RFC») y, desde el 2-dic-2026,
    // la de los XML que el SAT no encuentra («noencontrado:EMPRESA:huella»)
    var CLAVE_AT = /^[a-z]+:/;
    async function atenderAvisoId(id, o) {
        return atenderAvisosIds([id], { pin: (o || {}).pin, titulos: [(o || {}).titulo] });
    }
    /* 25-nov-2026 (el dueño, av3): «Ya los atendí (N)» y «Atender todos (N)»: varios en una sola petición (el servidor revisa
       cada uno con las reglas de «Ya lo atendí» y es todo o nada) y UN solo PIN para todo el grupo si alguno lo pide.
       Fiscontable.atenderAvisos(ids, {pin, titulos, confirmar}) → la respuesta del servidor, o null si se canceló (también la ficha).
       confirmar: «Atender todos» pregunta antes (sin PIN); con PIN, la ventana del PIN ya lo dice. */
    async function atenderAvisosIds(ids, o) {
        o = o || {};
        // 26-nov-2026: los números son avisos de la campana; «listas:…», proveedores o clientes en listas del SAT; 2-dic-2026
        // (pase 48): «noencontrado:…», los XML que el SAT no encuentra (CLAVE_AT: cualquier «prefijo:» es la clave de un estado vivo)
        var claves = (ids || []).filter(function (i) { return CLAVE_AT.test(String(i)); }).map(String);
        ids = (ids || []).filter(function (i) { return !CLAVE_AT.test(String(i)); }).map(Number).filter(Boolean);
        var total = ids.length + claves.length;
        if (!total) return null;
        async function hacer(conf) {
            var cuerpo = ids.length === 1 && !claves.length ? { aviso_id: ids[0] } : { aviso_ids: ids };
            if (claves.length) cuerpo.claves = claves;
            cuerpo.confirmacion = conf || null;
            var r = await fetch(API + "/api/actividad/atendido", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
                body: JSON.stringify(cuerpo) });
            if (!r.ok) throw new Error(await window.Fiscontable.leerError(r));
            return r.json();
        }
        var titulos = (o.titulos || []).filter(Boolean);
        var lista = total > 1 ? "<ul class=\"fc-av-lista-atender\">" + titulos.slice(0, 6).map(function (t) { return "<li>" + esc(t) + "</li>"; }).join("") +
            (titulos.length > 6 ? "<li>y " + (titulos.length - 6) + " más</li>" : "") + "</ul>" : "<p><b>" + esc(titulos[0] || "Este aviso") + "</b></p>";
        if (!o.pin) {
            if (o.confirmar && !(await confirmar({ titulo: "¿Dar por atendidos los " + total + "?", si: "Ya los atendí",
                texto: "Se quitan de «Requiere atención» para todo el despacho y queda en la bitácora que los atendiste tú." }))) return null;
            return hacer();
        }
        var respuesta = null;
        var varios = total > 1;
        var hecho = await confirmarIdentidad("atender_aviso", async function (c) { respuesta = await hacer(c); }, {
            titulo: varios ? "Ya los atendí (" + total + ")" : "Ya lo atendí",
            resumen: lista + "<p>" + (varios ? "Hay alguno de un mes cerrado o declarado: un solo PIN para todos. Se quitan" : "Es de un mes cerrado o declarado. Se quita") +
                " de «Requiere atención» para todo el despacho y queda en la bitácora que " + (varios ? "los" : "lo") + " atendiste tú.</p>",
            boton: varios ? "Ya los atendí" : "Ya lo atendí" });
        return hecho ? respuesta || { ok: true } : null;
    }
    function quitarAtendidos(ids) {
        var d = actividad.datos;
        ids = ids.map(String);
        ids.forEach(function (i) { delete actividad.elegidos[i]; });
        if (!d) return;
        var antes = (d.urgentes || []).length;
        d.urgentes = (d.urgentes || []).filter(function (u) { return ids.indexOf(llaveAt(u)) < 0; });
        d.franja = (d.franja || []).filter(function (u) {
            if (!u.partes) return ids.indexOf(llaveAt(u)) < 0;
            // (2-dic-2026, pase 48 C2) un renglón desplegado: se quitan sus empresas atendidas (el sondeo lo vuelve a juntar o no)
            u.partes = u.partes.filter(function (y) { return ids.indexOf(llaveAt(y)) < 0; });
            // (revisión) cuántas EMPRESAS quedan: una empresa puede traer dos avisos («IVA de un mes cerrado cambió» de dos meses)
            var emp = {}; u.partes.forEach(function (y) { emp[y.rfc || llaveAt(y)] = 1; });
            u.n = u.partes.length; var ne = Object.keys(emp).length; u.quien = ne + (ne === 1 ? " empresa" : " empresas");
            u.titulo = String(u.titulo || "").replace(/ · \d+ empresas?$/, " · " + u.quien);
            return u.n > 0;
        });
        d.rojo = Math.max(0, (d.rojo || 0) - (antes - d.urgentes.length));
    }
    // «Ya los atendí (n)»: los elegidos en el modo de selección («Atender…»). Un solo PIN si alguno es de un mes cerrado o declarado.
    // (2-dic-2026, pase 48 C2) cuales: los renglones a atender (el «Ya lo atendí» de una empresa de un renglón desplegado)
    async function atenderVarios(b, cuales) {
        var d = actividad.datos;
        cuales = cuales || atendiblesDe(d ? (d.franja || d.urgentes || []) : []).filter(function (x) { return actividad.elegidos[llaveAt(x)]; });
        if (!cuales.length) return;
        var ids = cuales.map(llaveAt);
        var respuesta = null;
        actividad.version++;
        b.disabled = true; b.classList.add("ui-btn--cargando");
        try {
            respuesta = await atenderAvisosIds(ids, { pin: cuales.some(function (x) { return x.atender.pin; }),
                titulos: cuales.map(function (x) { return x.titulo; }) });
        } catch (err) {
            // (todo o nada) uno ya no estaba o no es tuyo: no se marcó ninguno; se vuelve a leer la campana
            aviso(err.message || "No se pudo. Intenta de nuevo."); respuesta = null;
            actividad.elegidos = {};
            actividad.version++;
            sondearActividad();
        }
        if (!respuesta) { b.disabled = false; b.classList.remove("ui-btn--cargando"); actividad.version++; if (actividad.abierta) pintarActividad(); return; }
        quitarAtendidos(respuesta.atendidos || respuesta.claves ? (respuesta.atendidos || []).concat(respuesta.claves || []) : ids);
        actividad.atendiendo = false; actividad.elegidos = {};
        if (actividad.desplegoAtender) actividad.todos = false;
        actividad.desplegoAtender = false;
        pintarContadorActividad();
        if (actividad.abierta) pintarActividad();
        listo(ids.length === 1 ? "Atendido: ya no sale en «Requiere atención»." : "Atendidos: ya no salen en «Requiere atención».",
              document.querySelector(".fc-av-urgente") || document.getElementById("fc-act-cuerpo"));
        avisarOtrasPestanas(LLAVE_ACT_CAMBIO);
        actividad.version++;
        sondearActividad();
    }
    function limpiarActividad() {
        cambiarActividad("/api/actividad/limpiar", {}, function (d) {
            d.leidas = 0;
            var det = actividad.detalle;
            if (det && det.avisos) det.avisos = det.avisos.filter(function (a) { return !a.leida || (a.acciones && a.acciones.length); });
        }, "No se pudo limpiar la lista.");
    }
    function marcarIds(ids) {
        cambiarActividad("/api/actividad/leidas", { ids: ids }, function (d) {
            var det = actividad.detalle;
            if (det && det.avisos) det.avisos.forEach(function (a) {
                (a.partes || []).forEach(function (x) { if (ids.indexOf(x.id) >= 0) x.leida = 1; });
                if ((a.ids || [a.id]).every(function (i) { return ids.indexOf(i) >= 0; })) a.leida = 1;
            });
            if (det && det.rondas) det.rondas.forEach(function (x) { if (x.ids.some(function (i) { return ids.indexOf(i) >= 0; })) x.leida = true; });
            // 25-nov-2026 (el dueño, avi-2): abrirlo no es atenderlo; lo urgente que es un hecho se queda en «Requiere atención»
            // (se quita al resolverse o con «Ya lo atendí»)
        }, "No se pudo marcar como leído.");
    }
    // Abrir un aviso (o una empresa de una corrida, o una ronda) lo da por leído; abrir una corrida la despliega
    function clicActividad(e) {
        var accion = e.target.closest("[data-act-accion]");
        if (accion) { e.preventDefault(); e.stopPropagation(); if (!accion.disabled) accionAviso(accion); return; }
        // 26-nov-2026 (el dueño, tercera vuelta): «Atender…» entra al modo de selección; ahí, casillas, «Ya los atendí (n)»,
        // «Todos» y «Cancelar» (antes: un botón y una casilla en cada renglón)
        var modoAt = e.target.closest("[data-av-atendiendo]");
        if (modoAt) { e.preventDefault(); e.stopPropagation(); modoAtender(modoAt.dataset.avAtendiendo === "1"); return; }
        var elegir = e.target.closest("[data-av-elegir]");
        if (elegir) {
            e.stopPropagation();
            if (elegir.checked) actividad.elegidos[elegir.dataset.avElegir] = true; else delete actividad.elegidos[elegir.dataset.avElegir];
            pintarActividad();                                         // (la lista se queda donde iba: pintarActividad)
            var otra = document.querySelector('[data-av-elegir="' + CSS.escape(elegir.dataset.avElegir) + '"]'); if (otra) otra.focus({ preventScroll: true });
            return;
        }
        if (e.target.closest(".fc-av-urg--elegir")) { e.stopPropagation(); return; }      // el clic en el renglón marca su casilla (el navegador lo repite en ella)
        if (e.target.closest("[data-av-elegir-todos]")) {
            var dd = actividad.datos, todosAt = atendiblesDe(dd ? (dd.franja || dd.urgentes || []) : []);
            var yaTodos = todosAt.every(function (x) { return actividad.elegidos[llaveAt(x)]; });
            actividad.elegidos = {};
            if (!yaTodos) todosAt.forEach(function (x) { actividad.elegidos[llaveAt(x)] = true; });
            pintarActividad();
            return;
        }
        var varios = e.target.closest("[data-av-atender-varios]");
        if (varios) { e.preventDefault(); e.stopPropagation(); if (!varios.disabled) atenderVarios(varios); return; }
        // 2-dic-2026 (pase 48 C2): un renglón juntado se despliega; adentro, cada empresa con su «Ya lo atendí»
        var desplegar = e.target.closest("[data-av-desplegar]");
        if (desplegar) {
            e.preventDefault(); e.stopPropagation();
            var cl = desplegar.dataset.avDesplegar;
            if (actividad.desplegados[cl]) delete actividad.desplegados[cl]; else actividad.desplegados[cl] = true;
            pintarActividad();
            var mismo = document.querySelector('[data-av-desplegar="' + CSS.escape(cl) + '"]'); if (mismo) mismo.focus({ preventScroll: true });
            return;
        }
        var uno = e.target.closest("[data-av-atender-uno]");
        if (uno) {
            e.preventDefault(); e.stopPropagation();
            var dd1 = actividad.datos, cual = atendiblesDe(dd1 ? (dd1.franja || dd1.urgentes || []) : []).filter(function (x) { return llaveAt(x) === uno.dataset.avAtenderUno; });
            if (cual.length && !uno.disabled) atenderVarios(uno, cual);
            return;
        }
        var grupo = e.target.closest("[data-av-grupo]");
        if (grupo) { cargarGrupo(grupo.dataset.avGrupo); return; }
        if (e.target.closest("[data-av-volver]")) { volverAvisos(); return; }
        if (e.target.closest("[data-av-todos]")) { actividad.todos = !actividad.todos; pintarActividad(); return; }
        var corrida = e.target.closest("[data-corrida]");
        if (corrida) {
            var id = corrida.dataset.corrida;
            actividad.abiertos[id] = !actividad.abiertos[id];
            pintarActividad();
            return;
        }
        var item = e.target.closest("[data-ids]");
        if (!item) return;
        var nuevo = item.classList.contains("fc-act-item--nuevo") || item.classList.contains("fc-av-ronda--nueva") || item.classList.contains("fc-av-urg");
        if (!nuevo) return;
        var ids = String(item.dataset.ids).split(",").map(Number).filter(Boolean);
        if (ids.length) marcarIds(ids);
    }

    var panelAbierto = false;
    var temporizador = null;
    var ultimaLista = [];
    var ultimoEstado = new Map();
    var primerSondeo = true;

    /* --- Qué procesos ya viste ---------------------------------------
       El contador tiene dos significados distintos y antes los mezclaba:
       lo que está corriendo (se limpia solo al terminar) y lo que acabó
       y todavía no has visto (eso sí hay que darlo por visto).
       19-nov-2026 (el dueño: «se quita y al ratito va de nuevo», «un montón de no vistos»): «visto» se guarda en el servidor por
       persona (p.visto, /api/procesos/vistos), así vale en otra pestaña, otra computadora o el celular. Antes era solo
       una marca en este navegador, con tope de 600: lo visto hace semanas (un lote) volvía a contar cuando las descargas
       de cada noche llenaban la lista. Lo del navegador queda de respaldo (y para pasar al servidor lo que ya viste aquí). */

    var LLAVE_VISTOS = "fc:procesos-vistos";
    var MAX_VISTOS_LOCAL = 2000;

    function leerVistos() {
        try {
            return new Set(JSON.parse(localStorage.getItem(LLAVE_VISTOS) || "[]"));
        } catch (e) {
            return new Set();
        }
    }

    function guardarVistos(conjunto) {
        try {
            localStorage.setItem(LLAVE_VISTOS, JSON.stringify(Array.from(conjunto)));
        } catch (e) { /* si el navegador no deja guardar, el contador sigue funcionando */ }
    }

    var vistos = leerVistos();
    var yaEnServidor = new Set();          // lo que ya se mandó al servidor desde esta página

    function estaVisto(p) { return p.visto === true || vistos.has(p.id); }

    // Avisa al servidor (una sola vez por proceso y por página). Si falla, queda la marca del navegador.
    function vistosAlServidor(procesos) {
        var nuevos = procesos.filter(function (p) { return p.estado !== "procesando" && p.clase !== "programada" && !yaEnServidor.has(p.clase + ":" + p.id); });
        if (!nuevos.length) return;
        nuevos.forEach(function (p) { yaEnServidor.add(p.clase + ":" + p.id); });
        fetch(API + "/api/procesos/vistos", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, keepalive: true,
            body: JSON.stringify({ procesos: nuevos.slice(0, 500).map(function (p) { return { clase: p.clase, id: String(p.id) }; }) }) })
            .catch(function () { nuevos.forEach(function (p) { yaEnServidor.delete(p.clase + ":" + p.id); }); });
    }

    /** Da por visto todo lo que ya terminó (bien o mal). Lo que sigue
        corriendo se deja fuera: cuando acabe volverá a contar como nuevo. */
    function marcarComoVistos(procesos) {
        // Se suma lo que otra pestaña ya dio por visto (si no, la última en guardar borraba lo de las demás)
        leerVistos().forEach(function (id) { vistos.add(id); });
        var antes = vistos.size, alServidor = [];
        procesos.forEach(function (p) {
            if (p.estado === "procesando") return;
            if (!p.visto) alServidor.push(p);
            p.visto = true;
            vistos.delete(p.id); vistos.add(p.id);          // al final: lo que sigue a la vista no se cae del tope
        });
        if (vistos.size > MAX_VISTOS_LOCAL) vistos = new Set(Array.from(vistos).slice(-MAX_VISTOS_LOCAL));
        if (vistos.size !== antes || alServidor.length) guardarVistos(vistos);
        vistosAlServidor(alServidor);
    }

    function abrirDescargas() {
        var velo = document.getElementById("fc-velo");
        var panel = document.getElementById("fc-panel");
        velo.hidden = false; panel.hidden = false;
        requestAnimationFrame(function () {
            velo.classList.add("abierto");
            panel.classList.add("abierto");
        });
        document.body.classList.add("fc-sin-scroll");
        panelAbierto = true;
        document.getElementById("fc-panel-cerrar").focus();

        pintarControles();
        if (ultimaLista.length) {
            pintarLista(ultimaLista);
            marcarComoVistos(ultimaLista);
            refrescarContador(ultimaLista);
        }
        // 25-nov-2026: las rondas de «Automáticas» y el alcance (la lista de empresas del selector) se piden al abrir
        pedirAutomaticas(false).then(function () { if (panelAbierto) { pintarControles(); pintarLista(ultimaLista); } });
        sondear();
    }

    function cerrarDescargas() {
        var velo = document.getElementById("fc-velo");
        var panel = document.getElementById("fc-panel");
        velo.classList.remove("abierto");
        panel.classList.remove("abierto");
        document.body.classList.remove("fc-sin-scroll");
        panelAbierto = false;
        setTimeout(function () {
            if (panelAbierto) return;
            velo.hidden = true; panel.hidden = true;
        }, 260);
        var boton = document.getElementById("fc-btn-descargas");
        if (boton) boton.focus();
    }

    function fecha(iso) {
        if (!iso) return "";
        var f = new Date(iso + "Z");
        if (isNaN(f)) return "";
        var hoy = new Date();
        var hora = f.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" });
        if (f.toDateString() === hoy.toDateString()) return "Hoy " + hora;
        var ayer = new Date(hoy); ayer.setDate(hoy.getDate() - 1);
        if (f.toDateString() === ayer.toDateString()) return "Ayer " + hora;
        return f.toLocaleDateString("es-MX", { day: "numeric", month: "short" });
    }

    // El nombre de cada documento lo manda el servidor (p.nombre, core/trabajos.py). Esto es solo el respaldo por si
    // llega uno sin nombre: su clave «en limpio», nunca «isn_presentar».
    function nombreProceso(p) {
        if (p.nombre) return p.nombre;
        var t = String(p.tipo || "Documento").replace(/_/g, " ").replace(/\+/g, " y ").trim();
        return t.charAt(0).toUpperCase() + t.slice(1);
    }
    function empresaProceso(p) {
        if (p.empresa) return p.empresa;
        if (p.clase === "lote") return p.total === 1 ? "1 empresa" : (p.total || "Varias") + " empresas";
        return !p.titulo || p.titulo === "VARIOS" ? "Varias empresas" : p.titulo;
    }
    function tituloProceso(p) { return nombreProceso(p) + " — " + empresaProceso(p); }
    function horaCorta(iso) {
        if (!iso) return "";
        var f = new Date(iso + "Z"); if (isNaN(f)) return "";
        var hoy = new Date(), ayer = new Date(hoy); ayer.setDate(hoy.getDate() - 1);
        var hora = f.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" });
        if (f.toDateString() === hoy.toDateString() || f.toDateString() === ayer.toDateString()) return hora;
        return f.toLocaleDateString("es-MX", { day: "numeric", month: "short" }).replace(".", "");
    }
    // ¿De qué día es? Para agrupar el panel: hoy, ayer o antes
    function diaDe(iso) {
        var f = new Date((iso || "") + "Z"); if (isNaN(f)) return "antes";
        var hoy = new Date(), ayer = new Date(hoy); ayer.setDate(hoy.getDate() - 1);
        return f.toDateString() === hoy.toDateString() ? "hoy" : f.toDateString() === ayer.toDateString() ? "ayer" : "antes";
    }

    var ICONO_ESTADO = {
        listo: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
        alerta: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8v5m0 3.5v.01"/></svg>',
        fila: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 7v5l3 2"/><circle cx="12" cy="12" r="8"/></svg>'
    };
    // 25-nov-2026 (el dueño): lo que espera su turno dice «En fila» (nunca «En cola», también lo guardado de antes) y lleva el
    // color de «esperando» (ámbar), igual en Mis descargas, el panel de la barra, la campana y cada módulo
    var EN_FILA = /^En (fila|cola)\b/;
    function esEnFila(p) { return !!p && EN_FILA.test(String(p.progreso || "")); }
    function botonFila(accion, icono, etiqueta, datos, clase) {
        return '<button type="button" class="fc-fila__btn' + (clase ? " " + clase : "") + '" data-accion="' + accion + '" ' + datos +
            ' title="' + esc(etiqueta) + '" aria-label="' + esc(etiqueta) + '">' + ico(D[icono]) + "</button>";
    }

    /* Una descarga en un renglón: estado · empresa · qué es (etiqueta chica + detalle) y hora · acciones con ícono.
       La usan el panel de la barra y la página Mis descargas (Fiscontable.descargas.tarjeta).
       25-nov-2026 (el dueño: los títulos repetían «Descarga de XML» y la empresa quedaba abajo, chica y cortada): el título
       es la empresa (o «Varias empresas»), se parte en renglones y nunca se corta a media palabra en el celular; qué es va
       en una etiqueta chica (XML, Excel, PDF, ZIP…) con su detalle («Emitidos · 10–31 oct»). enBloque: dentro del bloque de
       una empresa, el título ya lo dice el bloque: el renglón empieza por qué es. */
    function queEs(p) {
        if (p.que_es) return p.que_es;
        var ext = String(p.nombre_descarga || "").toLowerCase().split(".").pop();
        return { zip: "ZIP", pdf: "PDF", xlsx: "Excel", xls: "Excel", xml: "XML" }[ext] || (p.clase === "lote" ? "ZIP" : "Archivo");
    }
    function etiquetaQue(p) {
        var que = p.clase === "lote" ? nombreProceso(p) : (p.detalle || nombreProceso(p));
        return '<span class="fc-etq">' + esc(queEs(p)) + "</span>" + esc(que);
    }
    function tarjeta(p, opciones) {
        opciones = opciones || {};
        var id = 'data-clase="' + esc(p.clase) + '" data-id="' + esc(p.id) + '"';
        var nuevo = p.estado !== "procesando" && !estaVisto(p) ? '<span class="fc-punto" title="Nuevo desde la última vez"></span>' : "";
        var enBloque = !!opciones.enBloque;
        var nombre = enBloque ? etiquetaQue(p) : esc(empresaProceso(p)), detalle = [enBloque ? "" : etiquetaQue(p)], estado, acciones = "", abajo = "", clase = "";
        var enPc = p.en_pc && p.en_pc.rutas && p.en_pc.rutas.length;

        if (p.estado === "procesando" && esEnFila(p)) {
            estado = '<span class="fc-fila__estado fc-fila__estado--fila" title="En fila">' + ICONO_ESTADO.fila + "</span>";
            detalle.push(esc(window.Fiscontable.enFila(p.progreso)));
            acciones = botonFila("detener", "cerrar", "Detener", id);
        } else if (p.estado === "procesando") {
            estado = '<span class="fc-fila__estado fc-fila__estado--corre" title="En preparación"></span>';
            if (p.clase === "lote" && p.total > 0) {
                detalle.push(p.procesados + " de " + p.total + (p.rfc_actual ? " · " + esc(p.rfc_actual) : ""));
                abajo = '<div class="fc-fila__avance"><i style="width:' + Math.round((p.procesados / p.total) * 100) + '%"></i></div>';
            } else detalle.push(p.progreso ? esc(p.progreso) : "Preparando…");
            acciones = botonFila("detener", "cerrar", "Detener", id);
        } else if (p.estado === "completado") {
            var incompleta = false;
            detalle.push(esc(horaCorta(p.creado_en)));          // la hora va antes: si el renglón se corta, que no sea ella
            if (p.clase === "lote") {
                detalle.push(p.exitosos + " de " + p.total + " obtenidos");
                incompleta = (p.exitosos || 0) < (p.total || 0);
            }
            if (p.resumen) {         // madrugada: "1 listo, 2 fallaron"
                var noche = p.resumen.replace(/^[^:]*:\s*/, "").replace(/\.$/, "");
                incompleta = incompleta || /revisar|fall|no alcanz|cancelad/i.test(noche);
                detalle.push(esc(noche));
            }
            if (enPc) detalle.push('<span class="fc-fila__pc">en tu PC</span>');
            estado = '<span class="fc-fila__estado fc-fila__estado--' + (incompleta ? "alerta" : "listo") + '">' + ICONO_ESTADO[incompleta ? "alerta" : "listo"] + "</span>";
            clase = incompleta ? " fc-fila--alerta" : "";
            acciones = (enPc ? botonFila("mostrar-pc", "carpeta", "Abrir carpeta", 'data-id="' + esc(p.id) + '"') : "") +
                botonFila("descargar", "descarga", "Descargar", 'data-url="' + esc(p.url_descarga) + '" data-nombre="' + esc(p.nombre_descarga || "documento") + '"', "fc-fila__btn--principal") +
                botonFila("quitar", "cerrar", "Quitar de la lista", id);
        } else {
            // No se completó. Lote que se cortó: bajar lo que sí salió y reanudar los que faltan, sin ir a Mis descargas
            estado = '<span class="fc-fila__estado fc-fila__estado--alerta">' + ICONO_ESTADO.alerta + "</span>";
            clase = " fc-fila--alerta";
            detalle.push(esc(horaCorta(p.creado_en)));
            var faltan = Math.max((p.total || 0) - (p.exitosos || 0), 0), extras = [];
            if (p.clase === "lote" && p.parcial) extras.push('<button type="button" class="fc-btn fc-btn--principal" data-accion="descargar" data-url="' + esc(p.url_descarga) +
                '" data-nombre="' + esc(p.nombre_descarga || "Lote_parcial.zip") + '">Bajar lo que salió (' + (p.exitosos || 0) + ")</button>");
            if (p.clase === "lote" && p.se_puede_reanudar) extras.push('<button type="button" class="fc-btn" data-accion="reanudar" data-id="' + esc(p.id) + '">Reanudar' + (faltan ? " los " + faltan : "") + "</button>");
            // Reintentar solo si el problema fue del SAT; si fue la e.firma, hay que corregirla primero
            else if (p.clase === "lote" && (p.reintentables || 0) > 0) extras.push('<button type="button" class="fc-btn" data-accion="reintentar" data-id="' + esc(p.id) + '">Reintentar los ' + p.reintentables + "</button>");
            if (p.clase === "lote" && p.fallidos && p.fallidos.length) extras.push('<button type="button" class="fc-enlace-chico" data-accion="motivos" data-id="' + esc(p.id) + '">Sin resultado para ' + p.fallidos.length + " — ver por qué</button>");
            abajo = '<div class="fc-fila__nota">' + esc(p.mensaje_error || "No se pudo completar.") +
                (p.clase === "lote" && p.total ? " " + (p.exitosos || 0) + " de " + p.total + " listos" + (p.reutilizados ? " · " + p.reutilizados + " ya los tenías" : "") + "." : "") +
                (p.clase === "lote" && p.estado === "interrumpido" && !p.se_puede_reanudar ? " Ya no se puede reanudar (pasaron más de 72 h): vuelve a subir el lote; lo que ya salió se aprovecha." : "") + "</div>" +
                (extras.length ? '<div class="fc-fila__extras">' + extras.join("") + "</div>" : "");
            acciones = botonFila("quitar", "cerrar", "Quitar de la lista", id);
        }
        return '<div class="fc-fila' + clase + '" data-fila="' + esc(p.id) + '">' + estado +
            '<div class="fc-fila__texto"><div class="fc-fila__nombre fc-fila__nombre--envuelve">' + nuevo + nombre + "</div>" +
            '<div class="fc-fila__detalle fc-fila__detalle--envuelve">' + detalle.filter(Boolean).join(" · ") + "</div></div>" +
            '<div class="fc-fila__acciones">' + acciones + "</div>" + abajo + "</div>";
    }

    /* Un envío de varias empresas deja en «Mis descargas» el paquete entero y uno por empresa (mismo `grupo`). En el
       panel de la barra, quien tiene el entero no ve además los sueltos; quien solo recibe los suyos, los ve. */
    function tieneEntero(p, todos) {
        return !!p.grupo && (todos || []).some(function (q) { return q.tipo === "envio" && q.grupo === p.grupo; });
    }
    function sinPartes(procesos) {
        return (procesos || []).filter(function (p) { return !(p.tipo === "envio_parte" && (p.parte_de_todo || tieneEntero(p, procesos))); });
    }
    function esperaMadrugada(p) { return p.clase === "programada" && p.estado === "procesando"; }
    function sinProgramadas(procesos) { return (procesos || []).filter(function (p) { return !esperaMadrugada(p); }); }
    function notaProgramadas(procesos) {
        var n = (procesos || []).filter(esperaMadrugada).length;
        return n ? '<a class="fc-nota-prog" href="/configuracion/?seccion=automatico&sub=programado">🌙 ' + n + (n === 1 ? " proceso programado" : " procesos programados") + " · se ven en Lo automático</a>" : "";
    }

    /* --------------------------------------------- Mis descargas en dos pestañas (25-nov-2026, el dueño)
       El cajón decía «HOY 78»: lo automático de la madrugada salía renglón por renglón. Ahora, arriba del cajón (sin botones
       nuevos en la barra), un control segmentado «Mis pedidos · Automáticas» y el alcance «Mis asignadas · Todas · Una
       empresa…» (REGLAS_AVISOS.md). «Mis pedidos» = solo lo que una persona pidió a mano (de fábrica); «Automáticas» = una
       tarjeta por ronda (noche) con lo de cada empresa junto, y lo automático que deja archivo (el paquete de documentos de la
       noche, los envíos programados). El servidor dice en qué pestaña va cada cosa (p.pestana, core/mis_descargas.py). */
    var LLAVE_PESTANA = "fc-descargas-pestana";
    function leerLocal(k) { try { return localStorage.getItem(k) || ""; } catch (e) { return ""; } }
    function guardarLocal(k, v) { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch (e) { /* sin almacenamiento */ } }
    var dsc = { pestana: leerLocal(LLAVE_PESTANA) === "automaticas" ? "automaticas" : "pedidos", llave: null, alcance: "", auto: null, autoDe: null,
                autoEn: 0, pidiendo: null, bloques: {}, rondas: {} };
    var cacheHtml = new WeakMap();          // lo último que se pintó en cada lugar (el cajón, la página)

    // El alcance elegido se recuerda en este navegador y por espacio (Mi espacio y el despacho tienen empresas distintas)
    function llaveAlcance() { var e = perfilActual && perfilActual.espacio; return "fc-descargas-alcance:" + ((e && e.tipo) || "cuenta"); }
    function alcanceActual() {
        var k = llaveAlcance();
        if (dsc.llave !== k) { dsc.llave = k; dsc.alcance = leerLocal(k); }
        return dsc.alcance || "";
    }
    function ponerAlcance(valor) { alcanceActual(); dsc.alcance = valor || ""; guardarLocal(dsc.llave, dsc.alcance); dsc.auto = null; }
    function ponerPestana(p) { dsc.pestana = p === "automaticas" ? "automaticas" : "pedidos"; guardarLocal(LLAVE_PESTANA, dsc.pestana); }
    function urlProcesos(extra) {
        var a = alcanceActual(), q = [];
        if (a) q.push("alcance=" + encodeURIComponent(a));
        if (extra) q.push(extra);
        return API + "/api/procesos" + (q.length ? "?" + q.join("&") : "");
    }
    function pedirAutomaticas(forzar) {
        var a = alcanceActual();
        if (!forzar && dsc.auto && dsc.autoDe === a && Date.now() - dsc.autoEn < 60000) return Promise.resolve(dsc.auto);
        if (dsc.pidiendo) return dsc.pidiendo;
        dsc.pidiendo = fetch(API + "/api/procesos/automaticas" + (a ? "?alcance=" + encodeURIComponent(a) : ""), { credentials: "include" })
            .then(function (r) { return r.ok ? r.json() : null; })
            .then(function (d) { if (d) { dsc.auto = d; dsc.autoEn = Date.now(); dsc.autoDe = a; } dsc.pidiendo = null; return dsc.auto; })
            .catch(function () { dsc.pidiendo = null; return dsc.auto; });
        return dsc.pidiendo;
    }
    function dePestana(procesos, pestana) { return (procesos || []).filter(function (p) { return (p.pestana || "pedidos") === pestana; }); }

    // --- los controles de arriba (los mismos en el cajón y en la página Mis descargas)
    function nombreAlcance(a) {
        var modo = a ? a.modo : (alcanceActual() || "todas");
        if (modo === "asignadas") return "Mis asignadas";
        if (modo === "todas" || !modo) return "Todas";
        var e = a && (a.empresas || []).filter(function (x) { return x.rfc === modo; })[0];
        return e ? e.nombre : modo;
    }
    function controlesHtml(pestana) {
        return '<div class="ctx-segmento" role="group" aria-label="Qué ver">' +
            '<button type="button" data-dsc-pestana="pedidos" aria-pressed="' + (pestana === "pedidos") + '">Mis pedidos</button>' +
            '<button type="button" data-dsc-pestana="automaticas" aria-pressed="' + (pestana === "automaticas") + '">Automáticas</button></div>' +
            '<div class="fc-alcance"><button type="button" class="fc-alcance__boton" data-dsc-alcance-abrir aria-haspopup="true" aria-expanded="false" ' +
            'title="De qué empresas"><span>' + esc(nombreAlcance(dsc.auto && dsc.auto.alcance)) + '</span><i class="fc-plegar">' + ico(D.abajo) + "</i></button>" +
            '<div class="fc-alcance__menu" hidden></div></div>';
    }
    function menuAlcanceHtml(a) {
        var modo = a.modo;
        function op(valor, titulo, sub) {
            return '<button type="button" class="fc-alcance__op" data-dsc-alcance="' + esc(valor) + '" aria-pressed="' + (modo === valor) + '"><b>' + esc(titulo) + "</b>" +
                (sub ? "<small>" + esc(sub) + "</small>" : "") + "</button>";
        }
        var h = (a.con_asignadas ? op("asignadas", "Mis asignadas", "Las empresas que tienes asignadas") : "") +
            op("todas", "Todas", a.con_asignadas ? "Todas las que puedes ver" : "Todas tus empresas");
        if ((a.empresas || []).length) {
            h += '<div class="fc-alcance__sep">Una empresa</div>' +
                '<input type="search" class="ui-input" data-dsc-alcance-buscar placeholder="Buscar empresa o RFC…" aria-label="Buscar empresa">' +
                '<div class="fc-alcance__lista">' + a.empresas.map(function (e) {
                    return '<button type="button" class="fc-alcance__op" data-dsc-alcance="' + esc(e.rfc) + '" data-buscar="' + esc(sinAcentos(e.nombre + " " + e.rfc)) +
                        '" aria-pressed="' + (modo === e.rfc) + '"><b>' + esc(e.nombre) + "</b><small>" + esc(e.rfc) + "</small></button>";
                }).join("") + '<p class="fc-alcance__nada" hidden>Ninguna empresa coincide.</p></div>';
        }
        return h;
    }
    // (26-nov-2026, revisión de fix3) aquí había otra «function sinAcentos», igual a la de arriba (la del buscador, mismo ámbito):
    // dos funciones con el mismo nombre son la misma trampa que pisó los íconos del riel. Se usa la de arriba.
    function cerrarMenusAlcance(menos) {
        document.querySelectorAll(".fc-alcance__menu").forEach(function (m) {
            if (m === menos) return;
            m.hidden = true;
            var b = m.parentNode.querySelector("[data-dsc-alcance-abrir]"); if (b) b.setAttribute("aria-expanded", "false");
        });
    }
    document.addEventListener("click", function (e) { if (!e.target.closest(".fc-alcance")) cerrarMenusAlcance(); });
    /* alCambiar(que): «pestana» o «alcance» (la página o el cajón vuelven a pintar). */
    function atenderControles(contenedor, alCambiar) {
        contenedor.addEventListener("click", async function (e) {
            var b = e.target.closest("[data-dsc-pestana]");
            if (b) { ponerPestana(b.getAttribute("data-dsc-pestana")); contenedor.innerHTML = controlesHtml(dsc.pestana); alCambiar("pestana"); return; }
            var abrir = e.target.closest("[data-dsc-alcance-abrir]");
            if (abrir) {
                var menu = abrir.parentNode.querySelector(".fc-alcance__menu");
                if (!menu.hidden) { cerrarMenusAlcance(); return; }
                cerrarMenusAlcance(menu);
                menu.innerHTML = '<div class="fc-ronda__nada">Cargando…</div>'; menu.hidden = false; abrir.setAttribute("aria-expanded", "true");
                var d = await pedirAutomaticas(false);
                if (d && d.alcance) menu.innerHTML = menuAlcanceHtml(d.alcance);
                fijarAlto(menu.querySelector(".fc-alcance__lista"));          // 9-dic-2026 (pase 51): buscando no se encoge
                var q = menu.querySelector("[data-dsc-alcance-buscar]"); if (q && window.innerWidth > 640) q.focus();
                return;
            }
            var op = e.target.closest("[data-dsc-alcance]");
            if (op) {
                ponerAlcance(op.getAttribute("data-dsc-alcance"));
                cerrarMenusAlcance();
                await pedirAutomaticas(true);
                contenedor.innerHTML = controlesHtml(dsc.pestana);
                alCambiar("alcance");
            }
        });
        contenedor.addEventListener("input", function (e) {
            var q = e.target.closest("[data-dsc-alcance-buscar]"); if (!q) return;
            var t = sinAcentos(q.value.trim()), hay = false;
            q.parentNode.querySelectorAll(".fc-alcance__lista [data-buscar]").forEach(function (x) { x.hidden = !!t && x.dataset.buscar.indexOf(t) === -1; hay = hay || !x.hidden; });
            var nada = q.parentNode.querySelector(".fc-alcance__nada"); if (nada) nada.hidden = hay;
        });
        contenedor.addEventListener("keydown", function (e) {          // Esc cierra el menú del alcance, no el cajón
            if (e.key === "Escape" && contenedor.querySelector(".fc-alcance__menu:not([hidden])")) { cerrarMenusAlcance(); e.stopPropagation(); }
        });
    }

    // --- «Mis pedidos»: varios seguidos de la misma empresa y el mismo día, en un bloque plegable
    function diaLocal(iso) { var f = new Date((iso || "") + "Z"); return isNaN(f) ? "" : f.toDateString(); }
    function claveBloque(p) { return p.clase === "individual" && p.estado !== "procesando" && p.titulo && p.titulo !== "VARIOS" ? p.titulo + "|" + diaLocal(p.creado_en) : null; }
    function filasConBloques(lista) {
        var salida = [], i = 0;
        while (i < lista.length) {
            var k = claveBloque(lista[i]), j = i + 1;
            while (k && j < lista.length && claveBloque(lista[j]) === k) j++;
            if (j - i >= 2) salida.push(bloqueHtml(k, lista.slice(i, j))); else salida.push(tarjeta(lista[i]));
            i = j;
        }
        return salida.join("");
    }
    function bloqueHtml(clave, ps) {
        var abierto = !!dsc.bloques[clave], mal = ps.some(function (p) { return p.estado !== "completado"; });
        var nuevo = ps.some(function (p) { return !estaVisto(p); }) ? '<span class="fc-punto" title="Nuevo desde la última vez"></span>' : "";
        var tipos = ps.map(queEs).filter(function (x, n, a) { return a.indexOf(x) === n; }).join(" · ");
        return '<div class="fc-bloque"><button type="button" class="fc-bloque__cabeza" data-dsc-bloque="' + esc(clave) + '" aria-expanded="' + abierto + '">' +
            '<span class="fc-fila__estado fc-fila__estado--' + (mal ? "alerta" : "listo") + '">' + ICONO_ESTADO[mal ? "alerta" : "listo"] + "</span>" +
            '<span class="fc-bloque__texto"><b>' + nuevo + esc(empresaProceso(ps[0])) + " · " + ps.length + " archivos</b><small>" + esc(tipos) + " · " +
            esc(horaCorta(ps[0].creado_en)) + (mal ? " · alguno no se completó" : "") + "</small></span>" +
            '<i class="fc-plegar">' + ico(D.abajo) + "</i></button>" +
            '<div class="fc-bloque__filas"' + (abierto ? "" : " hidden") + '><div class="fc-filas">' +
            ps.map(function (p) { return tarjeta(p, { enBloque: true }); }).join("") + "</div></div></div>";
    }
    function htmlPedidos(todos) {
        var procesos = sinPartes(dePestana(todos, "pedidos"));
        if (!procesos.length) {
            var hayAuto = dePestana(todos, "automaticas").length || (dsc.auto && (dsc.auto.rondas || []).length);
            return '<div class="fc-vacio">Todavía no has pedido nada.<br>Lo que generes va a aparecer aquí.' +
                (hayAuto ? '<br><button type="button" class="fc-enlace-chico" data-dsc-pestana-ir="automaticas">Lo que Fiscontable hizo solo está en «Automáticas»</button>' : "") + "</div>";
        }
        var hechos = procesos.filter(function (p) { return p.estado !== "procesando"; });
        var grupos = [
            ["En preparación", procesos.filter(function (p) { return p.estado === "procesando"; })],
            ["Hoy", hechos.filter(function (p) { return diaDe(p.creado_en) === "hoy"; })],
            ["Ayer", hechos.filter(function (p) { return diaDe(p.creado_en) === "ayer"; })],
            ["Antes", hechos.filter(function (p) { return diaDe(p.creado_en) === "antes"; })]
        ];
        return grupos.filter(function (g) { return g[1].length; }).map(function (g) {
            return '<div class="fc-grupo"><div class="fc-grupo__titulo">' + g[0] + "<span>" + g[1].length + "</span></div>" +
                '<div class="fc-filas">' + (g[0] === "En preparación" ? g[1].map(function (p) { return tarjeta(p); }).join("") : filasConBloques(g[1])) + "</div></div>";
        }).join("");
    }

    // --- «Automáticas»: una tarjeta por ronda (noche), plegada
    var CHIPS = [["con_archivos", "Con archivos"], ["sin_cambios", "Sin cambios"], ["con_error", "Con error"], ["en_curso", "En curso"]];
    function numero(n) { return Number(n || 0).toLocaleString("es-MX"); }
    function resumenRonda(r) {
        var partes = [esc(numero(r.empresas)) + (r.empresas === 1 ? " empresa" : " empresas")];
        if (r.con_archivos) partes.push(esc(numero(r.con_archivos)) + " con archivos");
        if (r.sin_cambios) partes.push(esc(numero(r.sin_cambios)) + " sin cambios");
        if (r.con_error) partes.push("<i>" + esc(numero(r.con_error)) + " con error</i>");
        if (r.en_curso) partes.push(esc(numero(r.en_curso)) + " en curso");
        return partes.join(" · ");
    }
    function filasRonda(r, st) {
        var t = sinAcentos((st.buscar || "").trim());
        var filas = (r.renglones || []).filter(function (x) {
            return (!st.filtro || x.estado === st.filtro) && (!t || sinAcentos(x.nombre + " " + x.rfc).indexOf(t) !== -1);
        });
        if (!filas.length) return '<div class="fc-ronda__nada">Ninguna empresa con ese filtro.</div>';
        return filas.map(function (x) {
            var partes = (x.partes || []).map(function (p) {
                var v = p.estado === "error" ? "no salió" : p.estado === "en_curso" ? "en curso" : numero(p.n);
                // (revisión, 25-nov-2026: cada parte entera en su renglón; en el celular «Retenciones» quedaba arriba y su «0» solo abajo)
                return '<span class="fc-ronda__parte">' + esc(p.que) + ' <em class="' + (p.estado === "sin_cambios" || (p.estado === "archivos" && !p.n) ? "fc-cero" : "") + '">' + esc(v) + "</em></span>";
            }).join(" · ");
            return '<div class="fc-ronda__fila fc-ronda__fila--' + esc(x.estado) + '"><div class="fc-ronda__empresa"><b>' + esc(x.nombre) + "</b><span>" + partes + "</span>" +
                (x.motivo ? '<span class="fc-ronda__motivo">' + esc(x.motivo) + "</span>" : "") + "</div>" +
                '<a class="ui-btn ui-btn--terciario ui-btn--28" href="' + esc(x.ver_xml || "/herramientas/xml/") + '" data-dsc-ver-xml="' + esc(x.rfc) + '">Ver XML →</a></div>';
        }).join("");
    }
    function rondaHtml(r, docs) {
        var st = dsc.rondas[r.noche] || (dsc.rondas[r.noche] = {});
        var abierta = !!st.abierta;
        var h = '<div class="fc-ronda' + (st.resaltada ? " fc-ronda--resaltada" : "") + '" data-ronda="' + esc(r.noche) + '">' +
            '<button type="button" class="fc-ronda__cabeza" data-dsc-ronda="' + esc(r.noche) + '" aria-expanded="' + abierta + '">' +
            '<span class="fc-ronda__icono">' + ico(D.luna) + '</span><span class="fc-ronda__texto"><b>' + esc(r.titulo + (r.hora ? " · " + r.hora : "")) +
            "</b><small>" + resumenRonda(r) + '</small></span><i class="fc-plegar">' + ico(D.abajo) + "</i></button>";
        (docs || []).forEach(function (p) {
            h += '<div class="fc-ronda__docs" data-fila="' + esc(p.id) + '"><span>' + (estaVisto(p) ? "" : '<span class="fc-punto" title="Nuevo desde la última vez"></span>') +
                '<span class="fc-etq">' + esc(queEs(p)) + "</span>" + esc(String(p.resumen || p.nombre || "Documentos de la noche").replace(/^[^:]*:\s*/, "")) + "</span>" +
                botonFila("descargar", "descarga", "Descargar", 'data-url="' + esc(p.url_descarga) + '" data-nombre="' + esc(p.nombre_descarga || "documentos.zip") + '"', "fc-fila__btn--principal") + "</div>";
        });
        if (abierta) {
            h += '<div class="fc-ronda__cuerpo">' +
                '<input type="search" class="ui-input" data-dsc-ronda-buscar="' + esc(r.noche) + '" value="' + esc(st.buscar || "") + '" placeholder="Buscar empresa o RFC…" aria-label="Buscar empresa">' +
                '<div class="fc-chips" role="group" aria-label="Filtrar">' + CHIPS.filter(function (c) { return c[0] !== "en_curso" || r.en_curso; }).map(function (c) {
                    return '<button type="button" class="fc-chip" data-dsc-chip="' + c[0] + '" data-noche="' + esc(r.noche) + '" aria-pressed="' + (st.filtro === c[0]) + '"' +
                        (r[c[0]] ? "" : " disabled") + ">" + c[1] + " <span>" + esc(numero(r[c[0]])) + "</span></button>";
                }).join("") + "</div>" +
                '<div class="fc-ronda__lista" data-dsc-lista="' + esc(r.noche) + '">' + filasRonda(r, st) + "</div></div>";
        }
        return h + "</div>";
    }
    function htmlAutomaticas(todos, auto) {
        var nota = notaProgramadas(todos);
        var paquetes = sinPartes(dePestana(todos, "automaticas")).filter(function (p) { return !esperaMadrugada(p); });
        if (!auto) return nota + '<div class="fc-vacio">Cargando lo automático…</div>';
        var rondas = auto.rondas || [], deNoche = {}, sueltos = [];
        paquetes.forEach(function (p) {
            if (p.noche && /^programada_/.test(p.tipo || "") && rondas.some(function (r) { return r.noche === p.noche; })) (deNoche[p.noche] = deNoche[p.noche] || []).push(p);
            else sueltos.push(p);
        });
        var hoy = new Date(), ayer = new Date(hoy); ayer.setDate(hoy.getDate() - 1);
        function iso(d) { return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
        function cuando(noche, creado) {
            var dia = noche || (creado ? iso(new Date(creado + "Z")) : "");
            return dia === iso(hoy) ? "Hoy" : dia === iso(ayer) ? "Ayer" : "Antes";
        }
        var grupos = { Hoy: [], Ayer: [], Antes: [] };
        rondas.forEach(function (r) { grupos[cuando(r.noche)].push({ orden: r.noche + "T99", html: rondaHtml(r, deNoche[r.noche]) }); });
        sueltos.forEach(function (p) { grupos[cuando(p.noche, p.creado_en)].push({ orden: (p.noche || "") + "T" + (p.creado_en || ""), html: '<div class="fc-filas">' + tarjeta(p) + "</div>" }); });
        var cuerpo = ["Hoy", "Ayer", "Antes"].filter(function (g) { return grupos[g].length; }).map(function (g) {
            return '<div class="fc-grupo"><div class="fc-grupo__titulo">' + g + "</div>" +
                grupos[g].sort(function (a, b) { return a.orden < b.orden ? 1 : -1; }).map(function (x) { return x.html; }).join("") + "</div>";
        }).join("");
        if (!cuerpo) return nota + '<div class="fc-vacio">No hay nada automático en estos ' + (auto.dias || 7) + " días.<br>" +
            "Lo que Fiscontable baja solo de madrugada aparece aquí, una tarjeta por noche.</div>";
        return nota + cuerpo + '<p class="fc-dsc-nota">Lo automático se borra solo de aquí a los ' + (auto.dias || 7) + " días. Los XML siguen en Administración de XML.</p>";
    }
    // Clics de las dos pestañas (bloques, rondas, chips, «Ver XML →»); repintar() vuelve a dibujar donde se usen
    function clicDescargas(e, repintar) {
        var ir = e.target.closest("[data-dsc-pestana-ir]");
        if (ir) { ponerPestana(ir.getAttribute("data-dsc-pestana-ir")); repintar("pestana"); return true; }
        var b = e.target.closest("[data-dsc-bloque]");
        if (b) { var k = b.getAttribute("data-dsc-bloque"); dsc.bloques[k] = !dsc.bloques[k]; repintar(); return true; }
        var r = e.target.closest("[data-dsc-ronda]");
        if (r) { var st = dsc.rondas[r.getAttribute("data-dsc-ronda")] || {}; st.abierta = !st.abierta; st.resaltada = false; dsc.rondas[r.getAttribute("data-dsc-ronda")] = st; repintar(); return true; }
        var c = e.target.closest("[data-dsc-chip]");
        if (c) { var s = dsc.rondas[c.dataset.noche] || {}; s.filtro = s.filtro === c.dataset.dscChip ? "" : c.dataset.dscChip; repintar(); return true; }
        var x = e.target.closest("[data-dsc-ver-xml]");
        if (x) { e.preventDefault(); irAXml(x.getAttribute("data-dsc-ver-xml"), x.getAttribute("href")); return true; }
        return false;
    }
    function buscarEnRonda(e) {
        var q = e.target.closest("[data-dsc-ronda-buscar]"); if (!q || !dsc.auto) return;
        var noche = q.getAttribute("data-dsc-ronda-buscar"), st = dsc.rondas[noche] || (dsc.rondas[noche] = {});
        st.buscar = q.value;
        var r = (dsc.auto.rondas || []).filter(function (x) { return x.noche === noche; })[0];
        var lista = q.parentNode.querySelector("[data-dsc-lista]");
        if (r && lista) lista.innerHTML = filasRonda(r, st);
    }
    // «Ver XML →»: Administración de XML ya en esa empresa (la empresa activa es la de toda la barra) y en el periodo de esa noche
    async function irAXml(rfc, href) {
        var activa = perfilActual && perfilActual.empresa_activa && perfilActual.empresa_activa.rfc;
        if (rfc && rfc !== activa) await elegirEmpresa(rfc);
        var ya = perfilActual && perfilActual.empresa_activa && perfilActual.empresa_activa.rfc;
        if (!rfc || ya === rfc) location.href = href || "/herramientas/xml/";
    }
    // Pinta sin perder el foco del buscador ni lo que ya se había bajado en cada lista (el cajón se refresca solo)
    function ponerHtml(cuerpo, html) {
        if (cacheHtml.get(cuerpo) === html && cuerpo.childNodes.length) return;
        var scrolls = {}, foco = document.activeElement, focoSel = null, pos = null;
        cuerpo.querySelectorAll("[data-dsc-lista]").forEach(function (l) { scrolls[l.getAttribute("data-dsc-lista")] = l.scrollTop; });
        if (foco && cuerpo.contains(foco) && foco.hasAttribute("data-dsc-ronda-buscar")) { focoSel = foco.getAttribute("data-dsc-ronda-buscar"); pos = foco.selectionStart; }
        var arriba = cuerpo.scrollTop;
        cuerpo.innerHTML = html; cacheHtml.set(cuerpo, html);
        cuerpo.scrollTop = arriba;
        cuerpo.querySelectorAll("[data-dsc-lista]").forEach(function (l) { var v = scrolls[l.getAttribute("data-dsc-lista")]; if (v) l.scrollTop = v; });
        if (focoSel) { var q = cuerpo.querySelector('[data-dsc-ronda-buscar="' + focoSel + '"]'); if (q) { q.focus(); try { q.setSelectionRange(pos, pos); } catch (x) { /* nada */ } } }
    }

    function pintarControles() {
        var barra = document.getElementById("fc-dsc-barra");
        if (barra && !barra.querySelector(".fc-alcance__menu:not([hidden])")) barra.innerHTML = controlesHtml(dsc.pestana);
        var sub = document.getElementById("fc-panel-sub");
        if (sub) sub.textContent = dsc.pestana === "automaticas" ? "Lo que Fiscontable hizo solo, una tarjeta por noche" : "Lo que pediste y lo que ya está listo";
        var hist = document.getElementById("fc-dsc-historial");
        if (hist) hist.href = "/descargas/" + (dsc.pestana === "automaticas" ? "?pestana=automaticas" : "");
    }

    function pintarLista(todos) {
        var cuerpo = document.getElementById("fc-panel-cuerpo");
        if (!cuerpo) return;
        ponerHtml(cuerpo, dsc.pestana === "automaticas" ? htmlAutomaticas(todos, dsc.auto) : htmlPedidos(todos));
    }

    function avisarNavegador(titulo, cuerpo) {
        if (!("Notification" in window) || Notification.permission !== "granted") return;
        try { new Notification(titulo, { body: cuerpo }); } catch (e) { /* sin permiso real */ }
    }

    /**
     * Recalcula el número del botón y devuelve cuántos procesos siguen
     * corriendo. El número suma dos cosas: lo que corre (se descuenta automáticamente
     * al terminar) y lo que ya terminó pero no has visto (se descuenta al
     * abrir el panel). Si no hay ni una ni otra, el número desaparece.
     */
    function refrescarContador(todos) {
        leerVistos().forEach(function (id) { vistos.add(id); });     // lo que se vio en otra pestaña también cuenta
        var procesos = sinPartes(sinProgramadas(todos));
        var activos = procesos.filter(function (p) { return p.estado === "procesando"; }).length;
        var nuevos = procesos.filter(function (p) {
            return p.estado !== "procesando" && !estaVisto(p);
        }).length;
        // Lo que viste en este navegador antes de que «visto» se guardara en el servidor: se le pasa (una vez)
        vistosAlServidor(procesos.filter(function (p) { return p.visto === false && vistos.has(p.id); }));
        var total = nuevos;              // solo lo nuevo sin ver (lo que sigue corriendo no suma)

        var contador = document.getElementById("fc-contador");
        if (contador) {
            contador.textContent = total;
            contador.hidden = total === 0;
        }

        var boton = document.getElementById("fc-btn-descargas");
        if (boton) {
            boton.classList.toggle("fc-accion--activa", activos > 0);
            boton.setAttribute("aria-label", activos
                ? "Mis descargas — " + activos + " en proceso"
                : (nuevos ? "Mis descargas — " + nuevos + " sin ver" : "Mis descargas"));
        }
        return activos;
    }

    async function sondear() {
        if (bloqueo && bloqueo.activa) { programar(); return; }      // con la pantalla bloqueada no se pregunta nada
        try {
            var resp = await fetch(urlProcesos(), { credentials: "include" });
            if (!resp.ok) { programar(); return; }
            var procesos = await resp.json();
            ultimaLista = procesos;
            if (panelAbierto && dsc.pestana === "automaticas") await pedirAutomaticas(false);

            var activos = refrescarContador(procesos);

            // Aviso del navegador cuando algo pasa de "procesando" a terminado.
            procesos.forEach(function (p) {
                var antes = ultimoEstado.get(p.id);
                if (!primerSondeo && antes === "procesando" && p.estado !== "procesando") {
                    avisarNavegador(
                        p.estado !== "completado" ? "No se pudo completar" : (/revisar|fall|no alcanz|cancelad/i.test(p.resumen || "") ? "Terminó, pero no salieron todos" : "Documento listo"),
                        tituloProceso(p)
                    );
                }
                ultimoEstado.set(p.id, p.estado);
            });
            primerSondeo = false;

            if (panelAbierto) {
                pintarLista(procesos);
                // Estás viéndolos: dejan de ser novedad, y el número baja
                // en el momento, sin esperar al siguiente sondeo.
                marcarComoVistos(procesos);
                refrescarContador(procesos);
            }
            programar(activos > 0);
        } catch (e) {
            programar();
        }
    }

    function programar(hayActivos) {
        clearTimeout(temporizador);
        // Si hay algo corriendo y el panel está abierto, seguimos de cerca.
        // Si no, apenas lo suficiente para que el contador no mienta.
        var espera = hayActivos ? (panelAbierto ? 3000 : 10000) : (panelAbierto ? 8000 : 45000);
        temporizador = setTimeout(function () {
            if (!document.hidden) sondear();
            else programar(hayActivos);
        }, espera);
    }

    /* Lo mismo que confirmar(), pero con un solo texto (como el confirm() del navegador): la primera frase va de
       título y el resto de explicación; si habla de borrar, cancelar o parecido, el botón sale en rojo.
       Uso: if (!(await Fiscontable.preguntar("¿Borrar X? No se puede deshacer."))) return; */
    function preguntar(texto, o) {
        texto = String(texto == null ? "" : texto).trim();
        var m = /[?.:](\s|$)|\n/.exec(texto), corte = m ? m.index + (texto[m.index] === "\n" ? 0 : 1) : -1;
        var titulo = corte > 0 && corte <= 120 ? texto.slice(0, corte).trim() : (texto.length <= 120 ? texto : "Confirma para continuar");
        var resto = titulo === texto ? "" : (corte > 0 && corte <= 120 ? texto.slice(corte).trim() : texto);
        return confirmar(Object.assign({ titulo: titulo, texto: resto, si: "Aceptar",
            peligro: /borra|elimin|cancel|revoc|desconect|rechaz|desactiv|quitar|olvidar|detener|presentar|timbrar/i.test(texto) }, o || {}));
    }

    /* Confirmar que eres tú antes de algo delicado (core/verificacion.py del servidor). Según la acción se pide el PIN y un
       código, o uno de los dos. 1-ene-2027 (el dueño): un paso lleva al otro. Primero el PIN (el servidor lo comprueba ahí
       mismo) y luego el código: de la app de dos pasos si la tiene, o el que llega al correo. Al escribir el último número
       se confirma solo, menos donde hay un resumen que leer o algo que no se deshace: ahí siempre se da clic.
       ejecutar(confirmacion) hace la acción; si falla (código o PIN equivocado), la ventana sigue abierta con el
       mensaje. Devuelve una promesa: true si se hizo, false si se canceló.
       Uso: await Fiscontable.confirmarIdentidad("quitar_miembro", function (c) { return pedir(..., { confirmacion: c }); }); */
    function confirmarIdentidad(accion, ejecutar, op) {
        // op (opcional): { titulo, resumen (HTML ya escapado: qué se va a hacer), boton } — una sola ventana con lo que se
        // va a hacer y el PIN (14-nov: el dueño pidió algo más claro que el «¿Todo bien?» de Tributanet)
        // op.desdeArriba: en el celular, poner el cursor en el PIN no se brinca lo de arriba (un aviso que hay que leer)
        op = op || {};
        return new Promise(function (listo) {
            var dlg = document.createElement("dialog");
            dlg.className = "fc-modal " + (op.resumen ? "fc-modal--mediana" : "fc-modal--chica") + " fc-identidad";
            dlg.innerHTML = '<div class="fc-modal__cabeza"><div><h2>' + esc(op.titulo || "Confirma que eres tú") + '</h2><p data-i="sub">Un momento…</p></div>' +
                '<button type="button" class="fc-modal__cerrar" data-i="cerrar" aria-label="Cerrar">×</button></div>' +
                '<form class="fc-modal__cuerpo" novalidate>' +
                (op.resumen ? '<div class="fc-identidad__resumen">' + op.resumen + "</div>" : "") +
                '<ol class="fc-identidad__pasos" data-i="pasos" hidden><li data-paso="pin"><i>1</i><span>Tu PIN</span></li><li data-paso="codigo"><i>2</i><span>Código</span></li></ol>' +
                '<label class="ui-campo" data-i="campo-pin" hidden><span class="ui-etiqueta">Tu PIN</span>' +
                '<input class="ui-input fc-identidad__numeros" data-i="pin" type="password" inputmode="numeric" autocomplete="off" maxlength="6"></label>' +
                '<label class="ui-campo" data-i="campo-codigo" hidden><span class="ui-etiqueta" data-i="que-codigo">Código del correo</span>' +
                '<input class="ui-input fc-identidad__numeros" data-i="codigo" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="000 000"></label>' +
                '<p class="ui-ayuda ui-ayuda--error" data-i="error" role="alert" hidden></p>' +
                '<div class="fc-identidad__ligas"><button type="button" class="ui-btn ui-btn--terciario ui-btn--28" data-i="usar-codigo" hidden>Prefiero un código por correo</button>' +
                '<button type="button" class="ui-btn ui-btn--terciario ui-btn--28" data-i="otro" hidden>Mandar otro código</button>' +
                '<button type="button" class="ui-btn ui-btn--terciario ui-btn--28" data-i="respaldo" hidden>No tengo mi teléfono</button></div></form>' +
                '<div class="fc-modal__pie"><button type="button" class="ui-btn ui-btn--secundario ui-btn--36" data-i="cancelar">Cancelar</button>' +
                '<button type="button" class="ui-btn ' + (op.peligro ? "ui-btn--peligro" : "ui-btn--primario") + ' ui-btn--36" data-i="ok" disabled>' + esc(op.boton || "Confirmar") + "</button></div>";
            var q = function (k) { return dlg.querySelector('[data-i="' + k + '"]'); };
            // paso: «datos» (op.validar), «pin», «codigo» o «uno» (solo PIN o solo código)
            var token = null, pase = null, pinDado = "", texto = "", terminado = false, paso = "", dos = false, app = false, viejo = false, deRespaldo = false, ocupada = false;
            var solo = !op.resumen && !op.peligro;             // se confirma al escribir el último número
            function fin(r) { if (terminado || (ocupada && !r)) return;     /* ya va en camino: cerrar ahora diría que no se hizo */ terminado = true; try { dlg.close(); } catch (x) { /* nada */ } dlg.remove(); listo(r); }
            function error(t) { q("error").textContent = t || ""; q("error").hidden = !t; }
            function enfocar(k) { q(k).focus(op.desdeArriba ? { preventScroll: true } : undefined); }
            function cargando(si) { ocupada = si; q("ok").disabled = si; q("ok").classList.toggle("ui-btn--cargando", si); q("cancelar").disabled = si; q("cerrar").disabled = si; }
            async function llamar(ruta, cuerpo) {
                var r = await fetch(API + ruta, { method: cuerpo ? "POST" : "GET", credentials: "include",
                    headers: cuerpo ? { "Content-Type": "application/json" } : undefined, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
                if (!r.ok) throw new Error(await window.Fiscontable.leerError(r));
                return r.json();
            }
            function pintarPasos(cual) {
                q("pasos").hidden = false;
                q("pasos").querySelectorAll("li").forEach(function (li) {
                    var suyo = li.dataset.paso === cual, hecho = cual === "codigo" && li.dataset.paso === "pin";
                    li.classList.toggle("fc-identidad__paso--aqui", suyo); li.classList.toggle("fc-identidad__paso--hecho", hecho);
                    li.querySelector("i").textContent = hecho ? "✓" : li.dataset.paso === "pin" ? "1" : "2";
                    if (suyo) li.setAttribute("aria-current", "step"); else li.removeAttribute("aria-current");
                });
            }
            function pedirPin() {
                paso = dos ? "pin" : "uno"; pase = null; token = null;
                if (dos) pintarPasos("pin");
                q("sub").textContent = "Escribe tu PIN para " + texto + ".";
                q("campo-codigo").hidden = true; q("otro").hidden = true; q("respaldo").hidden = true;
                q("campo-pin").hidden = false; q("pin").value = "";
                q("usar-codigo").hidden = dos; q("usar-codigo").textContent = app ? "Prefiero el código de mi app" : "Prefiero un código por correo";
                q("ok").textContent = dos ? "Continuar" : (op.boton || "Confirmar"); q("ok").disabled = false;
                enfocar("pin");
            }
            function verCodigo() {
                paso = dos ? "codigo" : "uno";
                if (dos) pintarPasos("codigo");
                q("campo-pin").hidden = true; q("usar-codigo").hidden = true; q("campo-codigo").hidden = false;
                q("codigo").value = ""; q("codigo").maxLength = deRespaldo ? 9 : 7; q("codigo").placeholder = deRespaldo ? "0000 0000" : "000 000";
                q("que-codigo").textContent = deRespaldo ? "Código de respaldo" : app ? "Código de tu app" : "Código del correo";
                q("respaldo").hidden = !app; q("respaldo").textContent = deRespaldo ? "Usar el código de mi app" : "No tengo mi teléfono";
                q("otro").hidden = app;
                q("ok").textContent = op.boton || "Confirmar";
            }
            async function pedirCodigo() {
                error("");
                if (app) {
                    verCodigo();
                    q("sub").textContent = deRespaldo ? "Escribe uno de los códigos de 8 números que guardaste al activar los dos pasos. Cada uno sirve una vez."
                        : "Abre tu app de verificación y escribe el código de Fiscontable para " + texto + ".";
                    q("ok").disabled = false; enfocar("codigo");
                    return;
                }
                verCodigo(); q("ok").disabled = true;
                q("sub").textContent = "Enviando un código a tu correo…";
                try {
                    var d = await llamar("/api/verificacion/codigo", { accion: accion });
                    token = d.token;
                    q("sub").textContent = "Te mandamos un código a " + d.enviado_a + " para " + texto + ". Vence en " + d.minutos + " minutos.";
                    q("ok").disabled = false; enfocar("codigo");
                } catch (e) { q("sub").textContent = "No se pudo mandar el código."; error(e.message); }
            }
            async function empezar() {
                var e;
                try { e = await llamar("/api/verificacion/estado?accion=" + encodeURIComponent(accion)); }
                catch (x) { q("sub").textContent = "No se pudo preparar la confirmación."; error(x.message); return; }
                texto = e.texto; app = e.codigo === "app"; viejo = !e.codigo; dos = e.nivel === "pin_y_codigo";
                if (dos && !e.tiene_pin) {
                    q("sub").innerHTML = 'Para esto necesitas un PIN. Ponlo en <a href="/configuracion/?seccion=seguridad">Configuración › Seguridad</a> y vuelve a intentarlo.';
                    return;
                }
                if (dos && op.validar) {
                    // 16-nov (el dueño): primero se llenan y revisan los datos; el PIN y el código se piden hasta que la persona continúa
                    paso = "datos";
                    q("sub").textContent = "Llena los datos y continúa: después te pedimos tu PIN y un código" + (app ? " de tu app." : " que llega a tu correo.");
                    q("ok").textContent = "Continuar"; q("ok").disabled = false;
                    return;
                }
                if (e.tiene_pin && e.nivel !== "codigo") pedirPin(); else pedirCodigo();
            }
            async function aceptar() {
                if (ocupada) return;
                error("");
                if (paso === "datos") {
                    cargando(true);
                    try { await op.validar(); } catch (x) { cargando(false); return error(x.message); }
                    cargando(false);
                    dlg.querySelectorAll(".fc-identidad__resumen input, .fc-identidad__resumen select, .fc-identidad__resumen textarea").forEach(function (c) { c.readOnly = true; if (c.type === "checkbox") c.disabled = true; });
                    return pedirPin();
                }
                var conf = {}, pin = q("pin").value.trim(), codigo = q("codigo").value.replace(/\D/g, "");
                if (paso === "pin") {
                    if (!/^\d{4,6}$/.test(pin)) { enfocar("pin"); return error("Tu PIN son de 4 a 6 números."); }
                    if (viejo) pinDado = pin;                       // un servidor de antes: el PIN se manda junto con el código
                    else {
                        cargando(true);
                        try { pase = (await llamar("/api/verificacion/pin", { accion: accion, pin: pin })).pase; }
                        catch (x) { cargando(false); q("pin").value = ""; error(x.message); return enfocar("pin"); }
                        cargando(false);
                    }
                    q("pin").value = "";
                    return pedirCodigo();
                }
                if (!q("campo-codigo").hidden) {
                    if (codigo.length !== (deRespaldo ? 8 : 6)) { enfocar("codigo"); return error("Escribe los " + (deRespaldo ? 8 : 6) + " números del código."); }
                    conf.codigo = codigo; if (token) conf.token = token;
                }
                if (paso === "codigo") { if (pase) conf.pase = pase; else conf.pin = pinDado; }
                else if (!q("campo-pin").hidden) {
                    if (!pin) { enfocar("pin"); return error("Escribe tu PIN."); }
                    conf.pin = pin;
                }
                cargando(true);
                try { await ejecutar(conf); fin(true); }
                catch (x) {
                    cargando(false);
                    if (/Vuelve a empezar/.test(x.message)) pedirPin();
                    error(x.message);
                    // Lo que no sirvió se borra para escribirlo otra vez; si el problema fue otro (sin internet), se queda
                    if (/PIN|código|venció|ya se usó|pausa/.test(x.message)) {
                        q("codigo").value = ""; q("pin").value = "";
                        enfocar(q("campo-codigo").hidden ? "pin" : "codigo");
                    }
                }
            }
            q("pin").addEventListener("input", function () {
                this.value = this.value.replace(/\D/g, "");
                if (this.value.length === 6 && (paso === "pin" || solo)) aceptar();        // el PIN puede ser de 4 o 5: esos siguen con Enter
            });
            q("codigo").addEventListener("input", function () {
                var n = this.value.replace(/\D/g, "").slice(0, deRespaldo ? 8 : 6), corte = deRespaldo ? 4 : 3;
                this.value = n.length > corte ? n.slice(0, corte) + " " + n.slice(corte) : n;
                if (solo && n.length === (deRespaldo ? 8 : 6)) aceptar();
            });
            q("ok").addEventListener("click", aceptar);
            q("cancelar").addEventListener("click", function () { fin(false); });
            q("cerrar").addEventListener("click", function () { fin(false); });
            q("otro").addEventListener("click", pedirCodigo);
            q("respaldo").addEventListener("click", function () { deRespaldo = !deRespaldo; pedirCodigo(); });
            q("usar-codigo").addEventListener("click", pedirCodigo);
            dlg.querySelector("form").addEventListener("submit", function (e) { e.preventDefault(); if (!q("ok").disabled) aceptar(); });
            dlg.addEventListener("keydown", function (e) { if (e.key === "Enter" && e.target.tagName === "INPUT") { e.preventDefault(); if (!q("ok").disabled) aceptar(); } });
            dlg.addEventListener("cancel", function (e) { e.preventDefault(); fin(false); });
            document.body.appendChild(dlg);
            dlg.showModal();
            empezar();
        });
    }

    /* 1-ene-2027 (core/confirmar_admin.py): cuando el servidor contesta 428 con X-Fc-Confirmar, la ventana de arriba pide el PIN (y
       el código) y se repite la MISMA petición con la confirmación. Las pantallas no cambian: reciben la respuesta de siempre, o
       una que dice que se canceló. De una en una: si dos llegan juntas, la segunda prueba otra vez (con el PIN recién puesto ya pasa). */
    var colaConfirmar = Promise.resolve(), porConfirmar = 0;
    function confirmarYRepetir(primera, pedir, recurso, opciones) {
        var habia = porConfirmar++ > 0;
        function otra(conf) {
            var h = new Headers((opciones && opciones.headers) || undefined);
            if (conf) h.set("X-Confirmacion", JSON.stringify(conf));
            return pedir(recurso, Object.assign({}, opciones || {}, { headers: h }));
        }
        var turno = colaConfirmar.then(async function () {
            var r = habia ? await otra(null) : primera, accion = r.headers.get("X-Fc-Confirmar"), respuesta = null, corte = null;
            if (r.status !== 428 || !accion) return r;
            var hecho = await confirmarIdentidad(accion, async function (conf) {
                var x;
                // Se cortó la red: pudo haberse hecho. Se cierra y se dice, para que se revise antes de repetir (sin otro «Confirmar»)
                try { x = await otra(conf); } catch (e) { corte = new Error("Se cortó la conexión. Revisa si se hizo antes de repetirlo."); return; }
                if (x.status === 428) throw new Error(await window.Fiscontable.leerError(x));
                respuesta = x;
            });
            if (corte) throw corte;
            return hecho ? respuesta : new Response(JSON.stringify({ detail: "No se hizo ningún cambio: cancelaste la confirmación." }),
                { status: 428, headers: { "Content-Type": "application/json" } });
        });
        colaConfirmar = turno.catch(function () { /* sigue la que espera */ });
        function menos() { porConfirmar--; }
        turno.then(menos, menos);
        return turno;
    }

    /* Lo que se va a presentar, para la ventana de confirmación con PIN: una tabla corta (empresa · detalle · importe),
       el total y lo que no va. o: { aviso, filas: [{nombre, detalle, importe}], noVan: [{nombre, motivo}], pie } */
    // (22-dic-2026) o.corte: un aviso que sale UNA vez, arriba. filas[].duda + id: esa declaración quedó sin saberse si se presentó; lleva su
    // texto y su propia casilla en su renglón, sin marcar, y la que no se marque no se manda (nunca una sola casilla para todo el lote).
    function resumenPresentacion(o) {
        o = o || {};
        var filas = o.filas || [], hayImporte = filas.some(function (f) { return f.importe != null; });
        var van = filas.filter(function (f) { return !f.duda; });
        return (o.aviso ? '<p class="fc-identidad__aviso">' + esc(o.aviso) + "</p>" : "") +
            (o.corte ? '<p class="fc-identidad__corte">' + esc(o.corte) + "</p>" : "") +
            '<div class="fc-identidad__tabla"><table><thead><tr><th>Empresa</th><th>Detalle</th>' + (hayImporte ? '<th class="fc-num">A cargo</th>' : "") + "</tr></thead><tbody>" +
            filas.map(function (f) {
                return "<tr" + (f.duda ? ' class="fc-identidad__en-duda"' : "") + "><td>" + esc(f.nombre) + "</td><td>" + esc(f.detalle || "") + "</td>" +
                    (hayImporte ? '<td class="fc-num">' + (f.importe == null ? "—" : dineroPres(f.importe)) + "</td>" : "") + "</tr>" +
                    (f.duda ? '<tr class="fc-identidad__duda"><td colspan="' + (hayImporte ? 3 : 2) + '">' + esc(f.duda) + '<label><input type="checkbox" data-duda="' + esc(f.id) + '"> Ya la busqué en Tributanet: no está presentada</label></td></tr>' : "");
            }).join("") + "</tbody>" + (hayImporte && filas.length > 1 ? '<tfoot><tr><td colspan="2" data-pres-total="texto">' + textoTotalPres(van.length) + '</td><td class="fc-num" data-pres-total="importe">' +
                dineroPres(sumaPres(van)) + "</td></tr></tfoot>" : "") + "</table></div>" +
            (van.length < filas.length ? '<p class="fc-identidad__dudas-nota">Las que quedaron en duda van arriba. La que no marques no se manda. Si ya está presentada, no la marques: «Revisar en el portal» la deja como presentada.</p>' : "") +
            ((o.noVan || []).length ? '<p class="fc-identidad__novan"><b>No van</b> (no están listas): ' + o.noVan.map(function (x) { return esc(x.nombre) + (x.motivo ? " — " + esc(x.motivo) : ""); }).join(" · ") + "</p>" : "") +
            '<p class="fc-identidad__pie">' + esc(o.pie || "Esto no se puede deshacer. Escribe tu PIN para presentar.") + "</p>";
    }
    function dineroPres(v) { return "$" + Number(v || 0).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
    function sumaPres(filas) { return filas.reduce(function (s, f) { return s + (Number(f.importe) || 0); }, 0); }
    function textoTotalPres(n) { return "Total · " + n + (n === 1 ? " declaración" : " declaraciones"); }

    /* Presentar declaraciones con una sola ventana: pide al servidor lo que va (ruta «revisar»), lo enseña en tabla y
       pide el PIN; con el PIN correcto presenta. o: { revisar, presentar, ids, titulo, aviso, detalle(r) → texto }.
       Devuelve la respuesta de «presentar» (p. ej. {job_id}) o null si se canceló o no había nada que presentar.
       (22-dic-2026) Al servidor va lo que la persona VIO: las dudas de los renglones que marcó (`dudas_vistas`) y cuál aviso de corte
       (`corte_visto`). Si entre la ventana y el clic apareció otra cosa, contesta 409 y no presenta nada. */
    async function presentarConPin(o) {
        var pedir = async function (ruta, cuerpo) {
            var r = await fetch(API + ruta, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
            if (r.status === 409) {
                var d = await r.clone().json().catch(function () { return null; });
                if (d && d.detail && d.detail.estado === "confirmar_duda") throw new Error("Apareció algo por revisar y no se mandó nada. Cierra esta ventana y vuelve a presentar para verlo.");
            }
            if (!r.ok) throw new Error(await window.Fiscontable.leerError(r));
            return r.json();
        };
        var lista = await pedir(o.revisar, { ids: o.ids });
        var van = lista.filter(function (x) { return x.puede; }), noVan = lista.filter(function (x) { return !x.puede; });
        if (!van.length) { await avisar("No hay nada listo para presentar:\n" + noVan.map(function (x) { return "• " + (x.nombre || x.rfc || "") + ": " + x.motivo; }).join("\n")); return null; }
        van = van.filter(function (x) { return x.duda; }).concat(van.filter(function (x) { return !x.duda; }));      // las dudosas, primero
        var respuesta = null, corte = van.filter(function (x) { return x.corte; })[0] || {};
        var ventana = function () { return document.querySelector("dialog.fc-identidad[open]"); };
        var elegidas = function () {                    // las que no están en duda y las que la persona marcó en su renglón
            var d = ventana();
            return van.filter(function (x) { if (!x.duda) return true; var c = d && d.querySelector('[data-duda="' + x.id + '"]'); return !!(c && c.checked); });
        };
        var alMarcar = function (ev) {
            if (!ev.target.matches || !ev.target.matches("dialog.fc-identidad [data-duda]")) return;
            var d = ventana(), si = elegidas(), t = d.querySelector('[data-pres-total="texto"]'), n = d.querySelector('[data-pres-total="importe"]');
            d.querySelector('[data-i="ok"]').textContent = "Presentar " + si.length;
            if (t) t.textContent = textoTotalPres(si.length);
            if (n) n.textContent = dineroPres(sumaPres(si.map(function (x) { return { importe: x.a_cargo }; })));
        };
        var libres = van.filter(function (x) { return !x.duda; }).length;
        document.addEventListener("change", alMarcar);
        try {
            var hecho = await confirmarIdentidad("presentar_declaracion", async function (c) {
                var si = elegidas();
                if (!si.length) throw new Error("No hay ninguna por mandar: marca la que ya buscaste en Tributanet y no está presentada.");
                respuesta = await pedir(o.presentar, { ids: si.map(function (x) { return x.id; }), confirmacion: c, corte_visto: corte.corte || "",
                    dudas_vistas: si.reduce(function (s, x) { return s.concat(x.dudas_vistas || []); }, []) });
            }, {
                titulo: o.titulo || (libres < van.length ? "Presentar declaraciones" : "Presentar " + van.length + (van.length === 1 ? " declaración" : " declaraciones")),
                boton: "Presentar " + libres, desdeArriba: !!(corte.corte || libres < van.length),
                resumen: resumenPresentacion({
                    aviso: o.aviso, corte: corte.corte_texto,
                    filas: van.map(function (x) { return { id: x.id, nombre: x.nombre || x.rfc, detalle: o.detalle ? o.detalle(x) : "", importe: x.a_cargo, duda: x.duda }; }),
                    noVan: noVan.map(function (x) { return { nombre: x.nombre || x.rfc, motivo: x.motivo }; })
                })
            });
        } finally { document.removeEventListener("change", alMarcar); }
        return hecho ? respuesta : null;
    }

    /* PIN obligatorio (14-nov con el dueño): quien no tiene PIN lo crea al entrar. Confirma presentar declaraciones, borrar
       empresas, cambiar una e.firma o el correo de los avisos, y desbloquea la pantalla. No se puede cerrar sin crearlo. */
    function pedirPinObligatorio() {
        if (document.getElementById("fc-pin-obligatorio")) return;
        var dlg = document.createElement("dialog");
        dlg.id = "fc-pin-obligatorio";
        dlg.className = "fc-modal fc-modal--chica fc-identidad";
        dlg.innerHTML = '<div class="fc-modal__cabeza"><div><h2>Crea tu PIN</h2><p>Con él confirmas lo delicado: presentar declaraciones, borrar una empresa, ' +
            "cambiar una e.firma o el correo de los avisos. También desbloquea tu pantalla.</p></div></div>" +
            '<form class="fc-modal__cuerpo" novalidate>' +
            '<label class="ui-campo"><span class="ui-etiqueta">PIN de 4 a 6 números</span><input class="ui-input" data-i="pin" type="password" inputmode="numeric" autocomplete="new-password" maxlength="6"></label>' +
            '<label class="ui-campo"><span class="ui-etiqueta">Escríbelo otra vez</span><input class="ui-input" data-i="pin2" type="password" inputmode="numeric" autocomplete="new-password" maxlength="6"></label>' +
            '<p class="ui-ayuda">No uses números iguales o seguidos (como 1111 o 1234). Es tuyo: no lo compartas.</p>' +
            '<p class="ui-ayuda ui-ayuda--error" data-i="error" hidden></p></form>' +
            '<div class="fc-modal__pie" style="justify-content:flex-end"><button type="button" class="ui-btn ui-btn--primario ui-btn--36" data-i="ok">Crear mi PIN</button></div>';
        var q = function (k) { return dlg.querySelector('[data-i="' + k + '"]'); };
        function error(x) { q("error").textContent = x || ""; q("error").hidden = !x; }
        async function crear() {
            var a = q("pin").value.trim(), b = q("pin2").value.trim();
            if (!/^\d{4,6}$/.test(a)) return error("El PIN lleva de 4 a 6 números.");
            if (a !== b) return error("Los dos no son iguales. Escríbelos otra vez.");
            var boton = q("ok"); boton.disabled = true; boton.classList.add("ui-btn--cargando"); error("");
            try {
                var r = await fetch(API + "/api/mi-perfil/pin", { method: "PUT", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pin: a }) });
                if (!r.ok) throw new Error(await window.Fiscontable.leerError(r));
                bloqueo.pin = true;
                try { dlg.close(); } catch (x) { /* nada */ } dlg.remove();
                brindis("Listo, ya tienes tu PIN.");
            } catch (x) { error(x.message); boton.disabled = false; }
            finally { boton.classList.remove("ui-btn--cargando"); }
        }
        q("ok").addEventListener("click", crear);
        dlg.querySelector("form").addEventListener("submit", function (e) { e.preventDefault(); crear(); });
        dlg.addEventListener("keydown", function (e) { if (e.key === "Enter" && e.target.tagName === "INPUT") { e.preventDefault(); crear(); } });
        dlg.addEventListener("cancel", function (e) { e.preventDefault(); });      // no se cierra con Escape
        document.body.appendChild(dlg);
        dlg.showModal();
        q("pin").focus();
    }

    /* Un aviso que hay que leer (en lugar del alert() del navegador). No detiene el código: solo muestra y espera el clic. */
    function avisar(texto) {
        texto = String(texto == null ? "" : texto).trim();
        return confirmar({ titulo: texto.length <= 90 ? texto : "Aviso", texto: texto.length <= 90 ? "" : texto, si: "Entendido", solo: true });
    }

    /* Confirmación común (en lugar del confirm() del navegador): título, texto, botón y, para lo más delicado,
       escribir algo (el RFC) antes de poder aceptar. Devuelve una promesa con true o false. */
    function confirmar(o) {
        o = o || {};
        return new Promise(function (listo) {
            var dlg = document.createElement("dialog");
            dlg.className = "ui-modal fc-confirmar";
            dlg.innerHTML = '<form method="dialog" class="ui-modal__cuerpo"><h3></h3><p class="fc-confirmar__texto"></p>' +
                (o.escribir ? '<label class="fc-confirmar__escribir"><span></span><input type="text" autocomplete="off" spellcheck="false"></label>' : "") +
                '</form><div class="ui-modal__pie"><button type="button" class="ui-btn ui-btn--secundario ui-btn--32" data-r="no"></button>' +
                '<button type="button" class="ui-btn ui-btn--32 ' + (o.peligro ? "ui-btn--peligro" : "ui-btn--primario") + '" data-r="si"></button></div>';
            dlg.querySelector("h3").textContent = o.titulo || "¿Seguro?";
            var txt = dlg.querySelector(".fc-confirmar__texto");
            if (o.texto) txt.textContent = o.texto; else txt.remove();
            dlg.querySelector('[data-r="no"]').textContent = o.no || "Cancelar";
            if (o.solo) dlg.querySelector('[data-r="no"]').remove();          // un aviso: solo «Entendido»
            var si = dlg.querySelector('[data-r="si"]');
            si.textContent = o.si || "Aceptar";
            var campo = dlg.querySelector(".fc-confirmar__escribir input");
            if (campo) {
                dlg.querySelector(".fc-confirmar__escribir span").textContent = "Para confirmar, escribe " + o.escribir;
                si.disabled = true;
                campo.addEventListener("input", function () { si.disabled = campo.value.trim().toUpperCase() !== String(o.escribir).toUpperCase(); });
            }
            var hecho = false;
            function fin(r) { if (hecho) return; hecho = true; try { dlg.close(); } catch (x) { /* nada */ } dlg.remove(); listo(r); }
            dlg.addEventListener("click", function (e) {
                var b = e.target.closest("[data-r]");
                if (b && !b.disabled) fin(b.dataset.r === "si");       // una confirmación no se cierra al tocar fuera: botón o Esc
            });
            dlg.addEventListener("cancel", function (e) { e.preventDefault(); fin(false); });
            dlg.addEventListener("submit", function (e) { e.preventDefault(); if (!si.disabled) fin(true); });
            document.body.appendChild(dlg);
            dlg.showModal();
            (campo || si).focus();
        });
    }

    // «Informar un error» (menú de la persona y buscador): qué pasó + datos técnicos opcionales → modulos/soporte/router.py
    function informarError() {
        var ultimo = ultimoCodigoError();
        var dlg = document.createElement("dialog");
        dlg.className = "ui-modal fc-confirmar fc-informar";
        dlg.innerHTML = '<form method="dialog" class="ui-modal__cuerpo"><h3>Informar un error</h3>' +
            '<p class="fc-confirmar__texto">Cuéntanos qué hacías y qué pasó. Llega a soporte y lo revisamos.</p>' +
            '<label class="fc-informar__campo"><span>¿Qué pasó?</span><textarea rows="5" maxlength="3000" placeholder="Por ejemplo: al descargar los XML de recibidas de octubre se quedó en «Buscando» y no avanzó."></textarea></label>' +
            '<label class="ui-check fc-informar__check"><input type="checkbox" checked> Incluir datos técnicos: la página, la versión, el navegador y los últimos errores de la página (sin datos de tus empresas)</label>' +
            (ultimo ? '<p class="fc-informar__codigo">Va también el código del último error que te salió aquí: <b>' + esc(ultimo.codigo) + "</b>.</p>" : "") +
            '<p class="fc-informar__msj" role="status"></p></form>' +
            '<div class="ui-modal__pie"><button type="button" class="ui-btn ui-btn--secundario ui-btn--32" data-r="no">Cancelar</button>' +
            '<button type="button" class="ui-btn ui-btn--primario ui-btn--32" data-r="si">Enviar</button></div>';
        var texto = dlg.querySelector("textarea"), tecnicos = dlg.querySelector('input[type="checkbox"]'), msj = dlg.querySelector(".fc-informar__msj");
        var enviar = dlg.querySelector('[data-r="si"]');
        function cerrar() { try { dlg.close(); } catch (x) { /* nada */ } dlg.remove(); }
        dlg.addEventListener("cancel", function (e) { e.preventDefault(); cerrar(); });
        dlg.addEventListener("click", async function (e) {
            var b = e.target.closest("[data-r]"); if (!b) return;
            if (b.dataset.r === "no") { cerrar(); return; }
            if (texto.value.trim().length < 5) { msj.textContent = "Cuéntanos qué pasó (aunque sea en una línea)."; texto.focus(); return; }
            enviar.disabled = true; msj.textContent = "Enviando…";
            try {
                var r = await fetch(API + "/api/errores/informar", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ texto: texto.value.trim(), tecnicos: tecnicos.checked, pagina: location.pathname + location.search,
                                           version: (window.Fiscontable && window.Fiscontable.VERSION) || "", navegador: navigator.userAgent, errores: ERRORES_JS.slice(),
                                           codigo_error: ultimo ? ultimo.codigo : null }) });
                if (!r.ok) throw new Error(await Fiscontable.leerError(r));
                var d = await r.json();
                cerrar();
                confirmar({ titulo: "¡Gracias!", texto: d.mensaje, si: "Entendido", solo: true });
            } catch (er) { msj.textContent = er.message; enviar.disabled = false; }
        });
        document.body.appendChild(dlg);
        dlg.showModal();
        texto.focus();
    }
    document.addEventListener("click", function (e) {
        if (e.target.closest("[data-informar-error]")) { e.preventDefault(); informarError(); }
    });
    function revisarHashError() {
        if (location.hash === "#informar-error") {
            history.replaceState(null, "", location.pathname + location.search);
            informarError();
        }
    }
    window.addEventListener("hashchange", revisarHashError);
    setTimeout(revisarHashError, 0);

    function avisarCambio() { try { document.dispatchEvent(new CustomEvent("fc-descargas-cambio")); } catch (x) { /* nada */ } }

    async function accionPanel(e) {
        var boton = e.target.closest("[data-accion]");
        if (!boton) return;
        var accion = boton.dataset.accion;
        var deIcono = boton.classList.contains("fc-fila__btn"), original = boton.innerHTML;
        // Botón con texto: dice lo que hace; botón de ícono: gira mientras trabaja
        var decir = function (texto) { if (deIcono) boton.classList.add("fc-fila__btn--ocupado"); else boton.textContent = texto; };
        boton.disabled = true;

        try {
            if (accion === "mostrar-pc") {
                var proc = (ultimaLista || []).filter(function (x) { return String(x.id) === boton.dataset.id; })[0];
                if (proc && proc.en_pc) {
                    if (!deIcono) { await Fiscontable.mostrarEnPc(proc.en_pc, boton); return; }
                    decir(""); await Fiscontable.mostrarEnPc(proc.en_pc, null, function (texto) { aviso(texto); });
                }
            } else if (accion === "descargar") {
                decir("Descargando…");
                var r = await fetch(API + boton.dataset.url, { credentials: "include" });
                if (!r.ok) throw new Error(await Fiscontable.leerError(r));
                Fiscontable.guardarArchivo(await r.blob(), boton.dataset.nombre);
            } else if (accion === "quitar") {
                var rq = await fetch(API + "/api/procesos/" + boton.dataset.clase + "/" + boton.dataset.id,
                    { method: "DELETE", credentials: "include" });
                if (!rq.ok) throw new Error(await Fiscontable.leerError(rq));
                ultimoEstado.delete(boton.dataset.id);
                await sondear(); avisarCambio();
                return;
            } else if (accion === "reanudar") {
                decir("Reanudando…");
                var rr = await fetch(API + "/api/lotes/" + boton.dataset.id + "/reanudar", { method: "POST", credentials: "include" });
                if (!rr.ok) throw new Error(await Fiscontable.leerError(rr));
                aviso("Se reanudó el lote. Sigue donde se quedó; lo que ya salió no se vuelve a pedir al SAT.");
                await sondear(); avisarCambio();
                return;
            } else if (accion === "reintentar") {
                decir("Reintentando…");
                var rt = await fetch(API + "/api/lotes/" + boton.dataset.id + "/reintentar", { method: "POST", credentials: "include" });
                if (!rt.ok) throw new Error(await Fiscontable.leerError(rt));
                var dt = await rt.json(), msj = "";
                if (dt.lanzados && dt.lanzados.length) msj += "Se están generando de nuevo: " + dt.lanzados.join(", ") + ". ";
                if (dt.sin_efirma && dt.sin_efirma.length) msj += "Estos necesitan su e.firma: " + dt.sin_efirma.map(function (x) { return x.rfc; }).join(", ") + ".";
                aviso(msj || "Nada que reintentar.");
                await sondear(); avisarCambio();
                return;
            } else if (accion === "motivos") {
                if (typeof window.verMotivos === "function") window.verMotivos(boton.dataset.id);
                else location.href = "/descargas/?motivos=" + encodeURIComponent(boton.dataset.id);
                return;
            } else if (accion === "detener") {
                if (!(await Fiscontable.confirmar({ titulo: "¿Detener esta descarga?", texto: "Se conserva lo que ya se haya generado.", si: "Detener", peligro: true }))) return;
                decir("Deteniendo…");
                var ruta = boton.dataset.clase === "lote"
                    ? "/api/lotes/" + boton.dataset.id + "/cancelar"
                    : boton.dataset.clase === "programada"
                        ? "/api/programadas/" + boton.dataset.id + "/cancelar"
                        : "/api/trabajos/" + boton.dataset.id + "/cancelar";
                var rd = await fetch(API + ruta, { method: "POST", credentials: "include" });
                if (!rd.ok) throw new Error(await Fiscontable.leerError(rd));
                await sondear(); avisarCambio();
                return;
            }
        } catch (err) {
            aviso((err && err.message) || "No se pudo completar esa acción. Revisa tu conexión e intenta de nuevo.");
        } finally {
            boton.disabled = false;
            boton.innerHTML = original;
            boton.classList.remove("fc-fila__btn--ocupado");
        }
    }

    /* ------------------------------------------------------- el perfil */

    var promesaPerfil = null;
    var perfilActual = null;

    // El modal vive aquí, no en la portada: así "Editar mi perfil"
    // funciona desde cualquier módulo sin mandarte de vuelta al inicio.
    function pintarModalPerfil() {
        var caja = document.createElement("div");
        caja.id = "fc-modal-perfil";
        caja.className = "fixed inset-0 hidden items-center justify-center p-4";
        // display:none propio: antes dependía de la clase "hidden" de Tailwind, y si el
        // CDN de Tailwind no cargaba, la ventana quedaba invisible ENCIMA de toda la página
        // bloqueando los clics. .modal-active (common.css) la muestra con !important.
        caja.style.cssText = "display:none;position:fixed;inset:0;z-index:90;background:rgba(16,27,45,.5);" +
            "backdrop-filter:blur(2px);align-items:center;justify-content:center;padding:16px";
        caja.innerHTML =
            '<div style="background:rgb(var(--g-0));width:100%;max-width:420px;border-radius:var(--radio);' +
            'box-shadow:var(--sombra-alta);overflow:hidden">' +
              '<div style="padding:18px 20px;border-bottom:1px solid var(--linea)">' +
                '<div style="font-size:16px;font-weight:700" id="fc-mp-titulo">Mi perfil</div>' +
                '<div style="font-size:13px;color:var(--texto-tenue);margin-top:3px" id="fc-mp-sub"></div>' +
              "</div>" +
              '<form id="fc-mp-form" style="padding:20px;display:flex;flex-direction:column;gap:14px">' +
                '<label style="display:block"><span style="font-size:13px;font-weight:600">Nombre completo</span>' +
                  '<input id="fc-mp-nombre" type="text" required placeholder="Tu nombre y apellido" ' +
                  'style="width:100%;margin-top:6px;padding:11px;border:1px solid var(--linea);border-radius:10px;font:inherit;font-size:14px"></label>' +
                '<label style="display:block"><span style="font-size:13px;font-weight:600">Teléfono</span> ' +
                  '<span style="font-size:12.5px;color:var(--texto-tenue)">(opcional)</span>' +
                  '<input id="fc-mp-telefono" type="tel" placeholder="Ej. 998 123 4567" ' +
                  'style="width:100%;margin-top:6px;padding:11px;border:1px solid var(--linea);border-radius:10px;font:inherit;font-size:14px"></label>' +
                '<label style="display:block"><span style="font-size:13px;font-weight:600">Correo</span>' +
                  '<input id="fc-mp-correo" type="text" readonly class="campo-solo-lectura" ' +
                  'style="width:100%;margin-top:6px;padding:11px;border:1px solid var(--linea);border-radius:10px;font:inherit;font-size:14px">' +
                  '<span style="display:block;font-size:12px;color:var(--texto-tenue);margin-top:5px">' +
                  "Viene de tu acceso y no se cambia aquí.</span></label>" +
                '<div style="display:flex;gap:10px;margin-top:4px">' +
                  '<button type="button" class="fc-btn" id="fc-mp-cancelar" style="flex:1;justify-content:center;padding:11px">Cancelar</button>' +
                  '<button type="submit" class="fc-btn fc-btn--principal" id="fc-mp-guardar" style="flex:1;justify-content:center;padding:11px">Guardar</button>' +
                "</div>" +
              "</form></div>";
        document.body.appendChild(caja);

        document.getElementById("fc-mp-cancelar").addEventListener("click", cerrarModalPerfil);
        document.getElementById("fc-mp-form").addEventListener("submit", guardarPerfil);
    }

    /* Aceptación de los Términos y del Aviso de privacidad. Se pide una vez por versión de los documentos y no se puede
       cerrar sin aceptar (o cerrar sesión). El servidor guarda la constancia: versión, fecha, IP y equipo. */
    function pedirLegales(l) {
        return new Promise(function (listo) {
            var fecha = "";
            try { fecha = new Date(l.fecha + "T12:00:00").toLocaleDateString("es-MX", { day: "numeric", month: "long", year: "numeric" }); } catch (e) { /* sin fecha */ }
            var dlg = document.createElement("dialog");
            dlg.className = "fc-modal fc-modal--chica fc-legales";
            dlg.innerHTML = '<div class="fc-modal__cabeza"><div><h2>' + (l.primera ? "Términos y Aviso de privacidad" : "Actualizamos los Términos y el Aviso de privacidad") + "</h2>" +
                "<p>Versión " + esc(l.version) + (fecha ? " · " + esc(fecha) : "") + "</p></div></div>" +
                '<form class="fc-modal__cuerpo" novalidate>' +
                "<p>" + (l.primera ? "Para usar Fiscontable se requiere tu aceptación." : "Para seguir usando Fiscontable se requiere tu aceptación de la versión vigente.") + "</p>" +
                '<label class="fc-legales__casilla"><input type="checkbox" data-l="casilla"><span>He leído y acepto los ' +
                '<a href="/terminos/" target="_blank" rel="noopener">Términos y condiciones</a> y el ' +
                '<a href="/privacidad/" target="_blank" rel="noopener">Aviso de privacidad</a>.</span></label>' +
                '<p class="ui-ayuda ui-ayuda--error" data-l="error" hidden></p></form>' +
                '<div class="fc-modal__pie"><a class="ui-btn ui-btn--terciario ui-btn--36" href="' + API + '/cdn-cgi/access/logout">Cerrar sesión</a>' +
                '<button type="button" class="ui-btn ui-btn--primario ui-btn--36" data-l="ok" disabled>Continuar</button></div>';
            var q = function (k) { return dlg.querySelector('[data-l="' + k + '"]'); };
            dlg.addEventListener("cancel", function (e) { e.preventDefault(); });        // Esc no la cierra
            q("casilla").addEventListener("change", function () { q("ok").disabled = !q("casilla").checked; });
            q("ok").addEventListener("click", async function () {
                q("ok").disabled = true; q("error").hidden = true;
                try {
                    var r = await fetch(API + "/api/mi-perfil/legales", { method: "POST", credentials: "include",
                        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acepto: true, version: l.version }) });
                    if (!r.ok) throw new Error(await window.Fiscontable.leerError(r));
                    if (perfilActual && perfilActual.legales) perfilActual.legales.pendiente = false;
                    try { dlg.close(); } catch (x) { /* nada */ }
                    dlg.remove(); listo(true);
                } catch (e) {
                    q("error").textContent = e.message || "No se pudo guardar. Intenta de nuevo."; q("error").hidden = false;
                    q("ok").disabled = !q("casilla").checked;
                }
            });
            document.body.appendChild(dlg);
            dlg.showModal();
            q("casilla").focus();
        });
    }

    function abrirModalPerfil(esPrimeraVez) {
        if (!perfilActual) return;
        var caja = document.getElementById("fc-modal-perfil");
        document.getElementById("fc-menu").hidden = true;
        document.getElementById("fc-mp-nombre").value = perfilActual.nombre || "";
        document.getElementById("fc-mp-telefono").value = perfilActual.telefono || "";
        document.getElementById("fc-mp-correo").value = perfilActual.persona || perfilActual.correo || "";
        document.getElementById("fc-mp-titulo").textContent = esPrimeraVez ? "Te damos la bienvenida" : "Mi perfil";
        document.getElementById("fc-mp-sub").textContent = esPrimeraVez
            ? "Sólo falta tu nombre para personalizar tu espacio. Lo puedes cambiar después."
            : "Actualiza tus datos de contacto.";
        document.getElementById("fc-mp-cancelar").style.display = esPrimeraVez ? "none" : "";
        caja.dataset.noCerrable = esPrimeraVez ? "true" : "false";
        caja.classList.add("modal-active");
        document.getElementById("fc-mp-nombre").focus();
    }

    function cerrarModalPerfil() {
        document.getElementById("fc-modal-perfil").classList.remove("modal-active");
    }

    async function guardarPerfil(e) {
        e.preventDefault();
        var boton = document.getElementById("fc-mp-guardar");
        boton.disabled = true;
        boton.textContent = "Guardando…";
        try {
            var resp = await fetch(API + "/api/mi-perfil", {
                method: "PUT",
                credentials: "include",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    nombre: document.getElementById("fc-mp-nombre").value.trim(),
                    telefono: document.getElementById("fc-mp-telefono").value.trim()
                })
            });
            if (!resp.ok) { aviso("No se pudo guardar tu perfil. Intenta de nuevo."); return; }
            // 20-nov-2026 (el dueño, primera entrada de un invitado al despacho): el PUT contesta el perfil «pelón», sin la
            // invitación ni el espacio del despacho; pintarlo tal cual mostraba «Tu acceso venció» hasta dar F5.
            // Se vuelve a pedir el perfil completo (el mismo de GET /api/mi-perfil).
            var anterior = promesaPerfil;
            promesaPerfil = null;
            var nuevo = await perfil();
            if (nuevo && nuevo._error) { promesaPerfil = anterior; nuevo = await anterior; }
            pintarPerfil(nuevo);
            cerrarModalPerfil();
        } catch (err) {
            aviso("No se pudo guardar tu perfil. Revisa tu conexión e intenta de nuevo.");
        } finally {
            boton.disabled = false;
            boton.textContent = "Guardar";
        }
    }

    function perfil() {
        if (!promesaPerfil) {
            promesaPerfil = (async function () {
                try {
                    var resp = await fetch(API + "/api/mi-perfil", { credentials: "include" });
                    if (resp.status === 401 || resp.status === 403) {
                        // Sesión cerrada por el administrador o tope de sesiones: el servidor dice el motivo
                        var motivo = "";
                        try { motivo = (await resp.json()).detail || ""; } catch (e) { /* sin cuerpo */ }
                        if (/cerró el administrador|ya está abierta en/i.test(motivo)) return { _error: "bloqueada", motivo: motivo };
                        if (cierreDelServidor(motivo)) return { _error: "cerrada", horas: cierreDelServidor(motivo) };   // 21-dic-2026
                        return { _error: "sesion" };
                    }
                    if (!resp.ok) return { _error: "servidor" };
                    return aplicarVerComo(await resp.json());          // en «Ver como», la empresa y el mes elegidos en esta pestaña
                } catch (e) {
                    return { _error: "conexion" };
                }
            })();
        }
        return promesaPerfil;
    }

    function vigencia(p) {
        if (!p.activo) return "Desactivado";
        if (invitacionPendiente(p)) return "Invitación pendiente";
        if (!p.fecha_expira) return "Sin vencimiento";
        var f = new Date(p.fecha_expira);
        var texto = f.toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" });
        return p.expirado ? "Venció el " + texto : "Hasta " + texto;
    }

    function pintarPerfil(p) {
        perfilActual = p;
        var nombre = p.nombre || (p.persona || p.correo || "").split("@")[0] || "Tu cuenta";

        document.getElementById("fc-avatar").textContent = nombre.charAt(0).toUpperCase();
        ponerFoto(p.foto);
        document.getElementById("fc-nombre-corto").textContent = nombre.split(" ")[0];
        document.getElementById("fc-menu-nombre").textContent = p.nombre || "Sin nombre";
        document.getElementById("fc-menu-correo").textContent = p.persona || p.correo || "";
        document.getElementById("fc-menu-telefono").textContent = p.telefono || "Sin teléfono";
        document.getElementById("fc-menu-plan").textContent = p.rol || "—";
        document.getElementById("fc-menu-vigencia").textContent = vigencia(p);
        var filaCreditos = document.querySelector(".fc-menu__creditos");
        if (filaCreditos) filaCreditos.hidden = !verModulo({ reservado: "documentos" });      // los créditos son de Documentos
        document.getElementById("fc-menu-creditos").textContent = p.creditos == null ? "—" : Number(p.creditos).toLocaleString("es-MX");

        // Configuración la ven todos; la parte de Administración solo el admin (adentro de Configuración)
        pintarLetreros(p);
        avisoReinicio(p.reinicio);
        pintarEspacio(p);
        pintarEmpresa();
        pintarPeriodo();

        guardarBarra();
        if (invitacionPendiente(p)) {
            /* la invitación (letrero + ventana) va en lugar del aviso de acceso vencido */
            avisoDeAcceso(null);
        } else if (p.solo_lectura && p.sin_agente && !p.viendo_como) {
            avisoDeAcceso("Conecta tu PC con Fiscontable Agente para hacer trámites y cambios. Mientras tanto puedes consultar toda tu información.",
                [{ texto: "Conectar esta PC", href: "/agente/", mismaPestana: true }]);
        } else if (p.viendo_como) {
            // 22-nov-2026 (auditoría despacho-1): antes decía «Tu acceso venció…» aunque la cuenta estuviera vigente
            avisoDeAcceso(p.vigente === false ? "Vista de solo lectura. La licencia de esta cuenta venció: así la ve la persona."
                : "Vista de solo lectura: así ve Fiscontable esta persona. Puedes ver y descargar; para hacer cambios, sal de «Ver como».");
        } else if (p.despacho_suspendido) {
            avisoDeAcceso(p.despacho_suspendido.texto);       // 22-nov-2026 (auditoría despacho-9): no «venció»: lo suspendió el titular
        } else if (soloConsulta(p)) {
            avisoDeAcceso(MOTIVO_SOLO_CONSULTA);
        } else if (p.solo_lectura) {
            avisoDeAcceso(p.espacio && p.espacio.tipo === "despacho"
                ? "La licencia del despacho venció. Puedes consultar, pero no generar documentos. " + nombreTitular(p).charAt(0).toUpperCase() + nombreTitular(p).slice(1) + " es quien la renueva."
                : "Tu acceso venció. Puedes consultar tu directorio, pero no generar documentos. Contacta al administrador para renovarlo.");
        } else {
            avisoDeAcceso(null);
        }
        // Primer ingreso: pedimos el nombre una sola vez, caiga donde caiga.
        if (p.legales && p.legales.pendiente && window.top === window.self && !p.pantalla_bloqueada) {
            pedirLegales(p.legales).then(function () { if (!p.perfil_completo) abrirModalPerfil(true); });
        } else if (!p.perfil_completo) abrirModalPerfil(true);
        // PIN obligatorio: quien no tiene, lo crea al entrar (después de los Términos y su nombre)
        if (p.bloqueo && !p.bloqueo.tiene_pin && !p.viendo_como && !p.es_revision && !p.pantalla_bloqueada && window.top === window.self &&
            !document.documentElement.classList.contains("fc-incrustado")) {
            (function esperar() {
                if (document.querySelector("dialog[open]")) { setTimeout(esperar, 800); return; }   // primero Términos o nombre
                pedirPinObligatorio();
            })();
        }
        pedirInvitacion(p);
        try {
            var recien = sessionStorage.getItem("fc-invitacion-aceptada");
            if (recien) { sessionStorage.removeItem("fc-invitacion-aceptada"); brindis("Ya estás en el despacho <b>" + esc(recien) + "</b>"); }
        } catch (er) { /* sin almacenamiento */ }
        pintarLateral();
        prepararBloqueo(p);
        vigilarChipEmpresa();
        nombreCelular();
        pintarVerComo(p);
        vigilarSoloConsulta();
        pintarAmbiente(p);
        cargarTextos();
        cargarPlazos();
        esAdminActual = p.rol === "admin" && !p.viendo_como;
        programarConectaPc(p);            // 11-dic-2026: «Conecta tu PC» la primera vez (o sigue donde iba al cambiar de página)
        document.dispatchEvent(new CustomEvent("fc:perfil", { detail: p }));
    }


    /* ------------------------------------------------- exportar a Excel (G-12)
       Fiscontable.excel("Cancelaciones_RFC.xlsx", [{ hoja: "Historial", columnas: [{ titulo, clave, tipo: "fecha"|"moneda"|"texto" }], filas }])
       Encabezados en la primera fila, fechas e importes con su tipo (Excel los suma y ordena bien), anchos razonables. */
    var sheetjs = null;
    function cargarSheetJS() {
        if (window.XLSX) return Promise.resolve(window.XLSX);
        if (!sheetjs) sheetjs = new Promise(function (ok, mal) {
            var sc = document.createElement("script");
            sc.src = "/assets/js/terceros/xlsx.full.min.js";      // SheetJS 0.18.5: aquí solo ESCRIBE Excel
            sc.onload = function () { ok(window.XLSX); }; sc.onerror = function () { sheetjs = null; mal(new Error("No se pudo preparar el Excel. Revisa tu conexión.")); };
            document.head.appendChild(sc);
        });
        return sheetjs;
    }
    async function excel(nombre, hojas) {
        var X = await cargarSheetJS(), libro = X.utils.book_new();
        hojas.forEach(function (h) {
            var datos = [h.columnas.map(function (c) { return c.titulo; })].concat(h.filas.map(function (f) {
                return h.columnas.map(function (c) {
                    var v = f[c.clave];
                    if (v === null || v === undefined || v === "") return "";
                    if (c.tipo === "moneda") return Number(v) || 0;
                    if (c.tipo === "fecha") { var d = new Date(String(v).length <= 10 ? v + "T12:00:00" : v); return isNaN(d) ? String(v) : d; }
                    return String(v);
                });
            }));
            var ws = X.utils.aoa_to_sheet(datos, { cellDates: true });
            ws["!cols"] = h.columnas.map(function (c) { return { wch: c.ancho || (c.tipo === "moneda" ? 14 : c.tipo === "fecha" ? 18 : 24) }; });
            h.columnas.forEach(function (c, j) {
                if (c.tipo !== "moneda" && c.tipo !== "fecha") return;
                for (var i = 1; i < datos.length; i++) {
                    var cel = ws[X.utils.encode_cell({ r: i, c: j })];
                    if (cel) cel.z = c.tipo === "moneda" ? "#,##0.00" : "dd/mm/yyyy hh:mm";
                }
            });
            X.utils.book_append_sheet(libro, ws, (h.hoja || "Hoja1").slice(0, 31));
        });
        X.writeFile(libro, nombre);
    }

    /* ------------------------------------------------- foto de perfil (M-20): se pide con la sesión y se muestra en el avatar */
    var fotoActual = null, fotoUrl = null, esAdminActual = false;
    // La foto también se guarda en este navegador (256 px): así la pantalla de bloqueo la muestra aunque, ya bloqueada,
    // el servidor no la entregue. Se borra al cerrar sesión.
    function fotoGuardada() { try { return JSON.parse(localStorage.getItem("fc-foto") || "null"); } catch (e) { return null; } }
    function mostrarFoto(url) {
        var av = document.getElementById("fc-avatar"), enMenu = document.getElementById("fc-menu-foto");
        fotoUrl = url;
        if (enMenu) {                                   // la del menú de la cuenta (23-nov-2026): se pica y se abre en grande
            enMenu.hidden = !url;
            enMenu.innerHTML = url ? '<img src="' + url + '" alt="">' : "";
        }
        if (!av) return;
        if (url) { av.innerHTML = '<img src="' + url + '" alt="">'; av.classList.add("fc-avatar--foto"); }
        else { av.classList.remove("fc-avatar--foto"); av.textContent = ((perfilActual && (perfilActual.nombre || perfilActual.correo)) || "·").charAt(0).toUpperCase(); }
    }

    /* 23-nov-2026 (fotos del equipo): ver una foto en grande. El visor vive en assets/js/visor-foto.js (uno solo para Mi
       despacho, Mi perfil y este menú); aquí solo se carga la primera vez que se usa. Fiscontable.verFoto({ titulo, sub,
       ruta, previa, volverA }) — ver ese archivo. */
    var cargaVisor = null;
    function verFoto(o) {
        var FC = window.Fiscontable;
        if (FC.visorFoto) { FC.visorFoto(o); return; }
        if (!cargaVisor) cargaVisor = new Promise(function (ok, mal) {
            var sc = document.createElement("script");
            sc.src = "/assets/js/visor-foto.js?v=" + encodeURIComponent(FC.VERSION || "");
            sc.onload = ok; sc.onerror = mal;
            document.head.appendChild(sc);
        });
        cargaVisor.then(function () { if (FC.visorFoto) FC.visorFoto(o); },
                        function () { cargaVisor = null; brindis("No se pudo abrir la foto. Revisa tu conexión e inténtalo otra vez."); });
    }
    async function ponerFoto(version, forzar) {
        if (!document.getElementById("fc-avatar")) return;
        if (version === fotoActual && !forzar) { if (version && fotoUrl) mostrarFoto(fotoUrl); return; }
        fotoActual = version;
        var g = fotoGuardada();
        if (!version) { try { localStorage.removeItem("fc-foto"); } catch (e) { /* nada */ } mostrarFoto(null); return; }
        if (g && g.v === version && g.d) { mostrarFoto(g.d); return; }
        try {
            var r = await fetch(API + "/api/mi-perfil/foto?v=" + encodeURIComponent(version), { credentials: "include" });
            if (!r.ok) { if (g && g.d) mostrarFoto(g.d); return; }
            var blob = await r.blob();
            var datos = await new Promise(function (ok) { var l = new FileReader(); l.onload = function () { ok(l.result); }; l.onerror = function () { ok(null); }; l.readAsDataURL(blob); });
            if (datos) { try { localStorage.setItem("fc-foto", JSON.stringify({ v: version, d: datos })); } catch (e) { /* sin espacio */ } }
            mostrarFoto(datos || URL.createObjectURL(blob));
        } catch (e) { if (g && g.d) mostrarFoto(g.d); }
    }

    /* ------------------------------------------------- textos editables de la web (C-05)
       El admin cambia las guías de cada módulo (clave "ayuda.<módulo>", una línea por paso) y cualquier elemento con
       data-texto="clave". Se piden una vez por sesión del navegador (5 min) y se aplican encima de los de fábrica. */
    var textosWeb = {};
    /* ------------------------------------------------- plazos de guardado (C-01): lo que el admin configuró, no un número fijo
       Fiscontable.textoPlazo("xml_sin_registrar") → "7 días" · "1 año". Los elementos con data-plazo="clave" se llenan automáticamente. */
    var PLAZOS = { procesos: 7, descargas_sat: 30, documentos: 30, reutilizar_documento: 20, xml_sin_registrar: 7, declaraciones: 365, voucheo: 7, actividad: 90 };
    function textoPlazo(clave) {
        var n = PLAZOS[clave];
        if (!n) return "";
        if (n % 365 === 0) return (n / 365) + (n === 365 ? " año" : " años");
        return n + (n === 1 ? " día" : " días");
    }
    function pintarPlazos() { document.querySelectorAll("[data-plazo]").forEach(function (el) { var t = textoPlazo(el.dataset.plazo); if (t) el.textContent = t; }); }
    async function cargarPlazos() {
        try {
            var r = await fetch(API + "/api/plazos", { credentials: "include" });
            if (r.ok) { var d = await r.json(); Object.keys(d.dias || {}).forEach(function (k) { PLAZOS[k] = d.dias[k]; }); }
        } catch (e) { /* se quedan los de fábrica */ }
        pintarPlazos();
    }

    async function cargarTextos() {
        try {
            var guardado = JSON.parse(sessionStorage.getItem("fc-textos") || "null");
            if (guardado && Date.now() - guardado.t < 300000) textosWeb = guardado.d;
            else {
                var r = await fetch(API + "/api/textos", { credentials: "include" });
                if (r.ok) { textosWeb = await r.json(); sessionStorage.setItem("fc-textos", JSON.stringify({ t: Date.now(), d: textosWeb })); }
            }
        } catch (e) { textosWeb = {}; }
        Object.keys(textosWeb).forEach(function (k) {
            if (k.indexOf("ayuda.") === 0) AYUDA[k.slice(6)] = textosWeb[k].split("\n").map(function (x) { return x.trim(); }).filter(Boolean);
        });
        document.querySelectorAll("[data-texto]").forEach(function (el) { if (textosWeb[el.dataset.texto]) el.textContent = textosWeb[el.dataset.texto]; });
    }
    async function editarTexto(claveTexto, actual, alGuardar) {
        var nuevo = prompt("Nuevo texto (una línea por paso). Déjalo vacío para regresar al de fábrica:", actual);
        if (nuevo === null) return;
        try {
            var r = await fetch(API + "/api/admin/textos/" + encodeURIComponent(claveTexto), { method: "PUT", credentials: "include",
                headers: { "Content-Type": "application/json" }, body: JSON.stringify({ texto: nuevo.replace(/ · /g, "\n") }) });
            if (!r.ok) throw new Error(await window.Fiscontable.leerError(r));
            sessionStorage.removeItem("fc-textos");
            brindis("Texto guardado. Se ve al recargar la página.");
            if (alGuardar) alGuardar();
        } catch (e) { brindis(esc(e.message)); }
    }

    /* ------------------------------------------------- ambiente de pruebas: letrero fijo para no confundirlo con la web real */
    function pintarAmbiente(p) {
        var enPruebas = window.Fiscontable.PRUEBAS || (p && p.ambiente === "pruebas");
        document.documentElement.classList.toggle("fc-ambiente-pruebas", !!enPruebas);
        // Dentro de un marco (Configuración muestra Administración en uno) el letrero ya lo pone la página de afuera
        var enMarco = false;
        try { enMarco = window.top !== window.self; } catch (e) { enMarco = true; }
        if (!enPruebas || enMarco || document.getElementById("fc-ambiente")) return;
        var c = document.createElement("div");
        c.id = "fc-ambiente"; c.className = "fc-ambiente"; c.setAttribute("role", "status");
        c.innerHTML = "<b>Ambiente de pruebas</b><span>Copia de tus datos · Facturar sin valor fiscal · no se presenta ni se cancela nada</span>" +
            '<a href="https://fiscontable.app/">Ir a la web real</a>';
        document.body.appendChild(c);
        if (p && p.ambiente !== "pruebas") c.classList.add("fc-ambiente--ojo"), c.querySelector("span").textContent = "⚠ El servidor no está en modo pruebas: revisa FISCONTABLE_MODO_PRUEBAS";
    }

    /* ------------------------------------------------- «Ver como» (N-04): letrero fijo mientras el admin ve como otro usuario */
    function pintarVerComo(p) {
        var vc = p && p.viendo_como, caja = document.getElementById("fc-ver-como");
        document.documentElement.classList.toggle("fc-viendo-como", !!vc);
        if (!vc) { if (caja) caja.remove(); return; }
        if (!caja) {
            caja = document.createElement("div");
            caja.id = "fc-ver-como"; caja.className = "fc-ver-como"; caja.setAttribute("role", "status");
            document.body.appendChild(caja);
        }
        var hasta = new Date(vc.hasta + (String(vc.hasta).length <= 19 ? "Z" : "")).toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" });
        caja.innerHTML = ico(D.persona, 2) + "<span>Estás viendo como <b>" + esc(vc.correo) + "</b> · solo lectura · hasta las " + esc(hasta) + "</span>" +
            '<button type="button" class="ui-btn ui-btn--secundario ui-btn--28" id="fc-ver-como-salir">Salir</button>';
        document.getElementById("fc-ver-como-salir").addEventListener("click", async function () {
            this.disabled = true;
            try { await fetch(API + "/api/admin/ver-como/salir", { method: "POST", credentials: "include" }); } catch (e) { /* nada */ }
            location.href = "/admin/";
        });
    }

    /* ------------------------------------------------- bloque de estado de un documento (G-08)
       Fiscontable.bloqueEstado({ icono: "documento", tono: "ok"|"aviso"|"error"|"", titulo, detalle,
                                  acciones: [{ id, texto, primario }] })  → HTML. Reemplaza los anuncios verdes sueltos. */
    function bloqueEstado(o) {
        return '<div class="ui-bloque' + (o.tono ? " ui-bloque--" + o.tono : "") + '">' +
            '<span class="ui-bloque__icono">' + ico(D[o.icono] || D.documento, 1.7) + "</span>" +
            '<div class="ui-bloque__texto"><b>' + esc(o.titulo) + "</b>" + (o.detalle ? "<span>" + esc(o.detalle) + "</span>" : "") + "</div>" +
            '<div class="ui-bloque__acciones">' + (o.acciones || []).map(function (a) {
                return '<button type="button" class="ui-btn ' + (a.primario ? "ui-btn--primario" : "ui-btn--secundario") + ' ui-btn--32" id="' + esc(a.id) + '">' + esc(a.texto) + "</button>";
            }).join("") + "</div></div>";
    }

    /* ------------------------------------------------- enviar por correo (G-14)
       Fiscontable.enviarCorreo({ titulo: "Enviar constancia", ruta: "/api/documentos/enviar", datos: {rfc, tipo}, para: "",
                                  enlaces: "/api/declaraciones/enlaces" })
       Pide a quién y un mensaje opcional; el servidor manda el archivo por el canal de la cuenta.
       4-dic-2026 (pase 49 CE, el dueño: «Agregar Cortar enlace»): con `enlaces` (la ruta de los enlaces vivos de ese módulo), el
       aviso de «va un enlace» trae «Cortar enlace» y, abajo del formulario, la lista corta de los que siguen funcionando, cada uno
       con «Cortar enlace» (pregunta antes; el enlace deja de servir y el ZIP se borra, como «Revocar» en Envíos). */
    var dlgCorreo = null;
    function fechaEnlace(iso) {
        // el servidor da UTC sin zona y con microsegundos (isoformat); Safari no siempre lee más de 3 decimales (revisión 4-dic-2026)
        var s = String(iso || "").replace(/(\.\d{3})\d+/, "$1");
        var d = new Date(s + (s && !/(Z|[+-]\d\d:?\d\d)$/.test(s) ? "Z" : ""));
        return isNaN(d) ? "" : d.toLocaleDateString("es-MX", { day: "numeric", month: "short" }).replace(/\.$/, "");
    }
    function pintarEnlaces(lista) {
        var caja = dlgCorreo.querySelector(".fc-correo-enlaces"), antes = caja.querySelector("details");
        lista = lista || [];
        if (!lista.length) { caja.hidden = true; caja.innerHTML = ""; return; }
        caja.innerHTML = '<details' + (antes && antes.open ? " open" : "") + "><summary>Enlaces enviados que siguen funcionando (" + lista.length + ")</summary><ul>" +
            lista.map(function (x) {
                var datos = [(x.para || []).join(", "), x.peso, "vence el " + fechaEnlace(x.vence),
                             x.descargas === 1 ? "1 descarga" : (x.descargas || 0) + " descargas", x.quien ? "lo mandó " + x.quien : ""];
                return '<li><div class="fc-correo-enlace__texto"><b>' + esc(x.titulo) + "</b><span>" + esc(datos.filter(Boolean).join(" · ")) + "</span></div>" +
                    '<button type="button" class="ui-btn ui-btn--terciario ui-btn--28" data-cortar="' + esc(x.id) + '">Cortar enlace</button></li>';
            }).join("") + "</ul></details>";
        caja.hidden = false;
    }
    async function cargarEnlaces(op) {
        if (!op.enlaces) { pintarEnlaces([]); return; }
        try {
            var r = await fetch(API + op.enlaces, { credentials: "include" });
            if (!r.ok) return;
            var d = await r.json();
            if (dlgCorreo._op === op) pintarEnlaces(d.enlaces);
        } catch (e) { /* sin la lista: el envío sigue igual */ }
    }
    async function cortarEnlace(op, id) {
        var si = await confirmar({ titulo: "¿Cortar el enlace?", si: "Cortar enlace", peligro: true,
                                   texto: "El enlace deja de funcionar para quien lo recibió y el ZIP se borra. Lo que ya bajó no cambia." });
        if (!si) return null;
        var r = await fetch(API + op.enlaces + "/" + encodeURIComponent(id) + "/cortar", { method: "POST", credentials: "include" });
        if (!r.ok) throw new Error(await window.Fiscontable.leerError(r));
        return r.json();
    }
    function enviarCorreo(o) {
        if (!dlgCorreo) {
            dlgCorreo = document.createElement("dialog");
            dlgCorreo.className = "ui-modal";
            dlgCorreo.innerHTML = '<form method="dialog" class="ui-modal__cuerpo"><h3></h3>' +
                '<label class="fc-correo-campo">Para<input type="text" class="ui-input" name="para" placeholder="cliente@empresa.com, otro@empresa.com" required autocomplete="email"></label>' +
                '<label class="fc-correo-campo">Mensaje (opcional)<textarea class="ui-input" name="mensaje" rows="3" maxlength="1000"></textarea></label>' +
                '<p class="fc-correo-error" hidden></p><div class="fc-correo-enlaces" hidden></div></form>' +
                '<div class="ui-modal__cuerpo fc-correo-listo" role="status" hidden></div><div class="ui-modal__pie">' +
                '<button type="button" class="ui-btn ui-btn--secundario ui-btn--32" data-correo="no">Cancelar</button>' +
                '<button type="button" class="ui-btn ui-btn--primario ui-btn--32" data-correo="si">Enviar</button></div>';
            document.body.appendChild(dlgCorreo);
            dlgCorreo.addEventListener("click", async function (e) {
                var c = e.target.closest("[data-cortar]");
                if (c) {
                    var opC = dlgCorreo._op, enAviso = !!c.closest(".fc-correo-listo");
                    c.disabled = true;
                    try {
                        var hecho = await cortarEnlace(opC, c.dataset.cortar);
                        if (!hecho) return;
                        if (enAviso) {
                            dlgCorreo.querySelector(".fc-correo-listo").innerHTML = bloqueEstado({ icono: "sobre", titulo: "Enlace cortado",
                                detalle: "Ya no funciona para quien lo recibió y el ZIP se borró." });
                        } else brindis("Enlace cortado: ya no funciona para quien lo recibió.");
                        if (dlgCorreo._op === opC) pintarEnlaces(hecho.enlaces);
                    } catch (x) {
                        // revisión (4-dic-2026): el brindis queda detrás de la ventana abierta; el error va dentro de ella
                        var er = enAviso ? c.closest(".fc-correo-listo").querySelector(".fc-correo-error") : dlgCorreo.querySelector("form .fc-correo-error");
                        if (!er) { er = document.createElement("p"); er.className = "fc-correo-error"; c.closest(".fc-correo-listo").appendChild(er); }
                        er.textContent = x.message; er.hidden = false;
                    } finally { if (c.isConnected) c.disabled = false; }
                    return;
                }
                var b = e.target.closest("[data-correo]"); if (!b) return;
                if (b.dataset.correo === "no" || b.dataset.correo === "listo") { dlgCorreo.close(); return; }
                var f = dlgCorreo.querySelector("form"), err = dlgCorreo.querySelector(".fc-correo-error"), op = dlgCorreo._op;
                // 22-nov-2026 (barrido de botones): con «Para» vacío solo movía el cursor, sin decir nada; ahora lo dice
                if (!f.para.value.trim()) { err.textContent = "Escribe al menos un correo en «Para»."; err.hidden = false; f.para.focus(); return; }
                b.disabled = true; err.hidden = true;
                try {
                    var r = await fetch(API + op.ruta, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
                        body: JSON.stringify(Object.assign({}, op.datos, { para: f.para.value.trim(), mensaje: f.mensaje.value })) });
                    if (!r.ok) throw new Error(await window.Fiscontable.leerError(r));
                    var d = {}; try { d = await r.json(); } catch (x2) { /* sin cuerpo */ }
                    // 4-dic-2026 (pase 49 W, el dueño: «si son más megas solo un link»): si el ZIP no cupo adjunto, el correo llevó
                    // un enlace; la ventana se queda con el aviso del servidor («El archivo pesa 23 MB: en el correo va un enlace…»)
                    if (d && d.aviso) {
                        var listo = dlgCorreo.querySelector(".fc-correo-listo");
                        listo.innerHTML = bloqueEstado({ icono: "sobre", tono: "ok", titulo: "Enviado a " + f.para.value.trim(), detalle: d.aviso,
                            acciones: d.enlace_id && op.enlaces ? [{ id: "fc-correo-cortar", texto: "Cortar enlace" }] : [] });
                        var bc = listo.querySelector("#fc-correo-cortar");
                        if (bc) { bc.dataset.cortar = d.enlace_id; bc.className = "ui-btn ui-btn--terciario ui-btn--32"; }
                        listo.hidden = false; f.hidden = true;
                        dlgCorreo.querySelector('[data-correo="no"]').hidden = true;
                        b.textContent = "Listo"; b.dataset.correo = "listo";
                        return;
                    }
                    dlgCorreo.close();
                    brindis("Enviado a " + esc(f.para.value.trim()) + ".");
                } catch (x) { err.textContent = x.message; err.hidden = false; }
                finally { b.disabled = false; }
            });
        }
        dlgCorreo._op = o;
        dlgCorreo.querySelector("h3").textContent = o.titulo || "Enviar por correo";
        var f = dlgCorreo.querySelector("form");
        f.para.value = o.para || ""; f.mensaje.value = "";
        dlgCorreo.querySelector(".fc-correo-error").hidden = true;
        // 4-dic-2026 (pase 49 W): de vuelta al formulario si la vez anterior se quedó con el aviso del enlace
        var si = dlgCorreo.querySelector('[data-correo="si"], [data-correo="listo"]');
        si.textContent = "Enviar"; si.dataset.correo = "si";
        f.hidden = false; dlgCorreo.querySelector(".fc-correo-listo").hidden = true;
        dlgCorreo.querySelector('[data-correo="no"]').hidden = false;
        pintarEnlaces([]);
        cargarEnlaces(o);
        dlgCorreo.showModal();
        f.para.focus();
    }

    /* ------------------------------------------------- detalle de un CFDI en panel lateral (G-07)
       Fiscontable.verCfdi(rfc, uuid, lista) abre el detalle de siempre (/herramientas/xml/detalle/) en un panel a la
       derecha, sin salir de la tabla. lista = uuids en el orden en que se ven: ← y → (o los botones) pasan a la
       anterior o la siguiente. Cualquier enlace a ese detalle en la página abre el panel (Ctrl/Cmd+clic, en pestaña).
       23-nov-2026, el dueño (decisión E del Avance 1): con Ctrl/Cmd/Shift o clic medio (el evento que llega o window.event,
       así sirve a todas las tablas que ya la llaman desde su clic) la factura se abre en OTRA PESTAÑA; también si hay un
       diálogo encima (p. ej. Posibles duplicados), porque taparía el panel. */
    var cfdiPanel = null;
    function verCfdi(rfc, uuid, lista, desde, ev) {
        if (!rfc || !uuid) return;
        if (aOtraPestana(ev || window.event) || modalAbierto()) { abrirPestana(urlFactura(rfc, uuid, desde)); return; }
        if (!cfdiPanel) {
            var d = document.createElement("aside");
            d.className = "fc-cfdi"; d.setAttribute("aria-label", "Detalle de la factura"); d.hidden = true;
            d.innerHTML = '<div class="fc-cfdi__cabeza"><b>Factura</b><span class="fc-cfdi__pos"></span>' +
                '<button type="button" class="ui-icono-btn" data-cfdi="ant" aria-label="Anterior (←)" title="Anterior (←)">' + ico(D.flecha, 2).replace("<svg ", '<svg style="transform:rotate(180deg)" ') + "</button>" +
                '<button type="button" class="ui-icono-btn" data-cfdi="sig" aria-label="Siguiente (→)" title="Siguiente (→)">' + ico(D.flecha, 2) + "</button>" +
                '<a class="ui-btn ui-btn--terciario ui-btn--28" data-cfdi="pestana" target="_blank" rel="noopener" title="Abrir la factura en otra pestaña">Abrir factura</a>' +
                '<button type="button" class="ui-icono-btn" data-cfdi="cerrar" aria-label="Cerrar (Esc)" title="Cerrar (Esc)">' + ico(D.cerrar, 2) + "</button></div>" +
                '<iframe class="fc-cfdi__marco" title="Detalle de la factura"></iframe>';
            document.body.appendChild(d);
            cfdiPanel = { el: d, marco: d.querySelector("iframe"), lista: [], i: -1, rfc: "" };
            d.addEventListener("click", function (e) {
                var b = e.target.closest("[data-cfdi]"); if (!b) return;
                if (b.dataset.cfdi === "cerrar") cerrarCfdi();
                else if (b.dataset.cfdi === "ant") moverCfdi(-1);
                else if (b.dataset.cfdi === "sig") moverCfdi(1);
            });
            var teclas = function (e) {
                if (d.hidden || e.target.closest && e.target.closest("input, textarea, select")) return;
                if (e.key === "Escape") cerrarCfdi(); else if (e.key === "ArrowLeft") moverCfdi(-1); else if (e.key === "ArrowRight") moverCfdi(1);
            };
            document.addEventListener("keydown", teclas);
            cfdiPanel.marco.addEventListener("load", function () { try { cfdiPanel.marco.contentWindow.document.addEventListener("keydown", teclas); } catch (err) { /* otro origen */ } });
        }
        var P = cfdiPanel;
        P.desde = desde || "";       // el módulo desde el que se abre (marcas, cancelaciones…): el detalle no ofrece ir a él
        P.rfc = rfc; P.lista = (lista && lista.length) ? lista : [uuid]; P.i = Math.max(0, P.lista.indexOf(uuid));
        if (P.lista.indexOf(uuid) === -1) { P.lista = [uuid]; P.i = 0; }
        pintarCfdi();
        P.el.hidden = false;
        document.documentElement.classList.add("fc-con-cfdi");
    }
    function pintarCfdi() {
        var P = cfdiPanel, uuid = P.lista[P.i], url = "/herramientas/xml/detalle/?rfc=" + encodeURIComponent(P.rfc) + "&uuid=" + encodeURIComponent(uuid);
        P.marco.src = url + "&incrustado=1" + (P.desde ? "&desde=" + encodeURIComponent(P.desde) : "");
        P.el.querySelector('[data-cfdi="pestana"]').href = url;
        P.el.querySelector(".fc-cfdi__pos").textContent = P.lista.length > 1 ? (P.i + 1) + " de " + P.lista.length : "";
        P.el.querySelector('[data-cfdi="ant"]').disabled = P.i <= 0;
        P.el.querySelector('[data-cfdi="sig"]').disabled = P.i >= P.lista.length - 1;
    }
    function moverCfdi(paso) {
        var P = cfdiPanel; if (!P || P.el.hidden) return;
        var n = P.i + paso; if (n < 0 || n >= P.lista.length) return;
        P.i = n; pintarCfdi();
    }
    function cerrarCfdi() {
        if (!cfdiPanel || cfdiPanel.el.hidden) return;
        cfdiPanel.el.hidden = true; cfdiPanel.marco.src = "about:blank";
        document.documentElement.classList.remove("fc-con-cfdi");
    }
    /* ------------------------------------------------- panel lateral de detalle (G-07, la misma pieza en todos los módulos)
       Fiscontable.panel({ titulo: "Solicitud", lista: [filas en el orden en que se ven], i: posición,
                           pintar: function (fila, cuerpo) { cuerpo.innerHTML = "…" } })
       Misma cabeza que el detalle de un CFDI: anterior/siguiente (← →), cerrar (Esc). Regresa { cerrar, repintar }. */
    var panelGen = null;
    function panel(o) {
        if (!panelGen) {
            var d = document.createElement("aside");
            d.className = "fc-cfdi fc-cfdi--panel"; d.hidden = true; d.setAttribute("role", "dialog");
            d.innerHTML = '<div class="fc-cfdi__cabeza"><b class="fc-panel__titulo"></b><span class="fc-cfdi__pos"></span>' +
                '<button type="button" class="ui-icono-btn" data-pnl="ant" aria-label="Anterior (←)" title="Anterior (←)">' + ico(D.flecha, 2).replace("<svg ", '<svg style="transform:rotate(180deg)" ') + "</button>" +
                '<button type="button" class="ui-icono-btn" data-pnl="sig" aria-label="Siguiente (→)" title="Siguiente (→)">' + ico(D.flecha, 2) + "</button>" +
                '<button type="button" class="ui-icono-btn" data-pnl="cerrar" aria-label="Cerrar (Esc)" title="Cerrar (Esc)">' + ico(D.cerrar, 2) + "</button></div>" +
                '<div class="fc-panel__cuerpo"></div>';
            document.body.appendChild(d);
            panelGen = { el: d, cuerpo: d.querySelector(".fc-panel__cuerpo"), o: null, i: 0 };
            d.addEventListener("click", function (e) {
                var b = e.target.closest("[data-pnl]"); if (!b) return;
                if (b.dataset.pnl === "cerrar") cerrarPanelGen(); else moverPanelGen(b.dataset.pnl === "ant" ? -1 : 1);
            });
            document.addEventListener("keydown", function (e) {
                if (d.hidden || (e.target.closest && e.target.closest("input, textarea, select")) || document.querySelector("dialog[open]")) return;
                if (e.key === "Escape") cerrarPanelGen(); else if (e.key === "ArrowLeft") moverPanelGen(-1); else if (e.key === "ArrowRight") moverPanelGen(1);
            });
        }
        cerrarCfdi();
        var P = panelGen;
        P.o = o; P.i = Math.max(0, Math.min((o.lista || [null]).length - 1, o.i || 0));
        pintarPanelGen();
        P.el.hidden = false;
        document.documentElement.classList.add("fc-con-cfdi");
        return { cerrar: cerrarPanelGen, repintar: function () { if (!panelGen.el.hidden) pintarPanelGen(); } };
    }
    function pintarPanelGen() {
        var P = panelGen, lista = P.o.lista || [];
        P.el.querySelector(".fc-panel__titulo").textContent = P.o.titulo || "Detalle";
        P.el.querySelector(".fc-cfdi__pos").textContent = lista.length > 1 ? (P.i + 1) + " de " + lista.length : "";
        P.el.querySelector('[data-pnl="ant"]').disabled = P.i <= 0;
        P.el.querySelector('[data-pnl="sig"]').disabled = P.i >= lista.length - 1;
        P.cuerpo.scrollTop = 0;
        P.o.pintar(lista[P.i], P.cuerpo);
    }
    function moverPanelGen(paso) {
        var P = panelGen; if (!P || P.el.hidden) return;
        var n = P.i + paso; if (n < 0 || n >= (P.o.lista || []).length) return;
        P.i = n; pintarPanelGen();
    }
    function cerrarPanelGen() {
        if (!panelGen || panelGen.el.hidden) return;
        panelGen.el.hidden = true; panelGen.cuerpo.innerHTML = "";
        document.documentElement.classList.remove("fc-con-cfdi");
    }

    // Enlaces al detalle en cualquier módulo: panel lateral (con modificador o clic medio, pestaña como siempre).
    // 23-nov-2026 (decisión E): los que dicen «en otra pestaña» (target, como «Ver factura» de Conciliación o «Ver CFDI» del
    // Buzón) ya no se vuelven panel: abren su pestaña. El folio de Marcas fiscales y de Cancelaciones no lleva target: con el
    // clic sigue abriendo el mini detalle, como en las demás tablas (revisión del 24-nov-2026).
    document.addEventListener("click", function (e) {
        if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
        var a = e.target.closest && e.target.closest('a[href*="/herramientas/xml/detalle/"]');
        if (!a || (a.target && a.target !== "_self") || a.closest(".fc-cfdi") || document.documentElement.classList.contains("fc-incrustado")) return;
        var u = new URL(a.href, location.href), rfc = u.searchParams.get("rfc"), uuid = u.searchParams.get("uuid");
        if (!rfc || !uuid) return;
        e.preventDefault();
        var lista = [].slice.call(document.querySelectorAll('a[href*="/herramientas/xml/detalle/"]')).map(function (x) {
            try { return new URL(x.href, location.href).searchParams.get("uuid"); } catch (err) { return null; }
        }).filter(function (x, i, arr) { return x && arr.indexOf(x) === i; });
        verCfdi(rfc, uuid, lista, u.searchParams.get("desde"));
    });

    /* 23-nov-2026, el dueño (decisión E del Avance 1): «la factura en otra pestaña», UNA regla para todas las tablas de
       facturas. El folio es un enlace real a la página del detalle (urlFactura / ligaFactura; tabla.js lo pone con la opción
       ligaFila y Administración de XML al pintar). En un renglón que trae ese enlace:
         · Ctrl/Cmd/Shift + clic o clic medio, en el folio o en cualquier parte del renglón → la factura en OTRA PESTAÑA
           (en el folio la abre el navegador; también sirve su «Abrir enlace en una pestaña nueva»);
         · clic normal → lo de siempre (el mini detalle o el panel propio del módulo): el enlace del folio no navega.
       La casilla, los botones y los demás enlaces del renglón siguen haciendo lo suyo. */
    function urlFactura(rfc, uuid, desde) {
        return "/herramientas/xml/detalle/?rfc=" + encodeURIComponent(rfc || "") + "&uuid=" + encodeURIComponent(uuid || "") +
            (desde ? "&desde=" + encodeURIComponent(desde) : "");
    }
    function ligaFactura(url, html) { return url && html ? '<a class="fc-liga-factura" href="' + esc(url) + '">' + html + "</a>" : (html || ""); }
    function aOtraPestana(ev) {
        return !!ev && /^(click|auxclick|keydown)$/.test(ev.type || "") && !!(ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.button === 1);
    }
    function modalAbierto() { try { return !!document.querySelector("dialog:modal"); } catch (err) { return false; } }
    function abrirPestana(url) { window.open(url, "_blank", "noopener"); }
    function ligaDelRenglon(t) {
        var tr = t && t.closest ? t.closest("tr") : null;
        return tr ? tr.querySelector("a.fc-liga-factura") : null;
    }
    function hacePropio(t) {
        var a = t.closest("a[href]");
        return !!(t.closest("input, button, select, textarea, label, [data-dup]") || (a && !a.classList.contains("fc-liga-factura")));
    }
    document.addEventListener("click", function (e) {
        if (e.button !== 0 || !e.target.closest) return;
        var liga = ligaDelRenglon(e.target);
        if (!liga || hacePropio(e.target)) return;
        var enLiga = !!e.target.closest("a.fc-liga-factura");
        if (e.ctrlKey || e.metaKey || e.shiftKey) {
            e.stopPropagation();                                            // el renglón no abre además su panel
            // Ctrl/Cmd en el enlace: la pestaña la abre el navegador. Shift en el enlace (Chrome abriría una VENTANA) y
            // cualquier modificador en el resto del renglón: la abrimos aquí, en pestaña (revisión del 24-nov-2026)
            if (!enLiga || (e.shiftKey && !e.ctrlKey && !e.metaKey)) { e.preventDefault(); abrirPestana(enLiga ? e.target.closest("a.fc-liga-factura").href : liga.href); }
            return;
        }
        if (enLiga) e.preventDefault();                                     // el renglón abre su mini detalle
    }, true);
    document.addEventListener("auxclick", function (e) {
        if (e.button !== 1 || !e.target.closest || e.target.closest("a[href]")) return;      // en un enlace lo hace el navegador
        var liga = ligaDelRenglon(e.target);
        if (!liga || hacePropio(e.target)) return;
        e.preventDefault(); abrirPestana(liga.href);
    });
    document.addEventListener("mousedown", function (e) {
        // sin el desplazamiento automático de la rueda (Windows), que se come el clic medio en el renglón
        if (e.button === 1 && e.target.closest && !e.target.closest("a[href]") && ligaDelRenglon(e.target)) e.preventDefault();
    });

    /* Una página que se ve dentro de un marco (el detalle de la factura en el panel lateral, Administración o un módulo
       dentro de Configuración): sus enlaces a OTRA página se abren en la página completa, no dentro del marco. Si no,
       el módulo aparece metido dentro de sí mismo (barra dentro de barra). */
    if (window.top !== window.self) {
        document.addEventListener("click", function (e) {
            if (e.defaultPrevented) return;
            var a = e.target.closest && e.target.closest("a[href]");
            if (!a || a.target || a.hasAttribute("download")) return;
            var h = a.getAttribute("href") || "";
            if (!h || h.charAt(0) === "#" || /^(javascript|blob|data|mailto|tel):/i.test(h)) return;
            var u;
            try { u = new URL(a.href, location.href); } catch (err) { return; }
            if (u.origin !== location.origin || u.pathname === location.pathname) return;     // mismo módulo: se queda en el marco
            u.searchParams.delete("incrustado"); u.searchParams.delete("dentro");
            e.preventDefault();
            try { window.top.location.href = u.href; } catch (err) { location.href = u.href; }
        });
    }

    /* ------------------------------------------------- «Cambiar empresa ▾» de los módulos (G-02; pase 49 D1)
       4-dic-2026 (el dueño eligió la opción A del tema 1): una sola forma en todos los módulos. El selector propio de cada
       módulo (su recuadro «Empresa · RFC», o el de comun/cambiar-empresa.js donde no tenía uno) se vuelve SIEMPRE el enlace
       verde «Cambiar empresa ▾» al final de la fila del título; en el celular lleva el nombre de la empresa con la que trabaja
       (la barra ahí solo enseña el edificio). Si el módulo trabaja con otra que no es la de la barra, debajo del título sale la
       franja fija «Trabajando con <b>Nombre</b> · RFC. No es tu empresa activa. Volver a <activa>». «Volver» usa el propio
       menú del módulo (el renglón de la empresa activa), así cada módulo regresa con su lógica de siempre. Al abrir el menú se
       le pone arriba un buscador (nombre o RFC). Antes (G-02) el enlace solo salía con la misma empresa; con otra se veía el
       recuadro, que repetía la empresa como un segundo selector. */
    var chipVigilado = null, chipCambiando = false;
    function partesChip() {
        var et = document.getElementById("empresa-etiqueta"), ti = document.getElementById("empresa-titulo");
        var boton = et && et.closest(".ctx-campo");
        if (!boton || !ti) return null;
        var caja = boton.parentElement, lista = caja ? caja.querySelector(".xml-menu__lista") : null;
        return { et: et, ti: ti, boton: boton, caja: caja, lista: lista };
    }
    function franjaOtra(c, rfc, nombre, activa) {
        var cabeza = c.caja.closest(".fc-cabeza, .mod-cabeza, .xml-cabeza, .vi-cabeza") || c.caja.parentElement;
        var f = document.getElementById("fc-otra");
        var oculto = c.caja.hidden || !!c.caja.closest("[hidden]") || getComputedStyle(c.caja).visibility === "hidden";
        if (!rfc || oculto) { if (f) f.hidden = true; return; }       // en «Todas mis empresas» no sale
        if (!f) {
            f = document.createElement("div");
            f.id = "fc-otra"; f.className = "fc-otra"; f.setAttribute("role", "status");
        }
        if (f.previousElementSibling !== cabeza && cabeza && cabeza.parentNode) cabeza.parentNode.insertBefore(f, cabeza.nextSibling);
        var nomActiva = activa.alias || activa.nombre || activa.rfc;
        f.innerHTML = "<span>Trabajando con <b>" + esc(nombre || rfc) + "</b>" + (nombre && nombre !== rfc ? " · " + esc(rfc) : "") +
            ". No es tu empresa activa.</span>" +
            '<button type="button" class="fc-otra__volver" data-volver="' + esc(activa.rfc) + '">Volver a ' + esc(nomActiva) + "</button>";
        f.hidden = false;
    }
    function volverActiva(rfc) {
        var c = partesChip();
        if (!c) return;
        if (typeof c.caja.fcVolver === "function") { c.caja.fcVolver(rfc); return; }
        var lista = c.lista;
        if (lista && lista.hidden) c.boton.click();          // el módulo pinta su menú al abrirlo
        var intentos = 0;
        (function buscar() {
            var b = lista && lista.querySelector('[data-rfc="' + rfc + '"], [data-empresa="' + rfc + '"]');
            if (b) { b.classList.remove("xml-activa"); b.click(); if (lista) lista.hidden = true; return; }
            if (++intentos < 30) { setTimeout(buscar, 80); return; }
            if (lista) lista.hidden = true;
            elegirEmpresa(rfc);                              // sin renglón en su menú: la barra avisa y el módulo se mueve solo
        })();
    }
    function buscadorChip(lista) {
        // (15-dic-2026) el menú que ya trae el buscador común (comun/buscar-empresas.js en modo menú: Retenciones y Administración
        // de XML) no lleva este otro encima
        if (!lista || lista.querySelector(".fc-ce__buscar") || lista._fcBus) return;
        var items = lista.querySelectorAll("[data-rfc], [data-empresa], [data-otra]");
        if (items.length < 2) return;
        var q = document.createElement("input");
        q.type = "search"; q.className = "fc-ce__buscar"; q.placeholder = "Buscar por nombre o RFC…"; q.setAttribute("autocomplete", "off");
        q.setAttribute("aria-label", "Buscar empresa");
        lista.insertBefore(q, lista.firstChild);
        var nada = document.createElement("p"); nada.className = "fc-ce__nada"; nada.textContent = "Ninguna empresa coincide."; nada.hidden = true;   // (pase 49) el mismo texto que el buscador común
        q.insertAdjacentElement("afterend", nada);
        var limpio = function (t) { return String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""); };
        q.addEventListener("click", function (e) { e.stopPropagation(); });
        q.addEventListener("input", function () {
            var t = limpio(q.value.trim()), hay = 0;
            lista.querySelectorAll("[data-rfc], [data-empresa], [data-otra]").forEach(function (b) {
                var fila = b.closest(".xml-otra__fila") || b, si = !t || limpio(b.textContent).indexOf(t) !== -1;
                fila.classList.toggle("fc-ce__oculto", !si);
                if (si) hay++;
            });
            nada.hidden = !!hay;
        });
        if (window.innerWidth > 700) setTimeout(function () { try { q.focus(); } catch (e) { /* nada */ } }, 0);
    }
    function revisarChipEmpresa() {
        var c = partesChip();
        if (!c || chipCambiando) return;
        var m = /Empresa · ([A-ZÑ&0-9]{12,13})/.exec(c.et.textContent || "");
        var activa = perfilActual && perfilActual.empresa_activa;
        if (!m) {                                                  // ya convertido, o el módulo todavía no tiene empresa
            // (revisión D1) el módulo escribió algo sin RFC («Empresa», «Elegir empresa»): ya no trabaja con la de antes; la franja
            // no puede seguir diciendo esa empresa
            if ((c.et.textContent || "").trim()) {
                delete c.boton.dataset.fcRfc; delete c.boton.dataset.fcNombre;
                var f0 = document.getElementById("fc-otra"); if (f0) f0.hidden = true;
                return;
            }
            if (c.boton.dataset.fcRfc && activa) {
                var otro = c.boton.dataset.fcRfc !== activa.rfc;
                franjaOtra(c, otro ? c.boton.dataset.fcRfc : null, c.boton.dataset.fcNombre, activa);
            }
            return;
        }
        chipCambiando = true;
        var rfc = m[1];
        var marca = c.ti.querySelector(".ctx-marca");
        var nombre = (c.ti.textContent.replace(marca ? marca.textContent : "", "") || "").trim() || rfc;
        c.boton.classList.add("ctx-campo--discreto");
        c.boton.classList.remove("ctx-campo--vacio");
        if (c.caja) c.caja.classList.add("fc-ce");
        c.boton.dataset.fcRfc = rfc; c.boton.dataset.fcNombre = nombre;
        c.boton.title = "Cambiar empresa (ahora: " + nombre + " · " + rfc + ")";
        c.et.textContent = "";
        c.ti.innerHTML = '<span class="fc-ce__txt">Cambiar empresa</span><span class="fc-ce__nombre">' + esc(nombre) + "</span>";
        franjaOtra(c, activa && rfc !== activa.rfc ? rfc : null, nombre, activa || {});
        chipCambiando = false;
    }
    function vigilarChipEmpresa() {
        revisarChipEmpresa();
        var c = partesChip();
        if (!c || chipVigilado === c.et) return;
        chipVigilado = c.et;
        new MutationObserver(function () { setTimeout(revisarChipEmpresa, 0); }).observe(c.et, { childList: true, characterData: true, subtree: true });
        if (c.lista) new MutationObserver(function () { if (!c.lista.hidden) buscadorChip(c.lista); }).observe(c.lista, { childList: true, attributes: true, attributeFilter: ["hidden"] });
    }
    window.addEventListener("fiscontable:empresa", function () { setTimeout(revisarChipEmpresa, 50); setTimeout(nombreCelular, 50); });
    document.addEventListener("click", function (e) {
        var v = e.target.closest && e.target.closest(".fc-otra__volver");
        if (v) volverActiva(v.dataset.volver);
    });
    /* (pase 49 D1, regla 4 del tema 1) Los módulos que solo usan la empresa de la barra (Visores, Validador) en computadora siguen
       igual; en el celular, donde la barra solo enseña el edificio, llevan el nombre debajo del título («Beta Servicios ▾»), que
       abre el selector de la barra. */
    var NOMBRE_EN_CELULAR = { visores: 1, validador: 1 };
    function nombreCelular() {
        if (!NOMBRE_EN_CELULAR[clave] || document.getElementById("empresa-etiqueta")) return;
        var h1 = document.querySelector("main .mod-cabeza h1, main .fc-cabeza h1");
        if (!h1) return;
        var e = perfilActual && perfilActual.empresa_activa, caja = document.getElementById("fc-ce-barra");
        if (!e) { if (caja) caja.hidden = true; return; }
        if (!caja) {
            caja = document.createElement("span");
            caja.id = "fc-ce-barra"; caja.className = "fc-ce fc-ce--barra";
            caja.innerHTML = '<button type="button" class="ctx-campo ctx-campo--discreto" aria-haspopup="menu"><span class="ctx-campo__texto"><strong></strong></span>' +
                '<span class="ctx-campo__flecha" aria-hidden="true">▾</span></button>';
            caja.firstChild.addEventListener("click", function (ev) { ev.stopPropagation(); abrirEmpresas(); });
            h1.insertAdjacentElement("afterend", caja);
        }
        caja.hidden = false;
        caja.querySelector("strong").textContent = e.alias || e.rfc;
        caja.firstChild.title = "Cambiar empresa (" + (e.alias || e.rfc) + " · " + e.rfc + ")";
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { if (perfilActual) nombreCelular(); });

    /* ------------------------------------------------- acciones del módulo (G-06)
       La columna de acciones de la derecha (.mod-acciones: SAT, Reportes, Compartir, Con este periodo) se vuelve una
       barra de una línea arriba de la tabla: un grupo con una sola acción es un botón; con varias, un menú «Grupo ▾»;
       «Con este periodo» es «Ir a ▾». Es el MISMO elemento (los módulos escuchan sus clics ahí) y los mismos botones
       (con sus ids y eventos), así que no se pierde ninguna acción. La tabla queda con todo el ancho. */
    function accionesEnBarra() {
        document.querySelectorAll("aside.mod-acciones:not(.mod-acciones--barra)").forEach(function (lado) {
            var grupos = [], nota = null, actual = null, otros = [];
            [].slice.call(lado.children).forEach(function (el) {
                if (el.classList.contains("mod-acciones__grupo")) { actual = { titulo: el.textContent.trim(), items: [] }; grupos.push(actual); el.remove(); }
                else if (el.classList.contains("mod-acciones__nota")) nota = el;
                else if (el.classList.contains("mod-accion")) { if (!actual) { actual = { titulo: "", items: [] }; grupos.push(actual); } actual.items.push(el); }
                else otros.push(el);             // campos de archivo ocultos y demás: se conservan tal cual
            });
            lado.classList.add("mod-acciones--barra");
            lado.innerHTML = "";
            otros.forEach(function (el) { lado.appendChild(el); });
            if (nota) { nota.classList.add("mod-acciones__nota--barra"); lado.appendChild(nota); }
            var derecha = document.createElement("div"); derecha.className = "mod-acciones__der"; lado.appendChild(derecha);
            var menus = [];
            grupos.forEach(function (g) {
                var ir = /con este periodo/i.test(g.titulo), primarias = g.items.filter(function (b) { return b.classList.contains("mod-accion--primaria"); });
                primarias.forEach(function (b) { b.classList.add("ui-btn", "ui-btn--primario", "ui-btn--28"); derecha.appendChild(b); });
                var resto = g.items.filter(function (b) { return primarias.indexOf(b) === -1; });
                if (!resto.length) return;
                var descargar = /^descargar$/i.test(g.titulo);
                if (resto.length === 1 && !ir && !descargar) { resto[0].classList.add("ui-btn", "ui-btn--secundario", "ui-btn--28"); derecha.appendChild(resto[0]); return; }
                var caja = document.createElement("div"); caja.className = "mod-menu";
                caja.innerHTML = '<button type="button" class="ui-btn ui-btn--secundario ui-btn--28 mod-menu__btn" aria-haspopup="menu" aria-expanded="false">' +
                    esc(ir ? "Ir a" : g.titulo) + ico(D.abajo, 2) + '</button><div class="mod-menu__lista" role="menu" hidden></div>';
                var lista = caja.querySelector(".mod-menu__lista");
                resto.forEach(function (b) { b.setAttribute("role", "menuitem"); lista.appendChild(b); });
                derecha.appendChild(caja);
                menus.push({ caja: caja, items: resto });
            });
            // Un menú sin nada visible no se muestra (los módulos ocultan acciones según lo que hay)
            function refrescar() { menus.forEach(function (m) { m.caja.hidden = m.items.every(function (b) { return b.hidden; }); }); }
            refrescar();
            var obs = new MutationObserver(refrescar);
            menus.forEach(function (m) { m.items.forEach(function (b) { obs.observe(b, { attributes: true, attributeFilter: ["hidden"] }); }); });
            function cerrar(salvo) {
                lado.querySelectorAll(".mod-menu__lista").forEach(function (l) { if (l !== salvo) { l.hidden = true; l.previousElementSibling.setAttribute("aria-expanded", "false"); } });
            }
            lado.addEventListener("click", function (e) {
                var btn = e.target.closest(".mod-menu__btn");
                if (btn) { var l = btn.nextElementSibling; cerrar(l); l.hidden = !l.hidden; btn.setAttribute("aria-expanded", String(!l.hidden)); return; }
                if (e.target.closest(".mod-menu__lista .mod-accion")) cerrar(null);
            });
            document.addEventListener("click", function (e) { if (!lado.contains(e.target)) cerrar(null); });
            document.addEventListener("keydown", function (e) { if (e.key === "Escape") cerrar(null); });
            var layout = lado.closest(".mod-layout"), principal = layout && layout.querySelector(".mod-layout__principal");
            if (principal) { principal.insertBefore(lado, principal.firstChild); layout.classList.add("mod-layout--sin-lado"); }
            // 18-nov (encabezado compacto): con data-junto="id del periodo", la barra comparte renglón con el periodo plegado
            // («Periodo 2026 · Oct · 376 XML · Cambiar» a la izquierda, las acciones a la derecha). Al abrir el periodo, o si
            // no caben, las acciones bajan a su propio renglón como antes.
            var junto = lado.dataset.junto && document.getElementById(lado.dataset.junto);
            if (junto && junto.parentNode) {
                var fila = document.createElement("div"); fila.className = "mod-fila-periodo";
                junto.parentNode.insertBefore(fila, junto);
                fila.appendChild(junto); fila.appendChild(lado);
            }
        });
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", accionesEnBarra); else accionesEnBarra();

    /* ------------------------------------------------- globos de ayuda (18-nov)
       el dueño: «que los comentarios sean eso, comentarios al pasar el cursor, en vez de aparecer»: un texto de ayuda fijo
       le quita renglones a la tabla. Con data-globo el texto se vuelve un globo que sale al pasar el cursor por un «?»
       (o al enfocarlo, o al tocarlo en el celular) y ya no ocupa lugar:
           <p data-globo>…</p>                    el «?» queda donde estaba el texto
           <p data-globo="#boton">…</p>           el «?» va justo después de ese elemento
           <p data-globo-en="#titulo">…</p>       el «?» va dentro de ese elemento, al final (títulos)
       Es el MISMO elemento: quien le cambia el texto o lo oculta (hidden) sigue funcionando. Para contenido que se pinta
       después: Fiscontable.globos(contenedor). */
    function globos(raiz) {
        (raiz || document).querySelectorAll("[data-globo]:not(.fc-globo), [data-globo-en]:not(.fc-globo)").forEach(function (texto) {
            var dentro = texto.dataset.globoEn ? document.querySelector(texto.dataset.globoEn) : null;
            var junto = !dentro && texto.dataset.globo ? document.querySelector(texto.dataset.globo) : null;
            var caja = document.createElement("span"), b = document.createElement("button");
            caja.className = "fc-globo-caja";
            b.type = "button"; b.className = "fc-info"; b.textContent = "?";
            b.setAttribute("aria-label", texto.dataset.globoNombre || "Ayuda"); b.setAttribute("aria-expanded", "false");
            if (dentro) dentro.appendChild(caja);
            else if (junto) junto.insertAdjacentElement("afterend", caja);
            else texto.parentNode.insertBefore(caja, texto);
            caja.appendChild(b); caja.appendChild(texto);
            texto.classList.add("fc-globo"); texto.setAttribute("role", "tooltip");
            // Dónde cabe: bajo el «?», sin salirse de la pantalla (de fábrica crece hacia la izquierda, que no desborda)
            function colocar() {
                var ancho = Math.min(380, window.innerWidth - 32), r = b.getBoundingClientRect();
                var x = Math.max(16, Math.min(r.left, window.innerWidth - 16 - ancho));
                texto.style.width = ancho + "px"; texto.style.right = "auto";
                texto.style.left = (x - caja.getBoundingClientRect().left) + "px";
            }
            caja.addEventListener("mouseenter", colocar); b.addEventListener("focus", colocar);
            b.addEventListener("click", function (e) {
                e.preventDefault(); e.stopPropagation(); colocar();
                var abierta = !caja.classList.contains("fc-globo-caja--abierta");
                cerrarGlobos();
                caja.classList.toggle("fc-globo-caja--abierta", abierta); b.setAttribute("aria-expanded", String(abierta));
            });
        });
    }
    function cerrarGlobos() {
        document.querySelectorAll(".fc-globo-caja--abierta").forEach(function (c) {
            c.classList.remove("fc-globo-caja--abierta"); c.querySelector(".fc-info").setAttribute("aria-expanded", "false");
        });
    }
    document.addEventListener("click", function (e) { if (!e.target.closest(".fc-globo-caja")) cerrarGlobos(); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") cerrarGlobos(); });
    window.Fiscontable.globos = globos;
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { globos(); }); else globos();

    /* ------------------------------------------------- «Ampliar tabla» (18-nov, el dueño: «o de plano ventana completa solo para eso»)
       Deja en pantalla solo lo que la página diga (buscador, filtros y la tabla): se van la barra, el menú, el título, el
       periodo y los resúmenes, y la tabla ocupa todo el alto. Se sale con el mismo botón o con Esc; no se recuerda al recargar.
           Fiscontable.ampliar({ en: ".xml-toolbar__der", quedan: [".xml-toolbar", "#tabla-marco", ".xml-pie"] })
       «en» es donde va el botón (al final); «quedan», lo único que sigue a la vista dentro de <main>. */
    var ICO_AMPLIAR = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.5 2H14v4.5M6.5 14H2V9.5M14 2 9.5 6.5M2 14l4.5-4.5"/></svg>';
    var ICO_REDUCIR = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 6.5H9.5V2M2 9.5h4.5V14M9.5 6.5 14 2M6.5 9.5 2 14"/></svg>';
    function ampliar(op) {
        var principal = document.querySelector("main"), sitio = document.querySelector(op.en);
        if (!principal || !sitio || document.getElementById("btn-ampliar")) return null;
        var raiz = document.documentElement, b = document.createElement("button"), activa = false, vigia = null;
        b.type = "button"; b.id = "btn-ampliar"; b.className = "xml-btn fc-amplia-btn";
        function pintar() {
            b.innerHTML = (activa ? ICO_REDUCIR : ICO_AMPLIAR) + "<span>" + (activa ? "Vista normal" : "Ampliar") + "</span>";
            b.title = activa ? "Volver a la vista normal (Esc)" : "Deja en pantalla solo la tabla, con su buscador y sus filtros";
            b.setAttribute("aria-label", activa ? "Volver a la vista normal" : "Ampliar la tabla");
            b.setAttribute("aria-pressed", String(activa));
        }
        function losQueQuedan() { return op.quedan.map(function (q) { return principal.querySelector(q); }).filter(Boolean); }
        function marcar() {
            var q = losQueQuedan();
            q.forEach(function (k) {
                for (var e = k; e && e !== principal; e = e.parentElement) {
                    [].forEach.call(e.parentElement.children, function (h) {
                        if (h !== e && !q.some(function (x) { return h === x || h.contains(x); })) h.classList.add("fc-amplia-fuera");
                    });
                }
            });
        }
        // La tabla llena lo que queda de la pantalla: del borde de arriba de su caja hasta abajo, menos el renglón del pie
        function medir() {
            if (!activa) return;
            var caja = principal.querySelector(".xml-tabla-caja"), pie = principal.querySelector(".xml-pie");
            if (!caja) return;
            var alto = Math.max(220, Math.round(window.innerHeight - caja.getBoundingClientRect().top - window.scrollY - (pie && pie.offsetParent ? pie.offsetHeight + 8 : 0) - 10));
            if (raiz.style.getPropertyValue("--fc-amplia-alto") !== alto + "px") raiz.style.setProperty("--fc-amplia-alto", alto + "px");
        }
        function poner(si) {
            if (si === activa) return;
            activa = si;
            principal.querySelectorAll(".fc-amplia-fuera").forEach(function (e) { e.classList.remove("fc-amplia-fuera"); });
            if (activa) marcar();
            raiz.classList.toggle("fc-amplia", activa);
            if (activa) { window.scrollTo(0, 0); medir(); } else raiz.style.removeProperty("--fc-amplia-alto");
            if (window.ResizeObserver) {
                if (activa) { vigia = new ResizeObserver(medir); vigia.observe(principal); }
                else if (vigia) { vigia.disconnect(); vigia = null; }
            }
            pintar();
        }
        b.addEventListener("click", function () { poner(!activa); });
        window.addEventListener("resize", medir);
        // Esc sale… salvo que haya algo abierto encima (ese Esc es para cerrarlo) o texto en el buscador (ese Esc lo borra)
        document.addEventListener("keydown", function (e) {
            if (e.key !== "Escape" || !activa) return;
            if (document.querySelector("dialog[open], .xml-modal:not([hidden]), .xml-panel:not([hidden]), .xml-menu__lista:not([hidden]), .fc-panel:not([hidden]), .fc-periodo:not([hidden]), .fc-globo-caja--abierta")) return;
            var a = document.activeElement;
            if (a && a.matches && a.matches("input, textarea, select") && a.value) return;
            poner(false);
        }, true);
        pintar(); sitio.appendChild(b);
        return { poner: poner, activa: function () { return activa; } };
    }
    window.Fiscontable.ampliar = ampliar;

    /* ------------------------------------------------- bloqueo por inactividad (S-01)
       Tras N minutos sin usar la web (cada quien lo elige en Configuración › Mi perfil) se bloquea la pantalla en
       todas las pestañas. Con PIN se desbloquea sin perder lo que estaba en pantalla; el servidor también deja esa
       sesión sin acceso mientras tanto. Sin PIN, se vuelve a entrar con el correo. Tras 24 h sin actividad se cierra
       la sesión (21-dic-2026, el dueño: «déjalo en 24 horas»; el número llega del servidor, horas_cierre). Los trabajos en curso del servidor no se detienen. */
    var bloqueo = { activa: false, minutos: 15, horas: 24, pin: false, listo: false };
    var LLAVE_ACT = "fc-actividad", LLAVE_BLOQ = "fc-bloqueada", LLAVE_OLVIDE = "fc-olvide-pin", SALIR = API + "/cdn-cgi/access/logout";   // la sesión de Cloudflare vive en el servidor (api.…), no en la web
    function leerLS(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
    function ponerLS(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* sin almacenamiento */ } }
    var ultimaMarca = 0, EVENTOS_ACT = ["pointerdown", "keydown", "wheel", "touchstart", "mousemove"];
    /* 23-nov-2026 (auditoría web-4): un trabajo largo que inició la persona (validar uno por uno, subir XML por partes; nucleo.js
       lo sabe por las peticiones marcadas {fcTrabajo: true}) no se corta por inactividad: el bloqueo espera a que termine, como
       ya espera el aviso de versión: el trabajo cuenta como actividad. La pestaña que trabaja deja la hora en «fc-trabajo-largo»
       (cada revisión, 15 s) y todas las pestañas cuentan la inactividad desde lo último entre la persona y el trabajo: al terminar,
       se bloquea N minutos después, con su aviso de un minuto antes. Tope: TOPE_TRABAJO sin que la persona toque nada. Si aun así
       se bloquea (pasó el tope, o la bloquearon en otra pestaña), el trabajo espera al desbloqueo y sigue donde iba, y al
       desbloquear NO se recarga la página. */
    var TOPE_TRABAJO = 3 * 3600e3, LLAVE_TRABAJO = "fc-trabajo-largo";
    function trabajoAqui() { return !!(window.Fiscontable.trabajoEnCurso && window.Fiscontable.trabajoEnCurso()); }
    function actividadReal() { return +(leerLS(LLAVE_ACT) || 0) || ultimaMarca || Date.now(); }
    function ultimaActividad() {
        var real = actividadReal(), trab = +(leerLS(LLAVE_TRABAJO) || 0);
        return trab > real && trab - real <= TOPE_TRABAJO ? trab : real;
    }
    /* 18-dic-2026 (el dueño: «como NetSuite»): el servidor decide el bloqueo con la última actividad REAL de la sesión. nucleo.js
       le dice en cada petición hace cuántos segundos no tocan la web (cabecera X-Fc-Quieto, la misma cuenta de aquí: la persona en
       cualquier pestaña o un trabajo largo); solo cuando pasa de QUIETO_SEG, para no pedirle al navegador una consulta previa
       (CORS) en cada clic. Sin cabecera, la petición cuenta como de la persona. */
    var QUIETO_SEG = 45;
    window.Fiscontable.segundosQuieto = function () {
        var s = Math.floor((Date.now() - ultimaActividad()) / 1000);
        return s >= QUIETO_SEG ? s : 0;
    };
    /* 20-dic-2026 (revisión; el dueño: «las demás se bloquearon y la del PDF no»): el bloqueo de las demás pestañas llega por el
       evento «storage». Una pestaña a la que no le llegó (el navegador la tenía dormida, o no lo entrega a las de fondo) seguía
       abierta y, al volver a ella, el primer movimiento del ratón contaba como actividad: ya no se bloqueaba por tiempo. Ahora la
       marca del navegador manda: se mira al volver a la pestaña, en cada revisión y antes de anotar actividad. Regresa true si
       hubo que emparejar. */
    function emparejarBloqueo() {
        if (!bloqueo.listo) return false;
        var marca = leerLS(LLAVE_BLOQ);
        if (!bloqueo.activa && marca && !marcaVieja(marca)) { bloquearPantalla(true); return true; }
        if (bloqueo.activa && !marca && !reanudando && !reintentoReanudar) { reanudarTrasBloqueo(); return true; }      // si ya se está preguntando, a su paso
        return false;
    }
    function marcarActividad() {
        if (bloqueo.activa) return;
        if (Date.now() - ultimaMarca >= 5000 && emparejarBloqueo()) return;
        var t = Date.now(), avisando = !!(previo.capa && !previo.capa.hidden);
        if (!avisando && t - ultimaMarca < 5000) return;
        ultimaMarca = t; ponerLS(LLAVE_ACT, String(t));
        if (avisando) quitarPrevio();
    }
    /* Aviso previo: un minuto antes de bloquear, una cuenta regresiva. Cualquier movimiento, tecla o el botón la quita y
       todo sigue normal (también si la actividad fue en otra pestaña). */
    var previo = { capa: null, reloj: null }, PREVIO_SEG = 60;
    /* 18-dic-2026 (el dueño: un PDF abierto se veía ENCIMA de la pantalla bloqueada): el bloqueo y su aviso previo son <dialog>
       abiertos con showModal(), que van en la «capa superior» del navegador, por encima de cualquier z-index y de las demás
       ventanas (la vista previa del PDF, Configuración, los avisos). Si otra ventana se abre después (un sondeo, un temporizador),
       se vuelven a poner arriba al momento; Escape no las cierra y, si algo las cierra, vuelven. Al quitarlas, lo que estaba
       abierto debajo sigue igual (el PDF, lo escrito). Siguen llevando «hidden» para quien pregunta si están a la vista. */
    var subiendo = false;
    function enCapaArriba(capa) {
        if (!capa || !capa.isConnected || typeof capa.showModal !== "function") return;
        capa.hidden = false;
        subiendo = true;
        try { if (capa.open) capa.close(); capa.showModal(); } catch (e) { /* nada */ }
        subiendo = false;
    }
    function quitarDeArriba(capa) {
        if (!capa) return;
        capa.hidden = true;
        subiendo = true;
        try { if (capa.open) capa.close(); } catch (e) { /* nada */ }
        subiendo = false;
    }
    function capaArribaViva(capa, activa) {
        // Escape no la cierra; si algo la cierra mientras debe seguir (el navegador, otro código), vuelve
        capa.addEventListener("cancel", function (e) { e.preventDefault(); });
        capa.addEventListener("close", function () {
            if (subiendo || !activa()) return;
            setTimeout(function () { if (activa() && !capa.open) enCapaArriba(capa); }, 0);
        });
    }
    function capasArriba() {
        // En este orden: la última que se sube queda encima (la pantalla bloqueada, encima del aviso de versión nueva)
        var b = document.getElementById("fc-bloqueo-pantalla"), v = document.getElementById("fc-version-nueva");
        return [v && !v.hidden ? v : null, previo.capa && !previo.capa.hidden ? previo.capa : null, bloqueo.activa && b ? b : null].filter(Boolean);
    }
    (function () {
        // Una ventana que se abre DESPUÉS del bloqueo (o del aviso previo) no le queda encima: se vuelven a subir
        var P = window.HTMLDialogElement && HTMLDialogElement.prototype;
        if (!P || !P.showModal || P.showModal.__fc) return;
        var original = P.showModal;
        P.showModal = function () {
            var r = original.apply(this, arguments);
            if (!subiendo) {
                var yo = this;
                capasArriba().forEach(function (c) { if (c !== yo) enCapaArriba(c); });
            }
            return r;
        };
        P.showModal.__fc = true;
        // Escape con la pantalla bloqueada no hace nada (ni cierra lo de abajo)
        window.addEventListener("keydown", function (e) {
            if (e.key === "Escape" && bloqueo.activa) { e.preventDefault(); e.stopImmediatePropagation(); }
        }, true);
    })();
    function quitarPrevio() {
        if (previo.reloj) { clearInterval(previo.reloj); previo.reloj = null; }
        if (previo.capa && !previo.capa.hidden) quitarDeArriba(previo.capa);
    }
    function mostrarPrevio() {
        if (bloqueo.activa || (previo.capa && !previo.capa.hidden)) return;
        if (!previo.capa) {
            previo.capa = document.createElement("dialog");
            previo.capa.className = "fc-previo"; previo.capa.setAttribute("role", "alertdialog"); previo.capa.setAttribute("aria-live", "assertive");
            previo.capa.setAttribute("aria-label", "La sesión se va a bloquear"); previo.capa.hidden = true;
            previo.capa.innerHTML = '<div class="fc-previo__caja"><b>La sesión se bloqueará en <span class="fc-previo__reloj" id="fc-previo-reloj">1:00</span></b>' +
                '<button type="button" class="ui-btn ui-btn--primario ui-btn--36" id="fc-previo-seguir">Continuar</button></div>';
            document.body.appendChild(previo.capa);
            previo.capa.querySelector("#fc-previo-seguir").addEventListener("click", function () { ultimaMarca = 0; marcarActividad(); quitarPrevio(); });
            // Escape en el aviso = «Continuar» (la persona está ahí)
            previo.capa.addEventListener("cancel", function (e) { e.preventDefault(); ultimaMarca = 0; marcarActividad(); quitarPrevio(); });
            previo.capa.addEventListener("close", function () {
                if (subiendo || previo.capa.hidden || bloqueo.activa) return;
                setTimeout(function () { if (!previo.capa.hidden && !previo.capa.open && !bloqueo.activa) enCapaArriba(previo.capa); }, 0);
            });
        }
        enCapaArriba(previo.capa);
        var paso = function () {
            var ultima = ultimaActividad(), falta = Math.ceil((bloqueo.minutos * 60e3 - (Date.now() - ultima)) / 1000);
            if (bloqueo.activa || falta > PREVIO_SEG) return quitarPrevio();             // hubo actividad (aquí, en otra pestaña o un trabajo largo)
            if (falta <= 0) { quitarPrevio(); bloquearPantalla(false); return; }
            document.getElementById("fc-previo-reloj").textContent = Math.floor(falta / 60) + ":" + ("0" + (falta % 60)).slice(-2);
        };
        paso();
        previo.reloj = setInterval(paso, 1000);
    }
    function capaBloqueo() {
        var capa = document.getElementById("fc-bloqueo-pantalla");
        if (capa) return capa;
        capa = document.createElement("dialog");            // en la capa superior del navegador (ver enCapaArriba)
        capa.id = "fc-bloqueo-pantalla"; capa.className = "fc-bloqueo-pantalla"; capa.hidden = true;
        capa.setAttribute("aria-labelledby", "fc-bl-titulo");
        capa.innerHTML = '<div class="fc-bloqueo-pantalla__caja">' +
            '<span class="fc-marca__sello" id="fc-bl-sello">' + simboloMarca() + "</span>" +
            '<span class="fc-bloqueo-pantalla__avatar" id="fc-bl-avatar" hidden></span>' +
            '<h2 class="fc-bloqueo-pantalla__nombre" id="fc-bl-nombre" hidden></h2>' +
            '<p class="fc-bloqueo-pantalla__titulo" id="fc-bl-titulo">Sesión bloqueada por inactividad</p><p id="fc-bl-texto" hidden></p>' +
            '<form id="fc-bl-form" hidden><input id="fc-bl-pin" class="ui-input" type="password" inputmode="numeric" autocomplete="off" maxlength="6" placeholder="PIN" aria-label="Tu PIN">' +
            '<button type="submit" class="ui-btn ui-btn--primario">Desbloquear</button></form>' +
            '<p class="fc-bloqueo-pantalla__msj" id="fc-bl-msj" role="alert"></p>' +
            '<a class="ui-btn ui-btn--secundario" id="fc-bl-salir" href="' + SALIR + '">Volver a entrar</a>' +
            '<a class="fc-bloqueo-pantalla__olvide" id="fc-bl-olvide" href="' + SALIR + '" hidden>¿Olvidaste tu PIN?</a></div>';
        document.body.appendChild(capa);
        capaArribaViva(capa, function () { return bloqueo.activa; });
        capa.querySelector("#fc-bl-form").addEventListener("submit", function (e) { e.preventDefault(); desbloquear(); });
        // Con Cloudflare (sin inicio de sesión propio) se sale por su enlace: al volver a entrar se abre «Crea tu PIN nuevo».
        // Con el inicio de sesión propio lo atiende el clic de «Cerrar sesión» (abajo): otra pestaña, como «Iniciar sesión».
        capa.querySelector("#fc-bl-olvide").addEventListener("click", function () {
            if (!(perfilActual && perfilActual.sesion_propia)) ponerLS(LLAVE_OLVIDE, String(Date.now()));
        });
        return capa;
    }
    function pintarCapa() {
        var capa = capaBloqueo(), con = bloqueo.pin;
        // Texto mínimo: el título lo dice todo. Solo hay renglón de apoyo mientras se espera el inicio de sesión en la otra pestaña.
        document.getElementById("fc-bl-titulo").textContent = "Sesión bloqueada por inactividad";
        // Como la pantalla de bloqueo de Windows: tu foto (o tu inicial) y tu nombre
        var p = perfilActual || {}, nombre = p.nombre || (p.persona || p.correo || "").split("@")[0] || "";
        var av = document.getElementById("fc-bl-avatar"), nom = document.getElementById("fc-bl-nombre");
        if (nombre) {
            var guardada = fotoUrl || (perfilActual && perfilActual.foto ? (fotoGuardada() || {}).d : null);
            if (guardada) av.innerHTML = '<img src="' + guardada + '" alt="">';
            else av.textContent = nombre.charAt(0).toUpperCase();
            nom.textContent = nombre;
        }
        av.hidden = nom.hidden = !nombre;
        document.getElementById("fc-bl-sello").hidden = !!nombre;
        var apoyo = document.getElementById("fc-bl-texto");
        apoyo.textContent = bloqueo.esperando ? "Continúa en la pestaña que se abrió." : "";
        apoyo.hidden = !bloqueo.esperando;
        document.getElementById("fc-bl-form").hidden = !con;
        document.getElementById("fc-bl-olvide").hidden = !con;
        document.getElementById("fc-bl-salir").textContent = "Iniciar sesión";
        document.getElementById("fc-bl-salir").className = "ui-btn " + (con ? "ui-btn--terciario" : "ui-btn--primario");
        document.documentElement.classList.add("fc-bloqueada");
        if (!capa.open || capa.hidden) enCapaArriba(capa);
        if (con) setTimeout(function () { var i = document.getElementById("fc-bl-pin"); if (i) i.focus(); }, 50);
    }
    function bloquearPantalla(desdeServidor) {
        // Dentro de un marco de la propia app (Configuración › Panel de administración, la ventana de Configuración) la pantalla
        // bloqueada es la de la página de arriba: ahí está la casilla del PIN y ahí se entera de que ya se desbloqueó. Pintarla
        // también en el marco (un 423 de su sondeo) dejaba sobre el panel otra pantalla, sin PIN y con «Iniciar sesión», que
        // seguía ahí después de escribir el PIN arriba hasta que el marco recibía el foco.
        if (document.documentElement.classList.contains("fc-incrustado")) {
            try {
                var arriba = window.top;
                if (arriba !== window && arriba.Fiscontable && arriba.Fiscontable.bloquearPantalla) {
                    if (window.__fcPerdioPorBloqueo) arriba.__fcPerdioPorBloqueo = true;     // al desbloquear se recarga todo, marco incluido
                    arriba.Fiscontable.bloquearPantalla(desdeServidor);
                    return;
                }
            } catch (e) { /* marco de otro origen: se bloquea aquí, como antes */ }
        }
        if (bloqueo.activa) return;
        quitarPrevio();
        bloqueo.activa = true; bloqueo.esperando = false;
        // La marca dice de qué inicio de sesión es: si luego entras de nuevo con tu correo, ya no aplica
        ponerLS(LLAVE_BLOQ, "1:" + (bloqueo.sesion || ""));
        pintarCapa();
        // fcRepetible (revisión 23-nov): bloquear dos veces es lo mismo; sin la marca, un corte aquí sacaba «revísalo antes de repetirlo» sin que la persona hiciera nada
        // Revisión del 18-dic-2026: también sin PIN (el servidor ya bloquea igual; antes, sin PIN, se quedaba hasta 90 s abierto para otra pestaña)
        if (!desdeServidor) fetch(API + "/api/mi-perfil/pin/bloquear", { method: "POST", credentials: "include", fcRepetible: true }).catch(function () {});
    }
    function quitarCapa() {
        bloqueo.activa = false;
        var capa = document.getElementById("fc-bloqueo-pantalla");
        if (capa) { quitarDeArriba(capa); document.getElementById("fc-bl-pin").value = ""; document.getElementById("fc-bl-msj").textContent = ""; }
        document.documentElement.classList.remove("fc-bloqueada");
        // Lo que esperaba el desbloqueo (un trabajo largo en pausa, nucleo.js) sigue donde iba
        try { window.dispatchEvent(new CustomEvent("fiscontable:desbloqueo")); } catch (e) { /* nada */ }
    }
    // Recargar al desbloquear (algo de la página no cargó por el bloqueo) borraría un trabajo largo en pausa: ese sigue solo.
    // 18-dic-2026: tampoco se recarga si había una ventana abierta (la vista previa de un PDF) o algo escrito sin guardar: al
    // desbloquear todo sigue donde estaba y abajo se ofrece «Recargar» por si algo de la página quedó sin actualizar.
    function algoAbiertoOEscrito() {
        var abierta = Array.prototype.some.call(document.querySelectorAll("dialog[open]"), function (d) {
            return d.id !== "fc-bloqueo-pantalla" && d !== previo.capa;
        });
        return abierta || hayCambios();
    }
    function recargarAlDesbloquear() { return window.__fcPerdioPorBloqueo && !trabajoAqui() && !algoAbiertoOEscrito(); }
    function avisarSinRecargar() {
        if (!window.__fcPerdioPorBloqueo || trabajoAqui() || !document.body) return;
        var caja = document.getElementById("fc-tras-bloqueo");
        if (caja) return;
        caja = document.createElement("div");
        caja.id = "fc-tras-bloqueo"; caja.className = "fc-volvio"; caja.setAttribute("role", "status");
        var t = document.createElement("span"); t.textContent = "Mientras estaba bloqueada, parte de esta página no se actualizó.";
        var b = document.createElement("button"); b.type = "button"; b.textContent = "Recargar";
        b.addEventListener("click", function () { location.reload(); });
        var x = document.createElement("button"); x.type = "button"; x.textContent = "×"; x.setAttribute("aria-label", "Cerrar");
        x.addEventListener("click", function () { caja.remove(); });
        caja.appendChild(t); caja.appendChild(b); caja.appendChild(x);
        document.body.appendChild(caja);
    }
    async function desbloquear() {
        var pin = document.getElementById("fc-bl-pin").value.trim(), msj = document.getElementById("fc-bl-msj");
        if (!pin) return;
        msj.textContent = "";
        try {
            var r = await fetch(API + "/api/mi-perfil/pin/desbloquear", { method: "POST", credentials: "include",
                headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pin: pin }) });
            if (!r.ok) { msj.textContent = await window.Fiscontable.leerError(r); document.getElementById("fc-bl-pin").select(); return; }
            ponerLS(LLAVE_ACT, String(Date.now()));          // escribir el PIN es actividad (también para la página que se recarga)
            ponerLS(LLAVE_BLOQ, null); ultimaMarca = 0;
            // Si mientras estaba bloqueada algo de la página no se pudo cargar, se recarga para que no quede a medias
            if (recargarAlDesbloquear()) { window.__fcPerdioPorBloqueo = false; location.reload(); return; }
            avisarSinRecargar();
            window.__fcPerdioPorBloqueo = false;
            quitarCapa(); marcarActividad();
        } catch (e) { msj.textContent = "No se pudo conectar. Intenta de nuevo."; }
    }
    // La marca es de otro inicio de sesión (o del formato viejo, sin sesión)
    function marcaVieja(marca) {
        if (!bloqueo.sesion) return false;
        return marca.indexOf("1:") !== 0 || marca.slice(2) !== bloqueo.sesion;
    }
    // Tras tener que volver a entrar por no tener PIN: ofrecer crearlo para la próxima vez
    function sugerirPin() {
        aviso("Tu pantalla se bloqueó por inactividad y tuviste que volver a entrar. Crea un PIN y la próxima vez la desbloqueas al momento, sin salir.", [
            { texto: "Crear mi PIN", accion: function () { ocultarAviso(); abrirConfiguracion("seguridad", "pin"); } },
            { texto: "Ahora no", accion: ocultarAviso }
        ]);
    }
    function revisarInactividad() {
        if (!bloqueo.listo) return;
        if (trabajoAqui()) ponerLS(LLAVE_TRABAJO, String(Date.now()));            // un trabajo largo cuenta como actividad (todas las pestañas)
        if (Date.now() - actividadReal() > bloqueo.horas * 3600e3) { ponerLS(LLAVE_BLOQ, null); ponerLS(LLAVE_ACT, null); cerrarPorInactividad(); return; }
        if (emparejarBloqueo()) return;                                           // otra pestaña bloqueó o desbloqueó y aquí no llegó el aviso
        var quieto = Date.now() - ultimaActividad();
        if (!bloqueo.activa && quieto > bloqueo.minutos * 60e3) bloquearPantalla(false);
        else if (!bloqueo.activa && quieto > bloqueo.minutos * 60e3 - (PREVIO_SEG + 15) * 1000) {
            // el aviso sale justo un minuto antes (esta revisión corre cada 15 s)
            setTimeout(mostrarPrevio, Math.max(0, bloqueo.minutos * 60e3 - PREVIO_SEG * 1000 - quieto));
        }
    }
    // Tras muchas horas sin actividad se cierra la sesión: con el inicio de sesión propio, en el servidor y a /login
    function cerrarPorInactividad() {
        if (!(perfilActual && perfilActual.sesion_propia)) { location.href = SALIR; return; }
        fetch(API + "/publico/cuenta/salir", { method: "POST", credentials: "include", keepalive: true }).catch(function () {});
        olvidarCuenta(); ponerMarcaSalio("inactividad", bloqueo.horas);          // 23-nov-2026 (I.1)
        setTimeout(function () { irALoginPorSalida({ motivo: "inactividad", horas: bloqueo.horas }); }, 300);
    }
    /* «Iniciar sesión» desde la pantalla bloqueada (inicio de sesión propio): se abre en OTRA pestaña y esta se queda
       como está. Al entrar allá se quita la marca de bloqueo y todas las pestañas se reanudan donde estaban.
       18-dic-2026: «¿Olvidaste tu PIN?» hace lo mismo (antes cerraba la sesión en TODAS las pestañas, que se iban a «Cerraste
       sesión» y perdían lo que tenían); la pestaña nueva dice para qué es y, al entrar, se queda en «Crea tu PIN nuevo». */
    function reingresarEnOtraPestana(olvide) {
        var w = null, destino = "/login?bloqueo=1" + (olvide ? "&pin=olvide" : "");
        try { w = window.open(destino, "_blank"); } catch (e) { w = null; }
        // Solo la primera vez se cierra la sesión bloqueada: si ya se esperaba, la sesión de ahora puede ser la nueva
        if (!bloqueo.esperando) fetch(API + "/publico/cuenta/salir", { method: "POST", credentials: "include", keepalive: true }).catch(function () {});
        if (!w) {                                                                  // el navegador no dejó abrir la pestaña
            try { sessionStorage.setItem("fc-entrar-datos", JSON.stringify({ motivo: "bloqueo", volver: location.href, en: Date.now() })); } catch (e) { /* nada */ }
            location.replace(destino); return;
        }
        bloqueo.esperando = true; pintarCapa();
        vigilarNuevaSesion();
    }
    /* Mientras se espera, esta pestaña revisa sola si ya se entró en la otra (por si el navegador la tenía dormida y no
       se enteró): al volver a ella, al recibir el foco y cada 3 s. Solo cuenta una sesión distinta de la bloqueada. */
    var vigia = null;
    function vigilarNuevaSesion() {
        if (vigia) return;
        vigia = setInterval(revisarSiYaEntro, 3000);
    }
    function revisarSiYaEntro() {
        if (!bloqueo.activa) { clearInterval(vigia); vigia = null; return; }
        if (!leerLS(LLAVE_BLOQ)) { clearInterval(vigia); vigia = null; reanudarTrasBloqueo(); return; }
        if (!bloqueo.esperando) return;
        fetch(API + "/api/mi-perfil", { credentials: "include", cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }, function () { return null; })
            .then(function (p) {
                if (!p || p.pantalla_bloqueada || !p._sesion || p._sesion === bloqueo.sesion || !bloqueo.activa) return;
                clearInterval(vigia); vigia = null;
                ponerLS(LLAVE_BLOQ, null);
                reanudarTrasBloqueo();
            });
    }
    window.addEventListener("focus", function () { if (bloqueo.activa) revisarSiYaEntro(); else emparejarBloqueo(); });
    document.addEventListener("visibilitychange", function () { if (document.hidden) return; if (bloqueo.activa) revisarSiYaEntro(); else emparejarBloqueo(); });
    /* Otra pestaña quitó el bloqueo (PIN o inicio de sesión): se confirma que sigue siendo la misma cuenta y se reanuda.
       20-dic-2026 (el dueño: «cuando desbloqueé los demás, se cerró la vista del PDF»): si el perfil no contesta (la red que
       parpadea, un 503 del servidor, la pestaña de fondo con la red frenada) ya no se recarga la página, que cerraba el PDF y
       borraba lo escrito: se queda bloqueada y vuelve a preguntar a los 5 s y al volver a la pestaña. Solo se recarga sin
       sesión (401/403) o con otra cuenta. */
    var reanudando = false, reintentoReanudar = null, esperaReanudar = 0;          // revisión: 5, 10, 20, 40 y 60 s (con el servidor caído no se pregunta cada 5 s sin fin)
    function reanudarTrasBloqueo() {
        if (recargarAlDesbloquear()) { location.reload(); return; }
        if (reanudando) return;
        reanudando = true;
        var corte = window.AbortController ? new AbortController() : null;          // una respuesta que nunca llega no deja trabado el reintento
        var relojCorte = corte ? setTimeout(function () { corte.abort(); }, 15000) : null;
        fetch(API + "/api/mi-perfil", { credentials: "include", cache: "no-store", signal: corte ? corte.signal : undefined })
            .then(function (r) {
                if (r.ok) return r.json().catch(function () { return null; });
                // 21-dic-2026: el 403 del cierre a las 24 h dice por qué; se lee antes de recargar (después ya es 401 sin motivo)
                if (r.status === 403) return r.json().then(function (d) { return { _sinSesion: true, cierre: cierreDelServidor(d && d.detail) }; },
                                                          function () { return { _sinSesion: true }; });
                return { _sinSesion: r.status === 401 };
            }, function () { return null; })
            .then(function (p) {
                reanudando = false; clearTimeout(relojCorte);
                if (!bloqueo.activa || leerLS(LLAVE_BLOQ)) return;                         // ya se reanudó, o se volvió a bloquear
                if (p && p.cierre) { sesionCerradaPorInactividad(p.cierre); return; }         // el servidor la cerró por inactividad
                if (p && p._sinSesion) { location.reload(); return; }                       // sin sesión: se carga de nuevo
                if (!p || (!p.persona && !p.correo)) {                                       // no contestó: se pregunta otra vez
                    esperaReanudar = Math.min(60000, esperaReanudar ? esperaReanudar * 2 : 5000);
                    if (!reintentoReanudar) reintentoReanudar = setTimeout(function () { reintentoReanudar = null; if (bloqueo.activa && !leerLS(LLAVE_BLOQ)) reanudarTrasBloqueo(); }, esperaReanudar);
                    return;
                }
                esperaReanudar = 0;
                var antes = perfilActual && (perfilActual.persona || perfilActual.correo), ahora = p.persona || p.correo;
                if (antes && ahora !== antes) { location.reload(); return; }               // otra cuenta: se carga de nuevo
                avisarSinRecargar();
                window.__fcPerdioPorBloqueo = false;
                bloqueo.sesion = p._sesion || bloqueo.sesion; bloqueo.esperando = false;
                quitarCapa(); ultimaMarca = 0; marcarActividad();
            });
    }
    function prepararBloqueo(p) {
        var b = p && p.bloqueo;
        if (!b) return;
        if (document.documentElement.classList.contains("fc-incrustado")) {
            // En un marco el bloqueo lo lleva la página de arriba; aquí solo se cuenta la actividad, que no le llega sola (trabajar
            // dentro del panel no la tocaba y se bloqueaba como si no hubiera nadie)
            if (!bloqueo.marco) { bloqueo.marco = true; EVENTOS_ACT.forEach(function (ev) { document.addEventListener(ev, marcarActividad, { passive: true }); }); }
            return;
        }
        bloqueo.minutos = b.minutos || 15; bloqueo.horas = b.horas_cierre || 24; bloqueo.pin = !!b.tiene_pin;
        if (!bloqueo.listo) {
            bloqueo.sesion = p._sesion || "";
            // Bloqueada en un inicio de sesión anterior y ya volviste a entrar con tu correo: se quita la marca
            var marca = leerLS(LLAVE_BLOQ);
            if (marca && !p.pantalla_bloqueada && marcaVieja(marca)) {
                ponerLS(LLAVE_BLOQ, null); ponerLS(LLAVE_ACT, null); quitarCapa();
                if (!bloqueo.pin) setTimeout(sugerirPin, 600);
            }
            // Pidió «Olvidé mi PIN» (con Cloudflare: con el inicio de sesión propio lo lleva la dirección, ver login.js) y ya entró
            // de nuevo con su correo: directo a poner uno nuevo. 18-dic-2026: la marca lleva su hora y vale 30 minutos; antes se
            // quedaba pegada y, días después, cualquier entrada nueva abría «Crea un PIN nuevo» sin que nadie lo pidiera.
            var olvide = leerLS(LLAVE_OLVIDE);
            if (olvide && !(/^\d{13}$/.test(olvide) && Date.now() - (+olvide) < 30 * 60e3)) { ponerLS(LLAVE_OLVIDE, null); olvide = null; }
            if (olvide && bloqueo.pin && b.puede_restablecer && !p.pantalla_bloqueada && !leerLS(LLAVE_BLOQ)) {
                ponerLS(LLAVE_OLVIDE, null);
                setTimeout(function () { abrirConfiguracion("seguridad", "olvide"); }, 600);
            }
        }
        if (bloqueo.activa) pintarCapa();
        if (bloqueo.listo) return;
        bloqueo.listo = true;
        if (p.pantalla_bloqueada || leerLS(LLAVE_BLOQ)) {
            // 18-dic-2026 (el dueño: «si copio el link de una pestaña bloqueada en otra, me manda al inicio de sesión»): una
            // pestaña que se ABRE con la sesión bloqueada y sin PIN no tiene nada que hacer aquí: va directo a «Iniciar sesión» y,
            // al entrar, regresa a este enlace (las demás pestañas se desbloquean solas). Con PIN se queda la pantalla bloqueada.
            if (!bloqueo.pin && window.top === window.self) { irALoginPorBloqueo(); return; }
            bloqueo.activa = false; bloquearPantalla(!!p.pantalla_bloqueada);
        }
        else if (leerLS(LLAVE_ACT) && Date.now() - ultimaActividad() > bloqueo.minutos * 60e3) {
            // 18-dic-2026: la pestaña se cerró (o la PC se durmió) antes de que su reloj llegara y se abre ya pasados los minutos:
            // abrirla no cuenta como actividad (antes sí, y se entraba sin PIN). Entrar con el correo deja la hora de ahora.
            if (!bloqueo.pin && window.top === window.self) { irALoginPorBloqueo(); return; }
            bloqueo.activa = false; bloquearPantalla(false);
        }
        else { ultimaMarca = 0; marcarActividad(); }
        EVENTOS_ACT.forEach(function (ev) { document.addEventListener(ev, marcarActividad, { passive: true }); });
        setInterval(revisarInactividad, 15000);
        // Las demás pestañas: si una se bloquea o se desbloquea, todas igual
        window.addEventListener("storage", function (e) {
            if (e.key !== LLAVE_BLOQ) return;
            if (e.newValue) bloquearPantalla(true);
            else if (bloqueo.activa) reanudarTrasBloqueo();              // la desbloquearon o iniciaron sesión en otra pestaña
        });
    }
    function irALoginPorBloqueo() {
        document.documentElement.style.visibility = "hidden";          // nada de lo que había se ve mientras se va
        if (!bloqueo.esperando) fetch(API + "/publico/cuenta/salir", { method: "POST", credentials: "include", keepalive: true }).catch(function () {});
        try { sessionStorage.setItem("fc-entrar-datos", JSON.stringify({ motivo: "bloqueo", volver: location.href, en: Date.now() })); } catch (e) { /* nada */ }
        location.replace("/login?bloqueo=1");
    }
    // Recargar con la pantalla bloqueada no la abre: la capa sale antes que cualquier dato
    if (leerLS(LLAVE_BLOQ) && !document.documentElement.classList.contains("fc-incrustado")) {
        bloqueo.activa = true;
        document.addEventListener("DOMContentLoaded", pintarCapa);
        if (document.readyState !== "loading") pintarCapa();
    }

    /* ------------------------------------------------- aviso «Hay una versión nueva» (docs/prd/aviso_version_nueva.md)
       21-nov-2026, el dueño: «entrando así como cuando se bloquea, le dan click y se actualiza solito». Tras cada pase a
       producción la página que ya estaba abierta seguía con la versión vieja hasta dar F5. Ahora se compara la versión de esta
       página (Fiscontable.VERSION) con la publicada, que se lee del mismo nucleo.js del sitio (publicar.sh la cambia ahí en
       cada pase: no hay otro archivo que alguien olvide actualizar). Si la publicada es MAYOR, sale una pantalla como la del
       bloqueo con «Actualizar». Se revisa un minuto después de abrir, al volver a la pestaña y cada 5 minutos (nunca más de
       una vez por minuto, ni con la pestaña oculta). Si la red falla o la respuesta no trae versión, no se dice nada.
       Para no perder trabajo, la pantalla ESPERA mientras: hay consultas al servidor en curso (subidas, timbrado, descargas;
       las de más de 10 min no cuentan), la persona escribió hace menos de un minuto, hay una ventana abierta o la pantalla está
       bloqueada. Si al salir hay campos escritos sin guardar, lo dice y deja «Primero los guardo» (vuelve en 5 minutos).
       «Actualizar» abre la misma dirección con «_fcv=<versión>»: para la caché del navegador y de la CDN (el HTML se guarda
       ~10 min) es una dirección nueva, así baja el HTML nuevo y con él los ?v= nuevos. La marca se quita al cargar.
       La última versión publicada que se vio queda en este navegador: si después se abre otra página que el navegador tenía
       guardada de antes (con caché de 10 min pasaría al navegar), se vuelve a pedir sola, sin pantalla, UNA vez por página
       y pestaña (si aun así llega vieja, no se insiste: sale el aviso normal).
       1-dic-2026 (pase 47, el dueño: «con 3 pestañas abiertas salió solo en una»). En cuanto una pestaña sabe de la versión
       nueva, lo saben las demás: además del evento «storage» de esa llave (que no llega si la llave ya traía ese número, ni
       a una pestaña que el navegador tenía dormida), se avisa por un canal entre pestañas (BroadcastChannel «fc-version») y,
       al volver a una pestaña (o al enfocarla), lo primero es mirar la llave, sin red y sin esperar el minuto entre
       consultas. Cada pestaña muestra su aviso enseguida si está a la vista, o lo trae puesto al volver a ella, con las
       mismas esperas de siempre (escribiendo, en curso, ventana abierta, pantalla bloqueada). */
    var VER = { publicada: 0, ultima: 0, pospuesta: 0, reloj: null, tecla: 0, tocados: [], capa: null, canal: null, avisada: 0 };
    var VER_CADA = 5 * 60e3, VER_MIN = 60e3, VER_ESCRIBIENDO = 60e3, VER_POSPONER = 5 * 60e3, VER_LARGA = 10 * 60e3, LLAVE_VER = "fc-version-nueva";
    function versionActual() { return +((window.Fiscontable && window.Fiscontable.VERSION) || 0); }
    function irAVersion(v) {
        // Sin la animación entre páginas: la página nueva trae otro CSS y, si se muestra antes de leerlo, la animación se
        // aborta con un error en la consola (y en una actualización no aporta nada)
        window.addEventListener("pageswap", function (e) { if (e.viewTransition) e.viewTransition.skipTransition(); }, { once: true });
        var q = new URLSearchParams(location.search); q.set("_fcv", String(v));
        location.replace(location.pathname + "?" + q.toString() + location.hash);
    }
    (function () {
        if (/[?&]_fcv=/.test(location.search)) {
            var q = new URLSearchParams(location.search); q.delete("_fcv");
            var t = q.toString();
            try { history.replaceState(history.state, "", location.pathname + (t ? "?" + t : "") + location.hash); } catch (e) { /* sin historial */ }
            return;
        }
        var conocida = +(leerLS(LLAVE_VER) || 0), llave = "fc-version-intento:" + location.pathname;
        if (enMarco || !(conocida > versionActual())) return;
        try {
            if (sessionStorage.getItem(llave) === String(conocida)) return;
            sessionStorage.setItem(llave, String(conocida));
        } catch (e) { return; }                                   // sin almacenamiento no hay cómo no insistir: no se recarga
        irAVersion(conocida);
    })();
    function versionPublicada() {
        return fetch("/assets/js/nucleo.js?t=" + Date.now(), { cache: "no-store", credentials: "same-origin" })
            .then(function (r) { return r.ok ? r.text() : ""; })
            .then(function (t) { var m = /var VERSION = "(\d{12})";/.exec(t || ""); return m ? +m[1] : 0; }, function () { return 0; });
    }
    // Lo que se escribe en la página (no en la barra de arriba ni en la casilla del PIN): «está escribiendo» y «hay datos sin guardar»
    document.addEventListener("input", function (e) {
        var c = e.target;
        if (!c || !c.matches || !c.matches("input, textarea, select") || c.closest("#fc-bloqueo-pantalla, #fc-version-nueva")) return;
        VER.tecla = Date.now();
        if (!c.closest("#app-header") && c.type !== "search" && VER.tocados.indexOf(c) < 0) VER.tocados.push(c);
    }, true);
    function cambiado(c) {
        if (!c.isConnected || c.disabled) return false;
        if (c.type === "checkbox" || c.type === "radio") return c.checked !== c.defaultChecked;
        if (c.type === "file") return !!(c.files && c.files.length);
        if (c.tagName === "SELECT") return Array.prototype.some.call(c.options, function (o) { return o.selected !== o.defaultSelected; });
        return c.value !== c.defaultValue;
    }
    function hayCambios() {
        VER.tocados = VER.tocados.filter(function (c) { return c.isConnected; });
        return VER.tocados.some(cambiado);
    }
    function motivoParaEsperar() {
        var t = Date.now();
        if (bloqueo.activa || document.documentElement.classList.contains("fc-bloqueada") || (previo.capa && !previo.capa.hidden)) return "bloqueada";
        if (enCurso.some(function (x) { return t - x < VER_LARGA; })) return "en-curso";
        if (trabajoAqui()) return "en-curso";              // 23-nov-2026 (web-4): entre una parte y otra de un trabajo largo, también
        if (t - VER.tecla < VER_ESCRIBIENDO) return "escribiendo";
        // 20-dic-2026: una ventana que solo enseña (la vista previa de un PDF, la lista de guardados: data-fc-solo-ver) no hace
        // esperar. Una pestaña abierta días con un PDF a la vista nunca se enteraba de la versión nueva (y seguía con el bloqueo de
        // antes, debajo del PDF). El aviso sale encima de esas ventanas, en la capa superior (pintarVersion).
        if (Array.prototype.some.call(document.querySelectorAll("dialog[open]"), function (d) {
            return d.id !== "fc-version-nueva" && !d.hasAttribute("data-fc-solo-ver");
        })) return "ventana";
        if (t < VER.pospuesta) return "pospuesta";
        return "";
    }
    function intentarVersion() {
        if (VER.publicada <= versionActual()) return "igual";
        if (VER.capa && !VER.capa.hidden) return "nueva";
        var motivo = motivoParaEsperar();
        if (motivo) {
            // Solo se mira la propia página (sin red) cada 5 s, hasta que se pueda mostrar
            if (!VER.reloj) VER.reloj = setTimeout(function () { VER.reloj = null; intentarVersion(); }, 5000);
            return "espera:" + motivo;
        }
        pintarVersion();
        return "nueva";
    }
    function pintarVersion() {
        var capa = VER.capa;
        if (!capa) {
            // 20-dic-2026: <dialog> en la capa superior, como la pantalla bloqueada (antes un div con z-index, que quedaba debajo de
            // cualquier ventana abierta); la pantalla bloqueada queda encima de este aviso (capasArriba).
            capa = VER.capa = document.createElement("dialog");
            capa.id = "fc-version-nueva"; capa.className = "fc-bloqueo-pantalla fc-version-nueva"; capa.hidden = true;
            capa.setAttribute("aria-labelledby", "fc-vn-titulo"); capa.setAttribute("aria-describedby", "fc-vn-texto");
            capa.innerHTML = '<div class="fc-bloqueo-pantalla__caja">' +
                '<span class="fc-marca__sello">' + simboloMarca() + "</span>" +
                '<h2 id="fc-vn-titulo">Hay una versión nueva de Fiscontable</h2>' +
                '<p id="fc-vn-texto">Actualiza para usarla. Solo tarda unos segundos y lo que ya guardaste se queda igual.</p>' +
                '<p class="fc-version-nueva__ojo" id="fc-vn-sin-guardar" role="alert" hidden>Tienes datos escritos sin guardar. Si actualizas ahora, se pierden.</p>' +
                '<button type="button" class="ui-btn ui-btn--primario ui-btn--36" id="fc-vn-actualizar">Actualizar</button>' +
                '<button type="button" class="ui-btn ui-btn--terciario" id="fc-vn-despues" hidden>Primero los guardo</button></div>';
            document.body.appendChild(capa);
            capaArribaViva(capa, function () { return !capa.hidden; });
            capa.querySelector("#fc-vn-actualizar").addEventListener("click", function () {
                this.disabled = true; this.textContent = "Actualizando…";
                irAVersion(VER.publicada);
            });
            capa.querySelector("#fc-vn-despues").addEventListener("click", function () {
                VER.pospuesta = Date.now() + VER_POSPONER;
                quitarDeArriba(capa); document.documentElement.classList.remove("fc-version-abierta");
                setTimeout(intentarVersion, VER_POSPONER + 100);
            });
        }
        var sucio = hayCambios();
        capa.querySelector("#fc-vn-sin-guardar").hidden = capa.querySelector("#fc-vn-despues").hidden = !sucio;
        enCapaArriba(capa);
        // Si la pantalla bloqueada ya estaba (llegó el aviso por otra pestaña), se queda encima
        capasArriba().forEach(function (c) { if (c !== capa && c.id === "fc-bloqueo-pantalla") enCapaArriba(c); });
        document.documentElement.classList.add("fc-version-abierta");
        setTimeout(function () { var b = document.getElementById("fc-vn-actualizar"); if (b) b.focus(); }, 50);
    }
    // Lo que esta pestaña supo de otra (evento «storage», el canal entre pestañas o la llave al volver): si es más nueva que
    // esta página, se muestra el aviso (o se espera, como siempre). No pregunta a la red.
    function supeDeVersion(v) {
        v = +v || 0;
        if (!(v > versionActual())) return "igual";
        if (v > VER.publicada) VER.publicada = v;
        return intentarVersion();
    }
    // A las demás pestañas del navegador, una vez por versión (el evento «storage» solo sale cuando la llave cambia)
    function avisarAPestanas(v) {
        if (!VER.canal || !(v > VER.avisada)) return;
        VER.avisada = v;
        try { VER.canal.postMessage({ version: v }); } catch (e) { /* canal cerrado: queda la llave */ }
    }
    function revisarVersion(ya) {
        if (!ya && (document.hidden || Date.now() - VER.ultima < VER_MIN)) return Promise.resolve("pronto");
        VER.ultima = Date.now();
        return versionPublicada().then(function (v) {
            if (!v) return "sin-dato";                              // red caída, error o respuesta sin versión: nada
            // Las demás pestañas (y las páginas que se abran después) se enteran sin preguntar
            if (+(leerLS(LLAVE_VER) || 0) !== v) ponerLS(LLAVE_VER, String(v));
            if (v <= versionActual()) return "igual";
            avisarAPestanas(v);
            VER.publicada = Math.max(VER.publicada, v);
            return intentarVersion();
        });
    }
    // Al volver a la pestaña: primero lo que ya sabe el navegador (la llave), luego la consulta de siempre
    function alVolverVersion() {
        if (document.hidden) return;
        supeDeVersion(Math.max(VER.publicada, +(leerLS(LLAVE_VER) || 0)));
        revisarVersion(false);
    }
    // En un marco (ventana de Configuración, panel) el aviso lo da la página de arriba
    if (!enMarco) {
        setTimeout(function () { revisarVersion(true); }, VER_MIN);
        setInterval(function () { revisarVersion(false); }, VER_CADA);
        document.addEventListener("visibilitychange", alVolverVersion);
        window.addEventListener("focus", alVolverVersion);
        var abrirCanalVersion = function () {
            if (VER.canal) return;
            try {
                VER.canal = new BroadcastChannel("fc-version");
                VER.canal.onmessage = function (e) { supeDeVersion(e.data && e.data.version); };
            } catch (e) { VER.canal = null; }                       // navegador sin canal entre pestañas: quedan «storage» y la llave
        };
        window.addEventListener("pageshow", function (e) {                                                // volvió con Atrás (página guardada)
            if (!e.persisted) return;
            abrirCanalVersion();
            supeDeVersion(+(leerLS(LLAVE_VER) || 0));
            revisarVersion(true);
        });
        // Al irse de la página el canal se cierra: abierto, algunos navegadores no guardan la página para «Atrás»
        window.addEventListener("pagehide", function () {
            if (!VER.canal) return;
            try { VER.canal.close(); } catch (e) { /* ya cerrado */ }
            VER.canal = null;
        });
        window.addEventListener("storage", function (e) { if (e.key === LLAVE_VER) supeDeVersion(e.newValue); });
        abrirCanalVersion();
        // Para las pruebas de pantalla: revisa ya, sin esperar el minuto
        window.Fiscontable.revisarVersion = function () { return revisarVersion(true); };
    }

    window.addEventListener("pageshow", function (e) {
        if (!e.persisted) return;
        if (marcaSalio()) { irALoginPorSalida(marcaSalio()); return; }
        fetch(API + "/api/mi-perfil", { credentials: "include", cache: "no-store" }).then(function (r) {
            // 24-nov-2026 (revisión): la sesión venció sin «Cerrar sesión»: como manejarErrorPerfil, al entrar regresa a esta página
            if (r.status === 403) {          // 21-dic-2026: ¿la cerró el servidor por inactividad? Entonces se dice por qué
                r.json().then(function (d) { return cierreDelServidor(d && d.detail); }, function () { return 0; }).then(function (h) {
                    if (h) { sesionCerradaPorInactividad(h); return; }
                    olvidarCuenta();
                    document.documentElement.style.visibility = "hidden";
                    if (!enMarco) location.replace(urlEntrar("sesion"));
                });
                return;
            }
            if (r.status === 401) {
                olvidarCuenta();
                document.documentElement.style.visibility = "hidden";
                if (!enMarco) location.replace(urlEntrar("sesion"));
            }
        }, function () { /* sin red: se queda; lo siguiente que pida lo dirá */ });
    });

    /* Lo personal que este navegador guarda de quien entró (para pintar la barra sin «brinquito», las empresas recientes,
       la foto de la pantalla bloqueada, el saldo a favor de IVA escrito a mano…). Se borra al cerrar sesión, al cerrarse
       por inactividad y cuando el servidor dice que ya no hay sesión. Las preferencias (tema, densidad, columnas, vistas,
       filtros, modo de entrada) se quedan: no son de la persona sino del equipo. Una llave personal nueva va en esta lista. */
    var LLAVES_PERSONALES = ["fc-barra-ultima", "fc-aviso-acceso", "fc-letreros", "fc-empresas-recientes", "fc-foto", "fc-ya-entro", "fc-recientes"];
    var PREFIJOS_PERSONALES = ["iva:saldo:"];
    function olvidarCuenta() {
        // 25-dic-2026: quien guarda algo de la persona al salir de la página (la captura de Facturar) ya no lo vuelve a escribir
        window.dispatchEvent(new CustomEvent("fiscontable:olvidar"));
        try {
            LLAVES_PERSONALES.forEach(function (k) { localStorage.removeItem(k); });
            for (var i = localStorage.length - 1; i >= 0; i--) {
                var k = localStorage.key(i);
                if (k && PREFIJOS_PERSONALES.some(function (pre) { return k.indexOf(pre) === 0; })) localStorage.removeItem(k);
            }
        } catch (e) { /* sin almacenamiento */ }
        try {                                 // todo lo de la pestaña, menos la marca contra las vueltas a «Entrar» (irAEntrar)
            var vuelta = sessionStorage.getItem("fc-entrar");
            sessionStorage.clear();
            if (vuelta) sessionStorage.setItem("fc-entrar", vuelta);
        } catch (e) { /* sin almacenamiento */ }
    }
    function ponerMarcaSalio(motivo, horas) {
        var marca = { motivo: motivo, en: Date.now() };
        if (horasCierre(horas)) marca.horas = horasCierre(horas);
        try { localStorage.setItem(LLAVE_SALIO, JSON.stringify(marca)); } catch (e) { /* sin almacenamiento */ }
    }

    function manejarErrorPerfil(tipo, motivo, horas) {
        // Sin perfil no hay selectores: el lugar que se apartó para ellos se suelta. El nombre de la vez pasada se vacía
        // (24-nov-2026, revisión: escondido con «hidden» ya no volvía a salir si «Reintentar» traía el perfil)
        var nom = document.getElementById("fc-nombre-corto");
        if (nom && nom.classList.contains("fc-accion--reservada")) { nom.textContent = ""; nom.classList.remove("fc-accion--reservada"); }
        document.querySelectorAll(".fc-accion--reservada").forEach(function (b) { b.hidden = true; b.classList.remove("fc-accion--reservada"); });
        var cajaAviso = document.getElementById("fc-aviso"); if (cajaAviso) delete cajaAviso.dataset.guardado;
        if (tipo === "bloqueada") {
            aviso(motivo, [{ texto: "Cerrar sesión", href: API + "/cdn-cgi/access/logout" },
                           { texto: "Reintentar", accion: function () { promesaPerfil = null; iniciarPerfil(); } }]);
            document.dispatchEvent(new CustomEvent("fc:perfil", { detail: null }));
            return;
        }
        if (tipo === "cerrada") {           // 21-dic-2026: el servidor la cerró por inactividad: directo a «Iniciar sesión», con el porqué
            sesionCerradaPorInactividad(horas);
            document.dispatchEvent(new CustomEvent("fc:perfil", { detail: null }));
            return;
        }
        // Revisión del 21-dic-2026: al abrir una página el perfil y las consultas del módulo salen juntos. Si el cierre por
        // inactividad (con su porqué) le tocó a otra consulta, al perfil le llega enseguida el 403 de siempre: esta pestaña ya va
        // a «Iniciar sesión» con el porqué y este segundo aviso no lo pisa (borraba el motivo y salía «Tu sesión terminó»).
        if (yendoPorCierre) { document.dispatchEvent(new CustomEvent("fc:perfil", { detail: null })); return; }
        var entrar = urlEntrar("sesion");
        var reintentar = { texto: "Reintentar", accion: function () { promesaPerfil = null; iniciarPerfil(); } };
        if (tipo === "sesion") {
            olvidarCuenta();                 // 23-nov-2026 (I.1): sin sesión, lo personal guardado en el navegador ya no sirve
            entrar = urlEntrar("sesion");
            if (!irAEntrar("sesion")) aviso("Tu sesión terminó. Inicia sesión de nuevo para continuar.", [{ texto: "Iniciar sesión", href: entrar }, reintentar]);
            document.dispatchEvent(new CustomEvent("fc:perfil", { detail: null }));
            return;
        }
        // Sin respuesta: o no hay sesión (Cloudflare pide entrar y el navegador lo ve como error de red) o el
        // servidor está caído. Una ruta pública del servidor lo distingue.
        servidorResponde().then(function (responde) {
            if (responde && irAEntrar("sesion")) return;
            if (responde) aviso("Tu sesión terminó. Inicia sesión de nuevo para continuar.", [{ texto: "Iniciar sesión", href: entrar }, reintentar]);
            else aviso("El servidor no responde en este momento. Si usas el Agente, lo que ya bajó sigue en tu PC y lo que termine se sube solo al volver. Intenta en unos minutos.", [reintentar]);
        });
        document.dispatchEvent(new CustomEvent("fc:perfil", { detail: null }));
    }

    // A la pantalla «Entrar» (y de regreso a esta página al iniciar sesión). Si se acaba de ir y volvió sin sesión,
    // no se manda otra vez: se muestra el aviso, para no dar vueltas. Dentro de un marco (iframe) no se navega.
    function irAEntrar(motivo) {
        if (window.top !== window) return false;
        var ahora = Date.now(), antes = 0;
        try { antes = +sessionStorage.getItem("fc-entrar") || 0; } catch (e) { /* sin almacenamiento */ }
        if (ahora - antes < 20000) return false;
        try { sessionStorage.setItem("fc-entrar", String(ahora)); } catch (e) { /* sin almacenamiento */ }
        location.replace(urlEntrar(motivo));
        return true;
    }

    // La pantalla «Iniciar sesión» con la dirección limpia (fiscontable.app/login): el motivo y la página a la que se
    // regresa se le pasan por dentro (sessionStorage de esta pestaña), no en la barra de direcciones.
    function urlEntrar(motivo) {
        try { sessionStorage.setItem("fc-entrar-datos", JSON.stringify({ motivo: motivo, volver: location.href, en: Date.now() })); }
        catch (e) { return "/login?motivo=" + motivo + "&volver=" + encodeURIComponent(location.href); }
        return "/login";
    }

    // ¿Responde el servidor? Ruta pública (la usan las PCs con el agente): sin token contesta 401, que basta.
    function servidorResponde() {
        var c = new AbortController();
        setTimeout(function () { c.abort(); }, 7000);
        return fetch(API + "/agente/v1/hola", { signal: c.signal, cache: "no-store" })
            .then(function () { return true; }, function () { return false; });
    }

    async function iniciarPerfil() {
        var cajaAviso = document.getElementById("fc-aviso");
        if (!(cajaAviso && cajaAviso.dataset.guardado)) ocultarAviso();      // el guardado aparta su lugar (invisible) hasta confirmarlo
        var p = await perfil();
        if (p && p._error) { manejarErrorPerfil(p._error, p.motivo, p.horas); return; }
        try { sessionStorage.removeItem("fc-entrar"); localStorage.setItem("fc-ya-entro", "1"); localStorage.removeItem(LLAVE_SALIO); } catch (e) { /* sin almacenamiento */ }
        pintarPerfil(p);
    }

    /* ------------------------------------------------ «Preparar reinicio» (24-nov-2026)
       El administrador anuncia un reinicio desde Administración › Sistema › Portal y acciones. Llega con /api/mi-perfil al abrir
       y con la campana (/api/actividad, cada minuto): un letrero que flota abajo con la cuenta regresiva. La hora se cuenta
       desde los segundos que dice el servidor (no del reloj de la PC). Cuando el servidor vuelve, ya no llega y se quita. */
    var reinicio = { fin: 0, reloj: null };
    function avisoReinicio(r) {
        var caja = document.getElementById("fc-reinicio");
        if (!r || typeof r.faltan_seg !== "number" || window.top !== window) {
            reinicio.fin = 0;
            if (reinicio.reloj) { clearInterval(reinicio.reloj); reinicio.reloj = null; }
            if (caja) caja.remove();
            return;
        }
        reinicio.fin = Date.now() + r.faltan_seg * 1000;
        reinicio.hora = r.hora || "";
        if (!caja) {
            caja = document.createElement("div");
            caja.id = "fc-reinicio";
            caja.className = "fc-reinicio";
            caja.setAttribute("role", "status");
            // encima de los letreros que flotan abajo (--letreros-hueco), sin taparlos
            caja.style.cssText = "position:fixed;left:50%;bottom:calc(16px + var(--letreros-hueco, 0px));transform:translateX(-50%);z-index:900;" +
                "width:max-content;max-width:min(760px, calc(100vw - 32px));box-sizing:border-box;display:flex;gap:12px;align-items:flex-start;padding:12px 14px 12px 16px;" +
                "border-radius:12px;font-size:13.5px;font-weight:600;line-height:1.4;background:rgb(var(--av-50));color:rgb(var(--av-600));" +
                "border:1px solid rgb(var(--av-200));box-shadow:0 8px 24px rgba(15,23,42,.14)";
            caja.innerHTML = '<span data-r="texto"></span><button type="button" data-r="cerrar" aria-label="Ocultar por ahora" title="Ocultar por ahora (vuelve a salir el último minuto)" ' +
                'style="background:none;border:0;cursor:pointer;font-size:14px;opacity:.7;padding:0 2px;color:inherit;line-height:1.4">✕</button>';
            // revisión 24-nov-2026: «✕» vale para ESTE aviso en todas las páginas (antes volvía a salir en cada página que se abría)
            caja.querySelector('[data-r="cerrar"]').addEventListener("click", function () {
                try { localStorage.setItem("fc-reinicio-oculto", reinicio.hora); } catch (e) { /* sin almacenamiento */ }
                pasoReinicio();
            });
            document.body.appendChild(caja);
        }
        pasoReinicio();
        if (!reinicio.reloj) reinicio.reloj = setInterval(pasoReinicio, 1000);
    }
    function pasoReinicio() {
        var caja = document.getElementById("fc-reinicio");
        if (!caja || !reinicio.fin) return;
        var faltan = Math.round((reinicio.fin - Date.now()) / 1000);
        var hora = new Date(reinicio.fin).toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit", timeZone: "America/Mexico_City" });
        var texto = faltan > 0
            ? "Fiscontable se actualiza a las " + hora + " (en " + Math.floor(faltan / 60) + ":" + ("0" + (faltan % 60)).slice(-2) +
              "). Guarda lo que estés haciendo; en ese rato no timbres, no mandes envíos ni valides XML. Tarda uno o dos minutos." +
              " Mientras, no se empiezan descargas nuevas."
            : "Fiscontable se está actualizando. Si algo no responde, espera un minuto y vuelve a intentar.";
        var oculto = false;
        try { oculto = !!reinicio.hora && localStorage.getItem("fc-reinicio-oculto") === reinicio.hora; } catch (e) { /* sin almacenamiento */ }
        caja.hidden = oculto && faltan > 60;         // «✕»: se oculta, pero el último minuto vuelve a salir
        var span = caja.querySelector('[data-r="texto"]');
        if (span.textContent !== texto) span.textContent = texto;
    }

    /* ------------------------------------------------ letreros globales */
    /* Los publica el administrador desde Administración → Sistema y llegan
       con /api/mi-perfil: el modo mantenimiento (no se cierra) y el aviso
       global (se puede cerrar; vuelve a salir si el aviso cambia). */

    var LLAVE_BARRA = "fc-barra-ultima";
    function barraGuardada() {
        try { return JSON.parse(localStorage.getItem(LLAVE_BARRA) || "{}") || {}; } catch (e) { return {}; }
    }
    // Lo que quedó en la barra con el perfil (para apartar su lugar la próxima vez) y los botones ya confirmados
    function guardarBarra() {
        var g = {};
        [["espacio", "fc-btn-espacio", "fc-espacio-nombre"], ["empresa", "fc-btn-empresa", "fc-empresa-nombre"], ["periodo", "fc-btn-periodo", "fc-periodo-nombre"]].forEach(function (x) {
            var b = document.getElementById(x[1]), t = document.getElementById(x[2]);
            if (b) b.classList.remove("fc-accion--reservada");
            if (b && !b.hidden && t) g[x[0]] = t.textContent;
        });
        var n = document.getElementById("fc-nombre-corto"); if (n) { n.classList.remove("fc-accion--reservada"); g.nombre = n.textContent; }
        try { localStorage.setItem(LLAVE_BARRA, JSON.stringify(g)); } catch (e) { /* sin almacenamiento */ }
    }

    // El aviso de acceso («Tu acceso venció…», «Conecta tu PC…») sale con el perfil: igual que los letreros, nace en su lugar
    // con lo de la vez pasada; si cambia, el nuevo va encima del contenido y el lugar del viejo se queda hasta la siguiente página.
    var LLAVE_AVISO_ACCESO = "fc-aviso-acceso";
    function avisoDeAcceso(texto, acciones, desdeGuardado) {
        var caja = document.getElementById("fc-aviso");
        if (!caja) return;
        // 23-nov-2026 (I.1): el de la vez pasada solo aparta su lugar (invisible): puede traer el nombre del titular
        if (desdeGuardado) { aviso(texto, acciones); caja.dataset.guardado = texto; caja.style.visibility = "hidden"; return; }
        try { if (texto) localStorage.setItem(LLAVE_AVISO_ACCESO, JSON.stringify({ texto: texto, acciones: acciones || [] })); else localStorage.removeItem(LLAVE_AVISO_ACCESO); }
        catch (e) { /* sin almacenamiento */ }
        var previo = caja.dataset.guardado; delete caja.dataset.guardado;
        if (previo && previo === texto && !caja.hidden) { caja.style.visibility = ""; return; }   // el mismo: nada se mueve, ya se ve
        if (!texto) { if (previo && !caja.hidden) caja.style.visibility = "hidden"; return; }
        aviso(texto, acciones);
        if (!previo && document.querySelector("main")) caja.classList.add("fc-aviso--encima");
    }

    /* 19-nov-2026 (el dueño: el «brinquito» al cargar): los letreros (SAT sin responder, mantenimiento, aviso general) llegaban
       con el perfil, ya pintada la página, y la empujaban hacia abajo. Ahora: los generales se guardan en este navegador
       y salen desde el primer cuadro (junto con la barra); si al llegar el perfil son los mismos, no se mueve nada. Si
       cambiaron, el letrero nuevo sale encima del contenido (sin empujarlo) y el lugar del viejo se queda vacío hasta la
       siguiente página. */
    var LLAVE_LETREROS = "fc-letreros", HORAS_LETREROS = 12;
    function letrerosGuardados() {
        try {
            var g = JSON.parse(localStorage.getItem(LLAVE_LETREROS) || "null");
            return g && g.t > Date.now() - HORAS_LETREROS * 3600000 ? g.p : null;
        } catch (e) { return null; }
    }
    function guardarLetreros(p) {
        // Solo lo general (igual para todos): lo de cada persona no se deja en el navegador
        try { localStorage.setItem(LLAVE_LETREROS, JSON.stringify({ t: Date.now(), p: { mantenimiento: p.mantenimiento, reinicio: p.reinicio || null, aviso: p.aviso, sat_fallas: p.sat_fallas, rol: p.rol } })); }
        catch (e) { /* sin almacenamiento */ }
    }

    // 19-nov-2026: el letrero que flota abajo (p. ej. «El SAT no está respondiendo») no debe tapar lo último de la página
    // en el celular: mientras se ve, la página deja ese espacio abajo para poder desplazarse por encima de él
    function huecoLetreros(c) {
        var flota = c && c.isConnected && c.classList.contains("fc-letreros--encima") && c.children.length;
        if (c && flota === 0) c.remove();
        document.documentElement.style.setProperty("--letreros-hueco", flota ? c.offsetHeight + "px" : "0px");
        document.documentElement.classList.toggle("fc-con-letrero-encima", !!flota);
    }

    function pintarLetreros(p, desdeGuardados) {
        var viejo = document.getElementById("fc-letreros");
        var barra = document.querySelector(".fc-barra");
        if (!barra) return;
        if (!desdeGuardados) guardarLetreros(p);

        var caja = document.createElement("div");
        caja.id = "fc-letreros";

        function letrero(texto, colores, cerrable, alCerrar, enlace) {
            var fila = document.createElement("div");
            fila.className = "fc-letrero";
            fila.setAttribute("role", "status");
            fila.style.cssText = "display:flex;align-items:flex-start;gap:12px;justify-content:center;" +
                "padding:10px 16px;font-size:13.5px;font-weight:600;line-height:1.4;" + colores;
            var t = document.createElement("span");
            t.textContent = texto;
            t.style.maxWidth = "900px";
            fila.appendChild(t);
            if (enlace) {
                var a = document.createElement("a");
                a.href = enlace.href; a.textContent = enlace.texto;
                a.style.cssText = "color:inherit;text-decoration:underline;white-space:nowrap";
                fila.appendChild(a);
            }
            if (cerrable) {
                var b = document.createElement("button");
                b.type = "button";
                b.textContent = "✕";
                b.title = "Ocultar este aviso";
                b.setAttribute("aria-label", "Ocultar este aviso");
                b.style.cssText = "background:none;border:0;cursor:pointer;font-size:14px;opacity:.7;padding:0 4px;color:inherit";
                b.addEventListener("click", function () { fila.remove(); alCerrar(); huecoLetreros(caja); });
                fila.appendChild(b);
            }
            caja.appendChild(fila);
        }

        if (p.mantenimiento && !(p.reinicio && typeof p.reinicio.faltan_seg === "number")) {     // con «Preparar reinicio», lo dice su aviso
            letrero("Portal en mantenimiento: por ahora no se pueden iniciar descargas nuevas. Lo que ya estaba corriendo sigue." +
                (p.rol === "admin" ? " (Tú, como administrador, sigues pudiendo usar todo.)" : ""),
                "background:rgb(var(--av-50));color:rgb(var(--av-600));border-bottom:1px solid rgb(var(--av-200))", false);
        }
        if (p.aviso && p.aviso.texto) {
            var clave = "fc-aviso-oculto:" + (p.aviso.publicado_en || "") + ":" + p.aviso.texto;
            var oculto = false;
            try { oculto = localStorage.getItem("fc-aviso-oculto") === clave; } catch (e) { /* sin almacenamiento */ }
            if (!oculto) {
                letrero(p.aviso.texto,
                    p.aviso.tipo === "atencion"
                        ? "background:rgb(var(--av-50));color:rgb(var(--av-600));border-bottom:1px solid rgb(var(--av-200))"
                        : "background:rgb(var(--in-50));color:rgb(var(--in-600));border-bottom:1px solid rgb(var(--in-200))",
                    true,
                    function () { try { localStorage.setItem("fc-aviso-oculto", clave); } catch (e) { /* nada */ } });
            }
        }
        // Cuenta de revisión de Microsoft Store: que quien revisa sepa qué está viendo (no se puede cerrar)
        if (esRevision(p)) {                     // 14-dic-2026: ya no es «.invalid» (es demok31@fiscontable.app)
            letrero("Cuenta de revisión: puedes recorrer todo Fiscontable, pero no guardar cambios ni hacer trámites. " +
                "Las empresas son de ejemplo. Para ver trabajar el Agente, ponle el código de revisión de las notas.",
                "background:rgb(var(--g-50));color:rgb(var(--g-800));border-bottom:1px solid rgb(var(--g-200))", false);
        }
        // Lo pone solo el monitor del SAT (Administración → Sistema) mientras un servicio no responde.
        if (p.sat_fallas && p.sat_fallas.length) {
            var claveSat = "fc-sat-oculto:" + p.sat_fallas.map(function (s) { return s.servicio + "@" + (s.desde || ""); }).join(",");
            var ocultoSat = false;
            try { ocultoSat = localStorage.getItem("fc-sat-oculto") === claveSat; } catch (e) { /* sin almacenamiento */ }
            if (!ocultoSat) {
                var nombres = p.sat_fallas.map(function (s) { return s.nombre; });
                var lista = nombres.length > 1 ? nombres.slice(0, -1).join(", ") + " y " + nombres[nombres.length - 1] : nombres[0];
                letrero("El SAT no está respondiendo en: " + lista + ". Lo que pidas ahí puede fallar; conviene intentarlo más tarde. " +
                    "Este aviso se retira automáticamente cuando el servicio se restablezca.",
                    "background:rgb(var(--er-50));color:rgb(var(--er-600));border-bottom:1px solid rgb(var(--er-200))",
                    true,
                    function () { try { localStorage.setItem("fc-sat-oculto", claveSat); } catch (e) { /* nada */ } });
            }
        }
        // Una PC se vinculó a esta cuenta y no recibe trámites hasta que su dueño la apruebe
        if (p.pcs_por_aprobar && p.pcs_por_aprobar.length && location.pathname.indexOf("/agente/") !== 0) {
            letrero("Se conectó una PC nueva a tu cuenta (" + p.pcs_por_aprobar.join(", ") + "). Si fuiste tú, apruébala; si no, desconéctala.",
                "background:rgb(var(--av-50));color:rgb(var(--av-600));border-bottom:1px solid rgb(var(--av-200))", false, null,
                { href: "/agente/", texto: "Revisar" });
        }
        // Invitación a un despacho: se acepta o se rechaza aquí mismo (y en la ventana que sale al entrar)
        if (invitacionPendiente(p)) {
            var inv = invitacionPendiente(p);
            letrero((quienInvito(inv) ? quienInvito(inv) + " te invitó" : "Te invitaron") + " al despacho «" + inv.despacho + "» (" + inv.papel + "). " +
                "Acéptala para trabajar con las empresas del despacho.",
                "background:rgb(var(--in-50));color:rgb(var(--in-600));border-bottom:1px solid rgb(var(--in-200))", false);
            var fila = caja.lastChild;
            fila.id = "fc-letrero-invitacion";
            [["Aceptar", true], ["Rechazar", false]].forEach(function (x) {
                var b = document.createElement("button");
                b.type = "button"; b.textContent = x[0];
                b.className = "fc-letrero__boton" + (x[1] ? " fc-letrero__boton--principal" : "");
                b.dataset.invitacion = x[1] ? "aceptar" : "rechazar";
                b.addEventListener("click", function () { responderInvitacion(x[1], b); });
                fila.appendChild(b);
            });
        }
        var firma = Array.prototype.map.call(caja.children, function (f) { return f.textContent; }).join("|");
        caja.dataset.firma = firma;
        if (desdeGuardados) {                                  // primer cuadro: en su lugar, como siempre
            if (viejo) viejo.remove();
            if (caja.children.length) barra.insertAdjacentElement("afterend", caja);
            return;
        }
        if (viejo && viejo.dataset.firma === firma && !viejo.classList.contains("fc-letreros--encima")) {
            viejo.replaceWith(caja);                           // los mismos: mismo alto, nada se mueve
            return;
        }
        if (viejo && viejo.classList.contains("fc-letreros--encima")) { viejo.remove(); huecoLetreros(null); }
        else if (viejo) {
            // Su lugar se queda (vacío) hasta la siguiente página; si la persona se desplaza hacia abajo y ya no se ve, se
            // quita: el navegador sostiene lo que está a la vista, así que nada brinca
            viejo.id = "fc-letreros-lugar"; viejo.style.visibility = "hidden";
            var soltarLugar = function () {
                if (viejo.getBoundingClientRect().bottom < 0) { viejo.remove(); window.removeEventListener("scroll", soltarLugar); }
            };
            window.addEventListener("scroll", soltarLugar, { passive: true });
        }
        if (!caja.children.length) return;
        // Ya hay algo pintado debajo: el letrero nuevo va encima del contenido, sin empujarlo
        if (document.querySelector("main")) caja.classList.add("fc-letreros--encima");
        barra.insertAdjacentElement("afterend", caja);
        huecoLetreros(caja);
    }

    /* ------------------------------------------------ invitación a un despacho
       19-nov (pruebas reales): quien entra por el enlace de la invitación tiene una cuenta nueva sin licencia propia. Antes
       veía «Tu acceso venció…» y un letrero azul que pasaba desapercibido. Ahora, en cuanto termina lo obligatorio del
       primer ingreso (Términos, nombre, PIN), sale esta ventana; el letrero de arriba se queda mientras no responda. */
    async function responderInvitacion(acepta, boton) {
        var inv = invitacionPendiente();
        if (!inv) return;
        if (!acepta && !(await preguntar("¿Rechazar la invitación al despacho «" + inv.despacho + "»?"))) return;
        var botones = document.querySelectorAll("[data-invitacion]");
        botones.forEach(function (b) { b.disabled = true; });
        if (boton && boton.classList.contains("ui-btn")) boton.classList.add("ui-btn--cargando");
        try {
            var r = await fetch(API + "/api/despacho/invitacion/" + (acepta ? "aceptar" : "rechazar"), { method: "POST", credentials: "include" });
            if (!r.ok) throw new Error(await window.Fiscontable.leerError(r));
            try {
                sessionStorage.removeItem("fc-invitacion-vista");
                if (acepta) { sessionStorage.setItem("fc-espacio-cambio", "despacho"); sessionStorage.setItem("fc-invitacion-aceptada", inv.despacho); }
            } catch (er) { /* sin almacenamiento */ }
            // Recarga limpia: al aceptar, al Inicio ya dentro del despacho; al rechazar, la misma página con su estado real.
            // La ventana se cierra antes (con una ventana abierta, la transición entre páginas del navegador se aborta)
            var dlg = document.getElementById("fc-invitacion");
            if (dlg && dlg.open) dlg.close();
            if (acepta) location.href = INICIO; else location.reload();
        } catch (er) {
            botones.forEach(function (b) { b.disabled = false; });
            if (boton) boton.classList.remove("ui-btn--cargando");
            aviso(er.message || "No se pudo responder la invitación.");
        }
    }

    function abrirInvitacion() {
        var inv = invitacionPendiente();
        if (!inv) return;
        var dlg = document.getElementById("fc-invitacion");
        if (dlg) { if (!dlg.open) dlg.showModal(); return; }
        dlg = document.createElement("dialog");
        dlg.id = "fc-invitacion";
        dlg.className = "fc-modal fc-modal--chica";
        dlg.setAttribute("aria-labelledby", "fc-invitacion-titulo");
        var quien = quienInvito(inv);
        dlg.innerHTML = '<div class="fc-modal__cabeza"><div><h2 id="fc-invitacion-titulo"></h2><p></p></div>' +
            '<button type="button" class="fc-modal__cerrar" data-cerrar aria-label="Responder después" title="Responder después">✕</button></div>' +
            '<div class="fc-modal__cuerpo"><p class="fc-invitacion__texto">Al aceptar, trabajas con las empresas del despacho y con los módulos que te asigne el titular. ' +
            "Tu cuenta queda cubierta por la licencia del despacho.</p></div>" +
            '<div class="fc-modal__pie"><button type="button" class="ui-btn ui-btn--secundario ui-btn--36" data-invitacion="rechazar">Rechazar</button>' +
            '<button type="button" class="ui-btn ui-btn--primario ui-btn--36" data-invitacion="aceptar">Aceptar invitación</button></div>';
        dlg.querySelector("h2").textContent = (quien ? quien + " te invitó" : "Te invitaron") + " al despacho «" + inv.despacho + "»";
        dlg.querySelector(".fc-modal__cabeza p").textContent = "Entrarías como " + String(inv.papel || "Miembro").toLowerCase() + ".";
        dlg.addEventListener("click", function (e) {
            var b = e.target.closest("[data-invitacion]");
            if (b) { responderInvitacion(b.dataset.invitacion === "aceptar", b); return; }
            if (e.target.closest("[data-cerrar]")) dlg.close();
        });
        document.body.appendChild(dlg);
        dlg.showModal();
        var ok = dlg.querySelector('[data-invitacion="aceptar"]');
        if (ok) ok.focus();
    }

    function pedirInvitacion(p) {
        var inv = invitacionPendiente(p);
        if (!inv || p.es_revision || window.top !== window.self || document.documentElement.classList.contains("fc-incrustado")) return;
        var clave = inv.despacho + "|" + (inv.invito || "");
        try { if (sessionStorage.getItem("fc-invitacion-vista") === clave) return; } catch (e) { /* sin almacenamiento */ }
        var quietos = 0;
        (function esperar() {
            // Primero lo obligatorio del primer ingreso (Términos, nombre, PIN) y la pantalla bloqueada; luego la invitación
            var ocupado = document.querySelector("dialog[open], .fc-tour, #fc-modal-perfil.modal-active") || document.documentElement.classList.contains("fc-bloqueada") ||
                (p.bloqueo && !p.bloqueo.tiene_pin && !bloqueo.pin && !p.viendo_como);
            quietos = ocupado ? 0 : quietos + 1;
            if (quietos < 2) { setTimeout(esperar, 500); return; }
            if (!invitacionPendiente()) return;
            try { sessionStorage.setItem("fc-invitacion-vista", clave); } catch (e) { /* nada */ }
            abrirInvitacion();
        })();
    }
    // «Ver la invitación» (pantalla bloqueada de un módulo, Herramientas)
    document.addEventListener("click", function (e) {
        var a = e.target.closest && e.target.closest("[data-fc-invitacion]");
        if (!a) return;
        e.preventDefault();
        abrirInvitacion();
    });

    /* ------------------------------------------------ avisos y bloqueo */

    function aviso(mensaje, acciones) {
        // 26-nov-2026 (el dueño): lo que salió bien no se queda pegado arriba con el ícono de advertencia: aviso verde junto a lo
        // que se pulsó, que se quita solo (listo). Las advertencias, los errores y lo que trae botones siguen aquí.
        if (!(acciones && acciones.length) && esDeBien(mensaje)) { listo(mensaje); return; }
        var caja = document.getElementById("fc-aviso");
        if (!caja) return;
        // Servidor de respaldo: nucleo.js ya lo dijo una vez arriba; no se repite aquí (20-nov-2026)
        if (mensaje && mensaje === window.Fiscontable.MENSAJE_RESPALDO) return;
        document.getElementById("fc-aviso-texto").textContent = mensaje;
        var zona = document.getElementById("fc-aviso-acciones");
        zona.innerHTML = "";
        (acciones || []).forEach(function (a) {
            var el;
            if (a.href) {
                el = document.createElement("a");
                el.href = a.href;
                if (!a.mismaPestana) { el.target = "_blank"; el.rel = "noopener"; }
            } else {
                el = document.createElement("button");
                el.type = "button";
                el.addEventListener("click", a.accion);
            }
            el.className = "fc-btn";
            el.textContent = a.texto;
            zona.appendChild(el);
        });
        caja.hidden = false;
        caja.style.visibility = "";
    }

    document.addEventListener("click", function (e) {       // (26-nov) la ✕ de la advertencia de arriba
        var b = e.target.closest && e.target.closest(".fc-aviso__cerrar");
        if (b && b.parentNode) b.parentNode.hidden = true;
    });
    function ocultarAviso() {
        var caja = document.getElementById("fc-aviso");
        if (caja) caja.hidden = true;
    }

    /* ------------------------------------------------ módulos que el plan no incluye
       Todo sale de los permisos reales del usuario (su rol y sus ajustes propios): si el admin le da un módulo, se
       desbloquea solo. Al tocar uno bloqueado sale este aviso con el contacto que el admin puso en Permisos por rol. */
    var NOMBRE_PLAN = { admin: "Admin", plus: "Plus", pro: "Pro", standard: "Standard", demo: "Demo" };
    function planInfo() { return (perfilActual && perfilActual.planes) || { contacto: { texto: "Contacta al administrador para mejorar tu plan." }, proximos: [] }; }
    function nombrePlan() { var r = perfilActual && perfilActual.rol; return NOMBRE_PLAN[r] || (r ? r.charAt(0).toUpperCase() + r.slice(1) : ""); }
    function botonesContacto(modulo) {
        var c = planInfo().contacto || {}, correo = (perfilActual && (perfilActual.persona || perfilActual.correo)) || "";
        var texto = "Hola, quiero " + (modulo ? "agregar «" + modulo + "» a" : "mejorar") + " mi plan de Fiscontable" + (correo ? " (" + correo + ")" : "") + ".";
        var b = "";
        if (c.whatsapp) b += '<a class="fc-btn fc-btn--principal" target="_blank" rel="noopener" href="https://wa.me/' + esc(c.whatsapp) + "?text=" + encodeURIComponent(texto) + '">WhatsApp</a>';
        if (c.correo) b += '<a class="fc-btn" href="mailto:' + esc(c.correo) + "?subject=" + encodeURIComponent("Mejorar mi plan de Fiscontable") + "&body=" + encodeURIComponent(texto) + '">Correo</a>';
        return b;
    }
    function avisoPlan(clave) {
        var m = CATALOGO.filter(function (x) { return x.clave === clave; })[0];
        var dlg = document.getElementById("fc-plan");
        if (!dlg) {
            dlg = document.createElement("dialog");
            dlg.id = "fc-plan"; dlg.className = "fc-plan";
            document.body.appendChild(dlg);
            dlg.addEventListener("click", function (e) { if (e.target === dlg || e.target.closest("[data-cerrar]")) dlg.close(); });
        }
        var plan = nombrePlan();
        dlg.innerHTML = '<div class="fc-plan__caja"><div class="fc-plan__ico" style="--tono:' + (m ? m.tono : "rgb(var(--g-600))") + ";--tono-suave:" + (m ? m.suave : "rgb(var(--g-100))") + '">' +
            (m ? ico(m.icono, 1.7) : "") + '<span class="fc-plan__candado">' + ico(D.candado, 2) + "</span></div>" +
            "<h3>" + esc(m ? m.nombre : "Este módulo") + "</h3>" +
            "<p>No está incluido en tu plan" + (plan ? " <b>" + esc(plan) + "</b>" : "") + ".</p>" +
            (m ? '<p class="fc-plan__desc">' + esc(m.desc) + ".</p>" : "") +
            '<p class="fc-plan__contacto">' + esc((planInfo().contacto || {}).texto || "Contacta al administrador para mejorar tu plan.") + "</p>" +
            '<div class="fc-plan__botones">' + botonesContacto(m && m.nombre) + '<button type="button" class="fc-btn" data-cerrar>Entendido</button></div></div>';
        dlg.showModal();
    }
    // Cualquier módulo bloqueado (menú «Módulos», Herramientas, portada) lleva data-plan
    document.addEventListener("click", function (e) {
        var a = e.target.closest && e.target.closest("[data-plan]");
        if (!a) return;
        e.preventDefault(); e.stopPropagation();
        avisoPlan(a.dataset.plan);
    }, true);

    function bloquear(mensaje, extra) {
        var main = document.querySelector("main");
        if (!main) return;
        main.innerHTML = '<div class="fc-bloqueo">' + ico(D.candado, 1.6) +
            "<p>" + esc(mensaje) + "</p>" +
            '<div class="fc-plan__botones" style="margin-top:16px">' + (extra || "") +
            '<a class="fc-btn' + (extra ? "" : " fc-btn--principal") + '" href="/herramientas/">Ver mis herramientas</a></div></div>';
    }

    /**
     * Verifica que el usuario pueda usar este módulo ANTES de que llene
     * nada. Antes sólo Herramientas lo hacía; Declaraciones, Validador y
     * Conciliación dejaban que el backend rechazara al final.
     */
    async function exigirModulo(permiso) {
        var requerido = permiso || modulo.permiso;
        var p = await perfil();

        if (!p || p._error) {
            bloquear(p && p._error === "bloqueada" ? p.motivo : p && p._error === "sesion"
                ? "Tu sesión expiró. Recarga la página para entrar de nuevo."
                : "No pudimos conectar con el servidor. Intenta más tarde o contacta al administrador.");
            return false;
        }
        var inv = invitacionPendiente(p);
        if (inv && (p.solo_lectura || (requerido && !(p.modulos_permitidos || []).includes(requerido)))) {
            bloquear((quienInvito(inv) ? quienInvito(inv) + " te invitó" : "Te invitaron") + " al despacho «" + inv.despacho + "». " +
                "Acepta la invitación para trabajar con sus empresas.",
                '<button type="button" class="fc-btn fc-btn--principal" data-fc-invitacion>Ver la invitación</button>');
            return false;
        }
        if (requerido && (p.modulos_quitados || []).indexOf(requerido) !== -1) {
            var delModulo = CATALOGO.filter(function (m) { return m.permiso === requerido; })[0];
            bloquear("El titular del despacho no te dio acceso a " + ((modulo.permiso === requerido ? modulo : delModulo) || modulo).nombre + ". " +
                "Pídeselo a " + nombreTitular(p) + ".");
            return false;
        }
        // 22-nov-2026 (auditoría despacho-1): con «Solo puede consultar» (o en «Ver como») la página sí se abre; el letrero de
        // arriba dice por qué no se puede cambiar nada. Solo se bloquea si la licencia de verdad venció o el titular suspendió.
        if (p.despacho_suspendido && p.solo_lectura && !p.viendo_como) {
            bloquear(p.despacho_suspendido.texto);
            return false;
        }
        if (vencido(p)) {
            bloquear(p.espacio && p.espacio.tipo === "despacho"
                ? "La licencia del despacho venció. No puedes generar documentos hasta que el titular la renueve."
                : "Tu acceso venció. No puedes generar documentos hasta que se renueve. Contacta al administrador.",
                p.espacio && p.espacio.tipo === "despacho" ? "" : botonesContacto(null));
            return false;
        }
        if (requerido && !(p.modulos_permitidos || []).includes(requerido)) {
            var plan = nombrePlan();
            bloquear("Tu plan" + (plan ? " " + plan : " actual") + " no incluye " + modulo.nombre + ". " +
                ((planInfo().contacto || {}).texto || "Contacta al administrador para mejorar tu plan."), botonesContacto(modulo.nombre));
            return false;
        }
        return true;
    }

    /* ------------------------------------------------------- arranque */

    // 18-nov (el dueño: «sigue haciendo el saltito al dar F5»): al cargar, la página se recorría a la derecha animada (el margen de la
    // barra lateral y el ancho del logo tienen transición para cuando se pliega). Mientras arranca no hay transiciones: la página
    // nace ya en su lugar. Se vuelven a permitir cuando todo está pintado.
    document.documentElement.classList.add("fc-arrancando");
    (function () {
        function soltar() { setTimeout(function () { document.documentElement.classList.remove("fc-arrancando"); }, 350); }
        if (document.readyState === "complete") soltar(); else window.addEventListener("load", soltar);
    })();

    pintarBarra();
    if (letrerosGuardados()) pintarLetreros(letrerosGuardados(), true);
    (function () {
        var g = null; try { g = JSON.parse(localStorage.getItem(LLAVE_AVISO_ACCESO) || "null"); } catch (e) { g = null; }
        if (g && g.texto && !document.documentElement.classList.contains("fc-incrustado")) avisoDeAcceso(g.texto, (g.acciones || []).filter(function (a) { return a.href; }), true);
    })();
    pintarLateral();
    pintarPanel();
    pintarModalPerfil();

    document.getElementById("fc-btn-descargas").addEventListener("click", abrirDescargas);
    document.getElementById("fc-btn-actividad").addEventListener("click", abrirActividad);
    document.getElementById("fc-act-cerrar").addEventListener("click", cerrarActividad);
    document.getElementById("fc-act-velo").addEventListener("click", cerrarActividad);
    document.getElementById("fc-act-leidas").addEventListener("click", marcarActividadLeida);
    document.getElementById("fc-act-limpiar").addEventListener("click", limpiarActividad);
    document.getElementById("fc-act-cuerpo").addEventListener("click", clicActividad);
    document.getElementById("fc-av-alcance").addEventListener("click", clicAlcance);
    // Otra pestaña (o el marco de Configuración) marcó, limpió o vio algo: se pregunta ya, sin esperar el minuto
    window.addEventListener("storage", function (e) {
        if (e.key === LLAVE_ACT_CAMBIO) { actividad.version++; sondearActividad(); }
        else if (e.key === LLAVE_VISTOS) { leerVistos().forEach(function (id) { vistos.add(id); }); if (ultimaLista.length) refrescarContador(ultimaLista); if (panelAbierto) pintarLista(ultimaLista); }
    });
    document.addEventListener("keydown", function (e) {
        if (e.key !== "Escape" || !actividad.abierta) return;
        if (actividad.eligiendo) { actividad.eligiendo = false; pintarAlcance(); return; }      // Esc cierra primero la búsqueda de empresa
        if (actividad.atendiendo && !document.querySelector("dialog[open]")) { modoAtender(false); return; }      // … y el modo de selección de «Atender…»
        cerrarActividad();
    });
    setTimeout(sondearActividad, 1500);
    setInterval(sondearActividad, 60000);
    document.getElementById("fc-panel-cerrar").addEventListener("click", cerrarDescargas);
    document.getElementById("fc-velo").addEventListener("click", cerrarDescargas);
    document.getElementById("fc-panel-cuerpo").addEventListener("click", accionPanel);
    // 25-nov-2026: las dos pestañas del cajón (Mis pedidos · Automáticas), el alcance, los bloques y las rondas
    function repintarCajon(que) {
        pintarControles();
        if (que === "alcance") sondear();
        pintarLista(ultimaLista);
        if (dsc.pestana === "automaticas") pedirAutomaticas(false).then(function () { if (panelAbierto) { pintarControles(); pintarLista(ultimaLista); } });
    }
    atenderControles(document.getElementById("fc-dsc-barra"), repintarCajon);
    document.getElementById("fc-panel-cuerpo").addEventListener("click", function (e) { clicDescargas(e, repintarCajon); });
    document.getElementById("fc-panel-cuerpo").addEventListener("input", buscarEnRonda);

    prepararEmpresas();
    prepararEspacios();
    prepararModulos();

    // Instructivo de la herramienta
    var botonAyuda = document.getElementById("fc-ayuda");
    if (botonAyuda) botonAyuda.addEventListener("click", function () {
        var pasos = AYUDA[ancla.dataset.ayuda || clave] || [];
        var caja = document.getElementById("fc-ayuda-modal");
        if (!caja) {
            caja = document.createElement("div");
            caja.id = "fc-ayuda-modal";
            caja.className = "fc-ayuda-modal";
            caja.addEventListener("click", function (e) { if (e.target === caja || e.target.closest("[data-cerrar]")) caja.hidden = true; });
            document.addEventListener("keydown", function (e) { if (e.key === "Escape") caja.hidden = true; });
            document.body.appendChild(caja);
        }
        // G-15: dos opciones — la guía rápida (texto) y el recorrido visual (resalta cada parte de la pantalla)
        caja.innerHTML = '<div class="fc-ayuda-modal__caja" role="dialog" aria-label="Cómo se usa">' +
            "<h2>Cómo se usa · " + esc(ancla.dataset.titulo || modulo.nombre) + "</h2>" +
            '<p class="fc-ayuda-modal__sub">Guía rápida</p>' +
            "<ol>" + pasos.map(function (p) { return "<li>" + esc(p) + "</li>"; }).join("") + "</ol>" +
            // 11-dic-2026: «Conecta tu PC» se repite desde aquí
            '<p class="fc-ayuda-modal__extra">¿Vas a conectar tu PC con Fiscontable Agente? <button type="button" class="fc-enlace-chico" data-conecta-pc>Te guiamos paso a paso</button></p>' +
            '<div class="fc-ayuda-modal__pie">' + (esAdminActual ? '<button type="button" class="ui-btn ui-btn--terciario ui-btn--32" data-editar-guia>Editar guía</button>' : "") +
            '<button type="button" class="ui-btn ui-btn--secundario ui-btn--32" data-recorrido>Recorrido visual</button>' +
            '<button type="button" class="fc-ayuda-modal__cerrar" data-cerrar>Entendido</button></div></div>';
        caja.hidden = false;
        caja.querySelector("[data-recorrido]").addEventListener("click", function () { caja.hidden = true; recorrido(clave, pasos); });
        var eg = caja.querySelector("[data-editar-guia]");
        if (eg) eg.addEventListener("click", function () { caja.hidden = true; editarTexto("ayuda." + (ancla.dataset.ayuda || clave), pasos.join(" · ")); });
    });

    /* ------------------------------------------------- recorrido visual (G-15)
       Resalta, uno por uno, los elementos que se ven en esta pantalla y explica para qué sirven. Lo que ya viste se
       recuerda (fc-recorrido:<módulo>). Fiscontable.recorrido(clave, pasos) lo abre desde cualquier lado. */
    var PASOS_COMUNES = [
        ["#fc-lateral", "Barra lateral", "Todos los módulos por grupo. Pliégala con «Contraer»; Ctrl+K busca cualquier módulo por su nombre."],
        ["#fc-btn-empresa", "Empresa activa", "Con quién trabajas. Todos los módulos la usan; las favoritas salen primero."],
        ["#fc-btn-periodo", "Periodo general", "El mes con el que abren los módulos que trabajan por periodo."],
        [".mod-acciones--barra", "Acciones del módulo", "Lo que puedes hacer con lo que ves. «Ir a ▾» abre otro módulo con el mismo periodo."],
        ["#linea-programa .fpu", "Programación", "Lo que se ejecuta de forma programada y con qué frecuencia. «Cambiar» para ajustarlo."],
        // 3-dic-2026 (pase 48 K): en Declaraciones presentadas, Constancia y Opinión la línea va plegada en «Automático y programado»
        ["#automatico-programado > summary", "Automático y programado", "Lo que corre solo y lo que programaste. Ábrelo para verlo o cambiarlo."],
        [".fct-barra, .xml-toolbar", "La tabla", "Busca, filtra (los filtros quedan como etiquetas), elige columnas, guarda vistas y exporta a Excel."],
        ["#fc-btn-actividad", "Avisos", "Arriba, lo que requiere atención (el número rojo); abajo, lo nuevo de cada grupo: Buzón, CFDI, Automáticos, Cumplimiento, Envíos y Despacho."],
        ["#fc-btn-descargas", "Descargas", "Los archivos que pediste: constancias, opiniones, XML y reportes."],
        ["#fc-btn-perfil", "Tu cuenta", "Tu perfil, la seguridad y «Conectar esta PC»: ahí se conecta Fiscontable Agente y se ven las PCs que trabajan para ti."]
    ];
    function recorrido(claveMod, pasosTexto) {
        var pasos = [];
        if (pasosTexto && pasosTexto.length) pasos.push({ titulo: modulo ? modulo.nombre : "Esta pantalla", texto: pasosTexto[0] });
        PASOS_COMUNES.forEach(function (p) {
            if (elementoVisible(p[0])) pasos.push({ sel: p[0], titulo: p[1], texto: p[2] });
        });
        if (!pasos.length) return;
        mostrarRecorrido(pasos, { alTerminar: function () { try { localStorage.setItem("fc-recorrido:" + claveMod, "1"); } catch (e) { /* nada */ } } });
    }

    // El primer elemento que se ve de una lista de selectores (o null): un paso sin elemento en pantalla se explica sin resaltar nada
    function elementoVisible(sel) {
        var lista = [].concat(sel || []);
        for (var k = 0; k < lista.length; k++) {
            var el = Array.prototype.slice.call(document.querySelectorAll(lista[k])).filter(function (x) {
                var r = x.getBoundingClientRect(); return r.width > 0 && r.height > 0;
            })[0];
            if (el) return el;
        }
        return null;
    }

    /* El motor del recorrido (G-15; 11-dic-2026 también para «Conecta tu PC»). Cada paso: {sel (uno o varios selectores, el
       primero que se vea), titulo, texto | textos + cual(el), pagina (si el paso vive en otra página), antes(), despues()}.
       Reglas del dueño: el globo NO cambia de tamaño entre pasos (ancho fijo y el alto del paso más largo, medido al abrir y otra
       vez si cambia el ancho de la ventana), cabe en la pantalla a 390 px, Esc lo cierra y las flechas avanzan o regresan.
       Un paso con «pagina» guarda dónde va (sessionStorage «fc-tutorial») y sigue allá (reanudarTutorial). */
    var tourActivo = null;
    var LLAVE_TUTORIAL = "fc-tutorial";
    function mostrarRecorrido(pasos, op) {
        op = op || {};
        if (tourActivo) tourActivo.cerrar(false);
        var i = Math.max(0, Math.min(op.inicio || 0, pasos.length - 1)), alto = 0, yendo = false;
        var capa = document.createElement("div");
        capa.className = "fc-tour" + (op.clase ? " " + op.clase : "");
        capa.innerHTML = '<div class="fc-tour__luz"></div><div class="fc-tour__globo" role="dialog" aria-modal="true" aria-labelledby="fc-tour-titulo" aria-describedby="fc-tour-texto">' +
            '<b class="fc-tour__titulo" id="fc-tour-titulo"></b><p class="fc-tour__texto" id="fc-tour-texto" aria-live="polite"></p>' +
            '<div class="fc-tour__pie"><span class="fc-tour__n"></span><button type="button" class="ui-btn ui-btn--terciario ui-btn--28" data-t="ant">Anterior</button>' +
            '<button type="button" class="ui-btn ui-btn--primario ui-btn--28" data-t="sig">Siguiente</button></div>' +
            '<button type="button" class="fc-tour__cerrar" data-t="fin" aria-label="Terminar recorrido">×</button></div>';
        document.body.appendChild(capa);
        var luz = capa.querySelector(".fc-tour__luz"), globo = capa.querySelector(".fc-tour__globo");
        var cajaTitulo = capa.querySelector(".fc-tour__titulo"), cajaTexto = capa.querySelector(".fc-tour__texto");
        function textoDe(p, el) { return p.textos ? (p.textos[p.cual ? p.cual(el) : ""] || "") : (p.texto || ""); }
        function todosLosTextos(p) { return p.textos ? Object.keys(p.textos).map(function (k) { return p.textos[k]; }) : [p.texto || ""]; }
        function medir() {
            // El alto del paso más largo (con todas sus variantes), con el ancho de hoy: así el globo no brinca entre pasos
            globo.style.height = "auto"; globo.style.visibility = "hidden";
            var max = 0, t = cajaTitulo.textContent, x = cajaTexto.textContent;
            pasos.forEach(function (p) {
                todosLosTextos(p).forEach(function (texto) {
                    cajaTitulo.textContent = p.titulo; cajaTexto.textContent = texto;
                    max = Math.max(max, globo.offsetHeight);
                });
            });
            cajaTitulo.textContent = t; cajaTexto.textContent = x;
            alto = Math.min(Math.ceil(max), innerHeight - 24);
            globo.style.height = alto + "px"; globo.style.visibility = "";
        }
        var elActual = null;
        function poner() {
            var p = pasos[i];
            if (p.antes) { try { p.antes(); } catch (e) { /* el paso se explica igual */ } }
            var el = elActual = elementoVisible(p.sel);
            cajaTitulo.textContent = p.titulo;
            cajaTexto.textContent = textoDe(p, el);
            capa.querySelector(".fc-tour__n").textContent = (i + 1) + " de " + pasos.length;
            capa.querySelector('[data-t="ant"]').disabled = i === 0;
            capa.querySelector('[data-t="sig"]').textContent = i === pasos.length - 1 ? "Terminar" : "Siguiente";
            ubicar(true);
            var sig = capa.querySelector('[data-t="sig"]');
            if (document.activeElement !== sig) sig.focus({ preventScroll: true });
        }
        // Dónde van la luz y el globo. acomodar=true (al cambiar de paso) puede mover la página; al desplazarla la persona, o si
        // la página se reacomoda (llegó la lista de PCs), solo los sigue
        function ubicar(acomodar) {
            var el = elActual && elActual.isConnected && elActual.getClientRects().length ? elActual : null;
            if (elActual && !el) el = elActual = elementoVisible(pasos[i].sel);
            var W = globo.offsetWidth, h = alto || globo.offsetHeight, x, y;
            globo.style.transform = "none"; globo.style.bottom = "auto";
            if (!el) {
                luz.hidden = true;
                x = (innerWidth - W) / 2; y = Math.min(innerHeight * 0.3, innerHeight - h - 12);
            } else {
                // Lo que queda a medias o pegado a una orilla (debajo de la barra o al fondo) se trae al centro; lo demás no se mueve
                var r0 = el.getBoundingClientRect(), barra = document.querySelector(".fc-barra"), arriba = barra ? barra.getBoundingClientRect().bottom : 0;
                if (acomodar && (r0.top < arriba + 8 || r0.bottom > innerHeight - 24)) el.scrollIntoView({ block: r0.height > innerHeight * 0.6 ? "start" : "center" });
                var r = el.getBoundingClientRect(), m = 6;
                // Pantalla baja (el teléfono girado): si el globo no cabe ni abajo ni arriba, se sube lo resaltado hasta la barra
                if (acomodar && r.height <= innerHeight * 0.5 && r.bottom + 12 + h > innerHeight - 12 && r.top - 12 - h < 12 && r.top > arriba + 8) {
                    window.scrollBy(0, r.top - arriba - 8);
                    r = el.getBoundingClientRect();
                }
                luz.hidden = false;
                luz.style.left = (r.left - m) + "px"; luz.style.top = (r.top - m) + "px";
                luz.style.width = (r.width + m * 2) + "px"; luz.style.height = Math.min(r.height + m * 2, innerHeight - 20) + "px";
                x = r.left;
                if (r.height > innerHeight * 0.5 && r.right + 12 + W < innerWidth) { x = r.right + 12; y = r.top + 24; }       // algo alto (la barra lateral): a un lado
                else if (r.height > innerHeight * 0.5 && r.left - 12 - W > 0) { x = r.left - 12 - W; y = r.top + 24; }
                else if (r.bottom + 12 + h <= innerHeight - 12) y = r.bottom + 12;                                            // abajo
                else if (r.top - 12 - h >= 12) y = r.top - 12 - h;                                                            // arriba
                else y = innerHeight - h - 12;                                                                                // abajo de la pantalla
            }
            globo.style.left = Math.round(Math.max(12, Math.min(x, innerWidth - W - 12))) + "px";
            globo.style.top = Math.round(Math.max(12, Math.min(y, innerHeight - h - 12))) + "px";
        }
        function dejar() { var p = pasos[i]; if (p && p.despues) { try { p.despues(); } catch (e) { /* nada */ } } }
        function ir(j) {
            if (yendo || j < 0) return;
            if (j >= pasos.length) { fin(true); return; }
            var destino = pasos[j].pagina;
            if (destino && location.pathname.indexOf(destino) !== 0) {
                // El paso vive en otra página: se guarda dónde va y se sigue allá (reanudarTutorial)
                try { sessionStorage.setItem(LLAVE_TUTORIAL, JSON.stringify({ id: op.id || "", i: j, t: Date.now() })); } catch (e) { fin(false); return; }
                yendo = true;
                capa.querySelectorAll("[data-t]").forEach(function (b) { b.disabled = true; });
                location.href = destino;
                return;
            }
            dejar(); i = j; poner();
        }
        function fin(completo) {
            if (!capa.parentNode) return;
            dejar();
            capa.remove();
            document.removeEventListener("keydown", tecla, true);
            window.removeEventListener("resize", alCambiarAncho);
            window.removeEventListener("scroll", alDesplazar, true);
            window.removeEventListener("pageshow", alVolver);
            if (vigia) vigia.disconnect();
            tourActivo = null;
            // el foco regresa a donde estaba (si sigue en la página)
            if (focoAntes && focoAntes.isConnected && focoAntes.focus) { try { focoAntes.focus({ preventScroll: true }); } catch (e) { /* nada */ } }
            if (op.alTerminar) op.alTerminar(!!completo);
        }
        var cuadro = 0;
        function alDesplazar() { if (!cuadro) cuadro = requestAnimationFrame(function () { cuadro = 0; if (capa.parentNode) ubicar(false); }); }
        function tecla(e) {
            if (yendo) return;
            if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); fin(false); }
            else if (e.key === "ArrowRight") { e.preventDefault(); ir(i + 1); }
            else if (e.key === "ArrowLeft") { e.preventDefault(); if (i > 0) ir(i - 1); }
            else if (e.key === "Tab") {
                // El foco se queda en el globo (es una ventana): Tab y Mayús+Tab dan vuelta entre sus botones
                var bs = Array.prototype.slice.call(globo.querySelectorAll("button")).filter(function (b) { return !b.disabled; });
                if (!bs.length) return;
                var k = bs.indexOf(document.activeElement);
                e.preventDefault();
                bs[(k + (e.shiftKey ? -1 : 1) + bs.length) % bs.length].focus();
            }
        }
        var anchoAntes = innerWidth;
        function alCambiarAncho() {
            if (innerWidth !== anchoAntes) { anchoAntes = innerWidth; medir(); }      // girar el teléfono: se vuelve a medir y a fijar
            poner();
        }
        capa.addEventListener("click", function (e) {
            e.stopPropagation();                         // que no le llegue al documento (cerraría el menú que el paso abrió)
            var b = e.target.closest("[data-t]"); if (!b || b.disabled) return;
            if (b.dataset.t === "fin") fin(false);
            else if (b.dataset.t === "ant") ir(i - 1);
            else if (b.dataset.t === "sig") ir(i + 1);
        });
        // «Atrás» desde la página siguiente puede devolver ESTA página tal como quedó (el navegador la guarda entera): con los
        // botones apagados y Esc sin atender, el recorrido taparía la pantalla sin salida. Se cierra; se repite desde el menú.
        function alVolver(e) { if (e.persisted && yendo) { yendo = false; fin(false); } }
        var focoAntes = document.activeElement;
        window.addEventListener("pageshow", alVolver);
        document.addEventListener("keydown", tecla, true);
        window.addEventListener("resize", alCambiarAncho);
        window.addEventListener("scroll", alDesplazar, true);
        // la página se reacomoda sola (llega la lista de PCs, se abre un aviso): la luz la sigue. Se suelta en fin()
        var vigia = window.ResizeObserver ? new ResizeObserver(alDesplazar) : null;
        if (vigia) vigia.observe(document.body);
        tourActivo = { cerrar: fin };
        medir();
        poner();
    }

    /* ------------------------------------------------- «Conecta tu PC» (11-dic-2026)
       El dueño: «en la web, la primera vez de alguien va a tener un tutorial de qué hace, qué presionar, etc., hasta conectar la
       PC del agente». La primera vez, en Inicio (después de la bienvenida y de lo demás que se abre al entrar), sale una tarjeta: «¿Conectamos
       tu PC…?» con «Empezar» y «Ahora no»; la cuenta de revisión de Microsoft Store empieza sola. Lo que la persona contestó se
       recuerda en este navegador por persona (fc-conecta-pc:<persona>; el servidor no tiene dónde guardarlo: /api/preferencias es
       una lista cerrada) y ya no se vuelve a ofrecer. Se repite desde el menú de tu cuenta, el «?» (Cómo se usa) y Conectar esta PC.
       Honesto: solo resalta lo que esa persona tiene en pantalla; a quien el servidor no le da códigos (venció, solo consulta,
       «Ver como») el paso del código se explica sin resaltar, y a la cuenta de revisión no se le pide un código: ya tiene el suyo. */
    var LLAVE_CONECTA = "fc-conecta-pc:";
    function esRevision(p) { return !!(p && (p.es_revision === true || /^demok31@fiscontable\.app$/i.test(p.correo || ""))); }
    // ¿El servidor le da un código para conectar una PC? (modulos/agente/router.py, pedir_codigo; «Ver como» tampoco)
    function puedeConectarPc(p) {
        p = p || perfilActual;
        return !!(p && !p._error && !p.viendo_como && !(p.solo_lectura && !p.sin_agente));
    }
    function motivoSinCodigo(p) {
        p = p || perfilActual || {};
        if (p.viendo_como) return "En «Ver como» no se piden códigos.";
        if (soloConsulta(p)) return "Con «Solo consulta» no se piden códigos: el titular decide los cambios.";
        if (p.despacho_suspendido) return "El despacho está suspendido: por ahora no se piden códigos.";
        return "Tu acceso venció: por ahora no se piden códigos. Contacta al administrador para renovarlo.";
    }
    function llaveConecta(p) { return LLAVE_CONECTA + String((p && (p.persona || p.correo)) || "").toLowerCase(); }
    function conectaRespondido(p) {
        try { return !!localStorage.getItem(llaveConecta(p)); } catch (e) { return true; }      // sin almacenamiento no se insiste
    }
    function conectaRecordar(p, valor) { try { localStorage.setItem(llaveConecta(p), valor); } catch (e) { /* nada */ } }

    function abrirMenuCuenta() {
        var m = document.getElementById("fc-menu"), b = document.getElementById("fc-btn-perfil");
        if (!m || !b || !b.getClientRects().length) return;
        cerrarEspacios(); cerrarEmpresas();
        m.hidden = false; b.setAttribute("aria-expanded", "true");
    }
    function cerrarMenuCuenta() {
        var m = document.getElementById("fc-menu"), b = document.getElementById("fc-btn-perfil");
        if (m) m.hidden = true;
        if (b) b.setAttribute("aria-expanded", "false");
    }

    function pasosConecta(p) {
        var rev = esRevision(p), puede = puedeConectarPc(p), AG = "/agente/", pasos = [];
        if (rev) pasos.push({ titulo: "Cuenta de revisión",
            texto: "Bienvenido a Fiscontable. Esta cuenta tiene empresas de ejemplo: puedes recorrer todo, pero no guardar cambios. Te enseñamos a conectar Fiscontable Agente." });
        pasos.push({ titulo: "Qué hace Fiscontable Agente",
            texto: "Es un programa para Windows. Procesa en tu PC las solicitudes que haces en la web, con tu internet. No usa navegador, y la e.firma llega cifrada solo para tu PC." });
        pasos.push({ sel: ['#fc-menu a[href="/agente/"]', "#fc-btn-perfil"], titulo: "Dónde: Tu cuenta › Conectar esta PC",
            texto: "En el menú con tu nombre está «Conectar esta PC». Ahí se conecta el Agente y se ven tus PCs. Vamos para allá.",
            antes: abrirMenuCuenta, despues: cerrarMenuCuenta });
        if (rev) pasos.push({ pagina: AG, sel: "#ag-paso-instalar", titulo: "Abre el Agente",
            texto: "Abre Fiscontable Agente en tu PC con Windows: es la app que estás revisando. No necesitas descargar nada aquí." });
        else pasos.push({ pagina: AG, sel: ["#ag-tienda", "#ag-paso-instalar"], titulo: "Instala el Agente",
            // Lo que enseña la página: hoy el instalador; si un día pone el botón de Microsoft Store (#ag-tienda), ese
            textos: { tienda: "Instálalo desde Microsoft Store con el botón de esta página, en la PC con Windows que va a trabajar.",
                      web: "Pulsa «Descargar para Windows» y abre FiscontableAgente-Setup.exe en la PC. Si Windows dice «Windows protegió su PC», elige Más información → Ejecutar de todas formas.",
                      falta: "«Descargar para Windows» se activa en cuanto el instalador esté disponible. Si sigue sin activarse, avísale al administrador." },
            cual: function (el) {
                if (el && el.id === "ag-tienda") return "tienda";
                var b = document.getElementById("btn-instalador");
                return b && b.disabled && !b.dataset.bajando ? "falta" : "web";
            } });
        if (rev) pasos.push({ pagina: AG, sel: "#ag-paso-codigo", titulo: "Escribe el código de revisión",
            texto: "En la ventana «Conectar esta PC» del Agente, escribe el código de revisión de las notas para certificación y pulsa «Conectar». No hace falta pedir otro aquí." });
        else if (puede) pasos.push({ pagina: AG, sel: "#ag-paso-codigo", titulo: "Pide un código",
            texto: "Pulsa «Pedir código». El código dura 2 minutos: si vence, pide otro." });
        else pasos.push({ pagina: AG, titulo: "Pide un código",
            texto: motivoSinCodigo(p) + " Cuando se pueda, aquí pulsas «Pedir código» (dura 2 minutos)." });
        if (!rev) pasos.push({ pagina: AG, sel: "#ag-paso-conectar", titulo: "Escríbelo en el Agente",
            texto: "En la PC, el Agente abre la ventana «Conectar esta PC». Escribe ahí el código y pulsa «Conectar»." });
        pasos.push({ pagina: AG, sel: "#ag-mis-pcs", titulo: "Tu PC en «Mis PCs»",
            texto: rev ? "La PC aparece aquí, ya aprobada. En menos de un minuto le llega un trámite de demostración: el Agente dice «Procesando · Demostración» y luego «Completado»."
                       : "Al conectarse aparece aquí: apruébala con «Sí, es mi PC». En «Ajustes de esta PC» la pausas y con «Desconectar» la quitas." });
        pasos.push({ pagina: AG, sel: rev ? null : "#fc-btn-descargas", titulo: rev ? "Dónde queda el resultado" : "Dónde quedan los resultados",
            texto: rev ? "La demostración no entra al SAT: guarda un PDF de ejemplo en Documentos\\Fiscontable\\DEMOSTRACION\\Ejemplo. Ábrelo con «Abrir carpeta» en la ventana de estado del Agente."
                       : "Lo que pidas sale aquí, en Descargas y en cada módulo, como siempre. Además, el Agente guarda una copia en tu PC, en Documentos\\Fiscontable, por RFC." });
        return pasos;
    }

    function empezarConecta(p, desde) {
        quitarOfertaConecta();
        conectaRecordar(p, "visto");
        mostrarRecorrido(pasosConecta(p), { id: "conecta", inicio: desde || 0, clase: "fc-tour--conecta" });
    }

    // Fiscontable.conectaPc(): repetirlo desde el menú de tu cuenta, el «?» o Conectar esta PC
    function conectaPc() {
        return perfil().then(function (p) { if (p && !p._error) empezarConecta(p, 0); });
    }

    // Al llegar a la página del paso que sigue (normalmente /agente/), el recorrido continúa donde iba
    var reanudado = false;
    function reanudarTutorial(p) {
        if (reanudado) return false;
        var g = null;
        try { g = JSON.parse(sessionStorage.getItem(LLAVE_TUTORIAL) || "null"); sessionStorage.removeItem(LLAVE_TUTORIAL); } catch (e) { g = null; }
        if (!g || g.id !== "conecta" || typeof g.i !== "number" || !(Date.now() - (g.t || 0) < 10 * 60000)) return false;
        var pasos = pasosConecta(p), paso = pasos[g.i];
        if (!paso || (paso.pagina && location.pathname.indexOf(paso.pagina) !== 0)) return false;
        reanudado = true;
        var t0 = Date.now();
        (function esperar() {
            // la lista de PCs ya llegó (el paso del instalador dice si está disponible), sin pasar de 4 s
            // primero lo que se abre al entrar (la pantalla bloqueada, el PIN); luego, la lista de PCs ya llegó (el paso del
            // instalador dice si está disponible), sin esperarla más de 4 s
            if (!sinNadaEncima()) { setTimeout(esperar, 300); return; }
            var lista = document.getElementById("lista");
            if (lista && /^Cargando/.test(lista.textContent.trim()) && Date.now() - t0 < 4000) { setTimeout(esperar, 150); return; }
            mostrarRecorrido(pasos, { id: "conecta", inicio: g.i, clase: "fc-tour--conecta" });
        })();
        return true;
    }

    var vigiaOferta = null;
    function quitarOfertaConecta() {
        var c = document.getElementById("fc-conecta-oferta");
        if (c) { c.remove(); document.removeEventListener("keydown", teclaOferta, true); }
        clearInterval(vigiaOferta); vigiaOferta = null;
    }
    function teclaOferta(e) {
        var c = document.getElementById("fc-conecta-oferta");
        // Escondida, o con una ventana o un menú recién abierto (la tarjeta tarda hasta 0.4 s en esconderse): Esc es de lo de encima
        if (e.key !== "Escape" || !c || c.hidden || !sinNadaEncima()) return;
        // Esc dentro de un campo de la página (un buscador) es de ese campo: no contesta «Ahora no» por la persona
        var t = e.target;
        if (t && t.matches && !c.contains(t) && t.matches("input, textarea, select, [contenteditable]")) return;
        e.stopPropagation(); c.querySelector('[data-co="no"]').click();
    }
    function ofrecerConecta(p) {
        if (document.getElementById("fc-conecta-oferta")) return;
        var c = document.createElement("div");
        c.id = "fc-conecta-oferta"; c.className = "fc-conecta-oferta";
        c.setAttribute("role", "dialog"); c.setAttribute("aria-labelledby", "fc-co-titulo"); c.setAttribute("aria-describedby", "fc-co-texto");
        c.setAttribute("data-sin-esc", "");             // el Esc general (cerrarCapaSuperior) no la cuenta como ventana: su Esc es teclaOferta
        c.innerHTML = '<span class="fc-conecta-oferta__ico">' + ico(D.pc) + "</span>" +
            '<div class="fc-conecta-oferta__cuerpo"><b id="fc-co-titulo">¿Conectamos tu PC con Fiscontable Agente?</b>' +
            '<p id="fc-co-texto">Te guiamos paso a paso.</p>' +
            '<div class="fc-conecta-oferta__pie"><button type="button" class="ui-btn ui-btn--terciario ui-btn--32" data-co="no">Ahora no</button>' +
            '<button type="button" class="ui-btn ui-btn--primario ui-btn--32" data-co="si">Empezar</button></div></div>';
        c.addEventListener("click", function (e) {
            var b = e.target.closest("[data-co]"); if (!b) return;
            if (b.dataset.co === "si") empezarConecta(p, 0);
            else { conectaRecordar(p, "no"); quitarOfertaConecta(); }
        });
        document.body.appendChild(c);
        document.addEventListener("keydown", teclaOferta, true);
        // El foco va a «Empezar» solo si nadie lo tiene: a quien ya está escribiendo (el buscador de Inicio) no se le quita, o su
        // siguiente Enter o Espacio empezaría el recorrido sin querer
        var conFoco = document.activeElement;
        if (!conFoco || conFoco === document.body || conFoco === document.documentElement) c.querySelector('[data-co="si"]').focus({ preventScroll: true });
        // Si después se abre una ventana o un menú, la tarjeta se esconde mientras siga abierto (se suelta en quitarOfertaConecta)
        clearInterval(vigiaOferta);
        vigiaOferta = setInterval(function () {
            if (!c.isConnected) { clearInterval(vigiaOferta); vigiaOferta = null; return; }
            c.hidden = !sinNadaEncima();
        }, 400);
    }

    // Que no se encime: espera a que no haya ventanas abiertas (Términos, bienvenida, PIN, invitación, las de los módulos), ni
    // otro recorrido (el de bienvenida de Inicio sale a los 1.5 s), ni la pantalla bloqueada, ni el «?», ni un menú abierto.
    // La tarjeta ya puesta se esconde mientras haya una abierta (no tapa el botón de una ventana que se abrió después)
    function sinNadaEncima() {
        if (document.querySelector("dialog[open], .fc-tour, .modal-active")) return false;
        var ay = document.getElementById("fc-ayuda-modal");
        if (ay && !ay.hidden) return false;
        return !Array.prototype.some.call(document.querySelectorAll('[role="dialog"]:not([hidden]), [aria-modal="true"]:not([hidden]), [role="menu"]:not([hidden]), ' +
            '.xml-modal:not([hidden]), .xml-panel:not([hidden]), [id^="modal-"]:not(.hidden):not(dialog)'), function (el) {
            return !el.closest("#fc-conecta-oferta") && visible(el);
        });
    }
    var conectaEsperando = false;
    function programarConectaPc(p) {
        if (!p || p._error || window.top !== window.self || document.documentElement.classList.contains("fc-incrustado")) return;
        if (reanudarTutorial(p)) return;                // venía del paso anterior (también en «Ver como», si lo repitió)
        if (p.viendo_como || p.pantalla_bloqueada || invitacionPendiente(p)) return;
        if (conectaEsperando || tourActivo || conectaRespondido(p)) return;
        var rev = esRevision(p);
        if (!rev && (!p.perfil_completo || !puedeConectarPc(p) || (p.legales && p.legales.pendiente))) return;
        // La tarjeta sale en Inicio (a donde se llega al entrar), no encima del trabajo de un módulo; la cuenta de revisión, donde caiga
        if (!rev && !/^\/inicio(\/|$)/.test(location.pathname)) return;
        conectaEsperando = true;
        setTimeout(function esperar() {
            if (!sinNadaEncima()) { setTimeout(esperar, 800); return; }
            var actual = perfilActual || p;
            if (conectaRespondido(actual) || actual.viendo_como || invitacionPendiente(actual)) { conectaEsperando = false; return; }
            if (rev) { conectaEsperando = false; empezarConecta(actual, 0); return; }
            // ¿Ya tiene una PC conectada? Entonces ya sabe: no se le ofrece
            fetch(API + "/api/agentes", { credentials: "include" })
                .then(function (r) { return r.ok ? r.json() : null; }, function () { return null; })
                .then(function (d) {
                    conectaEsperando = false;
                    if (!d || conectaRespondido(actual)) return;              // sin respuesta: otro día
                    if ((d.agentes || []).length) { conectaRecordar(actual, "ya-tiene"); return; }
                    if (sinNadaEncima()) ofrecerConecta(actual); else programarConectaPc(actual);
                });
        }, 2500);
    }
    document.addEventListener("click", function (e) {
        var b = e.target.closest && e.target.closest("#fc-menu-conecta, [data-conecta-pc]");
        if (!b) return;
        e.preventDefault();
        if (menu) { menu.hidden = true; btnPerfil.setAttribute("aria-expanded", "false"); }
        var ay = document.getElementById("fc-ayuda-modal"); if (ay) ay.hidden = true;
        conectaPc();
    });

    // «Cerrar sesión» (y «Volver a entrar»): con el inicio de sesión propio se cierra en el servidor y se va a /login;
    // con Cloudflare, el enlace de siempre (/cdn-cgi/access/logout).
    document.addEventListener("click", async function (e) {
        var a = e.target.closest && e.target.closest('a[href$="/cdn-cgi/access/logout"]');
        if (!a || !perfilActual || !perfilActual.sesion_propia) return;
        e.preventDefault();
        if (a.id === "fc-bl-salir" || a.id === "fc-bl-olvide") { reingresarEnOtraPestana(a.id === "fc-bl-olvide"); return; }   // NO ponen la marca: las demás esperan
        // 23-nov-2026 (I.1): la marca va primero (las demás pestañas se tapan y se van al momento) y la página se tapa
        // antes de salir, para que Atrás no la regrese con sus datos
        ponerMarcaSalio("salio");
        document.documentElement.style.visibility = "hidden";
        try { await fetch(API + "/publico/cuenta/salir", { method: "POST", credentials: "include" }); } catch (x) { /* igual se va */ }
        olvidarCuenta();
        irALoginPorSalida({ motivo: "salio" });
    }, true);

    var btnPerfil = document.getElementById("fc-btn-perfil");
    var menu = document.getElementById("fc-menu");

    btnPerfil.addEventListener("click", function (e) {
        e.stopPropagation();
        cerrarEspacios(); cerrarEmpresas();
        menu.hidden = !menu.hidden;
        btnPerfil.setAttribute("aria-expanded", String(!menu.hidden));
    });

    document.getElementById("fc-btn-editar-perfil").addEventListener("click", function () {
        menu.hidden = true;
        location.href = "/configuracion/?seccion=perfil";
    });

    // Tu foto en el menú: se cierra el menú y se abre en grande; al cerrar, el foco vuelve al botón de la cuenta
    document.getElementById("fc-menu-foto").addEventListener("click", function () {
        if (!fotoActual || !fotoUrl) return;
        menu.hidden = true;
        btnPerfil.setAttribute("aria-expanded", "false");
        verFoto({ titulo: (perfilActual && perfilActual.nombre) || "Tu foto", sub: "Tu foto de perfil", previa: fotoUrl, volverA: btnPerfil,
                  ruta: "/api/mi-perfil/foto?tam=grande&v=" + encodeURIComponent(fotoActual) });
    });

    document.addEventListener("click", function (e) {
        if (!menu.hidden && !menu.contains(e.target) && !btnPerfil.contains(e.target)) {
            menu.hidden = true;
            btnPerfil.setAttribute("aria-expanded", "false");
        }
    });

    // ESC cierra lo más superficial primero. Antes sólo funcionaba en
    // 3 de las 12 páginas, y con reglas distintas en cada una.
    document.addEventListener("keydown", function (e) {
        if (e.key !== "Escape") return;
        if (cerrarModulos()) return;
        if (panelAbierto) { cerrarDescargas(); return; }
        if (!menu.hidden) { menu.hidden = true; btnPerfil.setAttribute("aria-expanded", "false"); return; }
        var habia = false;
        document.querySelectorAll(".modal-active").forEach(function (m) {
            if (m.dataset.noCerrable === "true") return;
            m.classList.remove("modal-active"); habia = true;
        });
        if (!habia && !e.defaultPrevented) cerrarCapaSuperior();
    });

    /* ------------------------------------------------- panel de trabajo en curso (el mismo en todos los módulos)
       Abajo a la derecha: título, avance, «Ocultar / Mostrar» (el detalle renglón por renglón), «Detener» mientras
       corre y «Cerrar» al terminar. Lo usan Tributanet (presentar, revisar, descargar acuses) y Declaraciones del SAT.
       Si se oculta, se queda oculto la próxima vez (por navegador). Esc: lo oculta; ya terminado, lo cierra.
         var p = Fiscontable.panelTrabajo({ alDetener: fn, alAccion: fn(fila, boton) });
         p.pintar({ titulo, estado, corre, filas: [{ clase: "ok" | "mal" | "va" | "", titulo, texto, boton?, seccion? }] });   p.cerrar();
       24-nov-2026 (la fila de Declaraciones): un renglón puede traer su botón ({ boton: "Detener" } → alAccion(fila, botón)) y
       uno con { seccion: "En fila (2)" } es solo un subtítulo. Sin alDetener no hay «Detener» arriba (va en cada renglón). */
    function panelTrabajo(o) {
        o = o || {};
        var LLAVE = "fc-trabajo-min", caja = null, min = false, corre = false, filasPintadas = [];
        try { min = localStorage.getItem(LLAVE) === "1"; } catch (e) { /* sin almacenamiento */ }
        function parte(n) { return caja.querySelector('[data-t="' + n + '"]'); }
        // 24-nov-2026: con varias búsquedas el panel crece; la página deja abajo su alto para que se pueda bajar y que el panel
        // no tape lo último (p. ej. el aviso «Terminó…» con su botón)
        function apartar() {
            if (!caja) return;
            var alto = caja.hidden ? 0 : Math.ceil(caja.getBoundingClientRect().height) + 32;
            document.body.style.paddingBottom = alto ? alto + "px" : "";
        }
        function ponerMin(v) {
            min = v; caja.classList.toggle("fc-trabajo--min", min);
            parte("min").textContent = min ? "Mostrar" : "Ocultar"; parte("min").setAttribute("aria-expanded", String(!min));
            try { localStorage.setItem(LLAVE, min ? "1" : "0"); } catch (e) { /* nada */ }
            apartar();
        }
        function crear() {
            if (caja) return;
            caja = document.createElement("div");
            caja.className = "fc-trabajo"; caja.setAttribute("role", "status"); caja.setAttribute("aria-live", "polite"); caja.hidden = true;
            caja.innerHTML = '<div class="fc-trabajo__cabeza"><b data-t="titulo"></b><span data-t="estado"></span>' +
                '<button type="button" class="fc-trabajo__enlace" data-t="min" title="Ocultar o mostrar el detalle (el trabajo sigue)"></button>' +
                '<button type="button" class="fc-trabajo__enlace" data-t="detener">Detener</button>' +
                '<button type="button" class="fc-trabajo__enlace" data-t="cerrar" hidden>Cerrar</button></div>' +
                '<ol class="fc-trabajo__filas" data-t="filas"></ol>';
            document.body.appendChild(caja);
            ponerMin(min);
            parte("min").addEventListener("click", function () { ponerMin(!min); });
            parte("cerrar").addEventListener("click", function () { caja.hidden = true; apartar(); });
            parte("detener").addEventListener("click", function () { if (o.alDetener) o.alDetener(parte("detener")); });
            parte("filas").addEventListener("click", function (e) {
                var b = e.target.closest("[data-fila]");
                if (!b || !o.alAccion) return;
                var f = filasPintadas[+b.dataset.fila];
                if (f) o.alAccion(f, b);
            });
            document.addEventListener("keydown", function (e) {
                if (e.key !== "Escape" || caja.hidden || document.querySelector("dialog[open]")) return;
                if (!corre) { caja.hidden = true; apartar(); } else if (!min) ponerMin(true);
            });
        }
        return {
            pintar: function (e) {
                crear();
                corre = !!e.corre;
                parte("titulo").textContent = e.titulo || "";
                parte("estado").textContent = e.estado || "";
                parte("detener").hidden = !corre || !o.alDetener;
                parte("detener").disabled = false;
                parte("cerrar").hidden = corre;
                filasPintadas = e.filas || [];
                parte("filas").innerHTML = filasPintadas.map(function (f, i) {
                    if (f.seccion) return '<li class="fc-trabajo__seccion">' + esc(f.seccion) + "</li>";
                    var dentro = (f.titulo ? "<b>" + esc(f.titulo) + "</b>" : "") + esc(f.texto || "");
                    if (f.boton) dentro = '<div class="fc-trabajo__fila"><span>' + dentro + '</span><button type="button" class="fc-trabajo__enlace" data-fila="' +
                        i + '"' + (f.botonTitulo ? ' title="' + esc(f.botonTitulo) + '"' : "") + ">" + esc(f.boton) + "</button></div>";
                    return '<li class="' + esc(f.clase || "") + '">' + dentro + "</li>";
                }).join("");
                caja.hidden = false;
                apartar();
            },
            cerrar: function () { if (caja) { caja.hidden = true; apartar(); } },
            abierto: function () { return !!caja && !caja.hidden; }
        };
    }

    /* Esc en cualquier página: cierra la ventana o panel de encima (modales de los módulos, paneles de columnas,
       detalle de conciliación…). Las <dialog> ya se cierran automáticamente; la pantalla de bloqueo nunca. */
    function visible(el) { var r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden"; }
    function cerrarCapaSuperior() {
        if (document.querySelector("dialog[open]") || document.getElementById("fc-bloqueo-pantalla")) return false;
        var capas = Array.prototype.filter.call(document.querySelectorAll(
            '.xml-modal:not([hidden]), .xml-panel:not([hidden]), [id^="modal-"]:not(.hidden):not(dialog), [role="dialog"]:not([hidden]):not(dialog)'), function (el) {
            return !el.closest(".fc-barra, .fc-panel, #fc-bloqueo-pantalla, [data-sin-esc]") && getComputedStyle(el).position === "fixed" && visible(el);
        });
        var capa = capas[capas.length - 1];
        if (!capa) return false;
        var boton = capa.querySelector('[aria-label="Cerrar"], [data-cerrar], [data-pnl="cerrar"], [id^="cerrar"], .fc-panel__cerrar');
        if (!boton) boton = Array.prototype.filter.call(capa.querySelectorAll("button"), function (b) { return /^(cerrar|cancelar|×|✕)$/i.test(b.textContent.trim()); })[0];
        if (boton) boton.click();
        // Las que se muestran con el atributo «hidden» se cierran con él (si además se les pusiera la clase, ya no volverían
        // a abrirse); las que se muestran con clases (hidden/flex), con las clases.
        else if (capa.matches('.xml-modal, .xml-panel, [role="dialog"]')) capa.hidden = true;
        else { capa.classList.add("hidden"); capa.classList.remove("flex"); }
        return true;
    }

    /* Teclado: lo que se abre con clic y se alcanza con Tab (filas de tablas, tarjetas de clientes) también abre con
       Enter o Espacio */
    document.addEventListener("keydown", function (e) {
        if ((e.key !== "Enter" && e.key !== " ") || e.defaultPrevented) return;
        var el = e.target;
        if (!el || !el.matches || !el.matches('tr[tabindex="0"], [data-ficha][tabindex="0"], .cli-tarjeta[tabindex="0"]')) return;
        e.preventDefault();
        el.click();
    });

    document.addEventListener("visibilitychange", function () {
        if (!document.hidden) sondear();
    });

    // Un solo temporizador vivo por página, y se apaga al salir: antes
    // cada módulo dejaba su propio setInterval corriendo.
    window.addEventListener("pagehide", function () { clearTimeout(temporizador); });

    // Tablas anchas: se envuelven en un carril con desplazamiento lateral
    // para que en el teléfono se puedan ver de lado en vez de romper la
    // página. Funciona en cualquier módulo, presente o futuro.
    function enCarril(tabla) {
        if (tabla.closest(".fc-carril") || tabla.closest("dialog")) return;
        // Si ya vive en una caja que se desplaza automáticamente (tablas de XML, Conciliación…), no se toca
        for (var e = tabla.parentElement; e && e.tagName !== "MAIN"; e = e.parentElement) {
            var o = getComputedStyle(e).overflowX;
            if (o === "auto" || o === "scroll") return;
        }
        var carril = document.createElement("div");
        carril.className = "fc-carril";
        tabla.parentNode.insertBefore(carril, tabla);
        carril.appendChild(tabla);
    }
    function montarCarriles() {
        document.querySelectorAll("main table").forEach(enCarril);
        // También las tablas que se dibujan después (Administración, Créditos, Documentos…)
        var principal = document.querySelector("main");
        if (principal && window.MutationObserver) {
            new MutationObserver(function (cambios) {
                cambios.forEach(function (c) {
                    c.addedNodes.forEach(function (n) {
                        if (n.nodeType !== 1) return;
                        if (n.tagName === "TABLE") enCarril(n);
                        else if (n.querySelectorAll) n.querySelectorAll("table").forEach(enCarril);
                    });
                });
            }).observe(principal, { childList: true, subtree: true });
        }
    }
    // 19-nov-2026 (el «brinquito»): las páginas que cargaban este archivo al final ahora lo cargan arriba, para que la barra
    // salga pintada desde el primer cuadro. Ellas traen data-carriles en #app-header y siguen con sus carriles como antes.
    if (document.querySelector("main")) montarCarriles();
    else if (ancla && ancla.dataset.carriles) document.addEventListener("DOMContentLoaded", montarCarriles);

    iniciarPerfil();
    sondear();

    Object.assign(window.Fiscontable, {
        simbolo: simboloMarca,
        modulo: clave,
        riel: riel,
        excel: excel,
        verCfdi: verCfdi,
        urlFactura: urlFactura,          // 23-nov-2026 (decisión E): el folio como enlace real a la página del detalle
        ligaFactura: ligaFactura,
        panel: panel,
        textoPlazo: textoPlazo,
        bloquearPantalla: function (servidor) { bloquearPantalla(!!servidor); },
        panelTrabajo: panelTrabajo,
        ponerFoto: function (v) { ponerFoto(v, true); },
        verFoto: verFoto,
        catalogo: CATALOGO,
        grupos: GRUPOS,
        avisoPlan: avisoPlan,
        toast: function (texto, cerca) { brindis(esc(String(texto || "").replace(/^\s*✓\s*/, "")), cerca, esDeBien(texto)); },
        listo: listo,                     // 26-nov-2026: Fiscontable.listo(texto, elemento): «se hizo», verde, junto al elemento, 3 s
        esDeBien: esDeBien,
        // 26-nov-2026: la caja de avisos propia de un módulo: si lo que dice salió bien (bien=true, o sin decir y el texto lo
        // parece), se esconde la caja y sale el aviso verde que se quita solo; si no, la caja sigue como estaba. → true si lo tomó
        // 14-dic-2026 (auditoría de seguridad): para leer el texto, lo que llegaba se metía como HTML en un elemento suelto
        // (innerHTML) y un «<img onerror>» dentro del texto SÍ se ejecutaba, aunque el elemento nunca se pintara. Facturar, ISN,
        // Impuestos estatales y Listas del SAT pasan texto sin escapar (el nombre de un producto o de una empresa, el mensaje
        // de un error): ahora avisan que es texto (esTexto) y no se interpreta; el HTML de los demás se lee en un documento
        // aparte que no carga imágenes ni ejecuta nada (DOMParser).
        avisoBien: function (caja, html, bien, esTexto) {
            var t = String(html == null ? "" : html);
            if (!esTexto) { try { t = new DOMParser().parseFromString(t, "text/html").body.textContent || ""; } catch (e) { t = t.replace(/<[^>]*>/g, ""); } }
            t = t.trim();
            if (!t || bien === false || !(bien === true || esDeBien(t))) return false;
            if (caja) caja.hidden = true;
            listo(t);
            return true;
        },
        bloqueEstado: bloqueEstado,
        recorrido: function (c, textos) { recorrido(c || clave, textos || AYUDA[c || clave] || []); },
        // 11-dic-2026: «Conecta tu PC» (el recorrido guiado hasta conectar la PC) y lo que Conectar esta PC necesita saber
        conectaPc: conectaPc,
        puedeConectarPc: function () { return puedeConectarPc(); },
        motivoSinCodigo: function () { return motivoSinCodigo(); },
        esRevision: function () { return esRevision(perfilActual); },
        enviarCorreo: enviarCorreo,
        // Set único de íconos (mismo grosor). Fiscontable.icono("lapiz") → <svg>. Ver /ui/.
        icono: function (nombre, ancho) { return D[nombre] ? ico(D[nombre], ancho || 1.8).replace("<svg ", '<svg class="ui-ico" aria-hidden="true" ') : ""; },
        iconos: function () { return Object.keys(D); },
        planInfo: planInfo,
        nombrePlan: nombrePlan,
        recientes: recientes,
        permitido: function (m) { return permitido(m); },
        // 22-nov-2026 (auditoría despacho-1): ¿solo consulta (o «Ver como»)? Devuelve el motivo para poner en los botones, o null
        soloConsulta: function () { return motivoSinCambios(); },      // el motivo, o null (11-dic-2026: también la cuenta de revisión)
        vencido: function () { return vencido(perfilActual); },
        marcarSoloConsulta: marcarSoloConsulta,
        verModulo: function (m) { return verModulo(m); },
        invitacionPendiente: function () { return invitacionPendiente(); },
        abrirInvitacion: abrirInvitacion,
        abrirModulos: abrirModulos,
        perfil: perfil,
        exigirModulo: exigirModulo,
        bloquear: bloquear,
        aviso: aviso,
        ocultarAviso: ocultarAviso,
        abrirDescargas: abrirDescargas,
        cerrarDescargas: cerrarDescargas,
        refrescarDescargas: sondear,
        // Mis descargas (página) usa la misma tarjeta y las mismas acciones que el panel de la barra
        confirmar: confirmar,
        informarError: informarError,
        preguntar: preguntar,
        avisar: avisar,
        confirmarIdentidad: confirmarIdentidad,
        resumenPresentacion: resumenPresentacion,
        presentarConPin: presentarConPin,
        descargas: { tarjeta: tarjeta, accion: accionPanel, sinProgramadas: sinProgramadas, notaProgramadas: notaProgramadas, tieneEntero: tieneEntero,
                     // La página Mis descargas también da por visto lo que enseña (y baja el número del botón)
                     marcarVistos: function (lista) { marcarComoVistos(lista || []); if (ultimaLista.length) refrescarContador(ultimaLista); },
                     nombre: nombreProceso, empresa: empresaProceso, titulo: tituloProceso,
                     // 25-nov-2026 (dos pestañas): lo mismo que usa el cajón, para la página Mis descargas
                     queEs: queEs, etiquetaQue: etiquetaQue, dePestana: dePestana, filasConBloques: filasConBloques,
                     controles: function (contenedor, alCambiar) { contenedor.innerHTML = controlesHtml(dsc.pestana); atenderControles(contenedor, alCambiar);
                                                                  return function () { if (!contenedor.querySelector(".fc-alcance__menu:not([hidden])")) contenedor.innerHTML = controlesHtml(dsc.pestana); }; },
                     pestana: function (p) { if (p) ponerPestana(p); return dsc.pestana; }, alcance: alcanceActual, urlProcesos: urlProcesos,
                     automaticas: function (forzar) { return pedirAutomaticas(forzar); }, datosAutomaticas: function () { return dsc.auto; },
                     htmlAutomaticas: function (todos) { return htmlAutomaticas(todos, dsc.auto); }, htmlPedidos: htmlPedidos,
                     clic: clicDescargas, buscarEnRonda: buscarEnRonda, ponerHtml: ponerHtml,
                     resaltar: function (noche) { var st = dsc.rondas[noche] || (dsc.rondas[noche] = {}); st.abierta = true; st.resaltada = true; } },
        abrirModalPerfil: abrirModalPerfil,
        // La empresa elegida en el selector general (o null). Los módulos también
        // pueden escuchar window "fiscontable:empresa" para enterarse de un cambio.
        elegirEmpresa: function (rfc) { return elegirEmpresa(rfc, true); },
        // 25-nov-2026 (paquete avi): abre la campana en una empresa (y en un círculo), p. ej. desde Inicio o la ficha
        abrirAvisos: function (o) { abrirActividad(o || {}); },
        atenderAviso: atenderAvisoId,
        atenderAvisos: atenderAvisosIds,
        // Configuración en una ventana sobre el módulo: al dar «Listo» se cierra, se queda en el módulo y avisa con
        // window "fiscontable:config" ({seccion}) para que el módulo vuelva a leer lo que cambió.
        abrirConfiguracion: abrirConfiguracion,
        verPdf: verPdf,
        pdfEn: pdfEn,
        // 4-dic-2026 (pase 49 D1): comun/cambiar-empresa.js avisa que ya puso su enlace (llega después de leer el perfil)
        vigilarEmpresaModulo: function () { vigilarChipEmpresa(); },
        empresaActiva: function () {
            return perfil().then(function (p) { return p && !p._error ? (p.empresa_activa || null) : null; });
        },
        // Periodo general ("AAAA-MM" o null). Evento: window "fiscontable:periodo".
        periodoActivo: function () {
            return perfil().then(function (p) { return p && !p._error ? (p.periodo_activo || null) : null; });
        },
        elegirPeriodo: function (periodo) { return elegirPeriodoGeneral(periodo ? "m:" + periodo : null, true); },
        // Componente reutilizable para cualquier módulo (ver comentario arriba)
        selectorPeriodo: selectorPeriodo,
        textoPeriodo: textoPeriodo,
        // Para Administración → Sistema: vuelve a pedir el perfil y repinta los letreros.
        recargarLetreros: async function () {
            promesaPerfil = null;
            var p = await perfil();
            if (p && !p._error) { perfilActual = p; pintarLetreros(p); avisoReinicio(p.reinicio); }
        }
    });
})();
