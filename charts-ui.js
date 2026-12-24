import { t } from './i18n.js';
import { filterRecordsByRange } from './telemetry.js';

const $ = (selector) => document.querySelector(selector);
const escapeHTML = (value) => String(value ?? '').replace(/[&<>'"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character]);
const valueText = (value, unitKey) => `${Number.isInteger(value) ? value : value.toFixed(1)} ${t(unitKey)}`;

export function createChartsUI({ state, setText }) {
  function rangeLabel() {
    return t(state.analyticsRange === '7d' ? 'common.sevenDays' : state.analyticsRange === '30d' ? 'common.thirtyDays' : 'common.ninetyDays');
  }

  function renderCharts() {
    const records = filterRecordsByRange(state.records, state.analyticsRange);
    const heartRecords = records.filter((record) => record.metric === 'heart_rate').slice(-24);
    const sleepRecords = records.filter((record) => record.metric === 'sleep_duration').slice(-14);
    const heartChart = $('#heartChart');
    if (!heartRecords.length) {
      heartChart.innerHTML = `<span class="chart-empty">${t('analytics.noHeartDataRange')}</span>`;
      $('#heartChartValue').textContent = `— ${t('metrics.bpm')}`;
      $('#heartChartSummary').textContent = t('analytics.noHeartDataRange');
      setText('#heartChartMeta', t('analytics.awaitingSource'));
    } else {
      const values = heartRecords.map((record) => record.value);
      const min = Math.min(...values) - 2; const max = Math.max(...values) + 2;
      heartChart.innerHTML = `<svg class="chart-line" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline points="${values.map((value, index) => {
        const top = 92 - ((value - min) / Math.max(1, max - min)) * 78;
        const left = values.length === 1 ? 50 : 3 + index * (94 / (values.length - 1));
        return `${left},${top}`;
      }).join(' ')}"></polyline></svg>${values.map((value, index) => {
        const top = 92 - ((value - min) / Math.max(1, max - min)) * 78;
        const left = values.length === 1 ? 50 : 3 + index * (94 / (values.length - 1));
        return `<span class="chart-point" style="left:${left}%;top:${top}%" title="${escapeHTML(valueText(value, 'metrics.bpm'))}" aria-hidden="true"></span>`;
      }).join('')}`;
      $('#heartChartValue').textContent = valueText(values.at(-1), 'metrics.bpm');
      $('#heartChartSummary').textContent = t('analytics.heartRecords', { count: values.length });
      setText('#heartChartMeta', t('analytics.rangeCapture', { range: rangeLabel() }));
    }
    const sleepChart = $('#sleepChart');
    if (!sleepRecords.length) {
      sleepChart.innerHTML = `<span class="chart-empty">${t('analytics.noSleepDataRange')}</span>`;
      $('#sleepChartValue').textContent = '—';
      setText('#sleepChartSummary', t('analytics.noSleepDataRange'));
      setText('#sleepChartMeta', t('analytics.noSleepSource'));
    } else {
      const maximum = Math.max(...sleepRecords.map((record) => record.value), 1);
      sleepChart.innerHTML = sleepRecords.map((record) => `<span style="--height:${Math.max(3, record.value / maximum * 100)}%" title="${escapeHTML(valueText(record.value, 'metrics.hours'))}"></span>`).join('');
      $('#sleepChartValue').textContent = valueText(sleepRecords.at(-1).value, 'metrics.hours');
      setText('#sleepChartSummary', t('analytics.sleepRecords', { count: sleepRecords.length, latest: valueText(sleepRecords.at(-1).value, 'metrics.hours') }));
      setText('#sleepChartMeta', t('analytics.sleepRangeCapture', { range: rangeLabel() }));
    }
  }

  return { renderCharts };
}
