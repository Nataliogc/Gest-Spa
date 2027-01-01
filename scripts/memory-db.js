// Base de datos en memoria para las pruebas: imita Firestore y detecta conflictos entre puestos (no usa Firebase).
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
        get: async o => {
            if (opts.offline && o?.source === 'server') throw Object.assign(new Error('client is offline'), { code: 'unavailable' });
            await tick();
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

module.exports = { makeDb };
