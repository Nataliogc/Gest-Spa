/**
 * Cumbria Bienestar · Puesto de este ordenador (spa u hotel)
 * El origen decide el precio: desde el hotel solo se reserva como Particular, Hotel - Incluido u Hotel - NO Incluidos.
 * Los bonos y las cajas regalo los gestiona la recepción del spa: el hotel los consulta, pero no los cambia.
 * La marca se guarda en el navegador de cada ordenador (Ajustes > General). Sin marca, todo funciona como siempre.
 * Evita errores de uso; no es una protección de acceso. No lee ni escribe ajustes en la base de datos.
 */
(function (root) {
    'use strict';
    const KEY = 'gestspa_puesto';
    const HOTEL_ORIGINS = ['particular', 'hotel_inc', 'hotel_no_inc'];
    const SPA_ORIGINS = ['bono', 'smartbox', 'wonderbox', 'ego', 'groupon'];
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
    const api = { isHotel, set, hotelCanManage };
    if (typeof module !== 'undefined') module.exports = api;
    if (typeof document === 'undefined') return;
    root.Puesto = api;

    const originSelect = () => document.getElementById('res-origen') || document.getElementById('res-origin');
    /** La reserva abierta es del spa (bono, caja regalo u origen desconocido) y este ordenador es del hotel. */
    api.isBookingLocked = () => {
        const select = originSelect();
        return Boolean(isHotel() && select && !HOTEL_ORIGINS.includes(select.value));
    };

    function warn(message) {
        if (typeof root.spaAviso === 'function') root.spaAviso(message, 'warning');
        else root.alert(message);
    }

    // Se envuelven las funciones, no solo los botones: PayGold y otros procesos también guardan la reserva
    function guard(name, isBlocked, message) {
        const original = root[name];
        if (typeof original !== 'function') return;
        root[name] = function (...args) {
            if (!isHotel()) return original.apply(this, args);
            const blocked = isBlocked(...args);
            if (blocked && typeof blocked.then === 'function') {
                return blocked.then(stop => stop ? warn(message) : original.apply(this, args));
            }
            return blocked ? warn(message) : original.apply(this, args);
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
.puesto-marca { background: #1d4ed8; color: #fff; border-radius: 6px; padding: 3px 8px; font-size: 0.72rem; font-weight: 800; white-space: nowrap; }`;
        document.head.append(style);

        ['handleFormSubmit', 'cancelBookingFromModal', 'reactivateBookingFromModal', 'tryStartService', 'registrarPagoParticular',
            'openPayGoldModalSpa', 'submitBooking', 'submitQuickBooking', 'deleteCurrentBooking'].forEach(name => guard(name, api.isBookingLocked, BOOKING_MSG));
        guard('quickDeleteBooking', savedBookingLocked, BOOKING_MSG);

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
