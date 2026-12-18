import * as THREE from 'three';
import { buildAssistantFigure } from './assistantFigure.js';

/**
 * Three.js scene for the JanVaani assistant stage.
 * Transparent canvas over the CSS aurora, procedural human-like guide,
 * holographic platform, orbital arcs, wave bars, glow sprites and particles.
 * Returns { setState, dispose }.
 */

const VALID_STATES = new Set(['idle', 'listening', 'thinking', 'speaking']);
const TAU = Math.PI * 2;
const TAN_HALF_FOV = Math.tan((34 * Math.PI) / 360); // 0.3057

const PALETTE = {
  idle: 0x5b8cff,
  listening: 0x2dd4bf,
  thinking: 0xa78bfa,
  speaking: 0x38bdf8,
  cyan: 0x22d3ee,
  violet: 0x8b5cf6,
  white: 0xffffff,
};

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

function makeGlowTexture() {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.22, 'rgba(255,255,255,0.72)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.22)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function additiveBasic(color, opacity = 1) {
  return new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
}

export function createAssistantScene(canvas, { initialState = 'idle' } = {}) {
  if (!canvas) throw new Error('Canvas element is required');
  const host = canvas.parentElement || canvas;
  const reducedQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const coarse = window.matchMedia?.('(pointer: coarse)')?.matches ?? false;
  const renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: !coarse,
    powerPreference: 'high-performance',
  });
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 60);
  camera.position.set(0, 0.2, 9);
  const cameraTarget = new THREE.Vector3(0, -0.04, 0);

  const glowTexture = makeGlowTexture();
  const disposables = [];
  const track = (thing) => {
    disposables.push(thing);
    return thing;
  };

  /* ------------------------------ Lights ----------------------------- */
  scene.add(new THREE.HemisphereLight(0xd6e4ff, 0x1b1148, 1.35));
  const keyLight = new THREE.DirectionalLight(0xffffff, 2.7);
  keyLight.position.set(2.6, 4.6, 5.6);
  scene.add(keyLight);
  const fillLight = new THREE.DirectionalLight(0x9fb9ff, 1.15);
  fillLight.position.set(-4.2, 1.8, 3.4);
  scene.add(fillLight);
  const rimViolet = new THREE.PointLight(PALETTE.violet, 85, 18, 2);
  rimViolet.position.set(-3.4, 2.0, -2.4);
  scene.add(rimViolet);
  const rimCyan = new THREE.PointLight(PALETTE.cyan, 65, 18, 2);
  rimCyan.position.set(3.8, 0.6, -2.2);
  scene.add(rimCyan);

  /* ------------------------------ Figure ----------------------------- */
  const fig = buildAssistantFigure();
  scene.add(fig.root);

  const coreLight = new THREE.PointLight(0x6fa8ff, 5, 4.5, 2);
  coreLight.position.set(0, 0.42, 1.0);
  fig.root.add(coreLight);

  /* ----------------------------- Platform ---------------------------- */
  const platform = new THREE.Group();
  platform.position.set(0, -2.0, 0);
  scene.add(platform);

  const disc = new THREE.Mesh(
    track(new THREE.CircleGeometry(1.36, 72)),
    track(new THREE.MeshBasicMaterial({ color: 0x0a123d, transparent: true, opacity: 0.62, depthWrite: false })),
  );
  disc.rotation.x = -Math.PI / 2;
  disc.position.y = -0.03;
  platform.add(disc);

  const outerRingMat = track(additiveBasic(PALETTE.idle, 0.55));
  const outerRing = new THREE.Mesh(track(new THREE.RingGeometry(1.27, 1.325, 96)), outerRingMat);
  outerRing.rotation.x = -Math.PI / 2;
  platform.add(outerRing);

  const innerRingMat = track(additiveBasic(PALETTE.idle, 0.8));
  const innerRing = new THREE.Mesh(track(new THREE.RingGeometry(0.98, 1.035, 96)), innerRingMat);
  innerRing.rotation.x = -Math.PI / 2;
  innerRing.position.y = 0.015;
  platform.add(innerRing);

  const innerRing2Mat = track(additiveBasic(PALETTE.cyan, 0.45));
  const innerRing2 = new THREE.Mesh(track(new THREE.RingGeometry(0.7, 0.722, 96)), innerRing2Mat);
  innerRing2.rotation.x = -Math.PI / 2;
  innerRing2.position.y = 0.025;
  platform.add(innerRing2);

  // Holographic light cone rising from the platform.
  const beamMat = track(additiveBasic(PALETTE.idle, 0.075));
  const beam = new THREE.Mesh(track(new THREE.CylinderGeometry(0.62, 1.18, 1.7, 48, 1, true)), beamMat);
  beam.position.y = 0.86;
  platform.add(beam);

  // Expanding pulse rings.
  const makePulseRing = (opacity) => {
    const mat = track(additiveBasic(PALETTE.idle, opacity));
    const ring = new THREE.Mesh(track(new THREE.RingGeometry(0.97, 1.012, 96)), mat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.04;
    platform.add(ring);
    return { ring, mat };
  };
  const pulseA = makePulseRing(0.2);
  const pulseB = makePulseRing(0.14);

  // Instanced sound-wave bars around the platform.
  const BAR_COUNT = 24;
  const barGeo = track(new THREE.BoxGeometry(0.045, 1, 0.045));
  barGeo.translate(0, 0.5, 0);
  const barMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  const bars = new THREE.InstancedMesh(barGeo, barMat, BAR_COUNT);
  bars.frustumCulled = false;
  platform.add(bars);
  const dummy = new THREE.Object3D();
  const barColor = new THREE.Color();
  for (let i = 0; i < BAR_COUNT; i += 1) {
    const a = (i / BAR_COUNT) * TAU;
    dummy.position.set(Math.sin(a) * 1.15, 0.03, Math.cos(a) * 1.15);
    dummy.rotation.y = a;
    dummy.scale.set(1, 0.12, 1);
    dummy.updateMatrix();
    bars.setMatrixAt(i, dummy.matrix);
    bars.setColorAt(i, barColor.set(PALETTE.idle));
  }
  bars.instanceMatrix.needsUpdate = true;
  bars.instanceColor.needsUpdate = true;

  // Dotted orbit ring (sprites drawn as glowing points).
  const orbit = new THREE.Group();
  platform.add(orbit);
  const orbitCount = 44;
  const orbitPositions = new Float32Array(orbitCount * 3);
  for (let i = 0; i < orbitCount; i += 1) {
    const a = (i / orbitCount) * TAU;
    orbitPositions[i * 3] = Math.sin(a) * 1.58;
    orbitPositions[i * 3 + 1] = 0.085 + Math.sin(i * 1.7) * 0.02;
    orbitPositions[i * 3 + 2] = Math.cos(a) * 1.58;
  }
  const orbitGeo = track(new THREE.BufferGeometry());
  orbitGeo.setAttribute('position', new THREE.BufferAttribute(orbitPositions, 3));
  const orbitMat = track(
    new THREE.PointsMaterial({
      color: 0x9fd8ff,
      size: 0.15,
      map: glowTexture,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
      toneMapped: false,
    }),
  );
  orbit.add(new THREE.Points(orbitGeo, orbitMat));

  // Rotating arc segments.
  const arcRig = new THREE.Group();
  arcRig.position.y = 0.07;
  platform.add(arcRig);
  const arcSpecs = [
    { radius: 1.43, tube: 0.018, arc: Math.PI * 0.62, y: 0.0, mat: track(additiveBasic(PALETTE.idle, 0.65)) },
    { radius: 1.63, tube: 0.014, arc: Math.PI * 0.36, y: 0.16, mat: track(additiveBasic(PALETTE.cyan, 0.5)) },
    { radius: 1.82, tube: 0.011, arc: Math.PI * 0.5, y: -0.24, mat: track(additiveBasic(PALETTE.violet, 0.42)) },
  ];
  arcSpecs.forEach((spec, index) => {
    const geo = track(new THREE.TorusGeometry(spec.radius, spec.tube, 8, 72, spec.arc));
    const mesh = new THREE.Mesh(geo, spec.mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = index * 2.1;
    mesh.position.y = spec.y;
    arcRig.add(mesh);
  });

  // Glow sprites: warm aura behind the guide and floating orbs.
  const auraMat = track(
    new THREE.SpriteMaterial({
      map: glowTexture,
      color: PALETTE.idle,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    }),
  );
  const aura = new THREE.Sprite(auraMat);
  aura.position.set(0, 0.35, -1.7);
  aura.scale.set(4.8, 5.2, 1);
  scene.add(aura);

  const underGlowMat = track(
    new THREE.SpriteMaterial({
      map: glowTexture,
      color: 0x5b8cff,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    }),
  );
  const underGlow = new THREE.Sprite(underGlowMat);
  underGlow.position.set(0, -1.86, 0.05);
  underGlow.scale.set(4.2, 1.35, 1);
  scene.add(underGlow);

  const orbSpecs = [
    { pos: [-2.5, 1.65, -2.8], scale: 1.7, color: PALETTE.violet, opacity: 0.34 },
    { pos: [2.6, 1.15, -2.5], scale: 1.45, color: PALETTE.cyan, opacity: 0.3 },
    { pos: [-2.1, -0.85, -2.2], scale: 1.2, color: PALETTE.idle, opacity: 0.28 },
    { pos: [2.35, -0.55, -2.2], scale: 1.05, color: PALETTE.violet, opacity: 0.26 },
  ];
  const orbs = orbSpecs.map((spec, i) => {
    const mat = track(
      new THREE.SpriteMaterial({
        map: glowTexture,
        color: spec.color,
        transparent: true,
        opacity: spec.opacity,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    );
    const sprite = new THREE.Sprite(mat);
    sprite.position.set(...spec.pos);
    sprite.scale.set(spec.scale, spec.scale, 1);
    sprite.userData.baseY = spec.pos[1];
    sprite.userData.phase = i * 1.7;
    scene.add(sprite);
    return sprite;
  });

  // Ambient particles.
  const PARTICLE_COUNT = 170;
  const particlePositions = new Float32Array(PARTICLE_COUNT * 3);
  const particleColors = new Float32Array(PARTICLE_COUNT * 3);
  const tints = [new THREE.Color(PALETTE.cyan), new THREE.Color(PALETTE.violet), new THREE.Color(PALETTE.white), new THREE.Color(PALETTE.idle)];
  for (let i = 0; i < PARTICLE_COUNT; i += 1) {
    const radius = 1.9 + Math.random() * 2.6;
    const theta = Math.random() * TAU;
    const y = -1.5 + Math.random() * 4.3;
    particlePositions[i * 3] = Math.cos(theta) * radius;
    particlePositions[i * 3 + 1] = y;
    particlePositions[i * 3 + 2] = Math.sin(theta) * radius - 0.9;
    const tint = tints[i % tints.length];
    const brightness = 0.55 + Math.random() * 0.45;
    particleColors[i * 3] = tint.r * brightness;
    particleColors[i * 3 + 1] = tint.g * brightness;
    particleColors[i * 3 + 2] = tint.b * brightness;
  }
  const particleGeo = track(new THREE.BufferGeometry());
  particleGeo.setAttribute('position', new THREE.BufferAttribute(particlePositions, 3));
  particleGeo.setAttribute('color', new THREE.BufferAttribute(particleColors, 3));
  const particleMat = track(
    new THREE.PointsMaterial({
      size: 0.085,
      map: glowTexture,
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
      toneMapped: false,
    }),
  );
  const particles = new THREE.Points(particleGeo, particleMat);
  scene.add(particles);

  // Small twinkling close stars.
  const STAR_COUNT = 36;
  const starPositions = new Float32Array(STAR_COUNT * 3);
  for (let i = 0; i < STAR_COUNT; i += 1) {
    starPositions[i * 3] = (Math.random() - 0.5) * 6.4;
    starPositions[i * 3 + 1] = -1.4 + Math.random() * 4.2;
    starPositions[i * 3 + 2] = -1.2 - Math.random() * 2.6;
  }
  const starGeo = track(new THREE.BufferGeometry());
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
  const starMat = track(
    new THREE.PointsMaterial({
      color: 0xbfe3ff,
      size: 0.11,
      map: glowTexture,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
      toneMapped: false,
    }),
  );
  const stars = new THREE.Points(starGeo, starMat);
  scene.add(stars);

  /* ------------------------------ State ------------------------------ */
  const runtime = {
    state: VALID_STATES.has(initialState) ? initialState : 'idle',
    accent: new THREE.Color(PALETTE[VALID_STATES.has(initialState) ? initialState : 'idle']),
    targetAccent: new THREE.Color(PALETTE[VALID_STATES.has(initialState) ? initialState : 'idle']),
    mouthOpen: 0.05,
    amp: 0.16,
    barSpeed: 1.3,
    blinkAt: 1.6 + Math.random() * 2.2,
    blinkStart: -10,
    intro: 0,
    elapsed: 0,
    pointerX: 0,
    pointerY: 0,
    lastStateAt: -10,
  };

  let baseDistance = 7.2;
  let reduced = reducedQuery?.matches ?? false;

  function resize() {
    const width = Math.max(1, host.clientWidth || canvas.clientWidth || 600);
    const height = Math.max(1, host.clientHeight || canvas.clientHeight || 600);
    const dpr = Math.min(window.devicePixelRatio || 1, coarse ? 1.75 : 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    // Frame the whole character between the status pills (top) and the hint
    // bar (bottom): reserve ~128px for those overlays and fill ~94% of the
    // remaining height. Also guarantee a little horizontal breathing room.
    const FIGURE_HEIGHT = 3.85;
    const usable = Math.max(0.5, (height - 128) / height) * 0.94;
    const verticalFit = FIGURE_HEIGHT / (2 * TAN_HALF_FOV * usable);
    const horizontalFit = 2.05 / (TAN_HALF_FOV * camera.aspect);
    baseDistance = Math.max(8.2, verticalFit, horizontalFit);
  }

  /* ---------------------------- Animation ---------------------------- */
  const tmpColor = new THREE.Color();
  const white = new THREE.Color(0xffffff);
  let rafId = 0;
  let lastNow = 0;
  let onScreen = true;
  let disposed = false;

  const damp = (current, target, lambda, dt) => current + (target - current) * (1 - Math.exp(-lambda * dt));

  function setArm(arm, target, dt) {
    const k = 1 - Math.exp(-5.2 * dt);
    arm.shoulder.rotation.z += (target.sz - arm.shoulder.rotation.z) * k;
    arm.shoulder.rotation.x += (target.sx - arm.shoulder.rotation.x) * k;
    arm.forearm.rotation.x += (target.fx - arm.forearm.rotation.x) * k;
    arm.forearm.rotation.z += (target.fz - arm.forearm.rotation.z) * k;
  }

  function frame(now) {
    rafId = 0;
    if (disposed) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000 || 0.016));
    lastNow = now;
    runtime.elapsed += dt;
    const t = runtime.elapsed * (reduced ? 0.4 : 1);
    const st = runtime.state;
    const motion = reduced ? 0.35 : 1;

    // Accent colour eases toward the state colour.
    runtime.accent.lerp(runtime.targetAccent, 1 - Math.exp(-4 * dt));

    /* camera: intro zoom, pointer parallax, responsive framing */
    runtime.intro = Math.min(1, runtime.intro + dt / (reduced ? 0.25 : 1.8));
    const intro = 1 - Math.pow(1 - runtime.intro, 3);
    const px = runtime.pointerX;
    const py = runtime.pointerY;
    const camX = px * 0.55;
    const camY = 0.2 - py * 0.26 + (1 - intro) * 0.35;
    const camZ = baseDistance + (1 - intro) * 2.4;
    camera.position.set(camX, camY, camZ);
    camera.lookAt(cameraTarget.x + px * 0.06, cameraTarget.y + py * 0.04, cameraTarget.z);

    /* figure: bob, breathing, head, eyes, mouth */
    fig.root.position.y = Math.sin(t * 1.45) * 0.035 * motion;
    const breathe = 1 + Math.sin(t * 1.8) * 0.006 * motion;
    fig.torso.scale.set(breathe, 1, breathe);

    const headTargetY =
      px * 0.34 +
      motion *
        ((st === 'idle' ? Math.sin(t * 0.35) * 0.07 : 0) +
          (st === 'listening' ? Math.sin(t * 0.9) * 0.06 : 0) +
          (st === 'thinking' ? -0.08 + Math.sin(t * 1.3) * 0.03 : 0) +
          (st === 'speaking' ? Math.sin(t * 2.3) * 0.05 : 0));
    const headTargetX =
      -py * 0.16 +
      motion *
        ((st === 'thinking' ? -0.08 : 0) +
          (st === 'listening' ? 0.045 : 0) +
          (st === 'speaking' ? Math.sin(t * 3.8) * 0.03 : 0) +
          (st === 'idle' ? Math.sin(t * 0.6) * 0.015 : 0));
    const headTargetZ =
      motion *
      (st === 'listening'
        ? 0.105 + Math.sin(t * 1.1) * 0.02
        : st === 'thinking'
          ? -0.075
          : st === 'speaking'
            ? Math.sin(t * 2.2) * 0.035
            : Math.sin(t * 0.55) * 0.02);
    fig.head.rotation.y = damp(fig.head.rotation.y, headTargetY, 5, dt);
    fig.head.rotation.x = damp(fig.head.rotation.x, headTargetX, 5, dt);
    fig.head.rotation.z = damp(fig.head.rotation.z, headTargetZ, 4.5, dt);
    fig.head.position.y = 1.07 + Math.sin(t * 1.45 + 0.4) * 0.012 * motion;

    // Blink (automatic; eyes squash vertically for ~0.16s).
    if (t > runtime.blinkAt) {
      runtime.blinkStart = t;
      runtime.blinkAt = t + 2.3 + Math.random() * 3.1;
    }
    const sinceBlink = t - runtime.blinkStart;
    let eyeOpen = 1;
    if (sinceBlink >= 0 && sinceBlink < 0.17) {
      eyeOpen = Math.max(0.1, Math.abs(Math.cos((sinceBlink / 0.17) * Math.PI)));
    }
    // Eyes look slightly toward the pointer.
    const lookX = px * 0.035;
    const lookY = -py * 0.02;
    fig.eyeL.position.x = -0.19 + lookX;
    fig.eyeR.position.x = 0.19 + lookX;
    fig.eyeL.position.y = 0.075 + lookY;
    fig.eyeR.position.y = 0.075 + lookY;
    fig.eyeL.scale.y = eyeOpen;
    fig.eyeR.scale.y = eyeOpen;

    const browLift = motion * (st === 'listening' ? 0.04 : st === 'thinking' ? 0.048 + Math.sin(t * 2.4) * 0.008 : st === 'speaking' ? 0.028 : 0.008 + Math.sin(t * 0.9) * 0.004);
    fig.browL.position.y = damp(fig.browL.position.y, 0.25 + browLift, 7, dt);
    fig.browR.position.y = damp(fig.browR.position.y, 0.25 + browLift, 7, dt);

    // Mouth opening: speech-like syllables while speaking.
    let mouthTarget = 0.05;
    if (st === 'speaking') {
      const syllable = Math.abs(Math.sin(t * 8.4) * 0.62 + Math.sin(t * 12.7 + 1.1) * 0.32);
      const envelope = 0.62 + 0.38 * Math.sin(t * 2.6 + 0.3);
      mouthTarget = clamp(0.14 + syllable * envelope * 1.08, 0, 1);
    } else if (st === 'listening') {
      mouthTarget = 0.11 + Math.sin(t * 2.3) * 0.025 * motion;
    } else if (st === 'thinking') {
      mouthTarget = 0.065 + Math.sin(t * 1.7) * 0.03 * motion;
    } else {
      mouthTarget = 0.05 + Math.max(0, Math.sin(t * 0.8)) * 0.025 * motion;
    }
    runtime.mouthOpen = damp(runtime.mouthOpen, mouthTarget, 18, dt);
    const open = runtime.mouthOpen;
    const mouth = fig.mouth;
    mouth.cavity.scale.set(1.02 + open * 0.05, 0.1 + open * 0.95, 0.3);
    mouth.upperLip.position.y = 0.028 + open * 0.05;
    mouth.lowerLip.position.y = -0.028 - open * 0.06;
    mouth.smile.visible = open < 0.24;

    /* arms: state-specific gestures */
    let right;
    let left;
    if (st === 'speaking') {
      right = {
        sz: 0.62 + Math.sin(t * 2.6) * 0.11 * motion,
        sx: -0.32,
        fx: -1.42 + Math.sin(t * 2.9 + 0.5) * 0.2 * motion,
        fz: 0.2,
      };
      left = {
        sz: -(0.42 + Math.sin(t * 2.2 + 1.2) * 0.09 * motion),
        sx: -0.18,
        fx: -0.92 + Math.sin(t * 2.4) * 0.15 * motion,
        fz: -0.18,
      };
    } else if (st === 'thinking') {
      right = { sz: -0.26, sx: -0.18, fx: -1.85 + Math.sin(t * 1.9) * 0.04 * motion, fz: -0.15 };
      left = { sz: -0.24 - Math.sin(t * 1.2) * 0.02 * motion, sx: 0.05, fx: -0.24, fz: -0.04 };
    } else if (st === 'listening') {
      right = { sz: 0.36, sx: -0.12, fx: -0.86 + Math.sin(t * 2.2) * 0.04 * motion, fz: 0.14 };
      left = { sz: -0.24 - Math.sin(t * 1.2) * 0.02 * motion, sx: 0.05, fx: -0.24, fz: -0.04 };
    } else {
      right = {
        sz: 0.25 + Math.sin(t * 1.2) * 0.03 * motion,
        sx: 0.05,
        fx: -0.22 + Math.sin(t * 1.4) * 0.04 * motion,
        fz: 0.04 + Math.sin(t * 1.1) * 0.02 * motion,
      };
      left = {
        sz: -0.25 - Math.sin(t * 1.2 + 0.8) * 0.03 * motion,
        sx: 0.05,
        fx: -0.22 - Math.sin(t * 1.4 + 0.8) * 0.04 * motion,
        fz: -0.04 - Math.sin(t * 1.1 + 0.8) * 0.02 * motion,
      };
    }
    setArm(fig.armR, right, dt);
    setArm(fig.armL, left, dt);

    /* platform: accent, rings, bars, pulses, orbit, arcs */
    const accent = runtime.accent;
    const thinkingBoost = st === 'thinking' ? 1 : 0;
    outerRingMat.color.copy(accent);
    innerRingMat.color.copy(accent).lerp(white, 0.18);
    innerRing2Mat.color.copy(accent).lerp(white, 0.35);
    beamMat.color.copy(accent);
    beamMat.opacity = (st === 'speaking' ? 0.11 : st === 'listening' ? 0.095 : 0.075) + Math.sin(t * 2.1) * 0.012 * motion;
    arcSpecs[0].mat.color.copy(accent).lerp(white, 0.1);
    arcSpecs[1].mat.color.copy(accent).lerp(new THREE.Color(PALETTE.cyan), 0.5);
    arcSpecs[2].mat.color.copy(accent).lerp(new THREE.Color(PALETTE.violet), 0.5);
    auraMat.color.copy(accent);
    auraMat.opacity = 0.36 + open * 0.14 + Math.sin(t * 1.6) * 0.03 * motion;
    underGlowMat.color.copy(accent);

    // Core medallion glows in the accent colour.
    fig.coreMat.emissive.copy(accent);
    fig.coreMat.emissiveIntensity = 2.0 + open * 1.5 + Math.sin(t * 3.1) * 0.25 * motion;
    coreLight.color.copy(accent);
    coreLight.intensity = 4.2 + open * 3.2 + (st === 'speaking' ? 1.5 : 0);

    const spin =
      (st === 'thinking' ? 1.35 : st === 'listening' ? 0.55 : st === 'speaking' ? 0.7 : 0.26) *
      (reduced ? 0.35 : 1);
    arcRig.rotation.y += dt * spin * 0.9;
    orbit.rotation.y -= dt * spin * 0.55;
    particles.rotation.y += dt * 0.028 * (reduced ? 0.3 : 1);
    particles.position.y = Math.sin(t * 0.5) * 0.08 * motion;
    stars.rotation.y = Math.sin(t * 0.12) * 0.06 * motion;
    starMat.opacity = 0.62 + Math.sin(t * 1.9) * 0.16 * motion;
    orbs.forEach((orb) => {
      orb.position.y = orb.userData.baseY + Math.sin(t * 0.8 + orb.userData.phase) * 0.12 * motion;
    });

    // Wave bars respond to state and speech mouth movement.
    const ampTarget =
      st === 'speaking'
        ? 0.68 + open * 0.72
        : st === 'thinking'
          ? 0.42 + thinkingBoost * 0.04
          : st === 'listening'
            ? 0.3
            : 0.16;
    const speedTarget = st === 'speaking' ? 6.4 : st === 'thinking' ? 4.0 : st === 'listening' ? 2.6 : 1.3;
    runtime.amp = damp(runtime.amp, ampTarget, 6, dt);
    runtime.barSpeed = damp(runtime.barSpeed, speedTarget, 4, dt);
    for (let i = 0; i < BAR_COUNT; i += 1) {
      const a = (i / BAR_COUNT) * TAU;
      const wave = 0.5 + 0.5 * Math.sin(t * runtime.barSpeed + i * 0.85);
      const shimmer = 0.5 + 0.5 * Math.sin(t * runtime.barSpeed * 1.7 + i * 1.9);
      const h = 0.07 + runtime.amp * (0.22 + 0.56 * wave + 0.22 * shimmer);
      dummy.position.set(Math.sin(a) * 1.15, 0.03, Math.cos(a) * 1.15);
      dummy.rotation.set(0, a, 0);
      dummy.scale.set(1, h, 1);
      dummy.updateMatrix();
      bars.setMatrixAt(i, dummy.matrix);
      barColor.copy(accent).lerp(white, clamp(h * 0.42, 0, 0.55));
      bars.setColorAt(i, barColor);
    }
    bars.instanceMatrix.needsUpdate = true;
    bars.instanceColor.needsUpdate = true;

    // Pulse rings expand and fade.
    const pulseStrength = st === 'speaking' ? 0.55 + open * 0.3 : st === 'listening' ? 0.36 : st === 'thinking' ? 0.22 : 0.12;
    const pulseSpeed = st === 'speaking' ? 0.72 : st === 'thinking' ? 0.5 : 0.36;
    [
      [pulseA, 0],
      [pulseB, 0.5],
    ].forEach(([pulse, offset]) => {
      const phase = (t * pulseSpeed + offset) % 1;
      const scale = 1 + phase * 1.32;
      pulse.ring.scale.set(scale, scale, 1);
      pulse.mat.color.copy(accent);
      pulse.mat.opacity = Math.pow(1 - phase, 2) * pulseStrength;
    });

    // Subtle interplay between accent point lights and state.
    rimViolet.intensity = 80 + (st === 'thinking' ? 25 : 0) + Math.sin(t * 1.3) * 6;
    rimCyan.intensity = 62 + (st === 'speaking' ? 18 : st === 'listening' ? 12 : 0) + Math.sin(t * 1.7 + 1) * 5;

    renderer.render(scene, camera);
    rafId = requestAnimationFrame(frame);
  }

  const startLoop = () => {
    if (disposed || rafId) return;
    lastNow = performance.now();
    rafId = requestAnimationFrame(frame);
  };
  const stopLoop = () => {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
  };
  const syncLoop = () => {
    if (disposed) return;
    if (onScreen && !document.hidden) startLoop();
    else stopLoop();
  };

  /* --------------------------- Events / APIs -------------------------- */
  const onPointerMove = (event) => {
    if (event.pointerType === 'touch') return;
    runtime.pointerX = clamp((event.clientX / window.innerWidth) * 2 - 1, -1, 1);
    runtime.pointerY = clamp((event.clientY / window.innerHeight) * 2 - 1, -1, 1);
  };
  const onPointerLeave = () => {
    runtime.pointerX = 0;
    runtime.pointerY = 0;
  };
  const onVisibility = () => syncLoop();
  const onReducedChange = (event) => {
    reduced = event.matches;
  };

  window.addEventListener('pointermove', onPointerMove, { passive: true });
  document.addEventListener('pointerleave', onPointerLeave);
  document.addEventListener('visibilitychange', onVisibility);
  reducedQuery?.addEventListener?.('change', onReducedChange);

  const resizeObserver =
    typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => {
          resize();
        })
      : null;
  resizeObserver?.observe(host);
  window.addEventListener('resize', resize);

  let intersectionObserver = null;
  if (typeof IntersectionObserver !== 'undefined') {
    intersectionObserver = new IntersectionObserver(
      (entries) => {
        onScreen = entries.some((entry) => entry.isIntersecting);
        syncLoop();
      },
      { threshold: 0.02 },
    );
    intersectionObserver.observe(canvas);
  }

  resize();
  syncLoop();

  return {
    setState(nextState) {
      if (!VALID_STATES.has(nextState) || nextState === runtime.state) return;
      runtime.state = nextState;
      runtime.targetAccent.set(PALETTE[nextState]);
      runtime.lastStateAt = runtime.elapsed;
      if (nextState === 'speaking') runtime.mouthOpen = Math.max(runtime.mouthOpen, 0.25);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      stopLoop();
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerleave', onPointerLeave);
      document.removeEventListener('visibilitychange', onVisibility);
      reducedQuery?.removeEventListener?.('change', onReducedChange);
      window.removeEventListener('resize', resize);
      resizeObserver?.disconnect();
      intersectionObserver?.disconnect();
      scene.traverse((object) => {
        if (object.geometry) object.geometry.dispose();
        const material = object.material;
        if (material) {
          (Array.isArray(material) ? material : [material]).forEach((m) => m.dispose());
        }
      });
      disposables.forEach((item) => item.dispose?.());
      glowTexture.dispose();
      renderer.dispose();
      try {
        renderer.forceContextLoss();
      } catch {
        /* ignore */
      }
    },
  };
}
