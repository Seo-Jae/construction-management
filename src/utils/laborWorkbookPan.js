const SHEET_VIEWPORTS = '.sheet-scroll, .lw-grid-scroll, .lw-construction-scroll';
const MIDDLE_BUTTON_MASK = 4;

export function bindWorkbookMiddlePan(root, viewportWindow) {
  let drag;
  function finish(event) {
    if (!drag || (event?.pointerId != null && event.pointerId !== drag.id)) return;
    const { target, id } = drag;
    drag = undefined;
    target.classList.remove('lw-middle-panning');
    if (target.hasPointerCapture?.(id)) target.releasePointerCapture(id);
  }
  function begin(event) {
    if (event.button !== 1 || drag) return;
    const target = event.target?.closest?.(SHEET_VIEWPORTS);
    if (!target || !root.contains(target)) return;
    event.preventDefault();
    drag = { target, id: event.pointerId, x: event.clientX, y: event.clientY };
    target.classList.add('lw-middle-panning');
    target.setPointerCapture?.(event.pointerId);
  }
  function move(event) {
    if (!drag || event.pointerId !== drag.id) return;
    if (!(event.buttons & MIDDLE_BUTTON_MASK)) {
      finish(event);
      return;
    }
    event.preventDefault();
    const {target,x,y}=drag;
    target.scrollLeft+=event.clientX-x;
    target.scrollTop+=event.clientY-y;
    drag.x=event.clientX;
    drag.y=event.clientY;
  }
  function stopNativeScroll(event) {
    if (event.button===1&&event.target?.closest?.(SHEET_VIEWPORTS)) event.preventDefault();
  }

  root.addEventListener('pointerdown', begin, true);
  root.addEventListener('mousedown', stopNativeScroll, true);
  root.addEventListener('auxclick', stopNativeScroll, true);
  viewportWindow.addEventListener('pointermove', move, {capture:true,passive:false});
  viewportWindow.addEventListener('pointerup', finish, true);
  viewportWindow.addEventListener('pointercancel', finish, true);
  viewportWindow.addEventListener('lostpointercapture', finish, true);
  viewportWindow.addEventListener('blur', finish);
  return ()=>{
    finish();
    root.removeEventListener('pointerdown', begin, true);
    root.removeEventListener('mousedown', stopNativeScroll, true);
    root.removeEventListener('auxclick', stopNativeScroll, true);
    viewportWindow.removeEventListener('pointermove', move, true);
    viewportWindow.removeEventListener('pointerup', finish, true);
    viewportWindow.removeEventListener('pointercancel', finish, true);
    viewportWindow.removeEventListener('lostpointercapture', finish, true);
    viewportWindow.removeEventListener('blur', finish);
  };
}
