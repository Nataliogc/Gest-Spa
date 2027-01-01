/**
 * Cumbria Bienestar · Escrituras que no pierden pagos
 * - moveReservation: al cambiar de cabina la reserva pasa a otra colección con TODOS sus datos
 *   (pagos, enlace y pedido PayGold incluidos), no solo con lo que hay en el formulario.
 *   Con { requireSource: true } no crea nada si la reserva original ya no existe.
 * - addLocalPayment: suma el cobro de recepción a lo pagado en ese momento en la base de datos,
 *   no a lo que había al abrir la ficha.
 */
(function (root) {
    'use strict';

    async function moveReservation(db, fromColls, toColl, id, payload, options = {}) {
        const target = db.collection(toColl).doc(id);
        const sources = [].concat(fromColls).filter(c => c && c !== toColl).map(c => db.collection(c).doc(id));
        await db.runTransaction(async tx => {
            const snaps = [];
            for (const ref of sources) snaps.push(await tx.get(ref));
            const found = snaps.filter(s => s.exists);
            if (options.requireSource && !found.length) throw new Error('La reserva ya no existe o ha cambiado de sala. Vuelve a abrirla.');
            tx.set(target, Object.assign({}, ...found.map(s => s.data()), payload));
            found.forEach(s => tx.delete(s.ref));
        });
    }

    async function addLocalPayment(db, ref, item, total) {
        return db.runTransaction(async tx => {
            const snap = await tx.get(ref);
            if (!snap.exists) throw new Error('La reserva ya no existe o ha cambiado de cabina. Vuelve a abrirla.');
            const current = snap.data().payment || {};
            const paid = Math.round(((Number(current.paid) || 0) + item.importe) * 100) / 100;
            const payment = { ...current, paid, history: [...(Array.isArray(current.history) ? current.history : []), item] };
            if (current.status) payment.status = paid >= total - 0.05 ? 'paid' : 'partial';
            tx.update(ref, {
                payment,
                service_payment_status: paid >= total - 0.05 ? 'paid' : 'partial',
                updated_at: new Date().toISOString()
            });
            return payment;
        });
    }

    const api = { moveReservation, addLocalPayment };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    root.PaymentSafe = api;
})(typeof window !== 'undefined' ? window : globalThis);
