import { useEffect, useState } from 'react';
import { Dialog } from '@mui/material';
import { createRecovery, requestPasswordReset } from '../supabaseClient';
import { codeDigits, RESEND_SECONDS } from '../utils/signupEmail.js';
import { recoveryAddress, resetError } from '../utils/passwordRecovery.js';
import './Signup.css';

export default function PasswordRecovery({ initialEmail, onClose, onSuccess }) {
  const [flow] = useState(createRecovery);
  const [address, setAddress] = useState(initialEmail);
  const [step, setStep] = useState('email');
  const [token, setToken] = useState('');
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [remaining, setRemaining] = useState(0);
  const email = recoveryAddress(address);
  useEffect(() => () => { void flow.cancel(); }, [flow]);
  useEffect(() => {
    if (!remaining) return;
    const timer = setTimeout(() => setRemaining(n => n - 1), 1000);
    return () => clearTimeout(timer);
  }, [remaining]);

  function restart() {
    void flow.cancel();
    setPassword('');
    setRepeat('');
    setToken('');
    setError('');
    setStep('email');
    setRemaining(0);
  }

  async function submit(event, action = step) {
    event.preventDefault();
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      if (action === 'received') {
        setStep('code');
      } else if (action === 'email') {
        if (remaining) return;
        await requestPasswordReset(email);
        setRemaining(RESEND_SECONDS);
        setToken('');
        setStep('code');
      } else if (action === 'code') {
        await flow.verify(email, token);
        setToken('');
        setStep('password');
      } else {
        if (password !== repeat) return setError('새 비밀번호와 확인 값이 다릅니다.');
        await flow.change(password, repeat);
        onSuccess(email);
      }
    } catch (err) {
      setError(resetError(err, action));
    } finally {
      setBusy(false);
    }
  }

  const send = step === 'email';
  const code = step === 'code';
  return (
    <Dialog open maxWidth={false} aria-labelledby="reset-title"
      onClose={() => { if (!busy) onClose(); }}
      slotProps={{ paper: { sx: { width: 440, m: 1.5, borderRadius: '6px' } } }}>
      <form className="wj wj-signup" onSubmit={submit}>
        <header id="reset-title">비밀번호 찾기
          <span>{send ? '이메일 입력' : code ? '본인 인증' : '새 비밀번호 설정'}</span>
          <button type="button" className="wj-close" disabled={busy} aria-label="닫기" onClick={onClose}>×</button>
        </header>
        <main key={step} style={{ overflowY: 'auto' }}>
          {send ? <>
            <label>가입 이메일
              <input type="email" required autoFocus autoComplete="email" disabled={busy}
                value={address} onChange={e => setAddress(e.target.value)} />
            </label>
            <p>가입한 주소로 6자리 인증번호를 보내드립니다. 이미 재설정 메일을 받으셨다면 바로 인증번호를 입력하세요.</p>
          </> : <div className="wj-address" role="status">
            <strong>{email}</strong>
            <p>{code ? '비밀번호 재설정 메일의 인증번호를 입력해 주세요. 메일이 보이지 않으면 스팸메일함도 확인해 주세요.'
              : '인증이 완료되었습니다. 변경 후 새 비밀번호로 로그인해 주세요.'}</p>
          </div>}
          {code && <>
            <label className="wj-code">인증번호
              <input required autoFocus inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}"
                value={token} disabled={busy} onChange={e => setToken(codeDigits(e.target.value))} />
            </label>
            <button type="button" onClick={event => submit(event, 'email')} disabled={busy || remaining > 0}>
              번호 재발송{remaining > 0 ? ' (' + remaining + '초)' : ''}
            </button>
          </>}
          {step === 'password' && <>
            <label>새 비밀번호 (8자 이상)
              <input type="password" autoFocus required autoComplete="new-password" minLength={8} maxLength={128}
                disabled={busy} value={password} onChange={e => setPassword(e.target.value)} />
            </label>
            <label>새 비밀번호 확인
              <input type="password" required autoComplete="new-password" minLength={8} maxLength={128}
                disabled={busy} value={repeat} onChange={e => setRepeat(e.target.value)} />
            </label>
          </>}
          {error && <p role="alert">{error}</p>}
        </main>
        <footer>
          {send ? <button type="button" disabled={busy} onClick={event => {
            if (event.currentTarget.form.reportValidity()) submit(event, 'received');
          }}>받은 인증번호 입력</button>
            : <button type="button" disabled={busy} onClick={restart}>처음으로</button>}
          <button type="submit" className="wj-primary" value={step} disabled={busy || (code && token.length !== 6)}>
            {busy ? '처리 중…' : send ? '인증번호 발송' : code ? '인증번호 확인' : '비밀번호 변경'}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}
