import { createClient } from '@supabase/supabase-js';
import { registrationFlow } from './utils/signupEmail.js';
import { createFaultMonitor } from './utils/mobileFaults.js';
import { passwordRecovery, sendResetEmail } from './utils/passwordRecovery.js';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_PUBLISHABLE_KEY =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

export const SUPABASE_AUTH_STORAGE_KEY =
  'wooklim-construction-auth-session';

// Neither signup nor password recovery should reach App's login listener or storage.
let transientClientId = 0;
function isolatedAuth(storageKey) {
  const { auth } = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth: {
      storageKey: `${storageKey}-${++transientClientId}`,
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  return auth;
}

export const registration = registrationFlow(() => isolatedAuth('wooklim-registration'));
const recoveryAuth = () => isolatedAuth('wooklim-recovery');
export const createRecovery = () => passwordRecovery(recoveryAuth);
export const requestPasswordReset = email => sendResetEmail(recoveryAuth(), email);

if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) {
  throw new Error(
    'Supabase 환경변수가 설정되지 않았습니다. VITE_SUPABASE_URL과 VITE_SUPABASE_PUBLISHABLE_KEY를 확인해주세요.',
  );
}

const monitor = createFaultMonitor(async code => {
  const { data } = await supabase.auth.getSession();
  if (data.session) return supabase.rpc('erp_mobile_fault', { p_code: code });
});

export const supabase = createClient(
  SUPABASE_URL,
  SUPABASE_PUBLISHABLE_KEY,
  {
    global: { fetch: monitor.observe((input, init) => globalThis.fetch(input, init)) },
    auth: {
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: true,
      storageKey: SUPABASE_AUTH_STORAGE_KEY,
      storage:
        typeof window !== 'undefined'
          ? window.sessionStorage
          : undefined,
    },
  },
);

if (typeof window !== 'undefined') {
  const cleanup = monitor.listen(window);
  if (import.meta.hot) import.meta.hot.dispose(cleanup);
}
