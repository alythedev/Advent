// A one-commit git repository for a CAD submission, served over git's "dumb"
// HTTP protocol (plain files) at /git/<submission id>.git.
//
// Why: Ari reviews every ship by cloning its repo_url, and auto-rejects any it
// can't clone. A CAD design lives on Printables, not in git, so Advent makes a
// small repo for it instead: the CAD files the maker uploaded (models/, a
// STEP export among them) and a README with the design, its Printables link
// and screenshot. The Printables link goes to Ari as demo_url.
//
// Everything is built from the submission's row, the same bytes every time
// (the commit is dated when it was sent), so its SHA never changes between
// requests and nothing is stored.
import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';

export type CadRepoInput = {
  day: number;
  missionTitle: string;
  description: string;
  printablesUrl: string;
  screenshotUrl: string;
  hackatimeProjects: string[];
  hackatimeSeconds: number;
  submittedAt: Date;
  /** the uploaded CAD files (none on submissions from before uploads) */
  files: { name: string; data: Buffer }[];
};

export type GitRepo = {
  /** the commit main points to */
  head: string;
  /** every object, by SHA-1, zlib-compressed as git stores loose objects */
  objects: Map<string, Buffer>;
};

const AUTHOR = 'Advent <advent@hackclub.com>';

function gitObject(type: 'blob' | 'tree' | 'commit', body: Buffer): { sha: string; stored: Buffer } {
  const raw = Buffer.concat([Buffer.from(`${type} ${body.length}\0`), body]);
  return { sha: createHash('sha1').update(raw).digest('hex'), stored: deflateSync(raw) };
}

function hours(seconds: number): string {
  const m = Math.round(seconds / 60);
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
}

export function readme(s: CadRepoInput): string {
  return [
    `# Advent day ${s.day}: ${s.missionTitle}`,
    '',
    `**Design on Printables:** ${s.printablesUrl}`,
    '',
    `![Screenshot](${s.screenshotUrl})`,
    '',
    '## About it',
    '',
    s.description,
    '',
    ...(s.files.length
      ? ['## Files', '', ...s.files.map((f) => `- [models/${f.name}](models/${encodeURI(f.name)})`), '']
      : []),
    '## Time',
    '',
    `${hours(s.hackatimeSeconds)} in Hackatime (${s.hackatimeProjects.join(', ')}) during the mission's 24 hours.`,
    '',
    '---',
    '',
    'This was a CAD mission: the design itself is on Printables, not in git.',
    'Advent generated this repository from the submission so it can be reviewed in Ari.',
    '',
  ].join('\n');
}

export function buildCadRepo(s: CadRepoInput): GitRepo {
  const objects = new Map<string, Buffer>();
  const add = (type: 'blob' | 'tree' | 'commit', body: Buffer) => {
    const o = gitObject(type, body);
    objects.set(o.sha, o.stored);
    return o.sha;
  };

  // a tree lists its entries sorted by name (a folder's name compared as if it
  // ended in "/"), each as "<mode> <name>\0<20-byte SHA>"
  const tree = (entries: { mode: string; name: string; sha: string }[]) =>
    add(
      'tree',
      Buffer.concat(
        entries
          .sort((a, b) => Buffer.compare(Buffer.from(a.name + (a.mode === '40000' ? '/' : '')), Buffer.from(b.name + (b.mode === '40000' ? '/' : ''))))
          .flatMap((e) => [Buffer.from(`${e.mode} ${e.name}\0`), Buffer.from(e.sha, 'hex')]),
      ),
    );

  const root = [{ mode: '100644', name: 'README.md', sha: add('blob', Buffer.from(readme(s))) }];
  if (s.files.length) {
    root.push({
      mode: '40000',
      name: 'models',
      sha: tree(s.files.map((f) => ({ mode: '100644', name: f.name, sha: add('blob', f.data) }))),
    });
  }
  const top = tree(root);
  const when = `${Math.floor(s.submittedAt.getTime() / 1000)} +0000`;
  const head = add(
    'commit',
    Buffer.from(
      `tree ${top}\nauthor ${AUTHOR} ${when}\ncommitter ${AUTHOR} ${when}\n\n` +
        `Advent day ${s.day}: ${s.missionTitle}\n\nDesign: ${s.printablesUrl}\n`,
    ),
  );
  return { head, objects };
}

/** The dumb-protocol file at `path` inside the repo, or null (a 404). */
export function serveRepoFile(repo: GitRepo, path: string): { body: string | Uint8Array<ArrayBuffer>; type: string } | null {
  if (path === 'info/refs') return { body: `${repo.head}\trefs/heads/main\n`, type: 'text/plain; charset=utf-8' };
  if (path === 'HEAD') return { body: 'ref: refs/heads/main\n', type: 'text/plain; charset=utf-8' };
  const loose = /^objects\/([0-9a-f]{2})\/([0-9a-f]{38})$/.exec(path);
  if (loose) {
    const stored = repo.objects.get(loose[1] + loose[2]);
    if (stored) return { body: new Uint8Array(stored), type: 'application/x-git-loose-object' };
  }
  // objects/info/packs, alternates and anything else: git takes a 404 as "none"
  return null;
}
