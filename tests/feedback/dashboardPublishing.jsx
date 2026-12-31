import DashboardPageHeader from '../../src/components/DashboardPageHeader.jsx';
import MainDashboard from '../../src/page/MainDashboard.jsx';
import { supabase } from './fixtures.js';

export async function checkDashboardPublishing({ render, one, waitFor, sleep, click, check }) {
  const header = document.createElement('div');
  header.className = 'dashboard-header-actions';
  document.body.prepend(header);
  const original = { ...supabase };
  const writes = [];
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
  } finally {
    render(null);
    await sleep(60);
    header.remove();
    delete supabase.storage;
    Object.assign(supabase, original);
  }
}
