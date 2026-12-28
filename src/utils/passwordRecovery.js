export const recoveryAddress = value => value.trim().toLowerCase();

// A recovery session must never become a login session in the ERP client.
export async function sendResetEmail(auth, address) {
  const email = recoveryAddress(address);
  if (!email) throw Error('Missing email');
  const { error } = await auth.resetPasswordForEmail(email);
  // Do not disclose whether an address is registered.
  if (error && error.code !== 'user_not_found') throw error;
}

export function passwordRecovery(makeAuth) {
  let verified = null;
  async function release(auth) {
    try { await auth.signOut({ scope: 'local' }); } catch { /* ephemeral, no storage */ }
  }
  async function cancel() {
    const current = verified;
    verified = null;
    if (current) await release(current);
  }
  async function verify(address, token) {
    await cancel();
    const email = recoveryAddress(address);
    if (!email || !/^\d{6}$/.test(token)) throw Error('Invalid code');
    const auth = makeAuth();
    const { data, error } = await auth.verifyOtp({ email, token, type: 'recovery' });
    if (error || !data?.session || !data.user?.id || data.user.email?.toLowerCase() !== email ||
        data.session.user?.id !== data.user.id) {
      if (data?.session) await release(auth);
      throw error || Error('Invalid recovery session');
    }
    verified = auth;
  }
  async function change(password, confirmation) {
    if (!verified || password !== confirmation || password.length < 8 || password.length > 128) {
      throw Error('Invalid password change');
    }
    const { data, error } = await verified.updateUser({ password });
    if (error || !data?.user?.id) throw error || Error('Password update failed');
    await cancel();
  }
  return { verify, change, cancel };
}

export function resetError(error, step) {
  if (error?.status === 429 || error?.code === 'over_email_send_rate_limit')
    return '요청이 많습니다. 잠시 후 다시 시도해 주세요.';
  if (error?.code === 'same_password') return '현재와 다른 비밀번호를 입력해 주세요.';
  if (error?.code === 'weak_password') return '더 안전한 비밀번호를 입력해 주세요.';
  if (step === 'code') return '인증번호가 올바르지 않거나 만료되었습니다. 최근 재설정 메일을 확인해 주세요.';
  if (step === 'password') return '변경하지 못했습니다. 다시 시도하거나 새 인증번호를 요청해 주세요.';
  return '메일을 요청하지 못했습니다. 이메일 주소와 네트워크를 확인해 주세요.';
}
