// Coordinates are viewport pixels, including dashboard zoom and the fitted floor scale.
export function cellsInDragRange(cells, start, end) {
  const left = Math.min(start.x, end.x);
  const right = Math.max(start.x, end.x);
  const top = Math.min(start.y, end.y);
  const bottom = Math.max(start.y, end.y);
  return cells.filter(({ rect }) =>
    rect.right > left && rect.left <= right && rect.bottom > top && rect.top <= bottom);
}

export function applyDragSelection(previous, keys, remove) {
  const next = new Set(previous);
  for (const key of keys) {
    if (remove) next.delete(key);
    else next.add(key);
  }
  return next;
}

const selector = 'button[data-progress-cell-key]:enabled';

export function bindProgressDrag(grid, setSelectedCells) {
  const viewport = grid.parentElement;
  let cancel;

  function startDrag(event) {
    if (!event.isPrimary || event.button !== 0 || event.pointerType === 'touch') return;
    const first = event.target.closest(selector);
    if (!first) return;
    cancel?.();
    const { pointerId, clientX: x, clientY: y } = event;
    const remove = first.dataset.progressState === 'selected';
    const origin = grid.getBoundingClientRect();
    const listeners = new AbortController();
    const { signal } = listeners;
    let cells;
    let preview = new Set();
    let pointer;
    let frame;

    // Measure once per gesture. Only update the changed highlights until pointerup.
    function paint() {
      const bounds = grid.getBoundingClientRect();
      const end = {
        x: pointer.clientX + origin.left - bounds.left,
        y: pointer.clientY + origin.top - bounds.top,
      };
      const hits = cellsInDragRange(cells, { x, y }, end);
      const next = new Set(hits.map(cell => cell.button));
      for (const button of preview) {
        if (!next.has(button)) delete button.dataset.dragPreview;
      }
      for (const button of next) {
        if (!preview.has(button)) button.dataset.dragPreview = remove ? 'remove' : 'add';
      }
      preview = next;
    }

    function update() {
      frame = null;
      const { left, right } = viewport.getBoundingClientRect();
      const before = viewport.scrollLeft;
      if (pointer.clientX < left + 20 && pointer.clientX < x) viewport.scrollLeft -= 12;
      else if (pointer.clientX > right - 20 && pointer.clientX > x) viewport.scrollLeft += 12;
      paint();
      if (before !== viewport.scrollLeft) frame = requestAnimationFrame(update);
    }

    function clear() {
      listeners.abort();
      cancelAnimationFrame(frame);
      for (const button of preview) delete button.dataset.dragPreview;
      cancel = null;
    }

    function move(e) {
      if (e.pointerId !== pointerId) return;
      if (!(e.buttons & 1)) return clear();
      if (!cells) {
        if (Math.hypot(e.clientX - x, e.clientY - y) < 4) return;
        // Capture on the grid, not a unit, so release cannot also toggle a button.
        grid.setPointerCapture(pointerId);
        cells = Array.from(grid.querySelectorAll(selector), button => ({
          button, rect: button.getBoundingClientRect(),
        })).filter(({ rect }) => rect.width && rect.height);
      }
      pointer = e;
      if (frame == null) frame = requestAnimationFrame(update);
    }

    function finish(e) {
      if (e.pointerId !== pointerId) return;
      if (cells) {
        pointer = e;
        paint();
        const keys = new Set(Array.from(preview, button => button.dataset.progressCellKey));
        setSelectedCells(previous => applyDragSelection(previous, keys, remove));
      }
      clear();
    }

    cancel = clear;
    window.addEventListener('pointermove', move, { signal });
    window.addEventListener('pointerup', finish, { signal });
    window.addEventListener('pointercancel', e => { if (e.pointerId === pointerId) clear(); }, { signal });
    grid.addEventListener('lostpointercapture', e => {
      if (e.target === grid && e.pointerId === pointerId) clear();
    }, { signal });
    window.addEventListener('keydown', e => { if (e.key === 'Escape') clear(); }, { signal });
    window.addEventListener('blur', clear, { signal });
    window.addEventListener('resize', clear, { signal });
  }

  grid.addEventListener('pointerdown', startDrag);
  return () => {
    cancel?.();
    grid.removeEventListener('pointerdown', startDrag);
  };
}
