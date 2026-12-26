import { forwardRef } from 'react';
import Popper from '@mui/material/Popper';

// 아래·위 중 더 넓은 쪽에도 목록이 다 안 들어가면 목록 안에서만 스크롤한다.
const fitList = {
  name: 'fitList',
  enabled: true,
  phase: 'beforeRead',
  fn({ state }) {
    const { reference, popper } = state.elements;
    const { top, bottom } = reference.getBoundingClientRect();
    const win = popper.ownerDocument.defaultView;
    const room = Math.max(top, win.innerHeight - bottom) - 8;
    const scale = Number(win.getComputedStyle(popper).getPropertyValue('--wooklim-dashboard-scale')) || 1;
    popper.style.setProperty('--list-room', Math.max(0, room) / scale + 'px');
    state.rects.popper.height = popper.offsetHeight;
  },
};
const modifiers = [fitList];

// MUI는 축소 전 clientWidth를 주지만, 포털과 기준점 좌표는 화면 픽셀이다.
// 목록 내부만 다시 축소해야 Popper가 위로 열 때도 실제 높이를 사용한다.
const ScaleAwareAutocompletePopper = forwardRef(function ScaleAwareAutocompletePopper(
  { style, disablePortal, ...props }, ref,
) {
  const width = style?.width;
  return (
    <Popper
      placement="bottom-start"
      modifiers={modifiers}
      {...props}
      ref={ref}
      disablePortal={disablePortal}
      style={!disablePortal && typeof width === 'number'
        ? { ...style, width: `calc(${width}px * var(--wooklim-dashboard-scale, 1))` }
        : style}
    />
  );
});

export default ScaleAwareAutocompletePopper;
