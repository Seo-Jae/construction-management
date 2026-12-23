import { useEffect, useState } from 'react';
import { supabase } from '../supabaseClient';
import { attendanceDirectory } from '../utils/workforceAttendance.js';

export async function loadDirectory(project, view, signal) {
  const { data, error } = await supabase.rpc('workforce_directory_v1', {
    p_project: project, p_view: view,
  }).abortSignal(signal);
  if (error || !Array.isArray(data?.records) || !Array.isArray(data?.sites) ||
      (project !== '전체현장' && !data.sites.includes(project))) {
    throw new Error('근로자 식별 정보를 조회하지 못했습니다.');
  }
  return { index: attendanceDirectory(data), sites: new Set(data.sites) };
}

export function useWorkforceDirectory(project, view) {
  const [state, setState] = useState(null);
  const [revision, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    loadDirectory(project, view, controller.signal)
      .then(({ index }) => {
        if (!controller.signal.aborted) setState({ project, view, revision, index });
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ project, view, revision, error: true });
      });
    return () => controller.abort();
  }, [project, view, revision]);
  const ready = state && state.project === project && state.view === view && state.revision === revision;
  return { index: ready ? state.index : undefined, error: ready && state.error, loading: !ready,
    reload: () => retry(n => n + 1) };
}
