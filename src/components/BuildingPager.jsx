import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from '@mui/icons-material';
import './ProgressWorkspace.css';

// Observe the real viewport so changing panel widths and manual scrolling stay in sync.
export default function BuildingPager({ grid, names, onVisibleChange }) {
  const [range, setRange] = useState({ first: 0, last: 0, start: true, end: true });
  const key = JSON.stringify(names);
  useEffect(() => {
    const row = grid.current;
    const view = row?.parentElement;
    if (!view) return;
    const buildings = JSON.parse(key);
    let lastVisible;
    let frame;
    function measure() {
      const bounds = view.getBoundingClientRect();
      const boxes = [...row.children].map(el => el.getBoundingClientRect());
      // Never include a partially visible tower in a bulk update.
      const visible = boxes.flatMap((box,i) => box.left >= bounds.left - 1 && box.right <= bounds.right + 1 ? [i] : []);
      const nearest = Math.max(0, boxes.findIndex(box => box.right > bounds.left));
      const signature = visible.join(',');
      if (lastVisible !== signature) {
        onVisibleChange?.(visible.map(i => buildings[i]));
        lastVisible = signature;
      }
      setRange({ first: visible[0] ?? nearest, last: visible.at(-1) ?? nearest, start: view.scrollLeft <= 1,
        end: view.scrollLeft + view.clientWidth >= view.scrollWidth - 1 });
    }
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    const observer = new ResizeObserver(update);
    observer.observe(view);
    observer.observe(row);
    view.addEventListener('scroll', update, { passive: true });
    return () => {
      observer.disconnect();
      view.removeEventListener('scroll', update);
      cancelAnimationFrame(frame);
    };
  }, [grid, key, onVisibleChange]);
  function jump(index) {
    const view = grid.current.parentElement;
    const target = grid.current.children[index];
    if (!target) return;
    const x = target.getBoundingClientRect().left - view.getBoundingClientRect().left;
    const zoom = view.getBoundingClientRect().width / view.offsetWidth || 1;
    view.scrollBy({ left: x / zoom - 8 });
  }
  if (!names.length) return null;
  const { first, last, start, end } = range;
  const label = names[first] + (last > first ? ' – ' + names[last] : '');
  return <div className="pc-tools pc-push pc-pager">
    <button className="pc-btn" aria-label="이전 동" disabled={start} onClick={() => jump(Math.max(0, first-1))}><ChevronLeft /></button>
    <select className="pc-btn" value="" aria-label="동 이동" onChange={e => jump(+e.target.value)}>
      <option disabled value="">{label}</option>
      {names.map((name,i) => <option key={name} value={i}>{name}</option>)}
    </select>
    <button className="pc-btn" aria-label="다음 동" disabled={end} onClick={() => jump(first+1)}><ChevronRight /></button>
  </div>;
}
