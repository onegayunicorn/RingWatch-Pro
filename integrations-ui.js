import { t } from './i18n.js';
import { probeHostPilot, integrationDetails } from './integrations.js';

const $ = (selector) => document.querySelector(selector);
const escapeHTML = (value) => String(value ?? '').replace(/[&<>'"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character]);

export function createIntegrationsUI({ state, onToast, openModal, onRender }) {
  let probeController = null;

  function render() {
    const hostConnected = Boolean(state.hostPilot?.reachable);
    const items = [
      { mark: 'MT', title: 'integrations.mindTitle', copy: 'integrations.mindCopy', status: 'integrations.notConnected', list: ['integrations.mindLine1', 'integrations.mindLine2'], action: 'integrations.setupGuide', key: 'mind' },
      { mark: 'BD', title: 'integrations.brainTitle', copy: 'integrations.brainCopy', status: 'integrations.infoOnly', list: ['integrations.brainLine1', 'integrations.brainLine2'], action: 'integrations.viewInfo', key: 'brain' },
      { mark: 'HP', title: 'integrations.hostTitle', copy: 'integrations.hostCopy', status: hostConnected ? 'integrations.reachable' : 'integrations.notConnected', list: ['integrations.hostLine1', 'integrations.hostLine2'], action: hostConnected ? 'integrations.manageEndpoint' : 'integrations.configureEndpoint', key: 'host' },
    ];
    $('#integrationList').innerHTML = items.map((item) => `<article class="integration-card card"><div class="integration-mark">${item.mark}</div><div class="card-heading"><h3>${t(item.title)}</h3><span class="status-chip ${hostConnected && item.key === 'host' ? 'connected' : 'neutral'}">${t(item.status)}</span></div><p>${t(item.copy)}</p><ul>${item.list.map((line) => `<li>${t(line)}</li>`).join('')}</ul><div class="integration-actions"><button class="outline-button" data-integration="${item.key}">${t(item.action)}</button></div></article>`).join('');
    onRender?.();
  }

  function cancelProbe() {
    probeController?.abort();
    probeController = null;
    const button = $('#hostConnectButton');
    if (button) button.disabled = false;
  }

  function show(key) {
    const details = key === 'host' ? null : integrationDetails(key);
    if (key !== 'host' && !details) return;
    $('#integrationMenuTitle').textContent = key === 'host' ? t('integrations.hostTitle') : details.title;
    $('#integrationDetails').hidden = key === 'host';
    $('#hostPilotForm').hidden = key !== 'host';
    if (key === 'host') {
      $('#hostEndpoint').value = state.hostPilot?.baseEndpoint || '';
      $('#hostPilotStatus').textContent = state.hostPilot ? t('integrations.hostReachableCopy', { endpoint: state.hostPilot.endpoint }) : '';
      $('#hostDisconnectButton').hidden = !state.hostPilot;
    } else {
      $('#integrationBody').textContent = details.body;
      $('#integrationSteps').replaceChildren(...details.steps.map((step) => {
        const item = document.createElement('li');
        item.textContent = step;
        return item;
      }));
    }
    openModal('integrationMenu');
  }

  async function connect() {
    if (probeController) return;
    const button = $('#hostConnectButton');
    const controller = new AbortController();
    probeController = controller;
    const timeout = setTimeout(() => controller.abort(), 8000);
    button.disabled = true;
    $('#hostDisconnectButton').disabled = true;
    $('#hostPilotStatus').textContent = t('integrations.probing');
    try {
      const result = await probeHostPilot($('#hostEndpoint').value.trim(), controller.signal);
      if (probeController !== controller) return;
      state.hostPilot = result;
      $('#hostPilotStatus').textContent = t('integrations.hostReachableCopy', { endpoint: result.endpoint });
      $('#hostDisconnectButton').hidden = false;
      render();
      onToast(t('success.hostConnected'));
    } catch (error) {
      if (probeController !== controller) return;
      state.hostPilot = null;
      $('#hostDisconnectButton').hidden = true;
      const key = error.message === 'timeout' || error.name === 'AbortError' ? 'errors.hostTimeout' : error.message === 'network' ? 'errors.hostNetwork' : error.message === 'mixed-content' ? 'errors.hostMixedContent' : 'errors.hostInvalid';
      $('#hostPilotStatus').textContent = t(key);
      render();
      onToast(t(key));
    } finally {
      clearTimeout(timeout);
      if (probeController === controller) probeController = null;
      button.disabled = false;
      $('#hostDisconnectButton').disabled = false;
    }
  }

  function disconnect() {
    cancelProbe();
    state.hostPilot = null;
    $('#hostEndpoint').value = '';
    $('#hostPilotStatus').textContent = t('integrations.hostDisconnected');
    $('#hostDisconnectButton').hidden = true;
    render();
    onToast(t('success.hostDisconnected'));
  }

  function bind() {
    document.addEventListener('click', (event) => {
      const button = event.target.closest('[data-integration]');
      if (button) show(button.dataset.integration);
    });
    $('#hostConnectButton').addEventListener('click', connect);
    $('#hostDisconnectButton').addEventListener('click', disconnect);
    $('#integrationMenu').addEventListener('integrationclose', cancelProbe);
  }

  return { render, bind, cancelProbe };
}
