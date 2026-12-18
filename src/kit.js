// RoomKit: one WebXR session for a three.js game where several headsets share one real room.
//
// - Passthrough (immersive-ar) when the headset has it, else a plain VR room with a floor grid.
// - The court: a THREE.Group every headset agrees on. Players mark the same two tape marks on the real
//   floor (tape 1, then tape 2), and the court's origin is halfway between them with +x from tape 1 to
//   tape 2, so co-located headsets line up. Quick setup instead puts the court in front of you.
// - Room fit: a game that says how much floor it needs is scaled down to the wearer's boundary.
// - Hands (hand tracking or controllers): palm position and velocity in court coordinates, a release
//   velocity for throws, pinch/grip grabbing, haptics.
// - A panel: any canvas you draw (menus, scores), floated in front of you and pointed at with rays.
//   Drawn as a WebXR quad layer when the browser has layers, so its text is sharp.
// - Stick walking and snap turns for games you walk around in, in a room too small for them.
// - A per-frame cost meter (draw calls, triangles, live textures) for budgets and leak checks.
import * as THREE from 'three';
import { Vignette } from './vignette.js';
import { CourtAnchor, RoomPlanes } from './room.js';
import { HandSystem } from './handsys.js';
import { Podium } from './podium.js';
import { SpatialAudio } from './spatial.js';

const PANEL_H = 0.62;   // panel height in metres
const PANEL_DIST = 0.75;   // how far ahead of your eyes it floats
const DOCK_SLACK = 0.7;   // radians a docked panel may fall behind your turning before it moves again (see placePanel)

/** A w x h arc of a cylinder of radius r, facing +z, its middle at the origin and its axis r ahead on +z. */
function arcGeometry(w, h, r, segs = 32) {
  const half = w / r / 2, pos = [], uv = [], idx = [];
  for (let i = 0; i <= segs; i++) {
    const a = -half + (2 * half * i) / segs, x = r * Math.sin(a), z = r * (1 - Math.cos(a));
    pos.push(x, -h / 2, z, x, h / 2, z); uv.push(i / segs, 0, i / segs, 1);
    if (i) { const k = 2 * i; idx.push(k - 2, k, k - 1, k - 1, k, k + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** How far (as a share of the panel's height, about 4 cm) a pinch must travel to scroll instead of press. */
const DRAG_SLOP = 0.065;

/** The most a floor fix moves the floor (metres): further than this, the touch wasn't on the floor. */
export const FLOOR_FIX_MAX = 0.75;

export class RoomKit {
  /**
   * @param {object} [o]
   * @param {HTMLCanvasElement} [o.panelCanvas] what the floating panel shows (redraw it, then call panelChanged())
   * @param {(u:number, v:number) => void} [o.onPanelClick] a pinch or trigger while pointing at the panel (uv 0..1, v up)
   * @param {(u:number|null, v?:number) => void} [o.onPanelHover] pointer over the panel (null: off it)
   * @param {(dy:number) => void} [o.onPanelScroll] thumbstick up/down while pointing at the panel
   * @param {'auto'|number} [o.fitMode] room fit: 'auto' (from the boundary) or a fixed scale 0.25..1
   * @param {boolean} [o.layers] use a WebXR quad layer for the panel when possible (default true)
   * @param {boolean|number} [o.panelCurve] curve the panel round your head (true, or a radius in metres);
   *   drawn as a WebXR cylinder layer when the headset has them
   * @param {boolean} [o.anchors] remember the floor tapes between sessions with a persistent anchor (default true)
   * @param {boolean} [o.planes] detect the room's planes, for setTableTop() (Quest asks the player first; default false)
   * @param {string} [o.storageKey] localStorage prefix for remembered settings (default 'roomxr')
   * @param {boolean|number} [o.comfort] darken the view's edges during stick walking and snap turns
   * @param {boolean|string} [o.models] show the real controller and hand models (true: from /xrprofiles, or a
   *   path): serve @webxr-input-profiles/assets' dist/profiles there (generic-hand included)
   * @param {boolean} [o.handsForControllers] draw a hand where each controller is (open at rest, a fist on squeeze,
   *   pointing with the trigger finger up) instead of the controller model; false keeps the controller models
   *   (default true; needs `models`, which serves the hand mesh)
   * @param {string} [o.idleHand] a controller hand's shape with nothing pressed or touched: 'relaxed' (default) or 'open'
   * @param {number} [o.panelDockDist] how far off a docked panel floats (metres, default 1; see panelDock)
   * @param {number} [o.panelDockDrop] how far below eye height a docked panel sits (metres, default 0.22)
   * @param {boolean} [o.hideTagsBehindPanel] hide name tags (sprites drawn over everything) while the panel, or a HeadTag / HudCard, is between
   *   them and the eye (default true; see hideTagsBehindPanel())
   */
  constructor(o = {}) {
    this.o = { layers: true, storageKey: 'roomxr', comfort: true, anchors: true, planes: false, ...o };
    this.align = { mode: null, step: 0, m1: null };
    this.listeners = new Set();
    this.hands = [0, 1].map(() => ({ pos: new THREE.Vector3(), prev: new THREE.Vector3(), vel: new THREE.Vector3(), ok: false, src: null, first: true, hist: [] }));
    this.panelOpen = true;
    // panelDock (radians, + to the left; 0 straight ahead): the panel floats off to that side, a little further and lower, so a
    // results podium or a game's own board can have the middle of the view. panelScale (default 1) shrinks or grows the card.
    // Both can change any frame; the panel eases to them. o.panelDockDist (default 1 m) and o.panelDockDrop (0.22 m) tune the dock.
    this.panelDock = 0; this.panelScale = 1;
    this.fit = null;
    globalThis.__roomkit = this;   // for roomxr/testing's emulated headset and drivers
    this.fitMode = o.fitMode ?? this.load('fit') ?? 'auto';
    this.fitScale = 1;
    this.alignNote = '';
    /** Set by a game: how far ahead (court metres) quick setup puts the court's origin. */
    this.quickDepth = undefined;
    /** Set by a game that grabs: bare-hand grabs no longer toggle the panel. */
    this.grabMode = false;
    /** Set by a game you walk around in: sticks slide and snap-turn you (quick setup only). */
    this.walk = false;
    this.walkSpeed = 1.4;
    this.snapTurn = Math.PI / 6;
    /** Draw a hand on each controller instead of the controller's own model (needs start's `models`). May be changed any time. */
    this.handsForControllers = o.handsForControllers ?? true;
    /** Hands: the frame things attach to, the hand drawn on a controller, kit.hold() / kit.release(). */
    this.handsys = new HandSystem(this);
  }

  /** The localStorage key for a remembered setting ('fit', 'comfort', 'seat', 'hz', 'realtable', 'anchor'):
   *  `${storageKey}:${k}`. Override to keep keys an app already uses. */
  key(k) { return `${this.o.storageKey}:${k}`; }
  load(k) { try { return localStorage.getItem(this.key(k)); } catch { return null; } }
  save(k, v) { try { if (v == null) localStorage.removeItem(this.key(k)); else localStorage.setItem(this.key(k), String(v)); } catch {} }

  /** 'ar' (passthrough), 'vr', or null when this browser has no immersive WebXR. */
  static async supported() {
    if (!navigator.xr) return null;
    if (await navigator.xr.isSessionSupported('immersive-ar').catch(() => false)) return 'ar';
    if (await navigator.xr.isSessionSupported('immersive-vr').catch(() => false)) return 'vr';
    return null;
  }

  /**
   * Enter VR. Call from a user gesture (a button click).
   * @param {object} [o]
   * @param {'ar'|'vr'} [o.mode] force a mode (default: passthrough when available)
   * @param {{head?:number[], look?:number[], eye?:number[]}} [o.peek] no headset: draw the scene into the page from a
   *   still head (head [x,y,z] metres, look [yaw, pitch] degrees; eye [back, up] metres draws from behind it). For screenshots and tests.
   * @param {number} [o.frameRate] ask the headset for this refresh rate (e.g. 72, 90, 120) when it allows (default: as remembered)
   * @param {number} [o.foveation] fixed foveation 0..1 (three's default is 1: most savings at the edges)
   * @param {number} [o.seated] start seated, lifted by this many metres (default: as setSeated() remembered)
   */
  async start(o = {}) {
    const peek = o.peek || null;
    this.peeking = !!peek;
    const kind = o.mode ?? (peek ? 'vr' : await RoomKit.supported());
    if (!kind) throw new Error('This browser has no immersive WebXR');
    this.ar = kind === 'ar';
    const session = peek ? this.peekSession() : await navigator.xr.requestSession(this.ar ? 'immersive-ar' : 'immersive-vr', {
      requiredFeatures: ['local-floor'],
      optionalFeatures: ['hand-tracking', 'bounded-floor', ...(this.o.layers ? ['layers'] : []), ...(this.o.anchors ? ['anchors'] : []), ...(this.o.planes ? ['plane-detection'] : [])],
    });
    const renderer = this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(1);
    const scene = this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(70, 1, 0.03, 100);
    if (peek) {
      const [hx, hy, hz] = peek.head ?? [0, 1.6, 0], [yaw, pitch] = peek.look ?? [0, -22], [back, up] = peek.eye ?? [0, 0];
      const head = this.peekHead = new THREE.PerspectiveCamera(80, innerWidth / innerHeight, 0.03, 100);   // where the game thinks your head is
      head.position.set(hx, hy, hz);
      head.rotation.set(pitch * Math.PI / 180, yaw * Math.PI / 180, 0, 'YXZ');
      head.updateMatrixWorld(true);
      renderer.xr.getCamera = () => head;
      // The picture: from the head, or (eye: [back, up]) a step behind and above it, looking the same way.
      const cam = this.camera;
      Object.assign(cam, { fov: 80, aspect: innerWidth / innerHeight });
      cam.position.copy(head.position).add(new THREE.Vector3(0, up, back).applyEuler(new THREE.Euler(0, head.rotation.y, 0)));
      cam.quaternion.copy(head.quaternion);
      cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
      renderer.setSize(innerWidth, innerHeight);
      Object.assign(renderer.domElement.style, { position: 'fixed', inset: '0', zIndex: '50' });
      addEventListener('resize', () => { cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });
    } else {
      renderer.xr.enabled = true;
      renderer.xr.setReferenceSpaceType('local-floor');
      if (o.foveation != null) renderer.xr.setFoveation(o.foveation);
      renderer.domElement.style.display = 'none';
    }
    document.body.append(renderer.domElement);
    if (!peek) await renderer.xr.setSession(session);
    this.session = session;
    // Recentering (holding the Meta button) moves the whole world: read the boundary again and, with quick setup,
    // put the court in front of the wearer again.
    if (!peek) renderer.xr.getReferenceSpace()?.addEventListener?.('reset', () => this.recentered());
    // Refresh rate and seated lift: as asked, else as remembered on this headset.
    const hz = o.frameRate ?? Number(this.load('hz'));
    if (!peek && hz) this.setFrameRate(hz);
    const seat = o.seated ?? Number(this.load('seat'));
    if (!peek && seat > 0) this.seatWant = seat;
    const floorFix = o.floorFix ?? Number(this.load('floorfix'));
    if (!peek && floorFix) this.floorFix = floorFix;
    if (!peek) this.syncSeat();

    scene.add(new THREE.HemisphereLight(0xffffff, 0x666677, 2.4));
    const sun = new THREE.DirectionalLight(0xffffff, 1.2); sun.position.set(2, 5, 1); scene.add(sun);
    if (!this.ar) {
      scene.background = this.bgDefault = new THREE.Color(0x1e2638);
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x3a4258 }));
      floor.position.y = -0.01;
      const grid = new THREE.GridHelper(30, 30, 0x6677aa, 0x4a5370);
      scene.add(floor, grid);
      /** The plain room's floor and grid: a game that moves you about can hide them. */
      this.floor = [floor, grid];
    }
    this.court = new THREE.Group();
    scene.add(this.court);

    this.setupPanel(session, !!peek);

    this.raycaster = new THREE.Raycaster();
    this.drags = [null, null];
    // Where a ray meets the panel: a small dot, for bare hands most of all (their pointing is less exact).
    this.cursor = new THREE.Mesh(new THREE.CircleGeometry(0.006, 16), new THREE.MeshBasicMaterial({ color: 0xffd27a, depthTest: false, transparent: true }));
    this.cursor.renderOrder = 30; this.cursor.visible = false; scene.add(this.cursor);
    this.rays = [0, 1].map(i => {
      const c = renderer.xr.getController(i);
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]),
        new THREE.LineBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.7 }));
      line.scale.z = 2;
      line.visible = !peek;
      c.add(line);
      c.userData.line = line;
      c.addEventListener('connected', (e) => { this.hands[i].src = e.data; });
      c.addEventListener('disconnected', () => { this.hands[i].src = null; this.hands[i].ok = false; });
      // Pinch (or trigger) on the panel and drag up or down to scroll it. Anything short of a real drag is a
      // press, and it presses where the pinch began: pinching (or pulling a trigger) jerks the ray a little.
      c.addEventListener('selectstart', () => { const hit = this.hitPanel(i); this.drags[i] = hit?.uv ? { u0: hit.uv.x, v0: hit.uv.y, done: 0, moved: false } : null; });
      c.addEventListener('select', () => {
        const d = this.drags[i]; this.drags[i] = null;
        if (!d) this.onSelect(i);
        else if (!d.moved) this.o.onPanelClick?.(d.u0, d.v0);
      });
      c.addEventListener('selectend', () => { setTimeout(() => { this.drags[i] = null; }, 0); });
      // Bare hands have no B / Y: show a WristButton for the panel (a fist doesn't work: the Quest
      // browser never sends squeeze for tracked hands).
      scene.add(c);
      return c;
    });
    this.grips = [0, 1].map(i => { const g = renderer.xr.getControllerGrip(i); scene.add(g); return g; });
    this.handObjs = [0, 1].map(i => { const h = renderer.xr.getHand(i); scene.add(h); return h; });
    // What you hold, as it is (models: true or a path): the headset's own controller models (buttons and stick
    // move) and a hand that bends with your fingers, from the WebXR input profiles served at that path.
    if (this.o.models) this.loadInputModels(this.o.models === true ? '/xrprofiles' : this.o.models);
    // Palm markers (the hit zones): shown until a model has loaded, or always without models.
    this.palms = [0, 1].map(() => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.045, 14, 10), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5 })); scene.add(m); return m; });
    this.handsys.init();
    this.reticle = new THREE.Mesh(new THREE.RingGeometry(0.04, 0.06, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd36b }));
    this.reticle.visible = false;
    scene.add(this.reticle);
    this.markers = [];

    // The real room: floor tapes remembered from last time (anchors), and tables (planes, when asked for).
    if (!peek && this.o.anchors) {
      this.courtAnchor = new CourtAnchor(this, { key: this.key('anchor'), onRestore: () => {
        this.align = { mode: 'marks', step: 0, m1: this.court.position.clone() };
        this.alignNote = 'Floor tapes remembered from last time.';
        this.clearMarkers(); this.syncSeat(); this.onAlignChange?.();
        queueMicrotask(() => this.place('tapes remembered'));   // once the court is on them (a table game finds its table)
      } });
      this.courtAnchor.restore();
    }
    if (!peek && this.o.planes) {
      this.planes = new RoomPlanes(this);
      // Look for the table again when there was none, or when the one in use moved (a new describe of it).
      this.planes.onChange = (list) => {
        if (this.tableTop == null || (this.table && list.includes(this.table))) return;
        // Only look for a table: never place the court again here (the Quest reports plane changes several times a
        // second while you turn, and quick setup would follow your head). Searches from where the court is now.
        this.onTable();
      };
    }
    this.setComfort(this.comfort, false);
    this.setTurn(this.turn, false);

    let last = performance.now();
    // No boundary: stationary mode (kit.stationary), where a real table must be within reach.
    this.stationary = false;
    if (!peek) session.requestReferenceSpace('bounded-floor').then(rs => { this.boundedSpace = rs; }, () => { this.stationary = true; if (this.tableTop != null) this.setTableTop(this.tableTop); });
    renderer.setAnimationLoop((time, frame) => {
      const t = performance.now(), dt = Math.min(0.1, (t - last) / 1000);
      last = t;
      this.frames = (this.frames ?? 0) + 1;
      // The boundary can arrive a few frames late.
      if (frame && this.boundedSpace && !this.bounds && (this.boundsTries = (this.boundsTries ?? 0) + 1) < 300) { try { this.readBounds(frame); } catch { this.boundedSpace = null; } }
      this.track(dt);
      this.pokeWorldButtons();
      this.menuButtons();
      this.locomote(dt);
      this.hover();
      this.placePanel(false, dt);
      if (frame && this.quad) { try { this.drawQuad(frame); } catch (e) { console.warn('roomxr: quad layer off', e); this.dropQuad(); } }
      for (const fn of this.listeners) { try { fn(dt, frame); } catch (e) { console.error(e); } }
      if (this.o.hideTagsBehindPanel !== false) this.hideTagsBehindPanel();
      renderer.render(scene, this.camera);
      this.measure(dt);
    });
    session.addEventListener('end', () => {
      renderer.setAnimationLoop(null);
      renderer.dispose();
      renderer.domElement.remove();
      this.session = null;
      this.vignette?.dispose(); this.vignette = null;
      this.courtAnchor?.dispose(); this.courtAnchor = null; this.tapesAside = null; this.holds = 0;
      this.planes?.dispose(); this.planes = null; this.table = null;
      this.floorSpace = null; this.seatLift = 0; this.spaceY = 0; this.floorFixing = false;
      this.quad = this.quadBase = this.boundedSpace = this.bounds = null; this.quadOn = false; this.layered = false; this.boundsTries = 0;
      this.onEnd?.();
    });
    if (!this.align.mode) { if (peek) this.align.mode = 'quick'; this.place('enter VR'); }
    return this;
  }

  peekSession() {
    const s = new EventTarget();
    s.end = async () => s.dispatchEvent(new Event('end'));
    return s;
  }

  get presenting() { return !!this.session; }
  end() { this.session?.end().catch(() => {}); }
  /** Run fn(dt, xrFrame) every frame, before drawing. Returns a function that stops it. */
  onFrame(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }

  /** Ask for a refresh rate the headset supports (the nearest one at or below hz). */
  setFrameRate(hz) {
    const s = this.session, rates = this.rates;
    if (!s?.updateTargetFrameRate || !rates.length) return 0;
    const ok = hz ? (rates.filter(r => r <= hz).pop() ?? rates[0]) : rates[0];
    s.updateTargetFrameRate(ok).catch(() => {});
    this.hz = ok;
    return ok;
  }
  /** Refresh rates this headset offers, lowest first (empty without the API). */
  get rates() { return [...(this.session?.supportedFrameRates ?? [])].sort((a, b) => a - b); }

  /**
   * Seated play: lift the view so a seated head sits at standing eye height, so a scene built for standing
   * players puts things within reach. Measures the head now (sit up straight); off puts you back. It offsets
   * the XR reference space, so head, hands, rays and the panel layer move together and the scene needs no
   * change. Returns the lift in metres: keep it and pass it as start({ seated }) next time.
   *
   * In passthrough the lift also sinks the virtual floor below the real one: right for a cockpit or a
   * tabletop, wrong for anything standing on your real floor (found on a Quest 3: a city sank into the
   * carpet). So in passthrough it applies only while `kit.seatable` is true; set that for content at
   * standing height and call syncSeat(). The wish (`seatWant`) is kept either way, and in VR it always applies.
   * @param {boolean} on
   * @param {number} [lift] metres to lift instead of measuring
   * @param {number} [eye] standing eye height to lift to (default 1.6)
   */
  setSeated(on, lift, eye = 1.6) {
    const xr = this.renderer?.xr;
    if (!xr?.isPresenting || !this.session) return 0;
    if (on && lift === undefined) {
      const y = xr.getCamera().getWorldPosition(new THREE.Vector3()).y - (this.seatLift || 0);
      lift = Math.max(0, Math.min(1, eye - y));
    }
    this.seatWant = on ? lift : 0;
    this.save('seat', on ? this.seatWant.toFixed(2) : null);   // remembered for next time
    this.syncSeat();
    return this.seatWant;
  }

  /** Apply the seated wish if it applies now (always in VR, in passthrough only while `seatable`), and the floor fix (always). */
  syncSeat() {
    const xr = this.renderer?.xr;
    if (!xr?.isPresenting || !this.session) return;
    // On floor tapes only a seatable game (a cockpit, a table) lifts you: the others share the real floor.
    const lift = this.seatWant && (this.seatable || (!this.ar && this.align?.mode !== 'marks')) ? this.seatWant : 0;
    const y = lift - (this.floorFix || 0);   // the view goes up by the seated lift, and down to the real floor (floorFix)
    if (lift === (this.seatLift || 0) && y === (this.spaceY || 0)) return;
    this.floorSpace ??= xr.getReferenceSpace();
    this.seatLift = lift; this.spaceY = y;
    xr.setReferenceSpace(y ? this.floorSpace.getOffsetReferenceSpace(new XRRigidTransform({ x: 0, y: -y, z: 0 })) : this.floorSpace);
    if (this.quad) this.quad.space = xr.getReferenceSpace();
  }

  /**
   * Floor fix: the headset's idea of the floor can be off (a Quest's boundary set up on another day, or while sitting), and then
   * everything on the floor sinks below the real one or floats above it, which in passthrough you can see. startFloorFix() makes
   * the next trigger pull or pinch (not on the panel) measure the real floor where the controller or fingertip touches it, and
   * moves the view so that is height 0. Remembered on this headset; setFloorFix(0) goes back to the headset's floor.
   * While it waits, `floorFixing` is true and `floorNote` says what to do (onAlignChange is called when either changes).
   */
  startFloorFix() {
    this.floorFixing = true;
    this.floorNote = 'Touch the floor with a controller or a fingertip, then pull the trigger or pinch.';
    this.onAlignChange?.();
  }
  /** Stop waiting for a floor touch. */
  cancelFloorFix() { this.floorFixing = false; this.floorNote = ''; this.onAlignChange?.(); }
  /**
   * How far the real floor is above the headset's floor, in metres (negative: below), kept within FLOOR_FIX_MAX.
   * @param {number} m
   * @param {boolean} [remember] keep it on this headset for next time (default true)
   */
  setFloorFix(m, remember = true) {
    m = Math.max(-FLOOR_FIX_MAX, Math.min(FLOOR_FIX_MAX, Number(m) || 0));
    this.floorFix = Math.abs(m) < 0.005 ? 0 : m;
    if (remember) this.save('floorfix', this.floorFix ? this.floorFix.toFixed(3) : null);
    this.syncSeat();
    return this.floorFix;
  }
  /** The lowest point of hand i now, in world coordinates: a tracked fingertip, else the bottom of the controller. */
  touchLow(i) {
    const tip = this.handObjs?.[i]?.joints?.['index-finger-tip'];
    if (this.hands?.[i]?.src?.hand && tip && tip.visible !== false) return tip.getWorldPosition(new THREE.Vector3()).y - 0.008;   // the joint is in the pad
    const m = this.ctlModels?.[i];
    if (m) { const b = new THREE.Box3().setFromObject(m); if (!b.isEmpty()) return b.min.y; }   // the model's lowest point, however it's held
    const g = this.grips?.[i];
    return g ? g.getWorldPosition(new THREE.Vector3()).y - 0.05 : null;   // no model yet: the grip sits about 5 cm above the controller's bottom
  }
  /** A select while startFloorFix() waits: measure the floor at hand i. True if it took. */
  floorTouch(i) {
    const y = this.touchLow(i);
    if (y == null) return false;
    const off = y - (this.seatLift || 0);   // the touch's height above the floor in use now, the seated lift aside
    if (Math.abs((this.floorFix || 0) + off) > FLOOR_FIX_MAX) {
      this.floorNote = `That was ${Math.round(Math.abs(off) * 100)} cm ${off > 0 ? 'above' : 'below'} the floor the game uses: touch the floor itself, then pull the trigger or pinch.`;
      this.onAlignChange?.();
      return false;
    }
    this.floorFixing = false;
    const was = this.floorFix || 0, now = this.setFloorFix(was + off);
    const cm = Math.round(Math.abs(now) * 100);
    this.floorNote = !now ? 'The floor is where the headset had it.' : `Floor fixed: the real floor is ${cm} cm ${now > 0 ? 'above' : 'below'} the headset's.`;
    this.pulse?.(i);
    this.onAlignChange?.();
    return true;
  }

  /** Snap-turn size in degrees (30, 45 or 90), remembered: offer it beside comfort. */
  get turn() { const d = Number(this.load('turn')); return [30, 45, 90].includes(d) ? d : Math.round(this.snapTurn * 180 / Math.PI); }
  setTurn(deg, remember = true) {
    deg = Number(deg); if (!(deg > 0 && deg <= 180)) return;
    this.snapTurn = deg * Math.PI / 180;
    if (remember) this.save('turn', deg);
  }
  /** The comfort setting: as remembered on this headset, else start's option ('off', 'light', 'on' or a strength). */
  get comfort() {
    const c = this.load('comfort') ?? this.o.comfort;
    if (c === false || c === 'off' || c === 0) return 'off';
    if (c === 'light') return 'light';
    return Number.isFinite(Number(c)) && c !== true && c !== '' ? Number(c) : 'on';
  }
  /**
   * Comfort edges (the Vignette) while playing: false or 'off', 'light', true or 'on' (strong), or a strength 0..1.
   * Offer it as a setting: some players want it, some find it gets in the way.
   */
  setComfort(level, remember = true) {
    if (level === true) level = 'on'; else if (level === false || level === 0) level = 'off';
    if (typeof level !== 'number' && !['off', 'light', 'on'].includes(level)) level = 'on';
    const strength = level === 'off' ? 0 : level === 'light' ? 0.5 : typeof level === 'number' ? level : 0.85;
    this.o.comfort = level;
    if (remember) this.save('comfort', level);   // the player's choice, remembered
    if (strength && !this.vignette && this.session) this.vignette = new Vignette(this, { strength });
    if (!strength && this.vignette) { this.vignette.dispose(); this.vignette = null; }
    if (this.vignette) this.vignette.strength = strength;
  }

  // ---------- performance ----------
  /** Last frame's cost (both eyes) and peaks since perfReset(); textures/geometries alive on the GPU
   *  (a count that only climbs is a leak); slow frames over 1.5 refresh intervals. */
  measure(dt) {
    const r = this.renderer.info, p = this.perf ??= { calls: 0, tris: 0, peakCalls: 0, peakTris: 0, tex: 0, geo: 0, slow: 0, n: 0 };
    p.calls = r.render.calls; p.tris = r.render.triangles;
    p.peakCalls = Math.max(p.peakCalls, p.calls); p.peakTris = Math.max(p.peakTris, p.tris);
    p.tex = r.memory.textures; p.geo = r.memory.geometries;
    if (dt > 1.5 / (this.session?.frameRate || 72)) p.slow++;
    p.n++;
  }
  perfReset() { this.perf = null; }

  // ---------- the panel ----------
  setupPanel(session, peek) {
    const c = this.o.panelCanvas;
    if (!c) return;
    this.panelTex = new THREE.CanvasTexture(c);
    this.panelTex.colorSpace = THREE.SRGBColorSpace;
    const w = PANEL_H * c.width / c.height;
    // Curved (panelCurve): an arc of a cylinder around your head, so its edges are as near as its middle.
    // The mesh is the same arc, so rays hit what you see, with or without a cylinder layer.
    this.curveR = this.o.panelCurve ? (typeof this.o.panelCurve === 'number' ? this.o.panelCurve : PANEL_DIST) : 0;
    this.panel = new THREE.Mesh(this.curveR ? arcGeometry(w, PANEL_H, this.curveR) : new THREE.PlaneGeometry(w, PANEL_H), new THREE.MeshBasicMaterial({ map: this.panelTex, transparent: true, side: THREE.DoubleSide }));
    this.scene.add(this.panel);
    this.placePanel(true);
    if (!peek) this.setupQuad(session);
  }
  /** Call after redrawing the panel canvas. */
  panelChanged() { if (this.panelTex) this.panelTex.needsUpdate = true; this.quadDirty = true; }

  // The compositor draws a quad layer straight from its own texture rather than resampling it through the
  // 3D scene, so panel text is much sharper. The mesh stays (rays hit it) but only cuts a hole in the
  // scene, so hands and rays in front of the panel still show.
  setupQuad(session) {
    try {
      const xr = this.renderer.xr, base = xr.getBaseLayer?.();
      if (!this.o.layers || typeof XRProjectionLayer === 'undefined' || !(base instanceof XRProjectionLayer)) return;
      const binding = xr.getBinding?.();
      const c = this.o.panelCanvas, w = PANEL_H * c.width / c.height, r = this.curveR;
      if (r && binding?.createCylinderLayer) {
        this.quad = binding.createCylinderLayer({ space: xr.getReferenceSpace(), viewPixelWidth: c.width, viewPixelHeight: c.height, layout: 'mono', radius: r, centralAngle: w / r, aspectRatio: w / PANEL_H });
      } else {
        if (!binding?.createQuadLayer || r) return;   // curved without cylinder layers: the textured arc
        this.quad = binding.createQuadLayer({ space: xr.getReferenceSpace(), viewPixelWidth: c.width, viewPixelHeight: c.height, width: w / 2, height: PANEL_H / 2, layout: 'mono' });
      }
      this.quadBase = base; this.quadOn = false; this.quadDirty = true;
      this.panel.material = new THREE.MeshBasicMaterial({ map: this.panelTex, alphaTest: 0.5, transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.ZeroFactor, blendDst: THREE.ZeroFactor, side: THREE.DoubleSide });
      this.layered = true;
    } catch (e) { console.warn('roomxr: quad layer', e); this.quad = null; }
  }
  dropQuad() {
    try { this.session?.updateRenderState({ layers: [this.quadBase] }); } catch {}
    this.quad = null; this.layered = false;
    this.panel.material = new THREE.MeshBasicMaterial({ map: this.panelTex, transparent: true, side: THREE.DoubleSide });
  }
  drawQuad(frame) {
    const on = !!this.panel.visible;
    if (on !== this.quadOn) { this.quadOn = on; this.session.updateRenderState({ layers: on ? [this.quad, this.quadBase] : [this.quadBase] }); }
    if (!on) return;
    const q = this.panel.quaternion;
    if (!this.curveR) { const c = this.o.panelCanvas, s = this.panel.scale.x; this.quad.width = PANEL_H * c.width / c.height / 2 * s; this.quad.height = PANEL_H / 2 * s; }   // follows panelScale
    const p = this.curveR ? new THREE.Vector3(0, 0, this.curveR).applyQuaternion(q).add(this.panel.position) : this.panel.position;   // a cylinder layer is placed by its axis
    this.quad.transform = new XRRigidTransform({ x: p.x, y: p.y, z: p.z }, { x: q.x, y: q.y, z: q.z, w: q.w });
    if (!this.quadDirty && !this.quad.needsRedraw) return;
    const gl = this.renderer.getContext(), sub = this.renderer.xr.getBinding().getSubImage(this.quad, frame), c = this.o.panelCanvas;
    this.renderer.state.bindTexture(gl.TEXTURE_2D, sub.colorTexture);
    // Through three's state, which caches this flag: set behind its back, three skipped its own flip on the
    // next canvas upload and every text texture after the panel came out upside down (seen on a Quest 3).
    this.renderer.state.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, c.width, c.height, gl.RGBA, gl.UNSIGNED_BYTE, c);
    this.renderer.state.bindTexture(gl.TEXTURE_2D, null);
    this.quadDirty = false;
  }

  togglePanel(open = !this.panelOpen) { this.panelOpen = open; this.placePanel(true); }
  /** The panel follows your gaze lazily: 0.75 m ahead, a little below eye height (or docked to one side: panelDock). */
  placePanel(snap, dt = 0) {
    if (!this.panel) return;
    const sc = this.panelScale ?? 1, cur = this.panel.scale.x;
    this.panel.scale.setScalar(snap || Math.abs(cur - sc) < 0.003 ? sc : cur + (sc - cur) * Math.min(1, (dt || 0.016) * 5));
    this.panel.visible = this.panelOpen;
    if (!this.panelOpen) return;
    const { head, fwd } = this.headFlat(), dock = this.panelDock || 0;
    const dir = dock ? fwd.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), dock) : fwd;
    const dist = dock ? this.o.panelDockDist ?? 1 : PANEL_DIST;
    const want = head.clone().addScaledVector(dir, dist); want.y = head.y - (dock ? this.o.panelDockDrop ?? 0.22 : 0.15);
    if (dock) {
      // Docked, it stays put in the room so you can turn to read it or aim at it; it only moves again once you have turned
      // well away from it (more than DOCK_SLACK past the dock angle) or walked off, or the dock angle changes.
      const to = this._dockAt ? this._dockAt.clone().sub(head).setY(0) : null;
      const off = to ? Math.abs(Math.atan2(fwd.x * to.z - fwd.z * to.x, fwd.x * to.x + fwd.z * to.z)) : Infinity;
      if (snap || this._dockFor !== dock || off > Math.abs(dock) + DOCK_SLACK || Math.abs(to.length() - dist) > 0.5) { this._dockAt = want.clone(); this._dockFor = dock; }
      want.x = this._dockAt.x; want.z = this._dockAt.z;
    } else this._dockAt = null;
    if (snap || this.panel.position.distanceTo(want) > 0.6) this.panel.position.copy(want);
    else this.panel.position.lerp(want, Math.min(1, dt * (dock ? 2.5 : 1.5)));
    this.panel.lookAt(head.x, this.panel.position.y, head.z);
  }
  hitPanel(i) {
    if (!this.panel?.visible) return null;
    const c = this.rays[i];
    const m = new THREE.Matrix4().extractRotation(c.matrixWorld);
    this.raycaster.ray.origin.setFromMatrixPosition(c.matrixWorld);
    this.raycaster.ray.direction.set(0, 0, -1).applyMatrix4(m);
    return this.raycaster.intersectObject(this.panel)[0] || null;
  }
  hover() {
    if (!this.panel) return;
    let any = false;
    this.cursor.visible = false;
    this.rays.forEach((c, i) => {
      const hit = this.hitPanel(i), hand = !!this.hands[i].src?.hand;
      // Controllers always show their ray; bare hands only while the panel is up (in a game it would be clutter).
      c.userData.line.visible = !this.peeking && !!this.hands[i].src && (!hand || !!this.panel.visible);
      c.userData.line.scale.z = hit ? hit.distance : hand ? 0.6 : 2;
      const d = this.drags[i], H = this.o.panelCanvas?.height ?? 900;
      if (d && hit?.uv) {   // dragging: the page follows the hand, in panel-canvas pixels
        const px = (hit.uv.y - d.v0) * H, slop = DRAG_SLOP * H;
        if (!d.moved && Math.abs(px) > slop) { d.moved = true; d.done = Math.sign(px) * slop; }   // no jump as it starts
        if (d.moved) { this.o.onPanelScroll?.(px - d.done); d.done = px; }
      }
      if (hit?.uv && !any) {
        any = true;
        this.cursor.visible = true; this.cursor.position.copy(hit.point); this.cursor.quaternion.copy(this.panel.quaternion);
        this.o.onPanelHover?.(hit.uv.x, hit.uv.y);
        const ax = this.hands[i].src?.gamepad?.axes;
        if (ax && Math.abs(ax[3] || 0) > 0.2) this.o.onPanelScroll?.(ax[3] * 18);
      }
    });
    if (!any) this.o.onPanelHover?.(null);
  }

  // ---------- selecting: panel taps, or marking the floor tapes ----------
  onSelect(i) {
    const hit = this.hitPanel(i);
    if (hit?.uv) { this.o.onPanelClick?.(hit.uv.x, hit.uv.y); return; }
    if (this.floorFixing) { this.floorTouch(i); return; }
    const b = this.hitWorldButton(i);
    if (b) { b.userData.press?.(i); this.pulse?.(i, 0.5, 60); return; }
    if (this.align.mode === 'marks' && this.align.step > 0) {
      const p = this.pointer(i);
      if (!p) return;
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.01, 20), new THREE.MeshBasicMaterial({ color: this.align.step === 1 ? 0x3d8bff : 0xff5a4f }));
      m.position.set(p.x, 0.005, p.z);
      this.scene.add(m); this.markers.push(m);
      this.pulse(i);
      if (this.align.step === 1) { this.align.m1 = p.clone(); this.align.step = 2; }
      else {
        const a = this.align.m1, b = p.clone();
        if (a.distanceTo(b) < 0.5) { this.align.step = 1; this.clearMarkers(); this.alignNote = 'The tapes need to be at least half a metre apart. Try again.'; }
        else { this.setFrame(a, b); this.align.step = 0; this.alignNote = ''; this.courtAnchor?.save(); this.place('tapes marked'); setTimeout(() => this.clearMarkers(), 1500); }
      }
      this.onAlignChange?.();
    }
  }
  // ---------- pressable things in the room ----------
  /**
   * Make a mesh in the scene a button: a ray select (pinch or trigger) aimed at it presses it, and so does a tracked fingertip that goes through
   * its face from the front. The panel comes first: a ray that hits the panel is the panel's.
   * @param {THREE.Mesh} mesh facing +Z in its own space, so its local XY plane is the face; a button isn't scaled
   * @param {object} [o] these are put on mesh.userData, or set mesh.userData yourself
   * @param {(hand:number) => void} [o.press] called with the hand's index (0 or 1) when it is pressed
   * @param {[number, number]} [o.size] the face's [width, height] in metres, for the poke (default [0.3, 0.12])
   * @returns {() => void} stop it being a button (the mesh stays in the scene)
   */
  addWorldButton(mesh, o = {}) {
    if (o.press) mesh.userData.press = o.press;
    if (o.size) mesh.userData.size = o.size;
    (this.worldButtons ??= new Set()).add(mesh);
    return () => this.worldButtons.delete(mesh);
  }
  /** The world button controller i's ray points at, or null (visible ones in the scene only). */
  hitWorldButton(i) {
    if (!this.worldButtons?.size) return null;
    const c = this.rays?.[i]; if (!c) return null;
    const m = new THREE.Matrix4().extractRotation(c.matrixWorld);
    this.raycaster.ray.origin.setFromMatrixPosition(c.matrixWorld);
    this.raycaster.ray.direction.set(0, 0, -1).applyMatrix4(m);
    const live = [...this.worldButtons].filter(b => b.visible && b.parent);
    return this.raycaster.intersectObjects(live, false)[0]?.object ?? null;
  }
  /** A fingertip (tracked hands) that goes through a world button's face from the front presses it, once. Runs every frame by itself. */
  pokeWorldButtons() {
    if (!this.worldButtons?.size) return;
    const p = (this._pk ??= new THREE.Vector3());
    for (let i = 0; i < 2; i++) {
      const tip = this.hands?.[i]?.src?.hand && this.handObjs?.[i]?.joints?.['index-finger-tip'];
      const seen = (this._poked ??= [new Map(), new Map()])[i];
      if (!tip || tip.visible === false) { seen.clear(); continue; }
      tip.getWorldPosition(p);
      for (const b of this.worldButtons) {
        if (!b.visible || !b.parent) continue;
        const [bw, bh] = b.userData.size ?? [0.3, 0.12], l = b.worldToLocal(p.clone());   // (local metres: a button isn't scaled)
        const inside = Math.abs(l.x) < bw / 2 && Math.abs(l.y) < bh / 2;
        const was = seen.get(b) ?? 'out';
        if (inside && l.z > 0.02) seen.set(b, 'near');
        else if (inside && l.z <= 0.02 && l.z > -0.05 && was === 'near') { seen.set(b, 'in'); b.userData.press?.(i); this.pulse?.(i, 0.5, 60); }
        else if (!inside || l.z > 0.05) seen.set(b, 'out');
      }
    }
  }

  // ---------- name tags behind the panel ----------
  /**
   * Tags (sprites drawn over everything: name tags, scores on a podium) hide while the floating panel, or a HeadTag / HudCard (the head-locked
   * captions and score cards, `userData.hud`), is between them and the eye. A quad layer is composited by the headset, so a tag can't be
   * depth-tested against it, and text ran over the panel's tabs and buttons (and a far player's name through a HUD card). A tag counts as
   * behind if the line from the eye to its middle crosses the occluder (with its own size and a little spare). The HUD's own sprites are never
   * hidden. Runs every frame unless `new RoomKit({ hideTagsBehindPanel: false })`; the scene is re-scanned for tags every 30 frames.
   */
  hideTagsBehindPanel() {
    const hid = (this._tagsHid ??= new Set()), panel = this.panel?.visible ? this.panel : null;
    if ((this._tagScan = (this._tagScan ?? 0) - 1) <= 0 || !this._tags) {
      this._tagScan = 30; this._tags = []; this._huds = [];
      this.scene.traverse(o => { if (o.userData?.hud) this._huds.push(o); else if (o.isSprite && o.material?.depthTest === false) this._tags.push(o); });
    }
    const cam = this.renderer.xr.getCamera(), head = cam.getWorldPosition(this._hv ??= new THREE.Vector3());
    const occ = this._occ ??= [];
    occ.length = 0;
    const V = (i) => (this._ov ??= [])[i] ??= new THREE.Vector3();
    let vi = 0;
    if (panel) {
      const q = panel.quaternion, sc = panel.scale.x, c = this.o.panelCanvas;
      occ.push({ P: panel.position, n: V(vi++).set(0, 0, 1).applyQuaternion(q), r: V(vi++).set(1, 0, 0).applyQuaternion(q), u: V(vi++).set(0, 1, 0).applyQuaternion(q), w: PANEL_H * (c ? c.width / c.height : 1) * sc, h: PANEL_H * sc, pad: 0.04 });
    }
    for (const o of this._huds) {   // head-locked cards face the eye: their plane is across the line of sight
      if (!o.visible || !o.parent || o.material?.visible === false) continue;
      const e = o.matrixWorld.elements, P = V(vi++).set(e[12], e[13], e[14]), n = V(vi++).copy(P).sub(head), d = n.length();
      if (d < 0.1) continue;
      n.divideScalar(d);
      const r = V(vi++).set(0, 1, 0).cross(n).normalize(), u = V(vi++).copy(n).cross(r);
      occ.push({ P, n, r, u, w: Math.hypot(e[0], e[1], e[2]), h: Math.hypot(e[4], e[5], e[6]), pad: 0.01 });
    }
    const s = this._ts ??= new THREE.Vector3(), d = this._td ??= new THREE.Vector3(), l = this._tl ??= new THREE.Vector3();
    for (const t of this._tags) {
      let behind = false;
      if (occ.length && t.visible && t.parent) {
        s.setFromMatrixPosition(t.matrixWorld); d.copy(s).sub(head);
        const e = t.matrixWorld.elements, tw = Math.hypot(e[0], e[1], e[2]) / 2, th = Math.hypot(e[4], e[5], e[6]) / 2;
        for (const o of occ) {
          const dP = (o.P.x - head.x) * o.n.x + (o.P.y - head.y) * o.n.y + (o.P.z - head.z) * o.n.z, den = d.dot(o.n), k = Math.abs(den) > 1e-4 ? dP / den : -1;
          if (!(k > 0 && k < 0.98)) continue;   // the occluder's plane is crossed between the eye and the tag
          l.copy(d).multiplyScalar(k).add(head).sub(o.P);
          if (Math.abs(l.dot(o.r)) < o.w / 2 + tw * k * 1.5 * 0.7 + o.pad && Math.abs(l.dot(o.u)) < o.h / 2 + th * k * 1.5 * 0.7 + o.pad) { behind = true; break; }
        }
      }
      if (behind) { if (t.material.visible) { t.material.visible = false; hid.add(t); } }
      else if (hid.has(t)) { t.material.visible = true; hid.delete(t); }
    }
    for (const t of hid) if (!t.parent) { t.material.visible = true; hid.delete(t); }
  }

  clearMarkers() { for (const m of this.markers) this.scene.remove(m); this.markers = []; }
  /** Where hand i points at the floor: the index fingertip, or the controller grip. */
  pointer(i) {
    const tip = this.handObjs[i]?.joints?.['index-finger-tip'];
    if (this.hands[i].src?.hand && tip && tip.visible !== false) return tip.getWorldPosition(new THREE.Vector3());
    return this.grips[i]?.getWorldPosition(new THREE.Vector3()) ?? null;
  }

  // ---------- the court frame ----------
  /** Start marking the two floor tapes (the next two trigger pulls or pinches on the floor). */
  startMarking() {
    this.courtAnchor?.drop(); try { this.tapesAside?.delete(); } catch {} this.tapesAside = null;
    this.restoreTableBase();
    this.align = { mode: 'marks', step: 1, m1: null }; this.alignNote = ''; this.clearMarkers(); this.syncSeat(); this.onAlignChange?.();
  }
  /** The floor tapes stop pulling the court back until the returned release is called. Prefer
   *  placeFor({ own }), which also re-runs your placing on a recenter. */
  holdCourt() {
    this.holds = (this.holds ?? 0) + 1;
    let done = false;
    return () => { if (!done) { done = true; this.holds--; } };
  }
  /** Whether a game holds the court (placeFor({ own }) or holdCourt()): the tapes' anchor leaves it alone. */
  get courtHeld() { return (this.holds ?? 0) > 0 || !!this.placeReq?.own; }
  set courtHeld(v) { this.holds = Number(v) || 0; }
  /** Forget the floor tapes saved on this headset (they come back by themselves next session otherwise). */
  forgetTapes() { this.courtAnchor?.drop(true); try { this.tapesAside?.delete(); } catch {} this.tapesAside = null; }
  /** Quick setup: the court in front of you, as the game asked (placeFor); side, if given, changes the side
   *  asked for. The tapes are set aside, not forgotten: backToTapes() puts the court on them again without marking. */
  useQuickSetup(side) {
    const a = this.courtAnchor;
    if (a) {
      a.want = false;
      if (a.anchor && (!a.restored || a.located)) { this.tapesAside = a.anchor; a.anchor = null; a.restored = a.located = false; }
      else a.drop();   // still being found: let it go (the saved handle stays for next session)
    }
    this.restoreTableBase();
    if (side !== undefined && !this.placeReq?.own && !this.placeReq?.stand) this.placeReq = { ...this.placeReq, side };
    this.align = { mode: 'quick', step: 0, m1: null }; this.clearMarkers(); this.place('quick setup'); this.syncSeat(); this.onAlignChange?.();
  }
  /** Whether backToTapes() has tapes to go back to (set aside this session, or saved on this headset). */
  get hasTapes() { return !!this.tapesAside || !!(this.courtAnchor?.saved && this.courtAnchor.supported); }
  /** The floor tapes again after quick setup: the ones set aside, else the saved ones, else start marking. */
  backToTapes() {
    const a = this.courtAnchor;
    if (a && this.tapesAside) {
      a.anchor = this.tapesAside; this.tapesAside = null;
      this.restoreTableBase();
      this.align = { mode: 'marks', step: 0, m1: this.court.position.clone() }; this.alignNote = 'Back on your floor tapes.'; this.syncSeat();
      const off = this.onFrame(() => { off(); this.align.m1 = this.court.position.clone(); this.place('back to tapes'); this.onAlignChange?.(); });   // once the anchor has moved the court
      this.onAlignChange?.();
      return;
    }
    if (!a?.saved || !a.supported) return this.startMarking();
    this.align = { mode: 'marks', step: 0, m1: null }; this.alignNote = 'Finding your floor tapes…'; this.syncSeat(); this.onAlignChange?.();
    a.restore().then(ok => {
      if (ok || this.align.mode !== 'marks' || this.align.m1) return;
      this.startMarking(); this.alignNote = 'Your old floor tapes weren\'t found: mark them again.'; this.onAlignChange?.();
    });
  }

  /** The court from two floor points: origin halfway between, +x from a to b. */
  setFrame(a, b) {
    this.tableBase = null; if (this.courtAnchor) this.courtAnchor.paused = false;   // new tapes: the court's spot is theirs
    const dx = b.x - a.x, dz = b.z - a.z;
    this.court.position.set((a.x + b.x) / 2, 0, (a.z + b.z) / 2);
    this.court.rotation.set(0, Math.atan2(-dz, dx), 0);
    this.court.updateMatrixWorld(true);
  }

  // ---------- placement: the one place that puts the play area (this.court) where it goes ----------
  // First match wins:
  //   1. the game places it itself, placeFor({ own }) (a cockpit seated around your head, zero-G): the floor
  //      tapes wait meanwhile, and own() runs again on a recenter.
  //   2. floor tapes, marked or remembered: their anchor holds the court there; only the table step (6) applies.
  //   3. marking the tapes: left where it is.
  //   4. quick setup, from where you stand and face now, by the game's request: { side, depth, x } (the court's
  //      origin depth ahead, you on side 0 (+z half) or 1 (-z half), x along the court) or { stand: { x, z }, yaw }
  //      (you on that court spot, the court turned by yaw).
  //   5. a game that fits the room (setFitArea), with no stand: in the middle of the boundary, but only when
  //      you're inside it (a boundary from before a recenter, or across the room, is ignored).
  //   6. a table game (setTableTop): onto the nearest real table.
  // It runs only when something asks: entering VR, placeFor, quick setup, a recenter, the room size or table
  // setting changing, tapes marked or found. Never per frame, and never because the room's planes updated
  // (those only look for the table). Each run is logged in placeLog: { t, why, rule, at: [x, y, z, yaw] }.
  /** What the game wants (see above); placed now. onPlaced() is called after each placing. */
  placeFor(req = {}) {
    if (req?.own && !this.courtSaved && this.court) this.courtSaved = { p: this.court.position.clone(), r: this.court.rotation.clone() };   // put back by resetGame
    this.placeReq = req ?? {};
    const r = this.place('game');
    if (r && !this.align.mode) { this.align.mode = 'quick'; this.onAlignChange?.(); }
  }
  /** Place the court now by the rules above; why is kept in placeLog. Returns the rule used. */
  place(why = '') {
    if (!this.court) return null;
    const r = this.placeReq ?? {}, c = this.court;
    const done = (rule) => {
      const p = c.position;
      (this.placeLog ??= []).push({ t: Math.round(performance.now()), why, rule, at: [p.x, p.y, p.z, c.rotation.y].map(v => +v.toFixed(2)) });
      if (this.placeLog.length > 60) this.placeLog.shift();
      return rule;
    };
    if (r.own) { if (!this.renderer) return null; r.own(); return done('game'); }
    if (this.align.mode === 'marks') {
      if (!(this.align.step === 0 && this.align.m1)) return done('marking');
      if (this.tableTop != null) this.onTable(); else { c.position.y = 0; c.updateMatrixWorld(true); }
      r.onPlaced?.();
      return done(this.table ? 'tapes, table' : 'tapes');
    }
    if (!this.renderer) return null;
    const { head, fwd } = this.headFlat();
    const side = r.side ?? null, k = c.scale.x || 1;
    this.side = side;
    c.rotation.set(0, (side === 1 ? Math.atan2(fwd.x, fwd.z) : Math.atan2(-fwd.x, -fwd.z)) + (r.yaw ?? 0), 0);
    const depth = r.depth ?? this.quickDepth ?? 1.1;
    const stand = r.stand ?? { x: r.x ?? 0, z: side === 1 ? -depth : depth };
    const off = new THREE.Vector3(stand.x, 0, stand.z).multiplyScalar(k).applyEuler(c.rotation);
    c.position.set(head.x - off.x, 0, head.z - off.z);
    c.updateMatrixWorld(true);
    let rule = 'quick';
    const f = this.fit, mid = f && !r.stand && this.boundsMid();
    if (mid && this.inBounds(head)) {
      const m = c.localToWorld(new THREE.Vector3((f.x0 + f.x1) / 2, 0, (f.z0 + f.z1) / 2));
      c.position.x += mid.x - m.x; c.position.z += mid.z - m.z;
      if (r.x) c.position.sub(new THREE.Vector3(r.x * k, 0, 0).applyEuler(c.rotation));   // still behind your own spot
      c.updateMatrixWorld(true);
      rule = 'quick, room middle';
    }
    this.onTable(); r.onPlaced?.();
    return done(this.table ? `${rule}, table` : rule);
  }
  /** Whether p (world; x and z) is inside the boundary. */
  inBounds(p) {
    const b = this.bounds; if (!b?.length) return false;
    let inside = false;
    for (let i = 0, j = b.length - 1; i < b.length; j = i++) {
      if ((b[i].z > p.z) !== (b[j].z > p.z) && p.x < (b[j].x - b[i].x) * (p.z - b[i].z) / (b[j].z - b[i].z) + b[i].x) inside = !inside;
    }
    return inside;
  }
  /** Older name: placeFor({ side, depth }), without choosing quick setup. */
  quickPlace(side, depth) { this.placeReq = { side, depth }; this.place('game'); }
  /**
   * Table games: put the court on a real table. top is the court-frame height the game draws its tabletop at;
   * quick setup then moves the court onto the nearest detected table (start with { planes: true }), lifted or
   * lowered so the game's top meets the real one. null turns it off. Passthrough only; this.table says which.
   */
  setTableTop(top) {
    this.restoreTableBase();
    this.tableTop = top ?? null; this.table = null;
    if (top == null && this.court) { this.court.position.y = 0; this.court.updateMatrixWorld(true); }
    if (this.align.mode === 'quick') this.place('table setting');
    else if (top != null) this.onTable();
  }
  /** Floor tapes: put the court back where the tapes had it after a table moved it, and let the anchor track again. */
  restoreTableBase() {
    if (this.tableBase && this.court) { this.court.position.copy(this.tableBase); this.court.updateMatrixWorld(true); }
    this.tableBase = null;
    if (this.courtAnchor) this.courtAnchor.paused = false;
  }
  /** On the nearest real table, with floor tapes too (every headset in the room finds the same table, so they
   *  still agree); the tapes' anchor pauses meanwhile so it doesn't pull the court back to the floor spot. */
  /** Whether table games use a real table (remembered; off keeps the game's own table wherever the room scan says). */
  get realTable() { return this.load('realtable') !== 'off'; }
  setRealTable(on) {
    this.save('realtable', on ? 'on' : 'off');
    if (this.tableTop != null) this.setTableTop(this.tableTop);
  }
  /** The real table for the court, if any. With no boundary (stationary mode) the player won't walk to it,
   *  so only one within 1 m of the head counts. */
  findRealTable() {
    if (!this.ar || !this.realTable || !this.planes) return null;
    if (!this.stationary) return this.planes.findTable(this.court.position.clone(), { height: this.tableTop });
    const head = this.renderer.xr.getCamera().getWorldPosition(new THREE.Vector3());
    const hit = this.planes.findTable(head.clone().setY(0), { height: this.tableTop, maxDist: 1 });
    return hit && Math.hypot(hit.at.x - head.x, hit.at.z - head.z) <= 1 ? hit : null;
  }
  onTable() {
    if (this.tableTop == null) return;
    const marks = this.align.mode !== 'quick';
    if (marks) { this.restoreTableBase(); this.tableBase = this.court.position.clone(); }
    const hit = this.findRealTable();
    const was = this.table;
    this.table = hit ? hit.table : null;
    if (hit) { this.court.position.set(hit.at.x, hit.table.y - this.tableTop * this.court.scale.y, hit.at.z); if (marks && this.courtAnchor) this.courtAnchor.paused = true; }
    else { this.court.position.y = 0; if (marks) this.tableBase = null; }
    this.court.updateMatrixWorld(true);
    if (!!was !== !!this.table) this.onAlignChange?.();
  }
  /** Older name: placeFor({ side }). */
  placeQuick(side = null) { this.placeFor({ side }); }
  get aligned() { return this.align.mode === 'quick' || (this.align.mode === 'marks' && this.align.step === 0 && !!this.align.m1); }

  // ---------- room fit ----------
  readBounds(frame) {
    const pose = frame.getPose(this.boundedSpace, this.renderer.xr.getReferenceSpace());
    if (!pose) return;
    const m = new THREE.Matrix4().fromArray(pose.transform.matrix);
    this.bounds = [...(this.boundedSpace.boundsGeometry || [])].map(p => new THREE.Vector3(p.x, 0, p.z).applyMatrix4(m));
    if (this.bounds.length < 3) { this.bounds = null; return; }
    this.applyFit();
  }
  /** The wearer recentred: read the boundary again; quick setup places the court in front of them again (a few
   *  frames later, once the head pose is in the new space). Floor tapes keep their anchor and need nothing. */
  recentered() {
    this.bounds = null; this.boundsTries = 0; this._dockAt = null;   // a docked panel finds its spot again
    if (this.align.mode !== 'quick') return;
    let n = 0; const off = this.onFrame(() => { if (++n < 3) return; off(); this.place('recenter'); this.onAlignChange?.(); });
  }
  /** The middle of the boundary (area-weighted), or null without one. */
  boundsMid() {
    const b = this.bounds;
    if (!b?.length) return null;
    let a = 0, x = 0, z = 0;
    for (let i = 0; i < b.length; i++) {
      const p = b[i], q = b[(i + 1) % b.length], k = p.x * q.z - q.x * p.z;
      a += k; x += (p.x + q.x) * k; z += (p.z + q.z) * k;
    }
    return Math.abs(a) < 1e-6 ? null : { x: x / (3 * a), z: z / (3 * a) };
  }
  autoScale() {
    const f = this.fit, b = this.bounds;
    if (!f || !b?.length) return 1;
    const yaw = this.court.rotation.y, ax = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)), az = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const span = (a) => { const d = b.map(p => p.dot(a)); return Math.max(...d) - Math.min(...d); };
    const k = Math.min(span(ax) * 0.9 / (f.x1 - f.x0), span(az) * 0.9 / (f.z1 - f.z0));
    return Math.max(0.25, Math.min(1, Math.floor(k * 20) / 20));
  }
  /** 'auto' or a fixed scale (remembered on this headset). */
  setFit(mode) { this.fitMode = String(mode); this.save('fit', this.fitMode); this.applyFit(); }
  applyFit() {
    let s = !this.fit ? 1 : this.fitMode === 'auto' ? this.autoScale() : Math.max(0.25, Math.min(1, Number(this.fitMode) || 1));
    if (!Number.isFinite(s)) s = 1;
    if (s === this.fitScale && this.court?.scale.x === s) return;
    this.fitScale = s;
    if (!this.court) return;
    this.court.scale.setScalar(s);
    this.court.updateMatrixWorld(true);
    if (this.align.mode === 'quick') this.place('room size');
    this.onAlignChange?.();
  }
  /** How much floor the game needs, as a court-frame rectangle { x0, x1, z0, z1 }; null: it doesn't shrink. */
  setFitArea(area) { this.fit = area; this.applyFit(); }

  // ---------- tracking ----------
  track(dt) {
    this.court.updateMatrixWorld(true);
    this.hands.forEach((hd, i) => {
      let p = null;
      const h = this.handObjs[i];
      if (hd.src?.hand && h?.joints?.wrist && h.joints['middle-finger-phalanx-proximal']) {
        const w = h.joints.wrist.getWorldPosition(new THREE.Vector3());
        const m = h.joints['middle-finger-phalanx-proximal'].getWorldPosition(new THREE.Vector3());
        if (w.lengthSq() > 0 && m.lengthSq() > 0) p = w.lerp(m, 0.6);   // the palm
      } else if (hd.src && this.grips[i].visible !== false) p = this.grips[i].getWorldPosition(new THREE.Vector3());
      hd.ok = !!p;
      if (this.handModels) this.handModels[i].visible = this.showModels !== false;
      if (this.ctlModels) this.ctlModels[i].visible = this.showModels !== false && !hd.ctlHand;
      this.palms[i].visible = hd.ok && !this.modelShown(i, hd);
      // Lost (a fast throw often outruns hand tracking): keep the recent motion, so letting go now still throws.
      if (!p) { if (!hd.first) hd.lostAt = performance.now(); hd.first = true; return; }
      this.palms[i].position.copy(p);
      this.palms[i].scale.setScalar((hd.flashUntil ?? 0) > performance.now() ? 1 + 0.6 * hd.flashK : 1);   // pulse() on bare hands
      const local = this.court.worldToLocal(p.clone());
      if (hd.first) { hd.prev.copy(local); hd.vel.set(0, 0, 0); hd.first = false; }
      const raw = local.clone().sub(hd.prev).divideScalar(Math.max(dt, 1 / 120));
      hd.vel.lerp(raw, 0.6);
      hd.prev.copy(hd.pos.copy(local));
      const now = performance.now();
      hd.hist.push({ t: now, v: hd.vel.clone() });
      while (hd.hist.length && now - hd.hist[0].t > 160) hd.hist.shift();
    });
    this.handsys.update(dt);
    if (this.makeCtlModels && (this.handsForControllers === false || this.handsys.failed)) this.makeCtlModels();
    if (this.align.mode === 'marks' && this.align.step > 0) {
      const p = this.pointer(this.hands[1].ok ? 1 : 0);
      this.reticle.visible = !!p;
      if (p) this.reticle.position.set(p.x, 0.004, p.z);
    } else this.reticle.visible = false;
  }

  /** Stick walking: left stick slides, right stick snap-turns. It moves the court, not you, so the game
   *  sees ordinary walking. Quick setup only: on floor tapes others share your real room. */
  locomote(dt) {
    if (this.turnFlash > 0) { this.turnFlash -= dt; this.vignette?.kick(1); }
    if (!this.walk || this.align.mode === 'marks' || !this.renderer) return;
    const { head, fwd } = this.headFlat();
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    this.hands.forEach((hd, i) => {
      const src = hd.src, ax = !src || src.hand ? null : src.gamepad?.axes;
      if (!ax || this.hitPanel(i)) return;   // pointing at the panel, the stick scrolls it
      const x = ax[2] || 0, y = ax[3] || 0;
      if (src.handedness === 'left') {
        if (Math.hypot(x, y) < 0.2) return;
        this.vignette?.kick(Math.min(1, Math.hypot(x, y)));
        this.court.position.sub(fwd.clone().multiplyScalar(-y).addScaledVector(right, x).multiplyScalar(this.walkSpeed * dt));
      } else {
        if (Math.abs(x) < 0.3) { hd.turnWas = false; return; }
        if (hd.turnWas || Math.abs(x) < 0.7) return;
        hd.turnWas = true;
        this.turnFlash = 0.18;
        const a = Math.sign(x) * this.snapTurn, rel = this.court.position.clone().sub(head);
        rel.applyAxisAngle(new THREE.Vector3(0, 1, 0), a);
        this.court.position.copy(head).add(rel); this.court.position.y = 0;
        this.court.rotation.y += a;
      }
      this.court.updateMatrixWorld(true);
    });
  }
  /** The panel button: ☰ on the left controller (when the browser passes it on: buttons[7]), or B / Y
   *  (buttons[5]) on either. The grips stay free for games. */
  menuButtons() {
    this.hands.forEach((hd) => {
      const src = hd.src, b = !src || src.hand ? null : src.gamepad?.buttons;
      const down = !!b && !!(b[5]?.pressed || (src.handedness === 'left' && b[7]?.pressed));
      if (down && !hd.menuWas) this.togglePanel();
      hd.menuWas = down;
    });
  }

  /** Head position and level forward direction, in world space. */
  headFlat() {
    const cam = this.renderer.xr.getCamera();
    const head = cam.getWorldPosition(new THREE.Vector3()), fwd = cam.getWorldDirection(new THREE.Vector3());
    fwd.y = 0; if (fwd.lengthSq() < 1e-4) fwd.set(0, 0, -1); fwd.normalize();
    return { head, fwd };
  }
  /** Head pose in court coordinates: [x, y, z, qx, qy, qz, qw]. */
  headPose() {
    const cam = this.renderer.xr.getCamera();
    const p = cam.getWorldPosition(new THREE.Vector3()), q = cam.getWorldQuaternion(new THREE.Quaternion());
    const lp = this.court.worldToLocal(p);
    const cq = this.court.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(q);
    return [lp.x, lp.y, lp.z, cq.x, cq.y, cq.z, cq.w];
  }

  /** A haptic buzz on controller i (no-op on bare hands). */
  pulse(i, strength = 0.6, ms = 40) {
    const hd = this.hands[i], act = hd?.src?.gamepad?.hapticActuators?.[0];
    if (act) { try { act.pulse(strength, ms); } catch {} return; }
    // Bare hands can't buzz: the hand flashes instead, so a pulse is never feedback only controllers get.
    if (hd) { hd.flashUntil = performance.now() + Math.max(90, ms * 2); hd.flashK = Math.min(1, 0.4 + strength); }
  }
  /** The velocity to throw with when hand i lets go: the fastest moment of the last ~0.1 s heading the
   *  way you face, not the release frame itself (people let go late, as the arm is already slowing). */
  throwVel(i, ms = 110) {
    const hd = this.hands[i], now = hd.ok ? performance.now() : (hd.lostAt ?? performance.now());   // lost: the moments before
    const all = hd.hist.filter(s => now - s.t <= ms);
    if (!all.length) return hd.vel.clone();
    const q = this.court.getWorldQuaternion(new THREE.Quaternion()).invert();
    const fwd = this.renderer.xr.getCamera().getWorldDirection(new THREE.Vector3()).applyQuaternion(q).setY(0);
    const ahead = fwd.lengthSq() < 1e-4 ? all : all.filter(s => s.v.dot(fwd) > 0), hs = ahead.length ? ahead : all;
    let k = 0;
    hs.forEach((s, j) => { if (s.v.lengthSq() > hs[k].v.lengthSq()) k = j; });
    const near = hs.slice(Math.max(0, k - 1), k + 2), v = new THREE.Vector3();
    near.forEach(s => v.add(s.v));
    return v.divideScalar(near.length);
  }
  /** Is hand i grabbing? Grip or trigger on a controller; thumb and index pinched on a tracked hand. */
  grabbing(i) {
    const src = this.hands[i].src;
    if (!src) return false;
    if (src.hand) {   // a pinch, or a fist (three fingertips curled to the wrist); a little looser to keep holding
      const j = this.handObjs[i]?.joints, at = (n) => { const o = j?.[n]; return o && o.visible !== false ? o.getWorldPosition(new THREE.Vector3()) : null; };
      const a = at('thumb-tip'), b = at('index-finger-tip'), w = at('wrist');
      const held = !!this.hands[i].held;
      const pinch = !!a && !!b && a.distanceTo(b) < (held ? 0.05 : 0.03);   // tracking jitters a few mm: not too strict
      const curled = w ? ['index-finger-tip', 'middle-finger-tip', 'ring-finger-tip', 'pinky-finger-tip'].filter(n => { const t = at(n); return t && t.distanceTo(w) < (held ? 0.13 : 0.115); }).length : 0;
      return (this.hands[i].held = pinch || curled >= 3);
    }
    const bt = src.gamepad?.buttons;
    return !!(bt?.[1]?.pressed || bt?.[0]?.pressed);
  }
  /** The palm markers' colour, and the hand models' (skin tinted toward it). */
  setPalmColor(hex) { this.palmHex = hex; for (const p of this.palms ?? []) p.material.color.set(hex); this.tinted = [null, null]; this.tintedC = [null, null]; }

  /** Controller and hand models from the WebXR input profiles at path (start({ models }) does this). */
  async loadInputModels(path) {
    this.handsys.setPath(`${path}/generic-hand/`);
    const [{ XRControllerModelFactory }, { XRHandModelFactory }] = await Promise.all([
      import('three/addons/webxr/XRControllerModelFactory.js'), import('three/addons/webxr/XRHandModelFactory.js')]);
    const hmf = new XRHandModelFactory(); hmf.setPath(`${path}/generic-hand/`);
    this.handModels = this.handObjs.map(h => { const m = hmf.createHandModel(h, 'mesh'); h.add(m); return m; });
    // The controllers' own models only when asked for (handsForControllers = false) or when the hand can't load.
    this.makeCtlModels = () => { const cmf = new XRControllerModelFactory(); cmf.setPath(path); this.ctlModels = this.grips.map(g => { const m = cmf.createControllerModel(g); g.add(m); return m; }); this.makeCtlModels = null; };
  }
  /** Is hand i drawn by its model (so its palm marker can hide)? Tints a hand model the palm colour. */
  modelShown(i, hd) {
    if (this.showModels === false) return false;
    if (hd.src?.hand) {
      const m = this.handModels?.[i]; if (!m?.children.length) return false;
      const col = new THREE.Color(this.palmHex ?? 0xffffff).lerp(new THREE.Color(0xf2d6c4), 0.55);   // skin, tinted your colour
      if ((hd.flashUntil ?? 0) > performance.now()) col.lerp(new THREE.Color(0xffffff), 0.7 * hd.flashK);   // pulse() on bare hands: a flash
      const want = col.getHexString();
      if ((this.tinted ??= [null, null])[i] !== want) { this.tinted[i] = want; m.traverse(o => { if (o.material?.color) o.material.color.set('#' + want); }); }
      return true;
    }
    if (hd.ctlHand && this.handsys.rigs[i]?.group.visible) {   // the hand drawn on a controller: the same skin and flash
      const col = new THREE.Color(this.palmHex ?? 0xffffff).lerp(new THREE.Color(0xf2d6c4), 0.55);
      if ((hd.flashUntil ?? 0) > performance.now()) col.lerp(new THREE.Color(0xffffff), 0.7 * hd.flashK);
      const want = col.getHex();
      if ((this.tintedC ??= [null, null])[i] !== want) { this.tintedC[i] = want; this.handsys.rigs[i].tint(want); this.handsys.skin = want; }
      return true;
    }
    return !!this.ctlModels?.[i]?.children.length;
  }

  // ---------- holding things ----------
  /**
   * Put an object in hand i (0 or 1, as kit.hands) in a named grip, which also shapes the hand:
   * 'palm' (bag, ball), 'fingers' (horseshoe, bola, baton), 'pinch' (pong ball, dart, card),
   * 'fist' (bottle, stick, handle: putter, racket, sword, wand) or 'two' (two-handed: the other hand follows
   * along the object). The object turns with the hand. Build it with its origin where the hand holds it
   * and its handle along Y (see docs/hands.md); hand frame: -Z toward the fingers, +Y toward the thumb.
   * With bare hands the object snaps to the tracked joints and the hand's shape is left to tracking.
   * @param {number} i
   * @param {THREE.Object3D} obj
   * @param {'palm'|'fingers'|'pinch'|'fist'|'two'} [pose]
   * @param {object} [o]
   * @param {string} [o.id] what it is, sent to other players as `holding` by poseMsg
   * @param {number[]} [o.offset] [n, y, z] extra offset in the hand frame (n: out from the palm)
   * @param {number[]|THREE.Euler} [o.rot] extra rotation in the hand frame (radians, XYZ)
   * @param {number} [o.ease] seconds to settle into the hand (default 0.09; 0 snaps)
   * @param {THREE.Object3D} [o.parent] where release() puts it back (default: where it came from)
   * @param {string|object} [o.shape] a different hand shape than the grip's ('fist', 'open', { c, tw, tp })
   * @param {number} [o.off] 'two': the other hand's index (default the other one)
   * @param {number[]} [o.axis] 'two': the object's own axis that points at the other hand (default [0, 0, -1])
   */
  hold(i, obj, pose = 'fist', o = {}) { return this.handsys.hold(i, obj, pose, o); }
  /**
   * Let go of what hand i holds. The object goes back to its parent where it is.
   * @returns {{obj, pos, quat, vel, angVel, pose, id}|null} court coordinates; vel is throwVel(i), the same as a throw uses
   */
  release(i, o) { return this.handsys.release(i, o); }
  /** What hand i holds: { obj, pose, id } or null. */
  holding(i) { const h = this.hands[i]?.holding; return h ? { obj: h.obj, pose: h.pose, id: h.id } : null; }
  /** Hand i's shape now: { c: [index, middle, ring, pinky] curls 0..1, tw: thumb over fingers, tp: thumb pinched }. */
  handShape(i) { return this.handsys.shape(i); }
  /** The results podium: kit.podium.show({ places: [{ name, score, colour, model? }], headline }, opts). */
  get podium() { return this._podium ??= new Podium(this); }
  /** Positional sound: kit.spatial.play(buffer, at, opts); see spatial.js. */
  get spatial() { return this._spatial ??= new SpatialAudio(this); }

  /** obj[key] = value for this game only: resetGame() puts the old value back. */
  scoped(obj, key, value) { (this.scopedVals ??= []).push([obj, key, obj[key]]); obj[key] = value; return value; }
  /** A dark game: the kit's own lights at k of their brightness, its floor grid hidden and the sky bg (a colour),
   *  in plain VR only (passthrough keeps the real room). Undone by resetGame(). Returns whether it dimmed. */
  dimWorld(k, bg) {
    if (this.ar || !this.scene) return false;
    for (const o of this.scene.children) if (o.isLight) this.scoped(o, 'intensity', o.intensity * k);
    for (const f of this.floor ?? []) this.scoped(f, 'visible', false);
    if (bg != null) this.scene.background = new THREE.Color(bg);
    return true;
  }

  /** Put back what a game changed on the kit (call when a game ends and another may start). */
  resetGame() {
    this.handsys.releaseAll();
    this._podium?.hide();
    for (const [o, k, v] of (this.scopedVals ?? []).reverse()) o[k] = v;
    this.scopedVals = null;
    if (this.courtSaved && this.court) {   // a game that placed the court itself (placeFor({ own })): back where it was
      this.court.position.copy(this.courtSaved.p); this.court.rotation.copy(this.courtSaved.r); this.court.updateMatrixWorld(true);
    }
    this.courtSaved = null;
    this.placeReq = null;
    this.showModels = undefined;
    this.drift = false;
    this.seatable = false; this.syncSeat();
    this.quickDepth = undefined;
    this.grabMode = false;
    this.walk = false;
    this.setPalmColor(0xffffff);
    if (this.scene) { this.scene.background = this.ar ? null : this.bgDefault ?? null; this.scene.fog = null; }
    for (const f of this.floor ?? []) f.visible = true;
    this.restoreTableBase();
    this.tableTop = null; this.table = null;
    if (this.court) this.court.position.y = 0;
    if (this.fit) this.setFitArea(null);
  }
}
