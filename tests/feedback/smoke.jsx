import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ThemeProvider } from '@mui/material';
import { appTheme } from '../../src/theme.js';
import OrganizationChart from '../../src/page/OrganizationChart.jsx';
import { requestReason, showNotice, confirmAction } from '../../src/utils/erpFeedback.js';
import { writes } from './fixtures.js';
import '../../src/steelBlue.css';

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

async function run() {
  document.documentElement.style.zoom = location.search.split('=')[1];
  createRoot(one('#root')).render(<StrictMode><ThemeProvider theme={appTheme}>
    <OrganizationChart userRole="최고관리자" currentUserId="sample" />
  </ThemeProvider></StrictMode>);
  await click('button', '수정');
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
  check(chartY() === top, 'layout shifted');
  const rect = notice.getBoundingClientRect();
  check(Math.abs(rect.left + rect.width / 2 - innerWidth / 2) < 2, 'off center');
  await sleep(3400);
  check(!one('.erp-notice') && chartY() === top, 'timer or layout failure');

  await click('button', '최상위 부서 추가');
  await sleep(300);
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
  return 'ok';
}
window.feedbackTest = run().catch(e => String(e.stack || e));
