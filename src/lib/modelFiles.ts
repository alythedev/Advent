// CAD files for CAD missions: what's accepted, and the checks on them. They're
// kept in R2 (src/lib/storage.ts) at models/<id>/<name>.
// The submit form uploads them one at a time with FilePond
// (src/pages/api/model-files); src/lib/submissions.ts checks there's a STEP
// file among them and links them to the submission; the submission's git
// repo for Ari (src/pages/git) carries them under models/.
import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import { db, modelFiles } from '../db';

export const MAX_MODEL_BYTES = 50 * 1024 * 1024; // 50 MB a file
export const MAX_MODEL_FILES = 10;

/** extension -> what it is. STEP is the one that's required. */
export const MODEL_EXTENSIONS: Record<string, string> = {
  '.step': 'STEP',
  '.stp': 'STEP',
  '.stl': 'STL',
  '.3mf': '3MF',
  '.obj': 'OBJ',
  '.f3d': 'Fusion 360',
  '.f3z': 'Fusion 360',
  '.fcstd': 'FreeCAD',
  '.sldprt': 'Solidworks',
  '.sldasm': 'Solidworks',
  '.zip': 'ZIP',
};

export function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot).toLowerCase() : '';
}

export function isStepName(name: string): boolean {
  return MODEL_EXTENSIONS[extensionOf(name)] === 'STEP';
}

/** The editor's own files (not exports): the "source files" for people who
 *  didn't use Onshape. A ZIP counts too: it can hold any other editor's. */
export const SOURCE_EXTENSIONS = ['.f3d', '.f3z', '.fcstd', '.sldprt', '.sldasm', '.zip'];
export function isSourceName(name: string): boolean {
  return SOURCE_EXTENSIONS.includes(extensionOf(name));
}

/** A name that's safe as a file in the repo: no folders, no odd characters. */
export function cleanName(raw: string): string | null {
  const base = raw.split(/[\\/]/).pop() ?? '';
  const ext = extensionOf(base);
  if (!(ext in MODEL_EXTENSIONS)) return null;
  const stem = base
    .slice(0, base.length - ext.length)
    .replace(/[^A-Za-z0-9 ._()-]+/g, '_')
    .replace(/^[.\s]+/, '')
    .trim()
    .slice(0, 80);
  return `${stem || 'model'}${ext}`;
}

/** Every STEP file (ISO 10303-21) starts with this line, so a renamed STL
 *  or picture doesn't pass as one. */
export function looksLikeStep(bytes: Uint8Array): boolean {
  const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
  return Buffer.from(bytes.subarray(bom, bom + 64)).toString('latin1').trimStart().startsWith('ISO-10303-21');
}

export const modelKey = (id: string, name: string) => `models/${id}/${name}`;

const ID = /^[A-Za-z0-9_-]{8,64}$/;

/**
 * The files someone picked for a submission: theirs, not used by another
 * submission. Returns them without their bytes, or null if an ID isn't one.
 */
export async function pickedFiles(userId: string, ids: string[], submissionId: string | null) {
  if (ids.some((id) => !ID.test(id))) return null;
  if (!ids.length) return [];
  const rows = await db
    .select({ id: modelFiles.id, name: modelFiles.name, size: modelFiles.size })
    .from(modelFiles)
    .where(
      and(
        inArray(modelFiles.id, ids),
        eq(modelFiles.userId, userId),
        submissionId
          ? or(isNull(modelFiles.submissionId), eq(modelFiles.submissionId, submissionId))
          : isNull(modelFiles.submissionId),
      ),
    );
  return rows.length === ids.length ? rows : null;
}
