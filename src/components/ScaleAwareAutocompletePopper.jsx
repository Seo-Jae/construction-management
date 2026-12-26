import { forwardRef } from 'react';
import Popper from '@mui/material/Popper';

// 아래·위 중 더 넓은 쪽에도 목록이 다 안 들어가면 목록 안에서만 스크롤한다.
const fitList = {
  name: 'fitList',
  enabled: true,
  phase: 'beforeRead',
  effect({ state, instance }) {
    const { reference, popper } = state.elements;
    const doc = popper.ownerDocument;
    // 루트 zoom 변경은 창 resize를 발생시키지 않고 입력칸만 움직일 수 있다.
    const scaleObserver = new doc.defaultView.MutationObserver(() => instance.update());
    scaleObserver.observe(doc.documentElement, { attributes: true, attributeFilter: ['style'] });
    const resizeObserver = new doc.defaultView.ResizeObserver(() => instance.update());
    if (reference.nodeType === 1) resizeObserver.observe(reference);
    return () => {
      scaleObserver.disconnect();
      resizeObserver.disconnect();
    };
  },
  fn({ state, options }) {
    const { reference, popper } = state.elements;
    const { top, bottom, width } = reference.getBoundingClientRect();
    const win = popper.ownerDocument.defaultView;
    const room = Math.max(top, win.innerHeight - bottom) - 8;
    const scale = Number(win.getComputedStyle(popper).getPropertyValue('--wooklim-dashboard-scale')) || 1;
    popper.style.setProperty('--list-room', Math.max(0, room) / scale + 'px');
    if (options.inline) {
      // 표 안에서 직접 펼치는 목록은 입력칸과 같은 배율의 좌표계를 쓴다.
      state.rects.popper.height = popper.offsetHeight;
      return;
    }
    popper.style.setProperty('--list-field-width', width + 'px');
    const box = popper.getBoundingClientRect();
    state.rects.popper.width = box.width;
    state.rects.popper.height = box.height;
  },
};
const modifiers = [fitList, { name: 'computeStyles', options: { roundOffsets: false } }];
const inlineModifiers = [{ ...fitList, options: { inline: true } }];

// MUI는 축소 전 clientWidth를 주지만, 포털과 기준점 좌표는 화면 픽셀이다.
// 목록 내부만 다시 축소해야 Popper가 위로 열 때도 실제 높이를 사용한다.
const ScaleAwareAutocompletePopper = forwardRef(function ScaleAwareAutocompletePopper(
  { style, disablePortal, ...props }, ref,
) {
  const width = style?.width;
  return (
    <Popper
      placement="bottom-start"
      modifiers={disablePortal ? inlineModifiers : modifiers}
      {...props}
      ref={ref}
      disablePortal={disablePortal}
      style={!disablePortal && typeof width === 'number'
        ? { ...style, width: `var(--list-field-width, calc(${width}px * var(--wooklim-dashboard-scale, 1)))` }
        : style}
    />
  );
});

export default ScaleAwareAutocompletePopper;
