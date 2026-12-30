// Chromium skips repeating a thead taller than a quarter of a page. The
// attendance totals belong on the first page, the roster headings on each.
function separateAttendance(workspace) {
  for (const table of workspace.querySelectorAll('.lw-page-sheet[data-print-titles=true] table.lw-template-daily:not(.lw-print-source)')) {
    const header = table.tHead;
    if (!header?.querySelector('.daily-count')) continue;
    const roster = Array.from(header.rows).slice(-2);
    if (!roster[0].querySelector('.daily-section')) continue;
    const summary = table.cloneNode(false);
    summary.append(table.querySelector('colgroup').cloneNode(true));
    const top = summary.createTHead();
    for (const row of Array.from(header.rows)) {
      if (!roster.includes(row)) top.append(row);
    }
    table.before(summary);
  }
}

// An iframe is one clipped box to the browser's top-level print command.
// Ask our own same-origin sheet to materialize its entire print area first,
// then hand the already paginated tables and the exact @page rule to the host.
// A shadow root keeps the workbook's styles out of the ERP and vice versa.
export function connectSheetPrint(frame, prepare, finish) {
  const iframe = frame.frameElement;
  if (!iframe?.matches('iframe.pcr-workbook,iframe.daily-worksheet')) return;
  const doc = iframe.ownerDocument;
  const host = doc.defaultView;
  let paper;
  iframe.dataset.erpWorkbook = '';
  function clear() {
    if (!paper) return;
    paper.remove();
    paper = null;
    finish();
  }
  function before() {
    if (!iframe.getClientRects().length) return;
    clear();
    prepare();
    const sheet = frame.document.querySelector('.lw-workspace');
    const settings = frame.document.head.querySelector('style[media="print"]');
    if (!sheet || !settings) {
      finish();
      return;
    }
    paper = doc.createElement('div');
    paper.id = 'erp-sheet-print';
    paper.inert = true;
    paper.hidden = true;
    const style = doc.createElement('style');
    style.media = 'print';
    style.textContent = settings.textContent + `
      html, body {
        position:static!important; width:auto!important; height:auto!important;
        min-height:0!important; margin:0!important; padding:0!important;
        overflow:visible!important; zoom:1!important; background:white!important;
      }
      body > :not(#erp-sheet-print) { display:none!important }
      #erp-sheet-print { display:block!important; print-color-adjust:exact; -webkit-print-color-adjust:exact }
    `;
    paper.append(style);
    const shadow = paper.attachShadow({ mode: 'open' });
    for (const css of frame.document.body.querySelectorAll('style')) shadow.append(css.cloneNode(true));
    const copy = sheet.cloneNode(true);
    if (iframe.matches('.daily-worksheet')) separateAttendance(copy);
    shadow.append(copy);
    doc.body.append(paper);
  }
  host.addEventListener('beforeprint', before);
  host.addEventListener('afterprint', clear);
  return () => {
    host.removeEventListener('beforeprint', before);
    host.removeEventListener('afterprint', clear);
    delete iframe.dataset.erpWorkbook;
    clear();
  };
}
