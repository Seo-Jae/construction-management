import { printTable } from '../print/tables.js';
import { useRef, useState } from 'react';
import { Checkbox, IconButton } from '@mui/material';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import RefreshRoundedIcon from '@mui/icons-material/RefreshRounded';
import HistoryRoundedIcon from '@mui/icons-material/HistoryRounded';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import { claimAmount, parseClaimQuantity, previousAmountForKeys, updateClaimQuantity } from '../utils/progressClaimReview.js';

const won = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 0 }).format;
const quantity = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 4 }).format;
const amount = value => value == null || value === 0 ? '–' : won(value);
const percent = ratio => (ratio * 100).toFixed(2) + '%';
const delta = value => value == null || !value ? '–' : (
  <span className={value < 0 ? 'pcr-minus' : 'pcr-plus'}>{value > 0 ? '+' : ''}{won(value)}</span>
);

export function ClaimMetrics({ summary, contract, current, cumulative, rate, count, active, onSelect }) {
  const rows = [
    ['contract', '계약 직접비', contract, '전체 ' + won(count) + '개 품목'],
    ['current', '금회 직접기성', current, '금회 발생 품목'],
    ['cumulative', '누계 직접기성', cumulative, '누계율 ' + percent(rate)],
    ['remaining', '잔여 직접기성', contract - cumulative, '잔여율 ' + percent(1 - rate)],
  ];
  return (
    <div className="pcr-metrics" aria-label="직접기성 요약 및 품목 필터">
      {rows.map(([key, label, value, caption]) => (
        <button type="button" key={key} aria-pressed={active === key} onClick={() => onSelect(key)}
          title={key === 'contract' || key === 'current'
            ? ['Material','Labor','Expense'].map((cost, i) => ['재료비','노무비','경비'][i] + ' ' + won(summary[key + cost])).join(' · ')
            : caption}>
          {label}<strong>{count ? won(value) : '–'}</strong><small>{count && contract ? caption : key === 'contract' ? caption : '–'}</small>
        </button>
      ))}
    </div>
  );
}

export function ClaimComparison({ summary, previous, hasItems }) {
  const [open, setOpen] = useState(true);
  const rows = [['Material','재료비'], ['Labor','노무비'], ['Expense','경비']].map(([key,label]) => ({
    label, before: Number(previous?.['current_' + key.toLowerCase() + '_amount']) || 0,
    current: summary['current' + key], total: summary['cumulative' + key],
  }));
  const sum = key => rows.reduce((n, row) => n + row[key], 0);
  const cells = row => (
    <tr key={row.label}><th scope="row">{row.label}</th><td>{amount(row.before)}</td>
      <td className="pcr-amount">{hasItems ? amount(row.current) : '–'}</td>
      <td>{hasItems ? delta(row.current - row.before) : '–'}</td>
      <td>{hasItems ? amount(row.total) : '–'}</td></tr>
  );
  return (
    <section className="pcr-box pcr-compare">
      <button type="button" className="pcr-heading" aria-expanded={open} onClick={() => setOpen(!open)}>
        금회 직접기성 비교
        <small>{previous ? previous.claim_no + '회차 대비' : '최초 기성'} · 원</small>
        <ExpandMoreRoundedIcon sx={{ transform: open ? 'rotate(180deg)' : undefined }} />
      </button>
      {open && <div className="pcr-overflow"><table>
        <thead><tr><th>비목</th><th>전회{previous ? ' (' + previous.claim_no + '회차)' : ''}</th><th>금회</th><th>증감액</th><th>누계</th></tr></thead>
        <tbody>{rows.map(cells)}</tbody>
        <tfoot>{cells({ label: '직접비 합계', before: sum('before'), current: sum('current'), total: sum('total') })}</tfoot>
      </table></div>}
    </section>
  );
}

export function ClaimHistory({ claims, activeId, latestNo, getVersion, busy, listLoading, onLoad, onDelete, onRefresh, onClose, live }) {
  return (
    <aside className="pcr-box pcr-history" id="pcr-history" aria-label="기성 회차">
      <div className="pcr-heading">
        <HistoryRoundedIcon />기성 회차 <small>{claims.length}건</small>
        <IconButton size="small" aria-label="기성 회차 새로고침" disabled={busy || listLoading} onClick={onRefresh}><RefreshRoundedIcon /></IconButton>
        <IconButton size="small" aria-label="기성 회차 닫기" onClick={onClose}><CloseRoundedIcon /></IconButton>
      </div>
      <div className="pcr-rounds">
        {!claims.length && <p>{listLoading ? '회차 조회 중…' : '등록된 기성 회차가 없습니다.'}</p>}
        {claims.map(claim => {
          const active = activeId === claim.id;
          const editing = active && live && Number(claim.claim_no) === live.claimNo;
          const contract = editing ? live.contractTotal : claimAmount(claim,'contract');
          const current = editing ? live.currentTotal : claimAmount(claim,'current');
          const cumulative = editing ? live.cumulativeTotal : claimAmount(claim,'cumulative');
          const latest = Number(claim.claim_no) === latestNo;
          return (
            <article key={claim.id} className={active ? 'pcr-selected' : ''}>
              <button type="button" className="pcr-round" disabled={busy} aria-pressed={active} onClick={() => onLoad(claim.id)}>
                <span><b>{active && '✓ '}{claim.claim_no}회차</b><time>{String(claim.base_month || '').slice(0,7).replace('-','.')}</time></span>
                <strong>{won(current)}<small> 원</small></strong>
                <span>{editing ? '수정 중' : claim.status === 'completed' ? '작성완료' : '작성 중'}<em>누계 {contract ? percent(cumulative / contract) : '–'}</em></span>
              </button>
              <details>
                <summary>회차 정보 · {getVersion(claim)}</summary>
                <dl>{[
                  ['계약 직접비', won(contract)], ['누계 직접기성', won(cumulative)], ['잔여 직접기성', won(contract-cumulative)],
                  ['품목 수', won(Number(claim.item_count || 0)) + '건'], ['등록·수정자', claim.updated_by_name || claim.created_by_name || '–'],
                  ['최종 수정일', claim.updated_at ? new Date(claim.updated_at).toLocaleString('ko-KR') : '–'],
                ].map(([label,value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
                <button type="button" className="pcr-delete" disabled={!latest || busy || listLoading}
                  title={latest ? '최근 회차 삭제' : '가장 최근 회차부터 삭제할 수 있습니다.'} onClick={event => onDelete(event,claim)}>
                  <DeleteOutlineRoundedIcon />{claim.claim_no}회차 삭제
                </button>
              </details>
            </article>
          );
        })}
      </div>
    </aside>
  );
}

function QuantityInput({ item, onEdit, onError }) {
  const [text, setText] = useState(null);
  const cancel = useRef(false);
  const commit = () => {
    if (cancel.current || text == null) {
      cancel.current = false;
      setText(null);
      return;
    }
    try {
      const next = updateClaimQuantity(item, parseClaimQuantity(text));
      if (next !== item) onEdit(item, next);
    } catch (error) {
      onError(item.item_name + ' · ' + error.message);
    }
    setText(null);
  };
  return (
    <input type="text" inputMode="decimal" className="pcr-qty" aria-label={item.source_row_no + '행 ' + item.item_name + ' 금회 수량'}
      value={text ?? quantity(item.current_quantity)} onFocus={event => event.target.select()}
      onChange={event => setText(event.target.value)} onBlur={commit}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;
        const el = event.currentTarget;
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          cancel.current = true;
          el.blur();
        }
        if (['Enter','ArrowDown','ArrowUp'].includes(event.key)) {
          event.preventDefault();
          const inputs = [...el.closest('table').querySelectorAll('.pcr-qty')];
          const next = inputs[inputs.indexOf(el) + (event.shiftKey || event.key === 'ArrowUp' ? -1 : 1)];
          if (next) next.focus();
          else el.blur();
        }
      }} />
  );
}

export function ClaimChangeTable({
  rows, visible, top, bottom, comparison, getKeys, selected, onSelect, all, some, toggleAll,
  onProcess, processLabel, locked, onEdit, onError, empty, rowHeight,
}) {
  function changeDetails(item, keys = getKeys(item)) {
    const prev = previousAmountForKeys(comparison, keys);
    const value = claimAmount(item, 'current');
    const total = claimAmount(item, 'contract');
    const rate = item.group_count && total ? claimAmount(item, 'cumulative') / total : Number(item.cumulative_rate || 0);
    const label = item.group_process_mixed ? '공정 혼합' : processLabel(item.process_type);
    const error = item.validation_errors?.join(' · ');
    const description = [item.classification, item.option_type, item.specification, item.unit].filter(Boolean).join(' · ');
    return { prev, value, rate, label, error, description };
  }
  const spacer = h => h > 0 && <tr aria-hidden="true"><td colSpan={8} style={{ height:h, padding:0, border:0 }} /></tr>;
  return (
    <table className="pcr-items" aria-label="품목별 증감"
      ref={printTable(rows,
        ['품명 · 규격', '공정 연결', '전회 금액', '금회 수량', '금회 금액', '증감액', '누계율'],
        item => {
          const { prev, value, rate, label, error, description } = changeDetails(item);
          const difference = prev == null ? 0 : value - prev;
          return [
            [item.item_name, error || description].filter(Boolean).join('\n'), label, amount(prev), quantity(item.current_quantity),
            amount(value), (difference > 0 ? '+' : '') + amount(difference), percent(rate),
          ];
        })}>
      <colgroup><col style={{ width:38 }} /><col /><col style={{ width:'14%' }} /><col style={{ width:'13%' }} />
        <col style={{ width:'12%' }} /><col style={{ width:'14%' }} /><col style={{ width:'13%' }} /><col style={{ width:'10%' }} /></colgroup>
      <thead><tr>
        <th><Checkbox size="small" checked={all} indeterminate={some} disabled={locked}
          slotProps={{input:{'aria-label':'표시 품목 전체 선택'}}} onChange={e=>toggleAll(e.target.checked)} /></th>
        <th>품명 · 규격</th><th>공정 연결</th><th>전회 금액</th><th>금회 수량</th><th>금회 금액</th><th>증감액</th><th>누계율</th>
      </tr></thead>
      <tbody>
        {!visible.length && <tr><td colSpan={8} className="pcr-empty">{empty}</td></tr>}
        {spacer(top)}
        {visible.map(item => {
          const keys = getKeys(item);
          const checked = keys.filter(key => selected.has(key)).length;
          const { prev, value, rate, label, error, description } = changeDetails(item, keys);
          return (
            <tr key={item.source_key} className={error ? 'pcr-error' : checked ? 'pcr-selected' : ''} style={{height:rowHeight}}>
              <td><Checkbox size="small" disabled={locked} checked={checked===keys.length} indeterminate={checked>0 && checked<keys.length}
                slotProps={{input:{'aria-label':item.source_row_no+'행 선택'}}} onChange={e=>onSelect(keys,e.target.checked)} /></td>
              <td title={item.item_name+' · '+description}><b>{item.item_name}</b><small title={error || description}>{error || description}</small></td>
              <td><button type="button" className={item.process_type || item.group_process_mixed ? 'pcr-trade' : 'pcr-trade pcr-missing'} disabled={locked} title={label} onClick={()=>onProcess(item)}>{label}</button></td>
              <td>{amount(prev)}</td>
              <td>{locked || item.group_count ? <span title={item.group_count ? '동일 품명 적용을 해제하면 원본 행별로 입력할 수 있습니다.' : undefined}>{quantity(item.current_quantity)}</span>
                : <QuantityInput item={item} onEdit={onEdit} onError={onError} />}</td>
              <td className="pcr-amount">{amount(value)}</td>
              <td>{prev == null ? '–' : delta(value - prev)}</td>
              <td className={rate>1?'pcr-minus':''}><span className="pcr-rate">{percent(rate)}
                <span aria-hidden="true"><i style={{width:Math.min(100,Math.max(0,rate*100))+'%'}} /></span>
              </span></td>
            </tr>
          );
        })}
        {spacer(bottom)}
      </tbody>
    </table>
  );
}
