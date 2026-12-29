import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import createCache from '@emotion/cache';

function copyClaimStyle(doc, source) {
  // A deployment can retire a hashed CSS URL while the dashboard is still open.
  // Reuse the rules already loaded by this dashboard so the two windows match.
  if (source.href && source.sheet && new URL(source.href).origin === window.location.origin) {
    try {
      const style = doc.createElement('style');
      style.media = source.media;
      style.textContent = Array.from(source.sheet.cssRules, rule => rule.cssText).join('\n');
      return style;
    } catch (error) {
      if (error.name !== 'SecurityError') throw error;
    }
  }
  const copy = doc.importNode(source, true);
  if (source.href) copy.href = source.href;
  return copy;
}

export function useClaimWindow(projectName, onError, onDetach, dashboardScale = 1) {
  const current = useRef(null);
  const [sheet, setSheet] = useState(null);

  const open = useCallback((reserved) => {
    const existing = current.current;
    if (existing && !existing.win.closed) {
      existing.win.focus();
      return true;
    }
    // Open synchronously on the click, including before any draft/contract requests.
    const screen = window.screen;
    const width = screen.availWidth > 16 ? screen.availWidth - 16 : 1480;
    const height = screen.availHeight > 48 ? screen.availHeight - 48 : 860;
    const left = (screen.availLeft || 0) + 8;
    const top = (screen.availTop || 0) + 4;
    if (reserved?.closed) return false;
    const win = reserved || window.open('', '_blank',
      `popup=yes,resizable=yes,scrollbars=yes,width=${width},height=${height},left=${left},top=${top}`);
    if (!win) {
      onError('기성 내역서 창을 열 수 없습니다. 팝업을 허용한 뒤 다시 눌러 주세요.');
      return false;
    }
    const doc = win.document;
    if (reserved) doc.body.replaceChildren();
    doc.title = projectName + ' · 기성 내역서 작성';
    doc.documentElement.lang = 'ko';
    // Static app styles and dynamic MUI rules must both live in the child document.
    for (const style of document.head.querySelectorAll('style:not([data-emotion]),link[rel="stylesheet"]')) {
      doc.head.append(copyClaimStyle(doc, style));
    }
    const root = doc.createElement('main');
    root.className = 'wooklim-admin-ui erp-interior pcr-window';
    doc.body.append(root);
    const cache = createCache({ key: 'claim', container: doc.head, prepend: true });
    const session = { win, root, cache };
    current.current = session;
    setSheet(session);
    win.focus();
    return true;
  }, [projectName, onError]);

  // The popup has its own document. Keep an open sheet mounted when the scale changes.
  useLayoutEffect(() => {
    if (!sheet || sheet.win.closed) return;
    const { style } = sheet.win.document.documentElement;
    style.setProperty('zoom', String(dashboardScale));
    style.setProperty('--wooklim-dashboard-viewport-height', `${100 / dashboardScale}vh`);
  }, [sheet, dashboardScale]);

  useEffect(() => {
    if (!sheet) return;
    const { win } = sheet;
    const commitCell = () => {
      const active = sheet.root.querySelector('iframe')?.contentDocument?.activeElement;
      if (active?.matches('input,textarea')) active.blur();
    };
    const detached = () => {
      if (current.current !== sheet) return;
      current.current = null;
      onDetach();
      setSheet(null);
    };
    win.addEventListener('beforeunload', commitCell);
    win.addEventListener('pagehide', detached);
    // Electron can destroy a native window without a pagehide event.
    const timer = window.setInterval(() => { if (win.closed) detached(); }, 400);
    return () => {
      window.clearInterval(timer);
      win.removeEventListener('beforeunload', commitCell);
      win.removeEventListener('pagehide', detached);
      if (!win.closed) win.close();
    };
  }, [sheet, onDetach]);

  return { sheet, open };
}
