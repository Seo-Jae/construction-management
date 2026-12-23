import { useState } from 'react';
import { Popover } from '@mui/material';
import { ExpandMore, Search } from '@mui/icons-material';
import { useProcessLabel } from '../contexts/ProcessLabels.jsx';

export function ProcessChoices({ options, selected, colors, onSelect, onColor, disabled }) {
  const label = useProcessLabel();
  const [query, setQuery] = useState('');
  const filtered = options.filter(name => label(name).toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <div className="pc-choices">
      <label className="pc-search">
        <Search /><input type="search" aria-label="공종 검색" placeholder="공종 검색"
          value={query} onChange={event => setQuery(event.target.value)} />
      </label>
      <div className="pc-choice-list">
        {filtered.map(name => {
          const checked = selected.includes(name);
          return (
            <div className="pc-choice" key={name}>
              <label>
                <input type="checkbox" checked={checked} disabled={disabled}
                  onChange={() => onSelect(checked ? selected.filter(item => item !== name) : [...selected, name])} />
                <i style={{ backgroundColor: colors[name] }} />
                {label(name)}
              </label>
              {onColor && checked && (
                <label className="pc-color-button">색상 변경
                  <input type="color" aria-label={label(name) + ' 색상 변경'} value={colors[name]}
                    onChange={event => onColor(name, event.target.value)} disabled={disabled} />
                </label>
              )}
            </div>
          );
        })}
        {!filtered.length && <p className="pc-muted">검색 결과가 없습니다.</p>}
      </div>
    </div>
  );
}

export default function ProcessPicker(props) {
  const [anchor, setAnchor] = useState(null);
  return (
    <>
      <button className="pc-btn pc-picker" aria-haspopup="dialog" aria-expanded={!!anchor}
        onClick={event => setAnchor(event.currentTarget)}>
        비교 공종 <b>{props.selected.length}개</b><ExpandMore />
      </button>
      <Popover open={!!anchor} anchorEl={anchor} onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        slotProps={{ paper: { className: 'pc-choice-menu', role: 'dialog', 'aria-label': '비교 공종 선택' } }}>
        <ProcessChoices {...props} />
        <div className="pc-choice-actions">
          <span>{props.selected.length}개 선택</span>
          <button className="pc-btn pc-primary" onClick={() => setAnchor(null)}>닫기</button>
        </div>
      </Popover>
    </>
  );
}
