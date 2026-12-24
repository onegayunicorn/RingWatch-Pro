import { t } from './i18n.js';

const $ = (selector) => document.querySelector(selector);

export function createPwa({ onToast }) {
  async function install() {
    const prompt = window.deferredInstallPrompt;
    if (!prompt) { onToast(t('common.installHint')); return; }
    window.deferredInstallPrompt = null;
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      $('#installButton').hidden = true;
      if (choice.outcome === 'dismissed') onToast(t('common.installDismissed'));
    } catch { onToast(t('errors.installFailed')); }
  }

  function init() {
    $('#installButton').addEventListener('click', install);
    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      window.deferredInstallPrompt = event;
      $('#installButton').hidden = false;
    });
    window.addEventListener('appinstalled', () => {
      $('#installButton').hidden = true;
      onToast(t('success.installed'));
    });
    if ('serviceWorker' in navigator && window.isSecureContext) {
      navigator.serviceWorker.register('./service-worker.js').catch(() => onToast(t('errors.serviceWorker')));
    }
  }

  return { init };
}
