const edge = 4;

export function listMaxWidth(anchor, viewportWidth, menu) {
  const available = viewportWidth - 2 * edge;
  if (!menu) return available;
  return Math.min(available, Math.max(anchor.right, viewportWidth - anchor.left) - edge);
}

// 정렬과 위·아래 여백 계산은 브라우저의 화면 좌표로 통일한다.
export function anchoredListLayout({ anchor, viewport, width, height, align = 'left', gap = 4 }) {
  const clamp = (value, max) => Math.max(edge, Math.min(value, max));
  const left = anchor.left;
  const right = anchor.right - width;
  const last = viewport.width - edge - width;
  let x = align === 'right' ? right : left;
  if (align === 'center') x = (left + right) / 2;
  if (x > last && right >= edge) x = right;
  if (x < edge && left <= last) x = left;

  const above = anchor.top - edge - gap;
  const below = viewport.height - anchor.bottom - edge - gap;
  const up = height > below && above > below;
  return {
    left: clamp(x, last),
    top: up ? anchor.top - gap : anchor.bottom + gap,
    maxHeight: Math.max(0, up ? above : below),
    up,
  };
}
