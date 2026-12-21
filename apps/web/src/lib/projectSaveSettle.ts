/** What the page knows about one design's saves. */
export type ProjectSaves = {
  /** The newest save or file write still running, if any. */
  running(projectId: string): Promise<unknown> | undefined;
  /** Starts the .mintr file write that was waiting for a pause in editing, if there is one. */
  writeWaitingFile(projectId: string): void;
  /** True while the design's newest edit could not be saved. */
  hasFailed(projectId: string): boolean;
};

/**
 * Waits until every save of a design has finished, including the ones a finished save starts.
 * Resolves true only when its newest edit really is saved.
 */
export async function settleProjectSaves(projectId: string, saves: ProjectSaves): Promise<boolean> {
  let ok = true;
  let last: Promise<unknown> | undefined;
  for (;;) {
    saves.writeWaitingFile(projectId);
    const running = saves.running(projectId);
    if (!running || running === last) break;
    last = running;
    // A save replaced by a newer one doesn't count; the newest one's result does.
    ok = await running.then(() => true, () => false);
  }
  return ok && !saves.hasFailed(projectId);
}
