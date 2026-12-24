import { t } from './i18n.js';
import { GitHubClient } from './github.js';

export const GITHUB_FILES = [
  'index.html', 'styles.css', 'main.js', 'i18n.js', 'storage.js', 'github.js', 'github-ui.js',
  'bluetooth.js', 'telemetry.js', 'integrations.js', 'integrations-ui.js', 'devices-ui.js',
  'charts-ui.js', 'sessions.js', 'ingestion.js', 'integration-lab.js', 'bridge-poller.js', 'export.js', 'pwa.js',
  'manifest.webmanifest', 'service-worker.js', 'locales/en.json', 'icon.svg',
  'backend/README.md', 'backend/bin/init-db.php', 'backend/public/ingest.php',
  'android-bridge/README.md', 'android-bridge/BridgeForegroundService.kt',
  'roadmap.md', 'build-all.sh', 'scripts/build-all.sh',
  'integration/omega-a17-sdk/SKILL.md', 'integration/omega-a17-sdk/INTEGRATION-PROMPT.md',
  'integration/omega-a17-sdk/README.md', 'integration/omega-a17-sdk/package.json',
  'integration/omega-a17-sdk/index.js', 'integration/omega-a17-sdk/bootstrap.js',
  'integration/omega-a17-sdk/transport.js', 'integration/omega-a17-sdk/bridge-client.js',
  'integration/omega-a17-sdk/inference-client.js', 'integration/omega-a17-sdk/prompt-helper.js',
  'integration/omega-a17-sdk/drivers/driver-registry.js',
  'integration/omega-a17-sdk/drivers/bridge-driver.js',
  'integration/omega-a17-sdk/drivers/inference-driver.js',
  'integration/omega-a17-sdk/drivers/storage-driver.js',
  'integration/omega-a17-sdk/sensors/sensor-hub.js',
  'integration/omega-a17-sdk/sensors/web-sensors.js',
  'integration/omega-a17-sdk/examples/webapp.js', 'integration/omega-a17-sdk/sdk.test.js',
];

const $ = (selector) => document.querySelector(selector);
const escapeHTML = (value) => String(value ?? '').replace(/[&<>'"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character]);
const validRepo = (repo) => /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo);
function validBranch(branch) {
  if (!branch || branch.length > 200 || branch.startsWith('/') || branch.endsWith('/') || branch.endsWith('.') || branch.endsWith('.lock')) return false;
  if (/\/\/|\.\.|@\{|\\|[\^~:?*[\]\x00-\x20\x7f]/.test(branch)) return false;
  return branch.split('/').every((segment) => segment && !segment.startsWith('.') && !segment.endsWith('.'));
}

export function createGitHubUI({ onToast }) {
  const github = new GitHubClient();
  let working = false;

  function status(selector, message, error = false) {
    const element = $(selector);
    element.textContent = message;
    element.className = `status-line${error ? ' error-text' : ''}`;
  }

  function errorText(error) {
    if (error.message === 'network') return t('errors.githubNetwork');
    if (error.message === 'timeout') return t('errors.githubTimeout');
    if (error.message === 'invalid-response') return t('errors.githubInvalidResponse');
    if (error.message === 'possible-token-in-file') return t('errors.githubTokenInFile');
    if (error.message.startsWith('invalid-commit')) return t('errors.githubInvalidCommit');
    if (error.message === 'busy') return t('errors.githubBusy');
    if (error.status === 401) return t('errors.githubUnauthorized');
    if (error.status === 403) return t('errors.githubForbidden');
    if (error.status === 404) return t('errors.githubNotFound');
    return t('github.apiError', { message: error.message });
  }

  function render() {
    const formMatches = github.authenticated && $('#githubToken').value.trim() === github.token && $('#githubRepo').value.trim() === github.repo && ($('#githubBranch').value.trim() || 'main') === github.branch;
    const locked = working || github.busy;
    const ready = formMatches && !locked;
    $('#githubPushButton').disabled = !ready;
    $('#githubPagesButton').disabled = !ready;
    $('#githubBuildStatusButton').disabled = !ready;
    $('#githubDisconnectButton').hidden = !github.token;
    $('#githubDisconnectButton').disabled = locked;
    $('#githubConnectButton').disabled = locked;
    const connect = $('#githubConnectButton');
    connect.removeAttribute('data-i18n');
    connect.textContent = t(github.authenticated ? 'github.revalidate' : 'github.authenticate');
  }

  function renderFiles() {
    $('#githubFileList').innerHTML = GITHUB_FILES.map((path) => `<span class="github-file">${escapeHTML(path)}</span>`).join('');
    $('#githubChip').textContent = t(github.authenticated ? 'github.authenticatedAs' : 'github.notAuthenticated', { name: github.user?.login || '' });
    render();
  }

  async function authenticate() {
    if (working || github.busy) return;
    const token = $('#githubToken').value.trim();
    const repo = $('#githubRepo').value.trim();
    const branch = $('#githubBranch').value.trim() || 'main';
    if (!token) { status('#githubAuthStatus', t('github.tokenRequired'), true); return; }
    if (!validRepo(repo) || !validBranch(branch)) { status('#githubAuthStatus', t('github.invalidRepo'), true); return; }
    working = true;
    github.configure(token, repo, branch);
    render();
    status('#githubAuthStatus', t('github.validating'));
    try {
      await github.authenticate();
      $('#githubChip').className = 'status-chip connected';
      $('#githubChip').textContent = t('github.authenticatedAs', { name: github.user.login });
      status('#githubAuthStatus', t('github.authenticatedCopy', { name: github.user.login }));
      onToast(t('success.githubAuthenticated'));
    } catch (error) {
      $('#githubChip').className = 'status-chip neutral';
      $('#githubChip').textContent = t('github.notAuthenticated');
      status('#githubAuthStatus', errorText(error), true);
      onToast(t('errors.githubAuth'));
    } finally { working = false; render(); }
  }

  function disconnect() {
    if (working || github.busy) { onToast(t('errors.githubBusy')); return; }
    github.disconnect();
    $('#githubToken').value = '';
    $('#githubChip').className = 'status-chip neutral';
    $('#githubChip').textContent = t('github.notAuthenticated');
    $('#githubPagesLink').hidden = true;
    $('#githubPagesLink').removeAttribute('href');
    status('#githubAuthStatus', t('github.disconnected'));
    status('#githubActionStatus', '');
    render();
    onToast(t('success.githubDisconnected'));
  }

  async function readWorkspaceFiles() {
    const files = [];
    for (const path of GITHUB_FILES) {
      const response = await fetch(`./${path}`, { cache: 'no-store' });
      if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
      const content = await response.text();
      if (path.endsWith('.js') && /(?:github_pat_[A-Za-z0-9_]+|ghp_[A-Za-z0-9]{20,})/.test(content)) throw new Error('possible-token-in-file');
      files.push({ path, content });
    }
    return files;
  }

  async function run(action, pendingKey, success) {
    if (!github.authenticated || working || github.busy) return;
    working = true;
    render();
    status('#githubActionStatus', t(pendingKey));
    try { await success(); }
    catch (error) {
      status('#githubActionStatus', errorText(error), true);
      onToast(t(action === 'commit' ? 'errors.githubCommit' : action === 'pages' ? 'errors.githubPages' : 'errors.githubBuildStatus'));
    } finally { working = false; render(); }
  }

  function commit() {
    return run('commit', 'github.readingFiles', async () => {
      const files = await readWorkspaceFiles();
      status('#githubActionStatus', t('github.committing', { count: files.length }));
      const message = $('#githubCommitMessage').value.trim().slice(0, 200) || t('github.defaultCommit');
      const sha = await github.commitFiles(files, message);
      status('#githubActionStatus', t('github.commitSuccess', { sha: sha.slice(0, 7) }));
      onToast(t('success.githubCommitted'));
    });
  }

  function deploy() {
    return run('pages', 'github.pagesWorking', async () => {
      const result = await github.deployPages();
      const link = $('#githubPagesLink');
      link.href = result.url;
      link.textContent = t('github.openPages', { url: result.url });
      link.hidden = false;
      status('#githubActionStatus', t('github.pagesQueued'));
      onToast(t('success.githubPages'));
    });
  }

  function checkBuild() {
    return run('build', 'github.checkingBuild', async () => {
      const build = await github.pagesBuildStatus();
      if (build.status === 'unavailable') throw new Error(build.error || 'unavailable');
      const key = ['built', 'building', 'queued', 'errored'].includes(build.status) ? build.status : 'unavailable';
      status('#githubActionStatus', t(`github.build.${key}`, { error: build.error }), key === 'errored' || key === 'unavailable');
    });
  }

  function bind() {
    $('#githubConnectButton').addEventListener('click', authenticate);
    $('#githubDisconnectButton').addEventListener('click', disconnect);
    $('#githubPushButton').addEventListener('click', commit);
    $('#githubPagesButton').addEventListener('click', deploy);
    $('#githubBuildStatusButton').addEventListener('click', checkBuild);
    ['#githubToken', '#githubRepo', '#githubBranch'].forEach((selector) => $(selector).addEventListener('input', render));
  }

  return { renderFiles, bind };
}
