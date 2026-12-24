const API_ROOT = 'https://api.github.com';

export class GitHubClient {
  constructor() {
    this.token = '';
    this.user = null;
    this.repo = '';
    this.branch = 'main';
    this.busy = false;
  }

  get authenticated() { return Boolean(this.token && this.user); }

  configure(token, repo, branch) {
    this.token = token;
    this.repo = repo;
    this.branch = branch;
  }

  disconnect() {
    this.token = '';
    this.user = null;
    this.busy = false;
  }

  async request(path, options = {}) {
    if (!this.token) throw new Error('not-authenticated');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);
    let response;
    try {
      response = await fetch(`${API_ROOT}${path}`, {
        ...options,
        signal: controller.signal,
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${this.token}`,
          'X-GitHub-Api-Version': '2022-11-28',
          ...(options.headers || {}),
        },
      });
    } catch (error) {
      if (error.name === 'AbortError') throw new Error('timeout');
      throw new Error('network');
    } finally { clearTimeout(timeout); }
    if (!response.ok) {
      let message = `HTTP ${response.status}`;
      try {
        const body = await response.json();
        if (body.message) message = String(body.message).slice(0, 300);
      } catch { /* Keep the HTTP status when GitHub returns no JSON. */ }
      const error = new Error(message);
      error.status = response.status;
      throw error;
    }
    if (response.status === 204) return null;
    try { return await response.json(); }
    catch { throw new Error('invalid-response'); }
  }

  async authenticate() {
    if (this.busy) return false;
    this.busy = true;
    try {
      const user = await this.request('/user');
      const repository = await this.request(`/repos/${this.repo}`);
      if (!user.login || !repository.full_name) throw new Error('invalid-response');
      this.user = user;
      return true;
    } catch (error) {
      this.disconnect();
      throw error;
    } finally {
      this.busy = false;
    }
  }

  branchPath(prefix = '') {
    const segments = this.branch.split('/').map(encodeURIComponent).join('/');
    return `${prefix}${segments}`;
  }

  async commitFiles(files, message) {
    if (this.busy) throw new Error('busy');
    if (!Array.isArray(files) || !files.length || files.length > 100 || typeof message !== 'string' || !message.trim()) throw new Error('invalid-commit');
    this.busy = true;
    try {
      const paths = new Set();
      for (const file of files) {
        if (!file || typeof file.path !== 'string' || !file.path || file.path.startsWith('/') || file.path.split('/').includes('..') || typeof file.content !== 'string' || paths.has(file.path)) throw new Error('invalid-commit-file');
        paths.add(file.path);
      }
      const ref = await this.request(`/repos/${this.repo}/git/ref/heads/${this.branchPath()}`);
      if (!ref.object?.sha) throw new Error('invalid-ref');
      const headSha = ref.object.sha;
      const headCommit = await this.request(`/repos/${this.repo}/git/commits/${headSha}`);
      const tree = [];
      for (const file of files) {
        const blob = await this.request(`/repos/${this.repo}/git/blobs`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ content: file.content, encoding: 'utf-8' }),
        });
        tree.push({ path: file.path, mode: '100644', type: 'blob', sha: blob.sha });
      }
      const newTree = await this.request(`/repos/${this.repo}/git/trees`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ base_tree: headCommit.tree.sha, tree }),
      });
      const commit = await this.request(`/repos/${this.repo}/git/commits`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message, tree: newTree.sha, parents: [headSha] }),
      });
      await this.request(`/repos/${this.repo}/git/refs/heads/${this.branchPath()}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sha: commit.sha, force: false }),
      });
      return commit.sha;
    } finally {
      this.busy = false;
    }
  }

  async deployPages() {
    if (this.busy) throw new Error('busy');
    this.busy = true;
    try {
      const payload = { build_type: 'legacy', source: { branch: this.branch, path: '/' } };
      const options = { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) };
      let site;
      try { site = await this.request(`/repos/${this.repo}/pages`); } catch (error) { if (error.status !== 404) throw error; }
      if (site) await this.request(`/repos/${this.repo}/pages`, options);
      else await this.request(`/repos/${this.repo}/pages`, { ...options, method: 'POST' });
      await this.request(`/repos/${this.repo}/pages/builds`, { method: 'POST' });
      const [owner, name] = this.repo.split('/');
      return { url: site?.html_url || `https://${owner}.github.io/${name}/` };
    } finally {
      this.busy = false;
    }
  }

  async pagesBuildStatus() {
    try {
      const build = await this.request(`/repos/${this.repo}/pages/builds/latest`);
      return { status: build.status || 'unknown', error: build.error?.message || '', url: build.url || '' };
    } catch (error) {
      return { status: 'unavailable', error: error.message, url: '' };
    }
  }
}
