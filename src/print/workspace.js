import { pageLayout } from './layout.js';
import { captureBuildings, appendBuildings } from './buildingPrint.js';
import { element, appendTables, listTable, textOf } from './tables.js';
import './workspacePrint.css';

const globalViews = new Set(['main','project-management','user-management','menu-management','attendance',
  'approval-inbox','organization-chart','business-library','guide','material-master','statement-board','feedback',
  'weekly-overview','weekly-overview-archive']);
const names = { main:'담당 현장 Dashboard', 'weekly-overview':'주간 업무 총괄', daily:'출력 일보' };
const documentArea = {
  'admin-dashboard':'#admin-dashboard-print-area',
  'material-unit-price':'#unit-price-print-area',
  'option-selection-status':'.opt-work',
  'option-comparison':'.opt-work',
  'progress-daily':'#daily-completion-table',
  'progress-weekly':'#daily-completion-table',
  'progress-monthly':'#daily-completion-table',
};

function getSettings() {
  try {
    return JSON.parse(document.documentElement.dataset.erpPrintSettings || '{}') || {};
  } catch {
    return {};
  }
}

function addList(source, content, header, selector, getRow) {
  const items = Array.from(source.querySelectorAll(selector), getRow);
  if (items.length) content.append(listTable(header, items));
}

function renderContent(view, source, body) {
  // A document explicitly opened for review takes priority over the list behind it.
  // Other dialogs are never print targets (e.g. approvals, account edits, uploads).
  const dialog = document.querySelector('[data-erp-print-dialog]');
  if (dialog && dialog.getClientRects().length && !dialog.closest('[aria-hidden=true]')) {
    const copy = dialog.cloneNode(true);
    if (copy.dataset.erpPrintDialog) {
      copy.dataset.erpPrintDialog = dialog.closest('[role=dialog]')?.querySelector('h2')?.textContent || copy.dataset.erpPrintDialog;
    }
    copy.classList.add('paper-dialog');
    copy.querySelectorAll('button,[role=alert],svg,.MuiDialogActions-root').forEach(node => node.remove());
    body.append(copy);
    return;
  }
  const supplied = source.querySelector('[data-erp-print-source]');
  if (supplied) {
    body.append(...Array.from(supplied.children, part => part.cloneNode(true)));
    return;
  }
  const summary = selector => {
    const values = Array.from(source.querySelectorAll(selector), node => textOf(node).replace(/\s+/g, ' ')).filter(Boolean);
    if (values.length) body.append(element('p', 'paper-meta', values.join('　')));
  };
  const cells = node => Array.from(node.children, textOf);
  switch (view) {
    case 'main': {
      const dashboard = source.querySelector('.main-workspace')?.cloneNode(true);
      if (!dashboard) break;
      dashboard.querySelectorAll('.erp-heading,.field-detail-link,.field-week-action,.field-photo-edit,svg,.MuiIconButton-root,.MuiTouchRipple-root,.field-week-nav button,.field-panel-head button:not(.field-heading-link)').forEach(node => node.remove());
      body.append(dashboard);
      break;
    }
    case 'menu-management':
      addList(source, body, ['메뉴', '관리자', '담당자'], '.mp-record', cells);
      break;
    case 'organization-chart': {
      const chart = source.querySelector('[data-chart-pan-surface]');
      if (chart) {
        const canvas = chart.cloneNode(true);
        canvas.querySelectorAll('[data-branch-handle],.org-drop,.MuiTouchRipple-root').forEach(node => node.remove());
        const area = element('div', 'org-workspace');
        area.append(canvas);
        body.append(area);
      } else {
        addList(source, body, ['부서 · 성명', '소속 · 연락처'], '.org-row', node =>
          [textOf(node.querySelector('.org-name,strong')), textOf(node.querySelector('.org-tail'))]);
      }
      break;
    }
    case 'approval-inbox':
      addList(source, body, ['결재 상태', '제목', '요청자', '요청 일시', '현장명'], '.approval-row', row => {
        const info = row.querySelector('.approval-row-info');
        const [person, date, site] = cells(info.lastElementChild);
        return [textOf(row.firstElementChild), textOf(info.firstElementChild), person, date, site || ''];
      });
      break;
    case 'report-weekly':
      addList(source, body, ['보고 기간','작성자','작성일','결재 요청일','결재 완료일','결재 상태'],
        '.wr-list-row', row => cells(row).slice(0, 6));
      break;
    case 'report-approval':
      addList(source, body, ['작성일','제목','작성자','결재 요청일','결재 완료일','결재 상태'],
        'button.pr-cells', row => {
          const values = cells(row);
          values[1] = textOf(row.querySelector('.pr-subject strong')) || values[1];
          return values;
        });
      break;
    case 'user-management':
      appendTables(source, body, '.um-roster table');
      addList(source, body, ['가입 승인 대기', '신청 현장'], '.wj-inbox .wj-person', node =>
        [Array.from(node.childNodes).filter(n => n.nodeType === Node.TEXT_NODE).map(n => n.textContent).join(''),
          textOf(node.querySelector('small'))]);
      break;
    case 'attendance': {
      const qr = source.querySelector('img[data-print-static-qr]');
      if (qr?.src.startsWith('data:image/')) {
        // Only the permanent installation code belongs on paper. The rotating
        // check-in code is exclusively displayed in its own protected window.
        const box = element('section', 'paper-qr');
        box.append(element('h2', '', '욱림건설 근태관리 앱'), element('p', '', source.dataset.erpPrintProject),
          qr.cloneNode(), element('p', '', '휴대폰 카메라로 QR을 촬영해 가입·로그인하세요.'),
          element('p', '', 'GPS 위치정보는 수집하지 않습니다.'));
        body.append(box);
        break;
      }
      summary('[role=tab][aria-selected=true]');
      appendTables(source, body);
      break;
    }
    case 'daily-monthly-workers':
    case 'daily-cumulative-workers':
    case 'labor-contract':
      summary('.wf-period,.wf-metrics,.wf-sources');
      appendTables(source, body, '.wf-grid table');
      break;
    case 'material-input-status':
      summary('.mat-metrics > *');
      appendTables(source, body, '.mat-input-content table');
      break;
    case 'material-order': {
      const fields = Array.from(source.querySelectorAll('.mat-order-fields .MuiTextField-root'), node => {
        const label = node.querySelector('label')?.textContent;
        const value = node.querySelector('input')?.value;
        return label && value ? label + ' ' + value : '';
      }).filter(Boolean);
      if (fields.length) body.append(element('p', 'paper-meta', fields.join('　')));
      appendTables(source, body, '.mat-order-scroll table');
      break;
    }
    case 'payment-claim':
      summary('.pcr-status,.pcr-metrics > *');
      appendTables(source, body, '.pcr-main table');
      break;
    case 'labor-statement-settings':
      body.append(element('p', 'paper-meta', '내역서 작성 창에서 인쇄하면 선택한 시트의 인쇄 영역과 페이지 설정이 적용됩니다.'));
      break;
    default:
      appendTables(source, body);
  }
  if (!body.children.length) {
    const message = source.querySelector('.report-empty,.approval-empty,.wf-empty,.pc-message,.MuiAlert-message,[role=status]');
    body.append(element('p', 'paper-meta', textOf(message) || '표시할 자료가 없습니다.'));
  }
}

export function clearWorkspacePrint() {
  document.getElementById('erp-content-print')?.remove();
  document.body.classList.remove('erp-printing');
}

// Retain only the printable content for the lifetime of the native preview.
// Changing paper size must never replace a report with another day/round
// merely because the editor behind the preview changed in the meantime.
const previews = new WeakMap();
function capture(view, source) {
  const target = window.__desktopPrintTarget;
  const current = target?.element === source;
  if (current && previews.has(target)) return previews.get(target);
  const buildings = captureBuildings(source);
  const body = element('div', 'paper-data');
  if (!buildings) {
    window.dispatchEvent(new Event('erp-prepare-print'));
    renderContent(view, source, body);
  }
  const snapshot = { buildings, body };
  if (current) previews.set(target, snapshot);
  return snapshot;
}

// A positive selection of content avoids leaking a menu, dialog, unsaved search
// or side panel. The application DOM and its editors are never reparented.
export function prepareWorkspacePrint() {
  clearWorkspacePrint();
  const source = document.querySelector('main[data-view] [data-erp-print-mode]');
  if (!source || source.querySelector('iframe[data-erp-workbook]')) return;
  const view = source.closest('main').dataset.view;
  const dedicated = source.dataset.erpPrintMode === 'document';
  // A dedicated renderer may be absent on an empty or still loading site.
  // In that case isolate the business status just as for a regular page.
  if (dedicated && documentArea[view] && source.querySelector(documentArea[view])) return;
  const page = pageLayout(dedicated ? 'landscape' : source.dataset.erpPrintMode, getSettings());
  const sheet = element('div');
  sheet.id = 'erp-content-print';
  sheet.setAttribute('aria-hidden', 'true');
  sheet.inert = true;
  sheet.dataset.view = view;
  const style = element('style');
  style.textContent = '@page erpDocument { size:' + page.paper + ' ' + page.direction + '; margin:' + page.margin + 'mm; }';
  sheet.append(style);
  sheet.style.width = page.width + 'px';
  document.body.append(sheet);
  document.body.classList.add('erp-printing');
  const heading = element('header', 'paper-title');
  heading.append(element('h1', '', names[view] || source.dataset.erpPrintTitle || '업무 자료'),
    element('small', '', !globalViews.has(view) ? source.dataset.erpPrintProject : ''));
  try {
    const { buildings, body } = capture(view, source);
    if (buildings) return appendBuildings(buildings, sheet, heading, page);
    const content = element('section', 'paper-body');
    const dialog = body.querySelector('.paper-dialog');
    if (dialog?.dataset.erpPrintDialog) {
      heading.firstElementChild.textContent = dialog.dataset.erpPrintDialog;
      heading.lastElementChild.textContent = '';
      content.append(heading);
    } else if (!body.querySelector('.wo-paper,.wr-sheet,.pr-sheet,.paper-expense,.paper-dialog,.paper-qr')) content.append(heading);
    content.append(body);
    sheet.append(content);
    const minimum = view === 'main' ? 1120 :
      body.querySelector('.wr-sheet,.pr-sheet,.paper-expense,.paper-roster,.wo-paper') ? 660 : 0;
    content.style.width = Math.max(minimum, Math.floor(page.width / page.zoom)) + 'px';
    const single = view === 'main' || body.querySelector('[data-chart-pan-surface],.paper-calendar,.paper-qr');
    const scale = Math.min(page.zoom, page.width / content.scrollWidth,
      single ? page.height / (content.scrollHeight + 3) : Infinity);
    content.style.zoom = String(scale);
  } catch (error) {
    console.error('인쇄 문서 구성 오류', error);
    sheet.replaceChildren(style, heading, element('p', '', '인쇄 자료를 불러오지 못했습니다. 화면에서 다시 시도해 주세요.'));
  }
}
