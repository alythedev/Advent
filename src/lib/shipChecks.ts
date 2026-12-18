// Pre-ship checks for a hardware mission's GitHub repo, like Fallen's
// SubmissionChecks: the submit page runs them as soon as the repo link is in
// (src/pages/api/ship-checks.ts) and shows each one passing, warning or
// failing, and sending the form runs them again (src/lib/submissions.ts), so
// a failure can't be skipped. Warnings don't block.
//
// They only ask what any PCB project has, not what one guide makes: PCB
// source files from any EDA tool, a bill of materials (bom.csv), a README.
// They read the repo with git (src/lib/gitRead.ts), which GitHub doesn't
// limit like its API. Where there's no git (local dev), they use the API
// instead: one call for the file list (60 an hour for the whole server
// without a token) and raw.githubusercontent.com for the README.
import { GITHUB_TOKEN } from 'astro:env/server';
import { gitAvailable, gitRepoFiles } from './gitRead';

export type CheckStatus = 'pass' | 'warn' | 'fail';
export type ShipCheck = { key: string; label: string; status: CheckStatus; detail?: string };

/** What stops a submission: a failing check. */
export const blocking = (checks: ShipCheck[]) => checks.find((c) => c.status === 'fail') ?? null;

const UNREACHABLE = 'github_unreachable';

// PCB projects, from any tool: KiCad, EasyEDA (Pro; Standard's exported
// source is a .json), Altium, Eagle / Fusion Electronics, Fritzing
const PCB_SOURCE =
  /\.(?:kicad_pro|kicad_sch|kicad_pcb|epro2?|eprj2?|epru|pcbdoc|schdoc|prjpcb|brd|sch|fzz|lch)$|easyeda[^/]*\.json$/i;
const GERBERS = /gerber|\.(?:gbr|gtl|gbl|gto|gbo|gts|gbs|gko|gm1|drl|xln)$/i;
const BOM = /(?:^|\/)[^/]*bom[^/]*\.csv$/i;
const README = /^readme(?:\.(?:md|markdown|txt))?$/i;
const IMAGE = /!\[[^\]]*\]\([^)]+\)|<img\b/i;

// The empty KiCad template the guide hands out (its git blob hashes), and
// how small an untouched schematic / board is: a design's files are far bigger
const TEMPLATE_BLOBS = new Set(['5153cb2fdb26e3e92d08e7e54b3e3f9cc5a6e9b1', 'ee3356fa58e845cd84b54fa849054bd2883fce5b']);
const EMPTY_SCHEMATIC = 1000;
const EMPTY_BOARD = 4000;

type Tree = { path: string; type: string; sha: string; size?: number }[];
// readme: its text when git read it (undefined: fetch it)
type RepoFiles = { ok: true; tree: Tree; readme?: string | null } | { ok: false; status: number };

// short, so someone who fixes their repo and checks again sees it soon
const CACHE_FOR = 30_000;
const CACHE_MAX = 2000;
const cache = ((globalThis as { __adventShipChecks?: Map<string, { at: number; files: RepoFiles }> }).__adventShipChecks ??= new Map());

async function github(path: string): Promise<Response> {
  return fetch(`https://api.github.com/${path}`, {
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'advent.hackclub.com',
      ...(GITHUB_TOKEN ? { Authorization: `Bearer ${GITHUB_TOKEN}` } : {}),
    },
    signal: AbortSignal.timeout(8000),
  });
}

/** The repo's files, or why we couldn't see them (0: GitHub didn't answer). */
async function repoFiles(owner: string, repo: string): Promise<RepoFiles> {
  const key = `${owner}/${repo}`.toLowerCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_FOR) return hit.files;
  let files: RepoFiles;
  // git first: it doesn't count against GitHub's API limit (src/lib/gitRead.ts)
  if (await gitAvailable()) {
    files = await gitRepoFiles(owner, repo, README).catch((error) => {
      console.error(`[ship checks] git failed for ${key}: ${error}`);
      return { ok: false as const, status: 0 as const };
    });
    if (!files.ok && files.status === 0) return files; // not kept: try again next time
    return keep(key, files);
  }
  try {
    const res = await github(`repos/${owner}/${repo}/git/trees/HEAD?recursive=1`);
    if (res.ok) {
      const body = (await res.json()) as { tree?: Tree };
      files = { ok: true, tree: body.tree ?? [] };
    } else if (res.status === 404 || res.status === 409) {
      // 404: private or missing; 409: an empty repo
      files = { ok: false, status: res.status };
    } else {
      console.error(`[ship checks] GitHub answered ${res.status} for ${key}`);
      return { ok: false, status: 0 }; // rate limited and the like: not kept
    }
  } catch {
    return { ok: false, status: 0 };
  }
  return keep(key, files);
}

function keep(key: string, files: RepoFiles): RepoFiles {
  // kept in order of being asked, so the oldest goes first when it's full
  cache.delete(key);
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value!);
  cache.set(key, { at: Date.now(), files });
  return files;
}

async function readme(owner: string, repo: string, path: string): Promise<string> {
  try {
    const res = await fetch(`https://raw.githubusercontent.com/${owner}/${repo}/HEAD/${path.split('/').map(encodeURIComponent).join('/')}`, {
      signal: AbortSignal.timeout(8000),
    });
    return res.ok ? (await res.text()).slice(0, 200_000) : '';
  } catch {
    return '';
  }
}

const check = (key: string, label: string, ok: boolean, detail: string, level: CheckStatus = 'fail'): ShipCheck =>
  ok ? { key, label, status: 'pass' } : { key, label, status: level, detail };

// GitHub's rules for names: only these go into the API and raw URLs, so a
// link can't point them anywhere else (no "..", slashes or encoded characters)
const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPO = /^[A-Za-z0-9._-]{1,100}$/;

/** The checks for a hardware mission's repo. */
export async function hardwareChecks(owner: string, repo: string): Promise<ShipCheck[]> {
  if (!OWNER.test(owner) || !REPO.test(repo) || repo === '.' || repo === '..') {
    return [check('repo', 'Repository is public', false, "That doesn't look like a GitHub repo link (github.com/you/project).")];
  }
  const files = await repoFiles(owner, repo);
  if (!files.ok) {
    if (files.status === 0) {
      // with git (or a token), GitHub not answering isn't our rate limit, so
      // it blocks like any failure; with neither, it's let through and
      // reviewers check the repo
      const strict = Boolean(GITHUB_TOKEN) || (await gitAvailable());
      return [
        {
          key: UNREACHABLE,
          label: 'Repository is public',
          status: strict ? 'fail' : 'warn',
          detail: "GitHub didn't answer, so we couldn't check your repo. Try again in a minute.",
        },
      ];
    }
    return [
      check(
        'repo',
        'Repository is public',
        false,
        files.status === 409 ? 'Your repo is empty. Upload your project folder to it.' : "We couldn't open your repo. Make sure the link is right and the repo is public.",
      ),
    ];
  }

  const blobs = files.tree.filter((f) => f.type === 'blob' && !/(^|\/)[^/]*-backups\//i.test(f.path));
  const paths = blobs.map((f) => f.path);
  const readmeFile = blobs.find((f) => !f.path.includes('/') && README.test(f.path));
  // a README too big to be one isn't read (it's only looked at for pictures)
  const text =
    files.readme !== undefined
      ? (files.readme ?? '')
      : readmeFile && (readmeFile.size ?? 0) <= 1_000_000
        ? await readme(owner, repo, readmeFile.path)
        : '';

  // KiCad files that are still the empty template, or as small as it
  const kicad = blobs.filter((f) => /\.kicad_(?:sch|pcb)$/i.test(f.path));
  const empty = kicad.filter(
    (f) =>
      TEMPLATE_BLOBS.has(f.sha) ||
      (f.path.toLowerCase().endsWith('.kicad_sch') ? (f.size ?? 0) < EMPTY_SCHEMATIC : (f.size ?? 0) < EMPTY_BOARD),
  );

  return [
    check('repo', 'Repository is public', true, ''),
    check('readme', 'Has a README', !!readmeFile, 'Add a README.md that says what your project is and how you made it.'),
    check(
      'pcb_source',
      'PCB source files',
      paths.some((p) => PCB_SOURCE.test(p)),
      'Add your PCB project. KiCad: the .kicad_pro, .kicad_sch and .kicad_pcb files. EasyEDA: File → Export → EasyEDA Source. Altium, Eagle and Fritzing files work too.',
    ),
    // KiCad only: the template is a KiCad project
    ...(kicad.length
      ? [
          check(
            'designed',
            'Schematic and board are designed',
            empty.length < kicad.length,
            'Your KiCad schematic and board look empty, like the template. Save your work in KiCad (Ctrl + S) and upload the files again.',
          ),
        ]
      : []),
    check('bom', 'Bill of materials (bom.csv)', paths.some((p) => BOM.test(p)), 'Add your bill of materials as a bom.csv: the JLCPCB export makes one.'),
    check('gerbers', 'Gerbers', paths.some((p) => GERBERS.test(p)), "Add your gerbers (a .zip of them is fine), so your board can be made. Already uploaded a .zip of them? Rename it to gerbers.zip so we can find it.", 'warn'),
    ...(readmeFile ? [check('readme_images', 'README has pictures', IMAGE.test(text), 'Show your schematic and PCB in your README.', 'warn')] : []),
  ];
}
