import { useLayoutEffect, useRef } from 'react';
import { showNotice } from '../utils/erpFeedback.js';

export default function DashboardToast({ message, severity = 'info', onClose, mobile = false }) {
  const anchor = useRef(null);
  const close = useRef(onClose);
  useLayoutEffect(() => { close.current = onClose; });
  useLayoutEffect(() => {
    if (!message) return;
    return showNotice(message, severity, {
      doc: anchor.current.ownerDocument,
      onClose: () => close.current?.(),
      mobile,
    });
  }, [message, severity, mobile]);

  // Unlike a wrapper div, a template has no layout box in a flex/grid container.
  return <template ref={anchor} />;
}
