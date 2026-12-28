import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_PUBLISHABLE_KEY =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

export const SUPABASE_AUTH_STORAGE_KEY =
  'wooklim-construction-auth-session';

// A signup can return a session. Keep it away from App's login listener and storage.
export async function submitRegistration(credentials) {
  const { auth } = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth: {
      storageKey: 'wooklim-registration',
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  const { data, error } = await auth.signUp(credentials);
  if (error) throw error;
  if (data.session) void auth.signOut({ scope: 'local' }).catch(() => {});
  return data.user?.identities?.length === 0;
}

if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) {
  throw new Error(
    'Supabase 환경변수가 설정되지 않았습니다. VITE_SUPABASE_URL과 VITE_SUPABASE_PUBLISHABLE_KEY를 확인해주세요.',
  );
}

export const supabase = createClient(
  SUPABASE_URL,
  SUPABASE_PUBLISHABLE_KEY,
  {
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
