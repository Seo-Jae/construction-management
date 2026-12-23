import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import CloseIcon from '@mui/icons-material/Close';

// The content stays owned by its card. Only its position moves into the shared rail.
export default function FieldPanel({ panel, title, subtitle, children, actions, busy = false }) {
  const heading = useId();
  const root = useRef(null);
  const { host, active, close } = panel;
  useEffect(() => {
    if (!host) return;
    root.current?.focus({ preventScroll: true });
    root.current?.querySelector('.field-pane-body')?.scrollTo(0, 0);
  }, [host, active]);
  useEffect(() => {
    if (!host || busy) return;
    const escape = event => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing ||
          document.querySelector('.MuiModal-root:not([aria-hidden="true"])')) return;
      close();
    };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [host, busy, close]);

  if (!host) return null;
  return createPortal(
    <section ref={root} tabIndex={-1} aria-labelledby={heading} className="field-pane erp-dialog">
      <header className="field-pane-head">
        <h2 id={heading}>{title}</h2>
        <button type="button" aria-label="닫기" disabled={busy} onClick={close}><CloseIcon /></button>
      </header>
      {subtitle && <div className="field-pane-meta">{subtitle}</div>}
      <div className="field-pane-body">{children}</div>
      {actions && <footer className="field-pane-actions">{actions}</footer>}
    </section>, host
  );
}
