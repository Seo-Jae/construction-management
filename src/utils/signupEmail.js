export const RESEND_SECONDS = 60;

export function codeDigits(value) {
  return value.replace(/[^0-9]/g, '').slice(0, 6);
}

export function signupError(error, verifying = false) {
  if (error?.code === 'over_email_send_rate_limit' || error?.status === 429 ||
      error?.code === 'over_request_rate_limit') {
    return '요청이 많습니다. 잠시 후 다시 시도해 주세요. 메일이 왔다면 받은 번호를 먼저 입력하세요.';
  }
  if (error?.code === 'otp_expired' || error?.code === 'otp_disabled' ||
      (verifying && [400, 403, 422].includes(error?.status))) {
    return '인증번호가 일치하지 않거나 만료됐습니다. 가장 최근에 받은 번호를 확인해 주세요.';
  }
  if (error?.code === 'user_already_exists' || error?.code === 'email_exists') {
    return '이미 가입된 이메일입니다. 로그인해 주세요.';
  }
  if (error?.code === 'weak_password') return '더 안전한 비밀번호를 입력해 주세요.';
  return verifying ? '인증을 완료하지 못했습니다. 연결 상태를 확인하고 다시 시도해 주세요.'
    : '인증 메일을 요청하지 못했습니다. 이메일과 연결 상태를 확인하고 다시 시도해 주세요.';
}

// A signup confirmation can create an Auth session. Never attach it to the ERP login client.
export function registrationFlow(makeAuth) {
  async function isolated(request) {
    const auth = makeAuth();
    const { data, error } = await request(auth);
    if (error) throw error;
    if (data.session) await auth.signOut({ scope: 'local' }).catch(() => {});
    return data;
  }
  return {
    async submit(credentials) {
      const data = await isolated(auth => auth.signUp(credentials));
      if (data.user?.identities?.length === 0) return 'duplicate';
      if (!data.user?.id) throw Error('Missing signup response');
      // The server controls whether confirmation is required, including during SMTP rollout.
      return data.session ? 'submitted' : 'verify';
    },
    async confirm(email, token) {
      if (!/^[0-9]{6}$/.test(token)) throw Error('Invalid verification code');
      const data = await isolated(auth => auth.verifyOtp({ email, token, type: 'email' }));
      if (!data.user?.email_confirmed_at || data.user.email?.toLowerCase() !== email) {
        throw Error('Missing email confirmation');
      }
    },
    async resend(email) {
      await isolated(auth => auth.resend({ type: 'signup', email }));
    },
  };
}
