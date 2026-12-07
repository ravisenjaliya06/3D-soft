import { useDispatch } from 'react-redux';
import { MeshObjectData } from '../../sceneCreator/interface';
import { getWall2DPoints, getWallFootprintQuad } from '../../sceneCreator/utils';
import { freeOffset, WallOpening } from '../../sceneCreator/openings';
import { SyncManager } from '../../sceneCreator/syncState';
import { setobjectSelected } from '../../store/dataSlice';

export type OpeningSize = Omit<WallOpening, 'id' | 'offset'>;

export function Wall2D({
  wall,
  placing,
  onPlaced,
}: {
  wall: MeshObjectData;
  /** A door or window picked from the bar; the next click on a wall puts it there. */
  placing?: OpeningSize | null;
  onPlaced?: () => void;
}) {
  const dispatch = useDispatch();
  const [a, b, c, d] = getWallFootprintQuad(wall);
  const points = `${a.x},${a.y} ${b.x},${b.y} ${c.x},${c.y} ${d.x},${d.y}`;

  // Doors and windows on the plan: a gap in the wall and a thin line (window) or swing (door).
  const { startPoint: s, endPoint: e } = getWall2DPoints(wall);
  const len = Math.hypot(e.x - s.x, e.y - s.y) || 1;
  const ux = (e.x - s.x) / len;
  const uy = (e.y - s.y) / len;
  const t = wall.dimensions?.depth ?? 20;
  const marks = (wall.openings ?? []).map((o) => {
    const c = { x: s.x + ux * (o.offset / 10), y: s.y + uy * (o.offset / 10) };
    const h = o.width / 20;
    const n = { x: -uy * (t / 2), y: ux * (t / 2) };
    const q = (k: number, side: number) => ({
      x: c.x + ux * h * k + n.x * side,
      y: c.y + uy * h * k + n.y * side,
    });
    const p = (k: number, side: number) => `${q(k, side).x},${q(k, side).y}`;
    const gap = [p(-1, -1), p(1, -1), p(1, 1), p(-1, 1)].join(' ');
    if (o.kind === 'window') {
      // Two thin glass lines inside the gap.
      return { o, gap, lines: [`${p(-1, -0.25)} ${p(1, -0.25)}`, `${p(-1, 0.25)} ${p(1, 0.25)}`] };
    }
    // Door: the open leaf from the hinge, and its swing up to the other jamb.
    const hinge = q(-1, 1);
    const far = q(1, 1);
    const nl = Math.hypot(n.x, n.y) || 1;
    const open = { x: hinge.x + (n.x / nl) * 2 * h, y: hinge.y + (n.y / nl) * 2 * h };
    const cross =
      (open.x - hinge.x) * (far.y - hinge.y) - (open.y - hinge.y) * (far.x - hinge.x);
    return {
      o,
      gap,
      lines: [`${hinge.x},${hinge.y} ${open.x},${open.y}`],
      arc: `M ${open.x} ${open.y} A ${2 * h} ${2 * h} 0 0 ${cross > 0 ? 1 : 0} ${far.x} ${far.y}`,
    };
  });

  return (
    <g
      onClick={(ev) => {
        ev.stopPropagation();
        dispatch(setobjectSelected(wall.id));
        if (!placing) return;
        const lengthMm = len * 10;
        const existing = wall.openings ?? [];
        if (placing.width > lengthMm - 100) return;
        // Click position on the plan -> distance along this wall.
        const el = ev.currentTarget as unknown as SVGGraphicsElement;
        const m = el.getScreenCTM();
        let offset = freeOffset(lengthMm, existing);
        if (el.ownerSVGElement && m) {
          const pt = el.ownerSVGElement.createSVGPoint();
          pt.x = ev.clientX;
          pt.y = ev.clientY;
          const q = pt.matrixTransform(m.inverse());
          offset = Math.round(((q.x - s.x) * ux + (q.y - s.y) * uy) * 10 / 50) * 50;
        }
        const half = placing.width / 2 + 20;
        offset = Math.min(Math.max(offset, half), lengthMm - half);
        new SyncManager({
          ...wall,
          openings: [...existing, { ...placing, id: crypto.randomUUID(), offset }],
        }).syncData();
        onPlaced?.();
      }}
      style={{ cursor: placing ? 'copy' : 'pointer' }}
    >
      <polygon
        points={points}
        fill="#ddd"
        stroke={wall.selected ? '#0066ff' : '#333'}
        strokeWidth={2}
      />
      {marks.map(({ o, gap, lines, arc }) => {
        const color = o.kind === 'door' ? '#8a5a36' : '#0e7490';
        return (
          <g key={o.id} pointerEvents="none">
            <polygon points={gap} fill="#fff" stroke={color} strokeWidth={1.5} />
            {lines.map((pts) => (
              <polyline
                key={pts}
                points={pts}
                stroke={color}
                strokeWidth={o.kind === 'door' ? 2.5 : 1.2}
                strokeLinecap="round"
              />
            ))}
            {arc && (
              <path d={arc} fill="none" stroke={color} strokeWidth={1} strokeDasharray="4 3" />
            )}
          </g>
        );
      })}
    </g>
  );
}
