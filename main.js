import { initI18n, t } from './i18n.js';
import { createStorage } from './storage.js';
import { createGitHubUI } from './github-ui.js';
import { createBluetooth } from './bluetooth.js';
import { sanitizeRecords, createRecord, filterRecordsByRange, latestByMetric } from './telemetry.js';
import { createIntegrationsUI } from './integrations-ui.js';
import { createDevicesUI } from './devices-ui.js';
import { createChartsUI } from './charts-ui.js';
import { createSessionsUI } from './sessions.js';
import { createIntegrationLab } from './integration-lab.js';
import { createBridgePoller } from './bridge-poller.js';
import { createExporter } from './export.js';
import { createPwa } from './pwa.js';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const storage = createStorage('ringwatch-live-state');
const labStorage = createStorage('ringwatch-integration-lab');
const PAGES = ['dashboard', 'devices', 'sessions', 'health', 'analytics', 'integrations', 'lab', 'github', 'settings'];
const state = {
  connected: false, bleBusy: false, deviceName: '', deviceId: '', firmware: '',
  battery: null, signal: null, heart: null, motion: null, motionEnabled: false,
  locationEnabled: false, locationWatch: null, lastSync: null, records: [],
  capabilities: [], bleDevice: null, bleServer: null, heartCharacteristic: null,
  heartControlPoint: null, gattSnapshot: [], vendorNotifications: [], deviceProfile: 'unknown',
  lastMotionRecord: 0, recordSequence: 0, healthRange: 'today', analyticsRange: '7d', hostPilot: null,
  bridge: null, bridgePoller: null,
};

const metrics = [
  { id: 'heart_rate', label: 'metrics.heartRate', get: () => state.heart, unit: 'metrics.bpm', source: 'metrics.sourceBle' },
  { id: 'steps', label: 'metrics.steps', get: () => null, unit: 'metrics.stepsUnit', source: 'metrics.sourceBle' },
  { id: 'sleep_duration', label: 'metrics.sleep', get: () => null, unit: 'metrics.hours', source: 'metrics.sourceBle' },
  { id: 'blood_oxygen', label: 'metrics.oxygen', get: () => null, unit: 'metrics.percent', source: 'metrics.sourceBle' },
  { id: 'motion_intensity', label: 'metrics.motion', get: () => state.motion, unit: 'metrics.motionUnit', source: 'metrics.sourcePhoneDerived' },
  { id: 'battery', label: 'metrics.battery', get: () => state.battery, unit: 'metrics.percent', source: 'metrics.sourceBle' },
];

function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>'"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character]);
}
function safeParse(raw) { try { return raw ? JSON.parse(raw) : null; } catch { return null; } }
function showToast(message) {
  const toast = $('#toast');
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove('show'), 3600);
}
function setText(selector, value) {
  const element = $(selector);
  if (!element) return;
  element.removeAttribute('data-i18n');
  element.textContent = value;
}
function valueText(value, unitKey) {
  if (!Number.isFinite(value)) return '—';
  return `${Number.isInteger(value) ? value : value.toFixed(1)} ${t(unitKey)}`;
}
function relativeTime(date) {
  const seconds = Math.max(0, Math.round((Date.now() - new Date(date).getTime()) / 1000));
  if (seconds < 12) return t('common.justNow');
  if (seconds < 60) return t('common.secondsAgo', { count: seconds });
  if (seconds < 3600) return t('common.minutesAgo', { count: Math.round(seconds / 60) });
  return t('common.hoursAgo', { count: Math.round(seconds / 3600) });
}

async function loadState() {
  try {
    const raw = await storage.getItem();
    const saved = safeParse(raw);
    if (raw && !saved) throw new Error('invalid-saved-state');
    if (!saved || typeof saved !== 'object') return;
    state.deviceName = typeof saved.deviceName === 'string' ? saved.deviceName.slice(0, 120) : '';
    state.deviceId = typeof saved.deviceId === 'string' ? saved.deviceId.slice(0, 120) : '';
    state.records = sanitizeRecords(saved.records);
    state.recordSequence = state.records.reduce((maximum, record) => {
      const suffix = Number(String(record.id).split('_').at(-1));
      return Number.isFinite(suffix) ? Math.max(maximum, suffix) : maximum;
    }, state.records.length);
    const sync = Date.parse(saved.lastSync);
    state.lastSync = Number.isFinite(sync) ? new Date(sync) : null;
  } catch { showToast(t('errors.storageRead')); }
}

let saveQueue = Promise.resolve();
function saveState() {
  const snapshot = JSON.stringify({
    deviceName: state.deviceName, deviceId: state.deviceId,
    records: state.records.slice(-500), lastSync: state.lastSync,
  });
  saveQueue = saveQueue.catch(() => {}).then(() => storage.setItem(snapshot)).then(() => true).catch(() => {
    showToast(t('errors.storageWrite'));
    return false;
  });
  return saveQueue;
}

function applySearch() {
  const input = $('#searchInput');
  if (!input) return;
  const query = input.value.trim().toLowerCase();
  const activePage = $('.page.active');
  const items = $$('.device-card, .capability-card, .integration-card, .metric-card, .session-card, .packet-row', activePage || document);
  let visible = 0;
  items.forEach((item) => {
    const match = !query || item.textContent.toLowerCase().includes(query);
    item.hidden = !match;
    if (match) visible += 1;
  });
  $('#searchStatus').textContent = query ? t('common.searchResults', { count: visible }) : '';
}

function setPage(page, updateHash = true) {
  const target = PAGES.includes(page) ? page : 'dashboard';
  $$('.page').forEach((item) => item.classList.toggle('active', item.dataset.page === target));
  $$('[data-page-target]').forEach((item) => {
    const active = item.dataset.pageTarget === target;
    item.classList.toggle('active', active);
    if (active) item.setAttribute('aria-current', 'page'); else item.removeAttribute('aria-current');
  });
  if (updateHash && window.location.hash !== `#${target}`) window.location.hash = target;
  document.title = t('common.documentTitle', { page: t(`nav.${target}`) });
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
  applySearch();
}

function metricCard(metric, value, quality, source) {
  const available = Number.isFinite(value);
  const qualityKey = ['raw', 'vendor', 'vendor_processed', 'estimated', 'derived', 'manual'].includes(quality) ? quality : 'raw';
  const qualityClass = qualityKey === 'derived' ? 'derived' : ['vendor', 'vendor_processed', 'estimated'].includes(qualityKey) ? 'estimated' : 'raw';
  return `<article class="metric-card card" data-metric="${metric.id}"><p class="eyebrow">${t(metric.label)}</p><h3 class="metric-value">${available ? escapeHTML(valueText(value, metric.unit)) : '—'}</h3><div class="metric-meta"><span>${escapeHTML(available ? source : t('metrics.noSource'))}</span><span class="quality ${qualityClass}">${t(available ? `quality.${qualityKey}` : 'quality.unavailable')}</span></div></article>`;
}

function renderMetrics() {
  $('#dashboardMetrics').innerHTML = metrics.map((metric) => metricCard(metric, metric.get(), metric.id === 'heart_rate' ? 'vendor_processed' : metric.id === 'motion_intensity' ? 'derived' : 'raw', t(metric.source))).join('');
  const latest = latestByMetric(filterRecordsByRange(state.records, state.healthRange));
  $('#healthMetrics').innerHTML = metrics.map((metric) => {
    const record = latest.get(metric.id);
    return metricCard(metric, record?.value, record?.quality || 'raw', record?.source || t('metrics.noSource'));
  }).join('');
  $('#heroHeart').textContent = Number.isFinite(state.heart) ? String(state.heart) : '—';
  $('#heroBattery').textContent = Number.isFinite(state.battery) ? `${state.battery}%` : '—';
  $('#heroSignal').textContent = t('metrics.unavailable');
  $('#heroFirmware').textContent = state.firmware || '—';
  $('#lastSync').textContent = state.lastSync ? relativeTime(state.lastSync) : '—';
  $('#recordCount').textContent = String(state.records.length);
  $('#storageMeter').style.width = `${Math.min(100, state.records.length / 500 * 100)}%`;
  applySearch();
}

const devicesUI = createDevicesUI({ state, onSearch: applySearch });
const chartsUI = createChartsUI({ state, setText });
const integrationsUI = createIntegrationsUI({ state, onToast: showToast, openModal: (id) => openModal(id), onRender: applySearch });
const sessionsUI = createSessionsUI({ getRecords: () => state.records, onToast: showToast });
const lab = createIntegrationLab({ storage: labStorage, onToast: showToast });
const exporter = createExporter({ getState: () => state, onToast: showToast });
const pwa = createPwa({ onToast: showToast });
const githubUI = createGitHubUI({ onToast: showToast });

function bridgeState(messageKey, chipClass = 'neutral') {
  const chip = $('#bridgeChip');
  const status = $('#bridgeStatus');
  if (!chip || !status) return;
  chip.className = `status-chip ${chipClass}`;
  chip.removeAttribute('data-i18n');
  chip.textContent = t(messageKey);
  status.textContent = t(messageKey);
}

function stopBridge() {
  state.bridgePoller?.stop();
  state.bridgePoller = null;
  state.bridge = null;
  $('#bridgeStartButton').hidden = false;
  $('#bridgeStopButton').hidden = true;
  $('#bridgeEndpoint').disabled = false;
  $('#bridgePacket').hidden = true;
  $('#bridgePacket').replaceChildren();
  bridgeState('bridge.off');
}

function renderBridgePacket(packet) {
  const panel = $('#bridgePacket');
  if (!panel) return;
  panel.hidden = false;
  panel.replaceChildren();
  const row = document.createElement('article');
  row.className = 'packet-row';
  const copy = document.createElement('div');
  const title = document.createElement('strong');
  title.textContent = `${packet.service_uuid} · ${packet.char_uuid}`;
  const detail = document.createElement('small');
  detail.textContent = `${t('bridge.rawUnverified')} · ${packet.raw_hex.slice(0, 64)}${packet.raw_hex.length > 64 ? '…' : ''}`;
  copy.append(title, detail);
  const badge = document.createElement('span');
  badge.className = 'status-chip warning';
  badge.textContent = t('bridge.rawUnverified');
  row.append(copy, badge);
  panel.append(row);
}

function startBridge() {
  state.bridgePoller?.stop();
  try {
    const endpoint = $('#bridgeEndpoint').value;
    $('#bridgeStartButton').hidden = true;
    $('#bridgeStopButton').hidden = false;
    $('#bridgeEndpoint').disabled = true;
    bridgeState('bridge.starting');
    state.bridgePoller = createBridgePoller({
      endpoint,
      onState: (next) => {
        if (next.status === 'CONNECTED') bridgeState('bridge.connected', 'connected');
        else if (next.status === 'AWAITING') bridgeState('bridge.awaiting', 'connected');
        else if (next.status === 'DEGRADED') bridgeState('bridge.degraded', 'warning');
        else bridgeState(next.error || 'bridge.disconnected', 'neutral');
      },
      onPacket: (packet) => { state.bridge = packet; renderBridgePacket(packet); },
      onError: (key) => showToast(t(key)),
    });
  } catch {
    stopBridge();
    showToast(t('errors.bridgeEndpoint'));
  }
}

function recordMetric(metric, value, unit, quality, source, provenance = {}) {
  let record;
  try {
    state.recordSequence += 1;
    record = createRecord(metric, value, unit, quality, source, state.recordSequence, Date.now(), provenance);
  } catch {
    state.recordSequence -= 1;
    showToast(t('errors.invalidRecord'));
    return;
  }
  state.records = [...state.records, record].slice(-500);
  state.lastSync = new Date(record.timestamp);
  saveState();
}

function renderAllLive() {
  renderMetrics(); devicesUI.renderDevices(); chartsUI.renderCharts(); devicesUI.renderGattPanel(); devicesUI.setLiveStatus();
}
let liveFrame = 0;
function scheduleLiveRender() {
  if (liveFrame) return;
  const callback = () => { liveFrame = 0; renderAllLive(); };
  liveFrame = window.requestAnimationFrame ? window.requestAnimationFrame(callback) : setTimeout(callback, 16);
}
function bluetoothNotice(message, type) {
  const notice = $('#bluetoothNotice');
  notice.hidden = !message;
  if (!message) { notice.textContent = ''; return; }
  notice.className = `notice ${type}`;
  notice.textContent = message;
}
const bluetooth = createBluetooth({ state, onUpdate: scheduleLiveRender, onRecord: recordMetric, onToast: showToast, onNotice: bluetoothNotice, onPersist: saveState });

function motionHandler(event) {
  const acceleration = [event.accelerationIncludingGravity, event.acceleration].find((sample) => ['x', 'y', 'z'].every((axis) => Number.isFinite(sample?.[axis])));
  if (!acceleration) return;
  const { x, y, z } = acceleration;
  const magnitude = Math.sqrt(x * x + y * y + z * z);
  if (!Number.isFinite(magnitude) || magnitude > 1000) return;
  state.motion = magnitude;
  if (Date.now() - state.lastMotionRecord > 1500) {
    state.lastMotionRecord = Date.now();
    recordMetric('motion_intensity', magnitude, 'm/s²', 'derived', 'phone-motion', { sensor: 'browser-devicemotion' });
    scheduleLiveRender();
  }
}
async function requestMotion() {
  try {
    if (typeof DeviceMotionEvent === 'undefined') throw new Error('unsupported');
    if (typeof DeviceMotionEvent.requestPermission === 'function' && await DeviceMotionEvent.requestPermission() !== 'granted') throw new Error('denied');
    if (!state.motionEnabled) window.addEventListener('devicemotion', motionHandler, { passive: true });
    state.motionEnabled = true;
    $('#motionToggle').checked = true;
    renderAllLive();
    showToast(t('success.motionAllowed'));
  } catch (error) {
    window.removeEventListener('devicemotion', motionHandler);
    state.motionEnabled = false; state.motion = null;
    $('#motionToggle').checked = false;
    renderAllLive();
    showToast(t(error.message === 'unsupported' ? 'errors.motionUnsupported' : 'errors.permissionDenied'));
  }
}
function stopMotion() {
  window.removeEventListener('devicemotion', motionHandler);
  state.motionEnabled = false; state.motion = null;
  $('#motionToggle').checked = false;
  renderAllLive();
}
let locationGeneration = 0;
function stopLocation() {
  locationGeneration += 1;
  if (state.locationWatch !== null && navigator.geolocation) navigator.geolocation.clearWatch(state.locationWatch);
  state.locationWatch = null; state.locationEnabled = false;
  $('#locationToggle').checked = false;
  renderAllLive();
}
function requestLocation() {
  if (!$('#locationToggle').checked) { stopLocation(); return; }
  if (state.locationWatch !== null) return;
  if (!navigator.geolocation) {
    $('#locationToggle').checked = false;
    showToast(t('errors.locationUnsupported'));
    return;
  }
  const generation = ++locationGeneration;
  try {
    state.locationWatch = navigator.geolocation.watchPosition(() => {
      if (generation !== locationGeneration || state.locationEnabled) return;
      state.locationEnabled = true;
      renderAllLive();
      showToast(t('success.locationAllowed'));
    }, (error) => {
      if (generation !== locationGeneration) return;
      stopLocation();
      showToast(t(error?.code === 1 ? 'errors.permissionDenied' : 'errors.locationFailed'));
    }, { enableHighAccuracy: false, maximumAge: 30000, timeout: 7000 });
  } catch { stopLocation(); showToast(t('errors.permissionDenied')); }
}

let lastFocus = null;
function openModal(id) {
  const modal = $(`#${id}`);
  if (!modal) return;
  lastFocus = document.activeElement;
  modal.hidden = false;
  $('.app-shell').inert = true;
  $('.bottom-nav').inert = true;
  $('.close-button', modal)?.focus();
}
function closeModal(id) {
  const modal = $(`#${id}`);
  if (!modal || modal.hidden) return;
  modal.dispatchEvent(new CustomEvent('integrationclose'));
  modal.hidden = true;
  $('.app-shell').inert = false;
  $('.bottom-nav').inert = false;
  if (lastFocus?.isConnected) lastFocus.focus();
  lastFocus = null;
}

function bindEvents() {
  document.addEventListener('click', (event) => {
    const pageButton = event.target.closest('[data-page-target]');
    if (pageButton) {
      setPage(pageButton.dataset.pageTarget);
      if (pageButton.dataset.close) closeModal(pageButton.dataset.close);
    } else {
      const closeButton = event.target.closest('[data-close]');
      if (closeButton) closeModal(closeButton.dataset.close);
    }
    if (event.target.classList.contains('modal-backdrop')) closeModal(event.target.id);
    const action = event.target.closest('[data-device-action]');
    if (action && !action.disabled) {
      const handlers = { scan: bluetooth.scan, sync: bluetooth.refresh, disconnect: bluetooth.disconnect, inspect: bluetooth.inspect, 'reset-energy': bluetooth.resetEnergy };
      Promise.resolve(handlers[action.dataset.deviceAction]?.()).catch(() => showToast(t('errors.deviceAction')));
    }
  });
  $('#refreshButton').addEventListener('click', () => bluetooth.refresh().catch(() => showToast(t('errors.deviceAction'))));
  $('#bluetoothButton').addEventListener('click', () => bluetooth.scan().catch(() => showToast(t('errors.bluetoothFailed'))));
  $('#sensorButton').addEventListener('click', requestMotion);
  $('#sensorButtonTwo').addEventListener('click', requestMotion);
  $('#motionToggle').addEventListener('change', (event) => event.target.checked ? requestMotion() : stopMotion());
  $('#locationToggle').addEventListener('change', requestLocation);
  $('#exportButton').addEventListener('click', exporter.exportSnapshot);
  $('#notificationButton').addEventListener('click', () => showToast(t('common.noNotifications')));
  $('#profileButton').addEventListener('click', () => openModal('profileMenu'));
  $('#moreButton').addEventListener('click', () => openModal('moreMenu'));
  $$('[data-range], [data-analytics-range]').forEach((button) => button.addEventListener('click', () => {
    const analytics = Boolean(button.dataset.analyticsRange);
    const group = analytics ? '[data-analytics-range]' : '[data-range]';
    $$(group).forEach((item) => { item.classList.remove('active'); item.setAttribute('aria-pressed', 'false'); });
    button.classList.add('active'); button.setAttribute('aria-pressed', 'true');
    if (analytics) { state.analyticsRange = button.dataset.analyticsRange; chartsUI.renderCharts(); }
    else { state.healthRange = button.dataset.range; renderMetrics(); }
  }));
  $('#clearButton').addEventListener('click', async () => {
    if (!state.records.length) { showToast(t('common.noRecords')); return; }
    if (!window.confirm(t('settings.clearConfirm'))) return;
    const previous = { records: state.records, recordSequence: state.recordSequence, lastSync: state.lastSync };
    state.records = []; state.recordSequence = 0; state.lastSync = null;
    if (await saveState()) { renderAllLive(); showToast(t('success.cleared')); }
    else { Object.assign(state, previous); renderAllLive(); }
  });
  $('#searchInput').addEventListener('input', applySearch);
  $('#bridgeStartButton').addEventListener('click', startBridge);
  $('#bridgeStopButton').addEventListener('click', stopBridge);
  githubUI.bind(); integrationsUI.bind(); sessionsUI.bind();
  lab.bind(() => state.records, () => ({ name: state.deviceName, id: state.deviceId }));
  window.addEventListener('hashchange', () => setPage(window.location.hash.slice(1), false));
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') $$('.modal-backdrop:not([hidden])').forEach((modal) => closeModal(modal.id));
    if (event.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { event.preventDefault(); $('#searchInput').focus(); }
    if (event.key === 'Tab') {
      const modal = $('.modal-backdrop:not([hidden])');
      if (!modal) return;
      const focusable = $$('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), a[href]', modal).filter((item) => item.getClientRects().length > 0);
      const first = focusable[0]; const last = focusable.at(-1);
      if (!modal.contains(document.activeElement)) { event.preventDefault(); first?.focus(); }
      else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }
  });
  window.addEventListener('pagehide', () => {
    window.removeEventListener('devicemotion', motionHandler);
    if (state.locationWatch !== null && navigator.geolocation) navigator.geolocation.clearWatch(state.locationWatch);
    state.motionEnabled = false; state.locationEnabled = false; state.locationWatch = null;
    if (liveFrame) window.cancelAnimationFrame ? window.cancelAnimationFrame(liveFrame) : clearTimeout(liveFrame);
    integrationsUI.cancelProbe(); lab.cancel(); bluetooth.handleDisconnect(false);
    state.bridgePoller?.stop();
    state.bridgePoller = null;
  });
}

async function init() {
  await initI18n();
  await loadState();
  bindEvents();
  await Promise.all([sessionsUI.load(), lab.load()]);
  githubUI.renderFiles(); integrationsUI.render(); renderAllLive(); pwa.init();
  $$('[data-range], [data-analytics-range]').forEach((button) => button.setAttribute('aria-pressed', String(button.classList.contains('active'))));
  setPage(window.location.hash.slice(1) || 'dashboard', false);
  const timer = setInterval(() => { if (state.lastSync) $('#lastSync').textContent = relativeTime(state.lastSync); }, 30000);
  window.addEventListener('pagehide', () => clearInterval(timer), { once: true });
}
function reportBootError(error) {
  console.error('RingWatch Pro initialization failed', error);
  showToast(t('errors.boot'));
  const status = $('#labStatus');
  if (status) status.textContent = `${t('errors.boot')} ${error?.message || ''}`.slice(0, 300);
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => init().catch(reportBootError), { once: true });
else init().catch(reportBootError);
