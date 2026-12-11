/* contacto-publico.js — El contacto que muestran las páginas públicas (Aviso de privacidad, Términos, Ayuda).
   Mientras «correo» esté vacío se manda al formulario de la página principal (y, a quien ya tiene cuenta, a su
   Configuración). Al poner aquí un correo, todas las páginas lo muestran.
   11-dic-2026 (el dueño): la página de Ayuda (data-contacto="soporte") lleva el correo de soporte, el mismo del menú «Escribir
   a soporte» de la web; el Aviso de privacidad y los Términos siguen con el de contacto. */
window.FC_CONTACTO = { correo: "contacto@fiscontable.app", soporte: "soporte@fiscontable.app", ventas: "ventas@fiscontable.app", telefono: "442 890 1741" };
(function () {
    var c = window.FC_CONTACTO, en = (document.documentElement.lang || "es").slice(0, 2) === "en";
    function texto(correo) {
        if (correo) return (en ? "to " : "a ") + '<a href="mailto:' + correo + '">' + correo + "</a>";
        if (en) return 'through <a href="/en/?sitio#registro">the form on our home page</a> or, if you already have an account, from <b>Settings → Plan and license</b> inside Fiscontable';
        return 'desde <a href="/?sitio#registro">el formulario de la página principal</a> o, si ya tienes cuenta, en <b>Configuración → Plan y licencia</b> dentro de Fiscontable';
    }
    document.querySelectorAll("[data-contacto]").forEach(function (el) {
        el.innerHTML = texto(el.getAttribute("data-contacto") === "soporte" ? (c.soporte || c.correo) : c.correo);
    });
    if (c.telefono) document.querySelectorAll("[data-telefono]").forEach(function (el) {
        el.innerHTML = '<a href="tel:+52' + c.telefono.replace(/\D/g, "") + '">' + c.telefono + "</a>";
    });
})();
