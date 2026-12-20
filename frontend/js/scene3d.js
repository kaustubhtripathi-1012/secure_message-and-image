/**
 * SecureVault — scene3d.js
 * Studio-grade 3D perspective engine on #bg-canvas:
 * - Tilted 3D perspective horizon grid with depth fog
 * - Dual counter-rotating 3D geodesic vault core (icosahedron + inner octahedron)
 * - Orbital 3D rings with traveling encrypted signal nodes
 * - Volumetric 3D starfield with depth-of-field & smooth pointer parallax
 */

'use strict';

const Scene3D = (() => {
  let canvas, ctx;
  let W = 0, H = 0, dpr = 1;
  let rafId = null;
  let running = false;

  const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
  let pulseEnergy = 0;
  let time = 0;

  const NODE_COUNT = 75;
  const FOV = 560;
  const DEPTH = 950;
  let nodes = [];

  // Outer Icosahedron
  const PHI = (1 + Math.sqrt(5)) / 2;
  const ICO_VERTS = [
    [-1,  PHI, 0], [ 1,  PHI, 0], [-1, -PHI, 0], [ 1, -PHI, 0],
    [ 0, -1,  PHI], [ 0,  1,  PHI], [ 0, -1, -PHI], [ 0,  1, -PHI],
    [ PHI, 0, -1], [ PHI, 0,  1], [-PHI, 0, -1], [-PHI, 0,  1],
  ].map(([x, y, z]) => {
    const len = Math.hypot(x, y, z);
    return { x: x / len, y: y / len, z: z / len };
  });

  const ICO_EDGES = [
    [0,11],[0,5],[0,1],[0,7],[0,10],
    [1,5],[5,11],[11,10],[10,7],[7,1],
    [3,9],[3,4],[3,2],[3,6],[3,8],
    [4,9],[2,4],[6,2],[8,6],[9,8],
    [5,9],[9,1],[1,8],[8,7],[7,6],
    [6,10],[10,2],[2,11],[11,4],[4,5],
  ];

  // Inner Octahedron
  const OCT_VERTS = [
    { x: 1, y: 0, z: 0 }, { x: -1, y: 0, z: 0 },
    { x: 0, y: 1, z: 0 }, { x: 0, y: -1, z: 0 },
    { x: 0, y: 0, z: 1 }, { x: 0, y: 0, z: -1 },
  ];
  const OCT_EDGES = [
    [0,2],[0,3],[0,4],[0,5],
    [1,2],[1,3],[1,4],[1,5],
    [2,4],[4,3],[3,5],[5,2],
  ];

  const RING_POINTS = 64;
  const COLORS = [
    { r: 59, g: 130, b: 246 },
    { r: 96, g: 165, b: 250 },
    { r: 16, g: 185, b: 129 },
    { r: 148, g: 163, b: 184 },
  ];

  function resize() {
    if (!canvas) return;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = Math.floor(W * dpr);
    canvas.height = Math.floor(H * dpr);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function createNode() {
    const c = COLORS[Math.floor(Math.random() * COLORS.length)];
    return {
      x: (Math.random() - 0.5) * 1500,
      y: (Math.random() - 0.5) * 950,
      z: Math.random() * DEPTH,
      vz: -(0.28 + Math.random() * 0.65),
      size: 1.0 + Math.random() * 1.8,
      color: c,
      phase: Math.random() * Math.PI * 2,
    };
  }

  function rotateVec(v, rx, ry, rz) {
    const cy = Math.cos(rx), sy = Math.sin(rx);
    const y1 = v.y * cy - v.z * sy;
    const z1 = v.y * sy + v.z * cy;
    const x1 = v.x;

    const cx = Math.cos(ry), sx = Math.sin(ry);
    const x2 = x1 * cx + z1 * sx;
    const z2 = -x1 * sx + z1 * cx;

    const cz = Math.cos(rz), sz = Math.sin(rz);
    const x3 = x2 * cz - y1 * sz;
    const y3 = x2 * sz + y1 * cz;
    return { x: x3, y: y3, z: z2 };
  }

  function project(x, y, z, cx, cy) {
    const scale = FOV / (FOV + z);
    return { x: cx + x * scale, y: cy + y * scale, scale, z };
  }

  function drawHorizonGrid(cx, cy) {
    const gridY = H * 0.34;
    const cols = 14;
    const rows = 10;
    const spacingX = 135;
    const spacingZ = 90;
    const scrollZ = (time * 32) % spacingZ;

    ctx.lineWidth = 0.75;

    // Longitudinal depth lines
    for (let i = -cols / 2; i <= cols / 2; i++) {
      const gx = i * spacingX + pointer.x * -35;
      const pNear = project(gx, gridY, 40, cx, cy);
      const pFar = project(gx, gridY, rows * spacingZ, cx, cy);
      const grad = ctx.createLinearGradient(pNear.x, pNear.y, pFar.x, pFar.y);
      grad.addColorStop(0, 'rgba(59, 130, 246, 0.14)');
      grad.addColorStop(1, 'rgba(59, 130, 246, 0)');
      ctx.strokeStyle = grad;
      ctx.beginPath();
      ctx.moveTo(pNear.x, pNear.y);
      ctx.lineTo(pFar.x, pFar.y);
      ctx.stroke();
    }

    // Latitudinal horizon lines
    for (let r = 0; r < rows; r++) {
      const gz = r * spacingZ + (spacingZ - scrollZ) + 40;
      const alpha = Math.max(0, (1 - gz / (rows * spacingZ)) * 0.12);
      const pLeft = project((-cols / 2) * spacingX + pointer.x * -35, gridY, gz, cx, cy);
      const pRight = project((cols / 2) * spacingX + pointer.x * -35, gridY, gz, cx, cy);
      ctx.strokeStyle = `rgba(96, 165, 250, ${alpha})`;
      ctx.beginPath();
      ctx.moveTo(pLeft.x, pLeft.y);
      ctx.lineTo(pRight.x, pRight.y);
      ctx.stroke();
    }
  }

  function drawCore(cx, cy) {
    const baseRadius = Math.min(W, H) * 0.21;
    const radius = baseRadius * (1 + pulseEnergy * 0.12);
    const rx = time * 0.16 + pointer.y * 0.35;
    const ry = time * 0.24 + pointer.x * 0.45;
    const rz = time * 0.08;

    // Ambient volumetric glow
    const aura = ctx.createRadialGradient(cx, cy, radius * 0.08, cx, cy, radius * 2.1);
    aura.addColorStop(0, `rgba(37, 99, 235, ${0.13 + pulseEnergy * 0.16})`);
    aura.addColorStop(0.45, `rgba(16, 185, 129, ${0.04 + pulseEnergy * 0.07})`);
    aura.addColorStop(1, 'rgba(11, 18, 32, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 2.1, 0, Math.PI * 2);
    ctx.fill();

    // Outer icosahedron
    const projIco = ICO_VERTS.map(v => {
      const rv = rotateVec(v, rx, ry, rz);
      return project(rv.x * radius, rv.y * radius, rv.z * radius + 260, cx, cy);
    });

    ctx.lineCap = 'round';
    for (const [i, j] of ICO_EDGES) {
      const a = projIco[i];
      const b = projIco[j];
      const avgZ = (a.z + b.z) * 0.5;
      const depthAlpha = Math.max(0.05, Math.min(0.36, 1 - avgZ / 620));
      ctx.strokeStyle = `rgba(96, 165, 250, ${depthAlpha + pulseEnergy * 0.2})`;
      ctx.lineWidth = 0.7 + (a.scale + b.scale) * 0.3;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }

    for (const p of projIco) {
      const alpha = Math.max(0.12, Math.min(0.75, 1 - p.z / 580));
      ctx.fillStyle = `rgba(147, 197, 253, ${alpha})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 1.5 * p.scale + pulseEnergy * 1.1, 0, Math.PI * 2);
      ctx.fill();
    }

    // Inner counter-rotating octahedron core
    const innerR = radius * 0.52;
    const projOct = OCT_VERTS.map(v => {
      const rv = rotateVec(v, -rx * 1.4, -ry * 1.3, rz * 1.8);
      return project(rv.x * innerR, rv.y * innerR, rv.z * innerR + 260, cx, cy);
    });

    for (const [i, j] of OCT_EDGES) {
      const a = projOct[i];
      const b = projOct[j];
      ctx.strokeStyle = `rgba(52, 211, 153, ${0.22 + pulseEnergy * 0.35})`;
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }

    // Orbital 3D rings with traveling beacon
    drawOrbitalRing(cx, cy, radius * 1.36, rx * 0.6 + 0.95, -ry * 0.9, rz, 'rgba(59, 130, 246, 0.2)', time * 1.1);
    drawOrbitalRing(cx, cy, radius * 1.62, -rx * 0.45 - 0.72, ry * 0.75, -rz * 1.2, 'rgba(16, 185, 129, 0.14)', -time * 0.85);
  }

  function drawOrbitalRing(cx, cy, r, rx, ry, rz, strokeColor, beaconAngle) {
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 0.95;
    ctx.beginPath();
    for (let i = 0; i <= RING_POINTS; i++) {
      const theta = (i / RING_POINTS) * Math.PI * 2;
      const rv = rotateVec({ x: Math.cos(theta), y: Math.sin(theta), z: 0 }, rx, ry, rz);
      const p = project(rv.x * r, rv.y * r, rv.z * r + 260, cx, cy);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();

    // Traveling encrypted signal beacon on ring
    const bv = rotateVec({ x: Math.cos(beaconAngle), y: Math.sin(beaconAngle), z: 0 }, rx, ry, rz);
    const bp = project(bv.x * r, bv.y * r, bv.z * r + 260, cx, cy);
    ctx.fillStyle = 'rgba(147, 197, 253, 0.85)';
    ctx.beginPath();
    ctx.arc(bp.x, bp.y, 2.2 * bp.scale, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawNodes(cx, cy) {
    const projected = [];

    for (const n of nodes) {
      n.z += n.vz * (1 + pulseEnergy * 3.2);
      if (n.z <= 1) {
        n.z = DEPTH;
        n.x = (Math.random() - 0.5) * 1500;
        n.y = (Math.random() - 0.5) * 950;
      }

      const px = n.x + pointer.x * 95 * (1 - n.z / DEPTH);
      const py = n.y + pointer.y * 70 * (1 - n.z / DEPTH);
      const p = project(px, py, n.z, cx, cy);
      const alpha = Math.max(0, Math.min(0.75, (1 - n.z / DEPTH) * 0.68));
      projected.push({ p, n, alpha });
    }

    for (let i = 0; i < projected.length; i++) {
      const A = projected[i];
      if (A.p.x < -40 || A.p.x > W + 40 || A.p.y < -40 || A.p.y > H + 40) continue;

      for (let j = i + 1; j < projected.length; j++) {
        const B = projected[j];
        if (Math.abs(A.n.z - B.n.z) > 150) continue;
        const dist = Math.hypot(A.p.x - B.p.x, A.p.y - B.p.y);
        if (dist < 110) {
          const lineAlpha = (1 - dist / 110) * Math.min(A.alpha, B.alpha) * 0.22;
          ctx.strokeStyle = `rgba(${A.n.color.r}, ${A.n.color.g}, ${A.n.color.b}, ${lineAlpha})`;
          ctx.lineWidth = 0.65;
          ctx.beginPath();
          ctx.moveTo(A.p.x, A.p.y);
          ctx.lineTo(B.p.x, B.p.y);
          ctx.stroke();
        }
      }
    }

    for (const { p, n, alpha } of projected) {
      if (p.x < -20 || p.x > W + 20 || p.y < -20 || p.y > H + 20) continue;
      const r = Math.max(0.55, n.size * p.scale);
      const twinkle = 0.82 + 0.18 * Math.sin(time * 2.2 + n.phase);
      ctx.fillStyle = `rgba(${n.color.r}, ${n.color.g}, ${n.color.b}, ${alpha * twinkle})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function frame() {
    if (!running) return;
    time += 0.013;
    pointer.x += (pointer.tx - pointer.x) * 0.045;
    pointer.y += (pointer.ty - pointer.y) * 0.045;
    pulseEnergy *= 0.935;

    ctx.clearRect(0, 0, W, H);

    const cx = W * 0.5 + pointer.x * -24;
    const cy = H * 0.5 + pointer.y * -18;

    drawHorizonGrid(cx, cy);
    drawCore(cx, cy);
    drawNodes(cx, cy);

    rafId = requestAnimationFrame(frame);
  }

  function pulse(strength = 0.85) {
    pulseEnergy = Math.min(1.15, Math.max(pulseEnergy, strength));
  }

  function init() {
    canvas = document.getElementById('bg-canvas');
    if (!canvas) return;
    ctx = canvas.getContext('2d');
    if (!ctx) return;

    resize();
    nodes = Array.from({ length: NODE_COUNT }, createNode);

    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', (e) => {
      pointer.tx = (e.clientX / Math.max(1, W) - 0.5) * 2;
      pointer.ty = (e.clientY / Math.max(1, H) - 0.5) * 2;
    }, { passive: true });

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    running = true;
    if (reducedMotion) {
      frame();
      running = false;
    } else {
      frame();
    }
  }

  return { init, pulse };
})();
