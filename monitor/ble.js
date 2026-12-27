// Bluetooth: ski machine and heart-rate strap. Only reads and subscribes; never writes commands to the machine.
import { SERVICE, DATA_PREFIX, NAME_PREFIX } from './core.js';
export const supported = () => !!navigator.bluetooth;
const wait = ms => new Promise(r => setTimeout(r, ms));
const withTimeout = (p, ms) => { let h; return Promise.race([p, new Promise((_, no) => { h = setTimeout(() => no(new Error('no answer from the device')), ms); })]).finally(() => clearTimeout(h)); };
export const hex = v => Array.from(new Uint8Array(v.buffer, v.byteOffset, v.byteLength), b => b.toString(16).padStart(2, '0')).join(' ');

// attach(device, link) connects, subscribes and returns a display name
class Link {
  constructor(attach, onChange, log) { Object.assign(this, { attach, onChange, log, device: null, busy: false, stopped: false, text: 'Not connected', ok: false }); }
  get connected() { return !!(this.device && this.device.gatt.connected); }
  set(text, ok = false) { this.text = text; this.ok = ok; this.log(text); this.onChange(); }
  async pick(options, hint) {
    if (this.busy) return;
    this.busy = true; this.set(hint);
    try {
      const d = await navigator.bluetooth.requestDevice(options);
      if (d !== this.device) { this.device = d; d.addEventListener('gattserverdisconnected', () => this.lost(d)); }
      this.stopped = false;
      this.set('Connecting…'); this.set('Connected to ' + await this.attach(d, this), true);
    } catch (e) {
      if (e.name === 'NotFoundError') this.set('No device picked');
      else { this.set('Could not connect: ' + e.message); if (this.connected) this.device.gatt.disconnect(); }
    } finally { this.busy = false; this.onChange(); }
  }
  async lost(d) {
    if (d !== this.device || this.busy) return;
    if (this.stopped) return this.set('Disconnected');
    this.busy = true;
    try {
      for (let i = 1; i <= 6 && !this.stopped; i++) {
        this.set(`Connection lost, reconnecting (${i}/6)…`);
        await wait(1500 * i); if (this.stopped) break;
        try { this.set('Connected to ' + await this.attach(d, this), true); return; } catch (e) { this.log(e.message); if (this.connected) d.gatt.disconnect(); }
      }
      this.set(this.stopped ? 'Disconnected' : 'Connection lost');
    } finally { this.busy = false; this.onChange(); }
  }
  stop() { this.stopped = true; if (this.connected) this.device.gatt.disconnect(); }
}

export function machineLink(onPacket, onChange, log) {
  let data = null;
  const link = new Link(async d => {
    const server = await withTimeout(d.gatt.connect(), 12000), services = await withTimeout(server.getPrimaryServices(), 12000);
    let label = d.name || 'machine', found = null;
    for (const s of services) {
      log('Service ' + s.uuid);
      for (const c of await s.getCharacteristics()) {
        let value = '';
        if (c.properties.read) try {
          const v = await c.readValue(); value = ' = ' + hex(v);
          if (c.uuid.startsWith(NAME_PREFIX)) label = new TextDecoder().decode(v).replace(/\0/g, '').replace(/_+/g, ' ').trim() || label;
        } catch { value = ' (unreadable)'; }
        log(`  ${c.uuid} [${['read', 'write', 'writeWithoutResponse', 'notify', 'indicate'].filter(p => c.properties[p]).join(', ')}]${value}`);
        if (c.uuid.startsWith(DATA_PREFIX)) found = c;
      }
    }
    if (!found) throw new Error('this device does not have the ski machine data channel. See Settings, Connection log.');
    if (data !== found) {
      found.addEventListener('characteristicvaluechanged', e => { if (e.target === data && e.target.value.byteLength >= 2) onPacket(e.target.value.getUint16(0, true), hex(e.target.value)); });
      data = found;
    }
    await withTimeout(found.startNotifications(), 12000);
    return label;
  }, onChange, log);
  link.connect = all => {
    const optionalServices = [SERVICE, '00060000-f8ce-11e4-abf4-0002a5d5c51b', 'device_information', 'battery_service', 'fitness_machine', 'cycling_power'];
    return link.pick(all ? { acceptAllDevices: true, optionalServices } : { filters: [{ namePrefix: 'NSTR' }, { namePrefix: 'Thorex' }, { services: [SERVICE] }], optionalServices },
      'Pull the handles to wake the machine, then pick it');
  };
  return link;
}

export function heartLink(onBeat, onChange, log) {
  let data = null;
  const link = new Link(async d => {
    const server = await withTimeout(d.gatt.connect(), 12000);
    const c = await (await withTimeout(server.getPrimaryService('heart_rate'), 12000)).getCharacteristic('heart_rate_measurement');
    if (c !== data) {
      c.addEventListener('characteristicvaluechanged', e => { if (e.target !== data) return; const v = e.target.value; onBeat(v.getUint8(0) & 1 ? v.getUint16(1, true) : v.getUint8(1)); });
      data = c;
    }
    await withTimeout(c.startNotifications(), 12000);
    return d.name || 'heart-rate strap';
  }, onChange, log);
  link.connect = () => link.pick({ filters: [{ services: ['heart_rate'] }] }, 'Pick your heart-rate strap');
  return link;
}
