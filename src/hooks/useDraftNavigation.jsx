import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button, Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material';

export const DraftNavigation = createContext(null);

// Compare document values, not focus, selection, filters or the last key pressed.
export function useSavedSnapshot(value) {
  const serialized = useMemo(() => JSON.stringify(value), [value]);
  const [saved, setSaved] = useState(serialized);
  const accept = useCallback(next => setSaved(JSON.stringify(next)), []);
  return [saved !== serialized, accept];
}

// A load/reset replaces both versions. Edits only change the working copy.
export function useDraftState(initial) {
  const [value, edit] = useState(initial);
  const [baseline, commit] = useState(value);
  const reset = useCallback(next => {
    edit(next);
    commit(next);
  }, []);
  const dirty = useMemo(() => value !== baseline &&
    JSON.stringify(value) !== JSON.stringify(baseline), [value, baseline]);
  const updateDefaults = defaults => reset(current => ({
    ...current,
    ...Object.fromEntries(Object.entries(defaults).filter(([key]) => current[key] === baseline[key])),
  }));
  return [value, edit, reset, dirty, commit, updateDefaults];
}

export function useDraftGuard({ title, detail, dirty, save, busy = false }) {
  const context = useContext(DraftNavigation);
  const [owner] = useState(() => ({}));
  useLayoutEffect(() => {
    if (!context) return;
    return context.register({ owner, title, detail, dirty, save, busy });
  }, [context, owner, title, detail, dirty, save, busy]);
  useLayoutEffect(() => {
    if (!dirty && !busy) return;
    const protect = event => {
      if (!busy && !(typeof dirty === 'function' ? dirty() : dirty)) return;
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', protect);
    return () => window.removeEventListener('beforeunload', protect);
  }, [dirty, busy]);
  return context?.navigate ?? (action => action());
}

export function useDraftNavigation(notify) {
  const current = useRef(null);
  const inFlight = useRef(false);
  const [pending, setPending] = useState(null);
  const [saving, setSaving] = useState(false);
  const context = useMemo(() => ({
    register(editor) {
      current.current = editor;
      return () => { if (current.current === editor) current.current = null; };
    },
    navigate(action) {
      const editor = current.current;
      if (inFlight.current) return;
      if (editor?.busy) {
        notify('처리 중입니다. 잠시 후 다시 시도해 주세요.', 'info');
      } else if (typeof editor?.dirty === 'function' ? editor.dirty() : editor?.dirty) {
        setPending({ action, owner: editor.owner, title: editor.title, detail: editor.detail });
      } else {
        action();
      }
    },
  }), [notify]);
  const cancel = () => { if (!inFlight.current) setPending(null); };
  const leave = async shouldSave => {
    if (inFlight.current) return;
    const editor = current.current;
    if (editor?.owner !== pending.owner || editor.busy) return cancel();
    if (shouldSave) {
      inFlight.current = true;
      setSaving(true);
      let success = false;
      try {
        success = await editor.save();
      } catch (error) {
        console.error('이동 전 저장 실패', error);
        notify('저장하지 못했습니다. 입력한 내용을 확인하고 다시 시도해 주세요.', 'error');
      } finally {
        inFlight.current = false;
        setSaving(false);
        setPending(null);
      }
      if (!success || (current.current && current.current.owner !== editor.owner)) return;
    } else {
      setPending(null);
    }
    pending.action();
  };
  const dialog = pending && (
    <Dialog open fullWidth maxWidth="xs" className="erp-dialog daily-confirm"
      aria-labelledby="draft-leave-title" onClose={cancel}>
      <DialogTitle id="draft-leave-title">작성한 내용을 저장할까요?</DialogTitle>
      <DialogContent>
        <strong>{pending.title}{pending.detail && <> · {pending.detail}</>}</strong>
        <p>저장하지 않고 이동하면 수정한 내용이 사라집니다.</p>
      </DialogContent>
      <DialogActions>
        <Button variant="outlined" disabled={saving} onClick={cancel}>취소</Button>
        <Button variant="outlined" disabled={saving} onClick={() => leave(false)}>저장 안 함</Button>
        <Button variant="contained" disabled={saving} onClick={() => leave(true)}>
          {saving ? '저장 중…' : '저장 후 이동'}
        </Button>
      </DialogActions>
    </Dialog>
  );
  return { context, dialog };
}
