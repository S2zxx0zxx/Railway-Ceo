import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseCliArgs, resolvePrivatePaths } from './paths.mjs';

const cli = parseCliArgs();
if (cli.help) {
  console.log('Usage: node tools/private-play/render_remaining_3d.mjs [--generated-dir <dir>] [--private-root <dir>]');
  process.exit(0);
}
const { generatedDir: OUT_DIR } = resolvePrivatePaths(cli);

const MODELS = [
  { id: 'rc-dl-02', name: 'Cinder Falcon', kind: 'loco', traction: 'diesel', scheme: 'charcoal-sapphire', primary: '#253244', secondary: '#295E99', accent: '#F2C44C', roof: '#1C2430', stripe: 'chevron', attached: 'none', skyTop: '#0F1824', skyBot: '#213447' },
  { id: 'rc-el-01', name: 'Cobalt Egret', kind: 'loco', traction: 'electric', scheme: 'pearl-cobalt', primary: '#EAE6DC', secondary: '#295E99', accent: '#B83333', roof: '#344152', stripe: 'band', attached: 'none', skyTop: '#0D1E2E', skyBot: '#1E3C52' },
  { id: 'rc-el-02', name: 'Quartz Hawk', kind: 'twin-loco', traction: 'electric', scheme: 'cyan-cream', primary: '#1E6486', secondary: '#E5DEC9', accent: '#F2C44C', roof: '#32404E', stripe: 'safety', attached: 'none', skyTop: '#101D2A', skyBot: '#1D394C' },
  { id: 'rc-fl-01', name: 'Iron Badger', kind: 'freight', traction: 'diesel', scheme: 'iron-amber', primary: '#4D362D', secondary: '#2B2422', accent: '#E59B2C', roof: '#2A221F', stripe: 'chevron', attached: 'hopper-consist', skyTop: '#13171B', skyBot: '#27312B' },
  { id: 'rc-fl-02', name: 'Granite Bison', kind: 'freight', traction: 'electric', scheme: 'emerald-gold', primary: '#216D46', secondary: '#1B4332', accent: '#F2C44C', roof: '#2D3A34', stripe: 'band', attached: 'container-consist', skyTop: '#0F1A1D', skyBot: '#1F3B36' },
  { id: 'rc-du-01', name: 'Twin Osprey', kind: 'mixed', traction: 'dual', scheme: 'teal-cream', primary: '#1E7586', secondary: '#EAE2CE', accent: '#F2C44C', roof: '#2E3D47', stripe: 'band', attached: 'mixed-consist', skyTop: '#101D26', skyBot: '#213B45' },
  { id: 'rc-du-02', name: 'Twin Crane', kind: 'loco', traction: 'dual', scheme: 'maroon-steel', primary: '#6E2730', secondary: '#36414F', accent: '#F2C44C', roof: '#2C3440', stripe: 'chevron', attached: 'none', skyTop: '#141923', skyBot: '#2A2C3B' },
  { id: 'rc-pc-01', name: 'Meadow Coach', kind: 'coach', traction: 'none', scheme: 'sage-cream', primary: '#E8DFCA', secondary: '#2C5E44', accent: '#C89B3C', roof: '#46524C', stripe: 'coach', attached: 'none', skyTop: '#101B18', skyBot: '#243C31' },
  { id: 'rc-pc-02', name: 'Horizon Coach', kind: 'coach', traction: 'none', scheme: 'silver-crimson', primary: '#D0D6DF', secondary: '#9E2A2B', accent: '#F2C44C', roof: '#525C68', stripe: 'coach', attached: 'none', skyTop: '#0E1726', skyBot: '#1F324D' },
  { id: 'rc-fw-01', name: 'Summit Box', kind: 'box-wagon', traction: 'none', scheme: 'oxblood-steel', primary: '#7B3429', secondary: '#3D2E2A', accent: '#E0B24C', roof: '#493E3B', stripe: 'ribs', attached: 'none', skyTop: '#14161A', skyBot: '#2A2E33' },
  { id: 'rc-fw-02', name: 'Valley Hopper', kind: 'hopper-wagon', traction: 'none', scheme: 'gunmetal-ochre', primary: '#3A434D', secondary: '#232930', accent: '#F2C44C', roof: '#1C2026', stripe: 'ribs', attached: 'none', skyTop: '#10141A', skyBot: '#232C38' },
];

const HTML = `<!doctype html><html><body style="margin:0;background:#0d131a"><canvas id="c" width="1200" height="800"></canvas><script>
window.renderTrain = function(m) {
  const cv = document.getElementById('c');
  const ctx = cv.getContext('2d');
  const W = 1200, H = 800;

  // Deterministic PRNG for texture grain & foliage
  let seed = 0;
  for (let i = 0; i < m.id.length; i++) seed = (seed * 131 + m.id.charCodeAt(i)) >>> 0;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

  // Camera lookAt basis: front-three-quarter track descending toward lower-right
  const eye = [-6.2, 2.85, 8.8], target = [6.8, 1.75, 0.0];
  const norm = v => { const l = Math.hypot(v[0], v[1], v[2]); return [v[0]/l, v[1]/l, v[2]/l]; };
  const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
  const fwd = norm([target[0]-eye[0], target[1]-eye[1], target[2]-eye[2]]);
  const right = norm(cross(fwd, [0, 1, 0]));
  const camUp = cross(right, fwd);
  const focal = 1040;
  function proj(x, y, z) {
    const dx = x - eye[0], dy = y - eye[1], dz = z - eye[2];
    const xc = dx*right[0] + dy*right[1] + dz*right[2];
    const yc = dx*camUp[0] + dy*camUp[1] + dz*camUp[2];
    const zc = dx*fwd[0] + dy*fwd[1] + dz*fwd[2];
    if (zc < 0.4) return null;
    const s = focal / zc;
    return [W * 0.5 + xc * s, H * 0.54 - yc * s, zc, s];
  }

  function poly(pts, fill, stroke, lw = 1) {
    const p = pts.map(q => proj(q[0], q[1], q[2]));
    if (p.some(q => !q)) return;
    ctx.beginPath();
    ctx.moveTo(p[0][0], p[0][1]);
    for (let i = 1; i < p.length; i++) ctx.lineTo(p[i][0], p[i][1]);
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
  }

  function gradPoly(pts, c1, c2, vertical = false, stroke = null, lw = 1) {
    const p = pts.map(q => proj(q[0], q[1], q[2]));
    if (p.some(q => !q)) return;
    let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
    for (const q of p) { minX = Math.min(minX, q[0]); maxX = Math.max(maxX, q[0]); minY = Math.min(minY, q[1]); maxY = Math.max(maxY, q[1]); }
    const g = vertical ? ctx.createLinearGradient(minX, minY, minX, maxY) : ctx.createLinearGradient(minX, minY, maxX, minY);
    g.addColorStop(0, c1); g.addColorStop(1, c2);
    poly(pts, g, stroke, lw);
  }

  function line3(a, b, col, lw = 2) {
    const p1 = proj(a[0], a[1], a[2]), p2 = proj(b[0], b[1], b[2]);
    if (!p1 || !p2) return;
    ctx.beginPath(); ctx.moveTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]);
    ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.stroke();
  }

  function shadeHex(hex, amt) {
    const n = parseInt(hex.slice(1), 16);
    const r = Math.max(0, Math.min(255, ((n >> 16) & 255) + amt));
    const g = Math.max(0, Math.min(255, ((n >> 8) & 255) + amt));
    const b = Math.max(0, Math.min(255, (n & 255) + amt));
    return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
  }

  // 1. Studio atmospheric background + warm horizon glow
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, m.skyTop);
  bg.addColorStop(0.55, m.skyBot);
  bg.addColorStop(1, '#12181E');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);

  const glow = ctx.createRadialGradient(W * 0.72, H * 0.34, 20, W * 0.72, H * 0.34, 480);
  glow.addColorStop(0, 'rgba(242,196,76,0.20)');
  glow.addColorStop(0.5, 'rgba(230,145,65,0.07)');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);

  // Rich layered dark evergreen silhouette treeline
  for (let pass = 0; pass < 2; pass++) {
    ctx.fillStyle = pass === 0 ? '#0D1714' : '#12211B';
    ctx.beginPath(); ctx.moveTo(0, H * 0.65);
    for (let x = 0; x <= W; x += 14) {
      const h = H * (pass === 0 ? 0.36 : 0.44) - Math.max(0, (540 - x) * 0.20) - Math.sin(x * 0.025 + pass) * 14 - (rand() * 16);
      ctx.lineTo(x, h);
    }
    ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
  }
  for (let i = 0; i < 45; i++) {
    const cx = rand() * W * 0.62;
    const cy2 = H * 0.25 + rand() * H * 0.26;
    const r = 14 + rand() * 34;
    ctx.fillStyle = 'rgba(26, 48, 36, 0.45)';
    ctx.beginPath(); ctx.arc(cx, cy2, r, 0, Math.PI * 2); ctx.fill();
  }

  // 2. Ground & ballasted Indian Broad Gauge trackbed (x from -3 to +75)
  gradPoly([[-3, 0, -4], [75, 0, -4], [75, 0, 8], [-3, 0, 8]], '#1A2024', '#101417', true);
  // Ballast trapezoidal prism
  gradPoly([[-3, 0.0, -1.75], [75, 0.0, -1.75], [75, 0.0, 1.75], [-3, 0.0, 1.75]], '#3C3D3E', '#252628', true);
  gradPoly([[-3, 0.18, -1.35], [75, 0.18, -1.35], [75, 0.18, 1.35], [-3, 0.18, 1.35]], '#585652', '#3A3835', true);

  // Ballast crushed stone texture flecks
  for (let i = 0; i < 1600; i++) {
    const bx = -2.5 + rand() * 44;
    const bz = -1.6 + rand() * 3.2;
    const by = Math.abs(bz) > 1.35 ? 0.05 : 0.18;
    const pt = proj(bx, by, bz);
    if (!pt) continue;
    const sz = Math.max(0.8, 3.5 / pt[2] * 3);
    const v = 45 + Math.floor(rand() * 75);
    ctx.fillStyle = 'rgba(' + v + ',' + (v - 4) + ',' + (v - 8) + ',0.65)';
    ctx.fillRect(pt[0], pt[1], sz, sz * 0.7);
  }

  // Concrete PSC sleepers & rail clips
  for (let x = -2.5; x < 55; x += 0.65) {
    gradPoly([[x - 0.11, 0.21, -1.25], [x + 0.11, 0.21, -1.25], [x + 0.11, 0.21, 1.25], [x - 0.11, 0.21, 1.25]], '#96938C', '#6B6862', true, '#42403C', 0.6);
    poly([[x - 0.11, 0.16, 1.25], [x + 0.11, 0.16, 1.25], [x + 0.11, 0.21, 1.25], [x - 0.11, 0.21, 1.25]], '#64625D');
  }

  // Broad-gauge steel rails (z = -0.838, z = +0.838) with golden sunlit specular railhead
  for (const rz of [-0.84, 0.84]) {
    gradPoly([[-3, 0.21, rz - 0.04], [75, 0.21, rz - 0.04], [75, 0.34, rz + 0.04], [-3, 0.34, rz + 0.04]], '#4F443C', '#2E2A28', true);
    gradPoly([[-3, 0.34, rz - 0.035], [75, 0.34, rz - 0.035], [75, 0.34, rz + 0.035], [-3, 0.34, rz + 0.035]], '#E6C27A', '#B5A68C', false);
  }

  // Under-train ambient contact shadow
  gradPoly([[-1.2, 0.35, -1.1], [42, 0.35, -1.1], [42, 0.35, 1.1], [-1.2, 0.35, 1.1]], 'rgba(5,7,10,0.88)', 'rgba(5,7,10,0.55)', true);

  // Overhead 25kV OHE Masts + Catenary for electric & dual units
  if (m.traction === 'electric' || m.traction === 'dual') {
    for (let mx = 0.5; mx <= 48; mx += 11) {
      gradPoly([[mx - 0.09, 0.2, -1.9], [mx + 0.09, 0.2, -1.9], [mx + 0.09, 6.4, -1.9], [mx - 0.09, 6.4, -1.9]], '#7E8792', '#4D555E');
      line3([mx, 5.7, -1.9], [mx, 5.7, 0.2], '#959EA8', 2.4);
      line3([mx, 6.25, -1.9], [mx, 5.7, 0.2], '#7E8792', 1.6);
      line3([mx, 5.15, -1.9], [mx, 5.15, 0.0], '#9AA5B0', 2);
    }
    line3([-2, 5.2, 0], [55, 5.2, 0], '#C6CDD4', 1.8);
    line3([-2, 5.85, 0], [55, 5.85, 0], '#8D97A2', 1.3);
  }

  // Helper: Draw Co-Co or Bo-Bo 3D bogie + glowing disc wheels at x range [x0..x1]
  function drawBogie(xCenter, axles = 3) {
    const len = axles === 3 ? 3.1 : 2.1;
    const x0 = xCenter - len / 2, x1 = xCenter + len / 2;
    const step = len / Math.max(1, axles - 1);
    for (let k = 0; k < axles; k++) {
      const wx = axles === 1 ? xCenter : x0 + k * step;
      for (const side of [1, -1]) {
        const wz = side * 0.84;
        const p = proj(wx, 0.78, wz);
        if (!p) continue;
        const rx = 0.44 * p[3] * 0.72, ry = 0.44 * p[3] * 0.96;
        ctx.save();
        ctx.translate(p[0], p[1]);
        ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        const wg = ctx.createRadialGradient(-rx * 0.2, -ry * 0.2, rx * 0.1, 0, 0, rx);
        wg.addColorStop(0, '#7B828A'); wg.addColorStop(0.65, '#31363C'); wg.addColorStop(0.9, '#9DA4AB'); wg.addColorStop(1, '#1A1D21');
        ctx.fillStyle = wg; ctx.fill(); ctx.strokeStyle = '#121417'; ctx.lineWidth = 1.2; ctx.stroke();
        ctx.beginPath(); ctx.ellipse(0, 0, rx * 0.28, ry * 0.28, 0, 0, Math.PI * 2);
        ctx.fillStyle = '#585F68'; ctx.fill();
        ctx.restore();
      }
    }
    // Bogie side frame + primary coil springs
    gradPoly([[x0 - 0.35, 0.56, 0.96], [x1 + 0.35, 0.56, 0.96], [x1 + 0.35, 0.96, 0.96], [x0 - 0.35, 0.96, 0.96]], '#333940', '#181C20', true, '#111418', 1);
    gradPoly([[x0 - 0.2, 0.96, 0.96], [x1 + 0.2, 0.96, 0.96], [x1 + 0.2, 1.06, 0.78], [x0 - 0.2, 1.06, 0.78]], '#464D56', '#252A30');
  }

  // Helper: Draw 25kV Pantograph mounted at roofX, roofY
  function drawPantograph(px, py) {
    poly([[px - 0.65, py, -0.42], [px + 0.65, py, -0.42], [px + 0.65, py, 0.42], [px - 0.65, py, 0.42]], '#474F59');
    line3([px - 0.35, py + 0.08, 0], [px + 0.35, py + 0.56, 0], '#B8C1CC', 2.6);
    line3([px + 0.35, py + 0.56, 0], [px - 0.1, py + 1.04, 0], '#DCE3EC', 2.4);
    line3([px - 0.35, py + 0.08, 0.22], [px + 0.35, py + 0.56, 0.22], '#9DA6B0', 2);
    line3([px - 0.1, py + 1.04, -0.58], [px - 0.1, py + 1.04, 0.58], '#E6C27A', 3.4);
    line3([px + 0.04, py + 1.04, -0.52], [px + 0.04, py + 1.04, 0.52], '#DCE3EC', 2.2);
  }

  // Helper: Draw standard freight/passenger car unit at offset x0..x1
  function drawVehicle(cfg) {
    const { x0, x1, bodyH = 4.05, kind = 'loco', primary = m.primary, secondary = m.secondary, accent = m.accent, roof = m.roof } = cfg;
    const W2 = 1.48, yBase = 1.08, yTop = yBase + bodyH - 1.08;
    const len = x1 - x0;

    // Underframe & fuel tank / air reservoirs
    gradPoly([[x0 + 0.15, 0.58, W2 - 0.08], [x1 - 0.15, 0.58, W2 - 0.08], [x1 - 0.15, yBase, W2 - 0.05], [x0 + 0.15, yBase, W2 - 0.05]], '#20242A', '#13161A', true);
    drawBogie(x0 + 2.45, kind === 'loco' || kind === 'twin-loco' ? 3 : 2);
    drawBogie(x1 - 2.45, kind === 'loco' || kind === 'twin-loco' ? 3 : 2);

    if (kind === 'hopper-wagon') {
      // Open bulk hopper geometry
      gradPoly([[x0 + 0.2, yBase, W2], [x1 - 0.2, yBase, W2], [x1, 3.35, W2 + 0.06], [x0, 3.35, W2 + 0.06]], shadeHex(primary, -12), shadeHex(primary, 18), true, '#191D22', 1.4);
      gradPoly([[x0, 3.35, W2 + 0.06], [x0, 3.35, -W2 - 0.06], [x0 + 0.2, yBase, -W2], [x0 + 0.2, yBase, W2]], shadeHex(primary, 15), shadeHex(primary, -22), false, '#14181C', 1.4);
      poly([[x0, 3.35, -W2 - 0.06], [x1, 3.35, -W2 - 0.06], [x1, 3.35, W2 + 0.06], [x0, 3.35, W2 + 0.06]], '#1D1D1E', '#3A434D', 1.5);
      // Coal heap inside
      poly([[x0 + 0.35, 3.35, -W2 + 0.2], [x1 - 0.35, 3.35, -W2 + 0.2], [x1 - 0.35, 3.65, 0], [x0 + 0.35, 3.65, 0]], '#1C1D20');
      // Structural ribs
      for (let rx = x0 + 0.7; rx < x1 - 0.4; rx += 1.35) {
        gradPoly([[rx - 0.08, yBase + 0.05, W2 + 0.03], [rx + 0.08, yBase + 0.05, W2 + 0.03], [rx + 0.08, 3.32, W2 + 0.08], [rx - 0.08, 3.32, W2 + 0.08]], '#525C68', '#2C333B');
      }
      poly([[x0 + 0.15, yBase + 0.2, W2 + 0.02], [x1 - 0.15, yBase + 0.2, W2 + 0.02], [x1 - 0.15, yBase + 0.36, W2 + 0.02], [x0 + 0.15, yBase + 0.36, W2 + 0.02]], accent);
    } else if (kind === 'box-wagon') {
      // Corrugated freight box wagon
      gradPoly([[x0, yBase, W2], [x1, yBase, W2], [x1, 3.72, W2], [x0, 3.72, W2]], shadeHex(primary, 8), shadeHex(primary, -20), true, '#211513', 1.5);
      gradPoly([[x0, yBase, -W2], [x0, yBase, W2], [x0, 3.72, W2], [x0, 3.72, -W2]], shadeHex(primary, 24), shadeHex(primary, -15), false, '#211513', 1.5);
      gradPoly([[x0, 3.72, W2], [x1, 3.72, W2], [x1, 3.98, 0], [x0, 3.98, 0]], shadeHex(roof, 24), roof);
      // Ribbed vertical panels + sliding door
      for (let rx = x0 + 0.6; rx < x1 - 0.4; rx += 0.95) line3([rx, yBase + 0.1, W2 + 0.02], [rx, 3.68, W2 + 0.02], shadeHex(primary, -28), 2.5);
      const dm = (x0 + x1) / 2;
      gradPoly([[dm - 1.3, yBase + 0.12, W2 + 0.03], [dm + 1.3, yBase + 0.12, W2 + 0.03], [dm + 1.3, 3.55, W2 + 0.03], [dm - 1.3, 3.55, W2 + 0.03]], shadeHex(secondary, 15), secondary, true, '#181414', 1.6);
      poly([[x0, yBase + 0.15, W2 + 0.02], [x1, yBase + 0.15, W2 + 0.02], [x1, yBase + 0.33, W2 + 0.02], [x0, yBase + 0.33, W2 + 0.02]], accent);
    } else if (kind === 'container-flat') {
      // Intermodal double-stack containers on flat wagon
      gradPoly([[x0, yBase, W2], [x1, yBase, W2], [x1, yBase + 0.25, W2], [x0, yBase + 0.25, W2]], '#262C33', '#191D22');
      const cols = [['#1E6F72', '#B24C34'], ['#2B5884', '#C78A28']];
      for (let ci = 0; ci < 2; ci++) {
        const cx0 = x0 + 0.3 + ci * (len / 2 - 0.15), cx1 = cx0 + len / 2 - 0.5;
        const cBot = yBase + 0.26, cTop = yBase + 2.35;
        gradPoly([[cx0, cBot, W2 - 0.12], [cx1, cBot, W2 - 0.12], [cx1, cTop, W2 - 0.12], [cx0, cTop, W2 - 0.12]], cols[0][ci], shadeHex(cols[0][ci], -24), true, '#12161A', 1.2);
        gradPoly([[cx0, cBot, -W2 + 0.12], [cx0, cBot, W2 - 0.12], [cx0, cTop, W2 - 0.12], [cx0, cTop, -W2 + 0.12]], shadeHex(cols[0][ci], 18), shadeHex(cols[0][ci], -16));
        poly([[cx0, cTop, -W2 + 0.12], [cx1, cTop, -W2 + 0.12], [cx1, cTop, W2 - 0.12], [cx0, cTop, W2 - 0.12]], shadeHex(cols[0][ci], 25));
      }
    } else {
      // Main passenger coach / locomotive carbody with curved seamless roofline
      const rShoulder = yBase + bodyH - 1.48;
      const isLoco = kind === 'loco' || kind === 'twin-loco';
      const xSlope = isLoco ? x0 + 0.55 : x0;
      const yRoof = yBase + bodyH - 1.05;
      // Side panel meets front slope cleanly at [x0, yBase] .. [xSlope, rShoulder]
      gradPoly([[x0, yBase, W2], [x1, yBase, W2], [x1, rShoulder, W2], [xSlope, rShoulder, W2]], shadeHex(primary, 16), shadeHex(primary, -18), true, '#161B22', 1.4);
      // Secondary lower skirt
      gradPoly([[x0, yBase, W2 + 0.01], [x1, yBase, W2 + 0.01], [x1, yBase + 0.92, W2 + 0.01], [x0 + (isLoco ? 0.19 : 0), yBase + 0.92, W2 + 0.01]], secondary, shadeHex(secondary, -20));
      // Accent beltline
      poly([[x0 + (isLoco ? 0.19 : 0), yBase + 0.92, W2 + 0.02], [x1, yBase + 0.92, W2 + 0.02], [x1, yBase + 1.12, W2 + 0.02], [x0 + (isLoco ? 0.24 : 0), yBase + 1.12, W2 + 0.02]], accent);

      // Sloped side-roof chamfer & top roof
      gradPoly([[xSlope, rShoulder, W2], [x1, rShoulder, W2], [x1, yRoof, 0.85], [xSlope + (isLoco ? 0.1 : 0), yRoof, 0.85]], shadeHex(roof, 32), roof, false, '#222830', 1);
      gradPoly([[xSlope + (isLoco ? 0.1 : 0), yRoof, 0.85], [x1, yRoof, 0.85], [x1, yRoof, -0.85], [xSlope + (isLoco ? 0.1 : 0), yRoof, -0.85]], shadeHex(roof, 12), shadeHex(roof, -16));

      if (isLoco) {
        // Sloped aerodynamic cab front face
        gradPoly([[x0, yBase, -W2], [x0, yBase, W2], [xSlope, rShoulder, W2], [xSlope, rShoulder, -W2]], shadeHex(primary, 28), shadeHex(primary, -12), false, '#171C23', 1.5);
        poly([[xSlope, rShoulder, -W2], [xSlope, rShoulder, W2], [xSlope + 0.1, yRoof, 0.85], [xSlope + 0.1, yRoof, -0.85]], shadeHex(roof, 24), '#1C222B', 1);
        // Nose V-accent + buffer discs
        poly([[x0 + 0.14, yBase + 0.55, -W2 + 0.05], [x0 + 0.14, yBase + 0.55, W2 - 0.05], [x0 + 0.05, yBase + 0.28, 0]], accent);
        for (const bz of [-0.88, 0.88]) {
          const bp = proj(x0 - 0.1, yBase - 0.12, bz);
          if (bp) {
            ctx.fillStyle = '#383F48'; ctx.beginPath(); ctx.ellipse(bp[0], bp[1], 11, 13, 0, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = '#12151A'; ctx.lineWidth = 1.5; ctx.stroke();
          }
        }
        // Front twin cab windshields with center divider
        for (const wz of [[-1.18, -0.14], [0.14, 1.18]]) {
          gradPoly([[x0 + 0.34, yBase + 1.55, wz[0]], [x0 + 0.34, yBase + 1.55, wz[1]], [x0 + 0.51, rShoulder - 0.18, wz[1]], [x0 + 0.51, rShoulder - 0.18, wz[0]]], '#26384B', '#0E161E', true, '#8D98A4', 1.4);
        }
        // Headlights + cowcatcher pilot
        gradPoly([[x0 - 0.12, 0.42, -W2 + 0.15], [x0 - 0.12, 0.42, W2 - 0.15], [x0, yBase, W2 - 0.08], [x0, yBase, -W2 + 0.08]], '#2B3138', '#15181C');
        for (let hi = 0; hi < 3; hi++) {
          const lz = hi === 0 ? -0.95 : hi === 1 ? 0 : 0.95;
          const ly = hi === 1 ? yBase + 1.25 : yBase + 0.48;
          const hp = proj(x0 + 0.02, ly, lz);
          if (hp) {
            const g = ctx.createRadialGradient(hp[0], hp[1], 1, hp[0], hp[1], 18);
            g.addColorStop(0, '#FFFDF0'); g.addColorStop(0.35, 'rgba(255,220,120,0.85)'); g.addColorStop(1, 'rgba(255,200,80,0)');
            ctx.fillStyle = g; ctx.beginPath(); ctx.arc(hp[0], hp[1], 18, 0, Math.PI * 2); ctx.fill();
          }
        }
        // Locomotive side grilles/louvers & cab side window
        gradPoly([[x0 + 1.15, yBase + 1.45, W2 + 0.02], [x0 + 2.25, yBase + 1.45, W2 + 0.02], [x0 + 2.25, rShoulder - 0.25, W2 + 0.02], [x0 + 1.15, rShoulder - 0.25, W2 + 0.02]], '#263645', '#101820', true, '#7C8794', 1.3);
        for (let lx = x0 + 3.2; lx < x1 - 1.4; lx += 2.2) {
          gradPoly([[lx, yBase + 1.35, W2 + 0.02], [lx + 1.4, yBase + 1.35, W2 + 0.02], [lx + 1.4, rShoulder - 0.35, W2 + 0.02], [lx, rShoulder - 0.35, W2 + 0.02]], '#262C33', '#161A1E', true, '#111418', 1);
          for (let bar = 0; bar < 5; bar++) {
            const by = yBase + 1.48 + bar * 0.16;
            line3([lx + 0.08, by, W2 + 0.03], [lx + 1.32, by, W2 + 0.03], '#4B5560', 1);
          }
        }
        if (m.traction === 'electric' || m.traction === 'dual') {
          drawPantograph(x0 + 2.8, yRoof + 0.02);
          if (len > 11) drawPantograph(x1 - 2.6, yRoof + 0.02);
        }
        if (m.traction === 'diesel' || m.traction === 'dual') {
          poly([[x0 + 5.2, yRoof, -0.35], [x0 + 6.4, yRoof, -0.35], [x0 + 6.4, yRoof + 0.18, 0.35], [x0 + 5.2, yRoof + 0.18, 0.35]], '#353C45', '#1B2026', 1.2);
        }
      } else {
        // Standalone passenger coach front vestibule end + full roof gable + buffers + illuminated windows
        gradPoly([[x0, yBase, -W2], [x0, yBase, W2], [x0, rShoulder, W2], [x0, rShoulder, -W2]], shadeHex(primary, -8), shadeHex(primary, -28), false, '#181C22', 1.4);
        poly([[x0, rShoulder, -W2], [x0, rShoulder, W2], [x0, yRoof, 0.85], [x0, yRoof, -0.85]], shadeHex(roof, 10), '#1D232A', 1.2);
        poly([[x0 - 0.04, yBase + 0.25, -0.52], [x0 - 0.04, yBase + 0.25, 0.52], [x0 - 0.04, rShoulder - 0.18, 0.52], [x0 - 0.04, rShoulder - 0.18, -0.52]], '#262B31', '#14171A', 1.4);
        for (const bz of [-0.88, 0.88]) {
          const bp = proj(x0 - 0.12, yBase - 0.05, bz);
          if (bp) {
            ctx.fillStyle = '#383F48'; ctx.beginPath(); ctx.ellipse(bp[0], bp[1], 10, 12, 0, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = '#12151A'; ctx.lineWidth = 1.4; ctx.stroke();
          }
        }
        // Dark window band & warm lit cabin windows
        poly([[x0 + 0.95, yBase + 1.32, W2 + 0.01], [x1 - 0.95, yBase + 1.32, W2 + 0.01], [x1 - 0.95, rShoulder - 0.25, W2 + 0.01], [x0 + 0.95, rShoulder - 0.25, W2 + 0.01]], '#18212C');
        for (let wx = x0 + 1.2; wx < x1 - 1.6; wx += 1.25) {
          gradPoly([[wx, yBase + 1.40, W2 + 0.02], [wx + 0.92, yBase + 1.40, W2 + 0.02], [wx + 0.92, rShoulder - 0.33, W2 + 0.02], [wx, rShoulder - 0.33, W2 + 0.02]], '#D7B984', '#394D63', true, '#0E151D', 1);
        }
      }
    }
  }

  // Compose vehicle + attached consists faithfully per model specification!
  if (m.attached === 'hopper-consist') {
    drawVehicle({ x0: 27.2, x1: 38.5, kind: 'hopper-wagon', primary: '#2F363F', secondary: '#1D2228', accent: '#E59B2C', roof: '#1C2026' });
    drawVehicle({ x0: 15.2, x1: 26.5, kind: 'hopper-wagon', primary: '#3A424D', secondary: '#21272E', accent: '#E59B2C', roof: '#1C2026' });
    drawVehicle({ x0: 1.0, x1: 14.5, bodyH: 4.1, kind: 'loco' });
  } else if (m.attached === 'container-consist') {
    drawVehicle({ x0: 28.0, x1: 40.5, kind: 'container-flat' });
    drawVehicle({ x0: 15.0, x1: 27.4, kind: 'container-flat' });
    drawVehicle({ x0: 0.9, x1: 14.4, bodyH: 4.15, kind: 'loco' });
  } else if (m.attached === 'mixed-consist') {
    drawVehicle({ x0: 27.5, x1: 39.5, bodyH: 4.05, kind: 'box-wagon', primary: '#EAE2CE', secondary: '#1E7586', accent: '#F2C44C', roof: '#2E3D47' });
    drawVehicle({ x0: 14.8, x1: 26.8, bodyH: 4.05, kind: 'coach', primary: '#EAE2CE', secondary: '#1E7586', accent: '#F2C44C', roof: '#2E3D47' });
    drawVehicle({ x0: 0.9, x1: 14.2, bodyH: 4.12, kind: 'loco' });
  } else if (m.kind === 'twin-loco') {
    drawVehicle({ x0: 11.4, x1: 21.8, bodyH: 4.15, kind: 'twin-loco' });
    drawVehicle({ x0: 0.8, x1: 11.2, bodyH: 4.15, kind: 'loco' });
  } else {
    // Standalone single locomotive or single unpowered coach/wagon
    drawVehicle({ x0: 1.4, x1: 15.2, bodyH: 4.12, kind: m.kind });
  }

  // Subtle foreground rim vignette framing (dark edges, zero text)
  const vig = ctx.createRadialGradient(W * 0.48, H * 0.5, W * 0.25, W * 0.5, H * 0.5, W * 0.72);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(6,10,16,0.45)');
  ctx.fillStyle = vig; ctx.fillRect(0, 0, W, H);
};
</script></body></html>`;

await mkdir(OUT_DIR, { recursive: true });
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  await page.setContent(HTML);
  for (const m of MODELS) {
    await page.evaluate((model) => window.renderTrain(model), m);
    const outPath = resolve(OUT_DIR, `proc_${m.id}.png`);
    await page.locator('#c').screenshot({ path: outPath });
    console.log('Rendered', m.id, m.name, '->', outPath);
  }
} finally {
  await browser.close();
}
