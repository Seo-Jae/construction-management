import DashboardToast from './DashboardToast.jsx';
import { useEffect, useRef, useState } from 'react';
import { Check, Close, SaveOutlined, Tune } from '@mui/icons-material';
import DeleteOutline from '@mui/icons-material/DeleteOutlineRounded';
import { supabase } from '../supabaseClient';
import { useProcessLabel } from '../contexts/ProcessLabels.jsx';
import { resolveProcessColors } from '../utils/multiProcessColors.js';
import { ProcessChoices } from './MultiProcessPicker.jsx';

export default function MultiProcessPresets({
  projectName, options, selected, colors, onSelect, onColors, onClose,
}) {
  const label = useProcessLabel();
  const [activeId, setActiveId] = useState(null);
  const [pendingDelete, setPendingDelete] = useState(null);
  const [presets, setPresets] = useState([]);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(Boolean(projectName));
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    let cancelled = false;
    async function load() {
      try {
        const rows = [];
        for (let start = 0; ; start += 1000) {
          const { data, error: loadError } = await supabase.from('multi_process_presets')
            .select('id,name,processes,colors').eq('project_name', projectName).order('id', { ascending: false }).range(start, start + 999);
          if (loadError) throw loadError;
          rows.push(...data);
          if (data.length < 1000) break;
        }
        if (!cancelled) setPresets(rows);
      } catch (err) {
        if (!cancelled) setError(`저장 설정을 불러오지 못했습니다: ${err.message}`);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    if (projectName) load();
    return () => { cancelled = true; mounted.current = false; };
  }, [projectName]);

  function resetFeedback() {
    setError('');
    setNotice('');
    setPendingDelete(null);
  }

  function changeColor(process, color) {
    resetFeedback();
    const conflict = options.find(name => name !== process && colors[name] === color.toLowerCase());
    if (conflict) {
      setError(label(conflict) + '에 사용 중인 색상입니다. 다른 색을 선택하세요.');
      return;
    }
    onColors(previous => ({ ...previous, [process]: color }));
  }

  function apply(preset) {
    resetFeedback();
    const available = preset.processes.filter(name => options.includes(name));
    const missing = preset.processes.filter(name => !options.includes(name));
    if (!available.length) {
      setError('이 묶음에는 현재 사용할 수 있는 공종이 없습니다.');
      return;
    }
    onSelect(available);
    onColors(preset.colors || {});
    setActiveId(preset.id);
    if (missing.length) setError('사용할 수 없어 제외된 공종은 ' + missing.map(label).join(', ') + '입니다.');
    else setNotice('‘' + preset.name + '’ 묶음을 적용했습니다.');
  }

  async function save(event) {
    event.preventDefault();
    if (saving || loading || !projectName || !selected.length) return;
    resetFeedback();
    setSaving(true);
    try {
      const { data, error: saveError } = await supabase.rpc('save_multi_process_preset_v195', {
        p_project: projectName, p_name: name.trim(), p_processes: selected,
        p_colors: Object.fromEntries(selected.map(process => [process, colors[process]])),
      });
      if (saveError) throw saveError;
      if (!mounted.current) return;
      const preset = Array.isArray(data) ? data[0] : data;
      if (!preset?.id) throw new Error('저장된 묶음을 확인할 수 없습니다.');
      setPresets(previous => [preset, ...previous]);
      setActiveId(preset.id);
      setNotice('‘' + preset.name + '’ 묶음을 저장했습니다.');
      setName('');
    } catch (err) {
      if (mounted.current) setError(err.message);
    } finally {
      if (mounted.current) setSaving(false);
    }
  }

  async function deletePreset(preset) {
    if (saving || preset.id !== pendingDelete) return;
    setSaving(true);
    setError('');
    try {
      const { data, error: deleteError } = await supabase.from('multi_process_presets').delete()
        .eq('id', preset.id).eq('project_name', projectName).select('id');
      if (deleteError) throw deleteError;
      if (!data?.length) throw new Error('묶음이 없거나 삭제 권한이 없습니다.');
      if (!mounted.current) return;
      setPresets(previous => previous.filter(item => item.id !== preset.id));
      setNotice('‘' + preset.name + '’ 묶음을 삭제했습니다.');
      setPendingDelete(null);
    } catch (err) {
      if (mounted.current) setError(err.message);
    } finally {
      if (mounted.current) setSaving(false);
    }
  }

  return (
    <aside className="pc-card pc-presets" id="pc-presets" aria-label="공정 저장 및 설정"
      onKeyDown={event => {
        if (event.key === 'Escape' && !saving) {
          if (pendingDelete != null) setPendingDelete(null);
          else onClose();
        }
      }}>
      <div className="pc-head">
        <Tune />공정 저장 및 설정
        <button className="pc-btn pc-push" aria-label="공정 설정 닫기" onClick={onClose}><Close /></button>
      </div>
      <div className="pc-preset-content">
        <div className="pc-subtitle">
          <strong>비교 공종 <b>{selected.length}개</b></strong>
          <button className="pc-btn" disabled={saving} onClick={() => {
            resetFeedback();
            onColors({});
          }}>기본 색상</button>
        </div>
        <ProcessChoices options={options} selected={selected} colors={colors} disabled={saving}
          onSelect={names => { resetFeedback(); onSelect(names); }} onColor={changeColor} />
        <form onSubmit={save} className="pc-preset-form">
          <input type="text" maxLength={80} value={name} disabled={saving}
            onChange={event => setName(event.target.value)} aria-label="묶음 이름" placeholder="묶음 이름 (비우면 자동 지정)" />
          <button type="submit" className="pc-btn pc-primary" disabled={loading || saving || !selected.length || !projectName}>
            <SaveOutlined />묶음 저장
          </button>
        </form>
        <DashboardToast message={notice} severity="success" onClose={() => setNotice('')} />
        {error && <div className="pc-preset-message" role="alert">{error}</div>}
        <div className="pc-subtitle"><strong>저장한 묶음 <b>{presets.length}개</b></strong></div>
        <div className="pc-preset-list">
          {loading ? <p className="pc-muted">묶음을 불러오는 중입니다.</p> :
            !presets.length && !error && <p className="pc-muted">저장한 묶음이 없습니다.</p>}
          {presets.map(preset => {
            const presetColors = activeId === preset.id && resolveProcessColors(options, preset.colors);
            const matches = !!presetColors && selected.length === preset.processes.length && preset.processes.every(
              (process, i) => process === selected[i] && presetColors[process] === colors[process]);
            return (
              <div className="pc-preset" key={preset.id}>
                <div className="pc-preset-row">
                  <button className="pc-apply" disabled={saving} aria-pressed={matches}
                    aria-label={preset.name + ' 묶음 적용'} onClick={() => apply(preset)}>
                    <strong>{matches && <Check />}{preset.name}</strong>
                    <span>{preset.processes.map(label).join(' · ')}</span>
                  </button>
                  <button className="pc-btn" disabled={saving} aria-label={preset.name + ' 묶음 삭제'}
                    onClick={() => { resetFeedback(); setPendingDelete(preset.id); }}><DeleteOutline /></button>
                </div>
                {pendingDelete === preset.id && (
                  <div className="pc-delete-check">
                    <span>이 묶음을 삭제할까요? 공종별 실적은 유지됩니다.</span>
                    <button autoFocus className="pc-btn" disabled={saving} onClick={() => setPendingDelete(null)}>취소</button>
                    <button className="pc-btn pc-primary" disabled={saving} onClick={() => deletePreset(preset)}>삭제</button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </aside>
  );
}
