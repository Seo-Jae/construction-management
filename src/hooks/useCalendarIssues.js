import { useEffect, useRef, useState } from 'react';
import { supabase } from '../supabaseClient';
import { dashboardRead } from '../utils/dashboardReads.js';

const EMPTY = {
  issues: [],
  access: { can_write: false, can_share_all_projects: false },
  error: '',
};
const POLL_MS = 30_000;
const TOPIC = 'dashboard-calendar-v1';
const CHANGED = 'refresh';

// Supabase reuses a channel by topic until its asynchronous unsubscribe completes.
let disconnect = Promise.resolve();

export default function useCalendarIssues(userId, projectName, monthStart) {
  const scope = JSON.stringify([userId, projectName, monthStart]);
  const [snapshot, setSnapshot] = useState(null);
  const refresh = useRef(null);
  const channel = useRef(null);

  // Only the server snapshot changes on refresh. Editor state belongs to MainDashboard.
  useEffect(() => {
    if (!userId || !projectName) return;
    let revision = 0;
    let pending = false;
    let timer;
    const load = async () => {
      window.clearTimeout(timer);
      const request = ++revision;
      const active = () => request === revision;
      pending = true;
      const [context, list] = await Promise.all([
        dashboardRead(() => supabase.rpc('main_get_calendar_issue_context', {
          p_project_name: projectName,
        }), { active }),
        dashboardRead(() => supabase.rpc('main_list_calendar_issues', {
          p_project_name: projectName, p_month_start: monthStart,
        }), { active }),
      ]);
      if (!active()) return;
      pending = false;
      if (context.error || list.error) {
        const temporary = [context, list].every(result => !result.error ||
          result.status === 0 || result.status >= 500 || result.error.code === '57014' ||
          /failed to fetch|networkerror|network request failed/i.test(result.error.message));
        setSnapshot(previous => temporary && previous?.scope === scope && previous.ready
          ? { ...previous, error: '일정 갱신 실패 · 이전 조회 결과입니다.' }
          : { ...EMPTY, scope, error: '주요일정을 불러오지 못했습니다.' });
        return;
      }
      const issues = Array.isArray(list.data) ? list.data : [];
      const access = {
        can_write: context.data?.can_write === true,
        can_share_all_projects: context.data?.can_share_all_projects === true,
      };
      setSnapshot(previous => previous?.scope === scope && !previous.error &&
        previous.access.can_write === access.can_write &&
        previous.access.can_share_all_projects === access.can_share_all_projects &&
        JSON.stringify(previous.issues) === JSON.stringify(issues)
        ? previous : { scope, ready: true, issues, access, error: '' });
    };

    // Merge a restore's visibility/focus events. A newer read supersedes any slow response.
    const onReturn = () => {
      if (document.hidden) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(load, 0);
    };
    refresh.current = load;
    timer = window.setTimeout(load, 0);
    const poll = window.setInterval(() => {
      if (!pending && !document.hidden) void load();
    }, POLL_MS);
    window.addEventListener('focus', onReturn);
    window.addEventListener('online', onReturn);
    document.addEventListener('visibilitychange', onReturn);
    return () => {
      ++revision;
      refresh.current = null;
      window.clearTimeout(timer);
      window.clearInterval(poll);
      window.removeEventListener('focus', onReturn);
      window.removeEventListener('online', onReturn);
      document.removeEventListener('visibilitychange', onReturn);
    };
  }, [userId, projectName, monthStart, scope]);

  useEffect(() => {
    if (!userId || !projectName) return;
    let disposed = false;
    let timer;
    let nextRead = 0;
    // Broadcast is only an invalidation hint. Never send or accept calendar data on it.
    const invalidate = () => {
      if (disposed || document.hidden || timer != null) return;
      timer = window.setTimeout(() => {
        timer = null;
        if (!disposed && !document.hidden) {
          nextRead = Date.now() + 1000;
          void refresh.current?.();
        }
      }, Math.max(0, nextRead - Date.now()));
    };
    disconnect.then(() => {
      if (disposed) return;
      const stream = supabase.channel(TOPIC);
      channel.current = stream;
      stream.on('broadcast', { event: CHANGED }, invalidate)
        .subscribe(status => { if (status === 'SUBSCRIBED') invalidate(); });
    }).catch(() => { /* Polling and focus refresh remain available. */ });
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      if (channel.current) {
        disconnect = supabase.removeChannel(channel.current).catch(() => {});
        channel.current = null;
      }
    };
  }, [userId, projectName]);

  const afterChange = async shared => {
    if (shared && channel.current) {
      // Do not delay a successful save or report a failed write if the socket is offline.
      void channel.current.send({ type: 'broadcast', event: CHANGED, payload: {} }).catch(() => {});
    }
    await refresh.current?.();
  };
  const current = snapshot?.scope === scope ? snapshot : null;
  return { ...(current || EMPTY), loading: Boolean(projectName && userId && !current), afterChange };
}
