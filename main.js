const t = (key, values) => window.miniappI18n?.t(key, values) ?? key;
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const storage = window.miniappsAI?.storage;
const STORE_KEY = 'ringwatch-live-state';
const GITHUB_FILES = ['index.html', 'main.js', 'styles.css', 'manifest.webmanifest', 'service-worker.js', 'locales/en.json', 'miniapp.i18n.json'];
const BLE_UUID = {
  heartRate: '0000180d-0000-1000-8000-00805f9b34fb',
  userData: '0000181c-0000-1000-8000-00805f9b34fb',
  hid: '00001812-0000-1000-8000-00805f9b34fb',
  vendorFef5: '0000fef5-0000-1000-8000-00805f9b34fb',
  vendor56ff: '000056ff-0000-1000-8000-00805f9b34fb',
};
const KNOWN_CHARACTERISTICS = {
  '00002a00-0000-1000-8000-00805f9b34fb': 'Device Name',
  '00002a05-0000-1000-8000-00805f9b34fb': 'Service Changed',
  '00002a37-0000-1000-8000-00805f9b34fb': 'Heart Rate Measurement',
  '00002a38-0000-1000-8000-00805f9b34fb': 'Body Sensor Location',
  '00002a39-0000-1000-8000-00805f9b34fb': 'Heart Rate Control Point',
  '00002a4a-0000-1000-8000-00805f9b34fb': 'HID Information',
  '00002a4b-0000-1000-8000-00805f9b34fb': 'Report Map',
  '00002a4c-0000-1000-8000-00805f9b34fb': 'HID Control Point',
  '00002a4d-0000-1000-8000-00805f9b34fb': 'HID Report',
  '00002a4e-0000-1000-8000-00805f9b34fb': 'Protocol Mode',
};

const state = {
  connected: false,
  deviceName: '',
  deviceId: '',
  firmware: '',
  battery: null,
  signal: null,
  heart: null,
  steps: null,
  sleep: null,
  spo2: null,
  motion: null,
  motionEnabled: false,
  locationEnabled: false,
  lastSync: null,
  records: [],
  capabilities: [],
  bleDevice: null,
  bleServer: null,
  heartCharacteristic: null,
  heartControlPoint: null,
  gattSnapshot: [],
  vendorNotifications: [],
  deviceProfile: 'unknown',
  motionListener: null,
  locationWatch: null,
  lastMotionRecord: 0,
  githubToken: '',
  githubUser: null,
  githubRepo: 'onegayunicorn/RingWatch-Pro',
  githubBranch: 'main',
};

const metrics = [
  { id: 'heart_rate', label: 'metrics.heartRate', get: () => state.heart, unit: 'metrics.bpm', quality: 'quality.raw', source: 'metrics.sourceBle' },
  { id: 'steps', label: 'metrics.steps', get: () => state.steps, unit: 'metrics.stepsUnit', quality: 'quality.vendor', source: 'metrics.sourceBle' },
  { id: 'sleep_duration', label: 'metrics.sleep', get: () => state.sleep, unit: 'metrics.lastNight', quality: 'quality.vendor', source: 'metrics.sourceBle' },
  { id: 'blood_oxygen', label: 'metrics.oxygen', get: () => state.spo2, unit: 'metrics.percent', quality: 'quality.raw', source: 'metrics.sourceBle' },
  { id: 'motion_intensity', label: 'metrics.motion', get: () => state.motion, unit: 'metrics.motionUnit', quality: 'quality.raw', source: 'metrics.sourcePhone' },
  { id: 'battery', label: 'metrics.battery', get: () => state.battery, unit: 'metrics.percent', quality: 'quality.raw', source: 'metrics.sourceBle' },
];

function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>'"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character]);
}

function safeParse(raw, fallback) {
  try { return raw ? JSON.parse(raw) : fallback; } catch { return fallback; }
}

async function loadState() {
  if (!storage) return;
  try {
    const saved = safeParse(await storage.getItem(STORE_KEY), null);
    if (!saved || typeof saved !== 'object') return;
    Object.assign(state, saved, { lastSync: saved.lastSync ? new Date(saved.lastSync) : null });
    state.records = Array.isArray(saved.records) ? saved.records.slice(-500) : [];
    state.githubToken = '';
  } catch { showToast(t('errors.storageRead')); }
}

async function saveState() {
  if (!storage) return;
  try {
    await storage.setItem(STORE_KEY, JSON.stringify({
      connected: false,
      deviceName: state.deviceName,
      deviceId: state.deviceId,
      firmware: state.firmware,
      motionEnabled: state.motionEnabled,
      locationEnabled: state.locationEnabled,
      records: state.records.slice(-500),
      lastSync: state.lastSync,
    }));
  } catch { showToast(t('errors.storageWrite')); }
}

function showToast(message) {
  const toast = $('#toast');
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add('show');
  window.clearTimeout(showToast.timer);
  showToast.timer = window.setTimeout(() => toast.classList.remove('show'), 3200);
}

function setPage(page) {
  const target = page || 'dashboard';
  $$('.page').forEach((item) => item.classList.toggle('active', item.dataset.page === target));
  $$('[data-page-target]').forEach((item) => item.classList.toggle('active', item.dataset.pageTarget === target));
  window.location.hash = target;
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function valueText(value, unitKey) {
  if (value === null || value === undefined || value === '') return t('metrics.unavailable');
  if (typeof value === 'number') return `${Number.isInteger(value) ? value : value.toFixed(1)} ${t(unitKey)}`;
  return `${value} ${t(unitKey)}`;
}

function renderMetricCard(metric) {
  const value = metric.get();
  const available = value !== null && value !== undefined && value !== '';
  return `<article class="metric-card card"><p class="eyebrow">${t(metric.label)}</p><h3 class="metric-value">${available ? escapeHTML(valueText(value, metric.unit)) : '—'}</h3><div class="metric-meta"><span>${available ? t(metric.source) : t('metrics.noSource')}</span><span class="quality ${metric.quality.includes('vendor') ? 'estimated' : metric.quality.includes('derived') ? 'derived' : 'raw'}">${t(available ? metric.quality : 'quality.unavailable')}</span></div></article>`;
}

function renderMetrics() {
  const markup = metrics.map(renderMetricCard).join('');
  $('#dashboardMetrics').innerHTML = markup;
  $('#healthMetrics').innerHTML = markup;
  $('#heroHeart').textContent = state.heart === null ? '—' : String(state.heart);
  $('#heroBattery').textContent = state.battery === null ? '—' : `${state.battery}%`;
  $('#heroSignal').textContent = state.signal === null ? t('metrics.unavailable') : `${state.signal} dBm`;
  $('#heroFirmware').textContent = state.firmware || '—';
  $('#lastSync').textContent = state.lastSync ? relativeTime(state.lastSync) : '—';
  $('#recordCount').textContent = String(state.records.length);
  $('#storageMeter').style.width = `${Math.min(100, state.records.length / 5)}%`;
}

function relativeTime(date) {
  const seconds = Math.max(0, Math.round((Date.now() - new Date(date).getTime()) / 1000));
  if (seconds < 12) return t('common.justNow');
  if (seconds < 60) return t('common.secondsAgo', { count: seconds });
  return t('common.minutesAgo', { count: Math.round(seconds / 60) });
}

function setLiveStatus() {
  const live = state.connected;
  $('#liveLabel').textContent = live ? t('common.deviceLive') : t('common.noDevice');
  $('#liveDot').className = `status-dot${live ? ' online' : ''}`;
  $('#connectionChip').className = `status-chip ${live ? 'connected' : 'neutral'}`;
  $('#connectionChip').textContent = t(live ? 'devices.connected' : 'devices.notConnected');
  $('#primaryDeviceName').textContent = state.deviceName || t('devices.noDevice');
  $('#deviceState').textContent = t(live ? 'devices.connectedReading' : 'devices.awaitingConnection');
  $('#sensorStatus').textContent = state.motionEnabled ? t('common.allowed') : t('common.notRequested');
}

function renderDevices() {
  setLiveStatus();
  const deviceMarkup = state.deviceName ? `<article class="device-card card"><div class="device-summary"><div class="ring-illustration"><span></span></div><div><p class="eyebrow">${t('devices.primary')}</p><h3>${escapeHTML(state.deviceName)}</h3><p>${t('devices.bleDevice')} · ${state.connected ? t('devices.connected') : t('devices.disconnected')}</p></div></div><div class="device-stats"><div><span>${t('devices.status')}</span><b>${t(state.connected ? 'devices.connected' : 'devices.disconnected')}</b></div><div><span>${t('devices.battery')}</span><b>${state.battery === null ? '—' : `${state.battery}%`}</b></div><div><span>${t('devices.lastSync')}</span><b>${state.lastSync ? relativeTime(state.lastSync) : '—'}</b></div></div><div class="device-actions"><button class="outline-button" data-device-action="sync">${t('devices.sync')}</button><button class="outline-button" data-device-action="inspect">${t('devices.inspect')}</button>${state.connected ? `<button class="outline-button" data-device-action="disconnect">${t('devices.disconnect')}</button>` : ''}</div></article>` : `<article class="empty-state card"><div class="empty-icon">BLE</div><h3>${t('devices.noDevice')}</h3><p>${t('devices.noDeviceCopy')}</p><button class="primary-button" data-device-action="scan">${t('devices.scan')}</button></article>`;
  $('#deviceList').innerHTML = deviceMarkup;
  const bluetoothState = !navigator.bluetooth ? 'common.unavailable' : state.connected ? 'common.active' : 'common.available';
  const bluetoothClass = bluetoothState === 'common.unavailable' ? 'warning' : state.connected ? 'connected' : 'neutral';
  const capabilities = [
    ['devices.bluetooth', 'devices.bluetoothCopy', bluetoothState, bluetoothClass],
    ['devices.batteryCapability', 'devices.batteryCapabilityCopy', state.capabilities.includes('battery') ? 'common.verified' : 'common.unavailable', state.capabilities.includes('battery') ? 'connected' : 'neutral'],
    ['devices.heartCapability', 'devices.heartCapabilityCopy', state.capabilities.includes('heart_rate') ? 'common.verified' : 'common.unavailable', state.capabilities.includes('heart_rate') ? 'connected' : 'neutral'],
    ['devices.motion', 'devices.motionCopy', state.motionEnabled ? 'common.allowed' : 'common.notRequested', state.motionEnabled ? 'connected' : 'neutral'],
    ['devices.gatt', 'devices.gattCopy', state.capabilities.length ? 'common.inspected' : 'common.notInspected', state.capabilities.length ? 'connected' : 'neutral'],
    ['devices.proprietary', 'devices.proprietaryCopy', 'common.unavailable', 'warning'],
  ];
  $('#capabilityList').innerHTML = capabilities.map(([title, copy, status, statusClass]) => `<article class="capability-card card"><h3>${t(title)}</h3><p>${t(copy)}</p><span class="status-chip ${statusClass}">${t(status)}</span></article>`).join('');
}

function renderIntegrations() {
  const items = [
    { mark: 'MT', title: 'integrations.mindTitle', copy: 'integrations.mindCopy', status: 'integrations.notConnected', list: ['integrations.mindLine1', 'integrations.mindLine2'], action: 'integrations.setupGuide', key: 'mind' },
    { mark: 'BD', title: 'integrations.brainTitle', copy: 'integrations.brainCopy', status: 'integrations.infoOnly', list: ['integrations.brainLine1', 'integrations.brainLine2'], action: 'integrations.viewInfo', key: 'brain' },
    { mark: 'HP', title: 'integrations.hostTitle', copy: 'integrations.hostCopy', status: 'integrations.notConnected', list: ['integrations.hostLine1', 'integrations.hostLine2'], action: 'integrations.configureEndpoint', key: 'host' },
  ];
  $('#integrationList').innerHTML = items.map((item) => `<article class="integration-card card"><div class="integration-mark">${item.mark}</div><div class="card-heading"><h3>${t(item.title)}</h3><span class="status-chip neutral">${t(item.status)}</span></div><p>${t(item.copy)}</p><ul>${item.list.map((line) => `<li>${t(line)}</li>`).join('')}</ul><div class="integration-actions"><button class="outline-button" data-integration="${item.key}">${t(item.action)}</button></div></article>`).join('');
}

function renderCharts() {
  const heartRecords = state.records.filter((record) => record.metric === 'heart_rate' && Number.isFinite(record.value)).slice(-24);
  const heartChart = $('#heartChart');
  const sleepChart = $('#sleepChart');
  if (!heartRecords.length) {
    heartChart.innerHTML = `<span class="chart-empty">${t('analytics.noHeartData')}</span>`;
    $('#heartChartValue').textContent = `— ${t('metrics.bpm')}`;
    $('#heartChartSummary').textContent = t('analytics.noHeartData');
  } else {
    const values = heartRecords.map((record) => record.value);
    const min = Math.min(...values) - 2;
    const max = Math.max(...values) + 2;
    heartChart.innerHTML = values.map((value, index) => { const top = 92 - ((value - min) / Math.max(1, max - min)) * 78; return `<span class="chart-point" style="left:${values.length === 1 ? 50 : 3 + index * (94 / (values.length - 1))}%;top:${top}%" aria-hidden="true"></span>`; }).join('');
    const latest = values[values.length - 1];
    $('#heartChartValue').textContent = `${latest} ${t('metrics.bpm')}`;
    $('#heartChartSummary').textContent = t('analytics.heartRecords', { count: values.length });
  }
  sleepChart.innerHTML = `<span class="chart-empty">${t('analytics.noSleepData')}</span>`;
}

function recordMetric(metric, value, unit, quality, source) {
  if (!Number.isFinite(value)) return;
  const timestamp = new Date().toISOString();
  state.records.push({ id: `rec_${Date.now()}_${state.records.length + 1}`, metric, value, unit, timestamp, source, quality });
  state.records = state.records.slice(-500);
  state.lastSync = new Date(timestamp);
}

function parseHeartRate(event) {
  const value = event.target.value;
  const flags = value.getUint8(0);
  const heart = (flags & 1) ? value.getUint16(1, true) : value.getUint8(1);
  state.heart = heart;
  recordMetric('heart_rate', heart, 'bpm', 'raw', state.deviceName || 'ble');
  renderAllLive();
  saveState();
}

async function readOptionalCharacteristic(serviceId, characteristicId, onValue) {
  try {
    const service = await state.bleServer.getPrimaryService(serviceId);
    const characteristic = await service.getCharacteristic(characteristicId);
    const value = await characteristic.readValue();
    onValue(value);
    return true;
  } catch { return false; }
}

function decodeText(value) {
  return new TextDecoder().decode(value).replace(/\0/g, '').trim();
}

async function discoverDevice() {
  state.capabilities = [];
  const batteryFound = await readOptionalCharacteristic('battery_service', 'battery_level', (value) => {
    state.battery = value.getUint8(0);
    recordMetric('battery', state.battery, '%', 'raw', state.deviceName || 'ble');
  });
  if (batteryFound) state.capabilities.push('battery');
  try {
    const service = await state.bleServer.getPrimaryService('heart_rate');
    const characteristic = await service.getCharacteristic('heart_rate_measurement');
    state.heartCharacteristic = characteristic;
    characteristic.addEventListener('characteristicvaluechanged', parseHeartRate);
    await characteristic.startNotifications();
    state.capabilities.push('heart_rate');
  } catch { state.heartCharacteristic = null; }
  const firmwareFound = await readOptionalCharacteristic('device_information', 'firmware_revision_string', (value) => { state.firmware = decodeText(value); });
  if (firmwareFound) state.capabilities.push('device_information');
  try {
    const services = await state.bleServer.getPrimaryServices();
    state.capabilities.push(...services.map((service) => `service:${service.uuid}`).filter((item) => !state.capabilities.includes(item)));
  } catch { /* Browser may restrict service enumeration. */ }
  state.lastSync = new Date();
  renderAllLive();
  await saveState();
}

async function scanBluetooth() {
  const notice = $('#bluetoothNotice');
  if (!navigator.bluetooth) {
    notice.hidden = false; notice.className = 'notice warning'; notice.textContent = t('errors.bluetoothUnsupported'); showToast(t('errors.bluetoothUnsupported')); return;
  }
  try {
    notice.hidden = false; notice.className = 'notice info'; notice.textContent = t('devices.scanning');
    const device = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: ['battery_service', 'heart_rate', 'device_information'] });
    state.bleDevice = device;
    state.deviceName = device.name || t('devices.unknownDevice');
    state.deviceId = device.id || '';
    device.addEventListener('gattserverdisconnected', handleDisconnect);
    if (!device.gatt) throw new Error('gatt-unavailable');
    state.bleServer = await device.gatt.connect();
    state.connected = true;
    await discoverDevice();
    notice.className = 'notice info'; notice.textContent = t('success.bluetoothConnected', { name: state.deviceName });
    showToast(t('success.bluetoothConnected', { name: state.deviceName }));
  } catch (error) {
    notice.className = 'notice warning'; notice.textContent = error?.name === 'NotFoundError' ? t('errors.bluetoothCancelled') : t('errors.bluetoothFailed');
    showToast(error?.name === 'NotFoundError' ? t('errors.bluetoothCancelled') : t('errors.bluetoothFailed'));
  }
}

function handleDisconnect() {
  state.connected = false; state.bleServer = null; state.heartCharacteristic = null;
  renderAllLive(); saveState(); showToast(t('success.bluetoothDisconnected'));
}

async function disconnectBluetooth() {
  try { if (state.bleDevice?.gatt?.connected) state.bleDevice.gatt.disconnect(); } catch { /* Already disconnected. */ }
  handleDisconnect();
}

async function refreshDevice() {
  if (!state.connected || !state.bleServer) { showToast(t('errors.noConnectedDevice')); return; }
  const read = await readOptionalCharacteristic('battery_service', 'battery_level', (value) => { state.battery = value.getUint8(0); recordMetric('battery', state.battery, '%', 'raw', state.deviceName); });
  state.lastSync = new Date(); await saveState(); renderAllLive(); showToast(read ? t('success.deviceRefreshed') : t('errors.noReadableCharacteristics'));
}

async function inspectDevice() {
  if (!state.connected) { showToast(t('errors.noConnectedDevice')); return; }
  showToast(t('success.inspected', { count: state.capabilities.length }));
}

function motionHandler(event) {
  const acceleration = event.accelerationIncludingGravity || event.acceleration;
  if (!acceleration) return;
  const x = Number(acceleration.x) || 0; const y = Number(acceleration.y) || 0; const z = Number(acceleration.z) || 0;
  const magnitude = Math.sqrt(x * x + y * y + z * z);
  state.motion = magnitude;
  if (Date.now() - state.lastMotionRecord > 1500) { state.lastMotionRecord = Date.now(); recordMetric('motion_intensity', magnitude, 'm/s²', 'raw', 'phone-motion'); saveState(); renderMetrics(); }
}

async function requestMotion() {
  try {
    if (typeof DeviceMotionEvent === 'undefined') throw new Error('unsupported');
    if (typeof DeviceMotionEvent.requestPermission === 'function' && await DeviceMotionEvent.requestPermission() !== 'granted') throw new Error('denied');
    if (!state.motionEnabled) window.addEventListener('devicemotion', motionHandler, { passive: true });
    state.motionEnabled = true; $('#motionToggle').checked = true; $('#permissionStatus').textContent = t('common.allowed');
    renderAllLive(); await saveState(); showToast(t('success.motionAllowed'));
  } catch (error) { showToast(error.message === 'unsupported' ? t('errors.motionUnsupported') : t('errors.permissionDenied')); }
}

function stopMotion() { window.removeEventListener('devicemotion', motionHandler); state.motionEnabled = false; state.motion = null; saveState(); renderAllLive(); }

function requestLocation() {
  if (!navigator.geolocation) { showToast(t('errors.locationUnsupported')); return; }
  if (state.locationWatch !== null) { navigator.geolocation.clearWatch(state.locationWatch); state.locationWatch = null; state.locationEnabled = false; $('#locationToggle').checked = false; saveState(); showToast(t('success.locationStopped')); return; }
  state.locationWatch = navigator.geolocation.watchPosition(() => { state.locationEnabled = true; $('#locationToggle').checked = true; $('#permissionStatus').textContent = t('common.allowed'); saveState(); renderAllLive(); }, () => showToast(t('errors.permissionDenied')), { enableHighAccuracy: false, maximumAge: 30000, timeout: 7000 });
}

function exportSnapshot() {
  const snapshot = { app: 'RingWatch Pro', exportedAt: new Date().toISOString(), device: { name: state.deviceName || null, id: state.deviceId || null, firmware: state.firmware || null, capabilities: state.capabilities }, records: state.records, privacy: 'Captured locally; no simulated records.' };
  try {
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = 'ringwatch-telemetry-snapshot.json'; link.click(); URL.revokeObjectURL(url); showToast(t('success.exported'));
  } catch { showToast(t('errors.exportFailed')); }
}

function installPwa() {
  if (!window.deferredInstallPrompt) { showToast(t('common.installHint')); return; }
  window.deferredInstallPrompt.prompt(); window.deferredInstallPrompt.userChoice.catch(() => {}); window.deferredInstallPrompt = null; $('#installButton').hidden = true;
}

function renderAllLive() { renderMetrics(); renderDevices(); renderCharts(); setLiveStatus(); }

function validRepo(repo) { return /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo); }
function githubApiUrl(path) { return `https://api.github.com${path}`; }

async function githubRequest(path, options = {}) {
  if (!state.githubToken) throw new Error(t('github.notAuthenticated'));
  const response = await fetch(githubApiUrl(path), { ...options, headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${state.githubToken}`, 'X-GitHub-Api-Version': '2022-11-28', ...(options.headers || {}) } });
  if (!response.ok) {
    let message = `${response.status} ${response.statusText}`;
    try { const body = await response.json(); if (body.message) message = body.message; } catch { /* Non-JSON error. */ }
    throw new Error(message);
  }
  return response.status === 204 ? null : response.json();
}

function githubRepoValue() { return $('#githubRepo').value.trim(); }
function githubBranchValue() { return $('#githubBranch').value.trim() || 'main'; }
function setGitHubStatus(element, message, error = false) { element.textContent = message; element.className = `status-line${error ? ' error-text' : ''}`; }
function setGitHubReady(ready) { $('#githubPushButton').disabled = !ready; $('#githubPagesButton').disabled = !ready; $('#githubDisconnectButton').hidden = !ready; $('#githubConnectButton').textContent = t(ready ? 'github.revalidate' : 'github.authenticate'); }

async function authenticateGitHub() {
  const token = $('#githubToken').value.trim(); const repo = githubRepoValue(); const branch = githubBranchValue();
  if (!token) { setGitHubStatus($('#githubAuthStatus'), t('github.tokenRequired'), true); return; }
  if (!validRepo(repo)) { setGitHubStatus($('#githubAuthStatus'), t('github.invalidRepo'), true); return; }
  state.githubToken = token; state.githubRepo = repo; state.githubBranch = branch;
  setGitHubStatus($('#githubAuthStatus'), t('github.validating'));
  try {
    const user = await githubRequest('/user');
    await githubRequest(`/repos/${repo}`);
    state.githubUser = user;
    $('#githubChip').className = 'status-chip connected'; $('#githubChip').textContent = t('github.authenticatedAs', { name: user.login });
    setGitHubReady(true); setGitHubStatus($('#githubAuthStatus'), t('github.authenticatedCopy', { name: user.login }));
    showToast(t('success.githubAuthenticated'));
  } catch (error) {
    state.githubToken = ''; state.githubUser = null; setGitHubReady(false); setGitHubStatus($('#githubAuthStatus'), t('github.apiError', { message: error.message }), true); showToast(t('errors.githubAuth'));
  }
}

function disconnectGitHub() {
  state.githubToken = ''; state.githubUser = null; $('#githubToken').value = ''; $('#githubChip').className = 'status-chip neutral'; $('#githubChip').textContent = t('github.notAuthenticated'); setGitHubReady(false); setGitHubStatus($('#githubAuthStatus'), t('github.disconnected')); setGitHubStatus($('#githubActionStatus'), ''); $('#githubPagesLink').hidden = true; showToast(t('success.githubDisconnected'));
}

async function readWorkspaceFiles() {
  const files = [];
  for (const path of GITHUB_FILES) {
    const response = await fetch(path, { cache: 'no-store' });
    if (!response.ok) throw new Error(`${path}: ${response.status}`);
    files.push({ path, content: await response.text() });
  }
  return files;
}

async function pushAllFiles() {
  if (!state.githubToken) { showToast(t('github.notAuthenticated')); return; }
  const button = $('#githubPushButton'); button.disabled = true; setGitHubStatus($('#githubActionStatus'), t('github.readingFiles'));
  try {
    const repo = state.githubRepo; const branch = state.githubBranch; const files = await readWorkspaceFiles();
    const ref = await githubRequest(`/repos/${repo}/git/ref/heads/${encodeURIComponent(branch)}`);
    const headSha = ref.object.sha; const commit = await githubRequest(`/repos/${repo}/git/commits/${headSha}`);
    const tree = [];
    for (const file of files) {
      setGitHubStatus($('#githubActionStatus'), t('github.uploadingFile', { path: file.path }));
      const blob = await githubRequest(`/repos/${repo}/git/blobs`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: file.content, encoding: 'utf-8' }) });
      tree.push({ path: file.path, mode: '100644', type: 'blob', sha: blob.sha });
    }
    const newTree = await githubRequest(`/repos/${repo}/git/trees`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ base_tree: commit.tree.sha, tree }) });
    const message = $('#githubCommitMessage').value.trim() || t('github.defaultCommit');
    const newCommit = await githubRequest(`/repos/${repo}/git/commits`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message, tree: newTree.sha, parents: [headSha] }) });
    await githubRequest(`/repos/${repo}/git/refs/heads/${encodeURIComponent(branch)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sha: newCommit.sha, force: false }) });
    setGitHubStatus($('#githubActionStatus'), t('github.commitSuccess', { sha: newCommit.sha.slice(0, 7) })); showToast(t('success.githubCommitted'));
  } catch (error) { setGitHubStatus($('#githubActionStatus'), t('github.apiError', { message: error.message }), true); showToast(t('errors.githubCommit')); }
  finally { button.disabled = false; }
}

async function deployGitHubPages() {
  if (!state.githubToken) { showToast(t('github.notAuthenticated')); return; }
  const button = $('#githubPagesButton'); button.disabled = true; setGitHubStatus($('#githubActionStatus'), t('github.pagesWorking'));
  try {
    const payload = { source: { branch: state.githubBranch, path: '/' } };
    try { await githubRequest(`/repos/${state.githubRepo}/pages`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }); }
    catch (error) { if (!/already (exists|enabled)|custom domain/i.test(error.message)) throw error; await githubRequest(`/repos/${state.githubRepo}/pages`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }); }
    const [owner, repoName] = state.githubRepo.split('/'); const url = `https://${owner}.github.io/${repoName}/`;
    const link = $('#githubPagesLink'); link.href = url; link.textContent = t('github.openPages', { url }); link.hidden = false; setGitHubStatus($('#githubActionStatus'), t('github.pagesSuccess')); showToast(t('success.githubPages'));
  } catch (error) { setGitHubStatus($('#githubActionStatus'), t('github.apiError', { message: error.message }), true); showToast(t('errors.githubPages')); }
  finally { button.disabled = false; }
}

function renderGitHubFiles() { $('#githubFileList').innerHTML = GITHUB_FILES.map((path) => `<span class="github-file">${escapeHTML(path)}</span>`).join(''); }

function bindEvents() {
  document.addEventListener('click', (event) => {
    const pageButton = event.target.closest('[data-page-target]');
    if (pageButton) { setPage(pageButton.dataset.pageTarget); const close = pageButton.dataset.close; if (close) $(`#${close}`).hidden = true; }
    const closeButton = event.target.closest('[data-close]'); if (closeButton) $(`#${closeButton.dataset.close}`).hidden = true;
    const action = event.target.closest('[data-device-action]');
    if (action) { const type = action.dataset.deviceAction; if (type === 'scan') scanBluetooth(); else if (type === 'sync') refreshDevice(); else if (type === 'disconnect') disconnectBluetooth(); else if (type === 'inspect') inspectDevice(); }
    const integration = event.target.closest('[data-integration]'); if (integration) showToast(t(`integrations.${integration.dataset.integration}Toast`));
  });
  $('#refreshButton')?.addEventListener('click', refreshDevice); $('#bluetoothButton')?.addEventListener('click', scanBluetooth); $('#sensorButton')?.addEventListener('click', requestMotion); $('#sensorButtonTwo')?.addEventListener('click', requestMotion);
  $('#motionToggle')?.addEventListener('change', (event) => event.target.checked ? requestMotion() : stopMotion()); $('#locationToggle')?.addEventListener('change', requestLocation); $('#exportButton')?.addEventListener('click', exportSnapshot); $('#installButton')?.addEventListener('click', installPwa);
  $('#notificationButton')?.addEventListener('click', () => showToast(t('common.noNotifications'))); $('#profileButton')?.addEventListener('click', () => { $('#profileMenu').hidden = false; });
  $$('[data-range], [data-analytics-range]').forEach((button) => button.addEventListener('click', () => { const group = button.dataset.range ? '[data-range]' : '[data-analytics-range]'; $$(group).forEach((item) => item.classList.remove('active')); button.classList.add('active'); showToast(t('success.rangeChanged', { range: button.textContent })); }));
  $('#clearButton')?.addEventListener('click', async () => { state.records = []; await saveState(); renderAllLive(); showToast(t('success.cleared')); });
  $('#searchInput')?.addEventListener('input', (event) => { const query = event.target.value.trim().toLowerCase(); $$('#deviceList .device-card').forEach((card) => { card.hidden = Boolean(query) && !card.textContent.toLowerCase().includes(query); }); });
  $('#githubConnectButton')?.addEventListener('click', authenticateGitHub); $('#githubDisconnectButton')?.addEventListener('click', disconnectGitHub); $('#githubPushButton')?.addEventListener('click', pushAllFiles); $('#githubPagesButton')?.addEventListener('click', deployGitHubPages);
}

function initPwa() {
  window.addEventListener('beforeinstallprompt', (event) => { event.preventDefault(); window.deferredInstallPrompt = event; $('#installButton').hidden = false; });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('service-worker.js').catch(() => {});
}

async function init() {
  await loadState();
  state.motionEnabled = false; state.locationEnabled = false; state.locationWatch = null;
  bindEvents(); renderGitHubFiles(); renderIntegrations(); renderAllLive(); initPwa();
  $('#motionToggle').checked = false; $('#locationToggle').checked = false;
  const initialPage = window.location.hash.replace('#', ''); if (initialPage && $(`#page-${initialPage}`)) setPage(initialPage);
  window.setInterval(() => { if (state.lastSync) { $('#lastSync').textContent = relativeTime(state.lastSync); } }, 30000);
}

document.addEventListener('DOMContentLoaded', init);
