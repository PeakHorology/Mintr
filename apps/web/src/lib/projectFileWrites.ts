/**
 * The order a design's saves and .mintr file writes happen in. Every write to a design goes through
 * its one queue, and each file remembers the newest revision it holds, so a slow older write can
 * never land on top of a newer one.
 */
export type ProjectSaveQueues = Record<string, Promise<void>>;

/** The newest revision written to each file, by path. Set only once the write has worked. */
export type FileRevisions = Record<string, number>;

const fileKey = (path: string) => path.replaceAll("/", "\\").toLowerCase();

export function fileRevision(files: FileRevisions, path: string) {
  return files[fileKey(path)] ?? 0;
}

/** Leave out `revision` when the file changed in a way Mintr didn't write. */
export function setFileRevision(files: FileRevisions, path: string, revision?: number) {
  if (revision === undefined) delete files[fileKey(path)];
  else files[fileKey(path)] = revision;
}

/** Runs a save after the ones already waiting for this design, whether or not those worked. */
export function queueProjectSave<T>(queues: ProjectSaveQueues, projectId: string, task: () => Promise<T>): Promise<T> {
  const previous = queues[projectId] ?? Promise.resolve();
  const run = previous.catch(() => undefined).then(task);
  const slot = run.then(() => undefined);
  queues[projectId] = slot;
  void slot.catch(() => undefined).finally(() => {
    if (queues[projectId] === slot) delete queues[projectId];
  });
  return run;
}

/** Writes one version of a design to its file, unless the file already holds a newer one. */
export async function writeFileVersion(
  files: FileRevisions,
  path: string,
  revision: number,
  write: () => Promise<void>,
): Promise<boolean> {
  if (fileRevision(files, path) > revision) return false;
  await write();
  setFileRevision(files, path, revision);
  return true;
}

/**
 * The revision for a new edit: later than every version of the design seen here. A design brought
 * from a computer whose clock runs ahead has a revision in the future, and an edit stamped with
 * this computer's time would look older than it and be turned away.
 */
export function nextRevision(now: number, ...seen: Array<number | undefined>) {
  return Math.max(now, ...seen.map((revision) => (Number.isFinite(revision) ? (revision as number) + 1 : 0)));
}
