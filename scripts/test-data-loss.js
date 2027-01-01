// Pérdida de datos: cambio de sala, revisión de sesiones y asignación de bonos.
// Ejecuta el código real contra una base de datos en memoria (no usa Firebase).
// Uso opcional: node scripts/test-data-loss.js <carpeta de otra versión>
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const copy = x => JSON.parse(JSON.stringify(x));

function makeDb(store, { failCols = [], cacheCols = [], failWriteTo = null } = {}) {
    const snap = (c, id) => ({ id, ref: ref(c, id), exists: !!store[c]?.[id], data: () => copy(store[c][id]) });
    const write = (c, id, v) => {
        if (c === failWriteTo) throw new Error('unavailable');
        (store[c] ??= {})[id] = copy(v);
    };
    const ref = (c, id) => ({
        c, id,
        get: async () => snap(c, id),
        set: async (v, o) => write(c, id, o?.merge ? { ...store[c]?.[id], ...v } : v),
        update: async v => { if (!store[c]?.[id]) throw new Error('not-found'); write(c, id, { ...store[c][id], ...v }); },
        delete: async () => { delete store[c]?.[id]; }
    });
    const query = (c, test) => ({
        get: async () => {
            if (failCols.includes(c)) throw new Error('unavailable');
            const cached = cacheCols.includes(c); // sin conexión, Firestore responde vacío desde caché
            const docs = cached ? [] : Object.keys(store[c] || {}).filter(id => test(store[c][id])).map(id => snap(c, id));
            return { docs, empty: !docs.length, metadata: { fromCache: cached }, forEach: f => docs.forEach(f) };
        }
    });
    return {
        collection: c => ({
            doc: id => ref(c, id),
            add: async v => { const id = 'nuevo'; write(c, id, v); return ref(c, id); },
            where: (f, _op, v) => query(c, d => d[f] === v),
            get: () => query(c, () => true).get()
        }),
        runTransaction: async fn => {
            const ops = [];
            const out = await fn({
                get: r => r.get(),
                set: (r, v) => ops.push(['set', r, v]),
                delete: r => ops.push(['delete', r])
            });
            if (ops.some(([, r]) => r.c === failWriteTo)) throw new Error('unavailable'); // todo o nada
            for (const [op, r, v] of ops) op === 'set' ? write(r.c, r.id, v) : await r.delete();
            return out;
        }
    };
}

function makeWindow(db) {
    const nodes = {};
    const el = () => ({ style: {}, dataset: {}, appendChild() {}, addEventListener() {}, innerHTML: '', innerText: '', textContent: '' });
    const w = {
        db, setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {}, AbortController, URLSearchParams, crypto: globalThis.crypto,
        console: { log() {}, warn() {}, error() {}, info() {} },
        navigator: { onLine: true }, location: { search: '', href: '', pathname: '' }, addEventListener() {},
        localStorage: { getItem: () => null, setItem() {} }, sessionStorage: { getItem: () => null, setItem() {} },
        document: {
            addEventListener() {}, getElementById: id => id.startsWith('vm-history') ? (nodes[id] ??= el()) : null,
            querySelector: () => null, querySelectorAll: () => [], createElement: el, head: el(), body: el(), documentElement: el()
        }
    };
    w.window = w;
    vm.createContext(w);
    for (const f of ['js/bono-sessions-helper.js', 'js/app-core.js', 'js/bonos-history-helper.js', 'js/payment-safe.js']) vm.runInContext(read(f), w, { filename: f });
    w.getMesachefFirestore = () => null;
    return w;
}

// Fragmento real de cada pantalla que guarda el cambio de sala
const SCREENS = {
    'vision-general.html': ['const targetCollection = room;', "if (!openPayGold) Swal.fire('Actualizado'"],
    'disponibilidad-terapeutas.html': ['if (room !== window.currentEditingCollection) {', "Swal.fire('Guardado', 'Reserva actualizada'"]
};
async function moveInScreen(file, db) {
    const html = read(file);
    const [from, to] = SCREENS[file];
    const start = html.indexOf(from);
    const end = html.indexOf(to, start);
    assert.ok(start > 0 && end > start, `${file}: no se localiza el guardado`);
    const w = makeWindow(db);
    w.currentEditingId = 'r1'; w.currentEditingCollection = 'reservas_cabina1';
    w.currentBookingData = { nombre: 'A', sala: 'cabina1', collection: 'reservas_cabina1', payment: { paid: 0 } }; // ficha abierta antes del pago
    w.room = 'reservas_suite'; w.payload = { nombre: 'A', hora: '11:00' };
    w.collectionToModuleType = c => c.replace('reservas_', '');
    await vm.runInContext(`(async () => { ${html.slice(start, end)} })()`, w);
}

const failures = [];
const test = async (name, fn) => {
    try { await fn(); console.log('✓', name); } catch (e) { failures.push(name); console.log('✗', name, '->', e.message.split('\n')[0]); }
};

(async () => {
    const booking = () => ({ reservas_cabina1: { r1: { nombre: 'A', sala: 'cabina1', collection: 'reservas_cabina1', payment: { paid: 40 } } } });
    for (const file of Object.keys(SCREENS)) {
        await test(`${file}: si falla el cambio de sala, la reserva original se conserva`, async () => {
            const s = booking();
            await assert.rejects(moveInScreen(file, makeDb(s, { failWriteTo: 'reservas_suite' })));
            assert.ok(s.reservas_cabina1.r1);
        });
        await test(`${file}: el cambio conserva identificador y pagos recientes, y actualiza la sala`, async () => {
            const s = booking();
            await moveInScreen(file, makeDb(s));
            assert.deepEqual(s, { reservas_cabina1: {}, reservas_suite: { r1: { nombre: 'A', hora: '11:00', sala: 'suite', _moduleCode: 'suite', collection: 'reservas_suite', payment: { paid: 40 } } } });
        });
        await test(`${file}: no recrea una reserva que ya no existe`, async () => {
            const s = { reservas_cabina1: {} };
            await assert.rejects(moveInScreen(file, makeDb(s)));
            assert.deepEqual(s, { reservas_cabina1: {} });
        });
    }

    const voucher = used => ({ bono: 'B1', sesiones_totales: 5, sesiones_usadas: used, estado: 'partially' });
    const sessions = used => ({
        spa_vouchers: { B1: voucher(used) },
        reservas_cabina1: { a: { bono: 'B1', sesiones_consumidas: 1 }, b: { bono: 'B1', sesiones_consumidas: 1 } },
        reservas_spa: { c: { bono: 'B1', sesiones_consumidas: 1 } }
    });
    const reconcile = async (used, opts) => {
        const s = sessions(used);
        reconcile.last = await makeWindow(makeDb(s, opts)).reconcileVoucherBalanceIfDesynced('B1', voucher(used));
        return s.spa_vouchers.B1.sesiones_usadas;
    };
    await test('revisión de bono: una consulta fallida no devuelve sesiones', async () => assert.equal(await reconcile(3, { failCols: ['reservas_cabina1'] }), 3));
    await test('revisión de bono: una lectura sin conexión no devuelve sesiones', async () => assert.equal(await reconcile(3, { cacheCols: ['reservas_cabina1'] }), 3));
    await test('revisión de bono: con menos citas que sesiones conserva lo guardado y avisa', async () => {
        assert.equal(await reconcile(4), 4);
        assert.equal(reconcile.last.used, 4);
        assert.deepEqual({ ...reconcile.last.mismatch }, { used: 4, found: 3 });
    });
    await test('revisión de bono: con más citas que sesiones sigue sumando (2 -> 3)', async () => {
        assert.equal(await reconcile(2), 3);
        assert.ok(!reconcile.last.mismatch);
    });

    // MesaChef: lo que no llega se avisa; una reserva normal del spa no molesta
    const mesachef = async (ok, action, opts) => {
        const w = makeWindow(makeDb({ reservas_restaurante: {} }, opts));
        const avisos = [];
        const reply = value => ok ? Promise.resolve(value) : Promise.reject(Object.assign(new Error('denied'), { code: 'permission-denied' }));
        const q = { where: () => q, get: () => reply({ metadata: { fromCache: false }, forEach() {} }), doc: () => ({ get: () => reply({ exists: false }), set: () => reply(), update: () => reply(), delete: () => reply() }) };
        w.parent = w;
        w.spaAviso = m => avisos.push(m);
        w.ensureMesachefAuth = async () => ok;
        w.getMesachefFirestore = () => ({ collection: () => q });
        await action(w);
        return avisos;
    };
    const menu = { nombre: 'Ana', servicio: 'Menú restaurante', fecha: '2027-01-13', hora: '14:00', pax: 2 };
    await test('MesaChef caído: avisa si no llega una reserva de restaurante', async () => {
        const a = await mesachef(false, w => w.syncReservationToMesachef('r1', menu));
        assert.equal(a.length, 1);
        assert.match(a[0], /no ha llegado a MesaChef.*Ana, 13\/01\/2027, a las 14:00, 2 personas/);
    });
    await test('MesaChef: avisa también si falla antes la copia de Gest-Spa', async () =>
        assert.equal((await mesachef(true, w => w.syncReservationToMesachef('r1', menu), { failWriteTo: 'reservas_restaurante' })).length, 1));
    await test('MesaChef caído: avisa si no llega la anulación de SPA y Sabores', async () =>
        assert.equal((await mesachef(false, w => w.syncReservationToMesachef('r1', { ...menu, servicio: 'SPA y Sabores', status: 'anulada' }))).length, 1));
    await test('MesaChef caído: un circuito normal no da avisos al guardar ni al anular', async () => {
        const spa = { ...menu, servicio: 'Circuito Spa' };
        assert.equal((await mesachef(false, async w => { await w.syncReservationToMesachef('r1', spa); await w.syncReservationToMesachef('r1', { ...spa, status: 'anulada' }); })).length, 0);
    });
    await test('MesaChef funcionando: no da avisos', async () =>
        assert.equal((await mesachef(true, async w => { await w.syncReservationToMesachef('r1', menu); await w.syncReservationToMesachef('r1', { ...menu, status: 'anulada' }); })).length, 0));

    const history = async opts => makeWindow(makeDb(sessions(3), opts)).renderVoucherHistory('B1');
    await test('historial: avisa si la lectura es incompleta', async () => {
        assert.equal((await history({ failCols: ['reservas_cabina1'] })).incomplete, true);
        assert.equal((await history({ cacheCols: ['reservas_spa'] })).incomplete, true);
    });
    await test('historial: completo cuando todo responde', async () => {
        const h = await history();
        assert.equal(h.length, 3);
        assert.equal(h.incomplete, false);
    });
    await test('ficha de bono: no recalcula ni reactiva con historial incompleto', async () => {
        const js = read('js/bonos.js');
        assert.match(js, /hasHistoryLoaded = !history\?\.incomplete;/);
        assert.match(js, /if \(history\.incomplete\) \{/);
    });

    const recover = async (res, vouchers) => {
        const s = { spa_vouchers: vouchers, reservas_spa: { r: { origen: 'bono', ...res } } };
        const code = await makeWindow(makeDb(s)).recoverMissingBonoCode({ id: 'r', collection: 'reservas_spa', ...s.reservas_spa.r });
        await new Promise(r => setTimeout(r, 5));
        return [code, s.reservas_spa.r.bono || ''];
    };
    await test('asignación de bono: "Ana" no recibe el bono de "Susana Ruiz"', async () =>
        assert.deepEqual(await recover({ nombre: 'Ana' }, { S9: { bono: 'S9', cliente: 'Susana Ruiz' } }), ['', '']));
    await test('asignación de bono: con dos bonos posibles no elige al azar', async () =>
        assert.deepEqual(await recover({ nombre: 'Ana Gil' }, { A1: { bono: 'A1', cliente: 'Ana Gil' }, A2: { bono: 'A2', cliente: 'Ana Gil' } }), ['', '']));
    await test('asignación de bono: nombre exacto y bono único se sigue recuperando', async () =>
        assert.deepEqual(await recover({ nombre: 'ana gíl' }, { A1: { bono: 'A1', cliente: 'Ana Gil' } }), ['A1', 'A1']));
    await test('asignación de bono: entre varios, elige el único del servicio reservado', async () =>
        assert.deepEqual(await recover({ nombre: 'Ana Gil', servicio: 'Masaje relax' }, { A1: { bono: 'A1', cliente: 'Ana Gil', producto: 'Masaje relax' }, A2: { bono: 'A2', cliente: 'Ana Gil', producto: 'Circuito' } }), ['A1', 'A1']));

    if (failures.length) { console.error(`${failures.length} prueba(s) fallida(s)`); process.exit(1); }
    console.log('OK data-loss');
})();
