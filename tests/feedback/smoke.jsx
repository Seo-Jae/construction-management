import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { CssBaseline, ThemeProvider } from '@mui/material';
import ApprovalRequestDialog from '../../src/page/ApprovalRequestDialog.jsx';
import DailyReport from '../../src/page/DailyReport.jsx';
import FeedbackSubmitDialog from '../../src/components/FeedbackSubmitDialog.jsx';
import { appTheme } from '../../src/theme.js';
import OrganizationChart from '../../src/page/OrganizationChart.jsx';
import BusinessLibrary from '../../src/page/BusinessLibrary.jsx';
import MaterialAliasDialog from '../../src/components/MaterialAliasDialog.jsx';
import { NoticeManageDialog } from '../../src/components/SystemNoticeEditor.jsx';
import { checkDashboardPublishing } from './dashboardPublishing.jsx';
import { TollPdfImportDialog } from '../../src/page/ExpenseResolution.jsx';
import { requestReason, showNotice, confirmAction } from '../../src/utils/erpFeedback.js';
import { writes, mobile } from './fixtures.js';
import MobileAlertSettings from '../../src/components/MobileAlertSettings.jsx';
import { DashboardToastContext } from '../../src/contexts/DashboardToast.js';
import '../../src/steelBlue.css';
import '../../src/workspace.css';
import '../../src/page/ProposalReport.css';
import '../../src/index.css';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const check = (pass, why) => { if (!pass) throw Error(why); };
const one = selector => document.querySelector(selector);
async function waitFor(probe, what) {
  for (let i = 0; i < 100; i++) {
    const el = probe();
    if (el) return el;
    await sleep(30);
  }
  throw Error('Missing ' + what + ' / ' + document.body.innerText.slice(0, 180));
}
async function click(selector, label) {
  const el = await waitFor(() => [...document.querySelectorAll(selector)].find(node =>
    !label || node.textContent.trim() === label), label || selector);
  el.click();
  await sleep(70);
}

async function checkForm(name) {
  await sleep(350);
  const paper = one('.MuiDialog-paper');
  const heading = one('.MuiDialogTitle-root');
  check(getComputedStyle(heading).backgroundColor === 'rgb(23, 56, 84)', name + ' title color');
  const close = heading.querySelectorAll('button[aria-label="닫기"]');
  check(close.length === 1 && close[0].type === 'button', name + ' missing or duplicate close');
  const cr = close[0].getBoundingClientRect();
  const hr = heading.getBoundingClientRect();
  check(cr.right < hr.right && cr.top >= hr.top && cr.bottom <= hr.bottom, name + ' close outside header');
  check(paper.scrollWidth <= paper.clientWidth + 1 && paper.getBoundingClientRect().bottom <= innerHeight, name + ' overflow');
  const fields = paper.querySelectorAll('.MuiTextField-root');
  check(fields.length > 0, name + ' missing fields');
  check(!paper.querySelector('.MuiAlert-standardError'), name + ' unexpected loading error');
  if (name === 'employee') {
    const contact = paper.querySelectorAll('.org-editor-contact .MuiTextField-root');
    check(contact[0].offsetTop === contact[1].offsetTop, 'contact row wrapped');
  }
  for (const field of fields) {
    const label = field.querySelector('.MuiInputLabel-root');
    const box = field.querySelector('.MuiOutlinedInput-root');
    check(label && box, name+' invalid field ' + field.outerHTML.slice(0,850));
    check(label.getBoundingClientRect().bottom <= box.getBoundingClientRect().top, name + ' overlapping label');
    check(label.scrollWidth <= label.clientWidth + 1, name + ' clipped label');
  }
  const footer = paper.querySelector('.MuiDialogActions-root').getBoundingClientRect();
  check(footer.bottom <= paper.getBoundingClientRect().bottom + 1, name + ' footer');
  for (const button of paper.querySelectorAll('.MuiDialogActions-root button')) {
    const bounds = button.getBoundingClientRect();
    check(bounds.left >= footer.left && bounds.right <= footer.right && bounds.bottom <= footer.bottom, name + ' clipped action');
  }
  if (window.captureTests) {
    window.pendingFrame = {name, rect: paper.getBoundingClientRect().toJSON()};
    await waitFor(() => !window.pendingFrame, 'capture');
  }
}
export function DailyFixture() {
  const today = new Date(2026, 11, 30);
  const [date, select] = useState(today);
  const worker = { job: '단열', process: '단열', name: '시연작업자', day: 1, night: 0 };
  return <DailyReport userProfile={{project_name:'시험 현장'}} reportDate={date} todayMidnight={today}
    onSelectDate={select} savedData={{
      '26.12.29': { workers: [worker] },
      '26.12.28': { workers: [{ ...worker, name: '작성중인원' }] },
      '26.12.27': { workers: [], todayTask: '작업없음' },
    }} workerOptions={{job:['단열'], process:['단열']}}
    isClosed={key => ['26.12.29', '26.12.27'].includes(key)} />;
}

async function checkDailyTyping() {
  const doc = one('.daily-worksheet').contentDocument;
  const frame = doc.defaultView;
  const cell = c => doc.querySelector('td[data-fill-row="0"][data-fill-column="' + c + '"]');
  const press = key => doc.activeElement.dispatchEvent(new frame.KeyboardEvent('keydown',
    { key, bubbles: true, cancelable: true }));
  const change = Object.getOwnPropertyDescriptor(frame.HTMLInputElement.prototype, 'value').set;
  async function type(c, parts) {
    const input = await waitFor(() => cell(c).querySelector('input') === doc.activeElement && doc.activeElement,
      'daily input focus ' + c);
    check(frame.getComputedStyle(input).opacity === '1', 'first Korean character hidden');
    input.dispatchEvent(new frame.CompositionEvent('compositionstart', { bubbles: true }));
    for (const text of parts) {
      change.call(input, text);
      input.dispatchEvent(new frame.InputEvent('input', { bubbles: true, data: text, isComposing: true }));
      await sleep(0);
      check(doc.activeElement === input && input.value === text, 'IME lost focus or text');
      check(doc.querySelector('.sheet-value').value === text, 'formula bar missed draft');
    }
    input.dispatchEvent(new frame.CompositionEvent('compositionend', { bubbles: true, data: parts.at(-1) }));
    await sleep(0);
  }
  cell(1).dispatchEvent(new frame.MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
  await type(1, ['ㄷ', '다', '단', '단열']);
  press('Tab');
  await type(2, ['ㄱ', '기', '김', '김가', '김가람']);
  press('Tab');
  await type(3, ['ㅈ', '직', '직영']);
  press('Tab');
  await type(4, ['1', '101동', '101동 2호']);
  press('Escape');
  await waitFor(() => cell(4).querySelector('.lw-ime-ready'), 'cancel draft');
  check(!cell(4).textContent.includes('101동'), 'cancelled text committed');
  press('Tab');
  await type(5, ['ㅈ', '자', '작', '작업', '작업 중']);
  press('Enter');
  await waitFor(() => doc.activeElement.closest('td')?.dataset.cell === 'F15', 'daily Enter');
  for (const [c, text] of [[1, '단열'], [2, '김가람'], [3, '직영'], [5, '작업 중']]) {
    check(cell(c).textContent.includes(text), 'incorrect committed daily text ' + text);
  }
  await click('.daily-report-actions button', '변경 취소');
}

async function checkDailyWorksheet(render) {
  render(<DailyFixture />);
  const sheet = async (status, name, closed = false) => {
    await waitFor(() => one('.daily-status')?.textContent === status, status);
    const table = await waitFor(() => one('.daily-worksheet')?.contentDocument
      ?.querySelector('.lw-template-daily'), 'daily worksheet');
    check(!one('.daily-empty-add, .daily-grid, .daily-table-scroll, .daily-tools'), 'legacy roster');
    check(!!one('.daily-import') === !closed, 'import access');
    check(!!one('.daily-report-actions .MuiButton-contained') === !closed, 'save access');
    check(one('.daily-sheet-zoom input') && table.getBoundingClientRect().width > 0, 'hidden worksheet');
    const names = table.textContent.match(/시연작업자|작성중인원/g) ?? [];
    check(names.join(',') === name, 'worksheet rows ' + names + ' / ' + name);
  };
  await sheet('미작성', '');
  await checkDailyTyping();
  await sheet('미작성', '');
  await click('.daily-import button', '명단 가져오기');
  await sheet('저장 전', '시연작업자');
  await click('.daily-import button', '명단 가져오기');
  await click('.daily-confirm button', '기존 명단에 추가');
  await sheet('저장 전', '시연작업자,시연작업자');
  await click('.daily-import button', '명단 가져오기');
  await click('.daily-confirm button', '명단 교체');
  await sheet('저장 전', '시연작업자');
  await click('.daily-days button[aria-label="12월 29일 1명"]');
  await click('.daily-confirm button', '취소');
  await sheet('저장 전', '시연작업자');
  await click('.daily-report-actions button', '변경 취소');
  await sheet('미작성', '');
  await click('.daily-days button[aria-label="12월 29일 1명"]');
  await sheet('마감됨', '시연작업자', true);
  await click('.daily-sheet-strip button', '12.28');
  await sheet('작성 중', '작성중인원');
  await click('.daily-sheet-strip button', '12.27');
  await sheet('작업 없음 · 마감됨', '', true);
}

async function checkNoTaskKeys(render) {
  const date = new Date(2026, 0, 29);
  const calls = [];
  render(<DailyReport userProfile={{project_name:'시험 현장'}} reportDate={date} todayMidnight={date}
    savedData={{}} workerOptions={{job:[], process:[]}} isClosed={() => false}
    handleSetNoTask={key => calls.push(key)} handleToggleDeadline={() => calls.push('lock')} />);
  const paper = () => one('.daily-confirm [role="dialog"]');
  const press = (key, init) => document.activeElement.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
  await click('.daily-report-actions button', '마감 처리');
  press('Enter');
  press('Escape');
  await waitFor(() => !paper(), 'normal deadline Escape');
  check(calls.length === 0, 'Enter changed the normal deadline');
  await click('.daily-report-actions button', '작업 없음');
  for (const label of ['계속', '작업 없음으로 마감']) {
    const action = one('.daily-confirm .MuiButton-contained');
    check(action.textContent === label && document.activeElement === action, label + ' focus');
    check(press('Enter'), label + ' native Enter was intercepted');
    check(!press('Enter', {repeat:true}) && !press('Enter', {isComposing:true}), 'repeat or composition accepted');
    const cancel = one('.daily-confirm .MuiButton-outlined');
    cancel.focus();
    check(press('Enter'), 'native Enter on Cancel was intercepted');
    // Synthetic key events do not click native buttons. Exercise the dialog fallback directly.
    paper().focus();
    check(!press('Enter'), label + ' fallback not handled');
    if (label === '계속') {
      await waitFor(() => action.textContent === '작업 없음으로 마감', 'second confirmation');
      check(calls.length === 0, 'first Enter closed a report');
    }
  }
  await waitFor(() => !paper(), 'no-work confirmation close');
  check(calls.length === 1 && calls[0] === '26.01.29', 'expected exactly one no-work close');
}

async function run() {
  const scale = Number(location.search.split('=')[1]);
  document.documentElement.style.zoom = scale;
  document.documentElement.classList.add('wooklim-dashboard-scaled');
  document.documentElement.style.setProperty('--wooklim-dashboard-scale', scale);
  document.documentElement.style.setProperty('--wooklim-dashboard-overlay-inverse-scale', 1 / scale);
  document.documentElement.style.setProperty('--wooklim-dashboard-viewport-height', innerHeight / scale + 'px');
  const root = createRoot(one('#root'));
  const render = child => root.render(<StrictMode><ThemeProvider theme={appTheme}>
    <CssBaseline />{child}
  </ThemeProvider></StrictMode>);
  render(<MobileAlertSettings key="other" drawerOpen/>);
  await sleep(180);
  check(!document.body.innerText.includes('모바일 알림'), 'second administrator saw settings');
  mobile.allowed = true;
  const mobileNotices = [];
  render(<DashboardToastContext.Provider value={text => mobileNotices.push(text)}>
    <MobileAlertSettings key="owner" drawerOpen/>
  </DashboardToastContext.Provider>);
  await click('.MuiListItemButton-root', '모바일 알림');
  await waitFor(() => one('.MuiDialog-paper img')?.naturalWidth, 'local QR code');
  await sleep(350);
  const mobilePaper = one('.MuiDialog-paper');
  check(mobilePaper.scrollWidth <= mobilePaper.clientWidth + 1, 'mobile settings overflow');
  check(mobilePaper.querySelector('.MuiDialogActions-root').getBoundingClientRect().bottom <= innerHeight, 'mobile settings footer clipped');
  check(mobilePaper.querySelectorAll('input[type=checkbox]').length === 10, 'mobile switches missing');
  check(!mobilePaper.innerText.includes('텔레그램'), 'obsolete pairing visible');
  mobile.connected = true;
  window.dispatchEvent(new Event('focus'));
  await click('button','테스트 발송');
  check(mobileNotices.some(text => text.includes('테스트 알림')), 'mobile test feedback');
  mobilePaper.querySelector('input[type=checkbox]').click();
  await sleep(80);
  await click('button','설정 저장');
  await sleep(350);
  check(!mobile.enabled.includes('signup') && mobile.enabled.includes('bug'), 'mobile switches not independent');
  await click('.MuiListItemButton-root', '모바일 알림');
  await click('button','연결 해제');
  await click('button','해제 확인');
  check(!mobile.connected,'mobile disconnect');
  await click('.erp-dialog-close');
  await sleep(350);
  // Exercise the small-screen layout and explicit opt-in without a real push endpoint.
  const phone = { active:{state:'activated'}, pushManager:{
    getSubscription:async () => null, subscribe:async () => ({toJSON:()=>({test:true})}),
  }};
  const overrides = [[navigator,'userAgent','Android Chrome/140'],[navigator,'serviceWorker',{register:async()=>phone}],
    [window,'Notification',{permission:'default',requestPermission:async()=>'granted'}],[window,'PushManager',function(){}]];
  const restore = overrides.map(([obj,key,value]) => {
    const prior = Object.getOwnPropertyDescriptor(obj,key);
    Object.defineProperty(obj,key,{configurable:true,value});
    return () => prior ? Object.defineProperty(obj,key,prior) : delete obj[key];
  });
  render(<div id="phone" style={{width:360}}><MobileAlertSettings standalone onLogout={()=>{}}/></div>);
  await click('button','이 휴대폰 연결 및 테스트');
  await waitFor(() => mobile.connected && one('#phone').innerText.includes('테스트 알림'), 'mobile registration');
  check(one('#phone main').scrollWidth<=361 && [...one('#phone main').children].every(el=>el.scrollWidth<=361), 'phone overflow');
  restore.forEach(reset => reset());
  render(<OrganizationChart userRole="최고관리자" currentUserId="sample" />);
  await click('button', '수정');
  await sleep(320);
  const chartY = () => one('.org-chart').getBoundingClientRect().top;
  const top = chartY();
  for (const action of ['취소', '확인']) {
    await click('[aria-label="조직도 메뉴"]');
    await click('[role="menuitem"]', '삭제');
    check(one('dialog.erp-question[open]') && !writes, 'delete started before confirmation');
    await click('.erp-question button', action);
    check(writes === Number(action === '확인'), 'incorrect mutation count');
  }
  const notice = await waitFor(() => one('.erp-notice'), 'delete result');
  check(notice.textContent.includes('조직도 항목을 삭제했습니다.'), 'wrong notice');
  check(chartY() === top, 'layout shifted ' + top + ' to ' + chartY());
  const rect = notice.getBoundingClientRect();
  check(Math.abs(rect.left + rect.width / 2 - innerWidth / 2) < 2, 'off center');
  await sleep(3400);
  check(!one('.erp-notice') && chartY() === top, 'timer or layout failure');

  await click('button', '최상위 부서 추가');
  await checkForm('department');
  const field = one('.org-editor [role="combobox"]');
  check(one('.org-editor').textContent.includes('최상위'), 'missing parent selection');
  field.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
  await waitFor(() => one('.erp-list-field'), 'type list');
  await sleep(250);
  const list = one('.erp-list-field').getBoundingClientRect();
  const anchor = field.closest('.MuiOutlinedInput-root').getBoundingClientRect();
  check(Math.abs(list.left - anchor.left) < 2 && Math.abs(list.right - anchor.right) < 2 &&
    Math.abs(list.top - anchor.bottom) < 2, 'detached department selector');
  await click('[role="option"]', '부서');
  await sleep(250);
  await click('.MuiDialog-paper button', '저장');
  check(one('.MuiDialog-paper .MuiAlert-root')?.textContent.includes('부서명'), 'validation hidden by dialog');
  check(!one('.erp-notice'), 'required field auto-dismissed');
  const decision = confirmAction('작성 중인 내용을 닫을까요?');
  await click('.erp-question button', '취소');
  check(!(await decision) && one('.MuiDialog-paper'), 'parent editor closed');
  showNotice('창 안에서 안내', 'warning');
  const modal = one('.MuiDialog-paper').getBoundingClientRect();
  const toast = one('.erp-notice').getBoundingClientRect();
  check(toast.top > modal.top && toast.bottom < modal.bottom &&
    Math.abs(toast.left + toast.width / 2 - modal.left - modal.width / 2) < 2, 'dialog placement');
  await click('.erp-notice button');
  await click('.MuiDialog-paper button', '취소');
  await sleep(300);
  await click('button', '최상위 직원 추가');
  await checkForm('employee');
  await click('.MuiDialog-paper button', '취소');
  await sleep(300);
  const prompt = requestReason('반려 사유', '', 2);
  const input = one('.erp-question input');
  check(document.activeElement === input && one('.erp-question button:last-child').disabled, 'prompt focus or validation');
  input.value = '검토 요청';
  input.dispatchEvent(new Event('input'));
  await click('.erp-question button', '확인');
  check(await prompt === '검토 요청', 'reason lost');

  const dialog = document.createElement('dialog');
  dialog.style.cssText = 'width:400px;height:220px';
  document.body.append(dialog);
  dialog.showModal();
  showNotice('안내', 'success');
  showNotice('안내', 'success');
  check(dialog.querySelectorAll('.erp-notice').length === 1, 'duplicate or wrong window');
  await click('.erp-notice button');
  const nested = confirmAction('계속할까요?');
  await click('.erp-question button', '취소');
  check(!(await nested) && dialog.open, 'nested cancellation');
  dialog.close();
  dialog.remove();
  let closed = 0;
  const cancel = () => { closed++; };
  const closeAndCheck = async () => {
    const before = closed;
    await click('.erp-dialog-close');
    check(closed === before + 1, 'close did not cancel exactly once');
  };
  render(<FeedbackSubmitDialog open sourceLabel="조직도" onClose={cancel} />);
  await checkForm('feedback');
  await closeAndCheck();
  render(<ApprovalRequestDialog chooseOnly approvers={[]} reportTitle="품의 보고" projectName="예시 현장" requesterName="시험 직원" onClose={cancel}/>);
  await waitFor(() => one('.MuiAutocomplete-root'), 'approvers');
  await checkForm('approval');
  window.captureTests = false;
  await closeAndCheck();
  render(<BusinessLibrary userProfile={{role:'최고관리자'}} />);
  await click('button','자료 등록');
  await checkForm('library');
  await click('.erp-dialog-close');
  await sleep(350);
  check(!one('.MuiDialog-paper'), 'library still open');
  const noticeDraft = {category:'공지', title:'기존 공지', summary:'요약', content:'안내', display_target:'dashboard'};
  const renderNotice = saving => render(<NoticeManageDialog open draft={noticeDraft} notices={[]} imageFiles={[]}
    saving={saving} onClose={cancel} onSave={() => { throw Error('unintended save'); }} />);
  renderNotice(true);
  await checkForm('notice');
  check(one('.erp-dialog-close').disabled, 'notice closed while saving');
  renderNotice(false);
  await waitFor(() => one('.erp-dialog-close:not(:disabled)'), 'idle close button');
  await closeAndCheck();
  render(<MaterialAliasDialog review projectName="테스트" onClose={cancel}/>);
  await checkForm('alias');
  await closeAndCheck();
  render(<TollPdfImportDialog open rows={[]} warnings={[]} fileName="시험.pdf" onClose={cancel}/>);
  await checkForm('toll');
  await closeAndCheck();
  await checkDailyWorksheet(render);
  await checkNoTaskKeys(render);
  check(writes === 1, 'form checks mutated fixture');
  await checkDashboardPublishing({ render, one, waitFor, sleep, click, check });
  render(<div className="main-workspace"><header className="erp-heading">
    <div className="erp-actions" style={{position:'fixed',top:70,left:'55%',width:320,height:32}}>출력 일보 작성</div>
  </header></div>);
  await waitFor(() => one('.erp-actions'), 'dashboard actions');
  const dispose = showNotice('일정 일자와 내용을 모두 입력해주세요.', 'warning');
  check(one('.erp-notice').getBoundingClientRect().top > one('.erp-actions').getBoundingClientRect().bottom, 'toast covers dashboard controls');
  dispose();
  return 'ok';
}
window.feedbackTest = run().catch(e => String(e.stack || e));
