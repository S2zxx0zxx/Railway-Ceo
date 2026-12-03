import { runStartupSequence } from './startup-progress.mjs';

export const STUDIO_MIN_MS = 900;

const paint = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
async function afterBrandPaint(intro) {
  const images = Array.from(intro.querySelectorAll('img'));
  await Promise.all(images.map(img=>typeof img.decode==='function'?img.decode().catch(()=>{}):undefined));
  intro.dataset.animate = '';
  await paint();
  await new Promise(resolve => setTimeout(resolve, STUDIO_MIN_MS));
}

if (typeof document !== 'undefined') {
  const intro = document.getElementById('studio-intro');
  const root = document.getElementById('root');
  const loader = document.getElementById('game-loader');
  const label = document.getElementById('loading-label');
  const progress = document.getElementById('loading-progress');
  const fill = document.getElementById('loading-fill');
  const stageLabel = document.getElementById('loading-stage');
  const stations = [...loader.querySelectorAll('.loading-stations i')];
  const theme = document.querySelector('meta[name="theme-color"]');
  document.getElementById('loading-retry').addEventListener('click', () => location.reload());

  // Decode the two small local artwork files while the existing studio intro is shown.
  const visuals = Promise.all([...loader.querySelectorAll('img[data-src]')].map(async img => {
    img.src = img.dataset.src;
    await img.decode();
    if (!img.naturalWidth) throw Error('Loading artwork unavailable');
  })).then(() => ({ ok: true }), error => ({ ok: false, error }));

  void runStartupSequence({
    studioReady: afterBrandPaint(intro),
    showLoading() {
      loader.hidden = false;
      theme.setAttribute('content', '#17243d');
      intro.remove();
    },
    paint,
    async loadArtwork() { const result = await visuals; if (!result.ok) throw result.error; },
    loadGame: () => import('./main.tsx'),
    mountGame: (game, onStage) => new Promise((resolve, reject) => game.mountPrivatePlay(onStage, resolve, reject)),
    onProgress(value, stage) {
      label.textContent = 'LOADING GAME ' + value + '%';
      progress.setAttribute('aria-valuenow', String(value));
      fill.style.transform = 'scaleX(' + value / 100 + ')';
      stations.forEach((node, i) => node.toggleAttribute('data-complete', i > 0 && value >= i * 20));
      stageLabel.textContent = stage;
    },
    finish() {
      document.body.style.background = '#17263b';
      theme.setAttribute('content', '#17263b');
      root.removeAttribute('inert');
      loader.remove();
    },
    fail(error) {
      console.error('Private game startup failed', error);
      intro.remove();
      loader.hidden = false;
      stageLabel.textContent = 'Loading paused';
      document.getElementById('loading-error').hidden = false;
      // Keep the partially initialized root inert; retry is a reload, not a save reset.
    },
  });
}
