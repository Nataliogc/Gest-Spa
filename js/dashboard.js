// dashboard.js - Lógica del Dashboard Principal

const state = {
    citas: [],
    spaConfig: {}, // Para notas del día y templates
    circuitos: [],
    tratamientos: [],
    searchMode: false,
    searchCitas: []
};

// --- INIT ---
document.addEventListener("DOMContentLoaded", () => {
    // Shared setup
    setupNavigation();
    applyTheme(); // from app-core

    // Dashboard specific
    initDashboard();
});

function initDashboard() {
    updateDateDisplay();

    // Initialize date picker to URL ?date=... or today (Local Time)
    const datePicker = document.getElementById("dashboard-date-picker");
    const urlDate = new URLSearchParams(window.location.search).get("date");
    let initialDate = "";

    if (datePicker) {
        const today = new Date();
        const localDate = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0') + '-' + String(today.getDate()).padStart(2, '0');
        initialDate = (urlDate && /^\d{4}-\d{2}-\d{2}$/.test(urlDate)) ? urlDate : localDate;
        datePicker.value = initialDate;
    }

    cargarCitasHoy(initialDate);
    cargarCatalogoSimple(); // Para el modal de nueva cita
    cargarNotasDia();

    // Listeners
    document.getElementById("dashboard-search")?.addEventListener("keypress", (e) => {
        if (e.key === 'Enter') {
            clearTimeout(_dashboardSearchTimer);
            buscarReservasGlobal(e.target.value, true);
        }
    });
    document.getElementById("filter-status")?.addEventListener("change", renderDashboard);
    document.getElementById("filter-room")?.addEventListener("change", renderDashboard); // New listener
    document.getElementById("filter-staff")?.addEventListener("change", renderDashboard);

    // Modal listeners
    document.querySelector(".close-modal")?.addEventListener("click", closeModal);
    window.addEventListener("click", (e) => {
        const modal = document.getElementById("booking-modal");
        if (e.target === modal) closeModal();
    });

    // Estado del panel lateral: POR DEFECTO MINIMIZADO
    // Solo se expande si el usuario lo abrió explícitamente y quedó guardado como 'false'
    const savedSidebarState = localStorage.getItem("dashboard_sidebar_hidden");
    const shouldBeHidden = savedSidebarState !== "false";
    window.toggleDashboardSidebar(!shouldBeHidden);
}

window.toggleDashboardSidebar = function (forceState) {
    const container = document.getElementById("dashboard-container");
    const sidebar = document.getElementById("dashboard-sidebar");
    const btnText = document.getElementById("btn-toggle-sidebar-text");
    const btnIcon = document.getElementById("btn-toggle-sidebar-icon");
    const btnDock = document.getElementById("btn-show-sidebar-dock");
    const btnHeader = document.getElementById("btn-toggle-sidebar");

    if (!container || !sidebar) return;

    // Si forceState es boolean: true = mostrar, false = ocultar
    let shouldHide;
    if (typeof forceState === "boolean") {
        shouldHide = !forceState;
    } else {
        shouldHide = sidebar.style.display !== "none";
    }

    if (shouldHide) {
        sidebar.style.display = "none";
        container.style.gridTemplateColumns = "1fr";
        if (btnText) btnText.textContent = "Mostrar Panel";
        if (btnIcon) btnIcon.className = "fas fa-eye";
        if (btnHeader) {
            btnHeader.title = "Mostrar panel lateral de notas y métricas";
            btnHeader.style.background = "#f8fafc";
            btnHeader.style.color = "#0f172a";
            btnHeader.style.borderColor = "#94a3b8";
        }
        if (btnDock) btnDock.style.display = "flex";
        localStorage.setItem("dashboard_sidebar_hidden", "true");
    } else {
        sidebar.style.display = "flex";
        container.style.gridTemplateColumns = "1fr 220px";
        if (btnText) btnText.textContent = "Ocultar Panel";
        if (btnIcon) btnIcon.className = "fas fa-eye-slash";
        if (btnHeader) {
            btnHeader.title = "Ocultar panel lateral de notas y métricas";
            btnHeader.style.background = "#ffffff";
            btnHeader.style.color = "#475569";
            btnHeader.style.borderColor = "#cbd5e1";
        }
        if (btnDock) btnDock.style.display = "none";
        localStorage.setItem("dashboard_sidebar_hidden", "false");
    }
};

function updateDateDisplay() {
    const el = document.getElementById("current-date");
    if (el) {
        const options = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
        el.textContent = new Date().toLocaleDateString('es-ES', options);
    }
}

// --- DATA LOADING ---

async function cargarCitasHoy(date) {
    try {
        const targetDate = date || new Date().toISOString().split('T')[0];
        const collections = [
            "reservas_spa", "reservas_suite", "reservas_panacea", "reservas_vip",
            "reservas_peluqueria", "reservas_gimnasio", "reservas_complementos",
            "reservas_cabinas", "reservas_cabina1", "reservas_cabina2", "reservas_cabina3"
        ];

        state.citas = [];

        // Update title based on selected date
        const titleEl = document.getElementById("dashboard-title");
        if (titleEl) {
            const isToday = targetDate === new Date().toISOString().split('T')[0];
            if (isToday) {
                titleEl.textContent = "Próximas Citas";
            } else {
                const formattedDate = new Date(targetDate + 'T12:00:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'long' });
                titleEl.textContent = `Citas del ${formattedDate}`;
            }
        }

        // Cargar de todas las colecciones en paralelo (1 sola ronda de red)
        console.log(`Charging appointments for date: ${targetDate}`);
        const promises = collections.map(col => db.collection(col).where("fecha", "==", targetDate).get());
        const snapshots = await Promise.all(promises);

        // Debug results
        let totalFound = 0;
        snapshots.forEach((snap, idx) => {
            console.log(`Collection ${collections[idx]}: ${snap.size} docs found`);
            totalFound += snap.size;
        });

        snapshots.forEach((snap, index) => {
            snap.forEach(doc => {
                const data = doc.data();
                // Determinar el módulo base para el redireccionamiento y filtering
                let moduleType = 'spa';
                const col = collections[index];

                let derivedRoomName = null;

                if (col === 'reservas_suite') moduleType = 'suite';
                else if (col === 'reservas_panacea') moduleType = 'panacea';
                else if (col === 'reservas_vip') moduleType = 'vip';
                else if (col === 'reservas_peluqueria') moduleType = 'peluqueria';
                else if (col === 'reservas_gimnasio') moduleType = 'gym';
                else if (col === 'reservas_complementos') moduleType = 'complementos';
                else if (col.startsWith('reservas_cabina')) {
                    if (col === 'reservas_cabina1') { moduleType = 'cabina1'; derivedRoomName = 'Cabina 1'; }
                    else if (col === 'reservas_cabina2') { moduleType = 'cabina2'; derivedRoomName = 'Cabina 2'; }
                    else if (col === 'reservas_cabina3') { moduleType = 'cabina3'; derivedRoomName = 'Cabina 3'; }
                    else { moduleType = 'cabinas'; derivedRoomName = 'Cabinas'; }
                }

                state.citas.push({
                    id: doc.id,
                    _col: col,
                    collection: col,
                    moduleType: moduleType,
                    roomVisual: derivedRoomName,
                    ...data
                });
            });
        });

        // Verificar en memoria (0ms) si algún pack multiservicio requiere generar su fase complementaria
        if (typeof window.ensurePackChildrenSyncedForDate === 'function') {
            const createdCompanions = await window.ensurePackChildrenSyncedForDate(targetDate, state.citas);
            if (Array.isArray(createdCompanions) && createdCompanions.length > 0) {
                createdCompanions.forEach(comp => {
                    const col = comp._col || comp.collection || 'reservas_spa';
                    let moduleType = 'spa';
                    if (col === 'reservas_suite') moduleType = 'suite';
                    else if (col === 'reservas_panacea') moduleType = 'panacea';
                    else if (col === 'reservas_vip') moduleType = 'vip';
                    else if (col === 'reservas_peluqueria') moduleType = 'peluqueria';
                    state.citas.push({
                        ...comp,
                        moduleType
                    });
                });
            }
        }

        state.citas.sort((a, b) => a.hora.localeCompare(b.hora));

        // Poblar filtro de terapeutas dinámicamente
        const staffSet = new Set();
        state.citas.forEach(c => { if (c.terapeuta) staffSet.add(c.terapeuta); });
        const staffFilter = document.getElementById("filter-staff");
        if (staffFilter) {
            const currentStaff = staffFilter.value;
            staffFilter.innerHTML = '<option value="">Todos los Terapeutas</option>';
            Array.from(staffSet).sort().forEach(s => {
                staffFilter.innerHTML += `<option value="${s}" ${s === currentStaff ? 'selected' : ''}>${s}</option>`;
            });
        }

        renderDashboard();
        actualizarStatsInicio(targetDate);
        setTimeout(prewarmDashboardQuickForms, 350);
    } catch (err) {
        console.error("Error cargando citas:", err);
    }
}

async function cargarNotasDia(date) {
    // Use provided date or default to today
    const targetDate = date || new Date().toISOString().split('T')[0];

    // Update the date picker if it exists
    const datePicker = document.getElementById("dashboard-notes-date");
    if (datePicker && !date) {
        datePicker.value = targetDate;
    }

    try {
        const doc = await db.collection("spa_notes").doc(targetDate).get();
        const el = document.getElementById("stat-notas-dia");
        if (!el) return;

        if (doc.exists && doc.data().texto) {
            el.textContent = doc.data().texto;
        } else {
            el.textContent = "Sin notas para este día.";
        }
    } catch (err) {
        console.error("Error cargando notas del día:", err);
        const el = document.getElementById("stat-notas-dia");
        if (el) el.textContent = "Error cargando notas";
    }
}

function changeDashboardNotesDate(days) {
    const datePicker = document.getElementById("dashboard-notes-date");
    if (!datePicker) return;

    const currentDate = new Date(datePicker.value || new Date());
    currentDate.setDate(currentDate.getDate() + days);
    const newDate = currentDate.toISOString().split('T')[0];

    datePicker.value = newDate;
    cargarNotasDia(newDate);
}

async function editNotasDia() {
    const datePicker = document.getElementById("dashboard-notes-date");
    const targetDate = datePicker ? datePicker.value : new Date().toISOString().split('T')[0];

    const el = document.getElementById("stat-notas-dia");
    const current = el.textContent === "Sin notas para este día." ? "" : el.textContent;
    const nuevo = prompt(`Notas para el día ${targetDate}:`, current);

    if (nuevo !== null) {
        try {
            await db.collection("spa_notes").doc(targetDate).set({
                texto: nuevo.trim(),
                updatedAt: new Date().toISOString()
            }, { merge: true });
            el.textContent = nuevo.trim() || "Sin notas para este día.";
            showToast("Notas actualizadas", "success");
        } catch (err) {
            showToast("Error guardando notas", "error");
        }
    }
}

async function cargarCatalogoSimple() {
    try {
        // Necesario para el desplegable de Nueva Cita
        const snap = await db.collection("spa_services").where("active", "==", true).get();
        state.circuitos = [];
        state.tratamientos = [];

        snap.forEach(doc => {
            const d = doc.data();
            if (['circuito', 'bono_circuito', 'pack_pareja', 'suite_privada'].includes(d.categoria)) {
                state.circuitos.push({ nombre: d.nombre });
            } else {
                state.tratamientos.push({ nombre: d.nombre });
            }
        });
    } catch (err) {
        console.error("Error catalogo dashboard:", err);
    }
}

// --- DASHBOARD DATE PICKER NAVIGATION ---

window.loadDashboardDate = function (dateOrToday) {
    const datePicker = document.getElementById("dashboard-date-picker");
    if (!datePicker) return;

    if (dateOrToday === 'today') {
        const today = new Date();
        const localDate = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0') + '-' + String(today.getDate()).padStart(2, '0');
        datePicker.value = localDate;
    }

    cargarCitasHoy(datePicker.value);
};

window.changeDashboardDate = function (days) {
    const datePicker = document.getElementById("dashboard-date-picker");
    if (!datePicker) return;

    // Fix: Parse manually to avoid UTC conversion
    let currentVal = datePicker.value;
    if (!currentVal) {
        const today = new Date();
        currentVal = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0') + '-' + String(today.getDate()).padStart(2, '0');
    }

    const parts = currentVal.split('-');
    const year = parseInt(parts[0], 10);
    const month = parseInt(parts[1], 10) - 1; // Months are 0-indexed
    const day = parseInt(parts[2], 10);

    const currentDate = new Date(year, month, day);
    currentDate.setDate(currentDate.getDate() + days);

    const newDate = currentDate.getFullYear() + '-' + String(currentDate.getMonth() + 1).padStart(2, '0') + '-' + String(currentDate.getDate()).padStart(2, '0');

    datePicker.value = newDate;
    cargarCitasHoy(newDate);
};

// --- RENDER ---

function renderDashboard() {

    const tbody = document.getElementById("dashboard-table-body");
    const thead = document.querySelector(".table-wrapper table thead");
    const titleEl = document.getElementById("dashboard-title");
    if (!tbody || !thead || !titleEl) return;

    const term = document.getElementById("dashboard-search")?.value.toLowerCase() || "";
    const statusFilter = document.getElementById("filter-status")?.value || "";
    const roomFilter = document.getElementById("filter-room")?.value || "";
    const staffFilter = document.getElementById("filter-staff")?.value || "";
    const showPast = document.getElementById("show-past-citas")?.checked || false;

    // --- Determinar qué datos mostrar ---
    let dataToShow = [];
    let isGlobalSearch = state.searchMode && term.length > 0;

    if (isGlobalSearch) {
        // ... (keep global search logic)
        dataToShow = state.searchCitas;
        // ...
    } else {
        // ...
        // ...
        const now = new Date();
        dataToShow = state.citas.filter(c => {
            const cleanTermDigits = term.replace(/\D/g, '');
            const phoneDigits = String(c.tel || c.telefono || c.phone || c.movil || '').replace(/\D/g, '');
            const matchesTerm = (c.nombre || "").toLowerCase().includes(term) ||
                (c.servicio || "").toLowerCase().includes(term) ||
                (cleanTermDigits.length >= 3 && phoneDigits.includes(cleanTermDigits));
            const matchesStatus = statusFilter === "" || c.status === statusFilter || (statusFilter === "confirmada" && c.status === "finalizada");
            const matchesStaff = staffFilter === "" || c.terapeuta === staffFilter;

            // New Room Filter
            let matchesRoom = true;
            if (roomFilter) {
                // Map filter value to internal moduleType or source
                // In cargarCitasHoy we need to ensure we have the distinction
                matchesRoom = c.moduleType === roomFilter;
            }

            let isUpcoming = true;
            if (!showPast) {
                const datePicker = document.getElementById("dashboard-date-picker");
                const selectedDate = datePicker ? datePicker.value : new Date().toISOString().split('T')[0];

                // Construct local "today" string yyyy-mm-dd
                const now = new Date();
                const todayStr = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');

                if (selectedDate > todayStr) {
                    // Future date: Always upcoming
                    isUpcoming = true;
                } else if (selectedDate < todayStr) {
                    // Past date: Always past
                    isUpcoming = false;
                } else {
                    // Today: Check time
                    const appointmentHour = parseInt(c.hora.split(':')[0]);
                    const appointmentMin = parseInt(c.hora.split(':')[1]);
                    const totalApptMin = appointmentHour * 60 + appointmentMin;
                    const totalNowMin = now.getHours() * 60 + now.getMinutes();
                    // Margin of 60 mins? Or strictly passed? User likely wants to see recent ones.
                    // Existing logic had +60. Let's keep it or refine.
                    if (totalNowMin > (totalApptMin + 60)) isUpcoming = false;
                }
            }
            return matchesTerm && matchesStatus && matchesStaff && matchesRoom && isUpcoming;
        });
    }

    // Sincronizar encabezados de tabla con modo de búsqueda
    const theadEl = document.getElementById("dashboard-table-head");
    if (theadEl) {
        if (isGlobalSearch) {
            theadEl.innerHTML = `
                <tr style="background: #f8fafc;">
                    <th class="col-id" style="font-size: 0.8rem; color: #64748b;">ID</th>
                    <th class="col-fecha" style="font-size: 0.8rem; color: #64748b;">FECHA</th>
                    <th class="col-hora" style="font-size: 0.8rem; color: #64748b;">HORA</th>
                    <th class="col-cliente" style="font-size: 0.8rem; color: #64748b;">CLIENTE</th>
                    <th class="col-servicio" style="font-size: 0.8rem; color: #64748b;">SERVICIO</th>
                    <th class="col-sala" style="font-size: 0.8rem; color: #64748b;">SALA</th>
                    <th class="col-estado" style="font-size: 0.8rem; color: #64748b;">ESTADO</th>
                    <th class="col-acciones" style="font-size: 0.8rem; color: #64748b;">ACCIONES</th>
                </tr>`;
        } else {
            theadEl.innerHTML = `
                <tr style="background: #f8fafc;">
                    <th class="col-id" style="font-size: 0.8rem; color: #64748b;">ID</th>
                    <th class="col-hora" style="font-size: 0.8rem; color: #64748b;">HORA</th>
                    <th class="col-cliente" style="font-size: 0.8rem; color: #64748b;">CLIENTE</th>
                    <th class="col-servicio" style="font-size: 0.8rem; color: #64748b;">SERVICIO</th>
                    <th class="col-sala" style="font-size: 0.8rem; color: #64748b;">SALA</th>
                    <th class="col-terapeuta" style="font-size: 0.8rem; color: #64748b;">TERAPEUTA</th>
                    <th class="col-estado" style="font-size: 0.8rem; color: #64748b;">ESTADO</th>
                    <th class="col-acciones" style="font-size: 0.8rem; color: #64748b;">ACCIONES</th>
                </tr>`;
        }
    }

    // Actualizar contador
    const countEl = document.getElementById("stat-reservas-pendientes");
    if (countEl && !isGlobalSearch) countEl.textContent = dataToShow.length;

    if (dataToShow.length === 0) {
        tbody.innerHTML = `<tr><td colspan="8" class="muted" style="text-align:center; padding: 40px;">No hay resultados</td></tr>`;
        return;
    }

    const nowRef = new Date();
    const todayRefStr = nowRef.getFullYear() + '-' + String(nowRef.getMonth() + 1).padStart(2, '0') + '-' + String(nowRef.getDate()).padStart(2, '0');
    const nowRefMin = nowRef.getHours() * 60 + nowRef.getMinutes();

    const isAppointmentPast = (c) => {
        const f = String(c.fecha || '');
        if (!f) return false;
        if (f < todayRefStr) return true;
        if (f > todayRefStr) return false;
        const [hh, mm] = String(c.hora || '00:00').split(':').map(Number);
        if (isNaN(hh)) return false;
        return (hh * 60 + (mm || 0)) < nowRefMin;
    };

    const renderAppointmentRow = (c) => {
        // Determine service name to display
        let rawSvc = c.servicio || c.service || '—';
        if (rawSvc === '—' && c.moduleType === 'spa') {
            rawSvc = 'Circuito Spa';
        }
        const itemSvc = c.service_item ? String(c.service_item).trim() : '';
        const packLabel = String(c.pack_origen || c.parent_service || c.pack_name || '').trim();
        let serviceName = rawSvc;
        if (itemSvc && packLabel && itemSvc.toLowerCase() !== packLabel.toLowerCase()) {
            const cleanPack = packLabel.replace(/^PACK\s*[-–—:]\s*/i, '').trim();
            serviceName = `${itemSvc} <span style="display:inline-block; font-size:0.68rem; color:#b45309; background:#fffbeb; border:1px solid #fde68a; padding:1px 6px; border-radius:4px; margin-left:6px; font-weight:600; vertical-align:middle;"><i class="fas fa-layer-group"></i> PACK · ${cleanPack}</span>`;
        } else if (packLabel && rawSvc.toLowerCase() !== packLabel.toLowerCase() && (c.is_pack_element || c.parent_id)) {
            const cleanPack = packLabel.replace(/^PACK\s*[-–—:]\s*/i, '').trim();
            serviceName = `${rawSvc} <span style="display:inline-block; font-size:0.68rem; color:#b45309; background:#fffbeb; border:1px solid #fde68a; padding:1px 6px; border-radius:4px; margin-left:6px; font-weight:600; vertical-align:middle;"><i class="fas fa-layer-group"></i> PACK · ${cleanPack}</span>`;
        }

        // Determine room/sala name
        let roomName = c.roomVisual || c.sala || c.roomCode || c.espacio || '';
        if (!roomName && c.moduleType) {
            const roomNames = {
                'spa': 'SPA',
                'cabina': c.sala ? (c.sala.charAt(0).toUpperCase() + c.sala.slice(1)) : 'Cabina',
                'cabinas': c.sala || 'Cabina',
                'suite': 'Suite Spa',
                'panacea': 'Panacea',
                'vip': 'VIP',
                'peluqueria': 'Peluquería',
                'gym': 'Gimnasio',
                'complementos': 'Complementos'
            };
            roomName = roomNames[c.moduleType] || c.moduleType.toUpperCase();
        }

        // Determine if No-Show handling should be shown
        const isConfirmed = c.status === 'confirmada';
        const isNoShow = c.no_show === true || c.status === 'no_show';
        const statusIcon = getStatusIcon(isNoShow ? 'no_show' : c.status);

        // Robust check for total price (handle precio_total, precio, importe, total, precio_pax * pax)
        const rawTotal = c.precio_total ?? c.precio ?? c.total ?? c.importe ?? c.precioTotal ?? c.payment?.total;
        let totalPrice = parseFloat(rawTotal);
        if (isNaN(totalPrice)) {
            const pPax = parseFloat(c.precio_pax || 0);
            const paxCount = parseInt(c.pax || 1, 10);
            totalPrice = (pPax > 0 && paxCount > 0) ? (pPax * paxCount) : 0;
        }
        // Preservar precio exacto de reserva guardada (si es 0€, se respeta estrictamente)

        // Robust check for paid amount / balance
        let paid = 0;
        const estadoPagoLower = String(c.estado_pago || '').toLowerCase().trim();

        // Normalización inteligente y robusta del canal / origen
        let rawOrigen = (c.origen || c.origin || c.channel || c.canal || '').toLowerCase().trim();
        const bonoCode = (c.bono || c.num_bono || c.voucher || c.localizador || '').trim();
        const isSocio = (c.nombre && /socio|socia/i.test(c.nombre)) || (c.observaciones && /socio|socia/i.test(c.observaciones)) || rawOrigen === 'socio';

        let origen = 'particular';
        if (rawOrigen.includes('hotel') && (rawOrigen.includes('no') || rawOrigen.includes('not'))) {
            origen = 'hotel_no_inc';
        } else if (rawOrigen.includes('hotel')) {
            origen = 'hotel_inc';
        } else if (rawOrigen.includes('groupon')) {
            origen = 'groupon';
        } else if (rawOrigen.includes('smartbox')) {
            origen = 'smartbox';
        } else if (rawOrigen.includes('wonderbox')) {
            origen = 'wonderbox';
        } else if (rawOrigen.includes('ego')) {
            origen = 'ego';
        } else if (rawOrigen.includes('bono') || rawOrigen.includes('voucher') || !!bonoCode) {
            origen = 'bono';
        } else if (rawOrigen === 'sin_cargo' || c.sin_cargo === true) {
            origen = 'sin_cargo';
        } else if (rawOrigen) {
            origen = rawOrigen;
        }

        const isVoucherOrHotel = ['hotel_inc', 'bono', 'smartbox', 'wonderbox', 'ego', 'groupon'].includes(origen);

        // Preservar precio exacto de reserva guardada (si es 0€, se respeta estrictamente)

        const hasRealPayment = (c.payment && typeof c.payment.paid === 'number' && c.payment.paid > 0);
        const isPayGoldPaid = (c.paygold_status === 'COBRADO' || c.paygold_status === 'PAGADO' || !!c.paygold_auth);

        if (hasRealPayment) {
            paid = parseFloat(c.payment.paid);
        } else if (isPayGoldPaid) {
            paid = parseFloat(c.paygold_amount || c.precio_total || totalPrice);
        } else if (c.payment && typeof c.payment.paid === 'number' && c.payment.paid === 0 && totalPrice > 0) {
            // Si el bloque de control de pago registra explícitamente 0€ abonados, NO inventar que está pagado
            paid = 0;
        } else if (estadoPagoLower === 'pagado') {
            paid = totalPrice;
        } else if (estadoPagoLower === 'pendiente') {
            paid = parseFloat(c.payment?.paid || c.paid_amount || c.importe_pagado || 0) || 0;
        } else if (c.pagado === true && !['particular', 'venta_local'].includes(origen)) {
            paid = totalPrice;
        } else {
            const possiblePaid = [
                c.payment?.paid,
                c.paid_amount,
                c.importe_pagado,
                (typeof c.pagado === 'number' ? c.pagado : null)
            ];
            const foundPaid = possiblePaid.find(v => v !== null && v !== undefined && !isNaN(parseFloat(v)));
            paid = foundPaid !== undefined ? parseFloat(foundPaid) : 0;
        }

        const balanceAmount = Math.max(0, totalPrice - paid);
        const hasBalance = balanceAmount > 0.05 && !isVoucherOrHotel;
        const hasPayGold = !!(c.payment_link || c.paygold_link || c.paygold_order);

        // 8. PAQUETE / PACK ORIGEN (Tratamiento incluido dentro de un paquete)
        const packOriginName = c.pack_origen || c.parent_service || c.pack_name
            || (c.is_pack_element && c.parent_name)
            || ((window.SpaServiceCatalog && typeof window.SpaServiceCatalog.findParentPacks === 'function')
                ? window.SpaServiceCatalog.findParentPacks(c.servicio, window.allServices || [], window.SPA_PACKS_REGISTRY)[0]
                : null);
        const isPackIncluded = !isVoucherOrHotel && !!(c.is_pack_element || c.parent_id || c.pack_origen || (totalPrice === 0 && packOriginName));

        let paymentBadgeHtml = '';

        // 1. HOTEL - INCLUIDO (Azul Real)
        if (origen === 'hotel_inc') {
            paymentBadgeHtml = `
                <span title="Hotel: Incluido en estancia (${c.hotel || 'Cumbria'} ${c.hab ? 'Hab ' + c.hab : ''})" style="display:inline-flex; align-items:center; gap:4px; background:#eff6ff; color:#1d4ed8; border:1px solid #93c5fd; padding:3px 8px; border-radius:6px; font-size:0.7rem; font-weight:700; white-space:nowrap;">
                    <i class="fas fa-hotel" style="color:#2563eb;"></i> HOTEL INC.
                </span>`;
        }
        // 2. HOTEL - NO INCLUIDO (Púrpura)
        else if (origen === 'hotel_no_inc') {
            const hasPend = balanceAmount > 0.05;
            const pendText = hasPend ? ` ${balanceAmount.toFixed(0)}€` : ' (PAGADO)';
            paymentBadgeHtml = `
                <span title="Hotel: NO incluido en estancia (${c.hotel || 'Cumbria'} ${c.hab ? 'Hab ' + c.hab : ''})${hasPend ? ' - Pendiente: ' + balanceAmount.toFixed(2) + '€' : ' - Pagado'}" style="display:inline-flex; align-items:center; gap:4px; background:#f5f3ff; color:#6d28d9; border:1px solid #c4b5fd; padding:3px 8px; border-radius:6px; font-size:0.7rem; font-weight:700; white-space:nowrap;">
                    <i class="fas fa-bed" style="color:#7c3aed;"></i> HOT. NO INC.${pendText}
                </span>`;
        }
        // 3. BONO SPA (INTERNO - Azul Suave)
        else if (origen === 'bono') {
            const bonoNum = bonoCode ? ` · ${bonoCode}` : '';
            paymentBadgeHtml = `
                <span title="Bono Spa Cumbria${bonoNum}" style="display:inline-flex; align-items:center; gap:4px; background:#eff6ff; color:#1d4ed8; border:1px solid #bfdbfe; padding:3px 8px; border-radius:6px; font-size:0.7rem; font-weight:700; white-space:nowrap;">
                    <i class="fas fa-ticket-alt" style="color:#2563eb;"></i> BONO
                </span>`;
        }
        // 4. GROUPON (Verde Intenso)
        else if (origen === 'groupon') {
            paymentBadgeHtml = `
                <span title="Plataforma Groupon" style="display:inline-flex; align-items:center; gap:4px; background:#f0fdf4; color:#15803d; border:1px solid #86efac; padding:3px 8px; border-radius:6px; font-size:0.7rem; font-weight:700; white-space:nowrap;">
                    <i class="fas fa-tag" style="color:#16a34a;"></i> GROUPON
                </span>`;
        }
        // 5. SMARTBOX (Naranja)
        else if (origen === 'smartbox') {
            paymentBadgeHtml = `
                <span title="Cofre Regalo Smartbox" style="display:inline-flex; align-items:center; gap:4px; background:#fff7ed; color:#c2410c; border:1px solid #fdba74; padding:3px 8px; border-radius:6px; font-size:0.7rem; font-weight:700; white-space:nowrap;">
                    <i class="fas fa-gift" style="color:#ea580c;"></i> SMARTBOX
                </span>`;
        }
        // 6. WONDERBOX (Amarillo Dorado)
        else if (origen === 'wonderbox') {
            paymentBadgeHtml = `
                <span title="Cofre Regalo Wonderbox" style="display:inline-flex; align-items:center; gap:4px; background:#fefce8; color:#a16207; border:1px solid #fde047; padding:3px 8px; border-radius:6px; font-size:0.7rem; font-weight:700; white-space:nowrap;">
                    <i class="fas fa-box-open" style="color:#ca8a04;"></i> WONDERBOX
                </span>`;
        }
        // 7. EGO EXPERIENCIAS (Rosa Fucsia)
        else if (origen === 'ego') {
            paymentBadgeHtml = `
                <span title="Cofre Regalo Ego Experiencias" style="display:inline-flex; align-items:center; gap:4px; background:#fdf2f8; color:#be185d; border:1px solid #f472b6; padding:3px 8px; border-radius:6px; font-size:0.7rem; font-weight:700; white-space:nowrap;">
                    <i class="fas fa-star" style="color:#db2777;"></i> EGO EXP.
                </span>`;
        }
        // 8. PAQUETE / PACK ORIGEN
        else if (isPackIncluded) {
            const packTitle = String(packOriginName || 'Pack multiservicio').replace(/^PACK\s*[-–—:]\s*/i, '').trim() || 'Pack multiservicio';
            // Estado de pago del pack completo: el precio y los pagos están en el documento principal
            const packKey = c.parent_id || '';
            const packRows = packKey
                ? dataToShow.filter(x => x.status !== 'anulada' && (x.parent_id === packKey || x.id === packKey))
                : [c];
            if (!packRows.includes(c)) packRows.push(c);
            let packTotal = 0, packPaid = 0, packHasLink = false;
            packRows.forEach(x => {
                const t = parseFloat(x.precio_total ?? x.precio ?? x.total ?? x.importe ?? x.payment?.total ?? 0) || 0;
                let p = 0;
                if (x.payment && typeof x.payment.paid === 'number') p = x.payment.paid;
                else if (x.paygold_status === 'COBRADO' || x.paygold_status === 'PAGADO' || !!x.paygold_auth) p = parseFloat(x.paygold_amount || t) || 0;
                else if (String(x.estado_pago || '').toLowerCase().trim() === 'pagado') p = t;
                else p = parseFloat(x.paid_amount || x.importe_pagado || 0) || 0;
                packTotal += t;
                packPaid += p;
                if (x.payment_link || x.paygold_link || x.paygold_order) packHasLink = true;
            });
            const packPend = Math.max(0, packTotal - packPaid);
            let packPayHtml = '';
            if (packTotal > 0.05 && packPend <= 0.05) {
                packPayHtml = `<span title="Pack abonado: ${packPaid.toFixed(2)}€ (100% Pagado)" style="display:inline-flex; align-items:center; gap:4px; background:#ecfdf5; color:#047857; border:1px solid #a7f3d0; padding:3px 8px; border-radius:6px; font-size:0.7rem; font-weight:700; white-space:nowrap;"><i class="fas fa-check-circle" style="color:#10b981;"></i> PAGADO</span>`;
            } else if (packTotal > 0.05 && packPaid > 0.05) {
                packPayHtml = `<span title="Pack: pagado ${packPaid.toFixed(2)}€ - Pendiente ${packPend.toFixed(2)}€" style="display:inline-flex; align-items:center; gap:4px; background:#fff7ed; color:#c2410c; border:1px solid #fed7aa; padding:3px 8px; border-radius:6px; font-size:0.7rem; font-weight:700; white-space:nowrap;"><i class="fas fa-adjust" style="color:#f97316;"></i> PARCIAL ${packPend.toFixed(0)}€</span>`;
            } else if (packTotal > 0.05 && packHasLink) {
                packPayHtml = `<span title="Pack: enlace PayGold enviado - Pendiente ${packPend.toFixed(2)}€" style="display:inline-flex; align-items:center; gap:4px; background:#fffbeb; color:#b45309; border:1px solid #fde68a; padding:3px 8px; border-radius:6px; font-size:0.7rem; font-weight:700; white-space:nowrap;"><i class="fas fa-credit-card" style="color:#d97706;"></i> PAYGOLD ${packPend.toFixed(0)}€</span>`;
            } else if (packTotal > 0.05) {
                packPayHtml = `<span title="Pack pendiente de pago: ${packPend.toFixed(2)}€" style="display:inline-flex; align-items:center; gap:4px; background:#fef2f2; color:#b91c1c; border:1px solid #fecaca; padding:3px 8px; border-radius:6px; font-size:0.7rem; font-weight:700; white-space:nowrap;"><i class="fas fa-clock" style="color:#ef4444;"></i> PENDIENTE ${packPend.toFixed(0)}€</span>`;
            }
            paymentBadgeHtml = `
                <span title="Tratamiento incluido en paquete: ${packTitle}" style="display:inline-flex; align-items:center; gap:4px; background:#fff7ed; color:#c2410c; border:1px solid #fed7aa; padding:3px 8px; border-radius:6px; font-size:0.7rem; font-weight:700; white-space:nowrap;">
                    <i class="fas fa-box" style="color:#ea580c;"></i> PACK · ${packTitle}
                </span>`
            if (packPayHtml) {
                paymentBadgeHtml = `<span style="display:inline-flex; flex-wrap:wrap; gap:4px; justify-content:center;">${paymentBadgeHtml}${packPayHtml}</span>`;
            }
        }
        // 9. SIN CARGO / GRATUITA (solo explícito con sin_cargo o autorización)
        else if (c.sin_cargo === true || origen === 'sin_cargo' || !!(c.sin_cargo_autorizado || c.autorizado_por)) {
            const authName = c.sin_cargo_autorizado || c.autorizado_por || '';
            paymentBadgeHtml = `
                <span title="Reserva Sin Cargo / Gratuita${authName ? ' - Autorizado por: ' + authName : ''}" style="display:inline-flex; align-items:center; gap:4px; background:#fef3c7; color:#92400e; border:1px solid #fcd34d; padding:3px 8px; border-radius:6px; font-size:0.7rem; font-weight:700; white-space:nowrap;">
                    <i class="fas fa-gift" style="color:#d97706;"></i> SIN CARGO${authName ? ' · ' + authName : ''}
                </span>`;
        }
        // 9.5 SOCIO CUMBRIA (Socio/a del club Cumbria - Cuota de socio)
        else if (isSocio) {
            paymentBadgeHtml = `
                <span title="Cliente Socio/a Club Cumbria (Cuota de socio)" style="display:inline-flex; align-items:center; gap:4px; background:#f0fdf4; color:#166534; border:1px solid #bbf7d0; padding:3px 8px; border-radius:6px; font-size:0.7rem; font-weight:700; white-space:nowrap;">
                    <i class="fas fa-id-card" style="color:#16a34a;"></i> SOCIO
                </span>`;
        }
        // 10. PAGADO (100% Pagado)
        else if (!hasBalance && totalPrice > 0) {
            paymentBadgeHtml = `
                <span title="Total abonado: ${paid.toFixed(2)}€ (100% Pagado)" style="display:inline-flex; align-items:center; gap:4px; background:#ecfdf5; color:#047857; border:1px solid #a7f3d0; padding:3px 8px; border-radius:6px; font-size:0.7rem; font-weight:700; white-space:nowrap;">
                    <i class="fas fa-check-circle" style="color:#10b981;"></i> PAGADO
                </span>`;
        }
        // 11. PAYGOLD PENDIENTE
        else if (hasBalance && hasPayGold) {
            paymentBadgeHtml = `
                <span title="Enlace Redsys PayGold generado - Pendiente de pago (${balanceAmount.toFixed(2)}€)" style="display:inline-flex; align-items:center; gap:4px; background:#fffbeb; color:#b45309; border:1px solid #fde68a; padding:3px 8px; border-radius:6px; font-size:0.7rem; font-weight:700; white-space:nowrap;">
                    <i class="fas fa-credit-card" style="color:#d97706;"></i> PAYGOLD ${balanceAmount.toFixed(0)}€
                </span>`;
        }
        // 12. PAGO PARCIAL
        else if (hasBalance && paid > 0) {
            paymentBadgeHtml = `
                <span title="Pagado: ${paid.toFixed(2)}€ - Pendiente: ${balanceAmount.toFixed(2)}€" style="display:inline-flex; align-items:center; gap:4px; background:#fff7ed; color:#c2410c; border:1px solid #fed7aa; padding:3px 8px; border-radius:6px; font-size:0.7rem; font-weight:700; white-space:nowrap;">
                    <i class="fas fa-adjust" style="color:#f97316;"></i> PARCIAL ${balanceAmount.toFixed(0)}€
                </span>`;
        }
        // 13. PENDIENTE (TOTAL)
        else if (hasBalance) {
            paymentBadgeHtml = `
                <span title="Pendiente de pago: ${balanceAmount.toFixed(2)}€" style="display:inline-flex; align-items:center; gap:4px; background:#fef2f2; color:#b91c1c; border:1px solid #fecaca; padding:3px 8px; border-radius:6px; font-size:0.7rem; font-weight:700; white-space:nowrap;">
                    <i class="fas fa-clock" style="color:#ef4444;"></i> PENDIENTE ${balanceAmount.toFixed(0)}€
                </span>`;
        }

        const clientTel = c.tel || c.telefono || '';
        const payUrl = c.payment_link || c.paygold_link || '';
        const isPastRow = isAppointmentPast(c);
        const isTodaySearchRow = isGlobalSearch && String(c.fecha || '') === todayRefStr;
        const rowStateClass = isPastRow
            ? 'dash-row-past'
            : (isGlobalSearch ? (isTodaySearchRow ? 'dash-row-today' : 'dash-row-future') : '');
        const fechaBadgeHtml = isGlobalSearch
            ? (isPastRow
                ? `<div style="margin-top:3px;"><span class="dash-badge-past">PASADA</span></div>`
                : (isTodaySearchRow
                    ? `<div style="margin-top:3px;"><span style="display:inline-block; font-size:0.65rem; font-weight:700; padding:1px 6px; border-radius:4px; background:#dbeafe; color:#1d4ed8; border:1px solid #bfdbfe;">HOY</span></div>`
                    : `<div style="margin-top:3px;"><span style="display:inline-block; font-size:0.65rem; font-weight:700; padding:1px 6px; border-radius:4px; background:#d1fae5; color:#047857; border:1px solid #a7f3d0;">FUTURA</span></div>`))
            : '';
        const horaPastBadgeHtml = (!isGlobalSearch && isPastRow)
            ? `<div style="margin-top:2px;"><span class="dash-badge-past">PASADA</span></div>`
            : '';

        return `
            <tr class="${rowStateClass}" style="${isNoShow ? 'opacity: 0.5;' : ''} vertical-align: middle;">
                <td class="col-id" style="vertical-align: middle; font-size:0.8rem; color:#666; text-align:left;">${c.res_id || c.id.substr(0, 4)}</td>
                ${isGlobalSearch ? `<td class="col-fecha" style="vertical-align: middle; font-size:0.8rem; text-align:center; font-weight:${isPastRow ? '500' : '700'}; color:${isPastRow ? '#64748b' : '#0f172a'};">${formatDateES(c.fecha)}${fechaBadgeHtml}</td>` : ''}
                <td class="col-hora" style="vertical-align: middle; font-weight:bold; color:var(--accent); text-align:center;">${c.hora}${horaPastBadgeHtml}</td>
                <td class="col-cliente" style="vertical-align: middle; text-align:left; ${isNoShow ? 'text-decoration: line-through;' : ''}">${c.nombre}</td>
                <td class="col-servicio" style="vertical-align: middle; text-align:left;">${serviceName}</td>
                <td class="col-sala" style="vertical-align: middle; font-size:0.8rem; color:#64748b; text-align:left;">${roomName}</td>
                ${!isGlobalSearch ? `<td class="col-terapeuta" style="vertical-align: middle; text-align:left;">${c.terapeuta || '—'}</td>` : ''}
                <td class="col-estado" style="vertical-align: middle; text-align: center; white-space: nowrap;">
                    <div style="display:inline-flex; align-items:center; justify-content:center; gap:6px; vertical-align: middle;">
                        ${statusIcon}
                        ${paymentBadgeHtml}
                    </div>
                </td>
                <td class="col-acciones" style="vertical-align: middle; text-align:center; white-space: nowrap;">
                    <div style="display:inline-flex; align-items:center; justify-content:center; gap:5px;">
                        ${isConfirmed && !isNoShow && !c.attended ? `
                            <button class="btn-icon" title="Marcar reserva confirmada por cliente" onclick="markAttendance('${c.id}', '${c.moduleType}')" style="color:#ffffff; background:#f97316; border:2px solid #c2410c; border-radius:6px; padding:4px 8px; box-shadow:0 2px 6px rgba(249,115,22,0.5);">
                                <i class="fas fa-user-check"></i>
                            </button>
                        ` : (c.attended && !isNoShow ? `
                            <button class="btn-icon" title="Reserva confirmada por cliente - Desmarcar" onclick="unmarkAttendance('${c.id}', '${c.moduleType}')" style="color:#ffffff; background:#059669; border:2px solid #065f46; border-radius:6px; padding:4px 8px; box-shadow:0 2px 6px rgba(5,150,105,0.5);">
                                <i class="fas fa-check-double"></i>
                            </button>
                        ` : (isNoShow ? `
                            <button class="btn-icon" title="Desmarcar No Show" onclick="unmarkNoShow('${c.id}', '${c.moduleType}')" style="color:#6b7280;">
                                <i class="fas fa-undo"></i>
                            </button>
                        ` : ''))}
                        ${clientTel ? `
                            <button class="btn-icon" title="${hasPayGold && hasBalance ? 'Enviar enlace PayGold por WhatsApp' : 'Enviar confirmación WhatsApp'}" onclick="sendWhatsAppConfirmation('${c.id}', '${clientTel}', '${(c.nombre || '').replace(/'/g, "\\'")}', '${c.fecha}', '${c.hora}', '${c.moduleType}', '${payUrl}', ${balanceAmount}, '${(c.servicio || serviceName || '').replace(/'/g, "\\'")}', ${c.pax || 1})" style="color:#25D366;">
                                <i class="fab fa-whatsapp" style="font-size:1.1rem;"></i>
                                ${c.whatsappSent ? '<i class="fas fa-check-circle" style="font-size:0.6rem; color:green; vertical-align:top;"></i>' : ''}
                            </button>
                        ` : ''}
                        ${isConfirmed && !isNoShow ? `
                            <button class="btn-icon" title="Marcar No Show" onclick="markAsNoShow('${c.id}', '${c.moduleType}')" style="color:#94a3b8; font-size:0.8rem;">
                                <i class="fas fa-user-times"></i>
                            </button>
                        ` : ''}
                        <button class="btn-icon" title="Ver detalles y control de pago" onclick="goToReservationDetail('${c.id}', '${c.moduleType}')">
                            <i class="fas fa-eye"></i>
                        </button>
                    </div>
                </td>
            </tr>`;
    };

    if (isGlobalSearch) {
        // Las anuladas no son próximas ni pasadas: van en su propio grupo al final
        const isAnulada = c => ['anulada', 'anulado', 'cancelada', 'cancelado', 'cancelled'].includes(String(c.status || c.estado || '').toLowerCase());
        const anuladaRows = dataToShow
            .filter(isAnulada)
            .sort((a, b) => (b.fecha || '').localeCompare(a.fecha || '') || (b.hora || '').localeCompare(a.hora || ''));
        dataToShow = dataToShow.filter(c => !isAnulada(c));
        const upcomingRows = dataToShow
            .filter(c => !isAppointmentPast(c))
            .sort((a, b) => (a.fecha || '').localeCompare(b.fecha || '') || (a.hora || '').localeCompare(b.hora || ''));
        const pastRows = dataToShow
            .filter(c => isAppointmentPast(c))
            .sort((a, b) => (b.fecha || '').localeCompare(a.fecha || '') || (b.hora || '').localeCompare(a.hora || ''));

        let html = '';
        if (upcomingRows.length > 0) {
            html += `
                <tr>
                    <td colspan="8" style="background: #ecfdf5; color: #065f46; font-weight: 700; font-size: 0.78rem; padding: 8px 14px; border-top: 2px solid #10b981; border-bottom: 1px solid #a7f3d0; letter-spacing: 0.04em;">
                        <i class="fas fa-calendar-check" style="margin-right: 6px; color: #059669;"></i> PRÓXIMAS / FUTURAS (${upcomingRows.length})
                    </td>
                </tr>
                ${upcomingRows.map(renderAppointmentRow).join('')}`;
        }
        if (pastRows.length > 0) {
            html += `
                <tr>
                    <td colspan="8" style="background: #f1f5f9; color: #475569; font-weight: 700; font-size: 0.78rem; padding: 8px 14px; border-top: 2px solid #94a3b8; border-bottom: 1px solid #cbd5e1; letter-spacing: 0.04em;">
                        <i class="fas fa-history" style="margin-right: 6px; color: #64748b;"></i> PASADAS (${pastRows.length})
                    </td>
                </tr>
                ${pastRows.map(renderAppointmentRow).join('')}`;
        }
        if (anuladaRows.length > 0) {
            html += `
                <tr>
                    <td colspan="8" style="background: #fef2f2; color: #991b1b; font-weight: 700; font-size: 0.78rem; padding: 8px 14px; border-top: 2px solid #f87171; border-bottom: 1px solid #fecaca; letter-spacing: 0.04em;">
                        <i class="fas fa-ban" style="margin-right: 6px; color: #dc2626;"></i> ANULADAS (${anuladaRows.length})
                    </td>
                </tr>
                ${anuladaRows.map(renderAppointmentRow).join('')}`;
        }
        tbody.innerHTML = html;
    } else {
        tbody.innerHTML = dataToShow.map(renderAppointmentRow).join('');
    }
}

function formatDateES(isoStr) {
    if (!isoStr) return "-";
    const parts = isoStr.split('-');
    if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`;
    return isoStr;
}

window.renderDashboard = renderDashboard;

function getStatusIcon(status) {
    switch (status) {
        case 'confirmada':
            return '<i class="fas fa-check-circle" title="Confirmada" style="color: #10b981; font-size: 1.1rem;"></i>';
        case 'finalizada':
            return '<i class="fas fa-flag-checkered" title="Finalizada" style="color: #6366f1; font-size: 1.1rem;"></i>';
        case 'anulada':
            return '<i class="fas fa-times-circle" title="Anulada" style="color: #ef4444; font-size: 1.1rem;"></i>';
        case 'no_show':
            return '<i class="fas fa-user-slash" title="No Show" style="color: #f59e0b; font-size: 1.1rem;"></i>';
        case 'pendiente':
            return '<i class="fas fa-clock" title="Pendiente" style="color: #f97316; font-size: 1.1rem;"></i>';
        default:
            return '<i class="fas fa-question-circle" title="' + status + '" style="color: #94a3b8; font-size: 1.1rem;"></i>';
    }
}

let _dashboardSearchTimer = null;
let _allReservasCache = null;
let _allReservasCacheTime = 0;
const GLOBAL_SEARCH_CACHE_TTL_MS = 120000; // 2 minutos

function normalizeSearchStr(str) {
    return String(str || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();
}

window.handleDashboardSearch = function (val) {
    const clean = (val || '').trim();
    clearTimeout(_dashboardSearchTimer);

    if (clean.length < 3) {
        state.searchMode = false;
        state.searchCitas = [];
        renderDashboard();
        return;
    }

    _dashboardSearchTimer = setTimeout(() => {
        buscarReservasGlobal(clean, false);
    }, 300);
};

async function buscarReservasGlobal(term, forceRefresh = false) {
    const cleanTerm = (term || '').trim();
    if (!cleanTerm || cleanTerm.length < 3) {
        state.searchMode = false;
        state.searchCitas = [];
        renderDashboard();
        return;
    }

    const tbody = document.getElementById("dashboard-table-body");
    const nowMs = Date.now();
    const cacheValid = !forceRefresh && _allReservasCache && (nowMs - _allReservasCacheTime < GLOBAL_SEARCH_CACHE_TTL_MS);

    if (!cacheValid && tbody) {
        tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding: 40px;"><i class="fas fa-spinner fa-spin"></i> Buscando en todo el historial (pasadas y futuras)...</td></tr>`;
    }

    try {
        if (!cacheValid) {
            const collections = [
                "reservas_spa", "reservas_suite", "reservas_panacea", "reservas_vip",
                "reservas_peluqueria", "reservas_gimnasio", "reservas_complementos",
                "reservas_cabinas", "reservas_cabina1", "reservas_cabina2", "reservas_cabina3"
            ];

            const snapshots = await Promise.all(collections.map(col => db.collection(col).get()));
            const allDocs = [];

            snapshots.forEach((snap, index) => {
                const col = collections[index];
                let moduleType = 'spa';
                if (col === 'reservas_suite') moduleType = 'suite';
                else if (col === 'reservas_panacea') moduleType = 'panacea';
                else if (col === 'reservas_vip') moduleType = 'vip';
                else if (col === 'reservas_peluqueria') moduleType = 'peluqueria';
                else if (col === 'reservas_gimnasio') moduleType = 'gym';
                else if (col === 'reservas_complementos') moduleType = 'complementos';
                else if (col === 'reservas_cabinas') moduleType = 'cabinas';
                else if (col === 'reservas_cabina1') moduleType = 'cabina1';
                else if (col === 'reservas_cabina2') moduleType = 'cabina2';
                else if (col === 'reservas_cabina3') moduleType = 'cabina3';

                snap.forEach(doc => {
                    const data = doc.data();
                    allDocs.push({ id: doc.id, moduleType, ...data });
                });
            });

            _allReservasCache = allDocs;
            _allReservasCacheTime = nowMs;
        }

        const normTerm = normalizeSearchStr(cleanTerm);
        const termTokens = normTerm.split(/\s+/).filter(Boolean);
        const digitsTerm = cleanTerm.replace(/\D/g, '');

        const results = _allReservasCache.filter(item => {
            const normName = normalizeSearchStr(item.nombre || item.cliente || '');
            const normService = normalizeSearchStr(item.servicio || item.service || '');
            const normCode = normalizeSearchStr(item.res_id || item.id || item.bono || item.localizador || '');
            const rawPhone = String(item.tel || item.telefono || item.phone || item.movil || '');
            const phoneDigits = rawPhone.replace(/\D/g, '');

            // Coincidencia por teléfono (si el término tiene al menos 3 dígitos)
            if (digitsTerm.length >= 3 && phoneDigits.includes(digitsTerm)) {
                return true;
            }

            // Coincidencia por nombre (todos los tokens deben aparecer en el nombre)
            if (termTokens.length > 0 && termTokens.every(t => normName.includes(t))) {
                return true;
            }

            // Coincidencia por código de reserva / bono o servicio
            if (normCode.includes(normTerm) || normService.includes(normTerm)) {
                return true;
            }

            return false;
        });

        // Ordenar por fecha desc (futuras y más recientes primero), luego hora desc
        results.sort((a, b) => (b.fecha || '').localeCompare(a.fecha || '') || (b.hora || '').localeCompare(a.hora || ''));

        state.searchMode = true;
        state.searchCitas = results;
        renderDashboard();

    } catch (err) {
        console.error("Error en búsqueda global:", err);
        showToast("Error en búsqueda global", "error");
    }
}

// Pre-calentar iframes en segundo plano para apertura instantánea (<20ms) al consultar reservas
let _dashQuickFormsPrewarmed = false;
function prewarmDashboardQuickForms() {
    if (_dashQuickFormsPrewarmed) return;
    _dashQuickFormsPrewarmed = true;
    const frameSalas = document.getElementById('dashboard-quick-form-frame');
    const frameSpa = document.getElementById('dashboard-quick-form-frame-spa');
    if (frameSalas && (!frameSalas.src || frameSalas.src === 'about:blank' || frameSalas.src.endsWith('about:blank'))) {
        frameSalas.src = 'reservas-salas.html?type=cabinas&embedded=1&modal=1&prewarm=1&from=panel&_v=2.3.55';
    }
    if (frameSpa && (!frameSpa.src || frameSpa.src === 'about:blank' || frameSpa.src.endsWith('about:blank'))) {
        frameSpa.src = 'reservas-spa.html?embedded=1&modal=1&prewarm=1&from=panel&_v=2.3.55';
    }
}

// Navigate to reservation details (abre modal instantáneamente sobre el panel y al cerrar vuelve al panel)
function goToReservationDetail(resId, moduleType) {
    const cita = state.citas.find(c => c.id === resId) || (state.searchCitas || []).find(c => c.id === resId);
    if (!cita) return;

    const type = moduleType || cita.moduleType || 'spa';
    try {
        sessionStorage.setItem('quickEditReservationData', JSON.stringify(cita));
    } catch (e) {}

    let url = '';
    if (type === 'spa') {
        url = `reservas-spa.html?action=edit&id=${encodeURIComponent(cita.id)}&res_id=${encodeURIComponent(cita.id)}&date=${encodeURIComponent(cita.fecha)}&embedded=1&modal=1&from=panel`;
    } else if (['cabina1', 'cabina2', 'cabina3', 'cabinas'].includes(type)) {
        url = `reservas-salas.html?type=cabinas&action=edit&id=${encodeURIComponent(cita.id)}&res_id=${encodeURIComponent(cita.id)}&date=${encodeURIComponent(cita.fecha)}&embedded=1&modal=1&from=panel`;
    } else {
        url = `reservas-salas.html?type=${encodeURIComponent(type)}&action=edit&id=${encodeURIComponent(cita.id)}&res_id=${encodeURIComponent(cita.id)}&date=${encodeURIComponent(cita.fecha)}&embedded=1&modal=1&from=panel`;
    }

    openDashboardQuickForm(url, cita, type);
}

function openDashboardQuickForm(url, cita = null, type = 'spa') {
    const layer = document.getElementById('dashboard-quick-form-layer');
    const frameSalas = document.getElementById('dashboard-quick-form-frame');
    const frameSpa = document.getElementById('dashboard-quick-form-frame-spa');
    const loader = document.getElementById('dashboard-quick-form-loader');
    const isSpa = (type === 'spa');
    const activeFrame = (isSpa && frameSpa) ? frameSpa : frameSalas;
    const inactiveFrame = (isSpa && frameSpa) ? frameSalas : frameSpa;

    if (!layer || !activeFrame) {
        window.location.href = url.replace('&embedded=1&modal=1', '');
        return;
    }

    if (inactiveFrame) inactiveFrame.style.display = 'none';
    activeFrame.style.display = 'block';

    // Apertura instantánea (<20ms) si el iframe ya está pre-cargado en memoria
    try {
        if (cita && activeFrame.contentWindow && typeof activeFrame.contentWindow.openQuickEditDirectly === 'function' && activeFrame.contentWindow._gestSpaQuickModalReady) {
            if (loader) loader.style.display = 'none';
            layer.style.display = 'block';
            activeFrame.contentWindow.openQuickEditDirectly(cita, type);
            return;
        }
    } catch (e) {}

    if (loader) loader.style.display = 'flex';
    activeFrame.onload = null;
    activeFrame.src = url;
    layer.style.display = 'block';

    clearInterval(window._dashQfPoll);
    const started = Date.now();
    window._dashQfPoll = setInterval(() => {
        if (layer.style.display === 'none') return clearInterval(window._dashQfPoll);
        let visible = false;
        try {
            const m = activeFrame.contentDocument && activeFrame.contentDocument.getElementById('booking-modal');
            visible = !!(m && m.style.display && m.style.display !== 'none');
        } catch (e) { visible = true; }
        if (visible) {
            if (loader) loader.style.display = 'none';
            clearInterval(window._dashQfPoll);
        } else if (Date.now() - started > 12000) {
            clearInterval(window._dashQfPoll);
            if (loader) loader.style.display = 'none';
        }
    }, 40);
}

function closeDashboardQuickForm(refresh = false) {
    const layer = document.getElementById('dashboard-quick-form-layer');
    if (!layer || layer.style.display === 'none') return;
    layer.style.display = 'none';
    // Ocultar el modal interno sin destruir el iframe pre-calentado
    ['dashboard-quick-form-frame', 'dashboard-quick-form-frame-spa'].forEach(fid => {
        try {
            const f = document.getElementById(fid);
            const m = f && f.contentDocument && f.contentDocument.getElementById('booking-modal');
            if (m) m.style.display = 'none';
        } catch (e) {}
    });
    if (refresh) {
        const datePicker = document.getElementById("dashboard-date-picker");
        const currentDate = datePicker ? datePicker.value : '';
        setTimeout(() => cargarCitasHoy(currentDate), 100);
    }
}
window.closeDashboardQuickForm = closeDashboardQuickForm;

window.addEventListener('message', (event) => {
    const d = event.data;
    if (!d || typeof d !== 'object') return;
    const frameSalas = document.getElementById('dashboard-quick-form-frame');
    const frameSpa = document.getElementById('dashboard-quick-form-frame-spa');
    const isFromQuickFrame = (frameSalas && event.source === frameSalas.contentWindow) || (frameSpa && event.source === frameSpa.contentWindow);
    if (!isFromQuickFrame) return;
    if (d.type === 'GEST_SPA_RESERVATION_SUCCESS') {
        closeDashboardQuickForm(true);
    } else if (d.type === 'GEST_SPA_CLOSE_DRAWER') {
        closeDashboardQuickForm(!!d.refresh);
    }
});

window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        const layer = document.getElementById('dashboard-quick-form-layer');
        if (layer && layer.style.display !== 'none') {
            closeDashboardQuickForm(false);
        }
    }
});

window.sendWhatsAppConfirmation = async function (id, telefono, cliente, fecha, hora, moduleType, payUrl, balanceAmount, serviceName, pax) {
    const cleanTel = (typeof window.normalizeWhatsAppPhone === "function")
        ? window.normalizeWhatsAppPhone(telefono)
        : String(telefono || "").replace(/\D/g, "");
    if (!cleanTel || cleanTel.length < 9) {
        alert("No se detecta teléfono válido para este cliente.");
        return;
    }

    const citaObj = (state && Array.isArray(state.citas)) ? state.citas.find(c => c.id === id) : null;
    let texto = "";
    if (typeof window.buildReservationWhatsAppMessage === "function") {
        texto = window.buildReservationWhatsAppMessage({
            ...(citaObj || {}),
            context: "dashboardButton",
            cliente: cliente,
            servicio: serviceName || citaObj?.servicio || "Circuito Spa",
            fecha: fecha,
            hora: hora,
            pax: pax || citaObj?.pax || 1,
            payUrl: payUrl || citaObj?.payment_link || citaObj?.paygold_link || "",
            balanceAmount: typeof balanceAmount === "number" ? balanceAmount : undefined
        });
    } else if (payUrl && balanceAmount > 0.05 && typeof window.buildPayGoldCommercialMessage === "function") {
        texto = window.buildPayGoldCommercialMessage({
            clientName: cliente,
            serviceName: serviceName || "Circuito Spa",
            dateVal: fecha,
            timeVal: hora,
            amount: balanceAmount,
            paymentUrl: payUrl,
            pax: pax || 1
        });
    } else {
        const dateObj = new Date(fecha);
        const dateStr = !isNaN(dateObj.getTime()) ? dateObj.toLocaleDateString("es-ES", { day: "numeric", month: "long" }) : fecha;
        texto = `Hola ${cliente}, le recordamos su cita en Cumbria Bienestar el ${dateStr} a las ${hora}. Por favor confirme su asistencia. Gracias.`;
    }

    const encodedText = encodeURIComponent(texto);
    const waPhone = cleanTel.length === 9 ? `34${cleanTel}` : cleanTel;
    const url = `https://wa.me/${waPhone}?text=${encodedText}`;
    window.open(url, "_blank");

    // Marcar como enviado en la base de datos visualmente
    try {
        const collectionMap = {
            "spa": "reservas_spa",
            "suite": "reservas_suite",
            "panacea": "reservas_panacea",
            "vip": "reservas_vip",
            "peluqueria": "reservas_peluqueria"
        };
        const col = collectionMap[moduleType] || "reservas_spa";
        await db.collection(col).doc(id).update({ whatsappSent: true });

        // Actualizar estado local
        const cita = state.citas.find(c => c.id === id);
        if (cita) cita.whatsappSent = true;
        renderDashboard();

    } catch (e) {
        console.error("Error marcando whatsapp enviado", e);
    }
};

async function actualizarStatsInicio(selectedDate = null) {
    const today = new Date().toISOString().split('T')[0];
    const datePicker = document.getElementById("dashboard-date-picker");
    const targetDate = selectedDate || (datePicker && datePicker.value) || today;

    try {
        const cajaData = await window.obtenerDatosCajaDelDia(targetDate);

        // 1. Total Caja del Día
        const statCajaTotal = document.getElementById("stat-caja-total");
        if (statCajaTotal) statCajaTotal.textContent = formatCurrency(cajaData.totals.total);

        // 2. Efectivo
        const statCajaEfectivo = document.getElementById("stat-caja-efectivo");
        if (statCajaEfectivo) statCajaEfectivo.textContent = formatCurrency(cajaData.totals.efectivo);

        // 3. Tarjeta (TPV)
        const statCajaTarjeta = document.getElementById("stat-caja-tarjeta");
        if (statCajaTarjeta) statCajaTarjeta.textContent = formatCurrency(cajaData.totals.tarjeta);

        // 4. Pagos Pasarela (Redsys PayGold)
        const statPasarela = document.getElementById("stat-pagos-pasarela");
        if (statPasarela) statPasarela.textContent = formatCurrency(cajaData.totals.pasarela);

        // 5. Tienda Virtual (Online / WooCommerce)
        const statOnline = document.getElementById("stat-ventas-online");
        if (statOnline) statOnline.textContent = formatCurrency(cajaData.totals.tienda_virtual);

        // 6. Ventas Local (Efectivo + Tarjeta TPV)
        const statLocal = document.getElementById("stat-ventas-local");
        if (statLocal) statLocal.textContent = formatCurrency(cajaData.totals.ventas_local);

    } catch (err) {
        console.error("Error calculando métricas de caja en inicio:", err);
    }

    // --- Ocupación Suite / Panacea ---
    let suitePanaceaCount = 0;
    (state.citas || []).filter(c => c.status === 'confirmada' && (c.moduleType === 'suite' || c.moduleType === 'panacea')).forEach(c => {
        suitePanaceaCount++;
    });
    // Base 24 slots (12 cada sala aprox)
    const elSuitePanacea = document.getElementById("stat-ocup-suite-panacea");
    if (elSuitePanacea) elSuitePanacea.textContent = Math.round((suitePanaceaCount / 24) * 100) + "%";

    // --- Ocupación Circuito Spa ---
    // Según reservas.html: Capacidad 20 pax por turno.
    // Turnos: 9 entre semana, 4 los domingos.
    const isSunday = new Date(targetDate).getDay() === 0;
    const totalCapacity = 20 * (isSunday ? 4 : 9);

    let spaPax = 0;
    (state.citas || []).filter(c => c.status === 'confirmada' && c.moduleType === 'spa').forEach(c => {
        spaPax += (parseInt(c.pax) || 1);
    });

    const spaPercent = totalCapacity > 0 ? Math.round((spaPax / totalCapacity) * 100) : 0;
    const elSpa = document.getElementById("stat-ocup-spa");
    if (elSpa) elSpa.textContent = spaPercent + "%";
}

// --- ACTIONS ---



// Print Modal
function openPrintModal() {
    document.getElementById("print-modal").style.display = "flex";
    document.getElementById("print-fecha").value = new Date().toISOString().split('T')[0];
}

function closePrintModal() {
    document.getElementById("print-modal").style.display = "none";
}

// Ejecutar impresión

// Ejecutar impresión
async function ejecutarImpresion() {
    const fecha = document.getElementById("print-fecha").value;

    // Obtener opción seleccionada
    let mode = "simple";
    const options = document.getElementsByName("printOption");
    for (const opt of options) {
        if (opt.checked) {
            mode = opt.value;
            break;
        }
    }

    try {
        const collections = ["reservas_spa", "reservas_suite", "reservas_panacea", "reservas_vip", "reservas_peluqueria", "reservas_gimnasio", "reservas_complementos", "reservas_cabinas", "reservas_cabina1", "reservas_cabina2", "reservas_cabina3"];
        const promises = collections.map(col => db.collection(col).where("fecha", "==", fecha).get());
        const snapshots = await Promise.all(promises);

        const reservas = [];
        snapshots.forEach(snap => {
            snap.forEach(doc => {
                const data = doc.data();
                if (data.status !== 'anulada') {
                    // Normalizar nombre de sala si no existe
                    if (!data.roomCode && !data.espacio) {
                        // Intentar deducir (aunque es mejor tenerlo)
                    }
                    reservas.push(data);
                }
            });
        });

        reservas.sort((a, b) => (a.hora || '').localeCompare(b.hora || ''));

        generarInformeHTML(reservas, fecha, mode);
    } catch (err) {
        console.error(err);
        showToast("Error imprimiendo: " + err.message, "error");
    }
}

function generarInformeHTML(reservas, fecha, mode) {
    const w = window.open('', '_blank');

    let tableHeader = "";
    let tableRows = "";
    let pageTitle = `Agenda ${fecha}`;

    const formatDate = (d) => {
        const parts = d.split('-');
        if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`;
        return d;
    };

    const formattedDate = formatDate(fecha);

    if (mode === 'detailed') {
        pageTitle = `Informe de Operaciones - ${formattedDate}`;
        tableHeader = `
            <tr>
                <th style="width: 60px;">Hora</th>
                <th style="width: 200px;">Cliente</th>
                <th style="width: 150px;">Servicio</th>
                <th style="width: 100px;">Sala</th>
                <th style="width: 100px;">Teléfono</th>
                <th>Pax</th>
                <th style="width: 80px;">Pago</th>
                <th>Notas / Obs</th>
            </tr>
        `;

        tableRows = reservas.map(r => {
            const paid = r.pagado === true || r.estado_pago === 'pagado';
            const paymentStatus = paid ? '<span style="color:green; font-weight:bold;">PAGADO</span>' : '<span style="color:red; font-weight:bold;">PENDIENTE</span>';
            const obs = r.observaciones || "";
            return `
                <tr>
                    <td style="font-weight:bold; text-align:center;">${r.hora}</td>
                    <td>
                        <div style="font-weight:600;">${r.nombre}</div>
                        <div style="font-size:0.8rem; color:#666;">ID: ${r.res_id || '-'}</div>
                    </td>
                    <td>${r.servicio || r.service || '-'}</td>
                    <td>${r.espacio || r.roomCode || r.sala || '-'}</td>
                    <td>${r.telefono || ''}</td>
                    <td style="text-align:center;">${r.pax || 1}</td>
                    <td style="text-align:center;">${paymentStatus}</td>
                    <td style="font-size:0.8rem; color:#555;">${obs}</td>
                </tr>
            `;
        }).join('');

    } else if (mode === 'therapist') {
        pageTitle = `Hoja de Terapeutas - ${formattedDate}`;
        tableHeader = `
            <tr>
                <th style="width: 70px;">Hora</th>
                <th style="width: 100px;">Sala</th>
                <th style="width: 120px;">Terapeuta</th>
                <th style="width: 200px;">Cliente</th>
                <th>Servicio / Tratamiento</th>
                <th style="width: 50px;">Pax</th>
                <th>Observaciones Técnicas</th>
            </tr>
        `;

        tableRows = reservas.map(r => `
            <tr>
                <td style="font-weight:bold; font-size:1.1rem; text-align:center;">${r.hora}</td>
                <td style="font-weight:600; color:#444;">${r.espacio || r.roomCode || r.sala || '-'}</td>
                <td style="color:#d4af37; font-weight:700;">${r.terapeuta || '—'}</td>
                <td>${r.nombre}</td>
                <td>${r.servicio || r.service || '-'}</td>
                <td style="text-align:center;">${r.pax || 1}</td>
                 <td style="font-size:0.8rem; font-style:italic;">${r.observaciones || ''}</td>
            </tr>
        `).join('');

    } else {
        // SIMPLE (Default)
        pageTitle = `Agenda ${formattedDate}`;
        tableHeader = `
            <tr>
                <th style="width: 80px;">Hora</th>
                <th>Cliente</th>
                <th>Servicio</th>
                <th style="width: 150px;">Sala / Espacio</th>
                <th style="width: 150px;">Terapeuta</th>
            </tr>
        `;

        tableRows = reservas.map(r => `
            <tr>
                <td style="font-weight:bold; font-size:1.1rem;">${r.hora}</td>
                <td style="font-weight:600;">${r.nombre}</td>
                <td>${r.servicio || r.service || '-'}</td>
                <td>${r.espacio || r.roomCode || r.sala || '-'}</td>
                <td>${r.terapeuta || '-'}</td>
            </tr>
        `).join('');
    }

    w.document.write(`
        <html>
        <head>
            <title>${pageTitle}</title>
            <style>
                body { font-family: 'Segoe UI', sans-serif; padding: 20px; color: #333; }
                h2 { border-bottom: 2px solid #d4af37; padding-bottom: 10px; color: #2c3e50; }
                table { width: 100%; border-collapse: collapse; margin-top: 20px; box-shadow: 0 2px 5px rgba(0,0,0,0.05); }
                th, td { border: 1px solid #e2e8f0; padding: 10px; text-align: left; vertical-align: middle; }
                th { background: #f8fafc; font-weight: 700; text-transform: uppercase; font-size: 0.8rem; color: #64748b; }
                tr:nth-child(even) { background-color: #fcfcfc; }
                @media print {
                    button { display: none; }
                    body { padding: 0; }
                    th { -webkit-print-color-adjust: exact; background: #f0f0f0 !important; }
                }
            </style>
        </head>
        <body>
            <div style="display:flex; justify-content:space-between; align-items:center;">
                <h2>${pageTitle}</h2>
                <div style="font-size:0.8rem; color:#888;">Generado: ${new Date().toLocaleTimeString()}</div>
            </div>
            <table>
                <thead>${tableHeader}</thead>
                <tbody>${tableRows}</tbody>
            </table>
            
            <script>
                setTimeout(() => {
                    window.print();
                    // window.close(); // Optional: close automatically
                }, 500);
            </script>
        </body>
        </html>
    `);
    w.document.close();
    closePrintModal();
}

// --- REPORTING FUNCTIONS ---

let _reportsCache = { vouchers: null, services: null };
let _activeReportMode = 'all';

window.openReportsModal = function () {
    document.getElementById("reports-modal").style.display = "flex";
}

window.closeReportsModal = function () {
    document.getElementById("reports-modal").style.display = "none";
}

function getReportDateRange() {
    const fromVal = document.getElementById("report-date-from")?.value || "";
    const toVal = document.getElementById("report-date-to")?.value || "";
    const badge = document.getElementById("report-period-badge");
    if (badge) {
        if (fromVal && toVal) {
            badge.textContent = `${fromVal.split('-').reverse().join('/')} → ${toVal.split('-').reverse().join('/')}`;
        } else if (fromVal) {
            badge.textContent = `Desde ${fromVal.split('-').reverse().join('/')}`;
        } else if (toVal) {
            badge.textContent = `Hasta ${toVal.split('-').reverse().join('/')}`;
        } else {
            badge.textContent = "Histórico completo";
        }
    }
    return { fromVal, toVal };
}

function getVoucherReportDateYMD(b) {
    const raw = b.fecha || b.fecha_compra || b.date_created || b.createdAt || '';
    if (!raw) return '';
    if (typeof raw === 'object' && typeof raw.toDate === 'function') {
        const d = raw.toDate();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
    const str = String(raw).trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(str)) return str.slice(0, 10);
    const d = new Date(str);
    if (isNaN(d.getTime())) return '';
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function isLocalVoucherForReport(b) {
    const code = String(b.bono || b.codigo || '').trim();
    return b.origen === 'local' || code.startsWith('Tarj-') || code.startsWith('LOC-') || code.startsWith('exc.Loc');
}

function voucherMatchesReportFilters(b, channel, fromVal, toVal) {
    if (channel === 'local' && !isLocalVoucherForReport(b)) return false;
    if (channel === 'online' && isLocalVoucherForReport(b)) return false;

    if (fromVal || toVal) {
        const ymd = getVoucherReportDateYMD(b);
        if (!ymd) return false;
        if (fromVal && ymd < fromVal) return false;
        if (toVal && ymd > toVal) return false;
    }
    return true;
}

async function getReportVouchersAndServices(forceRefresh = false) {
    if (forceRefresh || !_reportsCache.vouchers) {
        const snap = await db.collection("spa_vouchers").get();
        const list = [];
        snap.forEach(doc => list.push(doc.data()));
        _reportsCache.vouchers = list;
    }
    if (forceRefresh || !_reportsCache.services) {
        const catSnap = await db.collection("spa_services").get();
        const list = [];
        catSnap.forEach(doc => list.push({ id: doc.id, ...doc.data() }));
        _reportsCache.services = list;
    }
    return _reportsCache;
}

window.clearReportDates = function () {
    const fromEl = document.getElementById("report-date-from");
    const toEl = document.getElementById("report-date-to");
    if (fromEl) fromEl.value = "";
    if (toEl) toEl.value = "";
    window.refreshActiveReport();
};

window.refreshActiveReport = function () {
    if (_activeReportMode === 'servicios') {
        window.generarInformeServicios();
    } else {
        window.generarRankingBonos(_activeReportMode || 'all');
    }
};

window.filterRankingReportTable = function (query) {
    const q = String(query || '').trim().toLowerCase();
    const rows = document.querySelectorAll('#reports-ranking-tbody tr');
    rows.forEach(tr => {
        const text = (tr.dataset.search || '').toLowerCase();
        tr.style.display = (!q || text.includes(q)) ? '' : 'none';
    });
};

function setActiveReportTab(active) {
    const map = {
        all: document.getElementById("tab-report-ranking"),
        online: document.getElementById("tab-report-online"),
        local: document.getElementById("tab-report-local"),
        servicios: document.getElementById("tab-report-servicios")
    };
    Object.entries(map).forEach(([key, el]) => {
        if (!el) return;
        const isOn = active === key;
        el.style.background = isOn ? "#0f172a" : "transparent";
        el.style.color = isOn ? "#ffffff" : "#475569";
        el.style.fontWeight = isOn ? "700" : "600";
    });
}

window.generarRankingBonos = async function (channel = 'all') {
    _activeReportMode = channel || 'all';
    setActiveReportTab(_activeReportMode);
    const { fromVal, toVal } = getReportDateRange();
    const content = document.getElementById("reports-content");
    content.innerHTML = '<div style="text-align:center; padding:50px; color:#64748b;"><i class="fas fa-spinner fa-spin" style="font-size:1.5rem; color:#d97706;"></i><p style="margin-top:10px; font-weight:600;">Procesando ranking de bonos...</p></div>';

    const normalizeBonoRankingName = (raw) => {
        let name = String(raw || 'Desconocido').trim().replace(/\s+/g, ' ');
        // Eliminar sufijo duplicado tipo "Circuito SPA - Circuito Spa"
        const dashParts = name.split(/\s+[-–—]\s+/);
        if (dashParts.length === 2 && dashParts[0].trim().toLowerCase() === dashParts[1].trim().toLowerCase()) {
            name = dashParts[0].trim();
        }
        // Eliminar conteo de personas/variantes tipo "(2)", "- 2 personas", "- 2 pax", "(-50%)"
        name = name.replace(/\s*[-–—]\s*\d+\s*(personas?|pax|pers\.?)?$/i, '');
        name = name.replace(/\(\s*\d+\s*\)/g, '');
        name = name.replace(/\(\s*-\d+%\s*\)/g, '');
        name = name.replace(/\s+/g, ' ').trim();
        return name || 'Desconocido';
    };

    const channelLabels = {
        all: 'Ranking Completo (Todos)',
        online: 'Ranking Tienda Virtual',
        local: 'Ranking Venta Directa'
    };

    try {
        const { vouchers, services } = await getReportVouchersAndServices();
        const stats = {};
        let globalUnits = 0;
        let globalRevenue = 0;

        // Índice rápido de catálogo por ID y por nombre normalizado
        const serviceById = new Map();
        const serviceByNormName = new Map();
        (services || []).forEach(s => {
            if (s.wc_id != null && s.wc_id !== '') serviceById.set(String(s.wc_id).trim(), s);
            if (s.id) serviceById.set(String(s.id).trim(), s);
            if (s.nombre) {
                const nKey = normalizeBonoRankingName(s.nombre).toLowerCase();
                if (!serviceByNormName.has(nKey)) serviceByNormName.set(nKey, s);
            }
        });

        const resolveCatalogCode = (b, key) => {
            const firstItem = Array.isArray(b.items_desglosados) && b.items_desglosados.length > 0 ? b.items_desglosados[0] : null;
            const candidateIds = [
                b.variation_id,
                b.product_id,
                b.wc_id,
                firstItem?.variation_id,
                firstItem?.wc_id,
                firstItem?.product_id,
                firstItem?.id
            ].filter(v => v !== undefined && v !== null && v !== '');

            for (const cid of candidateIds) {
                const match = serviceById.get(String(cid).trim());
                if (match) return { code: match.wc_id || match.id || '', sku: match.wc_sku || '' };
            }
            const nameMatch = serviceByNormName.get(key);
            if (nameMatch) return { code: nameMatch.wc_id || nameMatch.id || '', sku: nameMatch.wc_sku || '' };
            if (candidateIds.length > 0) return { code: String(candidateIds[0]).trim(), sku: '' };
            return { code: '', sku: '' };
        };

        vouchers.forEach(b => {
            if (!voucherMatchesReportFilters(b, _activeReportMode, fromVal, toVal)) return;
            const cleanName = normalizeBonoRankingName(b.producto || 'Desconocido');
            const key = cleanName.toLowerCase();
            const resolved = resolveCatalogCode(b, key);
            if (!resolved.code) return; // Ignorar bonos/productos sin ID de catálogo

            if (!stats[key]) {
                stats[key] = { displayName: cleanName, variantCounts: {}, count: 0, revenue: 0, code: resolved.code, sku: resolved.sku || '' };
            }
            const rev = parseFloat(b.importe || b.precio || 0) || 0;
            stats[key].variantCounts[cleanName] = (stats[key].variantCounts[cleanName] || 0) + 1;
            stats[key].count++;
            stats[key].revenue += rev;
            globalUnits++;
            globalRevenue += rev;
        });

        const ranking = Object.values(stats)
            .map(entry => {
                const variants = Object.entries(entry.variantCounts);
                variants.sort((a, b) => {
                    const aAllCaps = a[0] === a[0].toUpperCase() && a[0] !== a[0].toLowerCase();
                    const bAllCaps = b[0] === b[0].toUpperCase() && b[0] !== b[0].toLowerCase();
                    if (aAllCaps !== bAllCaps) return aAllCaps ? 1 : -1;
                    return b[1] - a[1];
                });
                return [variants[0]?.[0] || entry.displayName, { count: entry.count, revenue: entry.revenue, code: entry.code, sku: entry.sku }];
            })
            .sort((a, b) => b[1].count - a[1].count);

        const maxCount = ranking[0]?.[1]?.count || 1;
        const leaderName = ranking[0]?.[0] || '-';

        let html = `
            <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; margin-bottom: 16px;">
                <div style="background: linear-gradient(135deg, #fffbeb 0%, #fef3c7 100%); border: 1px solid #fde68a; border-radius: 12px; padding: 14px 16px;">
                    <div style="font-size: 0.7rem; font-weight: 700; text-transform: uppercase; color: #92400e;">Producto Líder (#1)</div>
                    <div style="font-size: 1.05rem; font-weight: 800; color: #0f172a; margin-top: 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${leaderName}">${leaderName}</div>
                    <div style="font-size: 0.75rem; color: #b45309; margin-top: 2px;">${ranking[0]?.[1]?.count || 0} bonos vendidos</div>
                </div>
                <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px 16px;">
                    <div style="font-size: 0.7rem; font-weight: 700; text-transform: uppercase; color: #64748b;">Unidades Vendidas (${ranking.length} productos)</div>
                    <div style="font-size: 1.25rem; font-weight: 800; color: #0f172a; margin-top: 4px;">${globalUnits.toLocaleString('es-ES')}</div>
                    <div style="font-size: 0.75rem; color: #64748b; margin-top: 2px;">${channelLabels[_activeReportMode]}</div>
                </div>
                <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px 16px;">
                    <div style="font-size: 0.7rem; font-weight: 700; text-transform: uppercase; color: #64748b;">Facturación Total</div>
                    <div style="font-size: 1.25rem; font-weight: 800; color: #059669; margin-top: 4px;">${globalRevenue.toLocaleString('es-ES', { minimumFractionDigits: 2 })} €</div>
                    <div style="font-size: 0.75rem; color: #64748b; margin-top: 2px;">Suma de los ${ranking.length} productos</div>
                </div>
            </div>

            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; gap:12px; flex-wrap:wrap;">
                <h3 style="margin:0; font-size:0.95rem; font-weight:800; color:#1e293b;">${channelLabels[_activeReportMode]}</h3>
                <div style="position:relative; min-width:260px;">
                    <i class="fas fa-search" style="position:absolute; left:11px; top:50%; transform:translateY(-50%); color:#94a3b8; font-size:0.8rem;"></i>
                    <input type="text" placeholder="Filtrar producto o código..." oninput="filterRankingReportTable(this.value)"
                        style="width:100%; padding:7px 12px 7px 32px; border:1px solid #cbd5e1; border-radius:8px; font-size:0.8rem; outline:none;">
                </div>
            </div>

            <div style="border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; background: #fff;">
                <table style="width:100%; border-collapse: collapse;">
                    <thead>
                        <tr style="background:#f8fafc; border-bottom:1px solid #e2e8f0;">
                            <th style="padding:12px 16px; text-align:left; font-size:0.72rem; color:#64748b; text-transform:uppercase; width:75px;">Pos.</th>
                            <th style="padding:12px 16px; text-align:left; font-size:0.72rem; color:#64748b; text-transform:uppercase;">Producto</th>
                            <th style="padding:12px 16px; text-align:left; font-size:0.72rem; color:#64748b; text-transform:uppercase; width:220px;">Peso en Ventas</th>
                            <th style="padding:12px 16px; text-align:right; font-size:0.72rem; color:#64748b; text-transform:uppercase; width:110px;">Unidades</th>
                            <th style="padding:12px 16px; text-align:right; font-size:0.72rem; color:#64748b; text-transform:uppercase; width:150px;">Valor Estimado</th>
                        </tr>
                    </thead>
                    <tbody id="reports-ranking-tbody">
        `;

        if (ranking.length === 0) {
            html += `<tr><td colspan="5" style="padding:30px; text-align:center; color:#94a3b8;">No hay bonos en este rango de fechas o canal.</td></tr>`;
        } else {
            ranking.forEach(([name, data], i) => {
                const pct = Math.max(4, Math.round((data.count / maxCount) * 100));
                const share = globalUnits ? ((data.count / globalUnits) * 100).toFixed(1) : '0.0';
                const medalBg = i === 0 ? '#fef3c7' : (i === 1 ? '#f1f5f9' : (i === 2 ? '#ffedd5' : '#f8fafc'));
                const medalColor = i === 0 ? '#b45309' : (i === 1 ? '#475569' : (i === 2 ? '#c2410c' : '#64748b'));
                const searchKey = `${name} ${data.code || ''} ${data.sku || ''}`.replace(/"/g, '&quot;');
                const codeBadge = data.code
                    ? `<span style="display:inline-flex; align-items:center; gap:4px; margin-left:8px; padding:2px 7px; border-radius:6px; background:#f1f5f9; border:1px solid #e2e8f0; color:#475569; font-family:ui-monospace,SFMono-Regular,Menlo,monospace; font-size:0.72rem; font-weight:600; vertical-align:middle;" title="Código interno de catálogo">ID: ${data.code}${data.sku ? ` · ${data.sku}` : ''}</span>`
                    : '';
                html += `
                    <tr data-search="${searchKey}" style="border-bottom:1px solid #f1f5f9; transition: background 0.15s;" onmouseover="this.style.background='#f8fafc'" onmouseout="this.style.background='#fff'">
                        <td style="padding:12px 16px;">
                            <span style="display:inline-flex; align-items:center; justify-content:center; min-width:34px; height:26px; border-radius:7px; background:${medalBg}; color:${medalColor}; font-weight:800; font-size:0.85rem;">#${i + 1}</span>
                        </td>
                        <td style="padding:12px 16px; font-weight:700; color:#1e293b; font-size:0.9rem;">${name}${codeBadge}</td>
                        <td style="padding:12px 16px;">
                            <div style="display:flex; align-items:center; gap:8px;">
                                <div style="flex:1; height:8px; background:#f1f5f9; border-radius:999px; overflow:hidden;">
                                    <div style="width:${pct}%; height:100%; background:linear-gradient(90deg, #f59e0b, #d97706); border-radius:999px;"></div>
                                </div>
                                <span style="font-size:0.72rem; color:#64748b; font-weight:600; min-width:38px; text-align:right;">${share}%</span>
                            </div>
                        </td>
                        <td style="padding:12px 16px; text-align:right; font-weight:800; color:#0f172a; font-variant-numeric: tabular-nums;">${data.count.toLocaleString('es-ES')}</td>
                        <td style="padding:12px 16px; text-align:right; color:#0f172a; font-weight:700; font-variant-numeric: tabular-nums;">${data.revenue.toLocaleString('es-ES', { minimumFractionDigits: 2 })} €</td>
                    </tr>
                `;
            });
        }

        html += '</tbody></table></div>';
        content.innerHTML = html;
        window.currentReportData = { title: channelLabels[_activeReportMode], data: ranking };

    } catch (err) {
        content.innerHTML = `<div style="color:red; padding:20px;">Error: ${err.message}</div>`;
    }
}

window.filterServicesReportTable = function (query) {
    const q = String(query || '').trim().toLowerCase();
    const rows = document.querySelectorAll('#reports-services-tbody tr');
    rows.forEach(tr => {
        const text = (tr.dataset.search || '').toLowerCase();
        tr.style.display = (!q || text.includes(q)) ? '' : 'none';
    });
};

window.generarInformeServicios = async function () {
    _activeReportMode = 'servicios';
    setActiveReportTab("servicios");
    const { fromVal, toVal } = getReportDateRange();
    const content = document.getElementById("reports-content");
    content.innerHTML = '<div style="text-align:center; padding:50px; color:#64748b;"><i class="fas fa-spinner fa-spin" style="font-size:1.5rem; color:#d97706;"></i><p style="margin-top:10px; font-weight:600;">Cargando datos de catálogo y ventas...</p></div>';

    try {
        const { vouchers, services } = await getReportVouchersAndServices();

        const catalog = {};
        const normalizedCatalog = {};

        function normalizeServiceName(name) {
            let normalized = name.toLowerCase().trim();
            normalized = normalized.replace(/\s*[-–—]\s*\d+\s*(personas?|pax|pers\.?)?/gi, '');
            normalized = normalized.replace(/\(\d+\)/g, '');
            normalized = normalized.replace(/\s+/g, ' ').trim();
            return normalized;
        }

        services.forEach(s => {
            const realName = s.nombre;
            if (!realName) return;
            const norm = normalizeServiceName(realName);
            catalog[realName] = { category: s.categoria || 'Sin Cat.', sold: 0, revenue: 0, code: s.wc_id || s.id || '', sku: s.wc_sku || '' };
            normalizedCatalog[norm] = realName;
        });

        vouchers.forEach(b => {
            if (!voucherMatchesReportFilters(b, 'all', fromVal, toVal)) return;
            let name = (b.producto || '').trim();
            if (!name) return;
            const rev = parseFloat(b.importe || b.precio || 0) || 0;

            if (catalog[name]) {
                catalog[name].sold++;
                catalog[name].revenue += rev;
            } else {
                const normalizedName = normalizeServiceName(name);
                let match = normalizedCatalog[normalizedName];

                if (!match) {
                    const keys = Object.keys(normalizedCatalog);
                    match = normalizedCatalog[keys.find(k => normalizedName.includes(k) || k.includes(normalizedName))];
                }

                if (match) {
                    catalog[match].sold++;
                    catalog[match].revenue += rev;
                }
            }
        });

        const sorted = Object.entries(catalog)
            .filter(x => x[1].sold > 0 && x[1].code)
            .sort((a, b) => b[1].sold - a[1].sold);

        const maxSold = sorted[0]?.[1]?.sold || 1;
        const totalUnits = sorted.reduce((s, [, d]) => s + d.sold, 0);
        const totalRev = sorted.reduce((s, [, d]) => s + d.revenue, 0);

        let html = `
            <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; margin-bottom: 16px;">
                <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px 16px;">
                    <div style="font-size: 0.7rem; font-weight: 700; text-transform: uppercase; color: #64748b;">Servicios con Ventas</div>
                    <div style="font-size: 1.25rem; font-weight: 800; color: #0f172a; margin-top: 4px;">${sorted.length}</div>
                    <div style="font-size: 0.75rem; color: #64748b; margin-top: 2px;">Catálogo agrupado y normalizado</div>
                </div>
                <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px 16px;">
                    <div style="font-size: 0.7rem; font-weight: 700; text-transform: uppercase; color: #64748b;">Total Unidades Vendidas</div>
                    <div style="font-size: 1.25rem; font-weight: 800; color: #0f172a; margin-top: 4px;">${totalUnits.toLocaleString('es-ES')}</div>
                    <div style="font-size: 0.75rem; color: #64748b; margin-top: 2px;">Histórico acumulado</div>
                </div>
                <div style="background: linear-gradient(135deg, #fffbeb 0%, #fef3c7 100%); border: 1px solid #fde68a; border-radius: 12px; padding: 14px 16px;">
                    <div style="font-size: 0.7rem; font-weight: 700; text-transform: uppercase; color: #92400e;">Facturación Total</div>
                    <div style="font-size: 1.25rem; font-weight: 800; color: #b45309; margin-top: 4px;">${totalRev.toLocaleString('es-ES', { minimumFractionDigits: 2 })} €</div>
                    <div style="font-size: 0.75rem; color: #b45309; margin-top: 2px;">Suma de bonos vendidos</div>
                </div>
            </div>

            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; gap:12px; flex-wrap:wrap;">
                <h3 style="margin:0; font-size:0.95rem; font-weight:800; color:#1e293b;">Resumen de Ventas por Servicio</h3>
                <div style="position:relative; min-width:260px;">
                    <i class="fas fa-search" style="position:absolute; left:11px; top:50%; transform:translateY(-50%); color:#94a3b8; font-size:0.8rem;"></i>
                    <input type="text" placeholder="Filtrar servicio o categoría..." oninput="filterServicesReportTable(this.value)"
                        style="width:100%; padding:7px 12px 7px 32px; border:1px solid #cbd5e1; border-radius:8px; font-size:0.8rem; outline:none;">
                </div>
            </div>

            <div style="border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; background: #fff;">
                <table style="width:100%; border-collapse: collapse;">
                    <thead>
                        <tr style="background:#f8fafc; border-bottom:1px solid #e2e8f0;">
                            <th style="padding:12px 16px; text-align:left; font-size:0.72rem; color:#64748b; text-transform:uppercase;">Servicio</th>
                            <th style="padding:12px 16px; text-align:left; font-size:0.72rem; color:#64748b; text-transform:uppercase; width:170px;">Categoría</th>
                            <th style="padding:12px 16px; text-align:left; font-size:0.72rem; color:#64748b; text-transform:uppercase; width:190px;">Volumen</th>
                            <th style="padding:12px 16px; text-align:right; font-size:0.72rem; color:#64748b; text-transform:uppercase; width:110px;">Vendidos</th>
                            <th style="padding:12px 16px; text-align:right; font-size:0.72rem; color:#64748b; text-transform:uppercase; width:150px;">Total Ventas</th>
                        </tr>
                    </thead>
                    <tbody id="reports-services-tbody">
        `;

        sorted.forEach(([name, data]) => {
            const pct = Math.max(3, Math.round((data.sold / maxSold) * 100));
            const searchKey = `${name} ${data.category} ${data.code || ''} ${data.sku || ''}`.replace(/"/g, '&quot;');
            const codeBadge = data.code
                ? `<span style="display:inline-flex; align-items:center; gap:4px; margin-left:8px; padding:2px 7px; border-radius:6px; background:#f1f5f9; border:1px solid #e2e8f0; color:#475569; font-family:ui-monospace,SFMono-Regular,Menlo,monospace; font-size:0.72rem; font-weight:600; vertical-align:middle;" title="Código interno de catálogo">ID: ${data.code}${data.sku ? ` · ${data.sku}` : ''}</span>`
                : '';
            html += `
                <tr data-search="${searchKey}" style="border-bottom:1px solid #f1f5f9; transition: background 0.15s;" onmouseover="this.style.background='#f8fafc'" onmouseout="this.style.background='#fff'">
                    <td style="padding:11px 16px; font-weight:700; color:#1e293b; font-size:0.88rem;">${name}${codeBadge}</td>
                    <td style="padding:11px 16px; font-size:0.78rem;"><span style="background:#f1f5f9; border:1px solid #e2e8f0; padding:3px 10px; border-radius:999px; color:#475569; font-weight:600;">${data.category}</span></td>
                    <td style="padding:11px 16px;">
                        <div style="height:7px; background:#f1f5f9; border-radius:999px; overflow:hidden;">
                            <div style="width:${pct}%; height:100%; background:linear-gradient(90deg, #3b82f6, #1d4ed8); border-radius:999px;"></div>
                        </div>
                    </td>
                    <td style="padding:11px 16px; text-align:right; font-weight:800; color:#0f172a; font-variant-numeric: tabular-nums;">${data.sold.toLocaleString('es-ES')}</td>
                    <td style="padding:11px 16px; text-align:right; color:#b45309; font-weight:700; font-variant-numeric: tabular-nums;">${data.revenue.toLocaleString('es-ES', { minimumFractionDigits: 2 })} €</td>
                </tr>
            `;
        });

        html += '</tbody></table></div>';
        content.innerHTML = html;
        window.currentReportData = { title: "Ventas por Servicio", data: sorted };

    } catch (err) {
        content.innerHTML = `<div style="color:red; padding:20px;">Error: ${err.message}</div>`;
    }
}

window.downloadReportExcel = function () {
    if (!window.currentReportData) {
        showToast("Primero genera un informe", "warning");
        return;
    }

    const { title, data } = window.currentReportData;
    let csv = "sep=,\n";

    if (title.includes("Ranking")) {
        csv += "Posicion,Producto,Cantidad,Ingresos\n";
        data.forEach(([name, info], i) => {
            csv += `${i + 1},"${name}",${info.count},${info.revenue.toFixed(2).replace('.', ',')}\n`;
        });
    } else {
        csv += "Servicio,Categoria,Vendidos,Ingresos\n";
        data.forEach(([name, info]) => {
            csv += `"${name}","${info.category}",${info.sold},${info.revenue.toFixed(2).replace('.', ',')}\n`;
        });
    }

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.setAttribute("download", `${title.replace(/\s/g, '_')}_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
}

// --- ATTENDANCE MANAGEMENT (Unified) ---

window.markAttendance = async function (resId, moduleType) {
    try {
        await window.dbCoreUpdateAttendance(resId, moduleType, true);
        const cita = state.citas.find(c => c.id === resId);
        if (cita) {
            cita.attended = true;
            cita.status = 'confirmada';
        }
        showToast('✅ Reserva confirmada por cliente', 'success');
        renderDashboard();
    } catch (err) {
        console.error('Error marking attendance:', err);
        showToast('❌ Error', 'error');
    }
};

window.unmarkAttendance = async function (resId, moduleType) {
    try {
        await window.dbCoreUpdateAttendance(resId, moduleType, false);
        const cita = state.citas.find(c => c.id === resId);
        if (cita) cita.attended = false;
        showToast('✅ Confirmación desmarcada', 'info');
        renderDashboard();
    } catch (err) {
        console.error('Error unmarking attendance:', err);
    }
};

window.markAsNoShow = async function (resId, moduleType) {
    if (!confirm('¿Este cliente NO se presentó (No Show)?')) return;

    try {
        await window.dbCoreUpdateNoShow(resId, moduleType, true);
        const cita = state.citas.find(c => c.id === resId);
        if (cita) {
            cita.no_show = true;
            cita.status = 'no_show';
            cita.attended = false;
        }
        showToast('✅ Marcado como No Show', 'success');
        renderDashboard();
    } catch (err) {
        console.error('Error marking no show:', err);
        showToast('❌ Error', 'error');
    }
};

window.unmarkNoShow = async function (resId, moduleType) {
    try {
        await window.dbCoreUpdateNoShow(resId, moduleType, false);
        const cita = state.citas.find(c => c.id === resId);
        if (cita) {
            cita.no_show = false;
            cita.status = 'confirmada';
        }
        showToast('✅ No Show desmarcado', 'success');
        renderDashboard();
    } catch (err) {
        console.error('Error unmarking no show:', err);
    }
};

// --- CAJA DEL DÍA (Arqueo y Desglose) ---

window._currentCajaData = {
    date: '',
    movements: [],
    totals: {
        efectivo: 0,
        tarjeta: 0,
        pasarela: 0,
        tienda_virtual: 0,
        total: 0
    },
    counts: {
        efectivo: 0,
        tarjeta: 0,
        pasarela: 0,
        tienda_virtual: 0,
        total: 0
    }
};
window._currentCajaFilter = 'todos';

window.openCajaModal = function () {
    const modal = document.getElementById("caja-modal");
    if (!modal) return;
    modal.style.display = "flex";

    const dashPicker = document.getElementById("dashboard-date-picker");
    const targetDate = (dashPicker && dashPicker.value) ? dashPicker.value : new Date().toISOString().split('T')[0];

    const cajaPicker = document.getElementById("caja-date-picker");
    if (cajaPicker) cajaPicker.value = targetDate;

    window.cargarCajaDelDia(targetDate);
};

window.closeCajaModal = function () {
    const modal = document.getElementById("caja-modal");
    if (modal) modal.style.display = "none";
};

window.changeCajaDate = function (days) {
    const picker = document.getElementById("caja-date-picker");
    let cur = (picker && picker.value) ? picker.value : new Date().toISOString().split('T')[0];
    const parts = cur.split('-');
    const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
    d.setDate(d.getDate() + days);
    const newDate = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    if (picker) picker.value = newDate;
    window.cargarCajaDelDia(newDate);
};

window.obtenerDatosCajaDelDia = async function (targetDate = null) {
    const today = new Date().toISOString().split('T')[0];
    const dateToLoad = targetDate || today;
    const movements = [];
    const countedKeys = new Set();

    const extractHora = (...candidates) => {
        for (const raw of candidates) {
            if (!raw) continue;
            const s = String(raw).trim();
            if (!s) continue;
            // Direct HH:MM or HH:MMh
            const mDirect = s.match(/^(\d{1,2}:\d{2})(?:h)?(?::\d{2})?$/i);
            if (mDirect) return mDirect[1].padStart(5, '0');
            // ISO con zona (Z / +01:00): convertir a hora de España
            if (s.includes('T') && /(Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
                const dt = new Date(s);
                if (!isNaN(dt.getTime())) {
                    return dt.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Europe/Madrid' });
                }
            }
            // ISO datetime or "YYYY-MM-DD HH:MM" / "DD/MM/YYYY HH:MM"
            const mIso = s.match(/[T\s](\d{2}:\d{2})(?::\d{2})?/);
            if (mIso) {
                const hhmm = mIso[1];
                if (hhmm !== '00:00' || s.includes('T')) return hhmm;
            }
        }
        return '--:--';
    };

    try {
        const formatES = dateToLoad.split('-').reverse().join('/');

        // 1. VOUCHERS / BONOS (spa_vouchers)
        const [snapISO, snapES] = await Promise.all([
            db.collection("spa_vouchers").where("fecha", ">=", dateToLoad).where("fecha", "<=", dateToLoad + "\uf8ff").get(),
            db.collection("spa_vouchers").where("fecha", "==", formatES).get()
        ]);

        const processVoucher = (doc) => {
            const data = doc.data();
            const estadoBono = String(data.estado || data.status || "").toLowerCase().trim();
            if (estadoBono === "anulado" || estadoBono === "cancelled" || estadoBono === "anulada" || data.estado_pago === "anulado") return;
            const id = (data.bono || data.codigo || data.id || doc.id || "").trim().toUpperCase();
            const precio = parseFloat(data.precio || data.importe || 0);
            const origen = String(data.origen || "").toLowerCase();
            const metodo = String(data.metodo_pago || data.metodo || "").toLowerCase();
            const cliente = data.nombre_cliente || data.nombre || data.cliente || "-";
            const clienteTel = data.telefono || data.tel || "";

            // Producto real del bono (antes caía en data.bono y ocultaba el servicio)
            const itemsList = Array.isArray(data.items_desglosados) ? data.items_desglosados
                : (Array.isArray(data.desglosados) ? data.desglosados : []);
            const itemsSummary = itemsList
                .map(it => it.name || it.nombre || it.producto || "")
                .filter(Boolean)
                .join(" + ");
            const productoNombre = data.producto || data.nombre_bono || itemsSummary || "Venta de Bono";

            const isLocal = origen === "local" || id.startsWith("LOC") || id.startsWith("TARJ");
            const origenTag = (origen === "web" || origen === "online" || origen === "tienda" || origen === "woocommerce")
                ? "Venta Online"
                : (isLocal ? "Venta Local" : (data.origen ? String(data.origen) : ""));

            const baseMeta = [id];
            if (origenTag) baseMeta.push(origenTag);
            const paxVal = parseInt(data.pax || data.pax_adultos || 0, 10);
            if (paxVal > 0) baseMeta.push(`${paxVal} pax`);
            const sesTot = parseInt(data.sesiones_totales || 0, 10);
            if (sesTot > 1) baseMeta.push(`${sesTot} ses.`);
            if (itemsList.length > 1 && itemsSummary && itemsSummary.toLowerCase() !== productoNombre.toLowerCase()) {
                baseMeta.push(`Incluye: ${itemsSummary}`);
            }

            const horaBase = extractHora(data.hora, data.date_created, data.created_at, data.fecha_compra, data.fecha);

            // Check if voucher has payments array with specific dates
            if (Array.isArray(data.pagos) && data.pagos.length > 0) {
                const totalPagadoBono = data.pagos.reduce((s, x) => s + (parseFloat(x.importe || 0) || 0), 0);
                const pendienteBono = Math.max(0, precio - totalPagadoBono);

                data.pagos.forEach((p, idx) => {
                    const pFecha = String(p.fecha || "");
                    const pMetodo = String(p.metodo || "").toLowerCase();
                    const pImp = parseFloat(p.importe || 0);
                    const key = `voucher_${doc.id}_pago_${idx}`;

                    if (pFecha.startsWith(dateToLoad) || pFecha === formatES) {
                        if (countedKeys.has(key)) return;
                        countedKeys.add(key);

                        let cat = "efectivo";
                        let metodoLabel = "Efectivo Mostrador";

                        if (pMetodo.includes("paygold") || pMetodo.includes("pasarela") || pMetodo.includes("redsys")) {
                            cat = "pasarela";
                            metodoLabel = "Pasarela PayGold";
                        } else if (pMetodo.includes("tarjeta") || pMetodo.includes("tpv") || pMetodo.includes("card")) {
                            cat = "tarjeta";
                            metodoLabel = "Tarjeta (TPV)";
                        } else if (origen === "web" || origen === "online" || origen === "tienda" || pMetodo.includes("online") || pMetodo.includes("woo")) {
                            cat = "tienda_virtual";
                            metodoLabel = "Tienda Virtual (Online)";
                        }

                        const meta = [...baseMeta];
                        if (data.pagos.length > 1) meta.push(`Abono ${idx + 1}/${data.pagos.length}`);
                        if (precio > 0 && Math.abs(pImp - precio) > 0.01) meta.push(`Total bono: ${formatCurrency(precio)}`);
                        if (pendienteBono > 0.01) meta.push(`Pendiente: ${formatCurrency(pendienteBono)}`);
                        if (p.nota || p.observaciones || p.concepto) meta.push(p.nota || p.observaciones || p.concepto);

                        const metodoExtra = [];
                        if (p.referencia || data.order_id) metodoExtra.push(`Ref: ${p.referencia || '#' + data.order_id}`);
                        if (p.usuario || p.registrado_por) metodoExtra.push(`Por ${p.usuario || p.registrado_por}`);

                        movements.push({
                            id: key,
                            hora: extractHora(p.hora, p.created_at, p.timestamp, p.fecha, horaBase),
                            tipo: "Bono",
                            concepto: productoNombre,
                            detalle: meta.join(" · "),
                            cliente: cliente,
                            clienteTel: clienteTel,
                            metodo: metodoLabel,
                            metodoDetalle: metodoExtra.join(" · "),
                            category: cat,
                            importe: pImp
                        });
                    }
                });
            } else {
                // Voucher directly purchased on this date
                const key = `voucher_${doc.id}`;
                if (countedKeys.has(key)) return;
                countedKeys.add(key);

                const isPaygold = data.paygold_status === "COBRADO" ||
                                  data.paygold_status === "PAGADO" ||
                                  metodo.includes("paygold") ||
                                  metodo.includes("pasarela") ||
                                  metodo.includes("redsys") ||
                                  origen === "paygold";

                const isOnline = origen === "web" || origen === "online" || origen === "tienda" ||
                                 (origen !== "local" && !id.startsWith("LOC") && !id.startsWith("TARJ") && data.email && data.email !== "-");

                const isTarjeta = metodo.includes("tarjeta") || metodo.includes("tpv") || metodo.includes("card");

                let cat = "efectivo";
                let metodoLabel = "Efectivo Mostrador";

                if (isPaygold) {
                    cat = "pasarela";
                    metodoLabel = "Pasarela PayGold";
                } else if (isOnline) {
                    cat = "tienda_virtual";
                    metodoLabel = "Tienda Virtual (WooCommerce)";
                } else if (isTarjeta) {
                    cat = "tarjeta";
                    metodoLabel = "Tarjeta (TPV)";
                }

                const metodoExtra = [];
                if (data.order_id) metodoExtra.push(`Pedido #${data.order_id}`);
                if (data.usuario) metodoExtra.push(`Por ${data.usuario}`);

                movements.push({
                    id: key,
                    hora: horaBase,
                    tipo: "Bono",
                    concepto: productoNombre,
                    detalle: baseMeta.join(" · "),
                    cliente: cliente,
                    clienteTel: clienteTel,
                    metodo: metodoLabel,
                    metodoDetalle: metodoExtra.join(" · "),
                    category: cat,
                    importe: precio
                });
            }
        };

        snapISO.forEach(processVoucher);
        snapES.forEach(processVoucher);

    } catch (err) {
        console.warn("[Caja] Error cargando bonos para la caja:", err);
    }

    // 2. RESERVAS (Todas las colecciones del día)
    try {
        const collections = [
            "reservas_spa", "reservas_suite", "reservas_panacea", "reservas_vip",
            "reservas_peluqueria", "reservas_cabinas", "reservas_cabina1", "reservas_cabina2", "reservas_cabina3"
        ];

        // Reservas cuyo cobro PayGold ya se ha contado (historial o cobro directo) para no repetirlo como "Anticipo PayGold"
        const pgCountedDocs = new Set();
        const promises = collections.map(col => db.collection(col).where("fecha", "==", dateToLoad).get());
        const snapshots = await Promise.all(promises);

        snapshots.forEach((snap, idx) => {
            const colName = collections[idx].replace("reservas_", "").toUpperCase();
            snap.forEach(doc => {
                const d = doc.data();
                if (d.status === "anulada") return;

                const cliente = d.nombre || d.cliente || "-";
                const clienteTel = d.tel || d.telefono || "";
                const concepto = `${d.servicio || "Servicio"} (${colName})`;
                const hora = extractHora(d.hora);

                const resMetaBase = [];
                if (d.res_id) resMetaBase.push(`Ref: ${d.res_id}`);
                if (d.pax) resMetaBase.push(`${d.pax} pax`);
                if (Array.isArray(d.complementos) && d.complementos.length > 0) {
                    resMetaBase.push(`Extras: ${d.complementos.join(", ")}`);
                }
                const totalRes = parseFloat(d.precio_total || d.total || 0);
                const pagadoRes = parseFloat((d.payment && d.payment.paid !== undefined) ? d.payment.paid : (d.pagado || 0));
                const pendienteRes = Math.max(0, totalRes - pagadoRes);

                // Caso A: payment.history con desglose
                if (d.payment && Array.isArray(d.payment.history) && d.payment.history.length > 0) {
                    d.payment.history.forEach((h, hIdx) => {
                        const hFecha = String(h.fecha || "");
                        const key = `res_${doc.id}_hist_${hIdx}`;
                        // Si la fecha coincide o no tiene fecha (asume la fecha de la reserva)
                        if (!hFecha || hFecha.startsWith(dateToLoad) || hFecha === dateToLoad) {
                            if (countedKeys.has(key)) return;
                            countedKeys.add(key);

                            const amt = parseFloat(h.importe || 0);
                            if (amt <= 0) return;

                            const hMetodo = String(h.metodo || "").toLowerCase();
                            if (hMetodo.includes("bono")) return; // Consumo de bono previo, no entra en caja de hoy

                            let cat = "efectivo";
                            let metodoLabel = "Efectivo Mostrador";

                            if (hMetodo.includes("paygold") || hMetodo.includes("pasarela") || hMetodo.includes("redsys")) {
                                cat = "pasarela";
                                metodoLabel = "Pasarela PayGold";
                                pgCountedDocs.add(doc.id);
                            } else if (hMetodo.includes("tarjeta") || hMetodo.includes("tpv") || hMetodo.includes("card")) {
                                cat = "tarjeta";
                                metodoLabel = "Tarjeta (TPV)";
                            } else if (hMetodo.includes("web") || hMetodo.includes("online") || hMetodo.includes("tienda")) {
                                cat = "tienda_virtual";
                                metodoLabel = "Tienda Virtual (Online)";
                            }

                            const meta = [...resMetaBase];
                            if (d.payment.history.length > 1) meta.push(`Pago ${hIdx + 1}/${d.payment.history.length}`);
                            if (totalRes > 0 && Math.abs(amt - totalRes) > 0.01) meta.push(`Total: ${formatCurrency(totalRes)}`);
                            if (pendienteRes > 0.01) meta.push(`Pendiente: ${formatCurrency(pendienteRes)}`);
                            if (h.nota) meta.push(h.nota);

                            const metodoExtra = [];
                            if (h.referencia || d.paygold_auth) metodoExtra.push(`Ref: ${h.referencia || d.paygold_auth}`);
                            if (h.usuario || h.registrado_por) metodoExtra.push(`Por ${h.usuario || h.registrado_por}`);

                            movements.push({
                                id: key,
                                hora: extractHora(h.hora, h.created_at, h.timestamp, h.fecha, hora),
                                tipo: "Reserva",
                                concepto: concepto,
                                detalle: meta.join(" · "),
                                cliente: cliente,
                                clienteTel: clienteTel,
                                metodo: metodoLabel,
                                metodoDetalle: metodoExtra.join(" · "),
                                category: cat,
                                importe: amt
                            });
                        }
                    });
                } else {
                    // Caso B: Cobro directo sin historial detallado
                    const key = `res_${doc.id}`;
                    if (countedKeys.has(key)) return;

                    const amt = parseFloat(d.paygold_amount || (d.payment ? d.payment.paid : 0) || d.pagado || d.paid_amount || 0);
                    if (amt > 0) {
                        countedKeys.add(key);
                        pgCountedDocs.add(doc.id);
                        const metodo = String(d.metodo_pago || d.payment_method || "").toLowerCase();
                        if (metodo.includes("bono")) return;

                        const pgStatus = String(d.paygold_status || "").toUpperCase();
                        let cat = "efectivo";
                        let metodoLabel = "Efectivo Mostrador";

                        if (pgStatus === "COBRADO" || pgStatus === "PAGADO" || !!d.paygold_auth || metodo.includes("paygold") || metodo.includes("pasarela") || metodo.includes("redsys")) {
                            cat = "pasarela";
                            metodoLabel = "Pasarela PayGold";
                        } else if (metodo.includes("tarjeta") || metodo.includes("tpv") || metodo.includes("card")) {
                            cat = "tarjeta";
                            metodoLabel = "Tarjeta (TPV)";
                        } else if (metodo.includes("web") || metodo.includes("online") || metodo.includes("tienda")) {
                            cat = "tienda_virtual";
                            metodoLabel = "Tienda Virtual (Online)";
                        }

                        const meta = [...resMetaBase];
                        if (pendienteRes > 0.01) meta.push(`Pendiente: ${formatCurrency(pendienteRes)}`);

                        const metodoExtra = [];
                        if (d.paygold_auth) metodoExtra.push(`Auth: ${d.paygold_auth}`);
                        if (d.usuario) metodoExtra.push(`Por ${d.usuario}`);

                        movements.push({
                            id: key,
                            hora: hora,
                            tipo: "Reserva",
                            concepto: concepto,
                            detalle: meta.join(" · "),
                            cliente: cliente,
                            clienteTel: clienteTel,
                            metodo: metodoLabel,
                            metodoDetalle: metodoExtra.join(" · "),
                            category: cat,
                            importe: amt
                        });
                    }
                }
            });
        });

        // 3. Pagos PayGold cobrados en esta fecha pero pertenecientes a reservas con otra fecha
        const pgPromises = collections.map(col =>
            db.collection(col)
                .where("paygold_paid_at", ">=", dateToLoad)
                .where("paygold_paid_at", "<=", dateToLoad + "T23:59:59.999Z")
                .get()
        );
        const pgSnaps = await Promise.all(pgPromises);
        pgSnaps.forEach(snap => {
            snap.forEach(doc => {
                const key = `res_pg_${doc.id}`;
                if (countedKeys.has(key) || countedKeys.has(`res_${doc.id}`) || pgCountedDocs.has(doc.id)) return;
                countedKeys.add(key);

                const d = doc.data();
                if (d.status === "anulada") return;

                let amt = 0;
                if (d.payment && Array.isArray(d.payment.history)) {
                    d.payment.history.forEach(h => {
                        const m = String(h.metodo || "").toLowerCase();
                        const f = String(h.fecha || "");
                        if ((m.includes("paygold") || m.includes("pasarela") || m.includes("redsys")) && f.startsWith(dateToLoad)) {
                            amt += parseFloat(h.importe || 0);
                        }
                    });
                }
                if (amt === 0) {
                    amt = parseFloat(d.paygold_amount || (d.payment ? d.payment.paid : 0) || d.pagado || d.precio_total || 0);
                }

                if (amt > 0) {
                    const hora = extractHora(d.paygold_paid_at, d.hora);
                    const metaPg = [];
                    if (d.res_id) metaPg.push(`Ref: ${d.res_id}`);
                    if (d.fecha) metaPg.push(`Cita: ${d.fecha}${d.hora ? ' ' + d.hora : ''}`);
                    if (d.pax) metaPg.push(`${d.pax} pax`);
                    metaPg.push("Anticipo PayGold");
                    movements.push({
                        id: key,
                        hora: hora,
                        tipo: "Reserva",
                        concepto: `${d.servicio || "Reserva"}`,
                        detalle: metaPg.join(" · "),
                        cliente: d.nombre || d.cliente || "-",
                        clienteTel: d.tel || d.telefono || "",
                        metodo: "Pasarela PayGold",
                        metodoDetalle: d.paygold_auth ? `Auth: ${d.paygold_auth}` : "",
                        category: "pasarela",
                        importe: amt
                    });
                }
            });
        });

    } catch (resErr) {
        console.warn("[Caja] Error cargando reservas para la caja:", resErr);
    }

    // Sort movements by hora
    movements.sort((a, b) => (a.hora || "").localeCompare(b.hora || ""));

    // Compute totals
    let totEfectivo = 0, countEfectivo = 0;
    let totTarjeta = 0, countTarjeta = 0;
    let totPasarela = 0, countPasarela = 0;
    let totTienda = 0, countTienda = 0;

    movements.forEach(m => {
        if (m.category === "efectivo") {
            totEfectivo += m.importe;
            countEfectivo++;
        } else if (m.category === "tarjeta") {
            totTarjeta += m.importe;
            countTarjeta++;
        } else if (m.category === "pasarela") {
            totPasarela += m.importe;
            countPasarela++;
        } else if (m.category === "tienda_virtual") {
            totTienda += m.importe;
            countTienda++;
        }
    });

    const totGeneral = totEfectivo + totTarjeta + totPasarela + totTienda;
    const countGeneral = movements.length;

    return {
        date: dateToLoad,
        movements: movements,
        totals: {
            efectivo: totEfectivo,
            tarjeta: totTarjeta,
            pasarela: totPasarela,
            tienda_virtual: totTienda,
            ventas_local: totEfectivo + totTarjeta,
            total: totGeneral
        },
        counts: {
            efectivo: countEfectivo,
            tarjeta: countTarjeta,
            pasarela: countPasarela,
            tienda_virtual: countTienda,
            total: countGeneral
        }
    };
};

window.cargarCajaDelDia = async function (targetDate = null) {
    const picker = document.getElementById("caja-date-picker");
    const dateToLoad = targetDate || (picker && picker.value) || new Date().toISOString().split('T')[0];
    if (picker && picker.value !== dateToLoad) picker.value = dateToLoad;

    // Actualizar subtítulo con fecha legible
    const sub = document.getElementById("caja-modal-subtitle");
    try {
        const parts = dateToLoad.split('-');
        const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
        const formatted = d.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
        if (sub) sub.textContent = `Arqueo del ${formatted} · Efectivo, Tarjeta, Pasarela y Tienda Virtual`;
    } catch (e) {
        if (sub) sub.textContent = `Arqueo del día ${dateToLoad}`;
    }

    const tbody = document.getElementById("caja-table-body");
    if (tbody) {
        tbody.innerHTML = `
            <tr>
                <td colspan="6" style="text-align: center; padding: 36px; color: #64748b;">
                    <i class="fas fa-spinner fa-spin" style="font-size: 1.5rem; color: #d97706; margin-bottom: 8px;"></i>
                    <p style="margin: 0; font-weight: 600;">Calculando arqueo y cobros del día...</p>
                </td>
            </tr>
        `;
    }

    const cajaData = await window.obtenerDatosCajaDelDia(dateToLoad);
    window._currentCajaData = cajaData;

    // Update KPI UI
    const elTotDisplay = document.getElementById("caja-total-display");
    if (elTotDisplay) elTotDisplay.textContent = formatCurrency(cajaData.totals.total);

    const elValEf = document.getElementById("caja-val-efectivo");
    const elCntEf = document.getElementById("caja-count-efectivo");
    if (elValEf) elValEf.textContent = formatCurrency(cajaData.totals.efectivo);
    if (elCntEf) elCntEf.textContent = `${cajaData.counts.efectivo} ${cajaData.counts.efectivo === 1 ? 'cobro' : 'cobros'}`;

    const elValTar = document.getElementById("caja-val-tarjeta");
    const elCntTar = document.getElementById("caja-count-tarjeta");
    if (elValTar) elValTar.textContent = formatCurrency(cajaData.totals.tarjeta);
    if (elCntTar) elCntTar.textContent = `${cajaData.counts.tarjeta} ${cajaData.counts.tarjeta === 1 ? 'cobro' : 'cobros'}`;

    const elValPas = document.getElementById("caja-val-pasarela");
    const elCntPas = document.getElementById("caja-count-pasarela");
    if (elValPas) elValPas.textContent = formatCurrency(cajaData.totals.pasarela);
    if (elCntPas) elCntPas.textContent = `${cajaData.counts.pasarela} ${cajaData.counts.pasarela === 1 ? 'cobro' : 'cobros'}`;

    const elValTnd = document.getElementById("caja-val-tienda");
    const elCntTnd = document.getElementById("caja-count-tienda");
    if (elValTnd) elValTnd.textContent = formatCurrency(cajaData.totals.tienda_virtual);
    if (elCntTnd) elCntTnd.textContent = `${cajaData.counts.tienda_virtual} ${cajaData.counts.tienda_virtual === 1 ? 'venta' : 'ventas'}`;

    const elCntTodos = document.getElementById("caja-count-todos");
    if (elCntTodos) elCntTodos.textContent = cajaData.counts.total;

    window.filterCajaTable(window._currentCajaFilter || 'todos');
};

window.filterCajaTable = function (category) {
    window._currentCajaFilter = category || 'todos';

    // Style tabs
    const tabs = ['todos', 'efectivo', 'tarjeta', 'pasarela', 'tienda_virtual'];
    tabs.forEach(t => {
        const btn = document.getElementById(`tab-caja-${t}`);
        const card = document.getElementById(`card-filter-${t}`);
        const isActive = t === window._currentCajaFilter;

        if (btn) {
            btn.style.background = isActive ? "#0f172a" : "#f1f5f9";
            btn.style.color = isActive ? "#ffffff" : "#475569";
            btn.style.fontWeight = isActive ? "700" : "600";
            btn.style.border = isActive ? "none" : "1px solid #cbd5e1";
        }
        if (card) {
            card.style.boxShadow = isActive ? "0 0 0 2px #d97706" : "none";
            card.style.borderColor = isActive ? "#d97706" : "#e2e8f0";
        }
    });

    const statusEl = document.getElementById("caja-filter-status");
    const labels = {
        todos: 'Mostrando todos los movimientos',
        efectivo: 'Mostrando únicamente cobros en Efectivo',
        tarjeta: 'Mostrando únicamente cobros por Tarjeta (TPV)',
        pasarela: 'Mostrando únicamente cobros por Pasarela PayGold',
        tienda_virtual: 'Mostrando únicamente cobros de Tienda Virtual'
    };
    if (statusEl) statusEl.textContent = labels[window._currentCajaFilter] || '';

    const tbody = document.getElementById("caja-table-body");
    if (!tbody) return;

    const data = window._currentCajaData || { movements: [] };
    const filtered = (window._currentCajaFilter === 'todos')
        ? data.movements
        : data.movements.filter(m => m.category === window._currentCajaFilter);

    if (filtered.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="6" style="text-align: center; padding: 40px 20px; color: #94a3b8;">
                    <i class="fas fa-receipt" style="font-size: 2rem; color: #cbd5e1; margin-bottom: 8px;"></i>
                    <p style="margin: 0; font-weight: 600;">No hay cobros registrados en esta categoría para la fecha seleccionada.</p>
                </td>
            </tr>
        `;
        return;
    }

    const categoryBadge = (cat, label) => {
        const styles = {
            efectivo: 'background: #fef3c7; color: #92400e; border: 1px solid #fde68a;',
            tarjeta: 'background: #dbeafe; color: #1e40af; border: 1px solid #bfdbfe;',
            pasarela: 'background: #d1fae5; color: #065f46; border: 1px solid #a7f3d0;',
            tienda_virtual: 'background: #ede9fe; color: #5b21b6; border: 1px solid #ddd6fe;'
        };
        const icons = {
            efectivo: 'fas fa-money-bill-wave',
            tarjeta: 'fas fa-credit-card',
            pasarela: 'fas fa-link',
            tienda_virtual: 'fas fa-shopping-cart'
        };
        const s = styles[cat] || styles.efectivo;
        const icon = icons[cat] || 'fas fa-euro-sign';
        return `<span style="display: inline-flex; align-items: center; gap: 5px; padding: 3px 8px; border-radius: 6px; font-size: 0.72rem; font-weight: 700; ${s}">
            <i class="${icon}"></i> ${label}
        </span>`;
    };

    const typeBadge = (tipo) => {
        if (tipo === 'Bono') {
            return `<span style="background: rgba(245, 158, 11, 0.15); color: #b45309; padding: 2px 7px; border-radius: 4px; font-weight: 700; font-size: 0.7rem;">BONO</span>`;
        }
        return `<span style="background: rgba(59, 130, 246, 0.12); color: #1d4ed8; padding: 2px 7px; border-radius: 4px; font-weight: 700; font-size: 0.7rem;">RESERVA</span>`;
    };

    const escCaja = (v) => String(v || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

    tbody.innerHTML = filtered.map(m => `
        <tr style="border-bottom: 1px solid #f1f5f9; transition: background 0.15s;" onmouseover="this.style.background='#f8fafc'" onmouseout="this.style.background='transparent'">
            <td style="padding: 10px 14px; font-weight: 700; color: #334155; font-family: monospace; vertical-align: top;">${escCaja(m.hora || '--:--')}</td>
            <td style="padding: 10px 14px; vertical-align: top;">${typeBadge(m.tipo)}</td>
            <td style="padding: 10px 14px; vertical-align: top;">
                <div style="font-weight: 700; color: #1e293b;">${escCaja(m.concepto)}</div>
                ${m.detalle ? `<div style="font-size: 0.72rem; color: #64748b; margin-top: 2px; line-height: 1.35;">${escCaja(m.detalle)}</div>` : ''}
            </td>
            <td style="padding: 10px 14px; vertical-align: top;">
                <div style="color: #334155; font-weight: 600;">${escCaja(m.cliente)}</div>
                ${m.clienteTel ? `<div style="font-size: 0.72rem; color: #64748b; margin-top: 2px;"><i class="fas fa-phone-alt" style="font-size:0.65rem; margin-right:3px;"></i>${escCaja(m.clienteTel)}</div>` : ''}
            </td>
            <td style="padding: 10px 14px; vertical-align: top;">
                <div>${categoryBadge(m.category, m.metodo)}</div>
                ${m.metodoDetalle ? `<div style="font-size: 0.7rem; color: #64748b; margin-top: 3px;">${escCaja(m.metodoDetalle)}</div>` : ''}
            </td>
            <td style="padding: 10px 14px; text-align: right; font-weight: 800; font-size: 0.88rem; color: #0f172a; vertical-align: top; white-space: nowrap;">
                + ${formatCurrency(m.importe)}
            </td>
        </tr>
    `).join('');
};

window.imprimirCajaDelDia = function () {
    const data = window._currentCajaData;
    if (!data) {
        alert("No hay datos de caja cargados para imprimir.");
        return;
    }

    const w = window.open("", "_blank");
    if (!w) {
        alert("Por favor permite las ventanas emergentes para imprimir.");
        return;
    }

    const formattedDate = (function() {
        try {
            const parts = data.date.split('-');
            const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
            return d.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
        } catch(e) {
            return data.date;
        }
    })();

    const escPrint = (v) => String(v || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    const rowsHtml = data.movements.map((m, i) => `
        <tr>
            <td style="text-align: center; color: #64748b;">${i + 1}</td>
            <td style="font-family: monospace; font-weight: 700;">${escPrint(m.hora || '--:--')}</td>
            <td><strong style="text-transform: uppercase; font-size: 0.72rem;">${escPrint(m.tipo)}</strong></td>
            <td>
                <div style="font-weight: 700;">${escPrint(m.concepto)}</div>
                ${m.detalle ? `<div style="font-size: 0.7rem; color: #64748b; margin-top: 2px;">${escPrint(m.detalle)}</div>` : ''}
            </td>
            <td>
                <div>${escPrint(m.cliente)}</div>
                ${m.clienteTel ? `<div style="font-size: 0.7rem; color: #64748b;">${escPrint(m.clienteTel)}</div>` : ''}
            </td>
            <td>
                <div>${escPrint(m.metodo)}</div>
                ${m.metodoDetalle ? `<div style="font-size: 0.68rem; color: #64748b;">${escPrint(m.metodoDetalle)}</div>` : ''}
            </td>
            <td style="text-align: right; font-weight: 700;">${formatCurrency(m.importe)}</td>
        </tr>
    `).join('');

    const logoUrl = new URL('logo-spa.jpg', window.location.href).href;

    w.document.write(`
        <!DOCTYPE html>
        <html>
        <head>
            <meta charset="utf-8">
            <title>Cierre y Arqueo de Caja - ${data.date}</title>
            <style>
                body { font-family: 'Segoe UI', Arial, sans-serif; padding: 24px; color: #1e293b; margin: 0; }
                h1, h2, h3, p { margin: 0; }
                .header { border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 18px; display: flex; justify-content: space-between; align-items: center; gap: 16px; }
                .header-brand { display: flex; align-items: center; gap: 14px; }
                .header-logo { height: 56px; width: auto; object-fit: contain; }
                .title { font-size: 1.4rem; font-weight: 800; color: #0f172a; }
                .subtitle { font-size: 0.85rem; color: #64748b; margin-top: 4px; }
                .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 20px; }
                .kpi-card { border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px 14px; background: #f8fafc; }
                .kpi-title { font-size: 0.7rem; font-weight: 700; color: #64748b; text-transform: uppercase; }
                .kpi-value { font-size: 1.25rem; font-weight: 800; margin-top: 3px; color: #0f172a; }
                .kpi-count { font-size: 0.68rem; color: #94a3b8; }
                .total-bar { background: #0f172a; color: #fff; padding: 12px 18px; border-radius: 8px; margin-bottom: 20px; display: flex; justify-content: space-between; align-items: center; border: 1px solid #0f172a; }
                .total-bar h2 { font-size: 1.1rem; font-weight: 700; color: #cbd5e1; }
                .total-bar .amount { font-size: 1.6rem; font-weight: 800; color: #fbbf24; }
                table { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 0.78rem; }
                th, td { border: 1px solid #e2e8f0; padding: 7px 10px; text-align: left; vertical-align: top; }
                th { background: #f1f5f9; font-weight: 700; color: #475569; text-transform: uppercase; font-size: 0.7rem; }
                tr:nth-child(even) { background: #fafafa; }
                .signatures { display: grid; grid-template-columns: 1fr 1fr; gap: 40px; margin-top: 50px; page-break-inside: avoid; }
                .sig-box { border-top: 1px solid #0f172a; padding-top: 8px; text-align: center; font-size: 0.8rem; color: #475569; }
                @media print {
                    body { padding: 10px; }
                    .kpi-card, th, .total-bar { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
                }
            </style>
        </head>
        <body>
            <div class="header">
                <div class="header-brand">
                    <img src="${logoUrl}" alt="Cumbria Bienestar" class="header-logo">
                    <div>
                        <h1 class="title">CUMBRIA BIENESTAR</h1>
                        <p class="subtitle">INFORME Y ARQUEO DIARIO DE CAJA · <strong>${formattedDate}</strong></p>
                    </div>
                </div>
                <div style="text-align: right; font-size: 0.75rem; color: #64748b;">
                    <div>Fecha consulta: <strong>${data.date}</strong></div>
                    <div>Emitido: ${new Date().toLocaleDateString('es-ES')} ${new Date().toLocaleTimeString('es-ES')}</div>
                </div>
            </div>

            <!-- Total Banner -->
            <div class="total-bar">
                <div>
                    <h2>TOTAL CAJA DEL DÍA</h2>
                    <span style="font-size: 0.75rem; color: #94a3b8;">${data.counts.total} movimientos registrados</span>
                </div>
                <div class="amount">${formatCurrency(data.totals.total)}</div>
            </div>

            <!-- 4 Categories Summary -->
            <div class="kpis">
                <div class="kpi-card">
                    <div class="kpi-title">Efectivo</div>
                    <div class="kpi-value" style="color: #d97706;">${formatCurrency(data.totals.efectivo)}</div>
                    <div class="kpi-count">${data.counts.efectivo} cobros</div>
                </div>
                <div class="kpi-card">
                    <div class="kpi-title">Tarjeta (TPV)</div>
                    <div class="kpi-value" style="color: #2563eb;">${formatCurrency(data.totals.tarjeta)}</div>
                    <div class="kpi-count">${data.counts.tarjeta} cobros</div>
                </div>
                <div class="kpi-card">
                    <div class="kpi-title">Pasarela PayGold</div>
                    <div class="kpi-value" style="color: #059669;">${formatCurrency(data.totals.pasarela)}</div>
                    <div class="kpi-count">${data.counts.pasarela} cobros</div>
                </div>
                <div class="kpi-card">
                    <div class="kpi-title">Tienda Virtual</div>
                    <div class="kpi-value" style="color: #7c3aed;">${formatCurrency(data.totals.tienda_virtual)}</div>
                    <div class="kpi-count">${data.counts.tienda_virtual} ventas</div>
                </div>
            </div>

            <!-- Movimientos Detallados -->
            <h3 style="font-size: 0.9rem; font-weight: 700; color: #334155; margin-bottom: 6px; text-transform: uppercase;">
                Detalle de Cobros y Movimientos (${data.movements.length})
            </h3>
            <table>
                <thead>
                    <tr>
                        <th style="width: 25px; text-align: center;">#</th>
                        <th style="width: 60px;">Hora</th>
                        <th style="width: 70px;">Tipo</th>
                        <th>Concepto / Detalle</th>
                        <th>Cliente</th>
                        <th style="width: 140px;">Método Cobro</th>
                        <th style="width: 85px; text-align: right;">Importe</th>
                    </tr>
                </thead>
                <tbody>
                    ${rowsHtml || '<tr><td colspan="7" style="text-align: center; padding: 20px;">Sin movimientos registrados</td></tr>'}
                </tbody>
            </table>

            <!-- Firmas -->
            <div class="signatures">
                <div class="sig-box">
                    <strong>Firma Responsable de Caja</strong><br>
                    <span style="font-size: 0.7rem; color: #94a3b8;">Recepción y Turno de Caja</span>
                </div>
                <div class="sig-box">
                    <strong>Conforme Dirección / Administración</strong><br>
                    <span style="font-size: 0.7rem; color: #94a3b8;">Cumbria Bienestar</span>
                </div>
            </div>

            <script>
                setTimeout(() => {
                    window.print();
                }, 400);
            </script>
        </body>
        </html>
    `);
    w.document.close();
};
