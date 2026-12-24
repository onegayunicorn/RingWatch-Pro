import { t } from './i18n.js';
import { createStorage } from './storage.js';
import { sanitizeRecords } from './telemetry.js';

const $ = (selector) => document.querySelector(selector);
const TYPES = new Set(['focus', 'relaxation', 'workout', 'wind_down']);
const escapeHTML = (value) => String(value ?? '').replace(/[&<>'"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character]);
const validDate = (value) => typeof value === 'string' && Number.isFinite(Date.parse(value));

function sanitizeSession(value) {
  if (!value || typeof value !== 'object' || !TYPES.has(value.type) || !validDate(value.startedAt) || !validDate(value.endedAt)) return null;
  const started = Date.parse(value.startedAt); const ended = Date.parse(value.endedAt);
  if (ended < started || typeof value.id !== 'string' || value.id.length > 80) return null;
  return {
    id: value.id, type: value.type, startedAt: new Date(started).toISOString(), endedAt: new Date(ended).toISOString(),
    durationSeconds: Math.max(0, Math.round((ended - started) / 1000)),
    notes: typeof value.notes === 'string' ? value.notes.slice(0, 500) : '',
    records: sanitizeRecords(value.records),
  };
}

function formatDuration(seconds) {
  const hours = Math.floor(seconds / 3600); const minutes = Math.floor((seconds % 3600) / 60); const secs = seconds % 60;
  return hours ? `${hours}h ${minutes}m` : `${minutes}m ${secs}s`;
}

export function createSessionsUI({ getRecords, onToast }) {
  const storage = createStorage('ringwatch-session-state');
  let sessions = []; let active = null; let timer = null;

  async function load() {
    try {
      const saved = JSON.parse((await storage.getItem()) || '{}');
      sessions = Array.isArray(saved.sessions) ? saved.sessions.map(sanitizeSession).filter(Boolean).slice(-100) : [];
      if (saved.active && TYPES.has(saved.active.type) && validDate(saved.active.startedAt) && typeof saved.active.id === 'string') {
        active = { id: saved.active.id.slice(0, 80), type: saved.active.type, startedAt: new Date(saved.active.startedAt).toISOString(), notes: typeof saved.active.notes === 'string' ? saved.active.notes.slice(0, 500) : '' };
      }
    } catch { onToast(t('errors.storageRead')); }
    render(); startTimer();
  }

  async function save() {
    try { await storage.setItem(JSON.stringify({ sessions: sessions.slice(-100), active })); return true; }
    catch { onToast(t('errors.storageWrite')); return false; }
  }

  function elapsed() { return active ? Math.max(0, Math.floor((Date.now() - Date.parse(active.startedAt)) / 1000)) : 0; }

  function startTimer() {
    clearInterval(timer);
    if (!active) return;
    timer = setInterval(() => { $('#sessionElapsed').textContent = formatDuration(elapsed()); }, 1000);
  }

  function render() {
    $('#sessionActive').hidden = !active;
    $('#sessionStartButton').disabled = Boolean(active);
    $('#sessionType').disabled = Boolean(active);
    $('#sessionNotes').disabled = Boolean(active);
    $('#sessionStopButton').hidden = !active;
    $('#sessionCount').textContent = String(sessions.length);
    $('#sessionExportButton').disabled = !sessions.length;
    $('#sessionClearButton').disabled = !sessions.length;
    $('#activeSessionStrip').hidden = !active;
    if (active) {
      $('#sessionElapsed').textContent = formatDuration(elapsed());
      $('#sessionActiveType').textContent = t(`sessions.types.${active.type}`);
      $('#activeSessionText').textContent = t('sessions.activeShort', { type: t(`sessions.types.${active.type}`), time: formatDuration(elapsed()) });
    }
    $('#sessionList').innerHTML = sessions.length ? [...sessions].reverse().map((session) => {
      const metrics = new Map();
      session.records.forEach((record) => { if (record && typeof record.metric === 'string' && Number.isFinite(record.value)) metrics.set(record.metric, record); });
      const summary = [...metrics.values()].map((record) => `${escapeHTML(record.metric)}: ${escapeHTML(record.value)} ${escapeHTML(record.unit || '')}`).join(' · ') || t('sessions.noMetrics');
      return `<article class="session-card card"><div class="card-heading"><div><p class="eyebrow">${t(`sessions.types.${session.type}`)}</p><h3>${escapeHTML(new Date(session.startedAt).toLocaleString())}</h3></div><span class="status-chip neutral">${t('sessions.manualSession')}</span></div><p>${t('sessions.duration')}: <strong>${formatDuration(session.durationSeconds)}</strong> · ${t('sessions.capturedRecords', { count: session.records.length })}</p><p>${summary}</p>${session.notes ? `<p class="session-notes">${escapeHTML(session.notes)}</p>` : ''}<small>${t('sessions.coverage')}</small><div class="github-actions"><button class="outline-button" data-session-export="${escapeHTML(session.id)}">${t('sessions.exportOne')}</button><button class="text-button" data-session-delete="${escapeHTML(session.id)}">${t('common.remove')}</button></div></article>`;
    }).join('') : `<article class="empty-state card"><div class="empty-icon">REC</div><h3>${t('sessions.emptyTitle')}</h3><p>${t('sessions.emptyCopy')}</p></article>`;
  }

  async function start() {
    if (active) return;
    const type = $('#sessionType').value;
    if (!TYPES.has(type)) return;
    const previous = active;
    active = { id: crypto.randomUUID(), type, startedAt: new Date().toISOString(), notes: $('#sessionNotes').value.trim().slice(0, 500) };
    if (!await save()) { active = previous; render(); return; }
    render(); startTimer(); onToast(t('sessions.started'));
  }

  async function stop() {
    if (!active) return;
    const endedAt = new Date().toISOString(); const started = Date.parse(active.startedAt); const ended = Date.parse(endedAt);
    const records = getRecords().filter((record) => {
      const time = Date.parse(record.timestamp); return time >= started && time <= ended;
    }).slice(-500);
    const completed = { ...active, endedAt, durationSeconds: Math.max(0, Math.round((ended - started) / 1000)), records };
    const previousSessions = sessions; const previousActive = active;
    sessions = [...sessions, completed].slice(-100); active = null;
    if (!await save()) { sessions = previousSessions; active = previousActive; render(); startTimer(); return; }
    clearInterval(timer); $('#sessionNotes').value = ''; render(); onToast(t('sessions.stopped', { count: records.length }));
  }

  function download(payload, filename) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = filename; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportOne(id) {
    const session = sessions.find((item) => item.id === id);
    if (!session) return;
    download({ app: 'RingWatch Pro', schemaVersion: '1.0', notice: t('sessions.exportNotice'), session }, `ringwatch-session-${session.id}.json`);
  }

  function bind() {
    $('#sessionStartButton').addEventListener('click', start);
    $('#sessionStopButton').addEventListener('click', stop);
    $('#sessionExportButton').addEventListener('click', () => download({ app: 'RingWatch Pro', schemaVersion: '1.0', exportedAt: new Date().toISOString(), notice: t('sessions.exportNotice'), sessions }, 'ringwatch-sessions.json'));
    $('#sessionClearButton').addEventListener('click', async () => {
      if (!sessions.length || active || !window.confirm(t('sessions.clearConfirm'))) return;
      const previous = sessions; sessions = [];
      if (!await save()) sessions = previous;
      render();
    });
    $('#sessionList').addEventListener('click', async (event) => {
      const exportButton = event.target.closest('[data-session-export]');
      if (exportButton) { exportOne(exportButton.dataset.sessionExport); return; }
      const button = event.target.closest('[data-session-delete]');
      if (!button || !window.confirm(t('sessions.deleteConfirm'))) return;
      const previous = sessions; sessions = sessions.filter((session) => session.id !== button.dataset.sessionDelete);
      if (!await save()) sessions = previous;
      render();
    });
    window.addEventListener('pagehide', () => clearInterval(timer));
  }

  return { load, bind, render, getSessions: () => sessions };
}
