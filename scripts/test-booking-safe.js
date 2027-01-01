// Reservas dobles, cortes de conexión y salas de packs. Código real contra una base de datos en memoria.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { makeDb } = require('./memory-db');
const B = require('../js/booking-safe');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
console.warn = () => {};

const MAR = 'reservas_cabina2', CHON = 'reservas_cabina1', DAY = '2027-03-01';
const booking = (hora, extra = {}) => ({ nombre: 'Ana', fecha: DAY, hora, duracion: 60, status: 'confirmada', ...extra });
const clash = (hora, duracion = 60, cleaning = 0) => (list, own) => B.overlap(list, { hora, duracion, exclude: own, cleaning });
const count = (store, c) => Object.keys(store[c] || {}).length;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test('solapes: pegadas caben, limpieza cuenta, anuladas y propias no', () => {
    const list = [{ id: 'a', ...booking('10:00') }];
    assert.equal(B.overlap(list, { hora: '11:00', duracion: 30 }), null);
    assert.equal(B.overlap(list, { hora: '11:00', duracion: 30, cleaning: 15 }).id, 'a');
    assert.equal(B.overlap(list, { hora: '10:45', duracion: 30 }).id, 'a');
    assert.equal(B.overlap(list, { hora: '10:45', duracion: 30, exclude: ['x', 'a'] }), null);
    assert.equal(B.overlap([{ id: 'b', ...booking('10:00', { status: 'anulada' }) }], { hora: '10:00', duracion: 60 }), null);
    assert.equal(B.overlap([{ id: 'c', nombre: 'sin hora' }], { hora: '10:00', duracion: 60 }), null);
});
test('dos puestos a la vez: nunca quedan dos reservas en el mismo hueco', async () => {
    const store = {}, db = makeDb(store);
    const out = await Promise.allSettled([1, 2].map(n => B.create(db, MAR, booking('10:00', { nombre: 'P' + n }), clash('10:00'))));
    assert.ok(count(store, MAR) <= 1);
    assert.equal(out.filter(o => o.status === 'fulfilled').length, count(store, MAR));
    out.filter(o => o.status === 'rejected').forEach(o => assert.equal(o.reason.code, 'room-taken'));
});
test('dos puestos a la vez en horas distintas: se guardan las dos', async () => {
    const store = {}, db = makeDb(store);
    await Promise.all([B.create(db, MAR, booking('10:00'), clash('10:00')), B.create(db, MAR, booking('11:00'), clash('11:00'))]);
    assert.equal(count(store, MAR), 2);
});
test('forzada: se guarda aunque coincida', async () => {
    const store = { [MAR]: { x: booking('10:00') } };
    await B.create(makeDb(store), MAR, booking('10:00'), null);
    assert.equal(count(store, MAR), 2);
});
test('sin conexión: avisa y no guarda ni da la sala por libre', async () => {
    const store = {}, db = makeDb(store, { offline: true });
    await assert.rejects(B.create(db, MAR, booking('10:00'), null), /No hay conexión/);
    await assert.rejects(B.dayBookings(db, MAR, DAY), { code: 'offline' });
    await assert.rejects(B.update(db, MAR, 'x', {}), { code: 'offline' });
    assert.equal(count(store, MAR), 0);
});
test('modificar una reserva que ya no existe da error y no la recrea', async () => {
    const store = {};
    await assert.rejects(B.update(makeDb(store), MAR, 'x', { hora: '10:00' }), { code: 'not-found' });
    assert.equal(count(store, MAR), 0);
});
test('pack: "cabina" usa la cabina abierta', () => {
    assert.equal(B.packSpace('cabina', 'cabina2'), 'cabina2');
    assert.equal(B.packSpace('cabinas', 'cabina3'), 'cabina3');
    assert.equal(B.packSpace('cabina', 'spa'), 'cabina1');
    assert.equal(B.packSpace('suite', 'cabina2'), 'suite');
});
test('pack nuevo con sala ocupada a la vez: se retira entero', async () => {
    const store = { [MAR]: { rival: booking('10:00'), m: booking('10:00') }, reservas_spa: { s: booking('11:00') }, spa_reservas_packs: { p: {} } };
    const items = [{ collection: MAR, hora: '10:00', fecha: DAY, duracion: 30 }, { collection: 'reservas_spa', hora: '11:00', fecha: DAY }];
    await assert.rejects(B.checkNewPack(makeDb(store), { parentId: 'p', childIds: ['m', 's'] }, items, {}), { code: 'room-taken' });
    assert.deepEqual(Object.keys(store[MAR]), ['rival']);
    assert.equal(count(store, 'reservas_spa') + count(store, 'spa_reservas_packs'), 0);
});
test('pack: dos servicios seguidos en la misma sala no chocan entre sí', async () => {
    const store = { [MAR]: { a: booking('10:00'), b: booking('11:00') } };
    const items = ['10:00', '11:00'].map(hora => ({ collection: MAR, hora, fecha: DAY, duracion: 60 }));
    await B.checkNewPack(makeDb(store), { parentId: 'p', childIds: ['a', 'b'] }, items, { cleaning: 15 });
    assert.equal(count(store, MAR), 2);
});
test('pack editado: solo se comprueban los servicios que cambian', () => {
    const items = [{ collection: MAR, hora: '10:00', fecha: DAY, existingDocId: 'a' }, { collection: MAR, hora: '12:00', fecha: DAY, existingDocId: 'b' }];
    const old = [{ id: 'a', _collection: MAR, ...booking('10:00') }, { id: 'b', _collection: MAR, ...booking('11:00') }];
    assert.deepEqual(B.phasesToCheck(items, old).map(i => i.existingDocId), ['b']);
});

function page(store, pending = []) {
    const el = () => ({ style: {}, dataset: {}, appendChild() {}, classList: { add() {} } });
    const w = {
        db: makeDb(store), setTimeout, setInterval: () => 0, clearInterval() {}, URLSearchParams, crypto: globalThis.crypto, avisos: [], synced: [],
        console: { log() {}, warn() {}, error() {}, info() {} }, navigator: { onLine: true }, location: { search: '', href: '', pathname: '' }, addEventListener() {},
        localStorage: { getItem: () => null, setItem() {} }, sessionStorage: { getItem: () => null, setItem() {} },
        document: { addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: el, head: el(), body: el(), documentElement: el() }
    };
    w.window = w;
    vm.createContext(w);
    vm.runInContext(read('js/app-core.js') + '\n;window.SyncManager = SyncManager;', w);
    w.showToast = () => {};
    w.spaAviso = m => w.avisos.push(m);
    w.apiLocal = { getPendingSync: async t => t === 'reservas' ? pending : [], markSynced: async (_t, id) => w.synced.push(id) };
    return w;
}
test('copia local antigua: no pisa cambios posteriores ni resucita reservas', async () => {
    const store = { [MAR]: { viva: booking('12:00', { status: 'anulada' }) } };
    const w = page(store, [{ id: 'viva', collection: MAR, ...booking('10:00') }, { id: 'movida', collection: MAR, ...booking('10:00') }]);
    await new w.SyncManager().processQueue();
    assert.deepEqual(Object.keys(store[MAR]), ['viva']);
    assert.equal(store[MAR].viva.status, 'anulada');
    assert.deepEqual(w.synced, ['viva', 'movida']);
});
test('reserva nueva que no llegó a subir: se recupera una sola vez y se avisa', async () => {
    const store = {}, item = { id: 'RS-123456', res_id: 'RS-123456', collection: MAR, ...booking('10:00') };
    const w = page(store, [item]);
    const sync = new w.SyncManager();
    await sync.processQueue();
    await sync.processQueue();
    assert.equal(count(store, MAR), 1);
    assert.equal(w.avisos.length, 1);
});
test('pack editado que cambia de cabina conserva el pago', async () => {
    const store = { [CHON]: { a: booking('10:00', { parent_id: 'p', payment: { paid: 40 }, sala: 'cabina1' }) } };
    const w = page(store);
    w.loadPackSiblingsForEdit = async () => [];
    await w.syncPackReservationsOnEdit('a', { parent_id: 'p', res_id: 'RS-1' }, { ...booking('10:00'), sala: 'cabina2' },
        [{ name: 'Masaje', space: 'cabina2', collection: MAR, existingDocId: 'a', active: true, terapeutas: 1, hora: '10:00', fecha: DAY }], CHON);
    assert.equal(count(store, CHON), 0);
    assert.equal(store[MAR].a.payment.paid, 40);
    assert.equal(store[MAR].a.sala, 'cabina2');
});
test('pantallas conectadas al módulo común', () => {
    for (const f of ['reservas-salas.html', 'reservas-spa.html', 'reservas.html']) {
        const s = read(f);
        assert.match(s, /js\/booking-safe\.js/, f);
        assert.doesNotMatch(s, /Guardado localmente/, f);
        assert.match(s, /finally \{\n\s+isSavingReservation = false;/, f);
        assert.match(s, /BookingSafe\.create\(db, targetColl, payload, findSaveConflict\)/, f);
    }
    for (const f of ['vision-general.html', 'disponibilidad-terapeutas.html']) assert.match(read(f), /BookingSafe\.create\(db, room, payload, findSaveConflict\)/, f);
});

(async () => {
    let failed = 0;
    for (const [name, fn] of tests) {
        try { await fn(); console.log('✓', name); } catch (err) { failed++; console.log('✗', name, '\n  ', err.stack.split('\n').slice(0, 4).join('\n   ')); }
    }
    console.log(`${tests.length - failed}/${tests.length}`);
    process.exit(failed ? 1 : 0);
})();
