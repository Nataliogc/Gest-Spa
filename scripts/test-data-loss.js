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
                update: (r, v) => ops.push(['set', r, { ...store[r.c][r.id], ...v }]),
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
    for (const f of ['js/bono-sessions-helper.js', 'js/app-core.js', 'js/bonos-history-helper.js', 'js/payment-safe.js', 'js/voucher-safe.js']) vm.runInContext(read(f), w, { filename: f });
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

    // Rvado: solo cuentan las citas por llegar del propio servicio
    await test('Rvado: próxima cita del servicio, sin pasadas ni validaciones a mano', async () => {
        const { nextBookingForItem: next } = require('../js/bono-sessions-helper.js');
        const now = new Date('2027-01-13T12:00');
        const spa = { name: "Circuito spa - 60'", space: 'spa' }, menu = { name: 'Menú en Restaurante', space: 'Restaurante' };
        const cita = (fecha, hora, extra) => ({ id: fecha + hora, _col: 'reservas_spa', servicio: 'Circuito Spa', fecha, hora, status: 'confirmada', ...extra });
        const list = [cita('2027-03-01', '10:00'), cita('2027-02-01', '11:00'), cita('2027-01-13', '10:00'), cita('2027-01-20', '10:00', { status: 'anulada' }), cita('2027-01-21', '10:00', { _col: 'internal' })];
        assert.equal(next(spa, [spa, menu], list, now).fecha, '2027-02-01');
        assert.equal(next(menu, [spa, menu], list, now), null);
        assert.equal(next(spa, [spa], [list[2]], now), null);
        assert.equal(next(spa, [spa], [cita('2027-01-13', '')], now).fecha, '2027-01-13');
    });
    // Bono con varios servicios guardado con total 1: el servicio libre se puede reservar, sin regalar sesiones
    await test('bono de varios servicios: admite el que queda libre y nada más', async () => {
        const { bookableTotal: total } = require('../js/bono-sessions-helper.js');
        const item = (name, used, space = 'spa') => ({ name, space, sessions: 1, used });
        const bono = (usadas, items, extra) => ({ sesiones_totales: 1, sesiones_usadas: usadas, estado: 'partially', items_desglosados: items, ...extra });
        const pack = [item('Circuito spa  - 60′', 0), item('Menú en Restaurante', 1, 'restaurante')];
        assert.equal(total(bono(1, pack), 'Circuito spa - 60′'), 2);
        assert.equal(total(bono(1, pack), 'Masaje Relax'), 1);
        assert.equal(total(bono(1, pack, { estado: 'completed' }), 'Circuito spa - 60′'), 1);
        assert.equal(total(bono(1, [item('Circuito spa - 60′', 0), item('Menú', 0)]), 'Circuito spa - 60′'), 1); // uso sin justificar
        assert.equal(total(bono(2, [item('Circuito spa - 60′', 1), item('Menú', 1)]), 'Circuito spa - 60′'), 1);
        assert.equal(total({ sesiones_totales: 5, sesiones_usadas: 5, estado: 'partially', items_desglosados: [{ name: 'Masaje', sessions: 5, used: 5 }] }, 'Masaje'), 5);
    });
    await test('anular la cita de restaurante devuelve su sesión una sola vez', async () => {
        const data = {
            reservas_restaurante: {
                R1: { bono: 'B1', origen: 'bono', external_id: 'M1', status: 'confirmada' },
                R2: { bono: 'B1', origen: 'restaurante', estado: 'finalizada' },
                R3: { bono: 'B1', origen: 'bono', external_id: 'OTRA', status: 'confirmada' }
            },
            spa_vouchers: { B1: { sesiones_totales: 1, sesiones_usadas: 2, estado: 'completed', items_desglosados: [
                { name: 'Circuito spa', sessions: 1, used: 1 },
                { name: 'Menú', sessions: 1, used: 1, lastReservationId: 'M1', validations: [{ source: 'mesachef', external_id: 'M1' }] }] } }
        };
        const db = makeDb(data), w = makeWindow(db);
        const first = await w.VoucherSafe.cancelRestaurantBooking(db, 'R1');
        const second = await w.VoucherSafe.cancelRestaurantBooking(db, 'R1');
        const b = data.spa_vouchers.B1;
        assert.deepEqual([first.changed, second.changed, data.reservas_restaurante.R1.status], [true, false, 'anulada']);
        assert.deepEqual([b.sesiones_usadas, b.estado, b.items_desglosados[0].used, b.items_desglosados[1].used, b.items_desglosados[1].validations.length], [1, 'partially', 1, 0, 0]);
        await assert.rejects(w.VoucherSafe.cancelRestaurantBooking(db, 'R2'), /MesaChef/);
        await assert.rejects(w.VoucherSafe.cancelRestaurantBooking(db, 'R3'), /No se encuentra/);
        assert.equal(data.reservas_restaurante.R3.status, 'confirmada');
    });
    await test('anular spa y comida: la comida anulada en MesaChef vuelve al bono, solo la suya', async () => {
        const data = {
            reservas_restaurante: {
                R1: { bono: 'B1', origen: 'bono', external_id: 'M1', status: 'confirmada' },
                R2: { bono: 'B1', origen: 'bono', external_id: 'M2', status: 'confirmada' }
            },
            spa_vouchers: { B1: { sesiones_totales: 2, sesiones_usadas: 2, estado: 'completed', items_desglosados: [
                { name: 'Menú', sessions: 2, used: 2, validations: [{ external_id: 'M1' }, { external_id: 'M2' }] }] } }
        };
        const run = async (ok, docs) => {
            const w = makeWindow(makeDb(data));
            w.parent = w;
            w.spaAviso = () => {};
            w.ensureMesachefAuth = async () => true;
            w.getMesachefFirestore = () => ({ collection: () => ({ doc: () => ({ update: async () => { if (!ok) throw new Error('sin red'); } }) }) });
            w.findMesachefReservations = async () => docs;
            const payload = { origen: 'bono', bono: 'B1', fecha: '2099-01-13', servicio: 'Circuito spa' };
            await w.syncReservationToMesachef('r1', { ...payload, status: 'anulada' });
            return w.getMealCancelOptions('r1', payload);
        };
        await run(false, [{ id: 'M1', estado: 'confirmada' }]);
        assert.equal(data.spa_vouchers.B1.sesiones_usadas, 2); // MesaChef no la anuló: el bono no cambia
        const options = await run(true, [{ id: 'M1', estado: 'confirmada' }]);
        await run(true, [{ id: 'M1', estado: 'confirmada' }]); // repetir no devuelve dos veces
        const b = data.spa_vouchers.B1;
        assert.deepEqual([b.sesiones_usadas, b.items_desglosados[0].used, data.reservas_restaurante.R1.status, data.reservas_restaurante.R2.status], [1, 1, 'anulada', 'confirmada']);
        assert.equal(options.buttons.denyButtonText, 'Solo el spa');
    });
    await test('personas pagadas: salen del nombre y del precio del catálogo', async () => {
        const { getSoldPax, findCatalogMatchForSessionDetection: find } = require('../js/bono-sessions-helper.js');
        const catalog = [['a', 'SPA y Sabores', 2, 90], ['b', 'SPA y Sabores', 1, 45], ['c', 'Experiencia SPA en pareja', 2, 100], ['d', 'Experiencia SPA', 1, 50],
            ['e', 'Relax Oriental ', 2, 90], ['f', 'Relax Oriental - 👤 persona', 1, 50], ['g', 'Circuito SPA ', 1, 25]].map(([id, nombre, pax, precio]) => ({ id, nombre, pax, precio, sesiones: 1 }));
        for (const [producto, importe, pax] of [['SPA y Sabores', 45, 1], ['SPA y Sabores', 90, 2], ['SPA y Sabores', 30, 0], ['Experiencia SPA', 50, 1], ['Experiencia SPA', 100, 2],
            ['Relax Oriental', 50, 1], ['Relax Oriental', 90, 2], ['Circuito SPA', 25, 1], ['Circuito SPA - Circuito Spa', 50, 2], ['CIRCUITO SPA(2)', 0, 2],
            ['CUENTO PARA DOS(1)', 0, 2], ['Bono 5 sesiones Spa', 110, 0], ['', 45, 0]]) assert.equal(getSoldPax({ producto, importe }, catalog), pax, `${producto} ${importe}`);
        assert.equal(find({ producto: 'SPA y Sabores', importe: 45 }, catalog).id, 'b');
        assert.equal(find({ producto: 'SPA y Sabores' }, catalog).id, 'a');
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

    // «SPA y Sabores»: recuerda la comida solo si no hay reserva en MesaChef (con o sin número de mesa)
    const meal = async (payload, { mesas = [], voucher = null, fail = false } = {}) => {
        const w = makeWindow(makeDb({ spa_vouchers: voucher ? { B1: voucher } : {} }));
        const avisos = [];
        w.parent = w;
        w.spaAviso = m => avisos.push(m);
        w.getMesachefFirestore = () => ({});
        w.findMesachefReservations = async codes => Object.assign(mesas.filter(m => codes.length ? codes.includes(m.campoBono) : m.porNombre), { incomplete: fail });
        await w.remindMissingMeal('r1', { nombre: 'Ana', fecha: '2099-01-13', hora: '17:00', pax: 2, servicio: 'SPA y Sabores', origen: 'particular', ...payload });
        return avisos;
    };
    const conBono = { origen: 'bono', bono: 'B1', servicio: 'Circuito spa - 60′' };
    const sabores = used => ({ producto: 'SPA y Sabores', items_desglosados: [{ name: 'Circuito spa', sessions: 1, used: 1 }, { name: 'Menú en Restaurante', sessions: 1, used }] });
    await test('comida: avisa si un SPA y Sabores no la tiene reservada', async () => {
        const a = await meal({});
        assert.equal(a.length, 1);
        assert.match(a[0], /Falta reservar la comida: Ana, 13\/01\/2099, 2 personas/);
        assert.match((await meal(conBono, { voucher: sabores(0) }))[0], /Falta reservar la comida del bono B1: Ana/);
        assert.match((await meal(conBono, { voucher: { producto: 'SPA Y SABORES(2)' } }))[0], /Falta apuntar en MesaChef la comida del bono B1: Ana/);
        assert.equal((await meal({}, { mesas: [{ porNombre: true, estado: 'anulada', fecha: '2099-01-13' }] })).length, 1);
        assert.equal((await meal(conBono, { voucher: sabores(0), mesas: [{ campoBono: 'B1', estado: 'confirmada', fecha: '2020-01-01' }] })).length, 1);
    });
    await test('comida: no molesta si ya está reservada, gastada, pasada, anulada o no incluida', async () => {
        const ok = { estado: 'confirmada', fecha: '2099-01-13', mesa: '' };
        assert.deepEqual(await meal({}, { mesas: [{ ...ok, porNombre: true }] }), []);
        assert.deepEqual(await meal(conBono, { voucher: sabores(0), mesas: [{ ...ok, campoBono: 'B1' }] }), []);
        assert.deepEqual(await meal(conBono, { voucher: sabores(0), mesas: [{ ...ok, porNombre: true }, { ...ok, campoBono: 'B1', estado: 'anulada' }] }), []);
        assert.deepEqual(await meal(conBono, { voucher: sabores(1) }), []);
        assert.deepEqual(await meal({ fecha: '2020-01-01' }), []);
        assert.deepEqual(await meal({ status: 'anulada' }), []);
        assert.deepEqual(await meal({ servicio: 'Circuito Spa' }), []);
        assert.deepEqual(await meal(conBono, { voucher: { producto: 'Circuito spa' } }), []);
    });
    await test('comida: si MesaChef no responde, pide comprobarla', async () =>
        assert.match((await meal({}, { fail: true }))[0], /MesaChef no responde\. Comprueba si tiene reservada la comida/));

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
