import { useDispatch } from 'react-redux';
import { MeshObjectData } from '../../sceneCreator/interface';
import { getWall2DPoints, getWallFootprintQuad } from '../../sceneCreator/utils';
import { setobjectSelected } from '../../store/dataSlice';

export function Wall2D({ wall }: { wall: MeshObjectData }) {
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
    const p = (k: number, side: number) =>
      `${c.x + ux * h * k + n.x * side},${c.y + uy * h * k + n.y * side}`;
    return { o, gap: [p(-1, -1), p(1, -1), p(1, 1), p(-1, 1)].join(' '), a: p(-1, 0), b: p(1, 0) };
  });

  return (
    <g
      onClick={(e) => {
        e.stopPropagation();
        dispatch(setobjectSelected(wall.id));
      }}
      style={{ cursor: 'pointer' }}
    >
      <polygon
        points={points}
        fill="#ddd"
        stroke={wall.selected ? '#0066ff' : '#333'}
        strokeWidth={2}
      />
      {marks.map(({ o, gap, a, b }) => (
        <g key={o.id} pointerEvents="none">
          <polygon
            points={gap}
            fill="#fff"
            stroke={o.kind === 'door' ? '#b45309' : '#0e7490'}
            strokeWidth={1.5}
          />
          <polyline
            points={`${a} ${b}`}
            stroke={o.kind === 'door' ? '#b45309' : '#0e7490'}
            strokeWidth={o.kind === 'door' ? 3 : 1}
          />
        </g>
      ))}
    </g>
  );
}
