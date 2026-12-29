import { Fragment, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { matchesDailyChoice, processChoices } from '../utils/dailyReportSuggestions.js';
import WorkbookCellInput from './WorkbookCellInput.jsx';

// Keep focus on the real sheet input so Korean IME, paste, Tab and undo stay in the grid.
export default function DailyChoiceInput({ choice, row, field, onExpand, onPick, ...input }) {
  const ref = useRef(null);
  const [anchor, setAnchor] = useState(null);
  const [highlight, setHighlight] = useState(null);
  const listId = useId();
  const open = input.expanded;
  const { values, suggested } = field === 'process' ? processChoices(row.job, choice) : { values: choice.job };
  const query = input.value === row[field] ? '' : input.value;
  const matches = values.filter(name => matchesDailyChoice(name, query));
  const selected = matches.indexOf(highlight);
  useLayoutEffect(() => {
    if (!open) return;
    const el = ref.current, win = el.ownerDocument.defaultView;
    const cell = el.closest('td'), viewport = cell.closest('.lw-grid-scroll');
    const position = () => {
      const box = cell.getBoundingClientRect(), grid = viewport.getBoundingClientRect();
      if (box.bottom <= grid.top || box.top >= grid.bottom) return setAnchor(null);
      const below = win.innerHeight - box.bottom - 6;
      const above = below < 260 && box.top - 6 > below;
      const capacity = Math.max(1, Math.min(9, Math.floor(((above ? box.top - 6 : below) - 8) / 28)));
      const width = Math.min(win.innerWidth - 8, Math.max(208, box.width));
      setAnchor({ host: win.document.body, style: {
        width, left: Math.max(4, Math.min(box.left, win.innerWidth - width - 4)),
        maxHeight: capacity * 28 + 8,
        ...(above ? { bottom: win.innerHeight - box.top + 2 } : { top: box.bottom + 2 }),
      } });
    };
    position();
    win.addEventListener('resize', position);
    viewport.addEventListener('scroll', position);
    return () => {
      win.removeEventListener('resize', position);
      viewport.removeEventListener('scroll', position);
    };
  }, [open, input.scale]);
  useLayoutEffect(() => {
    if (open && selected >= 0) ref.current.ownerDocument.getElementById(listId + selected)?.scrollIntoView({ block: 'nearest' });
  }, [open, selected, listId]);
  function keyDown(event) {
    const { key } = event;
    if (!event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) {
      if (event.altKey && key === 'ArrowDown' && !open) {
        event.preventDefault(); event.stopPropagation(); onExpand(); return;
      }
      if (open && matches.length && (key === 'ArrowDown' || key === 'ArrowUp')) {
        event.preventDefault(); event.stopPropagation();
        const next = key === 'ArrowDown' ? (selected + 1) % matches.length : selected <= 0 ? matches.length - 1 : selected - 1;
        setHighlight(matches[next]); return;
      }
      if (open && selected >= 0 && (key === 'Enter' || key === 'Tab')) {
        event.preventDefault(); event.stopPropagation();
        const delta = event.shiftKey ? -1 : 1;
        onPick(highlight, key, key === 'Tab' ? [0, delta] : [delta, 0]); return;
      }
    }
    input.onKeyDown(event);
  }
  return <>
    <WorkbookCellInput {...input} ref={ref} role="combobox" aria-expanded={open}
      aria-controls={open ? listId : undefined} aria-autocomplete="list"
      aria-activedescendant={open && selected >= 0 ? listId + selected : undefined}
      onChange={e => { setHighlight(null); input.onChange(e); }} onKeyDown={keyDown} />
    {!open && <button type="button" tabIndex={-1} className="daily-choice-arrow"
      aria-label={input['aria-label'] + ' 목록'} title="목록 열기 (Alt+↓)"
      onMouseDown={e => { e.preventDefault(); e.stopPropagation(); }}
      onClick={onExpand}>▾</button>}
    {open && anchor && createPortal(<div id={listId} role="listbox" aria-label={input['aria-label'] + ' 선택'}
      className="daily-choice-menu" style={anchor.style} onMouseDown={e => { e.stopPropagation(); e.preventDefault(); }}
      onDoubleClick={e => e.stopPropagation()}>
      {matches.map((name, i) => <Fragment key={name}>
        {suggested && (!i || suggested.has(name) !== suggested.has(matches[i - 1])) &&
          <div className="daily-choice-heading">{suggested.has(name) ? '추천 공정' : '전체 공정'}</div>}
        <div role="option" id={listId + i} title={name} aria-selected={selected === i}
          data-current={name === row[field]} onClick={() => onPick(name)}>{name}</div>
      </Fragment>)}
      {!matches.length && <div className="daily-choice-heading">
        {field === 'job' ? '목록에 있는 구분만 입력할 수 있습니다.' : 'Enter로 입력한 명칭 사용'}
      </div>}
    </div>, anchor.host)}
  </>;
}
