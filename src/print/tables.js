// Rebuild the visible business cells without the screen's sticky columns,
// scroll containers, sort icons or dimension constraints. Never copy a form.
const ignored = 'svg,script,style,template,[hidden],[aria-hidden="true"],.MuiTouchRipple-root,.MuiIconButton-root,[data-print-exclude],.MuiSelect-nativeInput';
const controls = /^(?:선택|전체 선택|문서 작업|수정|삭제|편집|관리|상세|상세보기|상세 보기|이동|동작|선택 삭제|순서 변경|처리|[+−]?(?:접기|펼치기)|계약 품목 불러오기|기성 양식 업로드)$/;

export function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

export function valueOf(node) {
  if (!node) return '';
  if (node.nodeType === Node.TEXT_NODE) return node.textContent;
  if (node.nodeType !== Node.ELEMENT_NODE || node.matches(ignored)) return '';
  if (node.hasAttribute('data-print-value')) return node.dataset.printValue;
  if (node.matches('.pcr-empty-content,.mat-empty')) return '등록된 품목이 없습니다.';
  if (node.matches('input[type="password"],input[type="hidden"],input[type="file"],input[type="search"]')) return '';
  if (node.matches('input[type="checkbox"],input[type="radio"]')) return node.checked ? '✓' : '';
  if (node.matches('input,textarea')) return node.value;
  if (node.matches('select')) return node.selectedOptions[0]?.text || '';
  if (node.matches('br')) return '\n';
  const text = Array.from(node.childNodes, valueOf).join('').replace(/[\u200b\ufeff]/g, '').trim();
  if (node.matches('button') && controls.test(text)) return '';
  return node.matches('small,p,div,li,strong') && text ? '\n' + text + '\n' : text;
}

export function textOf(node) {
  return valueOf(node).trim().replace(/[ \t]+\n/g, '\n').replace(/\n{2,}/g, '\n');
}

function businessCell(tag, value) {
  const node = element(tag, '', value);
  if (/^[+−-]?[\d,]+(?:\.\d+)?(?:원|%|명|건|일|세대)?$/.test(value)) node.classList.add('paper-number');
  return node;
}

export function paperRow(cells, heading = false) {
  const row = document.createElement('tr');
  for (const value of cells) row.append(businessCell(heading ? 'th' : 'td', value));
  return row;
}

export function listTable(columns, records) {
  const table = element('table', 'paper-table');
  table.createTHead().append(paperRow(columns, true));
  const body = table.createTBody();
  for (const item of records) body.append(paperRow(item));
  return table;
}

function actionColumns(table) {
  const omit = new Set();
  const head = table.tHead?.rows[0];
  if (!head || table.tHead.rows.length > 1) return omit;
  let pos = 0;
  for (const cell of head.cells) {
    const label = textOf(cell);
    if (cell.colSpan === 1 && (cell.hasAttribute('data-print-exclude') || controls.test(label) ||
        (!label && cell.querySelector('input[type=checkbox],button')))) omit.add(pos);
    pos += cell.colSpan;
  }
  return omit;
}

// React ref for paginated / virtualized tables. Read the complete filtered
// data only at print time, without changing focus, scroll or page selection.
const completeTables = new WeakMap();
export function printTable(rows, columns, toCells) {
  return node => {
    if (node) completeTables.set(node, () => rows.length ? listTable(columns, rows.map(toCells)) : null);
  };
}

export function copyTable(source) {
  const fullTable = completeTables.get(source)?.();
  if (fullTable) return fullTable;
  const table = element('table', 'paper-table');
  const omit = actionColumns(source);
  for (const group of source.children) {
    if (!group.matches('thead,tbody,tfoot')) continue;
    const section = document.createElement(group.localName);
    for (const row of group.rows) {
      if (row.hidden || row.matches('[data-print-exclude]')) continue;
      const copy = document.createElement('tr');
      let pos = 0;
      for (const cell of row.cells) {
        let count = 0;
        for (let i = 0; i < cell.colSpan; i++) if (!omit.has(pos++)) count++;
        if (!count) continue;
        const value = textOf(cell);
        const output = businessCell(cell.localName, value);
        if (count > 1) output.colSpan = count;
        if (cell.rowSpan !== 1) output.rowSpan = cell.rowSpan;
        if (cell.matches('.wf-sat,.wf-sun,.wf-sum,.wf-person,.wf-job,.wf-site')) {
          output.className = 'paper-' + [...cell.classList].find(key => key.startsWith('wf-')).slice(3);
        }
        copy.append(output);
      }
      if (copy.cells.length) section.append(copy);
    }
    if (section.rows.length) table.append(section);
  }
  return table;
}

export function appendTables(source, body, selector = 'table') {
  for (const table of source.querySelectorAll(selector)) {
    if (!table.getClientRects().length || table.closest('aside,[role=dialog],[data-print-exclude]')) continue;
    const output = copyTable(table);
    if (!output.rows.length) continue;
    const label = table.getAttribute('aria-label');
    if (label) output.createCaption().textContent = label;
    body.append(output);
  }
}
