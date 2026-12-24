import { t } from './i18n.js';

const $ = (selector) => document.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const escapeHTML = (value) => String(value ?? '').replace(/[&<>'"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character]);

function relativeTime(date) {
  const seconds = Math.max(0, Math.round((Date.now() - new Date(date).getTime()) / 1000));
  if (seconds < 12) return t('common.justNow');
  if (seconds < 60) return t('common.secondsAgo', { count: seconds });
  if (seconds < 3600) return t('common.minutesAgo', { count: Math.round(seconds / 60) });
  return t('common.hoursAgo', { count: Math.round(seconds / 3600) });
}

export function createDevicesUI({ state, onSearch }) {
  function setLiveStatus() {
    const live = state.connected;
    $('#liveLabel').textContent = state.bleBusy ? t('common.working') : live ? t('common.deviceLive') : t('common.noDevice');
    $('#liveDot').className = `status-dot${live ? ' online' : ''}`;
    $('#connectionChip').className = `status-chip ${live ? 'connected' : 'neutral'}`;
    $('#connectionChip').textContent = t(live ? 'devices.connected' : 'devices.notConnected');
    $('#primaryDeviceName').textContent = state.deviceName || t('devices.noDevice');
    $('#deviceState').textContent = t(live ? 'devices.connectedReading' : 'devices.awaitingConnection');
    const permissionKey = state.motionEnabled && state.locationEnabled ? 'common.allowed' : state.motionEnabled || state.locationEnabled ? 'common.partial' : 'common.notRequested';
    $('#sensorStatus').textContent = t(permissionKey);
    $('#permissionStatus').textContent = t(permissionKey);
  }

  function renderDevices() {
    setLiveStatus();
    const connected = state.connected;
    $('#deviceList').innerHTML = state.deviceName ? `<article class="device-card card"><div class="device-summary"><div class="ring-illustration"><span></span></div><div><p class="eyebrow">${t('devices.primary')}</p><h3>${escapeHTML(state.deviceName)}</h3><p>${t('devices.bleDevice')} · ${t(connected ? 'devices.connected' : 'devices.disconnected')}</p></div></div><div class="device-stats"><div><span>${t('devices.status')}</span><b>${t(connected ? 'devices.connected' : 'devices.disconnected')}</b></div><div><span>${t('devices.battery')}</span><b>${Number.isFinite(state.battery) ? `${state.battery}%` : '—'}</b></div><div><span>${t('devices.lastSync')}</span><b>${state.lastSync ? relativeTime(state.lastSync) : '—'}</b></div></div><div class="device-actions"><button class="outline-button" data-device-action="sync" ${!connected || state.bleBusy ? 'disabled' : ''}>${t('devices.sync')}</button><button class="outline-button" data-device-action="inspect" ${!connected || state.bleBusy ? 'disabled' : ''}>${t('devices.inspect')}</button>${state.capabilities.includes('heart_rate_control_point') ? `<button class="outline-button" data-device-action="reset-energy" ${!connected ? 'disabled' : ''}>${t('devices.resetEnergy')}</button>` : ''}${connected ? `<button class="outline-button" data-device-action="disconnect">${t('devices.disconnect')}</button>` : ''}</div></article>` : `<article class="empty-state card"><div class="empty-icon">BLE</div><h3>${t('devices.noDevice')}</h3><p>${t('devices.noDeviceCopy')}</p><button class="primary-button" data-device-action="scan">${t('devices.scan')}</button></article>`;
    const vendor = state.capabilities.some((item) => item === 'vendor:fef5' || item === 'vendor:56ff');
    const profileKnown = state.deviceProfile === 'j09' || state.deviceProfile === 'anko-ring';
    const capabilities = [
      ['devices.bluetooth', 'devices.bluetoothCopy', !navigator.bluetooth ? 'common.unavailable' : connected ? 'common.active' : 'common.available', !navigator.bluetooth ? 'warning' : connected ? 'connected' : 'neutral'],
      ['devices.batteryCapability', 'devices.batteryCapabilityCopy', state.capabilities.includes('battery') ? 'common.verified' : 'common.unavailable', state.capabilities.includes('battery') ? 'connected' : 'neutral'],
      ['devices.heartCapability', 'devices.heartCapabilityCopy', state.capabilities.includes('heart_rate') ? 'common.verified' : 'common.unavailable', state.capabilities.includes('heart_rate') ? 'connected' : 'neutral'],
      ['devices.motion', 'devices.motionCopy', state.motionEnabled ? 'common.allowed' : 'common.notRequested', state.motionEnabled ? 'connected' : 'neutral'],
      ['devices.gatt', 'devices.gattCopy', state.gattSnapshot.length ? 'common.inspected' : 'common.notInspected', state.gattSnapshot.length ? 'connected' : 'neutral'],
      ['devices.profile', state.deviceProfile === 'j09' ? 'devices.j09ProfileCopy' : state.deviceProfile === 'anko-ring' ? 'devices.ankoProfileCopy' : 'devices.genericProfileCopy', profileKnown ? 'devices.nameMatch' : state.deviceProfile === 'generic-ble' ? 'common.available' : 'common.unavailable', profileKnown ? 'neutral' : 'neutral'],
      ['devices.vendorServices', 'devices.vendorServicesCopy', vendor ? 'devices.observed' : 'devices.notObserved', vendor ? 'warning' : 'neutral'],
      ['devices.proprietary', 'devices.proprietaryCopy', 'common.unavailable', 'warning'],
    ];
    $('#capabilityList').innerHTML = capabilities.map(([title, copy, status, statusClass]) => `<article class="capability-card card"><h3>${t(title)}</h3><p>${t(copy)}</p><span class="status-chip ${statusClass}">${t(status)}</span></article>`).join('');
    $('#bluetoothButton').disabled = state.bleBusy;
    $('#refreshButton').disabled = !connected || state.bleBusy;
    onSearch?.();
  }

  function renderGattPanel() {
    const panel = $('#gattPanel');
    panel.hidden = !state.gattSnapshot.length;
    if (!state.gattSnapshot.length) { panel.innerHTML = ''; return; }
    const services = state.gattSnapshot.map((service) => `<article class="gatt-service"><div class="gatt-service-heading"><div><strong>${escapeHTML(service.name)}</strong><small>${escapeHTML(service.uuid)}</small></div><span class="status-chip ${service.vendor ? 'warning' : 'connected'}">${t(service.vendor ? 'devices.vendorService' : 'devices.standardService')}</span></div><div class="gatt-characteristics">${service.characteristics.map((characteristic) => `<div class="gatt-characteristic"><div><strong>${escapeHTML(characteristic.name)}</strong><small>${escapeHTML(characteristic.uuid)} · ${escapeHTML(characteristic.properties || t('devices.noProperties'))}</small></div><code>${escapeHTML(characteristic.value || t('devices.notRead'))}</code></div>`).join('')}</div></article>`).join('');
    panel.innerHTML = `<div class="section-heading"><div><p class="eyebrow">${t('devices.gattEvidence')}</p><h2>${t('devices.gattTitle')}</h2></div><button class="outline-button" data-device-action="inspect" ${state.bleBusy ? 'disabled' : ''}>${t('devices.readGatt')}</button></div><div class="gatt-notice notice info">${t('devices.gattNotice')}</div><div class="gatt-list">${services}</div>`;
  }

  return { setLiveStatus, renderDevices, renderGattPanel };
}
