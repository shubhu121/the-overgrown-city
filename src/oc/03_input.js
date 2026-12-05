// ============================================================================
// INPUT — keyboard, gamepad and test injection, sampled once per fixed step
// ============================================================================
const KEYMAP = {
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  KeyW: 'up', KeyS: 'down', ArrowUp: 'up', ArrowDown: 'down',
  Space: 'jump', KeyJ: 'strike', KeyK: 'grapple', KeyM: 'map', Tab: 'map',
  KeyN: 'mute', KeyP: 'pause', Escape: 'pause', Enter: 'start', KeyH: 'help',
};
const KEYMAP_EXTRA = { KeyW: 'jump' };           // W jumps as well as aiming up
const input = {
  left: false, right: false, up: false, down: false, jump: false, strike: false, grapple: false,
  map: false, mute: false, pause: false,
  pl: false, pr: false, pu: false, pd: false, pj: false, ps: false, pg: false, pm: false, pmute: false, ppause: false,
  anyKey: false, held: {}, inj: null, padPrev: {},
};
function inputInit() {
  const gesture = () => { if (typeof AudioSys !== 'undefined') { AudioSys.start(); AudioSys.resume(); } };
  window.addEventListener('keydown', e => {
    if (e.code === 'Tab' || e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    if (e.repeat) return;
    gesture();
    const k = KEYMAP[e.code];
    if (k) input.held[k] = true;
    const k2 = KEYMAP_EXTRA[e.code];
    if (k2) input.held[k2] = true;
    input.anyKey = true;
  });
  window.addEventListener('keyup', e => {
    const k = KEYMAP[e.code]; if (k) input.held[k] = false;
    const k2 = KEYMAP_EXTRA[e.code]; if (k2) input.held[k2] = false;
  });
  window.addEventListener('blur', () => { input.held = {}; });
  window.addEventListener('pointerdown', () => { gesture(); input.anyKey = true; });
}
function readPad() {
  const pads = (typeof navigator !== 'undefined' && navigator.getGamepads) ? navigator.getGamepads() : [];
  for (let i = 0; i < pads.length; i++) {
    const p = pads[i];
    if (!p || !p.connected) continue;
    const b = k => !!(p.buttons[k] && p.buttons[k].pressed);
    const ax = p.axes[0] || 0, ay = p.axes[1] || 0;
    return {
      left: ax < -0.35 || b(14), right: ax > 0.35 || b(15), up: ay < -0.5 || b(12), down: ay > 0.5 || b(13),
      jump: b(0), strike: b(2), grapple: b(1) || b(5) || b(7), map: b(9), mute: b(3), pause: b(8),
    };
  }
  return null;
}
function pollInput() {
  const prev = { left: input.left, right: input.right, up: input.up, down: input.down, jump: input.jump, strike: input.strike, grapple: input.grapple, map: input.map, mute: input.mute, pause: input.pause };
  const pad = readPad();
  if (input.inj) {
    const s = input.inj;
    for (const k of ['left', 'right', 'up', 'down', 'jump', 'strike', 'grapple', 'map', 'mute', 'pause']) input[k] = s.has(k);
  } else {
    const h = input.held;
    for (const k of ['left', 'right', 'up', 'down', 'jump', 'strike', 'grapple', 'map', 'mute', 'pause']) input[k] = !!h[k] || !!(pad && pad[k]);
    if (pad) for (const k in pad) if (pad[k] && !input.padPrev[k]) input.anyKey = true;   // a pad button also starts the game
    input.padPrev = pad || {};
  }
  input.pl = input.left && !prev.left; input.pr = input.right && !prev.right;
  input.pu = input.up && !prev.up; input.pd = input.down && !prev.down;
  input.pj = input.jump && !prev.jump; input.ps = input.strike && !prev.strike;
  input.pg = input.grapple && !prev.grapple; input.pm = input.map && !prev.map;
  input.pmute = input.mute && !prev.mute; input.ppause = input.pause && !prev.pause;
}
function injectInput(keys) {
  if (keys === null || keys === undefined) { input.inj = null; return; }
  const s = new Set();
  for (const k of keys) { s.add(KEYMAP[k] || k); if (KEYMAP_EXTRA[k]) s.add(KEYMAP_EXTRA[k]); }
  input.inj = s;
}
