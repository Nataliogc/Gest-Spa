const assert = require('node:assert/strict');
const { moveReservation, addLocalPayment } = require('../js/payment-safe');
const make = init => {
    const store = structuredClone(init);
    const doc = c => ({ doc: id => ({ k: c + '/' + id }) });
    return { store, collection: doc, runTransaction: async fn => {
        const w = [];
        const out = await fn({
            get: async ref => ({ ref, exists: ref.k in store, data: () => structuredClone(store[ref.k]) }),
            set: (ref, v) => w.push(() => { store[ref.k] = v; }),
            update: (ref, v) => w.push(() => Object.assign(store[ref.k], v)),
            delete: ref => w.push(() => { delete store[ref.k]; })
        });
        w.forEach(f => f()); return out;
    } };
};
(async () => {
    const pay = { paid: 40, history: [{ importe: 40, metodo: 'TPV Redsys PayGold' }], status: 'partial' };
    const a = make({ 'cab1/x': { nombre: 'A', payment: pay, paygold_order: '482193SPA01' } });
    await moveReservation(a, 'cab1', 'cab2', 'x', { nombre: 'B', collection: 'cab2' });
    assert.deepEqual(a.store, { 'cab2/x': { nombre: 'B', payment: pay, paygold_order: '482193SPA01', collection: 'cab2' } });
    const b = make({ 'cab3/x': { payment: pay } });
    await moveReservation(b, ['cab1', 'cab2', 'cab3'], 'cab2', 'x', { nombre: 'B' });
    assert.deepEqual(Object.keys(b.store), ['cab2/x']); assert.equal(b.store['cab2/x'].payment.paid, 40);
    const c = make({ 'spa/x': { payment: pay } });
    const p = await addLocalPayment(c, { k: 'spa/x' }, { importe: 20, metodo: 'efectivo' }, 60);
    assert.equal(p.paid, 60); assert.equal(p.history.length, 2); assert.equal(c.store['spa/x'].service_payment_status, 'paid');
    console.log('OK payment-safe');
})().catch(e => { console.error(e); process.exit(1); });
