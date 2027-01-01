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
        [/bono ha cambiado mientras/i, 'Se ha reservado o anulado una cita de este bono. Cierra la ficha, vuelve a abrirla y repite el cambio.'],
        [/este bono es para .* estás reservando para/i, 'Comprueba con el cliente cuántos vienen. Si solo usa el bono, pon las personas que pagó. Para los demás, haz otra reserva y cóbrala.'],
        [/no se ha podido devolver al bono/i, 'Abre la ficha del bono, busca la cita del restaurante en el historial y pulsa «Anular». Si no te deja, avisa a la persona responsable.'],
        [/reservada la comida/i, 'Abre MesaChef y busca al cliente. Si no tiene la comida reservada, pregúntale qué día y a qué hora quiere comer y apúntala. Si MesaChef no abre, llama al restaurante.'],
        [/reservar la comida del bono/i, 'Pregunta al cliente qué día y a qué hora quiere comer. Después, en la ficha de este bono, pulsa «Reservar» en el menú.'],
        [/apuntar en mesachef la comida del bono/i, 'Pregunta al cliente qué día y a qué hora quiere comer, y apúntalo en MesaChef con el número de este bono.'],
        [/reservar la comida/i, 'Pregunta al cliente qué día y a qué hora quiere comer, y apúntalo en MesaChef.'],
        [/a mano en mesachef|cámbiala a mano|no ha llegado a mesachef/i, 'Abre MesaChef y hazlo allí ahora. Si sigue sin responder, llama al restaurante y avisa a la persona responsable.'],
        [/el origen solo puede ser|sabores no admite/i, 'Elige el Origen correcto. Si el cliente viene al circuito con el hotel o con una caja regalo, haz esa reserva en la pantalla Spa.'],
        [/solo l[oa]s? gestiona la recepci[oó]n del spa/i, 'Avisa a la recepción del spa para que lo haga desde su ordenador.'],
        [/coincide con la de/i, 'Hay dos citas en la misma sala a la misma hora. Abre una de ellas y cambia la hora o la sala.'],
        [/no lleg[oó] a guardarse/i, 'Búscala en la agenda de ese día y comprueba con el cliente que la hora es correcta.'],
        [/credenciales|configuraci[oó]n de tienda/i, 'La conexión con la tienda no está configurada. Avisa a la persona responsable.'],
        [/conexi[oó]n con la tienda|en la tienda|en woocommerce|desde woocommerce|formato de respuesta/i, 'La tienda online no ha dado el dato. Comprueba el número del pedido y prueba otra vez en unos minutos.'],
        [/sala nunca se puede reservar un circuito/i, 'Haz la reserva del circuito en la pantalla Spa. Aquí puedes sumarlo a un masaje con "+ Añadir Circuito Spa".'],
        [/requiere sala/i, 'Cambia la Sala por la que te indico arriba y vuelve a guardar.'],
        [/ya se devolvi[oó] al monedero/i, 'Abre primero el servicio que te indico y reactívalo. Después podrás reactivar este.'],
        [/no se puede recalcular/i, 'El precio y los servicios se quedan como se vendieron. Si el cliente quiere algo más, véndeselo en un bono nuevo.'],
        [/no se pueden cambiar sus servicios/i, 'Cierra la ficha sin guardar y vuelve a abrirla: el bono sigue como estaba. Si el cliente quiere algo más, véndeselo en un bono nuevo.'],
        [/no se puede quitar del bono/i, 'Cierra la ficha sin guardar y vuelve a abrirla: el bono sigue como estaba. Si tiene una cita, anúlala en «Historial de reservas». Si se vendió por error, consulta con la persona responsable.'],
        [/servicios o saldo usados/i, 'Este bono ya tiene citas o saldo gastado. Si hay que anularlo, anula antes sus citas en «Historial de reservas»: pulsa la del spa o la sala, y en la del restaurante usa su botón «Anular».'],
        [/anular un bono caducado/i, 'El bono ya ha caducado y no hace falta anularlo.'],
        [/bono ya se ha usado entero|no le queda saldo/i, 'Ya no queda nada que enviar. En su ficha, el historial muestra cuándo se gastó.'],
        [/bono ya est[aá] completo|ya ha sido canjeado/i, 'No le quedan sesiones. Mira el Historial de reservas de la ficha para ver cuándo se usaron.'],
        [/guardar la reserva para registrar/i, 'Pulsa GUARDAR RESERVA. Después vuelve a abrir la cita y registra el cobro.'],
        [/extras personalizados/i, 'Escribe el nombre del extra que has añadido, o quítalo.'],
        [/hora de fin/i, 'Pon una hora de fin más tarde que la de inicio.'],
        [/importe (no v[aá]lido|inv[aá]lido)/i, 'Escribe una cantidad mayor que 0, solo con números.'],
        [/m[aá]ximo permitido/i, 'Baja el número de personas hasta ese máximo.'],
        [/rellena todos los campos|completa todos los campos/i, 'Hay casillas vacías. Rellénalas y vuelve a pulsar el botón.'],
        [/c[oó]digo no puede/i, 'Escribe un número de bono con letras, números y guiones.'],
        [/excel/i, 'Comprueba que es el archivo correcto y que tiene datos.'],
        [/en el cat[aá]logo/i, 'Elige el servicio en la lista que aparece al escribir, sin teclear el nombre entero.'],
        [/reserva en la base de datos|localizar la reserva|encontr[oó] el documento/i, 'Puede que otra persona la haya movido o borrado. Actualiza la pantalla y búscala de nuevo.'],
        [/servicio es obligatorio|un servicio del pack/i, 'Pulsa "Buscar servicio" y elige uno de la lista.'],
        [/forma de pago/i, 'Pulsa Tarjeta, Efectivo o TPV Virtual según cómo pague el cliente, y vuelve a crear el bono.'],
        [/al menos un producto|selecciona un producto/i, 'Busca el servicio, púlsalo en la lista y dale a "Añadir al Carrito". Tiene que aparecer a la derecha, en Contenido del Bono.'],
        [/selecciona un extra/i, 'Elige el extra en la lista y pulsa el botón +.'],
        [/saldo inicial/i, 'Escribe cuántos euros carga el cliente, o pulsa una de las cantidades preparadas.'],
        [/qu[eé] se regala/i, 'Escribe para qué es el monedero, por ejemplo "Regalo de cumpleaños".'],
        [/monedero de todo el pack|anula el pack entero/i, 'El monedero pagó el pack completo, no cada servicio por separado.'],
        [/no se ha podido (descontar|devolver)|no se han podido (descontar|devolver)/i, 'La reserva está bien, pero el bono no se ha actualizado. Apunta el número del bono y avisa a la persona responsable para que lo corrija.'],
        [/offline|unavailable|conexi[oó]n|network|failed to fetch/i, 'Parece que no hay internet. Comprueba el wifi y vuelve a intentarlo. No cierres esta ficha: perderías lo escrito.'],
        [/c[oó]digo de bono|bono introducido no existe|no se (encuentra|encontr[oó]) el bono|bono \S*\s?no encontrado/i, 'Revisa el número del bono: mira si sobra o falta alguna letra. Puedes buscarlo por el nombre del cliente en Bonos.'],
        [/no se pud(o|ieron) cargar|error al cargar|no existe$/i, 'No se ha podido abrir. Actualiza la pantalla y vuelve a intentarlo. Si sigue igual, avisa a la persona responsable.'],
        [/permission|insufficient/i, 'La aplicación no tiene permiso para hacer esto. Avisa a la persona responsable.'],
        [/ya no existe|cambiado de (sala|cabina)|not-found|no document to update/i, 'Otra persona ha movido o borrado esta reserva. Cierra la ficha, actualiza la pantalla y búscala de nuevo.'],
        [/l[ií]mite excedido|agotado/i, 'Al bono no le quedan sesiones. Ábrelo en Bonos para ver en qué se han gastado, o elige otro origen para cobrar la reserva.'],
        [/caducado|anulado/i, 'Este bono ya no se puede usar. Consulta con la persona responsable antes de decirle nada al cliente.'],
        [/pasad[ao]|retraso/i, 'Cambia la fecha o la hora por una que aún no haya pasado.'],
        [/cerrad[ao]/i, 'Este turno está cerrado. Elige otra hora o pide que lo abran.'],
        [/aforo|completo|ocupad[ao]/i, 'No queda sitio a esa hora. Prueba otra hora u otra sala.'],
        [/terapeutas? disponibles?/i, 'Nadie está libre a esa hora. Prueba otra hora o mira Disponibilidad de Terapeutas.'],
        [/nombre del cliente/i, 'Falta el nombre. Escríbelo y vuelve a guardar.'],
        [/tel[eé]fono/i, 'Falta el teléfono. Escríbelo y vuelve a guardar.'],
        [/motivo/i, 'Escribe por qué se aplica el descuento y vuelve a guardar.'],
        [/autorizad/i, 'Escribe quién ha autorizado la reserva gratuita y vuelve a guardar.'],
        [/obligatori|faltan datos|selecciona/i, 'Falta algún dato. Rellénalo y vuelve a guardar: lo demás sigue escrito.']
    ];
    const DEFAULT_HELP = 'Inténtalo otra vez. Si se repite, avisa a la persona responsable y enséñale este mensaje.';

    // Avisos de que falta un dato: no basta con un mensaje que desaparece solo
    const MISSING = /no se puede quitar|no se pueden cambiar sus|no se encuentra en mesachef|^(⚠️ )?(no se puede|el bono ya est[aá]|este servicio ya ha sido|añade al menos|debes indicar|escribe|indica|introduce|por favor, introduce|primero selecciona|selecciona|el tel[eé]fono es obligatorio|el c[oó]digo no puede)/i;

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
        reservas: ['Usar la agenda', [
            'Elige el día y pulsa una hora libre para hacer una reserva directa.',
            'Si el cliente trae un bono, no empieces aquí: entra en Bonos, ábrelo y reserva desde su ficha.',
            'Pulsa una reserva para verla, cambiarla, cobrarla o anularla.',
            'Dentro de cada reserva, pulsa mi cara y te digo qué falta.'
        ]],
        bonos: ['Usar los bonos', [
            'Busca el bono por su número o por el nombre del cliente.',
            'Ábrelo para ver las sesiones gastadas, el saldo y las citas.',
            'Dentro del bono, pulsa mi cara y te digo cómo está y qué puedes hacer.',
            'Para vender uno nuevo, usa los botones de venta de arriba.'
        ]],
        bonosHotel: ['Consultar un bono', [
            'Busca el bono por su número o por el nombre del cliente y ábrelo.',
            'Desde el hotel puedes ver qué le queda y cuándo caduca.',
            'Para vender, cambiar o reservar con un bono, avisa a la recepción del spa.'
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

    const visible = id => { const node = document.getElementById(id); return Boolean(node && node.offsetParent); };
    const valueOf = (...ids) => ids.map(id => document.getElementById(id)).filter(Boolean).map(node => String(node.value || '').trim())[0] || '';

    // Pasos para la reserva abierta: solo lo que falta, y según cómo paga el cliente
    function bookingSteps() {
        if (root.Puesto && root.Puesto.isBookingLocked()) {
            return ['Reserva de la recepción del spa', [
                'Esta reserva lleva un bono o una caja regalo.',
                'Desde el hotel puedes verla, pero no cambiarla, cobrarla ni anularla.',
                'Si el cliente quiere cambiar algo, avisa a la recepción del spa.'
            ]];
        }
        const origin = valueOf('res-origen', 'res-origin') || 'particular';
        const withVoucher = origin === 'bono';
        const existing = Boolean(valueOf('form-id')) || /editar/i.test(document.getElementById('detail-title')?.textContent || '');
        const inReservas = Boolean(document.getElementById('form-id'));

        if (existing && visible('btn-reactivar')) {
            return ['Reserva anulada', ['Si el cliente viene al final, pulsa REACTIVAR. Antes comprobaré que la hora sigue libre.',
                ...(withVoucher ? ['Al reactivarla se vuelve a descontar del bono.'] : [])]];
        }
        if (existing) {
            return ['Reserva ya guardada', [
                'Para cambiar la hora, la sala o el servicio, modifícalo aquí y guarda.',
                'No cambies el Origen sin comprobarlo: cambia el precio.',
                ...((origin === 'particular' || origin === 'hotel_no_inc') && inReservas ? ['Para cobrar, usa "Control de pago".'] : []),
                inReservas
                    ? `Si el cliente no viene, pulsa ANULAR.${withVoucher ? ' El bono recupera la sesión o el dinero.' : ''}`
                    : 'Eliminar borra la cita para siempre. Si el cliente no viene, es mejor anularla desde Reservas.'
            ]];
        }

        const payHere = origin === 'particular' || origin === 'hotel_no_inc';
        const steps = [];
        const notValid = root.Puesto?.openBlockedOrigins ? root.Puesto.openBlockedOrigins() : [];
        const inRoom = Boolean(root.Puesto?.isRoomOpen && root.Puesto.isRoomOpen());
        if (withVoucher && !valueOf('res-bono')) {
            return ['Reserva con bono', [
                'Los bonos solo los gestiona la recepción del spa. Si estás en el hotel, avísales.',
                'Las citas con bono no se empiezan aquí: cierra esta ventana y entra en Bonos.',
                'Busca el bono y ábrelo.',
                'Pulsa "Reservar" en el servicio que quiera el cliente. El número del bono se pone solo.'
            ]];
        }
        if (origin === 'particular') {
            // En las salas el cliente del hotel también paga como Particular
            if (!inRoom) steps.push(`Mira primero el Origen, porque cambia el precio. Si está alojado en el hotel, elige ${!notValid.includes('hotel_inc') ? '"Hotel - Incluido" o ' : ''}"Hotel - NO Incluidos".`);
        } else if (notValid.includes(origin)) {
            return ['Origen que no vale aquí', [
                inRoom ? 'En las salas el cliente del hotel paga como "Particular": cambia el Origen y revisa el precio.'
                    : 'SPA y Sabores no admite "Hotel - Incluido" ni cajas regalo: cambia el Origen y revisa el precio.',
                'Si viene al circuito con el hotel o con una caja regalo, haz la reserva del Circuito Spa en la pantalla Spa.'
            ]];
        } else if (origin === 'hotel_inc') {
            steps.push('Comprueba que su estancia incluye el servicio. Si no lo incluye, cambia el Origen a "Hotel - NO Incluidos".');
        } else if (origin === 'hotel_no_inc') {
            steps.push('Comprueba que está alojado en el hotel: se le aplica la tarifa de hotel. Si no lo está, el Origen es "Particular".');
        } else if (!withVoucher) {
            steps.push('Este origen solo lo usa la recepción del spa. Si estás en el hotel, avísales.');
        }
        if (!valueOf('res-nombre', 'res-client')) steps.push('Escribe el nombre del cliente.');
        if (!valueOf('res-tel', 'res-phone')) steps.push('Escribe su teléfono.');
        if (visible('res-servicio-search') && !valueOf('res-servicio-search')) steps.push('Pulsa "Buscar servicio" y elige uno de la lista.');

        let title = 'Reserva directa';
        if (withVoucher) {
            title = 'Reserva con bono';
            steps.push('El bono ya está puesto: no cambies su número ni el origen.', 'Comprueba el día, la hora y el servicio.');
        } else if (origin.startsWith('hotel')) {
            title = 'Reserva de un cliente del hotel';
            if (visible('res-hab') && !valueOf('res-hab')) steps.push('Escribe el número de habitación.');
            steps.push(origin === 'hotel_inc' ? 'El precio es 0 €: no hay que cobrar el servicio.' : 'Revisa el importe antes de guardar.');
        } else if (origin !== 'particular') {
            title = 'Reserva con caja regalo';
            if (visible('res-bono') && !valueOf('res-bono')) steps.push('Escribe el número o localizador de la caja regalo.');
            steps.push('El servicio ya está pagado con la caja: el precio es 0 €.');
        } else {
            steps.push('Revisa el importe: el cliente paga directamente en el spa.');
        }
        steps.push(inReservas ? 'Pulsa GUARDAR RESERVA.' : 'Guarda la reserva.');
        if (payHere && inReservas) steps.push('Cuando pague, abre la reserva y registra el cobro en "Control de pago".');
        return [title, steps];
    }

    // Panel de Visión General y Disponibilidad: lista del día o ficha de una reserva
    function planningSteps() {
        if (document.getElementById('res-client')) return bookingSteps();
        return ['Citas de este día', [
            'Pulsa una hora libre para crear una cita.',
            'Pulsa una cita para verla o cambiarla.',
            'Cierra con la X para volver a la vista general.'
        ]];
    }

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
        if (/correctamente\.?$/i.test(text)) return show({ type: 'info', title: 'Hecho', message: text });
        show({ type, title: type === 'error' ? 'No se ha podido hacer' : 'Fíjate en esto', message: text, help: helpFor(text) });
    };
    root.spaGuia = function (name) {
        // Desde una ventana, los pasos salen de lo que hay abierto en ella
        const inWindow = typeof name === 'string';
        const live = inWindow && ({ reservas: bookingSteps, planning: planningSteps, ...root.lolaGuias })[name];
        const hotel = Boolean(root.Puesto && root.Puesto.isHotel());
        const guide = hotel && guideName === 'bonos' ? GUIDES.bonosHotel : live ? live() : GUIDES[inWindow ? name : guideName];
        if (!guide) return;
        queue.length = 0;
        if (box) close();
        show({ type: 'info', title: guide[0], steps: guide[1], message: guide[2] });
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
        // El mensaje se cierra al pulsar fuera. pointerdown va antes que mousedown y click: no cierra el aviso que provoque esa misma pulsación
        document.addEventListener('pointerdown', e => { if (box && !box.contains(e.target)) close(); }, true);
        root.addEventListener('blur', () => setTimeout(() => { if (box && document.activeElement?.tagName === 'IFRAME') close(); }));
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
