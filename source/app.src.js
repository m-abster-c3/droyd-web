// Droyd scroll demo. Three.js scene driven by page scroll.
// The five text blocks in index.html are plain HTML; this file only moves the model.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

const stage = document.getElementById('stage');
const canvas = document.getElementById('gl');
const loader = document.getElementById('loader');
const steps = [].slice.call(document.querySelectorAll('.slide'));
const dots = [].slice.call(document.querySelectorAll('.dot'));

// One row per moment in the scroll. "at" is the scene number (0 = first screen).
// rx/ry/rz = tilt of the device, sep = how far the adapters are pulled off (0..1),
// dist = camera distance, side = -1 left / +1 right of the text, ty = where the camera looks (up/down),
// dark = background (0 light, 1 navy).
const KEYS = [
  { at: 0.0, rx: 0.10, ry: -0.5, rz: 0.05, dist: 13.4, side: 0, ty: -0.5, dark: 0 },
  { at: 1.0, rx: 0.62, ry: 0.42, rz: -0.10, dist: 14.6, side: -1, ty: 0.0, dark: 0 },
  { at: 2.0, rx: 0.30, ry: -0.58, rz: 0.0, dist: 6.3, side: 0.6, ty: -0.2, dark: 1 },
  { at: 2.55, rx: 0.95, ry: 0.34, rz: 0.0, dist: 8.6, side: 0, ty: 1.3, dark: 1 },
  { at: 3.0, rx: 0.16, ry: 0.50, rz: 0.05, dist: 13.4, side: -1, ty: 0.0, dark: 0 },
  { at: 4.0, rx: 0.06, ry: 0.32, rz: 0.0, dist: 15.5, side: 0, ty: -1.05, dark: 0 }
];
const SEP_MAX = 1.15; // model units (the model is scaled x10, so 1.15 = 115 mm)

const ease = (t) => t * t * (3 - 2 * t);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
function easeOutBack(t) { const c = 1.25; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); }

function sample(p) {
  let i = 0;
  while (i < KEYS.length - 2 && p > KEYS[i + 1].at) i++;
  const a = KEYS[i], b = KEYS[i + 1];
  const t = ease(clamp((p - a.at) / (b.at - a.at), 0, 1));
  const o = {};
  for (const k of ['rx', 'ry', 'rz', 'dist', 'side', 'ty', 'dark']) o[k] = lerp(a[k], b[k], t);
  // adapters: pull off during scene 1, stay off for the close-up, plug back in before scene 3
  if (p < 1) o.sep = ease(clamp((p - 0.22) / 0.62, 0, 1));
  else if (p < 2.62) o.sep = 1;
  else o.sep = 1 - easeOutBack(clamp((p - 2.62) / 0.4, 0, 1));
  o.glint = clamp((p - 1.55) / 1.0, 0, 1);
  return o;
}

let renderer, scene, camera, rig, tilt, parts = {}, glint, ready = false;
let target = 0, current = 0, lastT = 0;

function init() {
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch (e) {
    fail();
    return;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;

  scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  // A dark studio: nothing but a few long light strips, so the black parts stay black and the
  // edges and the metal Screen pick up crisp cool highlights.
  const studio = new THREE.Scene();
  studio.background = new THREE.Color(0x020308);
  const strip = (w, h, x, y, z, r, g, b) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    studio.add(m);
  };
  strip(2.2, 16, -6.5, 2, 9, 9, 11, 14);     // cool white, front left
  strip(1.0, 16, -1.6, 3, 10, 5, 7, 11);     // thin blue-white
  strip(1.6, 16, 3.4, 2, 9.5, 8, 10, 14);    // cool white, front right
  strip(0.7, 16, 7.8, 1, 8, 3, 6, 14);       // blue
  strip(24, 11, 0, 12, 5, 3.6, 4.8, 6.6);    // overhead soft box
  strip(3, 14, -11, 1, -5, 1.2, 4, 16);      // blue, behind left (rim)
  strip(3, 14, 11, 0, -5, 14, 5.5, 1.2);     // orange, behind right (rim)
  strip(30, 6, 0, -9, 6, 0.5, 0.8, 1.6);     // faint floor bounce
  // a curved wall of soft cool bands in front, so the metal Screen always has light to reflect
  const bands = document.createElement('canvas');
  bands.width = 1024; bands.height = 4;
  const bx = bands.getContext('2d');
  for (let x = 0; x < 1024; x++) {
    const v = 0.5 + 0.5 * Math.sin((x / 1024) * Math.PI * 2 * 7);
    const k = 0.22 + 0.78 * Math.pow(v, 2.2);
    bx.fillStyle = 'rgb(' + Math.round(170 * k) + ',' + Math.round(205 * k) + ',' + Math.round(255 * k) + ')';
    bx.fillRect(x, 0, 1, 4);
  }
  const wallTex = new THREE.CanvasTexture(bands);
  wallTex.colorSpace = THREE.SRGBColorSpace;
  wallTex.wrapS = THREE.RepeatWrapping;
  wallTex.repeat.set(2, 1);
  const wall = new THREE.Mesh(
    new THREE.CylinderGeometry(15, 15, 30, 64, 1, true, -Math.PI * 0.6, Math.PI * 1.2),
    new THREE.MeshBasicMaterial({ map: wallTex, color: new THREE.Color(2.6, 2.6, 2.6), side: THREE.BackSide })
  );
  studio.add(wall);
  scene.environment = pmrem.fromScene(studio, 0.02).texture;
  scene.environmentIntensity = 1.0;

  camera = new THREE.PerspectiveCamera(26, 1, 0.1, 100);

  const key = new THREE.DirectionalLight(0xdbe8ff, 0.9);
  key.position.set(-3, 6, 8);
  scene.add(key);
  const rimBlue = new THREE.DirectionalLight(0x2f7bff, 5.5);
  rimBlue.position.set(-7, 2.5, -5);
  scene.add(rimBlue);
  const rimOrange = new THREE.DirectionalLight(0xff8a2a, 5);
  rimOrange.position.set(7, -1, -5);
  scene.add(rimOrange);
  glint = new THREE.PointLight(0xcfe2ff, 0, 30, 1.6);
  scene.add(glint);

  rig = new THREE.Group();   // moves left/right of the text
  tilt = new THREE.Group();  // rotates the device
  rig.add(tilt);
  scene.add(rig);

  const body = new THREE.MeshPhysicalMaterial({ color: 0x040507, roughness: 0.4, metalness: 0.0, clearcoat: 0.12, clearcoatRoughness: 0.3, envMapIntensity: 0.5 });
  const adapter = new THREE.MeshPhysicalMaterial({ color: 0x050609, roughness: 0.46, metalness: 0.0, clearcoat: 0.1, clearcoatRoughness: 0.35, envMapIntensity: 0.5 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xf4f7fb, roughness: 0.06, metalness: 1.0, envMapIntensity: 1.25 });
  // the "C3 DROYD" lettering: matte black so it reads against the polished metal
  const ink = new THREE.MeshStandardMaterial({ color: 0x030406, roughness: 0.75, metalness: 0.0, envMapIntensity: 0.25, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });

  new GLTFLoader().load(canvas.getAttribute('data-model') || 'droyd.glb', (gltf) => {
    const holder = new THREE.Group();
    holder.scale.setScalar(10);
    holder.position.set(0, 0, -0.1); // centre the device's thickness on the pivot
    gltf.scene.updateMatrixWorld(true);
    const found = [];
    gltf.scene.traverse((o) => { if (o.isMesh) found.push(o); });
    for (const m of found) {
      const name = (m.name || (m.parent && m.parent.name) || '').toLowerCase();
      const g = m.geometry.clone();
      g.applyMatrix4(m.matrixWorld);
      const mesh = new THREE.Mesh(toCreasedNormals(g, Math.PI / 5.2), body);
      if (name.includes('text')) { mesh.material = ink; parts.text = mesh; }
      else if (name.includes('screen')) { mesh.material = chrome; parts.screen = mesh; }
      else if (name.includes('top')) { mesh.material = adapter; parts.top = mesh; }
      else if (name.includes('bottom')) { mesh.material = adapter; parts.bottom = mesh; }
      else { parts.body = mesh; }
      holder.add(mesh);
    }
    tilt.add(holder);
    ready = true;
    resize();
    if (loader) loader.classList.add('gone');
    document.documentElement.classList.add('gl-ready');
  }, undefined, fail);

  window.addEventListener('resize', resize);
  window.addEventListener('scroll', readScroll, { passive: true });
  resize();
  readScroll();
  current = target;
  requestAnimationFrame(frame);
}

function fail() {
  if (loader) loader.textContent = 'The 3D view could not start in this browser. The text below still works.';
  document.documentElement.classList.add('gl-failed');
}

function resize() {
  const w = canvas.clientWidth || window.innerWidth, h = canvas.clientHeight || window.innerHeight;
  if (!renderer) return;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}

function readScroll() {
  const r = stage.getBoundingClientRect();
  const stepH = (window.innerHeight || 1) * 1.2; // each scene lasts 1.2 screens of scrolling
  target = clamp(-r.top / stepH, 0, KEYS[KEYS.length - 1].at);
}

function frame(t) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (t - lastT) / 1000 || 0.016);
  lastT = t;
  if (window.__droydP != null) { target = window.__droydP; current = target; }
  current += (target - current) * (1 - Math.exp(-dt * 7));
  const s = sample(current);
  const narrow = camera.aspect < 0.85;

  // text + dots + background follow the scroll position
  const idx = clamp(Math.round(current), 0, steps.length - 1);
  dots.forEach((d, i) => d.classList.toggle('on', i === idx));
  steps.forEach((el, i) => el.classList.toggle('on', Math.abs(current - i) < 0.36));
  document.documentElement.style.setProperty('--dark', s.dark.toFixed(3));
  document.documentElement.style.setProperty('--fade', clamp(1 - current * 1.6, 0, 1).toFixed(3));

  if (!ready) return;
  const dist = s.dist * (narrow ? 1.45 : 1);
  const visH = 2 * dist * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const visW = visH * camera.aspect;
  rig.position.x = narrow ? 0 : s.side * visW * 0.22;
  rig.position.y = narrow ? visH * 0.13 : 0;
  camera.position.set(0, s.ty, dist);
  camera.lookAt(0, s.ty, 0);

  const idle = Math.sin(t / 2600) * 0.09 * (1 - s.dark * 0.5);
  tilt.rotation.set(s.rx, s.ry + idle, s.rz);
  const off = s.sep * SEP_MAX / 10; // holder is scaled x10
  if (parts.top) parts.top.position.y = off;
  if (parts.bottom) parts.bottom.position.y = -off;

  // a light that sweeps across the Screen during the close-up
  const g = s.glint;
  glint.intensity = Math.sin(Math.PI * g) * 55 * s.dark;
  glint.position.set(rig.position.x + lerp(-3.2, 3.2, g), s.ty + lerp(1.6, -0.6, g), 3.4);

  renderer.render(scene, camera);
}

init();
