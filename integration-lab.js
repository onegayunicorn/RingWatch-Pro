import { t } from './i18n.js';
import { postTelemetry, buildLivePacket, sanitizeTestPackets } from './ingestion.js';

const $ = (selector) => document.querySelector(selector);
const escapeHTML = (value) => String(value ?? '').replace(/[&<>'"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character]);

export function createIntegrationLab({ storage, onToast }) {
  let testPackets = [];
  let endpoint = '';
  let busy = false;
  let controller = null;

  async function load() {
    try {
      const saved = JSON.parse((await storage.getItem()) || '{}');
      testPackets = sanitizeTestPackets(saved.testPackets);
      endpoint = typeof saved.ingestEndpoint === 'string' ? saved.ingestEndpoint.slice(0, 500) : '';
    } catch { onToast(t('errors.storageRead')); }
    render();
  }

  async function save() {
    try {
      await storage.setItem(JSON.stringify({ testPackets: testPackets.slice(-100), ingestEndpoint: endpoint }));
      return true;
    } catch { onToast(t('errors.storageWrite')); return false; }
  }

  function render() {
    $('#labEndpoint').value = endpoint;
    $('#testRecordCount').textContent = String(testPackets.length);
    $('#testPacketList').innerHTML = testPackets.length ? [...testPackets].reverse().map((packet) => `<article class="packet-row"><div><strong>${escapeHTML(packet.packet_id)}</strong><small>${escapeHTML(packet.event_time)} · ${escapeHTML(packet.source)}</small></div><span class="status-chip warning">${t('lab.testData')}</span><button class="text-button" data-remove-packet="${escapeHTML(packet.packet_id)}">${t('common.remove')}</button></article>`).join('') : `<p class="empty-copy">${t('lab.noTests')}</p>`;
    $('#labSendButton').disabled = busy;
    $('#labTestButton').disabled = busy;
    $('#labLiveButton').disabled = false;
  }

  function createTestPacket() {
    const heart = Number($('#testHeart').value);
    if (!Number.isInteger(heart) || heart < 20 || heart > 250) throw new Error('invalid-test-value');
    return {
      event_time: new Date().toISOString(), source: 'integration_test', device_id: 'browser-test-client',
      packet_id: crypto.randomUUID(), heart_rate_bpm: heart, spo2_percent: null,
      motion_g: null, battery_percent: null, steps: null, sleep_duration_hours: null,
      rssi_dbm: null, signal_quality: 'unknown', quality: 'manual', is_test_data: true,
    };
  }

  async function send(kind, liveContext = {}, preparedPacket = null) {
    if (busy) return;
    const token = $('#labToken').value;
    let packet;
    try {
      packet = kind === 'test' ? createTestPacket() : preparedPacket || buildLivePacket(JSON.parse($('#labLiveRecords').value), liveContext);
      endpoint = $('#labEndpoint').value.trim();
    } catch (error) {
      $('#labStatus').textContent = t(error.message === 'no-live-records' ? 'lab.noLiveRecords' : 'lab.invalidTest');
      return;
    }
    busy = true; controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    render();
    $('#labStatus').textContent = t('lab.sending');
    try {
      const result = await postTelemetry({ endpoint, token, packet, signal: controller.signal });
      if (kind === 'test') testPackets = [...testPackets, packet].slice(-100);
      const saved = await save();
      $('#labStatus').textContent = t(saved ? 'lab.stored' : 'lab.remoteOnly', { id: result.id });
      onToast(t('lab.storedToast'));
    } catch (error) {
      const key = error.message === 'mixed-content' ? 'errors.hostMixedContent' : error.message === 'timeout' ? 'errors.hostTimeout' : error.message === 'network' ? 'errors.hostNetwork' : error.message === 'invalid-token' ? 'lab.invalidToken' : error.status === 401 ? 'lab.unauthorized' : 'lab.failed';
      $('#labStatus').textContent = `${t(key)}${error.detail ? ` ${error.detail}` : ''}`;
    } finally {
      clearTimeout(timeout); busy = false; controller = null; render();
    }
  }

  function bind(getLiveRecords, getLiveContext) {
    $('#labEndpoint').addEventListener('input', (event) => { endpoint = event.target.value.trim(); });
    $('#labTestButton').addEventListener('click', () => send('test'));
    $('#labSendButton').addEventListener('click', () => {
      try {
        const packet = buildLivePacket(getLiveRecords().slice(-100), getLiveContext());
        $('#labLiveRecords').value = JSON.stringify(packet, null, 2);
        send('live', getLiveContext(), packet);
      } catch (error) {
        $('#labStatus').textContent = t(error.message === 'no-live-records' ? 'lab.noLiveRecords' : 'lab.failed');
      }
    });
    $('#labClearTests').addEventListener('click', async () => {
      if (!testPackets.length || !window.confirm(t('lab.clearConfirm'))) return;
      const previous = testPackets; testPackets = [];
      if (!await save()) testPackets = previous;
      render();
    });
    $('#testPacketList').addEventListener('click', async (event) => {
      const button = event.target.closest('[data-remove-packet]');
      if (!button) return;
      const previous = testPackets;
      testPackets = testPackets.filter((packet) => packet.packet_id !== button.dataset.removePacket);
      if (!await save()) testPackets = previous;
      render();
    });
    $('#labExportTests').addEventListener('click', () => {
      if (!testPackets.length) { onToast(t('lab.noTests')); return; }
      const url = URL.createObjectURL(new Blob([JSON.stringify({ schemaVersion: '1.0', notice: t('lab.exportNotice'), packets: testPackets }, null, 2)], { type: 'application/json' }));
      const link = document.createElement('a'); link.href = url; link.download = 'ringwatch-test-packets.json';
      link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }

  return { load, bind, render, cancel: () => controller?.abort() };
}
