import { forwardRef, useLayoutEffect, useRef } from 'react';
import { PopoverPaper } from '@mui/material/Popover';
import { useForkRef } from '@mui/material/utils';
import { anchoredListLayout, listMaxWidth } from '../utils/anchoredList.js';

// Select·Menu·달력은 MUI의 포커스와 키보드 동작을 유지하고, 열린 목록만 재배치한다.
const AnchoredListPaper = forwardRef(function AnchoredListPaper(
  { ownerState, ...props }, ref,
) {
  const paper = useRef(null);
  const handleRef = useForkRef(ref, paper);
  const { anchorEl, anchorOrigin, open } = ownerState;
  const anchor = typeof anchorEl === 'function' ? anchorEl() : anchorEl;
  const align = anchorOrigin?.horizontal;

  useLayoutEffect(() => {
    const node = paper.current;
    if (!open || !node || !anchor?.getBoundingClientRect) return;
    const win = node.ownerDocument.defaultView;
    const field = !!node.querySelector('[role="listbox"]');
    const menu = !!node.querySelector('[role="menu"]');
    node.classList.add('erp-anchored-list');
    node.classList.toggle('erp-list-field', field);

    function place(event) {
      if (event?.type === 'scroll' && node.contains(event.target)) return;
      if (!anchor.isConnected) return;
      const box = anchor.getBoundingClientRect();
      const scale = Number(win.getComputedStyle(node).getPropertyValue('--wooklim-dashboard-scale')) || 1;
      const viewport = { width: win.innerWidth, height: win.innerHeight };
      const set = (name, value) => node.style.setProperty('--list-' + name, value + 'px');
      set('max-width', listMaxWidth(box, viewport.width, menu) / scale);
      if (field) set('width', box.width / scale);
      const layout = anchoredListLayout({
        anchor: box, viewport, align: field ? 'left' : align, gap: field ? 0 : 4,
        width: node.getBoundingClientRect().width,
        height: (node.scrollHeight + node.offsetHeight - node.clientHeight) * scale,
      });
      set('left', layout.left);
      set('top', layout.top);
      set('height', layout.maxHeight / scale);
      node.style.setProperty('--list-shift', layout.up ? '-100%' : '0%');
    }

    place();
    // MUI가 포커스를 먼저 옮기면 높이 제한이 적용된 뒤 선택값이 가려질 수 있다.
    const selected = node.querySelector('[role="option"][aria-selected="true"], .MuiMenuItem-root.Mui-selected');
    selected?.scrollIntoView({ block: 'nearest', inline: 'nearest', container: 'nearest' });
    const observer = new win.ResizeObserver(place);
    observer.observe(anchor);
    observer.observe(node);
    // 배율만 바뀌면 목록의 CSS 크기는 같아도 화면상의 너비와 기준점은 달라진다.
    const scaleObserver = new win.MutationObserver(() => place());
    scaleObserver.observe(node.ownerDocument.documentElement, { attributes: true, attributeFilter: ['style'] });
    win.addEventListener('resize', place);
    win.addEventListener('scroll', place, true);
    return () => {
      observer.disconnect();
      scaleObserver.disconnect();
      win.removeEventListener('resize', place);
      win.removeEventListener('scroll', place, true);
    };
  }, [anchor, align, open]);

  return <PopoverPaper {...props} ownerState={ownerState} ref={handleRef} />;
});

export default AnchoredListPaper;
