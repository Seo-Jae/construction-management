import { createContext, useContext, useLayoutEffect } from 'react';

// Only foreground reads opt in. A fetch interceptor would also cover heartbeats,
// polling, drafts, and permission refreshes, interrupting unrelated work.
export const WorkReadContext = createContext(null);

export function useWorkLoading(pending) {
  const scope = useContext(WorkReadContext);
  useLayoutEffect(() => {
    if (pending && scope) return scope.register();
  }, [pending, scope]);
}
