// Puesto de hotel: qué orígenes puede gestionar cada ordenador
const assert = require('assert');
const store = {};
globalThis.localStorage = {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: k => { delete store[k]; }
};
const Puesto = require('../js/puesto.js');

assert.strictEqual(Puesto.isHotel(), false, 'sin marca, el ordenador es del spa');
assert.strictEqual(Puesto.set('hotel'), true);
assert.strictEqual(Puesto.isHotel(), true);
assert.strictEqual(Puesto.set('spa'), true);
assert.strictEqual(Puesto.isHotel(), false);

['particular', 'hotel_inc', 'hotel_no_inc', 'HOTEL_INC', '', undefined].forEach(o => assert.ok(Puesto.hotelCanManage(o), `hotel sí: ${o}`));
['bono', 'smartbox', 'wonderbox', 'ego', 'groupon', 'voucher'].forEach(o => assert.ok(!Puesto.hotelCanManage(o), `hotel no: ${o}`));

// Salas: solo Particular y Bono Spa. Hotel - Incluido y cajas regalo, solo en el Circuito Spa
const ALL = ['particular', 'hotel_inc', 'hotel_no_inc', 'bono', 'smartbox', 'wonderbox', 'ego', 'groupon'];
const allowed = (room, service) => ALL.filter(o => !Puesto.blockedOrigins(room, service).includes(o));
['spa', 'reservas_spa'].forEach(r => assert.deepStrictEqual(allowed(r, 'Circuito Spa'), ALL, r));
['cabina1', 'reservas_cabina2', 'suite', 'reservas_vip', 'panacea', 'peluqueria', 'cabinas', '', undefined].forEach(r => assert.deepStrictEqual(allowed(r, "Masaje Relax - 60'"), ['particular', 'bono'], `sala: ${r}`));
assert.deepStrictEqual(allowed('spa', 'SPA y Sabores'), ['particular', 'hotel_no_inc', 'bono'], 'SPA y Sabores lleva restaurante');

globalThis.localStorage = { getItem() { throw new Error('bloqueado'); }, setItem() { throw new Error('bloqueado'); }, removeItem() {} };
assert.strictEqual(Puesto.isHotel(), false, 'sin almacenamiento no se bloquea nada');
assert.strictEqual(Puesto.set('hotel'), false, 'avisa de que no se ha guardado');
console.log('Puesto de hotel: correcto');
