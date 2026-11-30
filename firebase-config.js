// Firebase Configuration for Cumbria Bienestar Spa Manager - PRODUCCIÓN
const firebaseConfig = {
    apiKey: "AIzaSyBhEbj0pBYY41V5rExPbsggkZMQueRIQIk",
    authDomain: "gest-spa.firebaseapp.com",
    projectId: "gest-spa",
    storageBucket: "gest-spa.appspot.com",
    messagingSenderId: "982069965360",
    appId: "1:982069965360:web:f10b51551ed913c506b3f5",
    measurementId: "G-QPSQ57XC27"
};

// Initialize Firebase
firebase.initializeApp(firebaseConfig);
window.db = firebase.firestore();

// Evita errores de conexión en entorno local (file://)
window.db.settings({ experimentalAutoDetectLongPolling: true, merge: true });

console.log("Firebase Initialized - Mode: Dynamic Sync (Long Polling)");

// --- CONTROL DE VERSIÓN GLOBAL ÚNICA ---
window.GEST_SPA_VERSION = 'v2.3.111';
window.GEST_SPA_UPDATE_DATE = '30/11/2026';

function initGlobalVersionBadge() {
    try {
        const existingBadges = document.querySelectorAll('.global-version-badge');
        if (existingBadges.length > 0) {
            existingBadges.forEach(b => {
                b.textContent = window.GEST_SPA_VERSION;
                b.title = `Gest-Spa / Zenith Manager ${window.GEST_SPA_VERSION} (${window.GEST_SPA_UPDATE_DATE})`;
            });
            return;
        }

        const logoImgs = document.querySelectorAll('img[src*="logo-spa"], img[alt*="Cumbria Bienestar"]');
        logoImgs.forEach(img => {
            const parent = img.parentElement;
            if (parent && !parent.querySelector('.global-version-badge')) {
                const badge = document.createElement('span');
                badge.className = 'global-version-badge';
                badge.title = `Gest-Spa / Zenith Manager ${window.GEST_SPA_VERSION} (${window.GEST_SPA_UPDATE_DATE})`;
                badge.textContent = window.GEST_SPA_VERSION;
                img.insertAdjacentElement('afterend', badge);
            }
        });
    } catch (e) {
        console.warn("Version badge render notice:", e);
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initGlobalVersionBadge);
} else {
    initGlobalVersionBadge();
}

// ─────────────────────────────────────────────────────────────────────────────
// SESIÓN PARA PAGOS (PayGold). La app se usa sin login; solo se pide iniciar
// sesión al generar un enlace de pago. Cualquiera puede registrarse, pero solo
// envía enlaces quien esté autorizado en Nexus (paygold_external_users).
// window.ensureSpaPayGoldSession() -> Promise<idToken>  (abre la ventana si hace falta)
// ─────────────────────────────────────────────────────────────────────────────
(function spaPayGoldSession() {
    if (window.__spaPayGoldSession) return;
    window.__spaPayGoldSession = true;
    if (typeof firebase === 'undefined' || typeof firebase.auth !== 'function') return;

    const auth = firebase.auth();
    let pending = null;

    auth.onAuthStateChanged((user) => {
        if (user) {
            window.currentUser = Object.assign({}, window.currentUser || {}, {
                uid: user.uid, email: user.email, name: user.displayName || user.email
            });
        }
        renderChip(user);
    });

    // Reenvía el correo de confirmación (como máximo una vez cada 2 minutos)
    let lastVerifySent = 0;
    window.resendPayGoldEmailVerification = async function () {
        if (!auth.currentUser || auth.currentUser.emailVerified || Date.now() - lastVerifySent < 120000) return false;
        lastVerifySent = Date.now();
        try { await auth.currentUser.sendEmailVerification(); return true; } catch (_) { return false; }
    };
    window.getSpaIdToken = async () => (auth.currentUser ? auth.currentUser.getIdToken() : null);
    window.spaLogout = () => auth.signOut();

    window.ensureSpaPayGoldSession = async function () {
        if (auth.currentUser) {
            // Refresca por si acaba de confirmar su email (el servidor lo comprueba)
            if (!auth.currentUser.emailVerified) { try { await auth.currentUser.reload(); } catch (_) {} }
            return auth.currentUser.getIdToken(!auth.currentUser.emailVerified);
        }
        if (pending) return pending;
        pending = new Promise((resolve, reject) => openModal(resolve, reject))
            .finally(() => { pending = null; });
        return pending;
    };

    function injectStyle() {
        if (document.getElementById('spa-pg-auth-style')) return;
        const st = document.createElement('style');
        st.id = 'spa-pg-auth-style';
        st.textContent = `
          #spa-pg-auth { position: fixed; inset: 0; z-index: 2147483000; display: flex; align-items: center; justify-content: center;
            background: rgba(15,23,42,.65); font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; }
          #spa-pg-auth .box { background: #fff; width: min(92vw, 380px); border-radius: 16px; padding: 24px; box-shadow: 0 20px 50px rgba(0,0,0,.35); }
          #spa-pg-auth h2 { margin: 0 0 4px; font-size: 18px; color: #0f172a; }
          #spa-pg-auth p.sub { margin: 0 0 14px; font-size: 13px; color: #64748b; }
          #spa-pg-auth label { display: block; font-size: 12px; font-weight: 600; color: #334155; margin: 10px 0 4px; }
          #spa-pg-auth input { width: 100%; box-sizing: border-box; padding: 9px 11px; border: 1px solid #cbd5e1; border-radius: 8px; font-size: 14px; }
          #spa-pg-auth .row { display: flex; gap: 8px; margin-top: 16px; }
          #spa-pg-auth button { flex: 1; padding: 10px; border: 0; border-radius: 8px; font-weight: 700; font-size: 14px; cursor: pointer; }
          #spa-pg-auth button.main { background: #0f766e; color: #fff; } #spa-pg-auth button.sec { background: #e2e8f0; color: #334155; }
          #spa-pg-auth button:disabled { opacity: .6; cursor: wait; }
          #spa-pg-auth .msg { min-height: 18px; margin-top: 10px; font-size: 13px; }
          #spa-pg-auth .msg.err { color: #b91c1c; } #spa-pg-auth .msg.ok { color: #047857; }
          #spa-pg-auth .links { margin-top: 8px; display: flex; justify-content: space-between; }
          #spa-pg-auth a { font-size: 12px; color: #0f766e; cursor: pointer; text-decoration: underline; }
          #spa-pg-auth .only-reg { display: none; } #spa-pg-auth.reg .only-reg { display: block; }
          #spa-user-chip { position: fixed; right: 12px; bottom: 12px; z-index: 2147482000; background: #0f172a; color: #fff; font: 12px system-ui, sans-serif;
            padding: 6px 10px; border-radius: 999px; box-shadow: 0 4px 12px rgba(0,0,0,.25); display: flex; gap: 8px; align-items: center; opacity: .85; }
          #spa-user-chip button { background: #ef4444; color: #fff; border: 0; border-radius: 999px; padding: 2px 8px; font-size: 11px; cursor: pointer; }`;
        document.head.appendChild(st);
    }

    function renderChip(user) {
        const draw = () => {
            injectStyle();
            let chip = document.getElementById('spa-user-chip');
            if (!user) { chip?.remove(); return; }
            if (!chip) {
                chip = document.createElement('div');
                chip.id = 'spa-user-chip';
                chip.innerHTML = '<span>💳 <span class="n"></span></span><button type="button" title="Cerrar sesión de pagos">Salir</button>';
                chip.querySelector('button').addEventListener('click', window.spaLogout);
                document.body.appendChild(chip);
            }
            chip.querySelector('.n').textContent = user.displayName || user.email;
        };
        if (document.body) draw(); else document.addEventListener('DOMContentLoaded', draw, { once: true });
    }

    function openModal(resolve, reject) {
        injectStyle();
        const ov = document.createElement('div');
        ov.id = 'spa-pg-auth';
        ov.innerHTML = `
          <form class="box" autocomplete="on">
            <h2 class="t">Sesión para enviar enlaces de pago</h2>
            <p class="sub">Solo el personal autorizado puede generar enlaces PayGold.</p>
            <div class="only-reg"><label for="spa-pg-name">Nombre y apellidos</label><input id="spa-pg-name" type="text" autocomplete="name"></div>
            <label for="spa-pg-email">Email</label>
            <input id="spa-pg-email" type="email" autocomplete="username" required>
            <label for="spa-pg-pass">Contraseña</label>
            <input id="spa-pg-pass" type="password" autocomplete="current-password" minlength="8" required>
            <div class="row"><button type="button" class="sec">Cancelar</button><button type="submit" class="main">Entrar</button></div>
            <div class="msg"></div>
            <div class="links"><a class="toggle">Registrarme</a><a class="reset">¿Has olvidado la contraseña?</a></div>
          </form>`;
        document.body.appendChild(ov);
        const $ = (q) => ov.querySelector(q);
        const setMsg = (t, err = true) => { $('.msg').textContent = t; $('.msg').className = 'msg ' + (err ? 'err' : 'ok'); };
        let registering = false;
        const close = () => ov.remove();

        $('.toggle').addEventListener('click', () => {
            registering = !registering;
            ov.classList.toggle('reg', registering);
            $('.t').textContent = registering ? 'Registro para enviar enlaces de pago' : 'Sesión para enviar enlaces de pago';
            $('button.main').textContent = registering ? 'Registrarme' : 'Entrar';
            $('.toggle').textContent = registering ? 'Ya tengo cuenta' : 'Registrarme';
            $('#spa-pg-pass').autocomplete = registering ? 'new-password' : 'current-password';
            setMsg('');
        });
        $('.reset').addEventListener('click', async () => {
            const email = $('#spa-pg-email').value.trim();
            if (!email) return setMsg('Escribe tu email y vuelve a pulsar.');
            try { await auth.sendPasswordResetEmail(email); } catch (_) { /* no revelar si existe */ }
            setMsg('Si el email está registrado, recibirás un enlace para cambiar la contraseña.', false);
        });
        $('button.sec').addEventListener('click', () => { close(); reject(new Error('Generación cancelada: no se ha iniciado sesión.')); });
        ov.querySelector('form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const email = $('#spa-pg-email').value.trim();
            const pass = $('#spa-pg-pass').value;
            $('button.main').disabled = true;
            setMsg('Comprobando...', false);
            try {
                if (registering) {
                    const name = $('#spa-pg-name').value.trim();
                    if (name.length < 3) throw { code: 'local/name' };
                    const cred = await auth.createUserWithEmailAndPassword(email, pass);
                    await cred.user.updateProfile({ displayName: name });
                    try { await cred.user.sendEmailVerification(); } catch (_) { /* se reintenta al generar */ }
                    await cred.user.getIdToken(true);
                } else {
                    await auth.signInWithEmailAndPassword(email, pass);
                }
                close();
                resolve(await auth.currentUser.getIdToken());
            } catch (err) {
                $('button.main').disabled = false;
                const msgs = {
                    'local/name': 'Escribe tu nombre y apellidos.',
                    'auth/email-already-in-use': 'Ese email ya está registrado. Pulsa "Ya tengo cuenta".',
                    'auth/weak-password': 'La contraseña debe tener al menos 8 caracteres.',
                    'auth/invalid-email': 'El email no es válido.',
                    'auth/too-many-requests': 'Demasiados intentos. Espera unos minutos.',
                    'auth/operation-not-allowed': 'El acceso con email no está activado todavía. Avisa a dirección.',
                    'auth/configuration-not-found': 'El acceso con email no está activado todavía. Avisa a dirección.',
                    'auth/invalid-credential': 'Email o contraseña incorrectos.',
                    'auth/invalid-login-credentials': 'Email o contraseña incorrectos.',
                    'auth/network-request-failed': 'Sin conexión. Revisa internet e inténtalo de nuevo.'
                };
                if (!msgs[err.code]) console.error('[PayGold] Error de acceso:', err.code, err.message);
                setMsg(msgs[err.code] || ((registering ? 'No se pudo completar el registro' : 'No se pudo iniciar sesión') + ' (' + (err.code || 'error') + ').'));
            }
        });
        $('#spa-pg-email').focus();
    }
})();
