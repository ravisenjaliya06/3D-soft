import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { buildCeiling, CeilingMode } from './falseCeiling';
import { createMover, Mover, stepMovers } from './movers';

export interface ViewStart {
  position: THREE.Vector3;
  target: THREE.Vector3;
  fov?: number;
}

/**
 * Draws a model with real light and shadows inside `mount`. Used by the editor's Render View
 * and the client link. Returns null when the computer has no 3D graphics. The caller owns
 * the model and frees it.
 */
export function createViewer(mount: HTMLElement, root: THREE.Object3D, start?: ViewStart) {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  } catch {
    return null;
  }
  const width = mount.clientWidth || 1;
  const height = mount.clientHeight || 1;
  const ratio = Math.min(window.devicePixelRatio, 2);
  renderer.setPixelRatio(ratio);
  renderer.setSize(width, height);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.NeutralToneMapping; // keeps material colours true
  mount.appendChild(renderer.domElement);

  const view = new THREE.Scene();
  view.background = new THREE.Color(0xe9e7e3);
  view.add(root);
  root.updateMatrixWorld(true);

  // Walls, doors and drawers are read from the model itself (editor copy or client GLB).
  const walls: { group: THREE.Object3D; center: THREE.Vector3; outward: THREE.Vector3 }[] = [];
  const movers: Mover[] = [];
  root.traverse((node) => {
    if (node.userData.wall) {
      walls.push({
        group: node,
        center: new THREE.Box3().setFromObject(node).getCenter(new THREE.Vector3()),
        outward: new THREE.Vector3().fromArray(node.userData.wall.outward),
      });
    }
    if (node.userData.mover) movers.push(createMover(node, node.userData.mover));
  });
  const inWall = (node: THREE.Object3D) =>
    walls.some((w) => w.group === node.parent || w.group === node.parent?.parent);
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    const glassy = [node.material].flat().some((m) => m.transparent && m.opacity <= 0.9);
    if (glassy) [node.material].flat().forEach((m) => (m.depthWrite = false));
    // Walls do not throw shadows: they would leave most of the room dark.
    node.castShadow = !glassy && !inWall(node);
    node.receiveShadow = true;
  });
  const moverOf = (node: THREE.Object3D | null) => {
    for (let o = node; o; o = o.parent) {
      const found = movers.find((m) => m.group === o);
      if (found) return found;
    }
    return undefined;
  };

  // Soft light from all around, plus one "daylight" that throws the shadows.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const environment = pmrem.fromScene(new RoomEnvironment(), 0.04);
  view.environment = environment.texture;
  view.environmentIntensity = 0.65;
  // Evens out walls that face away from the daylight.
  const sky = new THREE.HemisphereLight(0xffffff, 0xd8d2c8, 0.6);
  view.add(sky);

  const bounds = new THREE.Box3().setFromObject(root);
  const empty = bounds.isEmpty();
  const center = empty ? new THREE.Vector3() : bounds.getCenter(new THREE.Vector3());
  const radius = empty ? 5 : bounds.getSize(new THREE.Vector3()).length() / 2;

  const sun = new THREE.DirectionalLight(0xfff4e6, 1.2);
  sun.position.copy(center).add(new THREE.Vector3(0.5, 1.3, 0.7).multiplyScalar(radius * 1.5));
  sun.target.position.copy(center);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.radius = 4;
  sun.shadow.bias = -0.0002;
  sun.shadow.normalBias = 0.02;
  const frame = sun.shadow.camera;
  frame.left = frame.bottom = -radius;
  frame.right = frame.top = radius;
  frame.near = 0.1;
  frame.far = radius * 5;
  view.add(sun, sun.target);

  // Ceiling lights: a few warm lamps spread under the ceiling, each with a glowing disc.
  const ceilingY = empty ? 2.6 : Math.max(bounds.max.y - 0.12, bounds.min.y + 0.5);
  const floorSize = empty ? new THREE.Vector3(4, 0, 4) : bounds.getSize(new THREE.Vector3());
  const across = Math.min(2, Math.max(1, Math.round(floorSize.x / 3)));
  const deep = Math.min(2, Math.max(1, Math.round(floorSize.z / 3)));
  const lampDisc = new THREE.CircleGeometry(0.09, 24).rotateX(Math.PI / 2);
  const lampGlow = new THREE.MeshBasicMaterial({ color: 0xfff1d6, side: THREE.DoubleSide });
  const lamps: THREE.PointLight[] = [];
  const ceiling = new THREE.Group();
  for (let i = 0; i < across; i++) {
    for (let j = 0; j < deep; j++) {
      const x = center.x + ((i + 0.5) / across - 0.5) * floorSize.x * 0.8;
      const z = center.z + ((j + 0.5) / deep - 0.5) * floorSize.z * 0.8;
      const lamp = new THREE.PointLight(0xffd9a8, 0, radius * 4, 2);
      lamp.position.set(x, ceilingY - 0.05, z);
      if (lamps.length === 0) {
        // One lamp throws soft shadows; more would slow the view down.
        lamp.castShadow = true;
        lamp.shadow.mapSize.set(1024, 1024);
        lamp.shadow.radius = 6;
        lamp.shadow.bias = -0.0005;
      }
      lamps.push(lamp);
      const disc = new THREE.Mesh(lampDisc, lampGlow);
      disc.position.set(x, ceilingY, z);
      ceiling.add(lamp, disc);
    }
  }
  ceiling.visible = false;
  view.add(ceiling);

  // Room ceiling (plain or false ceiling with cove light), on top of the walls.
  const wallTop = walls.reduce(
    (top, w) => Math.max(top, new THREE.Box3().setFromObject(w.group).max.y),
    -Infinity
  );
  const roomCeiling = walls.length ? buildCeiling(root, wallTop) : null;
  if (roomCeiling) view.add(roomCeiling.group);
  /** Lamps sit on the ceiling when one is shown, else where they were. */
  const placeLamps = () => {
    const y = roomCeiling?.lampY;
    ceiling.position.y = y == null ? 0 : y - ceilingY;
  };

  /** Day: daylight from outside. Night: dark outside; the room is lit by its ceiling lamps. */
  const applyLight = (mode: 'day' | 'night', lampsOn: boolean) => {
    const day = mode === 'day';
    view.background = new THREE.Color(day ? 0xe9e7e3 : 0x1b1e24);
    view.environmentIntensity = day ? 0.65 : 0.12;
    sky.intensity = day ? 0.6 : 0.08;
    sky.color.set(day ? 0xffffff : 0x9fb3d9); // a little moonlight at night
    sun.intensity = day ? 1.2 : 0;
    sun.castShadow = day;
    ceiling.visible = lampsOn;
    lamps.forEach((lamp) => (lamp.intensity = lampsOn ? (day ? 2.5 : 6) / lamps.length ** 0.5 : 0));
    roomCeiling?.setNight(!day);
  };

  const eye = new THREE.PerspectiveCamera(start?.fov || 45, width / height, 0.05, 500);
  if (start) eye.position.copy(start.position);
  else eye.position.set(center.x, center.y + radius * 0.6, center.z + radius * 1.6);
  const controls = new OrbitControls(eye, renderer.domElement);
  controls.target.copy(start?.target ?? center);
  controls.zoomToCursor = true; // lets the camera go right into a cabinet
  controls.update();

  const buffer = new THREE.WebGLRenderTarget(width * ratio, height * ratio, {
    samples: 4,
    type: THREE.HalfFloatType,
  });
  const composer = new EffectComposer(renderer, buffer);
  // Corners and gaps get a soft darkening, as in a real room.
  const corners = new GTAOPass(view, eye, width, height);
  corners.updateGtaoMaterial({ radius: 0.25, distanceFallOff: 1, thickness: 1 });
  corners.blendIntensity = 0.9;
  const output = new OutputPass();
  composer.addPass(new RenderPass(view, eye));
  composer.addPass(corners);
  composer.addPass(output);
  composer.setPixelRatio(ratio);
  composer.setSize(width, height);

  let queued = 0;
  let last = 0;
  let flight: { target: THREE.Vector3; position: THREE.Vector3 } | null = null;
  const draw = (now: number) => {
    queued = 0;
    const seconds = last ? Math.min((now - last) / 1000, 0.05) : 0.016;
    let busy = stepMovers(movers, seconds);
    if (flight) {
      const ease = 1 - Math.exp(-seconds * 8);
      controls.target.lerp(flight.target, ease);
      eye.position.lerp(flight.position, ease);
      controls.update();
      if (eye.position.distanceTo(flight.position) < 0.01) flight = null;
      else busy = true;
    }
    last = busy ? now : 0;
    // The camera stays above the floor.
    const lowest = (empty ? 0 : bounds.min.y) + 0.15;
    if (eye.position.y < lowest) {
      eye.position.y = lowest;
      eye.lookAt(controls.target);
    }
    // A wall between you and the room is not drawn, so you can look in.
    const toEye = new THREE.Vector3();
    walls.forEach(({ group, center: at, outward }) => {
      group.visible = toEye.copy(eye.position).sub(at).dot(outward) <= 0;
    });
    roomCeiling?.follow(eye.position.y);
    composer.render();
    if (busy) request();
  };
  const request = () => {
    if (!queued) queued = requestAnimationFrame(draw);
  };
  controls.addEventListener('change', request);
  controls.addEventListener('start', () => (flight = null));

  const ray = new THREE.Raycaster();
  const hitAt = (event: MouseEvent) => {
    const box = renderer.domElement.getBoundingClientRect();
    ray.setFromCamera(
      new THREE.Vector2(
        ((event.clientX - box.left) / box.width) * 2 - 1,
        1 - ((event.clientY - box.top) / box.height) * 2
      ),
      eye
    );
    // A hidden wall must not swallow the click.
    return ray.intersectObject(root, true).find((hit) => {
      for (let o: THREE.Object3D | null = hit.object; o; o = o.parent) if (!o.visible) return false;
      return true;
    });
  };

  // A click (not a drag) opens or closes; a double click goes closer.
  let down = { x: 0, y: 0 };
  const onDown = (event: PointerEvent) => (down = { x: event.clientX, y: event.clientY });
  const onUp = (event: PointerEvent) => {
    if (event.button !== 0 || Math.hypot(event.clientX - down.x, event.clientY - down.y) > 4)
      return;
    const mover = moverOf(hitAt(event)?.object ?? null);
    if (!mover) return;
    mover.goal = mover.goal ? 0 : 1;
    request();
  };
  const onDoubleClick = (event: MouseEvent) => {
    const hit = hitAt(event);
    if (!hit) return;
    const away = eye.position.clone().sub(hit.point);
    away.setLength(Math.min(away.length() * 0.5, 1.5));
    flight = { target: hit.point.clone(), position: hit.point.clone().add(away) };
    request();
  };
  renderer.domElement.addEventListener('pointerdown', onDown);
  renderer.domElement.addEventListener('pointerup', onUp);
  renderer.domElement.addEventListener('dblclick', onDoubleClick);

  const observer = new ResizeObserver(() => {
    const w = mount.clientWidth;
    const h = mount.clientHeight;
    if (!w || !h) return;
    eye.aspect = w / h;
    eye.updateProjectionMatrix();
    renderer.setSize(w, h);
    composer.setSize(w, h);
    request();
  });
  observer.observe(mount);
  request();
  // Textures that arrive after the first frame still get drawn.
  const late = window.setTimeout(request, 1500);

  return {
    hasMovers: movers.length > 0,
    setAll(open: boolean) {
      movers.forEach((m) => (m.goal = open ? 1 : 0));
      request();
    },
    setLight(mode: 'day' | 'night', lampsOn: boolean) {
      applyLight(mode, lampsOn);
      request();
    },
    /** True when the model has rooms (walls and floor) to put a ceiling on. */
    hasCeiling: !!roomCeiling,
    setCeiling(mode: CeilingMode, coveLight: boolean) {
      roomCeiling?.set(mode, coveLight);
      placeLamps();
      request();
    },
    /** The current view as a JPEG, `longSide` pixels on its longer edge (e.g. 1920 HD, 3840 4K). */
    capture(longSide: number): Promise<Blob | null> {
      const w0 = mount.clientWidth || 1;
      const h0 = mount.clientHeight || 1;
      const aspect = w0 / h0;
      const limit = renderer.capabilities.maxTextureSize;
      const side = Math.min(longSide, limit);
      const w = aspect >= 1 ? side : Math.round(side * aspect);
      const h = aspect >= 1 ? Math.round(side / aspect) : side;

      cancelAnimationFrame(queued);
      queued = 0;
      renderer.setPixelRatio(1);
      composer.setPixelRatio(1);
      renderer.setSize(w, h, false); // the page layout stays as it is
      composer.setSize(w, h);
      composer.render();
      // The picture is taken from the canvas right after this frame is drawn.
      const done = new Promise<Blob | null>((resolve) =>
        renderer.domElement.toBlob(resolve, 'image/jpeg', 0.93)
      );

      renderer.setPixelRatio(ratio);
      composer.setPixelRatio(ratio);
      renderer.setSize(w0, h0, false);
      composer.setSize(w0, h0);
      request();
      return done;
    },
    dispose() {
      window.clearTimeout(late);
      observer.disconnect();
      cancelAnimationFrame(queued);
      controls.dispose();
      corners.dispose();
      output.dispose();
      composer.dispose();
      environment.dispose();
      pmrem.dispose();
      sun.shadow.dispose();
      lamps.forEach((lamp) => lamp.shadow.dispose());
      lampDisc.dispose();
      lampGlow.dispose();
      roomCeiling?.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
}
