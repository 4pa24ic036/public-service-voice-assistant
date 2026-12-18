import * as THREE from 'three';

/**
 * Builds "Sahayak", the stylised human-like guide, entirely from Three.js
 * primitives: indigo hair bun and gold hairband, expressive face with
 * blinkable eyes and a viseme mouth, royal-blue jacket, ivory blouse, gold
 * saree drape and a glowing chest medallion.
 *
 * Returns references the scene animates (eyes, brows, mouth, arms, core).
 */
export function buildAssistantFigure() {
  const materials = [];
  const track = (mat) => {
    materials.push(mat);
    return mat;
  };

  const skinMat = track(new THREE.MeshStandardMaterial({ color: 0xf2b48f, roughness: 0.62, metalness: 0.02 }));
  const noseMat = track(new THREE.MeshStandardMaterial({ color: 0xe9a37f, roughness: 0.65 }));
  const hairMat = track(new THREE.MeshStandardMaterial({ color: 0x1b163d, roughness: 0.38, metalness: 0.32 }));
  const jacketMat = track(new THREE.MeshStandardMaterial({ color: 0x2f52e8, roughness: 0.44, metalness: 0.2 }));
  const drapeMat = track(new THREE.MeshStandardMaterial({ color: 0x1d2f96, roughness: 0.5, metalness: 0.25 }));
  const ivoryMat = track(new THREE.MeshStandardMaterial({ color: 0xf7f2ff, roughness: 0.7 }));
  const goldMat = track(new THREE.MeshStandardMaterial({ color: 0xf7c65a, roughness: 0.26, metalness: 0.88, emissive: 0x4a2c00, emissiveIntensity: 0.35 }));
  const goldSoftMat = track(new THREE.MeshStandardMaterial({ color: 0xffd57a, roughness: 0.35, metalness: 0.7, emissive: 0x5a3600, emissiveIntensity: 0.3 }));
  const eyeWhiteMat = track(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.22 }));
  const irisMat = track(new THREE.MeshStandardMaterial({ color: 0x2f7df6, roughness: 0.25, emissive: 0x1d4ed8, emissiveIntensity: 0.55 }));
  const pupilMat = track(new THREE.MeshStandardMaterial({ color: 0x0b1020, roughness: 0.3 }));
  const browMat = track(new THREE.MeshStandardMaterial({ color: 0x1b163d, roughness: 0.5 }));
  const lipMat = track(new THREE.MeshStandardMaterial({ color: 0xb84a67, roughness: 0.48 }));
  const cavityMat = track(new THREE.MeshStandardMaterial({ color: 0x3b0f1f, roughness: 0.85 }));
  const blushMat = track(new THREE.MeshBasicMaterial({ color: 0xff8fa3, transparent: true, opacity: 0.3, depthWrite: false }));
  const coreMat = track(new THREE.MeshStandardMaterial({ color: 0x9fe8ff, roughness: 0.2, metalness: 0.1, emissive: 0x5b8cff, emissiveIntensity: 2.2 }));

  const root = new THREE.Group();
  root.name = 'Sahayak';

  const mesh = (geometry, material, position, scale, rotation) => {
    const m = new THREE.Mesh(geometry, material);
    if (position) m.position.set(...position);
    if (scale) m.scale.set(...scale);
    if (rotation) m.rotation.set(...rotation);
    return m;
  };

  /* ------------------------------ Torso ------------------------------ */
  const torso = new THREE.Group();
  root.add(torso);

  const bodyCurve = new THREE.SplineCurve([
    new THREE.Vector2(0.3, -1.34),
    new THREE.Vector2(0.43, -1.24),
    new THREE.Vector2(0.4, -0.86),
    new THREE.Vector2(0.35, -0.46),
    new THREE.Vector2(0.4, -0.08),
    new THREE.Vector2(0.5, 0.22),
    new THREE.Vector2(0.55, 0.42),
    new THREE.Vector2(0.46, 0.56),
    new THREE.Vector2(0.22, 0.65),
    new THREE.Vector2(0.1, 0.68),
  ]);
  const bodyGeo = new THREE.LatheGeometry(bodyCurve.getPoints(40), 56);
  torso.add(mesh(bodyGeo, jacketMat));

  // Flared holographic saree drape below the waist.
  const skirtGeo = new THREE.CylinderGeometry(0.36, 0.63, 0.64, 48, 1, true);
  torso.add(mesh(skirtGeo, drapeMat, [0, -1.64, 0]));
  const hemGeo = new THREE.TorusGeometry(0.635, 0.028, 10, 72);
  const hem = mesh(hemGeo, goldSoftMat, [0, -1.95, 0], null, [Math.PI / 2, 0, 0]);
  torso.add(hem);

  // Ivory blouse panel peeking from the jacket.
  torso.add(mesh(new THREE.SphereGeometry(1, 28, 22), ivoryMat, [0, 0.3, 0.4], [0.24, 0.36, 0.12]));
  // Collar wings.
  torso.add(mesh(new THREE.BoxGeometry(0.07, 0.26, 0.05), ivoryMat, [-0.13, 0.57, 0.385], null, [0.2, 0.15, 0.55]));
  torso.add(mesh(new THREE.BoxGeometry(0.07, 0.26, 0.05), ivoryMat, [0.13, 0.57, 0.385], null, [0.2, -0.15, -0.55]));

  // Gold saree pallu: across the torso and draped over the shoulder.
  const sashPath = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.4, 0.57, 0.22),
    new THREE.Vector3(-0.18, 0.38, 0.5),
    new THREE.Vector3(0.14, 0.12, 0.47),
    new THREE.Vector3(0.35, -0.22, 0.36),
    new THREE.Vector3(0.43, -0.62, 0.26),
    new THREE.Vector3(0.44, -1.02, 0.22),
  ]);
  torso.add(mesh(new THREE.TubeGeometry(sashPath, 56, 0.062, 12, false), goldMat));
  const palluPath = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.42, 0.55, 0.08),
    new THREE.Vector3(-0.5, 0.3, 0.22),
    new THREE.Vector3(-0.52, -0.1, 0.2),
    new THREE.Vector3(-0.5, -0.66, 0.17),
    new THREE.Vector3(-0.49, -1.25, 0.2),
    new THREE.Vector3(-0.5, -1.72, 0.25),
  ]);
  torso.add(mesh(new THREE.TubeGeometry(palluPath, 64, 0.072, 12, false), goldMat));
  // Fine trim along the pallu edge.
  torso.add(mesh(new THREE.TubeGeometry(palluPath, 64, 0.026, 8, false), goldSoftMat, [0.065, 0, 0.03]));

  // Glowing chest medallion (colour follows the assistant state).
  torso.add(mesh(new THREE.TorusGeometry(0.105, 0.024, 12, 40), goldMat, [0, 0.42, 0.515]));
  const core = mesh(new THREE.SphereGeometry(0.072, 24, 18), coreMat, [0, 0.42, 0.525]);
  torso.add(core);
  torso.add(mesh(new THREE.TorusGeometry(0.3, 0.018, 8, 48), goldSoftMat, [0, -0.5, 0.0], [1, 1, 1], [Math.PI / 2 + 0.08, 0, 0]));

  // Neck.
  torso.add(mesh(new THREE.CylinderGeometry(0.14, 0.17, 0.26, 24), skinMat, [0, 0.71, 0]));
  torso.add(mesh(new THREE.TorusGeometry(0.17, 0.022, 10, 32), goldSoftMat, [0, 0.62, 0.02], null, [Math.PI / 2 - 0.35, 0, 0]));

  /* ------------------------------- Head ------------------------------ */
  const head = new THREE.Group();
  head.position.set(0, 1.07, 0.02);
  root.add(head);

  head.add(mesh(new THREE.SphereGeometry(0.5, 48, 36), skinMat, [0, 0, 0], [1, 1.1, 0.96]));

  // Hair cap, side-swept fringe and bun.
  const hairCap = mesh(
    new THREE.SphereGeometry(0.532, 48, 36, 0, Math.PI * 2, 0, Math.PI * 0.43),
    hairMat,
    [0, 0.03, -0.025],
    [1.02, 1.12, 1.02],
  );
  head.add(hairCap);
  head.add(mesh(new THREE.SphereGeometry(0.535, 40, 30), hairMat, [0, 0.06, -0.16], [1.0, 1.04, 0.82]));
  head.add(mesh(new THREE.SphereGeometry(0.3, 32, 24), hairMat, [0, 0.47, -0.45], [1.12, 0.98, 1.0]));
  head.add(mesh(new THREE.TorusGeometry(0.22, 0.045, 12, 36), goldMat, [0, 0.335, -0.38], null, [Math.PI / 2 + 0.55, 0, 0]));
  head.add(mesh(new THREE.SphereGeometry(0.44, 32, 24), hairMat, [0.07, 0.3, 0.37], [1.05, 0.36, 0.6], [0.15, 0, -0.24]));
  // Gold hairband arcing over the crown.
  head.add(mesh(new THREE.TorusGeometry(0.545, 0.034, 12, 72, Math.PI), goldMat, [0, 0.025, 0.03], [1, 1.12, 1]));

  // Ears and jhumka earrings.
  for (const side of [-1, 1]) {
    head.add(mesh(new THREE.SphereGeometry(0.09, 18, 14), skinMat, [side * 0.492, -0.02, 0.0], [0.75, 1.35, 0.9]));
    head.add(mesh(new THREE.SphereGeometry(0.05, 18, 14), goldMat, [side * 0.505, -0.15, 0.02]));
    head.add(mesh(new THREE.SphereGeometry(0.036, 16, 12), goldSoftMat, [side * 0.512, -0.26, 0.03]));
    head.add(mesh(new THREE.TorusGeometry(0.055, 0.016, 8, 24), goldMat, [side * 0.512, -0.27, 0.03]));
  }

  // Eyes.
  const makeEye = (x) => {
    const eye = new THREE.Group();
    eye.position.set(x, 0.075, 0.44);
    eye.add(mesh(new THREE.SphereGeometry(1, 24, 18), eyeWhiteMat, [0, 0, 0], [0.105, 0.128, 0.052]));
    eye.add(mesh(new THREE.SphereGeometry(1, 22, 16), irisMat, [0, 0, 0.04], [0.066, 0.074, 0.03]));
    eye.add(mesh(new THREE.SphereGeometry(1, 18, 14), pupilMat, [0, 0, 0.058], [0.034, 0.04, 0.022]));
    eye.add(mesh(new THREE.SphereGeometry(0.016, 12, 10), eyeWhiteMat, [0.022, 0.028, 0.078]));
    eye.add(mesh(new THREE.SphereGeometry(0.008, 10, 8), eyeWhiteMat, [-0.018, -0.02, 0.078]));
    head.add(eye);
    return eye;
  };
  const eyeL = makeEye(-0.19);
  const eyeR = makeEye(0.19);

  // Brows (animated when listening, thinking or greeting).
  const browGeo = new THREE.CapsuleGeometry(0.022, 0.15, 4, 12);
  const browL = mesh(browGeo, browMat, [-0.19, 0.25, 0.405], null, [0, 0, Math.PI / 2 + 0.12]);
  const browR = mesh(browGeo, browMat, [0.19, 0.25, 0.405], null, [0, 0, Math.PI / 2 - 0.12]);
  head.add(browL, browR);

  // Nose and cheeks.
  head.add(mesh(new THREE.SphereGeometry(0.06, 20, 16), noseMat, [0, -0.035, 0.478], [0.85, 1.15, 1]));
  for (const side of [-1, 1]) {
    const blush = mesh(new THREE.CircleGeometry(0.095, 24), blushMat, [side * 0.3, -0.075, 0.388], null, [-0.08, side * 0.58, 0]);
    head.add(blush);
  }

  // Mouth with animated opening and smile line.
  const mouth = new THREE.Group();
  mouth.position.set(0, -0.205, 0.447);
  const cavity = mesh(new THREE.SphereGeometry(0.1, 24, 16), cavityMat, [0, 0, 0.012], [1.02, 0.1, 0.3]);
  const upperLip = mesh(new THREE.SphereGeometry(1, 20, 12), lipMat, [0, 0.028, 0.04], [0.12, 0.026, 0.032]);
  const lowerLip = mesh(new THREE.SphereGeometry(1, 20, 12), lipMat, [0, -0.028, 0.04], [0.108, 0.03, 0.032]);
  const smile = mesh(new THREE.TorusGeometry(0.118, 0.017, 8, 28, Math.PI), lipMat, [0, 0.045, 0.042], [1, 0.55, 0.8], [0, 0, Math.PI]);
  mouth.add(cavity, upperLip, lowerLip, smile);
  head.add(mouth);

  /* ------------------------------- Arms ------------------------------ */
  const makeArm = (side) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.55, 0.445, 0.0);
    root.add(shoulder);

    shoulder.add(mesh(new THREE.SphereGeometry(0.145, 24, 18), jacketMat));
    shoulder.add(mesh(new THREE.CylinderGeometry(0.125, 0.105, 0.58, 20), jacketMat, [0, -0.29, 0]));
    // Gold sleeve trim.
    shoulder.add(mesh(new THREE.TorusGeometry(0.112, 0.02, 8, 28), goldSoftMat, [0, -0.55, 0], null, [Math.PI / 2, 0, 0]));

    const forearm = new THREE.Group();
    forearm.position.set(0, -0.56, 0);
    shoulder.add(forearm);

    forearm.add(mesh(new THREE.CylinderGeometry(0.1, 0.082, 0.5, 20), jacketMat, [0, -0.25, 0]));
    forearm.add(mesh(new THREE.TorusGeometry(0.092, 0.024, 10, 28), goldMat, [0, -0.455, 0], null, [Math.PI / 2, 0, 0]));
    forearm.add(mesh(new THREE.TorusGeometry(0.085, 0.018, 8, 28), goldSoftMat, [0, -0.5, 0], null, [Math.PI / 2, 0, 0]));
    forearm.add(mesh(new THREE.SphereGeometry(0.125, 24, 18), skinMat, [0, -0.59, 0.01], [0.88, 1.15, 0.72]));
    // Thumb hint.
    forearm.add(mesh(new THREE.SphereGeometry(0.05, 16, 12), skinMat, [side * -0.085, -0.55, 0.055], [0.8, 1.2, 0.8], [0, 0, side * 0.5]));

    return { shoulder, forearm, side };
  };
  const armR = makeArm(1);
  const armL = makeArm(-1);

  return {
    root,
    torso,
    head,
    eyeL,
    eyeR,
    browL,
    browR,
    mouth: { group: mouth, cavity, upperLip, lowerLip, smile },
    armR,
    armL,
    coreMat,
    core,
    materials,
  };
}
