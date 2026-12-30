import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';

// Editors and virtual lists already have complete data. Materialize a read-only
// print source only when the dashboard requests it. Chromium does not guarantee
// a capture phase for window.beforeprint.
export default function PrintContent({ children }) {
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    const prepare = () => flushSync(() => setPrinting(true));
    const clear = () => setPrinting(false);
    window.addEventListener('erp-prepare-print', prepare);
    window.addEventListener('afterprint', clear);
    return () => {
      window.removeEventListener('erp-prepare-print', prepare);
      window.removeEventListener('afterprint', clear);
    };
  }, []);
  return printing ? <div hidden data-erp-print-source="">{children()}</div> : null;
}
