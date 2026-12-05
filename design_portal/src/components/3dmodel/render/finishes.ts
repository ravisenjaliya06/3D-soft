import * as THREE from 'three';
import type { MeshObjectData } from '../sceneCreator/interface';

type Finish = 'mirror' | 'glass' | 'metal' | 'gloss' | 'matte' | 'laminate' | 'board' | 'floor';

const METAL_TYPES = ['Pull', 'Hinge', 'Rod', 'Leg', 'Wire Basket', 'Sliding Door Rail'];

/** The finish is read from what the user named the part and its material. */
export function finishFor(data: MeshObjectData | undefined, type: string): Finish | null {
  if (type === 'floor') return 'floor';
  // Walls stay plain, and imported models keep the look they came with.
  if (!data || ['wall', 'cwall', 'model', 'sink'].includes(data.type)) return null;

  // A door also lists its handle, hinge and edge tape: only the board is its surface.
  const materials = [data.material ?? []].flat();
  const boards = materials.filter((m) => m.type === 'Panel Stock' || m.type === 'Laminate');
  const used = boards.length ? boards : materials;
  const words = [data.name, ...used.map((m) => m.name)].join(' ').replace(/_/g, ' ').toLowerCase();

  if (/\bmirror\b/.test(words)) return 'mirror';
  if (/\bglass\b/.test(words)) return 'glass';
  if (
    (used.length > 0 && used.every((m) => METAL_TYPES.includes(m.type))) ||
    /\b(steel|metal|chrome|alumini?um|brass|handle|knob)\b/.test(words)
  )
    return 'metal';
  if (/gloss|acrylic/.test(words)) return 'gloss';
  if (/matt|suede/.test(words)) return 'matte';
  if (/laminate/.test(words)) return 'laminate';
  return 'board';
}

const SURFACE: Record<Finish, Partial<THREE.MeshPhysicalMaterialParameters>> = {
  mirror: { metalness: 1, roughness: 0.03 },
  glass: { metalness: 0, roughness: 0.04, transparent: true, opacity: 0.28, depthWrite: false },
  metal: { metalness: 0.9, roughness: 0.28 },
  gloss: { metalness: 0, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.06 },
  matte: { metalness: 0, roughness: 0.85, clearcoat: 0 },
  laminate: { metalness: 0, roughness: 0.42, clearcoat: 0.25, clearcoatRoughness: 0.25 },
  board: { metalness: 0, roughness: 0.58, clearcoat: 0 },
  floor: { metalness: 0, roughness: 0.38 },
};

/** Changes only how the surface reflects light; colour and texture stay as designed. */
export function applyFinish(source: THREE.MeshStandardMaterial, finish: Finish) {
  if (!source.visible) return source;
  const isPhysical = (source as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial;
  const material = isPhysical
    ? (source as THREE.MeshPhysicalMaterial)
    : new THREE.MeshPhysicalMaterial({
        color: source.color,
        map: source.map,
        side: source.side,
        transparent: source.transparent,
        opacity: source.opacity,
        vertexColors: source.vertexColors,
      });
  material.setValues(SURFACE[finish]);
  if (!isPhysical) source.dispose();
  return material;
}
