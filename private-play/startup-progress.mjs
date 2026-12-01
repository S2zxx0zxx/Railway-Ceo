// Real task completion, not elapsed time or fabricated byte progress.
export const LOAD_STAGES = Object.freeze(['loading-art', 'game-code', 'session', 'save-check', 'first-screen']);
export const STAGE_LABELS = Object.freeze({
  'loading-art': 'Loading screen assets ready',
  'game-code': 'Game code loaded',
  'session': 'Railway session prepared',
  'save-check': 'Local save checked',
  'first-screen': 'Game ready',
});

export async function runStartupSequence({ studioReady, showLoading, paint, loadArtwork, loadGame, mountGame, onProgress, finish, fail }) {
  const done = new Set();
  let stopped = false;
  const complete = stage => {
    if (stopped) return;
    if (!LOAD_STAGES.includes(stage)) throw Error('Unknown initialization stage: ' + stage);
    if (done.has(stage)) return;
    done.add(stage);
    const percentage = done.size * 100 / LOAD_STAGES.length;
    onProgress(percentage, percentage === 100 ? 'Game ready' : STAGE_LABELS[stage]);
  };
  try {
    await studioReady;
    showLoading();
    onProgress(0, 'Preparing local game files');
    await paint(); // The real 0% frame is visible before any task-completion update.
    await Promise.all([
      Promise.resolve().then(loadArtwork).then(() => complete('loading-art')),
      Promise.resolve().then(loadGame).then(async game => {
        complete('game-code');
        await mountGame(game, stage => {
          if (stage !== 'session' && stage !== 'save-check') throw Error('Unexpected game startup stage: ' + stage);
          complete(stage);
        });
        if (!done.has('session') || !done.has('save-check')) throw Error('Game resolved without a prepared session and save check');
        complete('first-screen');
      }),
    ]);
    if (done.size !== LOAD_STAGES.length) throw Error('Incomplete game startup');
    await paint();
    finish();
  } catch (error) {
    stopped = true;
    fail(error);
  }
}
