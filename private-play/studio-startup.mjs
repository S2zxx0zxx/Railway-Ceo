// UI-01: a static, local wordmark shown while the existing app mounts.
export const STUDIO_MIN_MS = 900;

export async function runStudioStartup({ ready, mount, showFailure, reveal }) {
  // Boot and minimum display duration overlap; neither is a fake progress bar.
  const mounted = Promise.resolve().then(mount).catch(showFailure);
  await Promise.all([ready, mounted]);
  reveal();
}

function afterBrandPaint(image) {
  const decoded = typeof image.decode === 'function' ? image.decode().catch(() => {}) : Promise.resolve();
  return decoded.then(() => new Promise(resolve => {
    requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, STUDIO_MIN_MS)));
  }));
}

if (typeof document !== 'undefined') {
  const intro = document.getElementById('studio-intro');
  const root = document.getElementById('root');
  const image = intro.querySelector('img');
  void runStudioStartup({
    ready: afterBrandPaint(image),
    mount: async () => {
      const { mountPrivatePlay } = await import('./main.tsx');
      await new Promise((resolve, reject) => mountPrivatePlay(resolve, reject));
    },
    showFailure(error) {
      console.error('Private game startup failed', error);
      const message = document.createElement('p');
      message.setAttribute('role', 'alert');
      message.textContent = 'Railway CEO could not start. Please reopen the game.';
      root.replaceChildren(message);
    },
    reveal() {
      document.body.style.background = '#17263b';
      document.querySelector('meta[name="theme-color"]').setAttribute('content', '#17263b');
      root.removeAttribute('inert');
      intro.remove();
    },
  });
}
