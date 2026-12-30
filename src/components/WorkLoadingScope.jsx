import { useCallback, useMemo, useState } from 'react';
import { WorkReadContext, useWorkLoading } from '../hooks/useWorkLoading.js';
import './workLoading.css';

function PageRead({ pending }) {
  useWorkLoading(pending);
  return null;
}

export default function WorkLoadingScope({ children, pageKey, pending }) {
  const [count, setCount] = useState(0);
  // Give each operation its own timer. Switching sites cancels all old
  // subscriptions without remounting a sheet or losing an unsaved draft.
  const register = useCallback(() => {
    let visible = false;
    const timer = setTimeout(() => {
      visible = true;
      setCount(n => n + 1);
    }, 301);
    return () => {
      clearTimeout(timer);
      if (visible) setCount(n => n - 1);
    };
  }, []);
  const scope = useMemo(() => ({ register, pageKey }), [register, pageKey]);
  return <WorkReadContext.Provider value={scope}>
    <PageRead pending={pending} />
    {children}
    {count > 0 && <div className="wl-work-wait" role="status" aria-label="현장 정보를 불러오는 중">
      <picture>
        <source media="(prefers-reduced-motion: reduce)" srcSet="/images/wooklim-loading-still.png" />
        <img src="/images/wooklim-loading.gif" alt="" />
      </picture>
    </div>}
  </WorkReadContext.Provider>;
}
