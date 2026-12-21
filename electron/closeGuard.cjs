/**
 * Closing the window waits for the last edit to be saved.
 *
 * The page is asked to land its saves first. If that takes long, or fails, the person decides:
 * the window never closes over an unsaved edit on its own. A page that has crashed or isn't
 * loaded has nothing left to save, so then the window just closes.
 */

/** How long a save may take before the person is asked, and how long "Keep waiting" waits. */
const FIRST_WAIT_MS = 8_000;
const NEXT_WAIT_MS = 30_000;

const SLOW = {
  type: "info",
  buttons: ["Keep waiting", "Close without saving"],
  defaultId: 0,
  // Esc keeps waiting too.
  cancelId: 0,
  noLink: true,
  title: "Mintr",
  message: "Mintr is still saving your last changes.",
  detail: "Big designs can take a moment. Mintr closes by itself as soon as they're saved. If you close now, your last changes may be lost.",
};

const FAILED = {
  type: "warning",
  buttons: ["Try again", "Keep Mintr open", "Close without saving"],
  defaultId: 0,
  cancelId: 1,
  noLink: true,
  title: "Mintr",
  message: "Mintr couldn't save your last changes.",
  detail: "Your disk may be full, or the file's folder may not be connected. You can keep Mintr open and use Save As to save somewhere else. If you close now, your last changes may be lost.",
};

/**
 * Resolves true when the window may close and false when it stays open.
 * `flush` asks the page to save: "saved", "failed", or "gone" when there is no page to ask.
 * `ask` shows a message box and resolves the button's number; its signal closes the box.
 */
async function settleBeforeClose({ flush, ask, isGone = () => false, firstWaitMs = FIRST_WAIT_MS, nextWaitMs = NEXT_WAIT_MS }) {
  let saving = flush();
  let waitMs = firstWaitMs;
  for (;;) {
    let timer;
    const slow = new Promise((resolve) => {
      timer = setTimeout(() => resolve("slow"), waitMs);
    });
    const result = await Promise.race([saving, slow]);
    clearTimeout(timer);
    if (isGone() || result === "saved" || result === "gone") return true;

    if (result === "slow") {
      // The box goes away by itself when the save finishes while it is up.
      const box = new AbortController();
      const choice = await Promise.race([ask(SLOW, box.signal), saving.then(() => "settled")]);
      box.abort();
      if (choice === 1) return true;
      waitMs = nextWaitMs;
      continue;
    }

    const choice = await ask(FAILED);
    if (isGone() || choice === 2) return true;
    if (choice !== 0) return false;
    saving = flush();
    waitMs = firstWaitMs;
  }
}

module.exports = { settleBeforeClose };
