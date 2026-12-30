import DashboardToast from './components/DashboardToast.jsx';
import { useEffect, useMemo, useState } from 'react';
import { Alert } from '@mui/material';
import {
  ArrowForward, ChevronRight, LockOutlined, MailOutlined, NotificationsNone,
  VisibilityOffOutlined, VisibilityOutlined,
} from '@mui/icons-material';
import './Login.css';
import SignupWizard from './components/SignupWizard.jsx';
import PasswordRecovery from './components/PasswordRecovery.jsx';
import { supabase } from './supabaseClient';
import SystemNoticeDetailDialog from './components/SystemNoticeDialog.jsx';
import { fetchSystemNotices, formatSystemNoticeDate } from './utils/systemNotices.js';

const REMEMBERED_EMAIL_KEY = 'wooklim-remembered-login-email';

export default function Login({ loginNotice = '' }) {
  const [signupOpen, setSignupOpen] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const [pendingSignup, setPendingSignup] = useState(null);
  const [email, setEmail] = useState(() =>
    window.localStorage.getItem(REMEMBERED_EMAIL_KEY) || '',
  );
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberEmail, setRememberEmail] = useState(() =>
    Boolean(window.localStorage.getItem(REMEMBERED_EMAIL_KEY)),
  );
  const [projectOptions, setProjectOptions] = useState([]);
  const [projectLoading, setProjectLoading] = useState(false);
  const [projectError, setProjectError] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState(() =>
    loginNotice
      ? { severity: 'warning', text: loginNotice }
      : null,
  );
  const [logoError, setLogoError] = useState(false);
  const [notices, setNotices] = useState([]);
  const [noticeMessage, setNoticeMessage] = useState('공지사항을 불러오는 중입니다.');
  const [noticeViewerOpen, setNoticeViewerOpen] = useState(false);
  const [selectedNoticeId, setSelectedNoticeId] = useState('');

  useEffect(() => {
    let active = true;
    let loadingNotices = false;

    const loadNotices = async () => {
      if (loadingNotices) return;
      loadingNotices = true;
      try {
        const data = await fetchSystemNotices({ screen: 'login' });
        if (active) {
          setNoticeMessage(data.length ? '' : '등록된 공지사항이 없습니다.');
          setNotices(data);
        }
      } catch (error) {
        if (active) {
          setNotices([]);
          setNoticeMessage('공지사항을 불러오지 못했습니다.');
        }
        console.error('로그인 공지사항 조회 오류:', error);
      } finally {
        loadingNotices = false;
      }
    };

    loadNotices();
    window.addEventListener('focus', loadNotices);

    return () => {
      active = false;
      window.removeEventListener('focus', loadNotices);
    };
  }, []);

  useEffect(() => {
    if (!signupOpen) return;

    let active = true;

    const loadProjectOptions = async () => {
      setProjectLoading(true);
      setProjectError('');

      const { data, error } = await supabase.rpc(
        'list_registration_projects',
      );

      if (!active) return;

      if (error) {
        console.error('회원가입 현장목록 조회 오류:', error);
        setProjectError(
          '현장목록을 불러오지 못했습니다. 잠시 후 다시 시도해주세요.',
        );
        setProjectLoading(false);
        return;
      }

      setProjectOptions(
        (Array.isArray(data) ? data : [])
          .map((row) =>
            String(row?.project_name || row || '').trim(),
          )
          .filter(Boolean),
      );
      setProjectLoading(false);
    };

    loadProjectOptions();

    return () => {
      active = false;
    };
  }, [signupOpen]);

  const visibleProjectOptions = useMemo(
    () =>
      [...new Set(projectOptions)].sort((first, second) =>
        first.localeCompare(second, 'ko', { numeric: true }),
      ),
    [projectOptions],
  );

  const handleSignupSuccess = (address, result) => {
    const duplicate = result === 'duplicate';
    setPendingSignup(null);
    setEmail(address);
    setPassword('');
    setSignupOpen(false);
    setMessage({
      severity: duplicate ? 'info' : 'success',
      text: duplicate
        ? '이미 가입된 이메일입니다. 로그인하거나 비밀번호 찾기를 이용해주세요.'
        : result === 'verified'
          ? '이메일 인증을 완료했습니다. 관리자 승인 후 로그인해 주세요.'
          : '가입 신청을 접수했습니다. 관리자 승인 후 로그인해 주세요.',
    });
  };

  const handleLogin = async (event) => {
    event.preventDefault();
    if (loading || signupOpen || recovering) return;

    setShowPassword(false);
    setLoading(true);
    setMessage(null);

    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (error) throw error;

      if (rememberEmail) {
        window.localStorage.setItem(
          REMEMBERED_EMAIL_KEY,
          email.trim().toLowerCase(),
        );
      } else {
        window.localStorage.removeItem(REMEMBERED_EMAIL_KEY);
      }
    } catch (error) {
      if (error.code === 'email_not_confirmed') {
        const address = email.trim().toLowerCase();
        setPendingSignup(prev => prev?.email === address ? prev : {email:address, resendAt:0});
        setPassword('');
        setSignupOpen(true);
        return;
      }
      console.error('로그인 오류:', error);
      const isBanned = String(error?.message || '')
        .toLowerCase()
        .includes('banned');

      setMessage({
        severity: 'error',
        text: isBanned
          ? '사용이 중지된 계정입니다. 최고관리자에게 문의해주세요.'
          : '로그인 실패: 이메일이나 비밀번호를 확인해주세요.',
      });
    } finally {
      setLoading(false);
    }
  };

  const showNotice = (id) => {
    setSelectedNoticeId(id);
    setNoticeViewerOpen(true);
  };

  return (
    <main className="erp-signin" data-brand-wait={loading ? '' : undefined} aria-busy={loading}>
      {recovering && (
        <PasswordRecovery initialEmail={email} onClose={() => setRecovering(false)}
          onSuccess={address => {
            setRecovering(false);
            setEmail(address);
            setPassword('');
            setPendingSignup(previous => previous?.email === address ? null : previous);
            setMessage({ transient: true, severity: 'success', text: '비밀번호가 변경되었습니다. 새 비밀번호로 로그인해 주세요.' });
          }} />
      )}
      {signupOpen && (
        <SignupWizard
          pending={pendingSignup}
          setPending={setPendingSignup}
          projects={visibleProjectOptions}
          loading={projectLoading}
          projectError={projectError}
          onBack={() => setSignupOpen(false)}
          onSuccess={handleSignupSuccess}
        />
      )}
      <SystemNoticeDetailDialog
        open={noticeViewerOpen}
        notices={notices}
        selectedId={selectedNoticeId}
        onSelect={setSelectedNoticeId}
        onClose={() => setNoticeViewerOpen(false)}
      />

      <div className="signin-sheet">
        <section aria-label="로그인" className="signin-account">
          <header className="signin-brand">
            {!logoError && (
              <img src="/images/wooklim-logo.png" alt="" onError={() => setLogoError(true)} />
            )}
            <div>
              <h1>욱림건설 <b>ERP</b></h1>
              <small>WOOKLIM CONSTRUCTION</small>
            </div>
          </header>
          {message?.transient ? (
            <DashboardToast severity={message.severity} message={message.text} onClose={() => setMessage(null)} />
          ) : message && (
            <Alert severity={message.severity} sx={{ mb: 2, fontSize: 13 }}>
              {message.text}
            </Alert>
          )}
          <form onSubmit={handleLogin} aria-label="계정 로그인">
            <div>
              <label htmlFor="signin-email">이메일</label>
              <div className="signin-input">
                <MailOutlined />
                <input
                  id="signin-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  disabled={loading}
                />
              </div>
            </div>
            <div>
              <label htmlFor="signin-password">비밀번호</label>
              <div className="signin-input">
                <LockOutlined />
                <input
                  id="signin-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  disabled={loading}
                />
                <button
                  type="button"
                  aria-label="비밀번호 표시"
                  aria-pressed={showPassword}
                  disabled={loading}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => setShowPassword((shown) => !shown)}
                >
                  {showPassword ? <VisibilityOffOutlined /> : <VisibilityOutlined />}
                </button>
              </div>
            </div>
            <div className="signin-options">
              <label className="signin-remember">
                <input
                  type="checkbox"
                  checked={rememberEmail}
                  onChange={(event) => {
                    const checked = event.target.checked;
                    setRememberEmail(checked);
                    if (!checked) window.localStorage.removeItem(REMEMBERED_EMAIL_KEY);
                  }}
                  disabled={loading}
                />
                아이디 기억하기
              </label>
              <button type="button" className="signin-link" disabled={loading} aria-haspopup="dialog"
                onClick={() => {
                  setMessage(null);
                  setShowPassword(false);
                  setPassword('');
                  setRecovering(true);
                }}>비밀번호 찾기</button>
            </div>
            <button className="signin-submit" type="submit" disabled={loading}>
              {loading ? '로그인 중...' : <>로그인 <ArrowForward /></>}
            </button>
          </form>
          <footer>
            처음 이용하시나요?
            <button
              type="button"
              className="signin-link"
              disabled={loading}
              aria-haspopup="dialog"
              aria-expanded={signupOpen}
              onClick={() => {
                setShowPassword(false);
                setSignupOpen(true);
              }}
            >
              회원가입 <ChevronRight />
            </button>
          </footer>
        </section>

        <section className="signin-news" aria-label="공지사항">
          <header>
            <h2><NotificationsNone /> 공지사항</h2>
            <button
              type="button"
              className="signin-link"
              disabled={!notices.length}
              aria-haspopup="dialog"
              onClick={() => showNotice(notices[0]?.id)}
            >
              전체 보기 <ChevronRight />
            </button>
          </header>
          {noticeMessage && <p role="status">{noticeMessage}</p>}
          {notices.slice(0, 3).map((notice) => (
            <button
              type="button"
              key={notice.id}
              className="signin-notice"
              aria-haspopup="dialog"
              onClick={() => showNotice(notice.id)}
            >
              <span data-category={notice.category}>{notice.category}</span>
              <strong>{notice.title}</strong>
              <time>{formatSystemNoticeDate(notice.published_at || notice.updated_at)}</time>
            </button>
          ))}
          <img src="/images/signin-site.svg" alt="" />
        </section>
      </div>
    </main>
  );
}
