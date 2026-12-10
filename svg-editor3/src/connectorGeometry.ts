export interface Point {
  x: number;
  y: number;
}

export interface ShapeNode {
  id: string;
  type: 'rect' | 'ellipse' | 'diamond';
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number; // deg
  strokeWidth?: number;
}

export interface EndpointBinding {
  shapeId: string;
}

export interface ConnectorEdge {
  id: string;
  pathType: 'straight' | 'curved' | 'orthogonal';
  startPoint: Point; // 未バインド時の自由端座標
  endPoint: Point;
  startBinding?: EndpointBinding;
  endBinding?: EndpointBinding;
  /** ユーザーが中点ドラッグ等で編集した中間折れ点（直交パス用） */
  waypoints: Point[];
  /** 曲線パスの膨らみオフセット */
  curveOffset?: number;
}

export interface MidpointHandle {
  segmentIndex: number; // points[segmentIndex] -> points[segmentIndex + 1] の中点
  position: Point;
  orientation: 'horizontal' | 'vertical';
}

export interface ResolvedConnector {
  points: Point[];           // 外周交点を含む全頂点列 [P_start, ...waypoints, P_end]
  svgPath: string;           // <path d="..."> 用文字列
  midpoints: MidpointHandle[]; // 中点ハンドル一覧（直交パス用）
}

// --- ユーティリティ ---

export function getShapeCenter(s: ShapeNode): Point {
  return { x: s.x + s.width / 2, y: s.y + s.height / 2 };
}

function rotatePoint(p: Point, center: Point, deg: number): Point {
  if (!deg) return p;
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = p.x - center.x;
  const dy = p.y - center.y;
  return {
    x: center.x + dx * cos - dy * sin,
    y: center.y + dx * sin + dy * cos,
  };
}

export function snapValue(val: number, gridSize: number, enabled: boolean): number {
  if (!enabled || gridSize <= 0) return val;
  return Math.round(val / gridSize) * gridSize;
}

/** 図形中心から target 方向への外周交点 */
export function getShapePerimeterIntersection(
  shape: ShapeNode,
  target: Point,
  extraPadding = 0
): Point {
  const center = getShapeCenter(shape);
  const padding = (shape.strokeWidth ?? 0) / 2 + extraPadding;
  const unrotated = rotatePoint(target, center, -(shape.rotation ?? 0));
  const dx = unrotated.x - center.x;
  const dy = unrotated.y - center.y;

  if (Math.hypot(dx, dy) < 1e-6) {
    return rotatePoint(
      { x: center.x + shape.width / 2 + padding, y: center.y },
      center,
      shape.rotation ?? 0
    );
  }

  const rx = shape.width / 2 + padding;
  const ry = shape.height / 2 + padding;
  let local: Point;

  switch (shape.type) {
    case 'ellipse': {
      const k = 1 / Math.hypot(dx / rx, dy / ry);
      local = { x: dx * k, y: dy * k };
      break;
    }
    case 'diamond': {
      const k = 1 / (Math.abs(dx) / rx + Math.abs(dy) / ry);
      local = { x: dx * k, y: dy * k };
      break;
    }
    case 'rect':
    default: {
      const tx = Math.abs(dx) > 1e-6 ? rx / Math.abs(dx) : Infinity;
      const ty = Math.abs(dy) > 1e-6 ? ry / Math.abs(dy) : Infinity;
      const t = Math.min(tx, ty);
      local = { x: dx * t, y: dy * t };
      break;
    }
  }

  return rotatePoint(
    { x: center.x + local.x, y: center.y + local.y },
    center,
    shape.rotation ?? 0
  );
}

// --- 直交ルートと外周交点の解決 ---

/** 手動 waypoints が空のときの初期直交中間点を生成 */
function computeDefaultOrthogonalWaypoints(startRef: Point, endRef: Point): Point[] {
  const dx = endRef.x - startRef.x;
  const dy = endRef.y - startRef.y;
  if (Math.abs(dx) >= Math.abs(dy)) {
    const midX = (startRef.x + endRef.x) / 2;
    return [
      { x: midX, y: startRef.y },
      { x: midX, y: endRef.y },
    ];
  } else {
    const midY = (startRef.y + endRef.y) / 2;
    return [
      { x: startRef.x, y: midY },
      { x: endRef.x, y: midY },
    ];
  }
}

/** コネクタの全頂点・SVGパス・中点ハンドルを算出 */
export function resolveConnector(
  conn: ConnectorEdge,
  shapesMap: Record<string, ShapeNode>
): ResolvedConnector {
  const startShape = conn.startBinding ? shapesMap[conn.startBinding.shapeId] : undefined;
  const endShape = conn.endBinding ? shapesMap[conn.endBinding.shapeId] : undefined;

  const startAnchorCenter = startShape ? getShapeCenter(startShape) : conn.startPoint;
  const endAnchorCenter = endShape ? getShapeCenter(endShape) : conn.endPoint;

  if (conn.pathType === 'straight') {
    const pStart = startShape
      ? getShapePerimeterIntersection(startShape, endAnchorCenter)
      : conn.startPoint;
    const pEnd = endShape
      ? getShapePerimeterIntersection(endShape, startAnchorCenter)
      : conn.endPoint;

    return {
      points: [pStart, pEnd],
      svgPath: `M ${pStart.x} ${pStart.y} L ${pEnd.x} ${pEnd.y}`,
      midpoints: [],
    };
  }

  if (conn.pathType === 'curved') {
    const pStart = startShape
      ? getShapePerimeterIntersection(startShape, endAnchorCenter)
      : conn.startPoint;
    const pEnd = endShape
      ? getShapePerimeterIntersection(endShape, startAnchorCenter)
      : conn.endPoint;

    const dx = pEnd.x - pStart.x;
    const dy = pEnd.y - pStart.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const offset = conn.curveOffset ?? Math.min(40, len * 0.2);

    const ctrl: Point = {
      x: (pStart.x + pEnd.x) / 2 + nx * offset,
      y: (pStart.y + pEnd.y) / 2 + ny * offset,
    };

    return {
      points: [pStart, ctrl, pEnd],
      svgPath: `M ${pStart.x} ${pStart.y} Q ${ctrl.x} ${ctrl.y} ${pEnd.x} ${pEnd.y}`,
      midpoints: [],
    };
  }

  // --- orthogonal（直交） ---
  const activeWaypoints =
    conn.waypoints.length > 0
      ? conn.waypoints
      : computeDefaultOrthogonalWaypoints(startAnchorCenter, endAnchorCenter);

  // 最初/最後の折れ点方向へ向かうレイで外周交点を算出
  const firstTarget = activeWaypoints[0] ?? endAnchorCenter;
  const lastTarget = activeWaypoints[activeWaypoints.length - 1] ?? startAnchorCenter;

  const pStart = startShape
    ? getShapePerimeterIntersection(startShape, firstTarget)
    : conn.startPoint;
  const pEnd = endShape
    ? getShapePerimeterIntersection(endShape, lastTarget)
    : conn.endPoint;

  const points = [pStart, ...activeWaypoints, pEnd];
  const svgPath = points
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`)
    .join(' ');

  // セグメント長が十分な箇所のみ中点ハンドルを生成
  const midpoints: MidpointHandle[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const segLen = Math.hypot(b.x - a.x, b.y - a.y);
    if (segLen < 24) continue;

    const isHorizontal = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
    midpoints.push({
      segmentIndex: i,
      position: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      orientation: isHorizontal ? 'horizontal' : 'vertical',
    });
  }

  return { points, svgPath, midpoints };
}
