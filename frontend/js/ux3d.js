/**
 * SecureVault — ux3d.js
 * Studio-Grade Interactive 3D Physics & UX Controller:
 * - 60fps requestAnimationFrame lerped 3D tilt & directional rim-light angle
 * - Smooth specular sheen tracking (--gx, --gy, --angle)
 * - Staggered 3D depth cascade for dynamically rendered messages, images & audit rows
 * - Reactive 3D Scene3D pulse triggers on cryptographic & navigation actions
 */

'use strict';

const UX3D = (() => {
  const MAX_TILT_CARD = 3.2;     // disciplined executive 3D tilt (deg)
  const MAX_TILT_GALLERY = 6.0;
  const LERP = 0.14;

  const activeStates = new Map();
  let rafRunning = false;

  function isInteractive3DEnabled() {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
    if (window.matchMedia('(pointer: coarse)').matches) return false;
    return true;
  }

  function stepPhysics() {
    let needsMore = false;

    activeStates.forEach((s, el) => {
      s.rx += (s.trx - s.rx) * LERP;
      s.ry += (s.try - s.ry) * LERP;
      s.tz += (s.ttz - s.tz) * LERP;
      s.gx += (s.tgx - s.gx) * LERP;
      s.gy += (s.tgy - s.gy) * LERP;

      el.style.setProperty('--rx', `${s.rx.toFixed(2)}deg`);
      el.style.setProperty('--ry', `${s.ry.toFixed(2)}deg`);
      el.style.setProperty('--tz', `${s.tz.toFixed(2)}px`);
      el.style.setProperty('--gx', `${s.gx.toFixed(1)}%`);
      el.style.setProperty('--gy', `${s.gy.toFixed(1)}%`);
      el.style.setProperty('--angle', `${s.angle.toFixed(1)}deg`);

      const settled =
        Math.abs(s.trx - s.rx) < 0.02 &&
        Math.abs(s.try - s.ry) < 0.02 &&
        Math.abs(s.ttz - s.tz) < 0.05;

      if (!settled || s.hovered) {
        needsMore = true;
      } else {
        activeStates.delete(el);
      }
    });

    if (needsMore) {
      requestAnimationFrame(stepPhysics);
    } else {
      rafRunning = false;
    }
  }

  function ensureLoop() {
    if (!rafRunning) {
      rafRunning = true;
      requestAnimationFrame(stepPhysics);
    }
  }

  function getState(el) {
    if (!activeStates.has(el)) {
      activeStates.set(el, {
        rx: 0, ry: 0, tz: 0, gx: 50, gy: 50, angle: 135,
        trx: 0, try: 0, ttz: 0, tgx: 50, tgy: 50,
        hovered: false,
      });
    }
    return activeStates.get(el);
  }

  function bindTiltElement(el, maxTilt) {
    if (!el || el.dataset.tiltBound === '1') return;
    el.dataset.tiltBound = '1';

    el.addEventListener('pointermove', (e) => {
      const tag = document.activeElement && document.activeElement.tagName;
      const isEditing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      const factor = isEditing ? 0.3 : 1;

      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) return;

      const px = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const py = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));

      const s = getState(el);
      s.hovered = true;
      s.trx = (0.5 - py) * maxTilt * 2 * factor;
      s.try = (px - 0.5) * maxTilt * 2 * factor;
      s.ttz = isEditing ? 3 : 10;
      s.tgx = px * 100;
      s.tgy = py * 100;
      s.angle = Math.atan2(py - 0.5, px - 0.5) * (180 / Math.PI) + 90;

      el.style.setProperty('--sheen-op', '1');
      ensureLoop();
    }, { passive: true });

    el.addEventListener('pointerleave', () => {
      const s = getState(el);
      s.hovered = false;
      s.trx = 0;
      s.try = 0;
      s.ttz = 0;
      s.tgx = 50;
      s.tgy = 50;
      el.style.setProperty('--sheen-op', '0');
      ensureLoop();
    }, { passive: true });
  }

  function bindStaticCards() {
    if (!isInteractive3DEnabled()) return;
    document.querySelectorAll('.card, .auth-card').forEach(el => {
      bindTiltElement(el, MAX_TILT_CARD);
    });
  }

  function observeDynamicItems() {
    const applyStagger = (container, selector, bindTilt) => {
      if (!container) return;
      const obs = new MutationObserver(() => {
        const items = container.querySelectorAll(selector);
        items.forEach((item, idx) => {
          item.style.animationDelay = `${Math.min(idx * 40, 320)}ms`;
          if (bindTilt && isInteractive3DEnabled()) {
            bindTiltElement(item, MAX_TILT_GALLERY);
          }
        });
      });
      obs.observe(container, { childList: true });
    };

    applyStagger(document.getElementById('inbox-list'), '.msg-item', false);
    applyStagger(document.getElementById('img-gallery'), '.gallery-item', true);
    applyStagger(document.getElementById('audit-log'), '.audit-row', false);
  }

  function bindScenePulses() {
    const pulseButtons = [
      'send-msg-btn',
      'upload-img-btn',
      'do-decrypt-msg',
      'do-decrypt-img',
      'login-btn',
      'register-btn',
    ];

    pulseButtons.forEach(id => {
      const btn = document.getElementById(id);
      if (btn) {
        btn.addEventListener('click', () => {
          if (typeof Scene3D !== 'undefined') Scene3D.pulse(0.95);
        });
      }
    });

    document.querySelectorAll('.nav-btn[data-tab], .mobile-nav-btn[data-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (!btn.disabled && typeof Scene3D !== 'undefined') {
          Scene3D.pulse(0.5);
        }
      });
    });
  }

  function init() {
    bindStaticCards();
    observeDynamicItems();
    bindScenePulses();
  }

  return { init };
})();

