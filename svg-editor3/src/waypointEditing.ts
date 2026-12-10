import { ConnectorEdge, Point, snapValue } from './connectorGeometry';

export interface DragMidpointSession {
  connectorId: string;
  /** 操作対象となる2つの新規（または既存）折れ点の waypoints 内インデックス */
  wpIndexA: number;
  wpIndexB: number;
  orientation: 'horizontal' | 'vertical';
  hasMovedBeyondThreshold: boolean;
  startPointer: Point;
}

/**
 * 1. 中点ハンドル押下時：対象セグメントにクランク用の2頂点を挿入してセッション開始
 */
export function beginMidpointDrag(
  conn: ConnectorEdge,
  resolvedPoints: Point[],
  segmentIndex: number,
  orientation: 'horizontal' | 'vertical',
  pointer: Point,
  gridSize: number,
  snapEnabled: boolean
): { updatedWaypoints: Point[]; session: DragMidpointSession } {
  // まだ waypoints が空（自動ルーティング状態）なら現在の解決済み中間点を実体化
  const baseWaypoints: Point[] =
    conn.waypoints.length > 0
      ? conn.waypoints.map((p) => ({ ...p }))
      : resolvedPoints.slice(1, -1).map((p) => ({ ...p }));

  const a = resolvedPoints[segmentIndex];
  const b = resolvedPoints[segmentIndex + 1];
  const step = Math.max(snapEnabled ? gridSize * 2 : 24, 16);

  let wpA: Point;
  let wpB: Point;

  if (orientation === 'horizontal') {
    const midX = snapValue((a.x + b.x) / 2, gridSize, snapEnabled);
    const half = Math.min(step / 2, Math.abs(b.x - a.x) * 0.35);
    const dir = b.x >= a.x ? 1 : -1;
    wpA = { x: midX - dir * half, y: a.y };
    wpB = { x: midX + dir * half, y: b.y };
  } else {
    const midY = snapValue((a.y + b.y) / 2, gridSize, snapEnabled);
    const half = Math.min(step / 2, Math.abs(b.y - a.y) * 0.35);
    const dir = b.y >= a.y ? 1 : -1;
    wpA = { x: a.x, y: midY - dir * half };
    wpB = { x: b.x, y: midY + dir * half };
  }

  // resolvedPoints[0] は pStart なので、waypoints への挿入位置は segmentIndex
  const insertAt = Math.min(Math.max(segmentIndex, 0), baseWaypoints.length);
  baseWaypoints.splice(insertAt, 0, wpA, wpB);

  return {
    updatedWaypoints: baseWaypoints,
    session: {
      connectorId: conn.id,
      wpIndexA: insertAt,
      wpIndexB: insertAt + 1,
      orientation,
      hasMovedBeyondThreshold: false,
      startPointer: pointer,
    },
  };
}

/**
 * 2. ドラッグ中の更新：グリッドスナップ＋軸ロックでクランクを移動
 */
export function updateMidpointDrag(
  waypoints: Point[],
  session: DragMidpointSession,
  pointer: Point,
  gridSize: number,
  snapEnabled: boolean,
  alignCandidates: Point[] = [] // 他頂点や図形中心などのアライメント候補
): Point[] {
  const next = waypoints.map((p) => ({ ...p }));
  const wpA = next[session.wpIndexA];
  const wpB = next[session.wpIndexB];
  if (!wpA || !wpB) return next;

  if (Math.hypot(pointer.x - session.startPointer.x, pointer.y - session.startPointer.y) > 4) {
    session.hasMovedBeyondThreshold = true;
  }

  const alignThreshold = 6;

  if (session.orientation === 'horizontal') {
    // 水平セグメントを引く → Y座標を垂直移動
    let targetY = snapValue(pointer.y, gridSize, snapEnabled);
    for (const cand of alignCandidates) {
      if (Math.abs(cand.y - pointer.y) < alignThreshold) {
        targetY = cand.y;
        break;
      }
    }
    wpA.y = targetY;
    wpB.y = targetY;

    // 隣接する前後の折れ点も同じ水平ラインなら連動させる
    const prev = next[session.wpIndexA - 1];
    const after = next[session.wpIndexB + 1];
    if (prev && Math.abs(prev.x - wpA.x) < 1e-3) prev.y = targetY;
    if (after && Math.abs(after.x - wpB.x) < 1e-3) after.y = targetY;
  } else {
    // 垂直セグメントを引く → X座標を水平移動
    let targetX = snapValue(pointer.x, gridSize, snapEnabled);
    for (const cand of alignCandidates) {
      if (Math.abs(cand.x - pointer.x) < alignThreshold) {
        targetX = cand.x;
        break;
      }
    }
    wpA.x = targetX;
    wpB.x = targetX;

    const prev = next[session.wpIndexA - 1];
    const after = next[session.wpIndexB + 1];
    if (prev && Math.abs(prev.y - wpA.y) < 1e-3) prev.x = targetX;
    if (after && Math.abs(after.y - wpB.y) < 1e-3) after.x = targetX;
  }

  return next;
}

/**
 * 3. ドロップ時のクリーンアップ：一直線上の冗長な折れ点や重複点を削除
 */
export function simplifyWaypoints(
  pStart: Point,
  waypoints: Point[],
  pEnd: Point,
  tolerance = 2
): Point[] {
  const full = [pStart, ...waypoints, pEnd];

  // 近接点の重複除去
  const deduped: Point[] = [full[0]];
  for (let i = 1; i < full.length; i++) {
    const prev = deduped[deduped.length - 1];
    if (Math.hypot(full[i].x - prev.x, full[i].y - prev.y) > tolerance) {
      deduped.push(full[i]);
    }
  }

  // 共線（ほぼ一直線）の中間点を除去
  const cleaned: Point[] = [deduped[0]];
  for (let i = 1; i < deduped.length - 1; i++) {
    const prev = cleaned[cleaned.length - 1];
    const curr = deduped[i];
    const next = deduped[i + 1];

    const isCollinearX =
      Math.abs(prev.x - curr.x) <= tolerance && Math.abs(curr.x - next.x) <= tolerance;
    const isCollinearY =
      Math.abs(prev.y - curr.y) <= tolerance && Math.abs(curr.y - next.y) <= tolerance;

    if (!isCollinearX && !isCollinearY) {
      cleaned.push(curr);
    }
  }
  cleaned.push(deduped[deduped.length - 1]);

  // pStart と pEnd を除いた中間 waypoints のみ返す
  return cleaned.slice(1, -1);
}
