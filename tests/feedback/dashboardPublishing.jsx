import DashboardPageHeader from '../../src/components/DashboardPageHeader.jsx';
import MainDashboard from '../../src/page/MainDashboard.jsx';
import { supabase } from './fixtures.js';

export async function checkDashboardPublishing({ render, one, waitFor, sleep, click, check }) {
  const header = document.createElement('div');
  header.className = 'dashboard-header-actions';
  document.body.prepend(header);
  const original = { ...supabase };
  const writes = [];
  const channels = new Set();
  const signals = [];
  supabase.channel = topic => ({
    topic,
    on(type, filter, receive) {
      this.receive = message => {
        if (message.type === type && message.event === filter.event) receive(message);
      };
      return this;
    },
    subscribe(onStatus) { this.onStatus = onStatus; channels.add(this); return this; },
    async send(message) {
      signals.push(message);
      for (const peer of channels) if (peer !== this && peer.topic === topic) peer.receive(message);
      return 'ok';
    },
  });
  supabase.removeChannel = async channel => { channels.delete(channel); };
  const notifications = [
    { id: 'one', title: '기존 공지', display_target: 'dashboard' },
    { id: 'two', title: '로그인 전용 안내', display_target: 'login' },
  ].map(row => ({ ...row, category: '공지', summary: '공지 요약', content: '공지 본문', image_paths: [] }));
  const fill = async (element, value) => {
    const proto = Object.getPrototypeOf(element);
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
    await sleep(35);
  };
  const admin = '관리자';
  const superAdmin = '최고관리자';
  let role;
  supabase.storage = { from: () => ({ list: async () => ({ data: [] }) }) };
  supabase.from = table => ({
    select() { return this; }, eq() { return this; }, order() { return this; },
    in(field, values) { this.targets = values; return this; },
    limit() { return this; }, or() { return this; }, range() { return this; },
    then(resolve) {
      resolve({ data: table === 'system_notice_posts'
        ? notifications.filter(row => !this.targets || this.targets.includes(row.display_target)) : [] });
    },
    insert(row) { check(table === 'system_notice_posts' && role === superAdmin, 'wrong notice writer'); this.row = row; return this; },
    single() { writes.push(this.row); return { data: this.row }; },
  });
  supabase.rpc = async (name, args) => {
    if (name === 'main_get_calendar_issue_context') {
      return { data: { can_write: true, can_share_all_projects: [admin, superAdmin].includes(role) } };
    }
    if (name === 'main_save_calendar_issue') writes.push(args);
    return { data: [] };
  };
  const main = userRole => {
    role = userRole;
    render(<MainDashboard key={role} userRole={role} userId={role} projectName="검증 현장"
      headerContainer={header} viewYear={2026} viewMonth={11} setupReady />);
  };
  const openNotices = () => click('button[aria-label="공지사항 열기"]');
  const writeButton = () => [...document.querySelectorAll('.notice-columns button')].find(button => button.textContent.trim() === '공지 작성');
  const scope = () => Array.from(document.querySelectorAll('input[name="calendar-scope"]'));
  try {
    for (const canWrite of [false, true]) {
      role = canWrite ? superAdmin : admin;
      render(<DashboardPageHeader key={role} title={role} container={header} userId={role} canWriteNotices={canWrite} />);
      await waitFor(() => header.textContent.includes(role), 'header ' + role);
      await openNotices();
      await waitFor(() => one('.notice-article')?.textContent.includes('기존 공지'), 'notice list ' + role);
      check(!one('.notice-columns').textContent.includes('로그인 전용 안내'), 'login notice visible');
      check(Boolean(writeButton()) === canWrite, 'incorrect notice permission');
      if (!canWrite) continue;
      writeButton().click();
      await waitFor(() => one('input[name="notice-target"]'), 'new notice');
      await sleep(300);
      const form = one('input[name="notice-target"]').closest('.MuiDialog-paper');
      const title = form.querySelector('input[type="text"]');
      check(title.value === '' && form.querySelector(':checked').value === 'dashboard', 'new notice default');
      const [summary, content] = form.querySelectorAll('textarea:not([aria-hidden])');
      await fill(title, '새 현장 공지');
      await fill(summary, '목록용 요약');
      await fill(content, '신규 공지 본문');
      await click('.MuiDialogActions-root button', '저장');
      await waitFor(() => one('.notice-article')?.textContent.includes('신규 공지 본문'), 'new notice selected');
      check(writes.length === 1 && writes[0].title === '새 현장 공지' && writes[0].id !== 'one', 'notice insert');
    }
    main(superAdmin);
    await waitFor(() => one('.field-layout'), 'site dashboard');
    await openNotices();
    await waitFor(writeButton, 'panel notice action');
    writeButton().click();
    await waitFor(() => one('input[name="notice-target"]'), 'panel editor');
    await click('.MuiDialogActions-root button', '취소');
    check(writes.length === 1, 'cancel wrote notice');
    for (const current of [superAdmin, admin, '담당자']) {
      main(current);
      await waitFor(() => one('.field-identity span')?.textContent === current, 'role');
      await click('button[aria-label="일정 등록"]');
      await waitFor(() => one('.field-schedule-form'), 'schedule');
      if (current === '담당자') {
        check(scope().length === 0, 'unauthorized global scope');
      } else {
        check(scope().length === 2 && scope()[0].checked, 'site default');
        if (current === admin) scope()[1].click();
      }
      await fill(one('.field-schedule-form textarea'), '현장 일정 검증');
      await click('.field-pane-actions button', '저장');
      check(writes.at(-1)?.p_project_name === '검증 현장' && writes.at(-1)?.p_share_all_projects === (current === admin), 'wrong scope');
      await waitFor(() => !one('.field-schedule-form'), 'saved');
    }
    check(writes.length === 4, 'unexpected or missing writes');
    check(signals.length === 1, 'only a shared save should notify other sites');
    await checkSharedCalendar({ render, one, waitFor, sleep, click, check, fill, channels });
    check(signals.length === 6 && signals.every(message => Object.keys(message.payload).length === 0),
      'missing calendar invalidation or leaked row data');
  } finally {
    render(null);
    await sleep(60);
    header.remove();
    delete supabase.storage;
    delete supabase.channel;
    delete supabase.removeChannel;
    Object.assign(supabase, original);
  }
  check(channels.size === 0, 'leaked dashboard channel');
}

// Two isolated RPC scopes in the Windows renderer. Deliver only signals actually sent by the app.
async function checkSharedCalendar({ render, one, waitFor, sleep, click, check, fill, channels }) {
  const sender = '관리 현장';
  const receiver = '수신 현장';
  const day = '.field-day[aria-label^="2026년 12월 17일"]';
  const staffMark = () => one('#staff ' + day + ' .is-issue');
  const staffDetail = () => one('#staff .field-issue p')?.textContent;
  const staffDraft = '#staff .field-schedule-form';
  const field = selector => one(selector + ' textarea:not([aria-hidden])');
  const rpc = supabase.rpc;
  let row = null;
  let reads = 0;
  let delayed;
  supabase.rpc = async (name, args) => {
    const manager = args?.p_project_name === sender;
    if (name === 'main_get_calendar_issue_context') {
      return { data: { can_write: true, can_share_all_projects: manager } };
    }
    if (name === 'main_list_calendar_issues') {
      const visible = row && (manager || row.share_all_projects) &&
        row.issue_date.startsWith(args.p_month_start.slice(0, 7));
      const data = visible ? [{ ...row, can_edit: manager }] : [];
      if (args.p_project_name === receiver) {
        reads++;
        if (delayed === true) return new Promise(resolve => { delayed = () => resolve({ data }); });
      }
      return { data };
    }
    if (name === 'main_save_calendar_issue') {
      check(manager && args.p_issue_id === (row?.id ?? null), 'unexpected calendar write');
      row = { id: 91, project_name: sender, issue_date: args.p_issue_date, content: args.p_content,
        share_all_projects: args.p_share_all_projects, author_name: '검증 관리자' };
      return { data: row };
    }
    if (name === 'main_delete_calendar_issue') {
      check(row && args.p_issue_id === row.id, 'wrong calendar delete');
      row = null;
      return { data: true };
    }
    return rpc(name, args);
  };
  const show = month => render(<>
    <div id="manager"><MainDashboard userRole="관리자" userId="manager" projectName={sender}
      viewYear={2026} viewMonth={11} setupReady /></div>
    <div id="staff"><MainDashboard userRole="담당자" userId="receiver" projectName={receiver}
      viewYear={2026} viewMonth={month} handlePrevMonth={() => show(month - 1)}
      handleNextMonth={() => show(month + 1)} setupReady /></div>
  </>);
  const save = async () => {
    await click('#manager .field-pane-actions button', '저장');
    await waitFor(() => !one('#manager .field-schedule-form'), 'manager save');
  };
  const edit = async (text, changeScope = false) => {
    await click('#manager ' + day);
    await click('#manager [aria-label="일정 수정"]');
    check(one('#manager .field-schedule-scope label:last-child input').checked === row.share_all_projects, 'lost scope');
    if (changeScope) await click('#manager .field-schedule-scope input:not(:checked)');
    await fill(field('#manager .field-schedule-form'), text);
    await save();
  };
  const resume = async (target, event, visible) => {
    const before = reads;
    target.dispatchEvent(new Event(event));
    await waitFor(() => reads > before && visible(), event + ' did not refresh the open calendar');
  };

  show(11);
  await waitFor(() => channels.size === 2 && one('#staff button[aria-label="일정 등록"]') &&
    one('#manager button[aria-label="일정 등록"]'), 'two connected calendars');
  check(!staffMark(), 'staff calendar must start empty');
  await click('#staff .field-day[aria-label^="2026년 12월 18일"]');
  await fill(field(staffDraft), '담당자 미저장 초안');
  await click('#manager ' + day);
  await click('#manager .field-schedule-scope label:last-child input');
  await fill(field('#manager .field-schedule-form'), '전 현장 일정');
  await resume(window, 'focus', () => field('#manager .field-schedule-form')?.value === '전 현장 일정');
  check(one('#manager .field-schedule-scope label:last-child input').checked, 'focus cleared share setting');
  await save();
  await waitFor(staffMark, 'staff shared day marker via broadcast');
  check(field(staffDraft)?.value === '담당자 미저장 초안' &&
    one(staffDraft + ' input')?.value === '26-12-18', 'incoming change overwrote draft');
  await resume(window, 'focus', () => field(staffDraft)?.value === '담당자 미저장 초안');
  await click('#staff .field-pane-actions button', '취소');
  await click('#staff ' + day);
  await waitFor(() => staffDetail() === '전 현장 일정', 'shared content');
  check(one('#staff .field-issue header').textContent.includes('전체현장') &&
    one('#staff .field-issue strong').textContent === sender, 'wrong origin or scope');
  check(!one('#staff .field-issue button'), 'staff may not edit another user’s shared issue');
  await edit('수정된 일정');
  await waitFor(() => staffDetail() === '수정된 일정', 'open staff panel update via broadcast');
  check(document.querySelectorAll('#staff .field-issue').length === 1, 'duplicate shared issue');
  await edit('현장 전용으로 변경', true);
  await waitFor(() => !staffMark() && !staffDetail(), 'previously shared item not withdrawn');
  await edit('다시 전 현장 공유', true);
  await waitFor(() => staffMark() && staffDetail() === row.content, 'reshare did not reach staff');

  // A missed signal and a slow previous response must not leave stale content after app return.
  delayed = true;
  window.dispatchEvent(new Event('focus'));
  await waitFor(() => typeof delayed === 'function', 'slow calendar response');
  row = { ...row, content: '복귀 시 수정본' };
  await resume(window, 'focus', () => staffDetail() === row.content);
  delayed();
  await sleep(80);
  check(staffDetail() === row.content, 'late response restored stale content');
  row = { ...row, content: '창 복원 후 수정본' };
  await resume(document, 'visibilitychange', () => staffDetail() === row.content);
  row = { ...row, content: '네트워크 복귀 후 수정본' };
  await resume(window, 'online', () => staffDetail() === row.content);
  row = { ...row, content: '채널 재연결 후 수정본' };
  for (const stream of channels) stream.onStatus('SUBSCRIBED');
  await waitFor(() => staffDetail() === row.content, 'missed change on reconnect');
  await click('#manager ' + day);
  await click('#manager [aria-label="일정 삭제"]');
  await click('.erp-question button', '확인');
  await waitFor(() => !staffMark() && !staffDetail() &&
    one('#staff .field-pane-body')?.textContent.includes('등록된 일정이 없습니다.'), 'staff shared delete via broadcast');
  await click('#staff [aria-label="이전 달"]');
  await waitFor(() => one('#staff .field-day[aria-label^="2026년 11월 17일"]'), 'previous month');
  await click('#staff [aria-label="다음 달"]');
  await waitFor(() => one('#staff ' + day) && one('#staff .field-calendar-key')?.textContent.includes('주요일정'), 'return to December');
  check(!staffMark(), 'deleted issue came back');
}
