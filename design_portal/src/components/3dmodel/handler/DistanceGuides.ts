import * as THREE from 'three';
import { FLOOR_PLAN_TYPES, OBJECT_TYPES } from '../sceneCreator/interface';
import { isUserHidden } from '../utils/hiddenItems';
import { formatLength } from '../utils/units';

const SVG_NS = 'http://www.w3.org/2000/svg';
const COLOR = '#0d9488';
const MIN_GAP = 0.005; // m; closer than this is touching, nothing to measure

const TARGET_TYPES: string[] = [FLOOR_PLAN_TYPES.WALL, OBJECT_TYPES.CUPBOARD, OBJECT_TYPES.PLATFORM];
const DIRECTIONS: [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/**
 * Gap lines (in mm) from the item being moved to the nearest wall or cabinet on each side.
 * Drawn on an overlay above the canvas, so nothing is added to the design's scene.
 */
export class DistanceGuides {
  private svg: SVGSVGElement | null = null;
  private raycaster = new THREE.Raycaster();

  public update(
    object: THREE.Object3D,
    scene: THREE.Scene,
    camera: THREE.Camera,
    canvas: HTMLCanvasElement
  ) {
    object.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(object);
    if (box.isEmpty()) return this.clear();

    const targets: THREE.Object3D[] = [];
    scene.traverse((node) => {
      if (!(node instanceof THREE.Mesh) || !TARGET_TYPES.includes(node.userData.type)) return;
      if (isUserHidden(node)) return;
      // Skip the moved item and anything inside it.
      for (let p: THREE.Object3D | null = node; p; p = p.parent) if (p === object) return;
      targets.push(node);
    });

    const svg = this.ensureSvg();
    svg.replaceChildren();

    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const rect = canvas.getBoundingClientRect();
    camera.updateMatrixWorld();

    const toScreen = (point: THREE.Vector3) => {
      const p = point.clone().project(camera);
      if (p.z > 1) return null; // behind the camera
      return {
        x: rect.left + ((p.x + 1) / 2) * rect.width,
        y: rect.top + ((1 - p.y) / 2) * rect.height,
      };
    };

    DIRECTIONS.forEach(([x, z]) => {
      const direction = new THREE.Vector3(x, 0, z);
      const start = center.clone();
      start.x += (x * size.x) / 2;
      start.z += (z * size.z) / 2;

      this.raycaster.set(start, direction);
      const hit = this.raycaster.intersectObjects(targets, false)[0];
      if (!hit || hit.distance < MIN_GAP) return;

      const a = toScreen(start);
      const b = toScreen(hit.point);
      if (a && b) this.draw(svg, a, b, formatLength(hit.distance * 1000));
    });
  }

  public clear() {
    this.svg?.remove();
    this.svg = null;
  }

  private ensureSvg() {
    if (!this.svg) {
      this.svg = document.createElementNS(SVG_NS, 'svg');
      this.svg.setAttribute(
        'style',
        'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:5'
      );
      document.body.appendChild(this.svg);
    }
    return this.svg;
  }

  private draw(
    svg: SVGSVGElement,
    a: { x: number; y: number },
    b: { x: number; y: number },
    label: string
  ) {
    const add = (name: string, attributes: Record<string, string | number>) => {
      const el = document.createElementNS(SVG_NS, name);
      Object.entries(attributes).forEach(([key, value]) => el.setAttribute(key, String(value)));
      svg.appendChild(el);
      return el;
    };
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const width = label.length * 7 + 12;

    add('line', {
      x1: a.x,
      y1: a.y,
      x2: b.x,
      y2: b.y,
      stroke: COLOR,
      'stroke-width': 1.5,
      'stroke-dasharray': '5 4',
    });
    [a, b].forEach((p) => add('circle', { cx: p.x, cy: p.y, r: 3, fill: COLOR }));
    add('rect', {
      x: mid.x - width / 2,
      y: mid.y - 10,
      width,
      height: 20,
      rx: 10,
      fill: COLOR,
    });
    add('text', {
      x: mid.x,
      y: mid.y + 4,
      fill: '#fff',
      'font-size': 11,
      'font-weight': 700,
      'text-anchor': 'middle',
    }).textContent = label;
  }
}
