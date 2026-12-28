import { useLayoutEffect } from 'react';

// Account for the actual type rows, target lines, tower labels and horizontal scrollbar.
// Measure only when layout changes, never on a household click or horizontal scroll.
export default function useFittedFloors(gridRef, floors) {
  useLayoutEffect(() => {
    const row = gridRef.current;
    const view = row?.parentElement;
    if (!view || !floors) return;
    let lastHeight, lastRowHeight;
    function fit() {
      if (!view.clientHeight || (view.clientHeight === lastHeight && row.offsetHeight === lastRowHeight)) return;
      row.style.zoom = '';
      row.style.setProperty('--pc-row', '22px');
      const available = view.clientHeight - 2;
      const extra = row.offsetHeight - available;
      if (extra > 0) {
        const height = Math.max(13, 22 - Math.ceil(extra / floors));
        row.style.setProperty('--pc-row', height + 'px');
        // On short windows the type labels and floor numbers must also fit.
        if (row.offsetHeight > available && available > 0) {
          row.style.zoom = String(available / row.offsetHeight);
        }
      }
      lastHeight = view.clientHeight;
      lastRowHeight = row.offsetHeight;
    }
    fit();
    // Fitting changes the observed grid height. Batch those writes outside delivery.
    let frame;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(fit);
    });
    observer.observe(view);
    observer.observe(row);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [gridRef, floors]);
}
