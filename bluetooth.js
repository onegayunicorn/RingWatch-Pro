import { t } from './i18n.js';

const UUID = {
  heartRate: '0000180d-0000-1000-8000-00805f9b34fb',
  heartMeasurement: '00002a37-0000-1000-8000-00805f9b34fb',
  heartControl: '00002a39-0000-1000-8000-00805f9b34fb',
  userData: '0000181c-0000-1000-8000-00805f9b34fb',
  vendorFef5: '0000fef5-0000-1000-8000-00805f9b34fb',
  vendor56ff: '000056ff-0000-1000-8000-00805f9b34fb',
};

const SERVICE_LABELS = {
  '00001800-0000-1000-8000-00805f9b34fb': 'devices.serviceGenericAccess',
  '00001801-0000-1000-8000-00805f9b34fb': 'devices.serviceGenericAttribute',
  '0000180f-0000-1000-8000-00805f9b34fb': 'devices.serviceBattery',
  [UUID.heartRate]: 'devices.serviceHeartRate',
  '00001812-0000-1000-8000-00805f9b34fb': 'devices.serviceHid',
  [UUID.userData]: 'devices.serviceUserData',
  '0000180a-0000-1000-8000-00805f9b34fb': 'devices.serviceDeviceInformation',
  [UUID.vendorFef5]: 'devices.serviceFef5',
  [UUID.vendor56ff]: 'devices.service56ff',
};

const CHARACTERISTIC_LABELS = {
  '00002a00-0000-1000-8000-00805f9b34fb': 'devices.charDeviceName',
  '00002a01-0000-1000-8000-00805f9b34fb': 'devices.charAppearance',
  '00002a05-0000-1000-8000-00805f9b34fb': 'devices.charServiceChanged',
  '00002a19-0000-1000-8000-00805f9b34fb': 'devices.charBatteryLevel',
  [UUID.heartMeasurement]: 'devices.charHeartMeasurement',
  '00002a38-0000-1000-8000-00805f9b34fb': 'devices.charBodySensorLocation',
  [UUID.heartControl]: 'devices.charHeartControl',
  '00002a26-0000-1000-8000-00805f9b34fb': 'devices.charFirmwareRevision',
  '00002a4a-0000-1000-8000-00805f9b34fb': 'devices.charHidInformation',
  '00002a4b-0000-1000-8000-00805f9b34fb': 'devices.charReportMap',
  '00002a4c-0000-1000-8000-00805f9b34fb': 'devices.charHidControl',
  '00002a4d-0000-1000-8000-00805f9b34fb': 'devices.charHidReport',
  '00002a4e-0000-1000-8000-00805f9b34fb': 'devices.charProtocolMode',
  '00002a8a-0000-1000-8000-00805f9b34fb': 'devices.charFirstName',
  '00002a90-0000-1000-8000-00805f9b34fb': 'devices.charLastName',
  '00002a8c-0000-1000-8000-00805f9b34fb': 'devices.charGender',
};

const SENSITIVE_SERVICES = new Set([
  '00001812-0000-1000-8000-00805f9b34fb',
  UUID.userData,
]);
const RAW_VENDOR_SERVICES = new Set([UUID.vendorFef5, UUID.vendor56ff]);

export function parseHeartRateValue(value) {
  if (!value || value.byteLength < 2) throw new Error('invalid-heart-rate-packet');
  const flags = value.getUint8(0);
  let heartRate;
  if (flags & 1) {
    if (value.byteLength < 3) throw new Error('invalid-heart-rate-packet');
    heartRate = value.getUint16(1, true);
  } else {
    heartRate = value.getUint8(1);
  }
  if (heartRate < 1 || heartRate > 300) throw new Error('invalid-heart-rate-packet');
  return heartRate;
}

export function classifyProfile(name) {
  const value = String(name || '').toLowerCase();
  if (value.includes('anko')) return 'anko-ring';
  if (value.includes('j09')) return 'j09';
  return 'generic-ble';
}

export function bytesToHex(dataView) {
  if (!dataView) return '';
  return [...new Uint8Array(dataView.buffer, dataView.byteOffset, dataView.byteLength)]
    .map((byte) => byte.toString(16).padStart(2, '0')).join(' ').toUpperCase();
}

function decodeText(value) {
  return new TextDecoder().decode(value).replace(/\0/g, '').trim();
}

function uuidLabel(uuid, characteristic = false) {
  const normalized = String(uuid || '').toLowerCase();
  const labels = characteristic ? CHARACTERISTIC_LABELS : SERVICE_LABELS;
  const key = labels[normalized];
  if (key) return t(key);
  if (normalized.length === 36 && normalized.startsWith('0000')) return `UUID ${normalized.slice(4, 8).toUpperCase()}`;
  return normalized || t('devices.unknownUuid');
}

function propertyLabels(properties = {}) {
  return ['read', 'write', 'writeWithoutResponse', 'notify', 'indicate']
    .filter((key) => properties[key])
    .map((key) => t(`devices.property.${key}`)).join(', ');
}

export function createBluetooth({ state, onUpdate, onRecord, onToast, onNotice, onPersist }) {
  const subscriptions = new Map();
  let busy = false;
  let generation = 0;
  let disconnectHandler = null;

  const isCurrent = (token) => token === generation && state.connected && Boolean(state.bleServer);

  function setBusy(value) {
    busy = value;
    state.bleBusy = value;
    onUpdate();
  }

  function addCapability(capability) {
    if (!state.capabilities.includes(capability)) state.capabilities.push(capability);
  }

  function captureHeartRate(value, token) {
    if (!isCurrent(token)) return false;
    try {
      const heart = parseHeartRateValue(value);
      state.heart = heart;
      onRecord('heart_rate', heart, 'bpm', 'vendor_processed', state.deviceName || 'ble', {
        characteristicUuid: UUID.heartMeasurement,
        serviceUuid: UUID.heartRate,
        rawHex: bytesToHex(value),
        firmware: state.firmware,
      });
      return true;
    } catch {
      onToast(t('errors.invalidHeartPacket'));
      return false;
    }
  }

  async function stopSubscription(key, subscription) {
    subscription.characteristic.removeEventListener('characteristicvaluechanged', subscription.handler);
    if (subscriptions.get(key) === subscription) subscriptions.delete(key);
    try { await subscription.characteristic.stopNotifications(); } catch { /* Already stopped or disconnected. */ }
  }

  async function clearSubscriptions() {
    const pending = [...subscriptions.entries()];
    subscriptions.clear();
    state.vendorNotifications = [];
    for (const [key, subscription] of pending) await stopSubscription(key, subscription);
  }

  async function subscribe(characteristic, serviceUuid, entry, key, token) {
    if (!isCurrent(token)) return false;
    const normalizedUuid = characteristic.uuid.toLowerCase();
    const existing = subscriptions.get(key) || [...subscriptions.values()].find((item) => item.characteristic === characteristic || (serviceUuid === UUID.heartRate && item.serviceUuid === UUID.heartRate && item.characteristic.uuid.toLowerCase() === UUID.heartMeasurement));
    if (existing) {
      if (entry) existing.entry = entry;
      return true;
    }
    const subscription = { characteristic, serviceUuid, entry, handler: null };
    subscription.handler = (event) => {
      if (!isCurrent(token)) return;
      const value = event.target.value;
      if (subscription.entry) subscription.entry.value = bytesToHex(value);
      if (serviceUuid === UUID.heartRate && normalizedUuid === UUID.heartMeasurement) captureHeartRate(value, token);
      onUpdate();
    };
    characteristic.addEventListener('characteristicvaluechanged', subscription.handler);
    subscriptions.set(key, subscription);
    try {
      await characteristic.startNotifications();
    } catch {
      await stopSubscription(key, subscription);
      return false;
    }
    if (!isCurrent(token) || subscriptions.get(key) !== subscription) {
      await stopSubscription(key, subscription);
      return false;
    }
    if (!state.vendorNotifications.includes(characteristic.uuid)) state.vendorNotifications.push(characteristic.uuid);
    return true;
  }

  async function readOptional(token, serviceId, characteristicId, onValue) {
    const server = state.bleServer;
    if (!isCurrent(token) || !server) return false;
    try {
      const service = await server.getPrimaryService(serviceId);
      if (!isCurrent(token) || state.bleServer !== server) return false;
      const characteristic = await service.getCharacteristic(characteristicId);
      if (!isCurrent(token) || state.bleServer !== server || !characteristic.properties.read) return false;
      const value = await characteristic.readValue();
      if (!isCurrent(token) || state.bleServer !== server) return false;
      return onValue(value, characteristic) !== false;
    } catch { return false; }
  }

  async function readStandardState(token) {
    let readings = 0;
    const battery = await readOptional(token, 'battery_service', 'battery_level', (value) => {
      if (!value.byteLength) return false;
      const level = value.getUint8(0);
      if (level > 100) return false;
      state.battery = level;
      onRecord('battery', level, '%', 'raw', state.deviceName || 'ble', {
        characteristicUuid: '00002a19-0000-1000-8000-00805f9b34fb',
        serviceUuid: '0000180f-0000-1000-8000-00805f9b34fb',
        rawHex: bytesToHex(value),
        firmware: state.firmware,
      });
      return true;
    });
    if (battery) { addCapability('battery'); readings += 1; }
    const firmware = await readOptional(token, 'device_information', 'firmware_revision_string', (value) => {
      const text = decodeText(value);
      if (!text) return false;
      state.firmware = text.slice(0, 80);
      return true;
    });
    if (firmware) { addCapability('device_information'); readings += 1; }
    const deviceName = await readOptional(token, 'generic_access', 'device_name', (value) => {
      const text = decodeText(value);
      if (!text) return false;
      state.deviceName = text.slice(0, 120);
      return true;
    });
    if (deviceName) readings += 1;
    const heart = await readOptional(token, UUID.heartRate, UUID.heartMeasurement, (value) => captureHeartRate(value, token));
    if (heart) { addCapability('heart_rate'); readings += 1; }
    return readings;
  }

  async function inspectInternal(token, explicit) {
    const server = state.bleServer;
    if (!isCurrent(token) || !server) {
      if (explicit) onToast(t('errors.noConnectedDevice'));
      return 0;
    }
    const snapshot = [];
    try {
      const services = await server.getPrimaryServices();
      if (!isCurrent(token) || state.bleServer !== server) return 0;
      for (const service of services) {
        if (!isCurrent(token) || state.bleServer !== server) return 0;
        const serviceUuid = service.uuid.toLowerCase();
        const serviceEntry = {
          uuid: service.uuid,
          name: uuidLabel(serviceUuid),
          vendor: [UUID.vendorFef5, UUID.vendor56ff].includes(serviceUuid),
          characteristics: [],
        };
        let characteristics = [];
        try { characteristics = await service.getCharacteristics(); } catch { /* Browser-hidden characteristic list. */ }
        for (let index = 0; index < characteristics.length; index += 1) {
          if (!isCurrent(token) || state.bleServer !== server) return 0;
          const characteristic = characteristics[index];
          const characteristicUuid = characteristic.uuid.toLowerCase();
          const isHeart = serviceUuid === UUID.heartRate && characteristicUuid === UUID.heartMeasurement;
          const entry = { uuid: characteristic.uuid, name: uuidLabel(characteristicUuid, true), properties: propertyLabels(characteristic.properties), value: '' };
          serviceEntry.characteristics.push(entry);
          const safeStandardRead = !SENSITIVE_SERVICES.has(serviceUuid) && !RAW_VENDOR_SERVICES.has(serviceUuid) && !characteristicUuid.startsWith('00002a8');
          const rawVendorRead = RAW_VENDOR_SERVICES.has(serviceUuid);
          if (explicit && characteristic.properties.read && (safeStandardRead || rawVendorRead)) {
            try {
              const value = await characteristic.readValue();
              if (!isCurrent(token)) return 0;
              entry.value = characteristicUuid === '00002a00-0000-1000-8000-00805f9b34fb' ? decodeText(value) : bytesToHex(value);
            } catch { entry.value = t('devices.readFailed'); }
          }
          const safeSubscription = isHeart || (explicit && rawVendorRead);
          if (safeSubscription && (characteristic.properties.notify || characteristic.properties.indicate)) {
            const key = `${serviceUuid}/${characteristicUuid}/${index}`;
            await subscribe(characteristic, serviceUuid, entry, key, token);
          }
        }
        snapshot.push(serviceEntry);
      }
      if (!isCurrent(token) || state.bleServer !== server) return 0;
      state.gattSnapshot = snapshot;
      onUpdate();
      if (explicit) onToast(t('success.gattInspected', { services: snapshot.length }));
      return snapshot.length;
    } catch {
      if (isCurrent(token) && explicit) onToast(t('errors.gattInspection'));
      return 0;
    }
  }

  async function discover(token) {
    if (!isCurrent(token)) return;
    state.capabilities = [];
    state.gattSnapshot = [];
    state.vendorNotifications = [];
    state.deviceProfile = classifyProfile(state.deviceName);
    try {
      const services = await state.bleServer.getPrimaryServices();
      if (!isCurrent(token)) return;
      services.forEach((service) => {
        const uuid = service.uuid.toLowerCase();
        addCapability(`service:${uuid}`);
        if (uuid === UUID.vendorFef5) addCapability('vendor:fef5');
        if (uuid === UUID.vendor56ff) addCapability('vendor:56ff');
      });
    } catch { /* Service enumeration can be restricted by the browser. */ }
    await readStandardState(token);
    if (!isCurrent(token)) return;
    try {
      const service = await state.bleServer.getPrimaryService(UUID.heartRate);
      if (!isCurrent(token)) return;
      const characteristic = await service.getCharacteristic(UUID.heartMeasurement);
      if (!isCurrent(token)) return;
      state.heartCharacteristic = characteristic;
      if (characteristic.properties.notify || characteristic.properties.indicate) {
        const subscribed = await subscribe(characteristic, UUID.heartRate, null, `${UUID.heartRate}/${UUID.heartMeasurement}`, token);
        if (subscribed) addCapability('heart_rate');
      } else if (characteristic.properties.read) addCapability('heart_rate');
      try {
        state.heartControlPoint = await service.getCharacteristic(UUID.heartControl);
        if (state.heartControlPoint.properties.write || state.heartControlPoint.properties.writeWithoutResponse) addCapability('heart_rate_control_point');
      } catch { state.heartControlPoint = null; }
    } catch { state.heartCharacteristic = null; state.heartControlPoint = null; }
    if (!isCurrent(token)) return;
    state.lastSync = new Date();
    await inspectInternal(token, false);
    if (isCurrent(token)) {
      await onPersist?.();
      onUpdate();
    }
  }

  async function handleDisconnect(notify = true) {
    generation += 1;
    const device = state.bleDevice;
    const wasConnected = state.connected || Boolean(state.bleServer) || Boolean(device?.gatt?.connected);
    if (disconnectHandler && device) device.removeEventListener('gattserverdisconnected', disconnectHandler);
    disconnectHandler = null;
    state.bleDevice = null;
    state.connected = false;
    state.bleServer = null;
    state.heartCharacteristic = null;
    state.heartControlPoint = null;
    state.heart = null;
    state.battery = null;
    state.signal = null;
    state.firmware = '';
    state.capabilities = [];
    state.gattSnapshot = [];
    state.deviceProfile = 'unknown';
    onUpdate();
    if (device?.gatt?.connected) {
      try { device.gatt.disconnect(); } catch { /* Already disconnected. */ }
    }
    await clearSubscriptions();
    if (notify && wasConnected) {
      onNotice(t('devices.disconnectedNotice'), 'warning');
      onToast(t('success.bluetoothDisconnected'));
    } else if (!notify) onNotice('', 'info');
  }

  async function scan() {
    if (busy) { onToast(t('errors.deviceBusy')); return; }
    if (!navigator.bluetooth) {
      onNotice(t('errors.bluetoothUnsupported'), 'warning');
      onToast(t('errors.bluetoothUnsupported'));
      return;
    }
    setBusy(true);
    let token = generation;
    try {
      await handleDisconnect(false);
      token = ++generation;
      onNotice(t('devices.scanning'), 'info');
      const device = await navigator.bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: ['generic_access', 'generic_attribute', 'battery_service', 'heart_rate', 'device_information', 'human_interface_device', UUID.userData, UUID.vendorFef5, UUID.vendor56ff],
      });
      if (token !== generation) return;
      state.bleDevice = device;
      state.deviceName = device.name || t('devices.unknownDevice');
      state.deviceId = device.id || '';
      disconnectHandler = () => { handleDisconnect().catch(() => onToast(t('errors.deviceAction'))); };
      device.addEventListener('gattserverdisconnected', disconnectHandler);
      if (!device.gatt) throw new Error('gatt-unavailable');
      const server = await device.gatt.connect();
      if (token !== generation) {
        try { device.gatt.disconnect(); } catch { /* Superseded operation. */ }
        return;
      }
      state.bleServer = server;
      state.connected = true;
      await discover(token);
      if (token !== generation) return;
      onNotice(t('success.bluetoothConnected', { name: state.deviceName }), 'info');
      onToast(t('success.bluetoothConnected', { name: state.deviceName }));
    } catch (error) {
      if (token !== generation) return;
      await handleDisconnect(false);
      const message = error?.name === 'NotFoundError' ? t('errors.bluetoothCancelled') : t('errors.bluetoothFailed');
      onNotice(message, 'warning');
      onToast(message);
    } finally { setBusy(false); }
  }

  async function disconnect() {
    await handleDisconnect();
  }

  async function refresh() {
    if (busy) { onToast(t('errors.deviceBusy')); return; }
    if (!state.connected || !state.bleServer) { onToast(t('errors.noConnectedDevice')); return; }
    setBusy(true);
    const token = generation;
    try {
      const readings = await readStandardState(token);
      if (!isCurrent(token)) return;
      state.lastSync = new Date();
      await onPersist?.();
      onUpdate();
      onToast(readings ? t('success.deviceRefreshed', { count: readings }) : t('errors.noReadableCharacteristics'));
    } finally { setBusy(false); }
  }

  async function inspect() {
    if (busy) { onToast(t('errors.deviceBusy')); return 0; }
    if (!state.connected || !state.bleServer) { onToast(t('errors.noConnectedDevice')); return 0; }
    setBusy(true);
    try { return await inspectInternal(generation, true); }
    finally { setBusy(false); }
  }

  async function resetEnergy() {
    if (busy) { onToast(t('errors.deviceBusy')); return; }
    if (!state.heartControlPoint || !state.connected) { onToast(t('errors.noConnectedDevice')); return; }
    setBusy(true);
    const token = generation;
    const characteristic = state.heartControlPoint;
    try {
      if (!characteristic.properties.write && !characteristic.properties.writeWithoutResponse) throw new Error('write-unsupported');
      const command = new Uint8Array([1]);
      if (characteristic.properties.write) await characteristic.writeValue(command);
      else await characteristic.writeValueWithoutResponse(command);
      if (isCurrent(token)) onToast(t('success.energyReset'));
    } catch {
      if (isCurrent(token)) onToast(t('errors.energyReset'));
    } finally { setBusy(false); }
  }

  return { scan, disconnect, refresh, inspect, resetEnergy, handleDisconnect };
}
