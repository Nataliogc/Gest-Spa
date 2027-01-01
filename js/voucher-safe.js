/**
 * Cumbria Bienestar · Sesiones y saldo de los bonos
 * Todo cambio de sesiones o saldo se hace en una transacción: se lee el bono y se escribe en la misma
 * operación, de modo que dos puestos a la vez no se pisan. Coste: una lectura y una escritura.
 */
(function (root) {
    'use strict';

    const OFF_STATES = ['anulada', 'anulado', 'cancelled', 'cancelada', 'cancelado'];
    const isActive = r => Boolean(r) && !OFF_STATES.includes(String(r.status || '').toLowerCase().trim());
    const isMonedero = v => Boolean(v && (v.tipo_bono === 'monedero' || v.es_monedero === true));
    const voucherOf = r => (r && r.origen === 'bono') ? String(r.bono || '').trim() : '';
    const toNumber = v => parseFloat(v) || 0;
    const round = n => Math.round(n * 100) / 100;

    function notify(message, type = 'error') {
        if (typeof root.spaAviso === 'function') root.spaAviso(message, type);
        else if (typeof root.showToast === 'function') root.showToast(message, type);
    }

    /** compute(voucher) devuelve { updates, ...resultado } o null si no hay nada que cambiar. */
    async function updateVoucher(db, bonoId, compute) {
        const clean = String(bonoId || '').trim();
        if (!db || !clean) return null;
        const col = db.collection('spa_vouchers');
        const run = ref => db.runTransaction(async tx => {
            const snap = await tx.get(ref);
            if (!snap.exists) return undefined;
            const out = compute({ ...snap.data(), id: snap.id }) || null;
            if (out && out.updates) tx.update(ref, out.updates);
            return out;
        });
        let out = await run(col.doc(clean));
        if (out === undefined) out = await run(col.doc(clean + ' ')); // códigos antiguos con un espacio final
        for (const field of ['bono', 'localizador']) {
            if (out !== undefined) break;
            const found = await col.where(field, '==', clean).limit(1).get();
            if (!found.empty) out = await run(found.docs[0].ref);
        }
        if (out === undefined) throw Object.assign(new Error(`No se encuentra el bono ${clean}.`), { code: 'voucher-not-found' });
        return out;
    }

    const itemUsed = it => parseInt(it.used ?? it.usadas, 10) || 0;
    const itemTotal = it => parseInt(it.sessions ?? it.sesiones, 10) || 1;
    const itemName = it => String(it.name || it.nombre || '').toLowerCase().trim();
    const itemSpace = it => String((Array.isArray(it.space) ? it.space[0] : it.space) || '').toLowerCase().trim();
    const similar = (a, b) => Boolean(a && b) && (a === b || a.includes(b) || b.includes(a));
    const getItems = v => {
        const raw = Array.isArray(v.items_desglosados) ? v.items_desglosados : (Array.isArray(v.desglosados) ? v.desglosados : []);
        return raw.map(it => ({ ...it }));
    };
    const isComplement = it => root.BonoSessionsHelper
        ? root.BonoSessionsHelper.isComplementVoucherItem(it)
        : (it.tipo === 'complemento' || it.reservable === false);
    const addUse = (it, n) => { it.used = itemUsed(it) + n; it.usadas = it.used; };

    function computeConsume(v, count, serviceName) {
        if (isMonedero(v)) return { monedero: true };
        const used = (parseInt(v.sesiones_usadas, 10) || 0) + count;
        const total = parseInt(v.sesiones_totales || v.sesiones_total, 10) || 1;
        const updates = { sesiones_usadas: used, last_updated: new Date().toISOString() };
        const off = OFF_STATES.includes(String(v.estado || '').toLowerCase().trim());
        const items = getItems(v);
        if (items.length) {
            const wanted = String(serviceName || '').toLowerCase().trim();
            const match = items.find(it => itemUsed(it) < itemTotal(it) && similar(itemName(it), wanted))
                || items.find(it => similar(itemName(it), wanted));
            if (match) {
                addUse(match, count);
                updates.items_desglosados = items;
            }
            if (!off) updates.estado = items.every(it => itemUsed(it) >= itemTotal(it)) ? 'completed' : 'partially';
        } else if (!off) {
            updates.estado = used >= total ? 'completed' : 'partially';
        }
        return { updates, used, total };
    }

    function computeConsumePack(v, services) {
        if (isMonedero(v)) return { monedero: true };
        const used = (parseInt(v.sesiones_usadas, 10) || 0) + (services.length || 1);
        const total = parseInt(v.sesiones_totales || v.sesiones_total, 10) || 1;
        const updates = { sesiones_usadas: used, last_updated: new Date().toISOString() };
        const off = OFF_STATES.includes(String(v.estado || '').toLowerCase().trim());
        const items = getItems(v);
        if (items.length) {
            const free = it => {
                const sp = itemSpace(it);
                return itemUsed(it) < itemTotal(it) && !isComplement(it)
                    && !['complemento', 'extra', 'gimnasio', 'gym'].includes(sp) && !sp.includes('hotel') && !sp.includes('rest');
            };
            let matched = false;
            services.forEach(s => {
                const match = items.find(it => free(it) && similar(itemName(it), itemName(s)))
                    || items.find(it => free(it) && similar(itemSpace(it), itemSpace(s)))
                    || items.find(free);
                if (match) { addUse(match, 1); matched = true; }
            });
            if (matched) updates.items_desglosados = items;
            if (!off) {
                const main = items.filter(it => !isComplement(it));
                updates.estado = (main.length ? main : items).every(it => itemUsed(it) >= itemTotal(it)) ? 'completed' : 'partially';
            }
        } else if (!off) {
            updates.estado = used >= total ? 'completed' : 'partially';
        }
        return { updates, used, total };
    }

    function computeRefund(v, count, serviceName, isFullPackCancel) {
        if (isMonedero(v)) return { monedero: true };
        const used = Math.max(0, (parseInt(v.sesiones_usadas, 10) || 0) - count);
        const total = parseInt(v.sesiones_totales || v.sesiones_total, 10) || 1;
        const estado = String(v.estado || '').toLowerCase().trim();
        const updates = {
            sesiones_usadas: used,
            // Devolver una sesión no revive un bono caducado o anulado
            estado: ['expired', 'caducado', ...OFF_STATES].includes(estado) ? v.estado : (used === 0 ? 'pending' : (used >= total ? 'completed' : 'partially')),
            last_updated: new Date().toISOString(),
            manual_update: true
        };
        const items = getItems(v);
        if (items.length) {
            let left = count;
            const giveBack = it => {
                const dec = Math.min(itemUsed(it), left);
                if (dec > 0) { addUse(it, -dec); left -= dec; }
            };
            if (used === 0) {
                items.forEach(it => {
                    if (!(Array.isArray(it.validations) && it.validations.length)) { it.used = 0; it.usadas = 0; }
                });
            } else {
                const wanted = String(serviceName || '').toLowerCase().trim();
                if (!isFullPackCancel && wanted) items.filter(it => similar(itemName(it), wanted)).forEach(giveBack);
                items.forEach(giveBack);
            }
            updates.items_desglosados = items;
            // El total guardado puede ser menor que los servicios del bono: manda el desglose
            if (updates.estado === 'completed' && root.BonoSessionsHelper?.bookableTotal
                && root.BonoSessionsHelper.bookableTotal({ ...v, ...updates, estado: '' }) > used) updates.estado = 'partially';
        }
        return { updates, used };
    }

    /** Devuelve la sesión del servicio de restaurante al que corresponde esa cita de MesaChef. */
    function computeRestaurantRefund(v, externalId) {
        if (isMonedero(v)) return { monedero: true };
        const items = getItems(v);
        const isMine = val => Boolean(val) && val.external_id === externalId;
        const item = items.find(it => Array.isArray(it.validations) && it.validations.some(isMine))
            || items.find(it => it.lastReservationId === externalId);
        if (!item || itemUsed(item) <= 0) throw new Error('No se encuentra en el bono el servicio de esa cita.');
        addUse(item, -1);
        if (Array.isArray(item.validations)) item.validations = item.validations.filter(val => !isMine(val));
        if (item.lastReservationId === externalId) { delete item.lastReservationId; delete item.lastReservationDate; }
        item.isComplete = false;
        const used = Math.max(0, (parseInt(v.sesiones_usadas, 10) || 0) - 1);
        const estado = String(v.estado || '').toLowerCase().trim();
        return {
            used,
            updates: {
                items_desglosados: items,
                sesiones_usadas: used,
                estado: ['expired', 'caducado', ...OFF_STATES].includes(estado) ? v.estado : (used === 0 ? 'pending' : 'partially'),
                last_updated: new Date().toISOString(),
                manual_update: true
            }
        };
    }

    const countOf = n => Math.max(0, parseInt(n, 10) || 0);
    const consume = (bonoId, count, serviceName) => countOf(count)
        ? updateVoucher(root.db, bonoId, v => computeConsume(v, countOf(count), serviceName)) : null;
    const consumePack = (bonoId, services) => updateVoucher(root.db, bonoId, v => computeConsumePack(v, services || []));
    const refund = (bonoId, count, serviceName, full) => countOf(count)
        ? updateVoucher(root.db, bonoId, v => computeRefund(v, countOf(count), serviceName, full)) : null;

    /** Las pantallas llaman a estas: si falla, avisan en vez de callar. Devuelven true si se ha anotado. */
    async function reported(action, text) {
        try { await action(); return true; } catch (err) {
            console.error('[BONO]', err);
            notify(`${text} Comprueba la conexión y corrígelo desde la ficha del bono. (${err.message || err})`);
            return false;
        }
    }
    root.consumeVoucherSessions = (bonoId, count, serviceName) => reported(() => consume(bonoId, count, serviceName),
        `La reserva está guardada, pero no se ha podido descontar la sesión del bono ${bonoId}.`);
    root.updateVoucherSessionsForPack = (bonoId, services) => reported(() => consumePack(bonoId, services),
        `El pack está guardado, pero no se han podido descontar las sesiones del bono ${bonoId}.`);
    root.refundVoucherSessionsOnCancel = (bonoId, count, serviceName = null, full = false) => reported(() => refund(bonoId, count, serviceName, full),
        `No se ha podido devolver la sesión al bono ${bonoId}.`);

    /** El pack se creó de una vez y gastó una sesión por servicio (no es una reserva única dividida después). */
    const isPerServicePack = r => Boolean(r.is_pack_element && r.parent_id)
        && r.id !== r.parent_id && !String(r.id).startsWith(`${r.parent_id}_phase_`);

    /** Sesiones que esa reserva gastó de verdad. Puede ser 0. */
    function sessionsOf(r) {
        if (!voucherOf(r)) return 0;
        if (r.sesiones_bono !== undefined) return countOf(r.sesiones_bono);
        if (isPerServicePack(r)) return 1;
        // Visión General creaba reservas con bono sin descontar la sesión
        if (r.created_from === 'vision_general' && (r.sesiones_consumidas === undefined || r.sesiones_consumidas === null)) return 0;
        return root.BonoSessionsHelper
            ? root.BonoSessionsHelper.getReservationConsumedSessions(r, r.id)
            : countOf(r.sesiones_consumidas ?? 1);
    }

    /**
     * Cambia el estado de la reserva una sola vez: si dos puestos la anulan a la vez, solo uno recibe
     * changed = true y solo él devuelve el bono. data = reserva tal como estaba.
     */
    async function claimStatus(db, coll, id, status, extra = {}) {
        const ref = db.collection(coll).doc(id);
        return db.runTransaction(async tx => {
            const snap = await tx.get(ref);
            if (!snap.exists) return { found: false, changed: false, data: null };
            const data = { ...snap.data(), id, _collection: coll };
            const changed = status === 'anulada' ? isActive(data) : !isActive(data);
            if (changed) tx.update(ref, { status, ...extra });
            return { found: true, changed, data };
        });
    }

    const PACK_COLLECTIONS = ['reservas_spa', 'reservas_suite', 'reservas_panacea', 'reservas_vip', 'reservas_peluqueria',
        'reservas_cabinas', 'reservas_cabina1', 'reservas_cabina2', 'reservas_cabina3'];
    const isPackService = r => Boolean((r.is_pack_element || r.is_pack_child) && r.parent_id);

    /** Servicio que lleva el cobro del monedero de todo el pack, y si queda alguno activo. */
    async function packPayment(r) {
        const snaps = await Promise.all(PACK_COLLECTIONS.map(async c =>
            (await root.db.collection(c).where('parent_id', '==', r.parent_id).get()).docs.map(d => ({ ...d.data(), id: d.id, _collection: c }))));
        const docs = snaps.flat();
        return { payer: docs.find(d => voucherOf(d) && toNumber(d.monedero_descontado) > 0), active: docs.some(isActive) };
    }

    /** Devuelve al bono lo que gastó una reserva que se acaba de anular o borrar. */
    async function release(r) {
        const bono = voucherOf(r);
        if (!bono) return;
        if (isPackService(r)) {
            let payer = null;
            const ok = await reported(async () => {
                const pack = await packPayment(r);
                payer = pack.payer;
                if (!payer || payer.monedero_devuelto) return;
                // El monedero pagó el pack de una vez: se devuelve al anular el último servicio
                if (pack.active) {
                    notify(`Se ha anulado solo este servicio. Los ${toNumber(payer.monedero_descontado).toFixed(2)} € del monedero pagan el pack completo y siguen descontados. Para devolverlos, anula el pack entero.`, 'warning');
                } else {
                    await releasePack([payer]);
                }
            }, `No se ha podido comprobar si hay que devolver el pack al bono ${bono}.`);
            if (!ok || payer) return;
        }
        const amount = toNumber(r.monedero_descontado);
        if (amount > 0) {
            await reported(() => root.MonederoHelper.refundMonederoDeduction({
                db: root.db, bonoId: bono, amount, serviceName: r.servicio, reservationId: r.id
            }), `No se han podido devolver ${amount.toFixed(2)} € al monedero ${bono}.`);
        } else {
            await root.refundVoucherSessionsOnCancel(bono, sessionsOf(r), r.servicio, false);
        }
    }

    /** Pack completo: docs = servicios con su estado ANTERIOR a la anulación. */
    async function releasePack(docs) {
        const unique = [...new Map((docs || []).filter(Boolean).map(d => [d.id, d])).values()];
        const paid = unique.filter(d => voucherOf(d) && toNumber(d.monedero_descontado) > 0 && !d.monedero_devuelto);
        for (const d of paid) {
            await reported(async () => {
                const ref = root.db.collection(d._collection).doc(d.id);
                // Solo devuelve quien consigue marcarlo: dos puestos a la vez no lo devuelven dos veces
                const mine = await root.db.runTransaction(async tx => {
                    const snap = await tx.get(ref);
                    if (!snap.exists || snap.data().monedero_devuelto) return false;
                    tx.update(ref, { monedero_devuelto: true });
                    return true;
                });
                if (!mine) return;
                try {
                    await root.MonederoHelper.refundMonederoDeduction({
                        db: root.db, bonoId: voucherOf(d), amount: d.monedero_descontado, serviceName: d.parent_service || d.servicio, reservationId: d.id
                    });
                } catch (err) {
                    await ref.update({ monedero_devuelto: false });
                    throw err;
                }
            }, `No se han podido devolver ${toNumber(d.monedero_descontado).toFixed(2)} € al monedero ${voucherOf(d)}.`);
        }
        if (paid.length) return;
        const byVoucher = new Map();
        unique.filter(isActive).forEach(d => {
            if (voucherOf(d)) byVoucher.set(voucherOf(d), (byVoucher.get(voucherOf(d)) || 0) + sessionsOf(d));
        });
        for (const [bono, count] of byVoucher) await root.refundVoucherSessionsOnCancel(bono, count, null, true);
    }

    /** Vuelve a cobrar una reserva anulada que se reactiva. Devuelve los campos que hay que guardar en ella. */
    async function recharge(r) {
        const bono = voucherOf(r);
        if (!bono) return null;
        const isPack = Boolean(r.is_pack_element || r.is_pack_child);
        if (toNumber(r.monedero_descontado) > 0) {
            if (isPack && !r.monedero_devuelto) return null; // nunca se devolvió
            const fields = await settleMonedero({ db: root.db, prev: null, next: { ...r, status: 'confirmada' }, id: r.id, collection: r._collection });
            return fields && { ...fields, monedero_devuelto: false };
        }
        if (isPackService(r)) {
            const { payer } = await packPayment(r);
            if (payer && payer.monedero_devuelto) {
                throw new Error(`El importe de este pack ya se devolvió al monedero. Reactiva primero «${payer.servicio}», que es el servicio que lleva el cobro.`);
            }
            if (payer) return null; // el pack sigue pagado
        }
        await consume(bono, sessionsOf(r), r.servicio);
        return null;
    }

    async function reactivateReservation(db, coll, id) {
        const claim = await claimStatus(db, coll, id, 'confirmada', { updated_at: new Date().toISOString() });
        if (!claim.found) throw new Error('La reserva ya no existe o ha cambiado de sala. Vuelve a abrirla.');
        if (!claim.changed) return claim;
        const ref = db.collection(coll).doc(id);
        let fields = null;
        try {
            fields = await recharge(claim.data);
        } catch (err) {
            await ref.update({ status: claim.data.status }); // sin cobro no hay reactivación
            throw err;
        }
        if (fields) await ref.update(fields);
        return { ...claim, fields };
    }

    /**
     * Anula una cita de restaurante hecha con el bono y le devuelve su sesión. Si no se puede devolver, la cita
     * sigue en pie. El aviso a MesaChef lo hace quien llama.
     */
    async function cancelRestaurantBooking(db, id) {
        const ref = db.collection('reservas_restaurante').doc(id);
        const snap = await ref.get();
        const before = snap.exists ? snap.data() : null;
        if (!before || !voucherOf(before) || !before.external_id) throw new Error('Esta cita no se hizo desde el bono. Anúlala en MesaChef.');
        const claim = await claimStatus(db, 'reservas_restaurante', id, 'anulada', { cancelled_at: new Date().toISOString() });
        if (!claim.changed) return claim;
        try {
            await updateVoucher(db, voucherOf(claim.data), v => computeRestaurantRefund(v, claim.data.external_id));
        } catch (err) {
            await ref.update({ status: claim.data.status || 'confirmada' });
            throw err;
        }
        return claim;
    }

    /** Borrado definitivo: devuelve el bono solo si la reserva seguía activa. */
    async function deleteReservation(db, coll, id) {
        const ref = db.collection(coll).doc(id);
        const data = await db.runTransaction(async tx => {
            const snap = await tx.get(ref);
            if (!snap.exists) throw new Error('La reserva ya no existe o ha cambiado de sala. Actualiza la pantalla.');
            const r = { ...snap.data(), id, _collection: coll };
            if (r.is_pack_element && voucherOf(r) && toNumber(r.monedero_descontado) > 0 && !r.monedero_devuelto) {
                throw new Error('Este servicio lleva el cobro del monedero de todo el pack. Anúlalo desde Reservas para que se devuelva el importe.');
            }
            tx.delete(ref);
            return r;
        });
        if (isActive(data)) await release(data);
        return data;
    }

    /**
     * Ajusta el monedero al guardar una reserva (nueva o editada) y devuelve los campos de pago que debe
     * llevar, o null si no interviene ningún monedero. Si falla, lanza el error y no se debe guardar.
     */
    async function settleMonedero({ db, prev, next, id, collection, total }) {
        const M = root.MonederoHelper;
        if (!M || (next.status && !isActive(next))) return null;
        const prevBono = isActive(prev) ? voucherOf(prev) : '';
        const prevAmount = prevBono ? toNumber(prev.monedero_descontado) : 0;
        const nextBono = voucherOf(next);
        const price = Math.max(0, toNumber(total ?? (next.precio_total || next.precio)));
        const applied = nextBono
            ? await M.applyMonederoDeduction({
                db, bonoId: nextBono, serviceTotal: price, serviceName: next.servicio, reservationId: id, collection,
                existingRes: nextBono === prevBono ? prev : null
            }).catch(err => {
                if (err.code === 'voucher-not-found') return null; // código externo: no es un monedero
                throw err;
            })
            : null;
        if (prevAmount > 0 && nextBono !== prevBono) {
            try {
                await M.refundMonederoDeduction({ db, bonoId: prevBono, amount: prevAmount, serviceName: prev.servicio, reservationId: id });
            } catch (err) {
                if (applied && applied.monederoDescontado > 0) {
                    await M.refundMonederoDeduction({ db, bonoId: nextBono, amount: applied.monederoDescontado, serviceName: next.servicio, reservationId: id });
                }
                throw err;
            }
        }
        if (applied) {
            return {
                monedero_descontado: applied.monederoDescontado,
                pagado_con_monedero: applied.monederoDescontado,
                importe_pendiente: applied.excesoAPagar,
                estado_pago: applied.excesoAPagar > 0 ? 'pendiente' : 'pagado'
            };
        }
        if (prevAmount <= 0) return null;
        const pending = nextBono ? 0 : round(Math.max(0, price - toNumber(prev.payment && prev.payment.paid)));
        return { monedero_descontado: 0, pagado_con_monedero: 0, importe_pendiente: pending, estado_pago: pending > 0 ? 'pendiente' : 'pagado' };
    }

    /** La reserva no se ha llegado a guardar: deja el monedero como estaba antes de settleMonedero. */
    async function undoMonedero({ db, prev, payload, id, collection }) {
        if (payload.monedero_descontado === undefined) return;
        const before = prev && isActive(prev) ? prev : { ...payload, origen: '', bono: '' };
        try {
            await settleMonedero({ db, prev: { ...payload, status: payload.status || 'confirmada' }, next: before, id, collection });
        } catch (err) {
            console.error('[MONEDERO] No se pudo deshacer el cargo:', err);
            notify(`La reserva no se ha guardado y no se ha podido devolver el importe al monedero ${payload.bono || ''}. Revísalo en Bonos.`);
        }
    }

    /** Ajusta las sesiones entre la versión anterior y la nueva de una reserva. newCount = sesiones que debe gastar. */
    async function settleSessions({ prev, next, newCount }) {
        const before = isActive(prev) ? voucherOf(prev) : '';
        const after = isActive(next) ? voucherOf(next) : '';
        const had = before ? sessionsOf(prev) : 0;
        const perService = isPerServicePack(prev || {});
        const wants = after ? (perService ? 1 : countOf(newCount)) : 0;
        if (before && before === after) {
            // Mismo bono: un servicio de pack ya pagó su sesión, y en las reservas antiguas de Visión General
            // no se sabe si alguien la descontó a mano; no se vuelve a cobrar por editarlas
            if (perService || (prev.created_from === 'vision_general' && had === 0)) return;
            if (wants > had) await root.consumeVoucherSessions(after, wants - had, next.servicio);
            if (wants < had) await root.refundVoucherSessionsOnCancel(before, had - wants, prev.servicio, false);
            return;
        }
        if (had > 0) await root.refundVoucherSessionsOnCancel(before, had, prev.servicio, false);
        if (wants > 0) await root.consumeVoucherSessions(after, wants, next.servicio);
    }

    /** Antes de crear o editar un pack: cobra o ajusta el monedero. siblings = servicios actuales del pack. */
    async function settlePackMonedero({ db, existingRes, siblings, payload, id, collection }) {
        const current = packDocs(existingRes, siblings);
        const amount = current.reduce((sum, d) => sum + (voucherOf(d) && !d.monedero_devuelto ? toNumber(d.monedero_descontado) : 0), 0);
        const prev = existingRes && existingRes.id ? { ...existingRes, status: 'confirmada', monedero_descontado: amount } : null;
        return settleMonedero({ db, prev, next: payload, id, collection });
    }

    const packDocs = (existingRes, siblings) => [...new Map([existingRes, ...(siblings || [])]
        // La búsqueda de servicios también trae otras reservas del mismo cliente ese día: solo cuentan las de este pack
        .filter(d => d && d.id && (d === existingRes || (existingRes && existingRes.parent_id && d.parent_id === existingRes.parent_id)))
        .map(d => [d.id, d])).values()];

    /** Después de editar un pack: cuadra las sesiones con los servicios que han quedado. */
    async function settlePackSessions({ existingRes, siblings, payload, activeItems }) {
        const docs = packDocs(existingRes, siblings).filter(isActive);
        const before = voucherOf(existingRes);
        const after = voucherOf(payload);
        const perService = isPerServicePack(existingRes || {});
        const had = docs.filter(d => voucherOf(d) === before).reduce((sum, d) => sum + sessionsOf(d), 0);
        if (before === after) {
            // Una reserva única dividida en servicios no cambia de coste por añadir o quitar fases
            if (!after || !perService) return;
            const known = new Set(docs.map(d => d.id));
            const added = activeItems.filter(it => !known.has(it.existingDocId));
            const diff = activeItems.length - had;
            if (diff > 0) await root.updateVoucherSessionsForPack(after, (added.length >= diff ? added : activeItems).slice(0, diff));
            if (diff < 0) await root.refundVoucherSessionsOnCancel(before, -diff, null, false);
            return;
        }
        if (before && had > 0) await root.refundVoucherSessionsOnCancel(before, had, null, true);
        if (after && perService) await root.updateVoucherSessionsForPack(after, activeItems);
        else if (after) await root.consumeVoucherSessions(after, countOf(payload.sesiones_consumidas) || 1, payload.servicio);
    }

    const api = {
        updateVoucher, computeConsume, computeConsumePack, computeRefund, isActive, sessionsOf, claimStatus, release, releasePack,
        reactivateReservation, cancelRestaurantBooking, deleteReservation, settleMonedero, undoMonedero, settleSessions, settlePackMonedero, settlePackSessions
    };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    root.VoucherSafe = api;
})(typeof window !== 'undefined' ? window : globalThis);
