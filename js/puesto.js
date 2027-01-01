/**
 * Cumbria Bienestar · Puesto de este ordenador (spa u hotel)
 * El origen decide el precio: desde el hotel solo se reserva como Particular, Hotel - Incluido u Hotel - NO Incluidos.
 * Los bonos y las cajas regalo los gestiona la recepción del spa: el hotel los consulta, pero no los cambia.
 * La marca se guarda en el navegador de cada ordenador (Ajustes > General). Sin marca, todo funciona como siempre.
 * En cualquier ordenador, las salas solo admiten Particular y Bono Spa. «Hotel - Incluido» y las cajas regalo solo valen para el Circuito Spa.
 * Evita errores de uso; no es una protección de acceso. No lee ni escribe ajustes en la base de datos.
 */
(function (root) {
    'use strict';
    const KEY = 'gestspa_puesto';
    const HOTEL_ORIGINS = ['particular', 'hotel_inc', 'hotel_no_inc'];
    const GIFT_BOXES = ['smartbox', 'wonderbox', 'ego', 'groupon'];
    const SPA_ORIGINS = ['bono', ...GIFT_BOXES];
    const CIRCUIT_ORIGINS = ['hotel_inc', ...GIFT_BOXES];
    const BOOKING_MSG = 'Esta reserva lleva un bono o una caja regalo. Desde el hotel se puede ver, pero solo la gestiona la recepción del spa.';
    const VOUCHER_MSG = 'Los bonos solo los gestiona la recepción del spa. Desde el hotel se pueden consultar, pero no vender, cambiar ni reservar.';

    function isHotel() {
        try { return root.localStorage.getItem(KEY) === 'hotel'; } catch (_) { return false; }
    }
    /** Devuelve false si el navegador no ha podido guardar la marca. */
    function set(value) {
        try {
            if (value === 'hotel') root.localStorage.setItem(KEY, 'hotel');
            else root.localStorage.removeItem(KEY);
        } catch (_) { /* se comprueba abajo */ }
        return isHotel() === (value === 'hotel');
    }
    const hotelCanManage = origin => HOTEL_ORIGINS.includes(String(origin || 'particular').toLowerCase().trim());
    /** room: código de sala o colección ('spa', 'reservas_cabina1'...). */
    const isSpa = room => /^(reservas_)?spa$/i.test(String(room || '').trim());
    const blockedOrigins = (room, service) => !isSpa(room) ? ['hotel_no_inc', ...CIRCUIT_ORIGINS] : /sabores/i.test(service || '') ? CIRCUIT_ORIGINS : [];
    const ROOM_MSG = 'En las salas el Origen solo puede ser "Particular" o "Bono Spa (Interno)". Cámbialo y revisa el precio antes de guardar.';
    const SABORES_MSG = 'SPA y Sabores no admite "Hotel - Incluido" ni cajas regalo, porque lleva restaurante. Cambia el Origen y revisa el precio antes de guardar.';
    const api = { isHotel, set, hotelCanManage, isSpa, blockedOrigins };
    if (typeof module !== 'undefined') module.exports = api;
    if (typeof document === 'undefined') return;
    root.Puesto = api;

    const originSelect = () => document.getElementById('res-origen') || document.getElementById('res-origin');
    /** La reserva abierta es del spa (bono, caja regalo u origen desconocido) y este ordenador es del hotel. */
    api.isBookingLocked = () => {
        const select = originSelect();
        return Boolean(isHotel() && select && !HOTEL_ORIGINS.includes(select.value));
    };

    const textOf = id => document.getElementById(id)?.value || '';
    const openRoom = () => textOf('res-sala') || textOf('res-room') || root.currentModule?.code || '';
    /** La reserva abierta es de una sala, no de la agenda del Spa. */
    api.isRoomOpen = () => !isSpa(openRoom());
    /** Orígenes que no valen para la reserva abierta. */
    api.openBlockedOrigins = () => blockedOrigins(openRoom(), textOf('res-servicio') || textOf('res-servicio-search') || textOf('res-service'));
    const originMessage = () => api.isRoomOpen() ? ROOM_MSG : SABORES_MSG;
    /** Cita antigua que ya se guardó con ese origen: se puede seguir abriendo y cambiando. */
    const savedWithOrigin = () => {
        // Visión General conserva la última cita abierta: solo cuenta si se está editando
        const editing = typeof currentEditingId !== 'undefined' && currentEditingId;
        const saved = root._editingOriginalReservation || (editing ? root.currentBookingData : null);
        return Boolean(saved) && saved.origen === originSelect()?.value && blockedOrigins(saved.collection || saved._collection || saved.sala, saved.servicio).includes(saved.origen);
    };
    const isOriginMisused = () => api.openBlockedOrigins().includes(originSelect()?.value) && !savedWithOrigin();

    function warn(message) {
        if (typeof root.spaAviso === 'function') root.spaAviso(message, 'warning');
        else root.alert(message);
    }

    // Se envuelven las funciones, no solo los botones: PayGold y otros procesos también guardan la reserva
    function guard(name, isBlocked, message, isActive = isHotel) {
        const original = root[name];
        if (typeof original !== 'function') return;
        root[name] = function (...args) {
            if (!isActive()) return original.apply(this, args);
            const blocked = isBlocked(...args);
            if (blocked && typeof blocked.then === 'function') {
                return blocked.then(stop => stop ? warn(message) : original.apply(this, args));
            }
            return blocked ? warn(typeof message === 'function' ? message() : message) : original.apply(this, args);
        };
    }

    /** Borrado rápido de Visión General: no hay ficha abierta, así que se mira el origen guardado. */
    async function savedBookingLocked(id, collection) {
        try {
            const doc = await root.firebase.firestore().collection(collection).doc(id).get();
            return doc.exists && !hotelCanManage(doc.data().origen);
        } catch (error) {
            console.warn('[PUESTO] No se pudo comprobar el origen:', error);
            return true;
        }
    }

    // Pantalla Bonos: en el hotel solo responden los botones de consulta
    const VIEW_ACTIONS = /^(close\w*|clearSearch|openVoucherManagement|setBonosTypeView|toggleDrawerFullscreen|SpaPaymentControl\.close\w*|descargarBonoPDFActual|imprimirTicketMonederoActual|exportToExcel|alert)\(|^if \(typeof/;
    function guardVouchers(event) {
        if (!isHotel() || !event.target.closest) return;
        const control = event.target.closest('button, [onclick], input[type="checkbox"]');
        if (!control || control.closest('.sidebar, .swal2-container, .lola-globo') || control.matches('.lola-ventana, .lola-ayuda, #sync-vouchers-btn')) return;
        const action = (control.getAttribute('onclick') || '').trim();
        if (VIEW_ACTIONS.test(action)) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        warn(VOUCHER_MSG);
    }

    function start() {
        const style = document.createElement('style');
        style.textContent = `.puesto-hotel :is(#res-origen, #res-origin) option:is(${SPA_ORIGINS.map(o => `[value="${o}"]`).join(',')}) { display: none !important; }
${['hotel_no_inc', ...CIRCUIT_ORIGINS].map(o => `.sin-${o} option[value="${o}"]:not(:checked)`).join(',')} { display: none !important; }
.puesto-marca { background: #1d4ed8; color: #fff; border-radius: 6px; padding: 3px 8px; font-size: 0.72rem; font-weight: 800; white-space: nowrap; }`;
        document.head.append(style);

        ['handleFormSubmit', 'cancelBookingFromModal', 'reactivateBookingFromModal', 'tryStartService', 'registrarPagoParticular',
            'openPayGoldModalSpa', 'submitBooking', 'submitQuickBooking', 'deleteCurrentBooking'].forEach(name => guard(name, api.isBookingLocked, BOOKING_MSG));
        guard('quickDeleteBooking', savedBookingLocked, BOOKING_MSG);

        ['handleFormSubmit', 'submitBooking', 'submitQuickBooking'].forEach(name => guard(name, isOriginMisused, originMessage, () => true));
        const filterOrigins = event => {
            const select = originSelect();
            if (!select || event.target !== select) return;
            const blocked = api.openBlockedOrigins();
            ['hotel_no_inc', ...CIRCUIT_ORIGINS].forEach(o => select.classList.toggle(`sin-${o}`, blocked.includes(o)));
        };
        document.addEventListener('mousedown', filterOrigins, true);
        document.addEventListener('focusin', filterOrigins, true);
        document.addEventListener('change', event => {
            if (['res-sala', 'res-room'].includes(event.target.id) && isOriginMisused()) warn(originMessage());
        });

        // El origen de una reserva del spa no se cambia desde el hotel
        const keepOrigin = event => {
            if (event.target !== originSelect() || !api.isBookingLocked() || event.key === 'Tab') return;
            event.preventDefault();
            event.stopImmediatePropagation();
            warn(BOOKING_MSG);
        };
        document.addEventListener('mousedown', keepOrigin, true);
        document.addEventListener('keydown', keepOrigin, true);

        if (document.getElementById('vouchers-table-body')) document.addEventListener('click', guardVouchers, true);

        const paint = () => {
            document.documentElement.classList.toggle('puesto-hotel', isHotel());
            const badge = document.querySelector('.global-version-badge');
            const mark = document.querySelector('.puesto-marca');
            if (!isHotel()) { if (mark) mark.remove(); return; }
            if (mark || !badge) return;
            const label = document.createElement('span');
            label.className = 'puesto-marca';
            label.textContent = 'HOTEL';
            label.title = 'Este ordenador está marcado como recepción del hotel. Se cambia en Ajustes > General.';
            badge.after(label);
        };
        paint();
        api.refresh = paint;
        // Otra pestaña del mismo ordenador ha cambiado el puesto
        root.addEventListener('storage', event => { if (event.key === KEY || event.key === null) paint(); });

        const setting = document.getElementById('cfg-puesto');
        if (setting) {
            setting.value = isHotel() ? 'hotel' : 'spa';
            setting.addEventListener('change', () => {
                const saved = set(setting.value);
                setting.value = isHotel() ? 'hotel' : 'spa';
                paint();
                if (typeof root.showToast !== 'function') return;
                if (!saved) root.showToast('Este navegador no permite guardar el puesto.', 'error');
                else root.showToast(isHotel() ? 'Este ordenador es ahora de la recepción del hotel.' : 'Este ordenador es ahora de la recepción del spa.', 'success');
            });
        }
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
})(typeof window !== 'undefined' ? window : globalThis);
