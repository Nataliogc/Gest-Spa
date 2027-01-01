/**
 * reservas-staff.js - Gestión de terapeutas y disponibilidad
 * Este archivo maneja la lógica de filtrado y población de los selectores de terapeutas.
 */

console.log('[STAFF] reservas-staff.js loaded');

let _globalStaffBaseSchedule = null;

/**
 * Carga el horario base global del spa si no está en caché
 */
async function getGlobalStaffBaseSchedule() {
    if (_globalStaffBaseSchedule) return _globalStaffBaseSchedule;
    try {
        const doc = await db.collection('spa_config').doc('staff_base_schedule').get();
        if (doc.exists) {
            _globalStaffBaseSchedule = doc.data().schedule;
        } else {
            _globalStaffBaseSchedule = {};
        }
    } catch (e) {
        console.warn("[STAFF] Error cargando horario base global:", e);
        _globalStaffBaseSchedule = {};
    }
    return _globalStaffBaseSchedule;
}

/**
 * Maneja los cambios en los campos relacionados con el personal/terapeutas
 * Se llama cuando cambia el servicio, la duración, la fecha o la hora.
 */
async function handleStaffFieldsChange() {
    console.log('[STAFF] handleStaffFieldsChange called');

    // 1. Obtener elementos del DOM
    const staffSelect1 = document.getElementById("booking-staff") || document.getElementById("res-staff-1");
    const staffSelect2 = document.getElementById("booking-staff-2") || document.getElementById("res-staff-2");

    if (!staffSelect1) {
        console.warn('[STAFF] Elementos necesarios no encontrados en el DOM');
        return;
    }

    const dateField = document.getElementById("form-date") || document.getElementById("main-date-picker");
    const timeField = document.getElementById("form-time");
    const durationField = document.getElementById("inputDuration");
    const formIdField = document.getElementById("form-id");

    let date = dateField?.value;
    let time = timeField?.value;
    let duration = parseInt(durationField?.value || 60);
    const currentResId = formIdField?.value;
    const roomCode = (window.currentModule && window.currentModule.code) ? window.currentModule.code : 'spa';

    // Comprobar si el servicio actual requiere terapeutas
    const svcField = document.getElementById("res-servicio") || document.getElementById("res-servicio-search");
    const svcName = (svcField?.value || "").trim().toLowerCase();
    const pax = parseInt(document.getElementById("res-pax")?.value) || 1;
    const isSpaCircuit = svcName.includes('circuito spa') || roomCode === 'spa';
    const isGym = svcName.includes('gimnasio') || svcName.includes('gym') || roomCode === 'gimnasio';

    let requiresStaff = (window.currentModule && window.currentModule.requiresStaff !== false);
    let requiredTherapistsCount = 1;

    // Prioridad 1: Packs y Rituales del Registro Unificado
    const cleanPackName = svcName.replace(/^pack\s*[-–—:]\s*/i, '').trim();
    const packData = (typeof window.getPackFullData === 'function' && cleanPackName)
        ? window.getPackFullData(cleanPackName, window.currentServices || [], window.masterItems || [])
        : null;

    if (packData && Array.isArray(packData.secuencia) && packData.secuencia.length > 0) {
        const counts = packData.secuencia.map(s => {
            if (s.terapeutas !== undefined) return parseInt(s.terapeutas) || 0;
            return s.requires_therapist !== false ? 1 : 0;
        });
        requiredTherapistsCount = Math.max(0, ...counts);
        requiresStaff = requiredTherapistsCount > 0;
    } else {
        const isSuiteNoMassage = (svcName.includes('suite') || roomCode === 'suite') && !svcName.includes('masaje') && !svcName.includes('massage');
        if (isSuiteNoMassage || isSpaCircuit || isGym) {
            requiresStaff = false;
            requiredTherapistsCount = 0;
        } else if (window.masterItems && window.SpaServiceCatalog) {
            const item = window.SpaServiceCatalog.resolve(svcName, window.masterItems, window.currentServices || []);
            if (item && item.required_therapists !== undefined) {
                requiredTherapistsCount = parseInt(item.required_therapists) || 0;
                if (requiredTherapistsCount === 0) requiresStaff = false;
            }
        }
    }

    if (pax >= 2 && requiredTherapistsCount === 1) {
        if (svcName.includes('pareja') || svcName.includes('para dos') || svcName.includes('duo') || svcName.includes('dúo') || svcName.includes('masaje')) {
            requiredTherapistsCount = 2;
        }
    }

    if (!requiresStaff || requiredTherapistsCount === 0) {
        staffSelect1.innerHTML = '<option value="">No requiere terapeuta</option>';
        staffSelect1.value = '';
        if (staffSelect2) {
            staffSelect2.innerHTML = '<option value="">No requiere terapeuta</option>';
            staffSelect2.value = '';
        }
        const staffGroup = document.getElementById("staff-selector-group");
        if (staffGroup) staffGroup.style.display = 'none';
        const staff2Cont = document.getElementById("staff-2-container");
        if (staff2Cont) staff2Cont.style.display = 'none';
        const msgSpan = document.getElementById("staff-availability-msg");
        if (msgSpan) msgSpan.textContent = '';
        return;
    }

    // PACKS: los terapeutas se comprueban a la fecha/hora/duración de la fase de tratamiento
    // (ej. Masaje a las 11:15), no a la hora general del formulario ni con la duración total del pack.
    const packTherapy = (!currentResId && typeof window.getActivePackTherapyPhase === 'function')
        ? window.getActivePackTherapyPhase() : null;
    if (packTherapy) {
        date = packTherapy.fecha || date;
        time = packTherapy.hora || time;
        duration = parseInt(packTherapy.duracion) || duration;
    }

    if (!date || !time) return;

    // Guardar valores previos
    const prev1 = staffSelect1.value;
    const prev2 = staffSelect2 ? staffSelect2.value : null;

    staffSelect1.innerHTML = '<option value="">Cargando...</option>';
    if (staffSelect2) staffSelect2.innerHTML = '<option value="">Cargando...</option>';

    try {
        const availableStaff = await window.getAvailableStaffForRoom(roomCode, date, time, duration, currentResId);
        const uniqueStaff = [...(availableStaff || [])];
        uniqueStaff.sort((a, b) => {
            // Priority: free (1) > busy (2) > off (3)
            const getScore = (s) => {
                if (s._status === 'free') return 1;
                if (s._status === 'busy') return 2;
                return 3;
            };
            const sa = getScore(a);
            const sb = getScore(b);
            if (sa === sb) return (a.alias || a.nombre || '').localeCompare(b.alias || b.nombre || '');
            return sa - sb;
        });

        const buildOptions = (selectedVal, excludeId) => {
            let html = '<option value="">Seleccionar...</option>';
            uniqueStaff.forEach(s => {
                const isBusy = (s._status === 'busy' && s.id !== selectedVal);
                const isOff = (s._status === 'off' && s.id !== selectedVal);
                const isExcluded = (s.id === excludeId && s.id !== selectedVal);

                let label = s.alias || s.nombre || s.name || 'Sin nombre';
                if (isBusy) label += s._collision ? (" (Ocupado: " + s._collision + ")") : " (Ocupado)";
                if (isOff) {
                    if (s._offReason) {
                        label += ` (${s._offReason})`;
                    } else if (s._shift) {
                        label += ` (Fuera de turno: ${s._shift})`;
                    } else {
                        label += " (No trabaja)";
                    }
                }
                if (isExcluded) label += " (Seleccionado)";

                const isSelected = (s.id === selectedVal) ? 'selected' : '';
                const isDisabled = (isBusy || isExcluded || isOff) ? 'disabled' : '';

                let style = '';
                if (isBusy || isExcluded) style = 'color:red;';
                if (isOff) style = 'color:gray; font-style:italic;';

                // if (s._shift) label += ` [${s._shift}]`;

                html += `<option value="${s.id}" ${isSelected} ${isDisabled} style="${style}">${label}</option>`;
            });
            return html;
        };

        // Populate and set values
        staffSelect1.innerHTML = buildOptions(prev1, prev2);
        if (prev1) {
            staffSelect1.value = prev1;
        }
        // Auto-seleccionar primer terapeuta libre si no hay ninguno seleccionado previamente
        if (!staffSelect1.value || staffSelect1.value === '') {
            const firstFree = uniqueStaff.find(s => s._status === 'free');
            if (firstFree) {
                staffSelect1.value = firstFree.id;
            }
        }

        if (staffSelect2) {
            staffSelect2.innerHTML = buildOptions(prev2, staffSelect1.value);
            if (requiredTherapistsCount >= 2) {
                if (prev2) {
                    staffSelect2.value = prev2;
                }
                // Auto-seleccionar segundo terapeuta libre si se requieren 2 y no hay seleccionado
                if (!staffSelect2.value || staffSelect2.value === '') {
                    const secondFree = uniqueStaff.find(s => s._status === 'free' && s.id !== staffSelect1.value);
                    if (secondFree) {
                        staffSelect2.value = secondFree.id;
                    }
                }
            } else {
                staffSelect2.value = '';
            }
        }

        // Add listeners for mutual exclusion
        staffSelect1.onchange = () => {
            if (staffSelect2) {
                const v1 = staffSelect1.value;
                const v2 = staffSelect2.value;
                staffSelect2.innerHTML = buildOptions(v2, v1);
                staffSelect2.value = v2;
            }
        };

        if (staffSelect2) {
            staffSelect2.onchange = () => {
                const v1 = staffSelect1.value;
                const v2 = staffSelect2.value;
                staffSelect1.innerHTML = buildOptions(v1, v2);
                staffSelect1.value = v1;
            };
        }

        const msgSpan = document.getElementById("staff-availability-msg");
        if (msgSpan) {
            // Count ONLY free staff
            const freeCount = availableStaff.filter(s => s._status === 'free').length;
            msgSpan.textContent = `(${freeCount} disp.)`;
            msgSpan.style.color = freeCount > 0 ? 'green' : 'red';
        }

    } catch (err) {
        console.error('[STAFF] Error al poblar select de personal, usando lista de respaldo:', err);
        try {
            const fallbackStaff = await (typeof window.getActiveStaff === 'function' ? window.getActiveStaff() : (window.allStaff || []));
            let html = '<option value="">Seleccionar...</option>';
            (fallbackStaff || []).forEach(s => {
                const label = s.alias || s.nombre || s.name || 'Sin nombre';
                const isSelected = (s.id === prev1) ? 'selected' : '';
                html += `<option value="${s.id}" ${isSelected}>${label}</option>`;
            });
            staffSelect1.innerHTML = html;
            if (prev1) staffSelect1.value = prev1;
            if (staffSelect2) {
                let html2 = '<option value="">Seleccionar...</option>';
                (fallbackStaff || []).forEach(s => {
                    const label = s.alias || s.nombre || s.name || 'Sin nombre';
                    const isSelected = (s.id === prev2) ? 'selected' : '';
                    html2 += `<option value="${s.id}" ${isSelected}>${label}</option>`;
                });
                staffSelect2.innerHTML = html2;
                if (prev2) staffSelect2.value = prev2;
            }
        } catch (eFallback) {
            staffSelect1.innerHTML = '<option value="">Seleccionar...</option>';
        }
    }
}

/**
 * Helper: Obtener todos los terapeutas activos
 * Utilizado por el modal de disponibilidad (Therapist Availability Dashboard) y la app externa.
 */
window.allStaff = []; // Cache global

async function loadStaff() {
    try {
        console.log('[STAFF] Cargando personal desde Firestore...');
        const snapshot = await db.collection('spa_staff').get();
        const staff = [];
        snapshot.forEach(doc => {
            const data = doc.data();
            // Filtrar solo activos para la disponibilidad general
            if (data.activo === true || data.status === 'active') {
                staff.push({ id: doc.id, ...data });
            }
        });
        window.allStaff = staff;
        console.log(`[STAFF] ${window.allStaff.length} terapeutas activos cargados.`);
        return window.allStaff;
    } catch (e) {
        console.error("[STAFF] Error en loadStaff:", e);
        return [];
    }
}
window.loadStaff = loadStaff;

window.getActiveStaff = async function () {
    if (window.allStaff && window.allStaff.length > 0) return window.allStaff;
    return await loadStaff();
};

/**
 * Helper: Obtener todas las excepciones de disponibilidad para una fecha
 */
window.getDayExceptionsForDate = async function (date) {
    try {
        const snap = await db.collection('spa_staff_availability')
            .where('date', '==', date)
            .get();

        const exceptions = {};
        snap.forEach(doc => {
            const data = doc.data();
            if (data.staff_id) {
                exceptions[data.staff_id] = data;
            }
        });
        return exceptions;
    } catch (e) {
        console.warn("[STAFF] Error cargando excepciones del día:", e);
        return {};
    }
};

/**
 * Helper: Obtener todas las reservas de todas las salas para una fecha
 */
window.getAllBookingsForDate = async function (date) {
    const collections = [
        'reservas_cabina1', 'reservas_cabina2', 'reservas_cabina3',
        'reservas_suite', 'reservas_vip', 'reservas_panacea',
        'reservas_peluqueria', 'reservas_spa', 'reservas_cabinas',
        'reservas_gimnasio', 'reservas_complementos'
    ];

    let allBookings = [];
    const promises = collections.map(col =>
        db.collection(col).where('fecha', '==', date).get()
            .then(snap => {
                // Sin conexión Firestore responde vacío: no significa que no haya citas
                if (snap.metadata && snap.metadata.fromCache) allBookings.incomplete = true;
                snap.forEach(doc => {
                    const d = doc.data();
                    // Normalizar para que funcione con getTherapistStatusForSlot
                    allBookings.push({
                        id: doc.id,
                        _collection: col,
                        terapeuta: d.terapeuta || d.staff_name,
                        staff: d.staff_name || d.terapeuta,
                        ...d
                    });
                });
            })
            .catch(e => {
                allBookings.incomplete = true;
                console.warn(`Error cargando ${col}:`, e);
            })
    );

    await Promise.all(promises);
    return allBookings;
};

/**
 * Helper: Comprobar disponibilidad horaria de un staff
 * @param {Object} staff Objeto del terapeuta
 * @param {string} date Fecha YYYY-MM-DD
 * @param {string} time Hora HH:mm
 * @param {number} duration Duración en minutos
 * @param {Object} preFetchedExceptions Opcional: Diccionario de excepciones {staff_id: data}
 */
window.getStaffScheduleForDate = async function (staff, date, preFetchedExceptions = null) {
    // 1. Horario Base / Temporada
    let workingSchedule = staff.default_schedule || {};
    if (staff.seasonal_schedules && Array.isArray(staff.seasonal_schedules)) {
        const activePeriod = staff.seasonal_schedules.find(p => date >= p.start && date <= p.end);
        if (activePeriod) {
            workingSchedule = activePeriod.schedule || workingSchedule;
        }
    }

    const dateObj = new Date(date + 'T12:00:00');
    const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    const dayKey = days[dateObj.getDay()];

    let dayConfig = workingSchedule ? workingSchedule[dayKey] : null;

    // Fallback al horario base global
    if (!dayConfig) {
        const globalSchedule = await getGlobalStaffBaseSchedule();
        const globalDayConfig = globalSchedule[dayKey];
        if (globalDayConfig && globalDayConfig.enabled) {
            dayConfig = globalDayConfig;
        }
    }

    // 2. Excepciones
    let exc = null;
    try {
        if (preFetchedExceptions) {
            exc = preFetchedExceptions[staff.id];
        } else {
            const snap = await db.collection('spa_staff_availability')
                .where('staff_id', '==', staff.id)
                .where('date', '==', date)
                .get();
            if (!snap.empty) exc = snap.docs[0].data();
        }
    } catch (e) {
        console.warn("Error checkStaffAvailability exception:", e);
    }

    // Determine Final Status & Shifts
    let status = 'ok';
    let shifts = [];
    let offReason = null;

    // Apply Base Schedule
    if (dayConfig && dayConfig.enabled && dayConfig.shifts) {
        shifts = dayConfig.shifts;
    } else {
        status = 'off'; // No base schedule
        offReason = 'Día libre';
    }

    // Apply Exception Override
    if (exc) {
        if (exc.status === 'unavailable' || exc.status === 'off' || exc.status === 'vacation') {
            status = 'off';
            shifts = [];
            offReason = exc.reason || 'No disponible / Vacaciones';
        } else if (exc.status === 'custom' && exc.custom_schedule) {
            status = 'ok';
            shifts = exc.custom_schedule.shifts || [];
            offReason = null;
        }
    }

    return { status, shifts, offReason };
};


window.checkStaffAvailability = async function (staff, date, time, duration, preFetchedExceptions = null) {
    if (!staff) return false;

    const reqStart = timeToMinutes(time);
    const reqEnd = reqStart + parseInt(duration);

    const schedule = await window.getStaffScheduleForDate(staff, date, preFetchedExceptions);

    if (schedule.status !== 'ok') return false;
    if (!schedule.shifts || schedule.shifts.length === 0) return false;

    return schedule.shifts.some(sh => {
        const sStart = timeToMinutes(sh.start);
        const sEnd = timeToMinutes(sh.end);
        return (reqStart >= sStart && reqEnd <= sEnd);
    });
};

// Helper interno para conversión de tiempo
function timeToMinutes(t) {
    if (!t) return 0;
    const [h, m] = t.split(':').map(Number);
    return h * 60 + m;
}

/**
 * Calcula la disponibilidad diaria de terapeutas para un módulo específico
 * @param {string} moduleCode Código del módulo (p.ej. 'peluqueria', 'panacea')
 * @param {string} date Fecha YYYY-MM-DD
 * @returns {Object} Mapa de { "HH:mm": count }
 */
window.getDailyStaffAvailability = async function (moduleCode, date) {
    console.log(`[STAFF] Calculando disponibilidad diaria para ${moduleCode} el ${date}`);

    try {
        const [activeStaff, dayBookings, dayExceptions] = await Promise.all([
            window.getActiveStaff(),
            window.getAllBookingsForDate(date),
            window.getDayExceptionsForDate(date)
        ]);

        // Filtrar staff por módulo
        let relevantStaff = activeStaff;
        if (moduleCode === 'peluqueria') {
            // Regla específica: Solo Chon para Peluquería
            relevantStaff = activeStaff.filter(s => {
                const name = (s.nombre || s.name || s.alias || '').toLowerCase();
                return name.includes('chon');
            });
        } else if (moduleCode === 'panacea' || moduleCode === 'vip' || moduleCode.startsWith('cabina')) {
            // Filtrar por salas asignadas si existe el campo
            relevantStaff = activeStaff.filter(s => {
                const rooms = s.assigned_rooms || s.salas || [];
                if (rooms.length === 0) return true; // Si no tiene salas, asumimos todas (fallback)
                return rooms.some(r => r.toLowerCase() === moduleCode.toLowerCase() ||
                    (moduleCode.startsWith('cabina') && r.toLowerCase() === 'cabina'));
            });
        }

        const availability = {};
        // Intervalos de 15 min para mayor precisión, aunque el timeline use 30
        const slots = [];
        for (let h = 10; h < 22; h++) {
            for (let m of [0, 15, 30, 45]) {
                slots.push(`${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`);
            }
        }

        for (const time of slots) {
            let freeCount = 0;
            const slotMin = timeToMinutes(time);

            for (const staff of relevantStaff) {
                // 1. ¿Trabaja a esta hora? (Check 15 min duration)
                const isWorking = await window.checkStaffAvailability(staff, date, time, 15, dayExceptions);
                if (!isWorking) continue;

                // 2. ¿Tiene reserva que solape?
                const hasBooking = dayBookings.some(b => {
                    if (b.status === 'anulada') return false;
                    if (b.isBlock || b.status === 'blocked') return false;

                    // Ignorar servicios sin terapeuta
                    const bSvc = (b.servicio || b.nombre_servicio || '').toLowerCase();
                    if ((bSvc.includes('suite') && !bSvc.includes('masaje') && !bSvc.includes('massage')) ||
                        bSvc.includes('circuito spa') || b._collection === 'reservas_spa' ||
                        b._collection === 'reservas_gimnasio') {
                        return false;
                    }

                    // Match staff
                    const sId = staff.id;
                    const sName = (staff.nombre || staff.name || '').toLowerCase().trim();
                    const sAlias = (staff.alias || '').toLowerCase().trim();

                    const bId1 = b.staff_id || b.terapeuta_id || (b.staff ? b.staff.id : null);
                    const bName1 = (b.staff_name || b.terapeuta || '').toLowerCase().trim();
                    const bId2 = b.staff_id2 || b.terapeuta_id2 || (b.staff2 ? b.staff2.id : null);
                    const bName2 = (b.staff_name2 || b.terapeuta2 || '').toLowerCase().trim();

                    const match1 = (bId1 && bId1 === sId) || (bName1 && (bName1 === sName || (sAlias && bName1 === sAlias)));
                    const match2 = (bId2 && bId2 === sId) || (bName2 && (bName2 === sName || (sAlias && bName2 === sAlias)));

                    if (!match1 && !match2) return false;

                    // Overlap check
                    const bStart = timeToMinutes(b.hora);
                    const bDur = parseInt(b.duracion || 60);
                    const bEnd = bStart + bDur;

                    return (slotMin >= bStart && slotMin < bEnd);
                });

                if (!hasBooking) freeCount++;
            }
            availability[time] = freeCount;
        }

        return availability;
    } catch (err) {
        console.error("[STAFF] Error en getDailyStaffAvailability:", err);
        return {};
    }
};

// Exportar para uso global
window.handleStaffFieldsChange = handleStaffFieldsChange;
