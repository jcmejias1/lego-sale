// Minimal GitHub REST client. Authorization is enforced by GitHub itself:
// a token can only write to repos where its user has write access.
const API = 'https://api.github.com';

export class GitHubError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function bytesToB64(bytes) {
  let s = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) s += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  return btoa(s);
}
export function b64ToText(b64) {
  const bin = atob(b64.replace(/\s/g, ''));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}
const textToB64 = (text) => bytesToB64(new TextEncoder().encode(text));

export class GitHub {
  constructor(token, cfg) {
    this.token = token;
    this.cfg = cfg;
    this.api = cfg.apiBase || API;
  }

  async req(method, path, body) {
    const res = await fetch(`${this.api}${path}`, {
      method,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${this.token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
    if (res.status === 204) return null;
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new GitHubError(res.status, data.message || res.statusText);
    return data;
  }

  me() { return this.req('GET', '/user'); }
  repo(name) { return this.req('GET', `/repos/${this.cfg.owner}/${name}`); }

  async readJson(repo, path) {
    const d = await this.req('GET', `/repos/${this.cfg.owner}/${repo}/contents/${path}?ref=${this.cfg.branch}`);
    let text;
    if (d.content) text = b64ToText(d.content);
    else {
      const blob = await this.req('GET', `/repos/${this.cfg.owner}/${repo}/git/blobs/${d.sha}`);
      text = b64ToText(blob.content);
    }
    return { data: JSON.parse(text), sha: d.sha };
  }

  async putJson(repo, path, obj, sha, message) {
    const d = await this.req('PUT', `/repos/${this.cfg.owner}/${repo}/contents/${path}`, {
      message,
      content: textToB64(`${JSON.stringify(obj, null, 2)}\n`),
      sha,
      branch: this.cfg.branch,
    });
    return d.content.sha;
  }

  /** One atomic commit with many files (text or Blob) and deletions. */
  async commitFiles(repo, { files, deletes = [], message }) {
    const r = `/repos/${this.cfg.owner}/${repo}`;
    const blobs = [];
    for (const f of files) {
      const b64 = typeof f.content === 'string' ? textToB64(f.content) : bytesToB64(new Uint8Array(await f.content.arrayBuffer()));
      const b = await this.req('POST', `${r}/git/blobs`, { content: b64, encoding: 'base64' });
      blobs.push({ path: f.path, mode: '100644', type: 'blob', sha: b.sha });
    }
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const ref = await this.req('GET', `${r}/git/ref/heads/${this.cfg.branch}`);
      const head = await this.req('GET', `${r}/git/commits/${ref.object.sha}`);
      const existing = deletes.length ? await this.req('GET', `${r}/git/trees/${head.tree.sha}?recursive=1`) : { tree: [] };
      const present = new Set(existing.tree.map((t) => t.path));
      const tree = [
        ...blobs,
        ...deletes.filter((p) => present.has(p)).map((path) => ({ path, mode: '100644', type: 'blob', sha: null })),
      ];
      const t = await this.req('POST', `${r}/git/trees`, { base_tree: head.tree.sha, tree });
      const c = await this.req('POST', `${r}/git/commits`, { message, tree: t.sha, parents: [head.sha] });
      try {
        await this.req('PATCH', `${r}/git/refs/heads/${this.cfg.branch}`, { sha: c.sha, force: false });
        return c.sha;
      } catch (e) {
        if (e.status !== 422 || attempt === 2) throw e; // someone else pushed; rebuild on the new head
      }
    }
    return null;
  }

  async latestRun(repo) {
    const d = await this.req('GET', `/repos/${this.cfg.owner}/${repo}/actions/runs?per_page=1&branch=${this.cfg.branch}`);
    return d.workflow_runs[0] || null;
  }
}
