import { useLayoutEffect, useRef, useState } from 'react';
import Add from '@mui/icons-material/AddRounded';
import Edit from '@mui/icons-material/EditOutlined';
import Delete from '@mui/icons-material/DeleteOutlineRounded';
import TableIcon from '@mui/icons-material/TableChartOutlined';
import Calendar from '@mui/icons-material/CalendarMonthRounded';
import Document from '@mui/icons-material/DescriptionOutlined';
import {
  CATEGORY_LABELS, CATEGORY_OPTIONS, buildCalendarCells, expenseShare, formatMoney,
  getFuelAmount, getItemTotalAmount, monthDate, sanitizeDistanceInput,
} from '../utils/expenseResolutionSummary';

const weekdays = ['일', '월', '화', '수', '목', '금', '토'];
const views = [['table', '사용내역', TableIcon], ['calendar', '달력', Calendar], ['cover', '갑지', Document]];
const dayText = date => date.slice(5).replace('-', '.');

export function ExpenseSwitch({ view, onChange }) {
  return (
    <div className="exp-switch" role="group" aria-label="지출결의서 보기">
      {views.map(([id, name, Icon]) => (
        <button key={id} type="button" aria-pressed={view === id} onClick={() => onChange(id)}>
          <Icon />{name}
        </button>
      ))}
    </div>
  );
}

function Sum({ label, amount }) {
  return <div className="exp-sum"><span>{label}</span><strong>{formatMoney(amount)}원</strong></div>;
}

function RowActions({ item, onEdit, onDelete }) {
  const label = dayText(item.expense_date) + ' ' + CATEGORY_LABELS[item.category];
  return (
    <div className="exp-row-actions">
      <button type="button" title="수정" aria-label={label + ' 수정'} onClick={() => onEdit(item)}><Edit /></button>
      <button type="button" title="삭제" aria-label={label + ' 삭제'} onClick={() => onDelete(item.clientId)}><Delete /></button>
    </div>
  );
}

function Money({ item, field = 'amount', label, update }) {
  const [focused, setFocused] = useState(false);
  const input = useRef(null);
  useLayoutEffect(() => {
    if (focused) input.current.select();
  }, [focused]);
  const value = item[field] ?? '';
  return (
    <label className="exp-money">
      {item.category === 'toll' && <span>{label}</span>}
      <input
        aria-label={dayText(item.expense_date) + ' ' + label}
        data-column={field} inputMode="numeric" placeholder="0"
        value={focused || value === '' ? value : formatMoney(value)}
        ref={input} onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChange={event => update(item.clientId, field, event.target.value.replace(/[^0-9]/g, ''))}
      />
    </label>
  );
}

function Description({ item, update }) {
  const field = (name, label, extra = {}) => (
    <input data-column={name} aria-label={label} placeholder={label} value={item[name]}
      onChange={event => update(item.clientId, name, event.target.value)} {...extra} />
  );
  if (!['fuel', 'toll'].includes(item.category)) return field('description', '사용내용');
  const toll = item.category === 'toll';
  return (
    <div className={'exp-route' + (toll ? ' is-toll' : '')}>
      {field('origin', '출발지')}<span>→</span>
      {field('destination', toll ? '도착영업소' : '도착지')}
      <label>
        {field('description', '이동거리', {
          inputMode: 'decimal', placeholder: '0',
          onChange: event => {
            const raw = event.target.value.replace(',', '.');
            if (/^\d*\.?\d?$/.test(raw)) update(item.clientId, 'description', raw);
          },
          onBlur: event => update(item.clientId, 'description', sanitizeDistanceInput(event.target.value)),
        })}km
      </label>
      {toll && field('destination_time', '도착시간', { type: 'time', step: 60 })}
    </div>
  );
}

function moveInColumn(event) {
  const { key, target } = event;
  if (!target.dataset.column || event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
  if (!['Enter', 'ArrowUp', 'ArrowDown'].includes(key) || (target.type === 'time' && key !== 'Enter')) return;
  event.preventDefault();
  const fields = Array.from(event.currentTarget.querySelectorAll('[data-column="' + target.dataset.column + '"]'));
  const backwards = key === 'ArrowUp' || (key === 'Enter' && event.shiftKey);
  const next = fields[fields.indexOf(target) + (backwards ? -1 : 1)];
  if (next) next.focus();
  else if (key === 'Enter') target.blur();
}

export function ExpenseTable({ locked, items, summary, update, onEdit, onDelete, onAdd, DateField }) {
  return (
    <section className="exp-panel exp-ledger" inert={locked}>
      <div className="exp-title"><h2>사용내역</h2><strong>{items.length}건</strong></div>
      <div className="exp-scroll">
        <table aria-label="사용내역">
          <thead><tr>
            <th>사용일</th><th>지출항목</th><th>사용내용</th><th className="num">금액 (원)</th><th>관리</th>
          </tr></thead>
          <tbody onKeyDown={moveInColumn}>
            {items.map((item, index) => (
              <tr key={item.clientId}>
                <td><DateField label="" displayMode="month-day" value={item.expense_date}
                  onChange={value => update(item.clientId, 'expense_date', value)} /></td>
                <td>
                  <select aria-label={index + 1 + '번 항목'} value={item.category}
                    onChange={event => update(item.clientId, 'category', event.target.value)}>
                    {CATEGORY_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                </td>
                <td><Description item={item} update={update} /></td>
                <td>
                  {item.category === 'toll' && <Money item={item} field="fuel_amount" label="유류비" update={update} />}
                  <Money item={item} label={item.category === 'toll' ? '통행료' : '금액'} update={update} />
                </td>
                <td><RowActions item={item} onEdit={onEdit} onDelete={onDelete} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        {!items.length && <div className="exp-empty"><button onClick={() => onAdd()}><Add />첫 내역 추가</button></div>}
      </div>
      <Sum label="사용내역 합계" amount={summary.total} />
    </section>
  );
}

export function ExpenseSummary({ summary, onPreview }) {
  return (
    <aside className="exp-panel exp-summary">
      <div className="exp-title"><h2>항목별 합계</h2><small>단위 원</small></div>
      <div className="exp-scroll">
        {CATEGORY_OPTIONS.map(({ value, label }) => (
          <div className="exp-stat" key={value}><span>{label}</span><b>{formatMoney(summary.totals[value])}</b></div>
        ))}
      </div>
      <div className="exp-preview-actions">
        <button onClick={() => onPreview(0)}><Document />갑지 미리보기</button>
        <button onClick={() => onPreview(1)}><Calendar />상세내역</button>
      </div>
      <div className="exp-sum">총 이동거리<strong>{summary.distanceKm.toLocaleString('ko-KR')} km</strong></div>
    </aside>
  );
}

function ItemDetail({ item, onEdit, onDelete, describe, category }) {
  const fuel = getFuelAmount(item);
  return (
    <div className="exp-detail">
      <div>
        <button className="exp-link" onClick={() => onEdit(item)}>{CATEGORY_LABELS[item.category]}{fuel > 0 && ' · 유류비'}</button>
        <strong>{formatMoney(category ? expenseShare(item, category) : getItemTotalAmount(item))}원</strong>
        <RowActions item={item} onEdit={onEdit} onDelete={onDelete} />
      </div>
      <span>{describe(item)}</span>
      {fuel > 0 && <small>유류비 {formatMoney(fuel)}원 · 통행료 {formatMoney(item.amount)}원</small>}
    </div>
  );
}

export function ExpenseCalendar({ month, date, onDate, summary, onAdd, ...actions }) {
  const cells = buildCalendarCells(month);
  while (cells.at(-7) === null) cells.splice(-7);
  const selected = summary.days.get(date);
  return (
    <div className="exp-calendar-layout">
      <section className="exp-panel">
        <div className="exp-title"><h2>{Number(month.slice(5))}월 지출 달력</h2><small>단위 원</small></div>
        <div className="exp-scroll">
          <div className="exp-calendar" style={{ '--weeks': cells.length / 7 }}>
            {weekdays.map(name => <span key={name}>{name}</span>)}
            {cells.map((day, i) => {
              if (!day) return <i key={'pad' + i} />;
              const key = monthDate(month, day);
              const group = summary.days.get(key);
              return (
                <button key={key} className={group ? 'has-cost' : ''} aria-pressed={date === key}
                  aria-label={key + ' ' + (group?.rows.length || 0) + '건 ' + formatMoney(group?.total || 0) + '원'}
                  onClick={() => onDate(key)}>
                  <span>{day}{group && <small>{group.rows.length}건</small>}</span>
                  {group && <b>{formatMoney(group.total)}</b>}
                </button>
              );
            })}
          </div>
        </div>
        <Sum label="월 합계" amount={summary.total} />
      </section>
      <aside className="exp-panel">
        <div className="exp-title">
          <h2>{dayText(date)} ({weekdays[new Date(date + 'T12:00:00').getDay()]})</h2>
          <strong>{selected?.rows.length || 0}건</strong>
          <button onClick={() => onAdd(date)}><Add />추가</button>
        </div>
        <div className="exp-scroll">
          {selected?.rows.map(item => <ItemDetail key={item.clientId} item={item} {...actions} />)}
          {!selected && <div className="exp-empty">등록한 내역이 없습니다.</div>}
        </div>
        <Sum label="일 합계" amount={selected?.total || 0} />
      </aside>
    </div>
  );
}

export function ExpenseCover({ month, date, onDate, category, onCategory, summary, onAdd, ...actions }) {
  const dates = summary.dates.length ? summary.dates : [monthDate(month, date.slice(-2))];
  const day = summary.days.get(date);
  const selected = day?.rows.filter(item => item.category === category || (category === 'fuel' && getFuelAmount(item))) || [];
  const select = (key, value) => {
    onDate(key);
    onCategory(value);
    const group = summary.days.get(key);
    if (!group?.rows.some(item => item.category === value || (value === 'fuel' && getFuelAmount(item)))) onAdd(key, value);
  };
  return (
    <section className="exp-panel exp-cover">
      <div className="exp-title"><h2>일자별 지출결의서</h2><small>단위 원</small></div>
      <div className="exp-scroll">
        <table aria-label="일자별 지출결의서">
          <thead><tr><th>사용일</th>{CATEGORY_OPTIONS.map(o => <th key={o.value}>{o.label}</th>)}<th>일 합계</th></tr></thead>
          <tbody>
            {dates.map(key => {
              const group = summary.days.get(key);
              return (
                <tr key={key}>
                  <th scope="row">{dayText(key)}</th>
                  {CATEGORY_OPTIONS.map(({ value, label }) => (
                    <td key={value}>
                      <button aria-label={dayText(key) + ' ' + label} aria-pressed={date === key && category === value}
                        onClick={() => select(key, value)}>
                        {group?.totals[value] ? formatMoney(group.totals[value]) : '–'}
                      </button>
                    </td>
                  ))}
                  <td>{formatMoney(group?.total || 0)}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot><tr><th>합계</th>{CATEGORY_OPTIONS.map(o => <td key={o.value}>{formatMoney(summary.totals[o.value])}</td>)}<td>{formatMoney(summary.total)}</td></tr></tfoot>
        </table>
      </div>
      <div className="exp-title exp-picked">
        <h2>{dayText(date)} · {CATEGORY_LABELS[category]}</h2>
        <strong>{selected.length}건 · {formatMoney(day?.totals[category] || 0)}원</strong>
        <button onClick={() => onAdd(date, category)}><Add />같은 항목 추가</button>
      </div>
      {selected.length > 0 && (
        <div className="exp-cover-items">
          {selected.map(item => <ItemDetail key={item.clientId} category={category} item={item} {...actions} />)}
        </div>
      )}
    </section>
  );
}
