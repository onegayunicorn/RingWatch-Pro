import { t } from './i18n.js';

export function createExporter({ getState, onToast }) {
  function exportSnapshot() {
    const state = getState();
    if (!state.records.length) { onToast(t('common.noRecords')); return; }
    try {
      const snapshot = {
        app: 'RingWatch Pro', schemaVersion: '1.1', exportedAt: new Date().toISOString(),
        status: t('settings.prototypeStatus'),
        device: {
          name: state.deviceName || null,
          browserDeviceId: state.deviceId || null,
          identifierNote: t('devices.identifierNote'),
          firmware: state.firmware || null,
          capabilities: state.capabilities,
        },
        records: state.records,
        privacy: t('settings.exportPrivacy'),
      };
      const url = URL.createObjectURL(new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url; link.download = 'ringwatch-telemetry-snapshot.json';
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      onToast(t('success.exported'));
    } catch { onToast(t('errors.exportFailed')); }
  }
  return { exportSnapshot };
}
