/**
 * Cumbria Bienestar · Reservas sin dobles ni guardados a medias
 * - dayBookings: lee del servidor las reservas de una sala y un día. Sin conexión da error, no una agenda vacía.
 * - create: guarda una reserva nueva y vuelve a mirar la sala. Si otro puesto la ocupó a la vez, retira la que
 *   se acaba de crear y avisa. Usa transacciones: sin conexión fallan, no quedan en espera para guardarse después.
 * - packSpace: sala que corresponde a cada servicio de un pack.
 */
(function (root) {
    'use strict';

    const OFF_STATES = ['anulada', 'cancelled', 'cancelada'];
    const PRIVATE_ROOMS = ['reservas_cabina1', 'reservas_cabina2', 'reservas_cabina3', 'reservas_suite', 'reservas_panacea', 'reservas_vip'];
    const toMin = t => {
        const [h, m] = String(t || '').split(':').map(Number);
        return isNaN(h) ? null : h * 60 + (m || 0);
    };
    const fail = (code, message, extra) => Object.assign(new Error(message), { code }, extra);
    const offline = () => fail('offline', 'No hay conexión con la base de datos. Comprueba internet y vuelve a guardar: los datos siguen en la ficha.');
    const isOffline = err => Boolean(err) && (['offline', 'unavailable', 'deadline-exceeded'].includes(err.code) || /offline|network/i.test(err.message || ''));

    async function dayBookings(db, coll, date) {
        try {
            const snap = await db.collection(coll).where('fecha', '==', date).get({ source: 'server' });
            return snap.docs.map(doc => ({ ...doc.data(), id: doc.id, _collection: coll }));
        } catch (err) {
            throw isOffline(err) ? offline() : err;
        }
    }

    /** Primera reserva activa que pisa ese horario (limpieza incluida), o null. exclude = id o lista de ids propios. */
    function overlap(bookings, { hora, duracion, exclude, cleaning = 0 }) {
        const own = [].concat(exclude || []);
        const start = toMin(hora);
        if (start === null) return null;
        const end = start + (parseInt(duracion) || 60) + cleaning;
        return bookings.find(b => {
            if (own.includes(b.id) || OFF_STATES.includes(String(b.status || '').toLowerCase())) return false;
            const from = toMin(b.hora);
            return from !== null && start < from + (parseInt(b.duracion) || 60) + (b.isBlock ? 0 : cleaning) && end > from;
        }) || null;
    }

    async function write(db, fn) {
        try {
            return await db.runTransaction(fn);
        } catch (err) {
            throw isOffline(err) ? offline() : err;
        }
    }

    /** Vuelve a mirar la sala con la reserva ya guardada. Nunca lanza error: la reserva existe. */
    async function clashAfterSave(db, coll, date, id, findConflict) {
        try {
            return findConflict(await dayBookings(db, coll, date), id) || null;
        } catch (err) {
            console.warn('[RESERVA] Guardada; no se pudo repetir la comprobación de sala:', err);
            return null;
        }
    }

    /** findConflict(reservasDelDia, idPropio) devuelve la reserva que choca. Sin ella (reserva forzada) no se comprueba. */
    async function create(db, coll, payload, findConflict) {
        const ref = db.collection(coll).doc();
        try {
            await write(db, async tx => { await tx.get(ref); tx.set(ref, payload); });
        } catch (err) {
            // Un corte justo al confirmar no dice si llegó a guardarse: se mira antes de dar el aviso
            let saved = false;
            try { saved = (await ref.get({ source: 'server' })).exists; } catch (e) { /* sigue sin conexión */ }
            if (!saved) throw err;
        }
        if (!findConflict) return ref;

        const conflict = await clashAfterSave(db, coll, payload.fecha, ref.id, findConflict);
        if (conflict) {
            try {
                await write(db, async tx => { await tx.get(ref); tx.delete(ref); });
            } catch (err) {
                if (typeof root.spaAviso === 'function') root.spaAviso(`La reserva se ha guardado, pero coincide con la de ${conflict.nombre || 'otro cliente'} (${conflict.hora}). Cambia una de las dos.`, 'warning');
                return ref;
            }
            throw fail('room-taken', `Otro puesto acaba de ocupar ese hueco: ${conflict.nombre || 'otro cliente'} (${conflict.hora}). Tu reserva no se ha guardado.`, { conflict });
        }
        return ref;
    }

    async function update(db, coll, id, payload) {
        const ref = db.collection(coll).doc(id);
        await write(db, async tx => {
            const snap = await tx.get(ref);
            if (!snap.exists) throw fail('not-found', 'La reserva ya no existe o ha cambiado de sala. Vuelve a abrirla.');
            tx.update(ref, payload);
        });
    }

    /** Servicios de un pack que hay que comprobar: todos si es nuevo; al editarlo, los que cambian de día, hora o sala. */
    function phasesToCheck(items, siblings) {
        return (items || []).filter(it => {
            if (it.active === false || !PRIVATE_ROOMS.includes(it.collection)) return false;
            const old = (siblings || []).find(s => s.id === it.existingDocId);
            return !old || old.status === 'anulada' || old.fecha !== it.fecha || toMin(old.hora) !== toMin(it.hora) || old._collection !== it.collection;
        });
    }

    async function packConflict(db, phases, { fecha, hora, cleaning, exclude }) {
        for (const it of phases) {
            const bookings = await dayBookings(db, it.collection, it.fecha || fecha);
            const conflict = overlap(bookings, { hora: it.hora || hora, duracion: it.duracion, exclude, cleaning });
            if (conflict) return conflict;
        }
        return null;
    }

    /** Un pack nuevo se guarda entero: si otro puesto ocupó a la vez una de sus salas, se retira entero. */
    async function checkNewPack(db, result, items, options) {
        let conflict = null;
        try {
            conflict = await packConflict(db, phasesToCheck(items), { ...options, exclude: result.childIds });
        } catch (err) {
            console.warn('[PACK] Guardado; no se pudo repetir la comprobación de salas:', err);
        }
        if (!conflict) return;
        const batch = db.batch();
        items.forEach((it, n) => batch.delete(db.collection(it.collection).doc(result.childIds[n])));
        batch.delete(db.collection('spa_reservas_packs').doc(result.parentId));
        await batch.commit();
        throw fail('room-taken', `Otro puesto acaba de ocupar un hueco del pack: ${conflict.nombre || 'otro cliente'} (${conflict.hora}). El pack no se ha guardado.`, { conflict });
    }

    /** "Cabina" a secas es cualquiera de las tres: se usa la que está abierta. */
    function packSpace(space, activeRoom) {
        const code = String(space || '').toLowerCase().trim();
        if (code !== 'cabina' && code !== 'cabinas') return code;
        const active = String(activeRoom || '').toLowerCase().trim();
        return /^cabina[123]$/.test(active) ? active : 'cabina1';
    }

    /** Aviso cuando la agenda que se pinta no viene del servidor. */
    let warned = false;
    function warnIfOffline(...snaps) {
        const stale = snaps.some(s => s && s.metadata && s.metadata.fromCache);
        if (stale && !warned && typeof root.spaAviso === 'function') {
            root.spaAviso('No hay conexión: la agenda puede salir vacía o incompleta. No des por libre ninguna hora hasta que vuelva internet.', 'warning');
        }
        warned = stale;
        return stale;
    }

    const api = { PRIVATE_ROOMS, dayBookings, overlap, create, update, clashAfterSave, phasesToCheck, packConflict, checkNewPack, packSpace, warnIfOffline, isOffline };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    root.BookingSafe = api;
})(typeof window !== 'undefined' ? window : globalThis);
