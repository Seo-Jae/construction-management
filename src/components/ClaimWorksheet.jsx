import { trackSessionPopup } from '../utils/sessionInactivity.js';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import LaborWorkbookGrid from './LaborWorkbookGrid';
import { WorkbookViewProvider } from './WorkbookViewState';
import { applyClaimSheetChanges, claimColumns, claimCurrentFill, claimSheetRows } from '../utils/claimWorksheet';
import sheetCss from './laborSheetEditor.css?inline';
import workbookCss from './laborWorkbook.css?inline';

// The workbook owns document-level keyboard, clipboard and print handlers, as in the payroll window.
const frameDocument = '<!doctype html><html lang="ko"><head><title>기성 내역서</title></head><body><div id="claim-root"></div></body></html>';
// Display-only rows keep the sheet selectable without creating any claim items.
const blankRows = Array.from({ length: 50 }, (_, index) => ({
  id: 'claim-preview-' + index, _readonly: true, _placeholder: true,
}));
const css = sheetCss + workbookCss + `
  body { margin:0 }
  .lw-template-claim { --claim-outline: 3px solid #e02121; }
  .lw-template-claim .lw-current-heading {
    border-top: var(--claim-outline) !important;
    border-inline: var(--claim-outline) !important;
  }
  .lw-template-claim .lw-current-current { border-left: var(--claim-outline) !important; }
  .lw-template-claim .lw-current-currentAmount { border-right: var(--claim-outline) !important; }
  .lw-template-claim tbody tr > :is(.lw-current-current,.lw-current-currentAmount) {
    background-color: ${claimCurrentFill};
  }
  .lw-template-claim tbody:last-of-type > tr:last-child > :is(.lw-current-current,.lw-current-currentAmount) {
    border-bottom: var(--claim-outline) !important;
  }
  /* Fit merge and sort controls above the group captions in the claim ribbon. */
  .lw-ribbon .lw-align-text:has(> button:nth-child(3)) { grid-template-rows: repeat(3, 20px); }
  .lw-ribbon .lw-align-group .lw-align-text:has(> button:nth-child(3)) button {
    box-sizing: border-box; height: 20px; min-height: 20px; padding-block: 0;
  }
  .lw-ribbon .lw-edit-tools:has(.lw-edit-select) {
    grid-template-columns: repeat(3, max-content);
    grid-auto-flow: column;
  }
  .lw-ribbon-home .lw-ribbon-group .xl-styles { grid-template-columns: repeat(4, minmax(62px, max-content)); }
  .lw-ribbon-home .lw-ribbon-group { padding-inline: 6px; }
  .lw-grid .lw-outline { overflow:hidden }
  .lw-grid .lw-outline-marker {
    margin-left:clamp(4px, calc(var(--outline-gutter) - 18px - var(--claim-scroll-x, 0px)), 100% - 48px);
  }
  .lw-grid .lw-outline-bracket {
    width:clamp(5px, calc(var(--outline-width) - 17px - max(0px, var(--claim-scroll-x, 0px) - var(--outline-gutter) + 22px)), var(--outline-width));
  }
  .claim-status { order:2; display:flex; align-items:center; justify-content:flex-end; gap:8px;
    padding:2px 10px; background:#f4f8fc; border-top:1px solid #c8d8e9; color:#264460 }
  .claim-status input { margin:0; min-height:0; height:19px; accent-color:#246396 }
  .claim-status output { width:38px; text-align:right }
  .claim-status .lw-selection-summary-host { margin-right:auto }
  @media print { .claim-status {display:none} }
`;

export default function ClaimWorksheet({ items, visible, processLabel, projectName, month, claimNo,
  locked, grouped, onChange, onProcess, onSave, onError }) {
  const [root, setRoot] = useState(null);
  useEffect(() => {
    const frame = root?.ownerDocument.defaultView;
    if (frame) return trackSessionPopup(frame);
  }, [root]);
  const [selectionTarget, setSelectionTarget] = useState(null);
  const [formats, setFormats] = useState({});
  const [zoom, setZoom] = useState(80);
  const history = useRef({ undo: [], redo: [] });
  const popup = root?.ownerDocument.defaultView;
  const preview = items.length === 0;
  const editable = !preview && !locked && !grouped;
  const rows = useMemo(() => preview ? blankRows : claimSheetRows(visible, processLabel),
    [preview, visible, processLabel]);
  const save = useRef(null);
  const invalid = useRef(false);
  useLayoutEffect(() => {
    save.current = !preview && !locked ? onSave : null;
    return () => { save.current = null; };
  }, [preview, locked, onSave]);
  useEffect(() => {
    if (!popup) return;
    function shortcut(event) {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 's') return;
      event.preventDefault();
      event.stopPropagation();
      if (event.isComposing || !save.current) return;
      invalid.current = false;
      if (popup.document.activeElement?.matches('input, textarea')) popup.document.activeElement.blur();
      popup.setTimeout(() => { if (!invalid.current) save.current?.(); }, 0);
    }
    popup.addEventListener('keydown', shortcut, true);
    return () => popup.removeEventListener('keydown', shortcut, true);
  }, [popup]);

  function patch(changes, _extras, styles = []) {
    if (!editable) return false;
    try {
      const next = applyClaimSheetChanges(items, rows, changes);
      const nextFormats = styles.length
        ? { ...formats, ...Object.fromEntries(styles.map(style => [style.key, style.value])) }
        : formats;
      if (next === items && nextFormats === formats) return true;
      const { undo, redo } = history.current;
      if (undo.at(-1)?.after.items !== items) undo.length = 0;
      undo.push({ before: { items, formats }, after: { items: next, formats: nextFormats } });
      if (undo.length > 50) undo.shift();
      redo.length = 0;
      if (next !== items) onChange(next);
      setFormats(nextFormats);
      return true;
    } catch (error) {
      invalid.current = true;
      onError(error.message);
      return false;
    }
  }

  function travel(back) {
    const { undo, redo } = history.current;
    const source = back ? undo : redo, target = back ? redo : undo;
    const change = source.at(-1);
    // Don't undo across a process assignment, an upload or a round change.
    if (!editable || !change || (back ? change.after : change.before).items !== items) return;
    const next = back ? change.before : change.after;
    target.push(source.pop());
    if (items !== next.items) onChange(next.items);
    setFormats(next.formats);
  }

  return <>
    <iframe className="pcr-workbook" title="기성 내역서 엑셀 편집" srcDoc={frameDocument}
      onLoad={event => setRoot(event.currentTarget.contentDocument.getElementById('claim-root'))} />
    {popup && createPortal(<WorkbookViewProvider>
      <style>{css}</style>
      <div className="lw-workspace">
        <section className="lw-main">
          <LaborWorkbookGrid id="claim" popup={popup} columns={claimColumns} rows={rows}
            month={month} projectName={projectName} documentLabel={claimNo + '회차'} editable={editable} zoom={zoom} onZoom={setZoom}
            onPatch={patch} formats={formats} onFormat={styles => patch([], null, styles)}
            onUndo={() => travel(true)} onRedo={() => travel(false)} selectionTarget={selectionTarget}
            onCellAction={(row, column) => {
              if (!preview && !locked && column.key === 'processLabel') { onProcess(row.original); return true; }
              return false;
            }} />
        </section>
        <div className="claim-status">
          <div className="lw-selection-summary-host" ref={setSelectionTarget} />
          <input type="range" aria-label="시트 배율" value={zoom} min="30" max="200" step="5"
            onChange={event => setZoom(Number(event.target.value))} />
          <output>{zoom}%</output>
        </div>
      </div>
    </WorkbookViewProvider>, root)}
  </>;
}
