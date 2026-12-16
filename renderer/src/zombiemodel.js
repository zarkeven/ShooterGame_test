// Zombie model and its animation (Zombies mode). Built like models.js buildSoldier (same userData parts: body, legs,
// torso, head, arms, legL, legR, vest, shirt), so RemotePlayer's walk cycle and the ragdolls (ragdoll.js) work on it
// unchanged. No gun: both arms reach forward, and a swipe (snapshot `a` = 1 while a zombie winds up) throws them.
// Looks vary by player id (rags, skin, hair), so every client sees the same zombie the same way.
import * as THREE from './three.js';
import { mat } from './models.js';

const boxGeo = new THREE.BoxGeometry(1, 1, 1);
function box(parent, w, h, d, x, y, z, color, o = {}) {
  const m = new THREE.Mesh(boxGeo, o.material || mat(color, { rough: 0.92, metal: 0 }));
  m.scale.set(w, h, d); m.position.set(x, y, z);
  if (o.rx || o.ry || o.rz) m.rotation.set(o.rx || 0, o.ry || 0, o.rz || 0);
  m.castShadow = true;
  parent.add(m);
  return m;
}

const SKINS = [0x9aae84, 0xa6b090, 0x8c9f7c, 0xb4b69a];
const SHIRTS = [0x5a4a3a, 0x3d4a5a, 0x6b5b4b, 0x4a5a4a, 0x7a6e5e, 0x5c3a3a];
const PANTS = [0x3a3a40, 0x4a3f33, 0x2f3a2f, 0x40382f];
const BLOOD = 0x4e1410, HAIR = 0x2a241e;
const eyeMat = new THREE.MeshStandardMaterial({ color: 0xffd27a, emissive: 0xffb43a, emissiveIntensity: 2.2, roughness: 0.5 });
const hash = (n) => { let h = (n * 2654435761) >>> 0; return () => ((h = (h * 1664525 + 1013904223) >>> 0) / 4294967296); };

export function buildZombie(id = 0) {
  const r = hash(id | 0), pick = (a) => a[Math.floor(r() * a.length)];
  const skin = pick(SKINS), shirt = pick(SHIRTS), pants = pick(PANTS);
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  const legs = new THREE.Group(); body.add(legs);
  const legL = box(legs, 0.16, 0.86, 0.2, -0.1, 0.43, 0, pants);
  const legR = box(legs, 0.16, 0.86, 0.2, 0.1, 0.43, 0, pants);
  box(legs, 0.17, 0.08, 0.26, -0.1, 0.04, -0.03, 0x2a2420);
  if (r() < 0.5) box(legs, 0.165, 0.2, 0.205, 0.1, 0.2, 0, skin);                      // a bare shin through torn trousers
  else box(legs, 0.17, 0.08, 0.26, 0.1, 0.04, -0.03, 0x2a2420);
  const torso = new THREE.Group(); torso.position.y = 0.86; body.add(torso);
  box(torso, 0.42, 0.58, 0.24, 0, 0.29, 0, shirt);
  // the "vest" (the ragdoll's torso colour): a torn, blood-stained front
  const vest = box(torso, 0.43, 0.36, 0.25, 0, 0.36, 0, shirt === 0x5c3a3a ? 0x6a3a34 : shirt);
  box(torso, 0.2, 0.16, 0.02, -0.07 + r() * 0.14, 0.24 + r() * 0.15, -0.127, BLOOD);
  box(torso, 0.12, 0.1, 0.02, 0.1, 0.12, -0.125, skin);                                 // a rip showing skin
  box(torso, 0.1, 0.14, 0.03, -0.17, 0.02, -0.11, shirt, { rz: 0.3 });                   // hanging rags
  box(torso, 0.08, 0.12, 0.03, 0.15, 0.0, 0.11, shirt, { rz: -0.25 });
  const head = new THREE.Group(); head.position.y = 0.6; torso.add(head);
  box(head, 0.2, 0.24, 0.22, 0, 0.14, 0, skin);
  box(head, 0.18, 0.06, 0.06, 0, 0.03, -0.09, skin, { rx: 0.35 });                     // slack jaw
  box(head, 0.12, 0.03, 0.02, 0, 0.05, -0.12, 0x1a0e0c);                               // open mouth
  box(head, 0.045, 0.03, 0.02, -0.05, 0.17, -0.112, 0, { material: eyeMat });            // glowing eyes
  box(head, 0.045, 0.03, 0.02, 0.05, 0.17, -0.112, 0, { material: eyeMat });
  if (r() < 0.7) box(head, 0.21, 0.06, 0.2, 0, 0.27, 0.01, HAIR);                       // matted hair (or bald)
  if (r() < 0.5) box(head, 0.06, 0.05, 0.02, 0.06, 0.24, -0.112, BLOOD);
  // arms: shoulders, then both arms straight out in front (the `arms` group pitches them, see animateZombie)
  const arms = new THREE.Group(); arms.position.set(0, 0.48, 0); torso.add(arms);
  for (const s of [-1, 1]) {
    box(arms, 0.13, 0.13, 0.15, s * 0.205, -0.02, 0.01, shirt);
    const arm = new THREE.Group(); arm.position.set(s * 0.205, -0.03, 0); arms.add(arm);
    box(arm, 0.105, 0.1, 0.3, 0, 0, -0.15, shirt);                                       // upper arm (sleeve)
    box(arm, 0.088, 0.085, 0.28, 0, -0.01, -0.42, r() < 0.5 ? skin : shirt);             // forearm
    box(arm, 0.08, 0.05, 0.09, 0, -0.015, -0.6, skin);                                   // hand
    for (let f = 0; f < 3; f++) box(arm, 0.018, 0.018, 0.07, -0.025 + f * 0.025, -0.03, -0.67, skin, { rx: 0.4 });   // clawed fingers
    arm.rotation.z = s * 0.06;
    arm.userData.side = s;
    (arms.userData.limbs ||= []).push(arm);
  }
  root.userData = { body, legs, torso, head, arms, legL, legR, vest, shirt, dummy: true, zombie: true, lean: 0.12 + r() * 0.12, tilt: (r() - 0.5) * 0.5, phase: r() * 6.28 };
  return root;
}

// Per frame, after RemotePlayer's stance and walk pose: hunch, lolling head, reaching arms that sway with the gait,
// and the swipe (swing = seconds since the wind-up began, < 0 when not swiping). sprint: arms pumped lower.
export function animateZombie(model, now, swing, sprint) {
  const u = model.userData;
  u.torso.rotation.x = -u.lean - (sprint ? 0.15 : 0);
  u.head.rotation.z = u.tilt + Math.sin(now * 1.3 + u.phase) * 0.08;
  u.head.rotation.x = 0.15;
  const sway = Math.sin(now * 2.2 + u.phase);
  let pitch = sprint ? -0.5 : -0.05 + sway * 0.06, spread = 0.06;
  if (swing >= 0) {
    // up and back over the wind-up (0.4 s), then a fast downward rake
    const k = swing / 0.42;
    pitch = k < 1 ? -0.05 + 1.1 * k : 1.05 - Math.min(1, (k - 1) * 4) * 1.9;
    spread = k < 1 ? 0.06 + 0.25 * k : 0.31 - Math.min(1, (k - 1) * 4) * 0.4;
  }
  u.arms.rotation.x = pitch;
  u.arms.rotation.z = 0;
  for (const a of u.arms.userData.limbs || []) {
    a.rotation.z = a.userData.side * spread;
    a.rotation.x = a.userData.side * sway * 0.1;
  }
}
