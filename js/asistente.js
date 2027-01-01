/**
 * Cumbria Bienestar · Lola, la ayudante de la aplicación
 * Explica qué ha pasado y qué hacer cuando algo sale mal, y enseña los pasos de cada pantalla.
 * Funciona solo en el navegador: no lee ni escribe en la base de datos.
 * Uso: <script src="js/asistente.js" data-guia="reservas" data-alert="1"></script>
 *   data-guia   guía de pasos que se abre con el botón de ayuda
 *   data-lola="guía" en el botón de cerrar de una ventana pone a Lola a su lado con los pasos de esa ventana
 *   data-alert  sustituye las ventanas alert() de la pantalla por el aviso de Lola
 */
(function (root) {
    'use strict';
    const script = document.currentScript;
    const guideName = (script && script.dataset.guia) || '';
    const embedded = root.parent && root.parent !== root;

    // Primer texto que coincide: qué significa y qué hacer
    const HELP = [
        [/forma de pago/i, 'Pulsa Tarjeta, Efectivo o TPV Virtual según cómo pague el cliente, y vuelve a crear el bono.'],
        [/al menos un producto|selecciona un producto/i, 'Busca el servicio, púlsalo en la lista y dale a "Añadir al Carrito". Tiene que aparecer a la derecha, en Contenido del Bono.'],
        [/selecciona un extra/i, 'Elige el extra en la lista y pulsa el botón +.'],
        [/saldo inicial/i, 'Escribe cuántos euros carga el cliente, o pulsa una de las cantidades preparadas.'],
        [/qu[eé] se regala/i, 'Escribe para qué es el monedero, por ejemplo "Regalo de cumpleaños".'],
        [/monedero de todo el pack|anula el pack entero/i, 'El monedero pagó el pack completo, no cada servicio por separado.'],
        [/no se ha podido (descontar|devolver)|no se han podido (descontar|devolver)/i, 'La reserva está bien, pero el bono no se ha actualizado. Apunta el número del bono y avisa a la persona responsable para que lo corrija.'],
        [/offline|unavailable|conexi[oó]n|network|failed to fetch/i, 'Parece que no hay internet. Comprueba el wifi y vuelve a intentarlo. No cierres esta ficha: perderías lo escrito.'],
        [/c[oó]digo de bono|bono introducido no existe|no se encuentra el bono/i, 'Revisa el número del bono: mira si sobra o falta alguna letra. Puedes buscarlo por el nombre del cliente en Bonos.'],
        [/no se pud(o|ieron) cargar|error al cargar|no existe$/i, 'No se ha podido abrir. Actualiza la pantalla y vuelve a intentarlo. Si sigue igual, avisa a la persona responsable.'],
        [/permission|insufficient/i, 'La aplicación no tiene permiso para hacer esto. Avisa a la persona responsable.'],
        [/ya no existe|cambiado de (sala|cabina)|not-found|no document to update/i, 'Otra persona ha movido o borrado esta reserva. Cierra la ficha, actualiza la pantalla y búscala de nuevo.'],
        [/l[ií]mite excedido|agotado/i, 'Al bono no le quedan sesiones. Ábrelo en Bonos para ver en qué se han gastado, o elige otro origen para cobrar la reserva.'],
        [/caducado|anulado/i, 'Este bono ya no se puede usar. Consulta con la persona responsable antes de decirle nada al cliente.'],
        [/pasad[ao]|retraso/i, 'Cambia la fecha o la hora por una que aún no haya pasado.'],
        [/cerrad[ao]/i, 'Este turno está cerrado. Elige otra hora o pide que lo abran.'],
        [/aforo|completo|ocupad[ao]/i, 'No queda sitio a esa hora. Prueba otra hora u otra sala.'],
        [/terapeutas? disponibles?/i, 'Nadie está libre a esa hora. Prueba otra hora o mira Disponibilidad de Terapeutas.'],
        [/nombre/i, 'Falta el nombre. Escríbelo y vuelve a guardar.'],
        [/tel[eé]fono/i, 'Falta el teléfono. Escríbelo y vuelve a guardar.'],
        [/motivo/i, 'Escribe por qué se aplica el descuento y vuelve a guardar.'],
        [/autorizad/i, 'Escribe quién ha autorizado la reserva gratuita y vuelve a guardar.'],
        [/obligatori|faltan datos|selecciona/i, 'Falta algún dato. Rellénalo y vuelve a guardar: lo demás sigue escrito.']
    ];
    const DEFAULT_HELP = 'Lo que has escrito sigue en la pantalla. Revísalo e inténtalo otra vez. Si se repite, avisa a la persona responsable y enséñale este mensaje.';

    // Avisos de que falta un dato: no basta con un mensaje que desaparece solo
    const MISSING = /^(añade al menos|debes indicar|escribe|indica|introduce|por favor, introduce|primero selecciona|selecciona|el tel[eé]fono es obligatorio|el c[oó]digo no puede)/i;

    const GUIDES = {
        venta: ['Vender un bono regalo', [
            'Escribe el nombre y el teléfono del cliente. El código déjalo vacío: se crea solo.',
            'Busca el servicio y púlsalo en la lista. El importe se rellena solo.',
            'Revisa las sesiones y las personas, y pulsa "Añadir al Carrito".',
            'Mira a la derecha que el contenido y el total son correctos.',
            'Si es un regalo, escribe la dedicatoria: sale impresa en el bono. La nota interna solo la ve el personal.',
            'Elige la forma de pago. Con TPV Virtual se crea un enlace para que pague el cliente.',
            'Pulsa "Crear Bono Regalo". Si falta algo, te diré qué es.'
        ]],
        monedero: ['Vender un bono monedero', [
            'Escribe el nombre y el teléfono del cliente. El código déjalo vacío: se crea solo.',
            'Escribe qué se regala y cuántos euros se cargan.',
            'Si es un regalo, escribe la dedicatoria. La nota interna solo la ve el personal.',
            'Elige la forma de pago. Con TPV Virtual se crea un enlace para que pague el cliente.',
            'Crea el monedero. El cliente podrá gastar el saldo en varias visitas.'
        ]],
        reservas: ['Hacer una reserva', [
            'Elige el día y pulsa la hora libre que quiera el cliente.',
            'Escribe el nombre y el teléfono, y elige el servicio.',
            'En Origen, indica cómo paga. Si trae un bono, escribe su número.',
            'Mira el aviso del bono: te dice si le quedan sesiones o saldo.',
            'Guarda. Si falta algo, te diré qué es.',
            'Para anular, abre la reserva y pulsa ANULAR. El bono recupera la sesión o el dinero.'
        ]],
        bonos: ['Usar los bonos', [
            'Busca el bono por su número o por el nombre del cliente.',
            'Ábrelo para ver las sesiones gastadas, el saldo y las citas.',
            'Reserva desde la ficha del bono: el número se rellena solo.',
            'Si un bono de saldo no llega, el cliente paga la diferencia.',
            'No cambies las sesiones a mano sin mirar antes el historial.'
        ]],
        planning: ['Usar esta pantalla', [
            'Pulsa un hueco libre para crear una cita.',
            'Pulsa una cita para verla o cambiarla.',
            'Para cambiar de sala, elige otra en la ficha y guarda.',
            'Eliminar borra la cita para siempre y devuelve la sesión del bono. Si solo no viene el cliente, es mejor anularla desde Reservas.'
        ]],
        terapeuta: ['Ver mi agenda', [
            'Pulsa tu nombre arriba. El móvil lo recordará.',
            'Cambia de día con las flechas o con el calendario.',
            'Pulsa una cita para ver el cliente, la sala y las observaciones.',
            'Lee siempre las observaciones antes de empezar.',
            'Aquí solo se consulta. Para cambiar algo, avisa a recepción.'
        ]]
    };

    const FACE = `<svg viewBox="0 0 64 64" width="56" height="56" aria-hidden="true">
        <circle cx="32" cy="33" r="25" fill="#f3c9a5"/><path d="M7 31C7 13 19 5 32 5s25 8 25 26c-6-3-10-8-12-13-8 7-25 8-38 13z" fill="#5b3a29"/>
        <circle cx="32" cy="6" r="6" fill="#5b3a29"/><circle cx="23" cy="35" r="3" fill="#1f2937"/><circle cx="41" cy="35" r="3" fill="#1f2937"/>
        <circle cx="17" cy="42" r="3.5" fill="#e9967a" opacity=".6"/><circle cx="47" cy="42" r="3.5" fill="#e9967a" opacity=".6"/>
        <path class="lola-boca" d="M25 45q7 6 14 0" fill="none" stroke="#1f2937" stroke-width="2.5" stroke-linecap="round"/></svg>`;
    const CSS = `.lola{position:fixed;right:16px;bottom:16px;z-index:2147483000;display:flex;align-items:flex-end;gap:10px;max-width:min(400px,calc(100vw - 32px));font-family:inherit}
        .lola-globo{background:#fff;color:#1f2937;border-radius:14px;border-top:5px solid #2563eb;padding:14px 16px;box-shadow:0 10px 30px rgba(0,0,0,.25);font-size:15px;line-height:1.45;max-height:70vh;overflow:auto}
        .lola-globo.error{border-color:#dc2626}.lola-globo.warning{border-color:#d97706}
        .lola-globo b{display:block;margin-bottom:4px}.lola-globo p{margin:0 0 8px;white-space:pre-line;overflow-wrap:anywhere}.lola-globo ol{margin:4px 0 10px;padding-left:20px}.lola-globo li{margin-bottom:6px}
        .lola-globo button{background:#1f2937;color:#fff;border:0;border-radius:8px;padding:10px 18px;font-size:15px;font-weight:700;cursor:pointer}
        .lola-cara{flex:0 0 56px;animation:lola-salta .5s ease}.lola-ayuda{position:fixed;right:16px;bottom:16px;z-index:900;width:60px;height:60px;padding:2px;border-radius:50%;border:2px solid #2563eb;background:#fff;box-shadow:0 4px 12px rgba(0,0,0,.25);cursor:pointer}
        .lola-ayuda svg{width:100%;height:100%}.lola-ventana{flex:0 0 42px;width:42px;height:42px;padding:1px;margin:0 10px 0 auto;border-radius:50%;border:2px solid #2563eb;background:#fff;cursor:pointer}
        .lola-ventana svg{display:block;width:100%;height:100%}@keyframes lola-salta{0%{transform:translateY(30px)}60%{transform:translateY(-8px)}100%{transform:none}}
        @media (prefers-reduced-motion:reduce){.lola-cara{animation:none}}@media print{.lola,.lola-ayuda,.lola-ventana{display:none}}`;

    let box = null;
    const queue = [];
    const plain = html => {
        const doc = new DOMParser().parseFromString(String(html ?? '').replace(/<br\s*\/?>/gi, '\n'), 'text/html');
        return doc.body.textContent.trim();
    };
    const helpFor = text => (HELP.find(([re]) => re.test(text)) || [null, DEFAULT_HELP])[1];

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text) node.textContent = text;
        return node;
    }

    function close() {
        if (box) box.remove();
        box = null;
        if (queue.length) open(queue.shift());
    }

    function open({ type, title, message, help, steps }) {
        box = el('div', 'lola');
        box.setAttribute('role', type === 'info' ? 'dialog' : 'alert');
        const face = el('div', 'lola-cara');
        face.innerHTML = FACE;
        if (type !== 'info') face.querySelector('.lola-boca').setAttribute('d', 'M25 48q7 -5 14 0');
        const bubble = el('div', `lola-globo ${type}`);
        bubble.append(el('b', '', title));
        if (message) bubble.append(el('p', '', message));
        if (help) bubble.append(el('b', '', 'Qué hacer'), el('p', '', help));
        if (steps) {
            const list = el('ol');
            steps.forEach(s => list.append(el('li', '', s)));
            bubble.append(list);
        }
        const button = el('button', '', 'Entendido');
        button.type = 'button';
        button.onclick = close;
        bubble.append(button);
        box.append(bubble, face);
        document.body.append(box);
        button.focus({ preventScroll: true });
    }

    function show(data) {
        if (!document.body) return document.addEventListener('DOMContentLoaded', () => show(data), { once: true });
        if (!box) return open(data);
        if (!queue.some(q => q.message === data.message)) queue.push(data);
    }

    root.spaAviso = function (message, type = 'error') {
        const text = plain(message);
        show({ type, title: type === 'error' ? 'No se ha podido hacer' : 'Fíjate en esto', message: text, help: helpFor(text) });
    };
    root.spaGuia = function (name) {
        const guide = GUIDES[typeof name === 'string' ? name : guideName];
        if (guide) show({ type: 'info', title: guide[0], steps: guide[1] });
    };

    if (script && script.dataset.alert) root.alert = message => root.spaAviso(message, 'warning');

    function start() {
        const style = el('style');
        style.textContent = CSS;
        document.head.append(style);

        // Los avisos de error que ya existían pasan a darlos Lola
        if (typeof root.showToast === 'function') {
            const toast = root.showToast;
            root.showToast = function (message, type, ...rest) {
                return type === 'error' || (type === 'warning' && MISSING.test(plain(message))) ? root.spaAviso(message, type) : toast.call(this, message, type, ...rest);
            };
        }
        // Ventanas de error sin decisión que tomar: se añade qué hacer
        if (root.Swal && typeof root.Swal.fire === 'function') {
            const fire = root.Swal.fire;
            root.Swal.fire = function (...args) {
                const opts = args[0] && typeof args[0] === 'object' ? args[0] : { title: args[0], html: args[1], icon: args[2] };
                if (opts.icon === 'error' && !opts.showCancelButton && !opts.footer) {
                    const help = el('div', '', `Qué hacer: ${helpFor(plain(opts.html || opts.text || opts.title))}`);
                    help.style.fontSize = '15px';
                    return fire.call(this, { ...opts, iconHtml: FACE, footer: help });
                }
                return fire.apply(this, args);
            };
        }
        // Al volver a guardar, los avisos del intento anterior ya no sirven
        document.addEventListener('click', e => {
            if (!box || !e.target.closest || !e.target.closest('#btn-save-booking, .vg-submit-btn, #lv-save-btn, #mn-save-btn, .lv-add-cart-btn, .lv-extras-add-btn')) return;
            queue.length = 0;
            close();
        }, true);
        // Las ventanas tapan el botón de ayuda de la pantalla: cada una lleva el suyo junto a Cerrar
        document.querySelectorAll('[data-lola]').forEach(closeButton => {
            const help = el('button', 'lola-ventana');
            help.type = 'button';
            help.title = 'Ayuda';
            help.setAttribute('aria-label', 'Ver los pasos de esta ventana');
            help.innerHTML = FACE;
            help.onclick = () => root.spaGuia(closeButton.dataset.lola);
            closeButton.before(help);
        });
        if (GUIDES[guideName] && !embedded) {
            const help = el('button', 'lola-ayuda');
            help.type = 'button';
            help.title = 'Ayuda';
            help.setAttribute('aria-label', 'Ver los pasos de esta pantalla');
            help.innerHTML = FACE;
            help.onclick = root.spaGuia;
            document.body.append(help);
        }
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
})(window);
