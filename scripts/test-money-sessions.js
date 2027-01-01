// Dinero y sesiones: monedero, consumos simultáneos, borrados y reactivaciones.
// Ejecuta el código real contra una base de datos en memoria que detecta conflictos (no usa Firebase).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const copy = x => JSON.parse(JSON.stringify(x));
const tick = () => new Promise(r => setTimeout(r, 1));

function makeDb(store, opts = {}) {
    const version = {};
    let auto = 0;
    const key = (c, id) => `${c}/${id}`;
    const write = (c, id, v) => { (store[c] ??= {})[id] = copy(v); version[key(c, id)] = (version[key(c, id)] || 0) + 1; };
    const ref = (c, id) => ({
        c, id,
        get: async () => { await tick(); const d = store[c]?.[id]; const data = d && copy(d); return { id, ref: ref(c, id), exists: !!d, data: () => data }; },
        update: async v => { await tick(); if (!store[c]?.[id]) throw new Error('not-found'); write(c, id, { ...store[c][id], ...v }); },
        set: async (v, o) => write(c, id, o?.merge ? { ...store[c]?.[id], ...v } : v),
        delete: async () => { delete store[c]?.[id]; version[key(c, id)] = (version[key(c, id)] || 0) + 1; }
    });
    const query = (c, tests = []) => ({
        where: (f, _o, v) => query(c, [...tests, d => d[f] === v]),
        limit: () => query(c, tests),
        get: async () => {
            const docs = [];
            for (const id of Object.keys(store[c] || {})) if (tests.every(t => t(store[c][id]))) docs.push(await ref(c, id).get());
            return { docs, empty: !docs.length, metadata: { fromCache: false }, forEach: f => docs.forEach(f) };
        }
    });
    return {
        collection: c => ({ doc: (id = `auto${++auto}`) => ref(c, id), ...query(c) }),
        batch: () => {
            const ops = [];
            return {
                set: (r, v, o) => ops.push(() => r.set(v, o)), update: (r, v) => ops.push(() => r.update(v)),
                delete: r => ops.push(() => r.delete()),
                commit: async () => { if (opts.failBatch) throw new Error('unavailable'); for (const op of ops) await op(); }
            };
        },
        runTransaction: async fn => {
            for (let attempt = 0; attempt < 10; attempt++) {
                if (opts.offline) throw new Error('client is offline');
                const seen = {}, ops = [];
                const out = await fn({
                    get: async r => { seen[key(r.c, r.id)] = version[key(r.c, r.id)] || 0; return r.get(); },
                    update: (r, v) => ops.push(() => write(r.c, r.id, { ...store[r.c][r.id], ...v })),
                    set: (r, v) => ops.push(() => write(r.c, r.id, v)),
                    delete: r => ops.push(() => { delete store[r.c][r.id]; version[key(r.c, r.id)] = (version[key(r.c, r.id)] || 0) + 1; })
                });
                if (Object.keys(seen).some(k => (version[k] || 0) !== seen[k])) continue;
                ops.forEach(op => op());
                return out;
            }
            throw new Error('aborted');
        }
    };
}

function setup(store, opts) {
    const db = makeDb(store, opts);
    const el = () => ({ style: {}, dataset: {}, classList: { add() {}, remove() {} }, appendChild() {}, addEventListener() {} });
    const w = {
        db, setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {}, URLSearchParams, crypto: globalThis.crypto, avisos: [],
        console: { log() {}, warn() {}, error() {}, info() {} }, navigator: { onLine: true },
        location: { search: '', href: '', pathname: '' }, addEventListener() {},
        localStorage: { getItem: () => null, setItem() {} }, sessionStorage: { getItem: () => null, setItem() {} },
        document: { addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: el, head: el(), body: el(), documentElement: el() }
    };
    w.window = w;
    vm.createContext(w);
    for (const f of ['js/app-core.js', 'js/bono-sessions-helper.js', 'js/voucher-safe.js', 'js/monedero-helper.js']) vm.runInContext(read(f), w, { filename: f });
    w.spaAviso = m => w.avisos.push(m);
    w.cancelReservationInMesachef = undefined;
    return { w, db, V: w.VoucherSafe, store };
}
const monedero = (saldo = 200) => ({ bono: 'M1', tipo_bono: 'monedero', saldo_total: saldo, saldo_disponible: saldo, saldo_consumido: 0, estado: 'pending' });
const sesiones = (used = 0, total = 10, extra = {}) => ({ bono: 'B1', sesiones_totales: total, sesiones_usadas: used, estado: used ? 'partially' : 'pending', ...extra });
const C1 = 'reservas_cabina1';
const res = (o = {}) => ({ origen: 'bono', bono: 'B1', servicio: 'Masaje', sesiones_consumidas: 1, status: 'confirmada', ...o });
const PACK = [
    { name: 'Masaje', space: 'suite', collection: 'reservas_suite', hora: '10:00' },
    { name: 'Circuito', space: 'spa', collection: 'reservas_spa', hora: '11:00' }
];
const allDocs = s => Object.entries(s.store).filter(([c]) => c.startsWith('reservas_')).flatMap(([c, d]) => Object.entries(d).map(([id, v]) => ({ ...v, id, _collection: c })));

const tests = {
    'dos puestos consumen sesión a la vez: cuentan las dos': async () => {
        const s = setup({ spa_vouchers: { B1: sesiones(3) } });
        await Promise.all([s.w.consumeVoucherSessions('B1', 1, 'x'), s.w.consumeVoucherSessions('B1', 1, 'x')]);
        assert.equal(s.store.spa_vouchers.B1.sesiones_usadas, 5);
    },
    'consumo y devolución a la vez quedan en tablas': async () => {
        const s = setup({ spa_vouchers: { B1: sesiones(3) } });
        await Promise.all([s.w.consumeVoucherSessions('B1', 1, 'x'), s.w.refundVoucherSessionsOnCancel('B1', 1, 'x')]);
        assert.equal(s.store.spa_vouchers.B1.sesiones_usadas, 3);
    },
    'dos cobros a la vez no gastan más saldo del que hay': async () => {
        const s = setup({ spa_vouchers: { M1: monedero(100) } });
        const pay = id => s.w.MonederoHelper.applyMonederoDeduction({ db: s.db, bonoId: 'M1', serviceTotal: 80, serviceName: 'x', reservationId: id });
        const [a, b] = await Promise.all([pay('a'), pay('b')]);
        assert.equal(a.monederoDescontado + b.monederoDescontado, 100);
        assert.equal(s.store.spa_vouchers.M1.saldo_disponible, 0);
        assert.equal(s.store.spa_vouchers.M1.movimientos_monedero.length, 2);
    },
    'devolver 0 sesiones no devuelve ninguna': async () => {
        const s = setup({ spa_vouchers: { B1: sesiones(3) } });
        await s.w.refundVoucherSessionsOnCancel('B1', 0);
        assert.equal(s.store.spa_vouchers.B1.sesiones_usadas, 3);
    },
    'devolver una sesión no revive un bono caducado': async () => {
        const s = setup({ spa_vouchers: { B1: sesiones(3, 10, { estado: 'expired' }) } });
        await s.w.refundVoucherSessionsOnCancel('B1', 1);
        assert.equal(s.store.spa_vouchers.B1.estado, 'expired');
    },
    'bono con desglose: suma y resta en el servicio correcto': async () => {
        const items = [{ name: 'Facial', sessions: 2, used: 1 }, { name: 'Masaje', sessions: 2, used: 0 }];
        const s = setup({ spa_vouchers: { B1: sesiones(1, 4, { items_desglosados: items }) } });
        await s.w.consumeVoucherSessions('B1', 1, 'Masaje');
        assert.deepEqual(s.store.spa_vouchers.B1.items_desglosados.map(i => i.used), [1, 1]);
        await s.w.refundVoucherSessionsOnCancel('B1', 1, 'Masaje');
        assert.deepEqual(s.store.spa_vouchers.B1.items_desglosados.map(i => i.used), [1, 0]);
    },
    'sin conexión se avisa de que la sesión no se ha descontado': async () => {
        const s = setup({ spa_vouchers: { B1: sesiones(3) } }, { offline: true });
        assert.equal(await s.w.consumeVoucherSessions('B1', 1, 'x'), false);
        assert.equal(s.w.avisos.length, 1);
    },
    'sin conexión el cobro con monedero falla y no se guarda la reserva': async () => {
        const s = setup({ spa_vouchers: { M1: monedero() } }, { offline: true });
        await assert.rejects(s.V.settleMonedero({ db: s.db, prev: null, next: res({ bono: 'M1', precio_total: 80 }), id: 'r' }));
    },
    'quitar el monedero al editar devuelve el importe y deja la reserva pendiente': async () => {
        const s = setup({ spa_vouchers: { M1: { ...monedero(), saldo_disponible: 120, saldo_consumido: 80 } } });
        const f = await s.V.settleMonedero({ db: s.db, prev: res({ id: 'r', bono: 'M1', monedero_descontado: 80 }), next: { origen: 'particular', precio_total: 80 }, id: 'r' });
        assert.equal(s.store.spa_vouchers.M1.saldo_disponible, 200);
        assert.equal(f.monedero_descontado, 0); assert.equal(f.importe_pendiente, 80); assert.equal(f.estado_pago, 'pendiente');
    },
    'guardar sin cambios no cobra otra vez ni añade movimientos': async () => {
        const s = setup({ spa_vouchers: { M1: { ...monedero(), saldo_disponible: 120, saldo_consumido: 80 } } });
        const r = res({ id: 'r', bono: 'M1', monedero_descontado: 80, precio_total: 80 });
        const f = await s.V.settleMonedero({ db: s.db, prev: r, next: r, id: 'r' });
        assert.equal(f.monedero_descontado, 80);
        assert.equal(s.store.spa_vouchers.M1.saldo_disponible, 120);
        assert.equal(s.store.spa_vouchers.M1.movimientos_monedero, undefined);
    },
    'cambiar el precio solo mueve la diferencia': async () => {
        const s = setup({ spa_vouchers: { M1: { ...monedero(), saldo_disponible: 120, saldo_consumido: 80 } } });
        const r = res({ id: 'r', bono: 'M1', monedero_descontado: 80, precio_total: 80 });
        await s.V.settleMonedero({ db: s.db, prev: r, next: { ...r, precio_total: 100 }, id: 'r' });
        assert.equal(s.store.spa_vouchers.M1.saldo_disponible, 100);
        assert.equal(s.store.spa_vouchers.M1.movimientos_monedero[0].importe_descontado, 20);
    },
    'editar una reserva anulada no mueve dinero': async () => {
        const s = setup({ spa_vouchers: { M1: monedero() } });
        const r = res({ id: 'r', bono: 'M1', monedero_descontado: 80, precio_total: 80, status: 'anulada' });
        assert.equal(await s.V.settleMonedero({ db: s.db, prev: r, next: r, id: 'r' }), null);
        await s.V.settleSessions({ prev: { ...r, bono: 'B1' }, next: { ...r, bono: 'B1' }, newCount: 1 });
        assert.equal(s.store.spa_vouchers.M1.saldo_disponible, 200);
    },
    'dos puestos anulan a la vez: se devuelve una sola vez': async () => {
        const s = setup({ spa_vouchers: { B1: sesiones(3) }, [C1]: { r: res() } });
        await Promise.all([1, 2].map(async () => {
            const c = await s.V.claimStatus(s.db, C1, 'r', 'anulada');
            if (c.changed) await s.V.release(c.data);
        }));
        assert.equal(s.store.spa_vouchers.B1.sesiones_usadas, 2);
    },
    'borrar una cita devuelve la sesión y borrar una anulada no': async () => {
        const s = setup({ spa_vouchers: { B1: sesiones(3) }, [C1]: { a: res(), b: res({ status: 'anulada' }) } });
        await s.V.deleteReservation(s.db, C1, 'a');
        await s.V.deleteReservation(s.db, C1, 'b');
        assert.equal(s.store.spa_vouchers.B1.sesiones_usadas, 2);
        assert.deepEqual(Object.keys(s.store[C1]), []);
    },
    'borrar una cita pagada con monedero devuelve el saldo': async () => {
        const s = setup({ spa_vouchers: { M1: { ...monedero(), saldo_disponible: 120, saldo_consumido: 80 } }, [C1]: { r: res({ bono: 'M1', monedero_descontado: 80 }) } });
        await s.V.deleteReservation(s.db, C1, 'r');
        assert.equal(s.store.spa_vouchers.M1.saldo_disponible, 200);
    },
    'borrar una cita antigua de Visión General no regala una sesión': async () => {
        const s = setup({ spa_vouchers: { B1: sesiones(3) }, [C1]: { r: { origen: 'bono', bono: 'B1', created_from: 'vision_general', status: 'confirmada' } } });
        await s.V.deleteReservation(s.db, C1, 'r');
        assert.equal(s.store.spa_vouchers.B1.sesiones_usadas, 3);
    },
    'anular y reactivar con monedero vuelve a cobrar': async () => {
        const s = setup({ spa_vouchers: { M1: { ...monedero(), saldo_disponible: 120, saldo_consumido: 80 } }, [C1]: { r: res({ bono: 'M1', monedero_descontado: 80, precio_total: 80 }) } });
        const c = await s.V.claimStatus(s.db, C1, 'r', 'anulada');
        await s.V.release(c.data);
        assert.equal(s.store.spa_vouchers.M1.saldo_disponible, 200);
        await Promise.all([s.V.reactivateReservation(s.db, C1, 'r'), s.V.reactivateReservation(s.db, C1, 'r')]);
        assert.equal(s.store.spa_vouchers.M1.saldo_disponible, 120);
        assert.equal(s.store[C1].r.status, 'confirmada');
    },
    'si no se puede cobrar al reactivar, sigue anulada': async () => {
        const s = setup({ spa_vouchers: {}, [C1]: { r: res({ status: 'anulada' }) } });
        await assert.rejects(s.V.reactivateReservation(s.db, C1, 'r'));
        assert.equal(s.store[C1].r.status, 'anulada');
    },
    'pack con monedero: se cobra, y al anularlo entero se devuelve una vez': async () => {
        const s = setup({ spa_vouchers: { M1: monedero() } });
        const parent = res({ bono: 'M1', servicio: 'Pack', precio_total: 80, nombre: 'A' });
        Object.assign(parent, await s.V.settleMonedero({ db: s.db, prev: null, next: parent }));
        const pack = await s.w.createPackReservations(parent, PACK);
        assert.equal(s.store.spa_vouchers.M1.saldo_disponible, 120);
        const child = allDocs(s).find(d => d.servicio === 'Circuito');
        const c = await s.V.claimStatus(s.db, child._collection, child.id, 'anulada');
        const { docs } = await s.w.cancelPackReservation(pack.parentId, child.id);
        await s.V.releasePack([...docs, c.data]);
        await s.V.releasePack((await s.w.cancelPackReservation(pack.parentId, child.id)).docs);
        assert.equal(s.store.spa_vouchers.M1.saldo_disponible, 200);
        assert.ok(allDocs(s).every(d => d.status === 'anulada'));
    },
    'pack con sesiones: anular uno devuelve 1; anular el resto, lo que falta': async () => {
        const s = setup({ spa_vouchers: { B1: sesiones(0) } });
        const pack = await s.w.createPackReservations(res({ servicio: 'Pack' }), PACK);
        await s.w.updateVoucherSessionsForPack('B1', PACK);
        assert.equal(s.store.spa_vouchers.B1.sesiones_usadas, 2);
        const [one, two] = allDocs(s);
        await s.V.release((await s.V.claimStatus(s.db, one._collection, one.id, 'anulada')).data);
        assert.equal(s.store.spa_vouchers.B1.sesiones_usadas, 1);
        const c = await s.V.claimStatus(s.db, two._collection, two.id, 'anulada');
        await s.V.releasePack([...(await s.w.cancelPackReservation(pack.parentId, two.id)).docs, c.data]);
        assert.equal(s.store.spa_vouchers.B1.sesiones_usadas, 0);
    },
    'pack: quitar un servicio al editar devuelve 1 y añadirlo la gasta': async () => {
        const s = setup({ spa_vouchers: { B1: sesiones(0) } });
        const payload = res({ servicio: 'Pack', nombre: 'A', fecha: '2030-01-01', collection: 'reservas_suite', sala: 'suite' });
        await s.w.createPackReservations(payload, PACK);
        await s.w.updateVoucherSessionsForPack('B1', PACK);
        const edit = async active => {
            const docs = allDocs(s).filter(d => d.status !== 'anulada');
            const existingRes = docs.find(d => d.servicio === 'Masaje');
            const items = PACK.map((p, index) => ({ ...p, index, active: index === 0 || active, existingDocId: docs.find(d => d.servicio === p.name)?.id }));
            const siblings = await s.w.loadPackSiblingsForEdit(existingRes);
            await s.w.syncPackReservationsOnEdit(existingRes.id, existingRes, { ...payload }, items, existingRes._collection);
            await s.V.settlePackSessions({ existingRes, siblings, payload, activeItems: items.filter(i => i.active) });
        };
        await edit(true); assert.equal(s.store.spa_vouchers.B1.sesiones_usadas, 2, 'sin cambios');
        await edit(false); assert.equal(s.store.spa_vouchers.B1.sesiones_usadas, 1, 'quitar');
        await edit(true); assert.equal(s.store.spa_vouchers.B1.sesiones_usadas, 2, 'añadir');
    },
    'pack con monedero: editar otro servicio no cobra dos veces': async () => {
        const s = setup({ spa_vouchers: { M1: monedero() } });
        const payload = res({ bono: 'M1', servicio: 'Pack', precio_total: 80, nombre: 'A', fecha: '2030-01-01', collection: 'reservas_spa', sala: 'spa' });
        await s.w.createPackReservations({ ...payload, ...await s.V.settleMonedero({ db: s.db, prev: null, next: payload }) }, PACK);
        const docs = allDocs(s), existingRes = docs.find(d => d.servicio === 'Circuito');
        const next = { ...payload };
        Object.assign(next, await s.V.settlePackMonedero({ db: s.db, existingRes, siblings: docs, payload: next, id: existingRes.id }));
        await s.w.syncPackReservationsOnEdit(existingRes.id, existingRes, next, PACK.map((p, index) => ({ ...p, index, active: true, existingDocId: docs.find(d => d.servicio === p.name).id })), 'reservas_spa');
        assert.equal(s.store.spa_vouchers.M1.saldo_disponible, 120);
        assert.equal(allDocs(s).reduce((t, d) => t + (d.monedero_descontado || 0), 0), 80);
    },
    'cambiar de bono devuelve al antiguo y cobra al nuevo': async () => {
        const s = setup({ spa_vouchers: { B1: sesiones(3), B2: sesiones(0) } });
        await s.V.settleSessions({ prev: res({ id: 'r' }), next: res({ bono: 'B2' }), newCount: 1 });
        assert.equal(s.store.spa_vouchers.B1.sesiones_usadas, 2);
        assert.equal(s.store.spa_vouchers.B2.sesiones_usadas, 1);
    },
    'pack con monedero anulado servicio a servicio: devuelve al anular el último y solo una vez': async () => {
        const pack = o => res({ bono: 'M1', is_pack_element: true, parent_id: 'P', ...o });
        const make = () => setup({
            spa_vouchers: { M1: { ...monedero(100), saldo_disponible: 50, saldo_consumido: 50, estado: 'partially' } },
            reservas_suite: { a: pack({ servicio: 'Masaje', precio_total: 50, monedero_descontado: 50 }) },
            reservas_spa: { b: pack({ servicio: 'Circuito', precio_total: 0, sesiones_consumidas: 0 }) }
        });
        const cancel = async (s, c, id) => { const r = await s.V.claimStatus(s.db, c, id, 'anulada'); if (r.changed) await s.V.release(r.data); };
        const saldo = s => s.store.spa_vouchers.M1.saldo_disponible;
        for (const order of [[['reservas_suite', 'a'], ['reservas_spa', 'b']], [['reservas_spa', 'b'], ['reservas_suite', 'a']]]) {
            const s = make();
            await cancel(s, ...order[0]);
            assert.equal(saldo(s), 50);
            assert.match(s.w.avisos[0], /solo este servicio/);
            await cancel(s, ...order[1]);
            assert.equal(saldo(s), 100);
            await assert.rejects(s.V.reactivateReservation(s.db, 'reservas_spa', 'b'), /Reactiva primero «Masaje»/);
            assert.equal(s.store.reservas_spa.b.status, 'anulada');
            await s.V.reactivateReservation(s.db, 'reservas_suite', 'a');
            await s.V.reactivateReservation(s.db, 'reservas_spa', 'b');
            assert.equal(saldo(s), 50);
        }
        const s = make();
        await Promise.all([cancel(s, 'reservas_suite', 'a'), cancel(s, 'reservas_spa', 'b')]);
        assert.equal(saldo(s), 100);
    },
    'pack con sesiones anulado servicio a servicio devuelve una sesión cada vez': async () => {
        const pack = res({ is_pack_element: true, parent_id: 'P' });
        const s = setup({ spa_vouchers: { B1: sesiones(2) }, reservas_suite: { a: pack }, reservas_spa: { b: { ...pack, sesiones_consumidas: 0 } } });
        for (const [c, id, left] of [['reservas_suite', 'a', 1], ['reservas_spa', 'b', 0]]) {
            await s.V.release((await s.V.claimStatus(s.db, c, id, 'anulada')).data);
            assert.equal(s.store.spa_vouchers.B1.sesiones_usadas, left);
        }
    },
    'un bono que sigue gastado del todo tras devolver figura agotado': async () => {
        const { V } = setup({});
        assert.equal(V.computeRefund({ sesiones_usadas: 4, sesiones_totales: 2, estado: 'completed' }, 2).updates.estado, 'completed');
        assert.equal(V.computeRefund({ sesiones_usadas: 2, sesiones_totales: 2, estado: 'completed' }, 1).updates.estado, 'partially');
    },
    'las pantallas preguntan si al reactivar faltan sesiones y no cuentan las de una anulada': async () => {
        for (const f of ['reservas.html', 'reservas-salas.html', 'reservas-spa.html']) {
            assert.match(read(f), /needed > 0 && used \+ needed > total/, f);
            assert.match(read(f), /VoucherSafe\.isActive\(currentRes\) && String\(currentRes\.bono/, f);
        }
    },
    'Lola y las pantallas se cargan donde hace falta': async () => {
        for (const f of ['reservas.html', 'reservas-salas.html', 'reservas-spa.html', 'vision-general.html', 'disponibilidad-terapeutas.html', 'bonos.html']) {
            assert.match(read(f), /js\/voucher-safe\.js/, f);
            assert.match(read(f), /js\/asistente\.js/, f);
        }
        assert.ok(!/\bdb\b|firebase|firestore|fetch\(/.test(read('js/asistente.js').replace(/failed to fetch/g, '')), 'la ayuda no usa la base de datos');
    }
};

(async () => {
    let failed = 0;
    for (const [name, fn] of Object.entries(tests)) {
        try { await fn(); console.log(`✓ ${name}`); } catch (e) { failed++; console.log(`✗ ${name}\n    ${e.message.split('\n').slice(0, 6).join(' ')}`); }
    }
    console.log(`\n${Object.keys(tests).length - failed} de ${Object.keys(tests).length} correctas`);
    process.exitCode = failed ? 1 : 0;
})();
