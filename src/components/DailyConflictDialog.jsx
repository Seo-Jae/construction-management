import { useEffect, useState } from 'react';
import { Button, Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material';
import { supabase } from '../supabaseClient';
import { withReportNotes } from '../utils/dailyReportNotes.js';

function display(row) {
  if (!row) return '—';
  return [row.job, row.name, row.process, row.location, row.workContent || row.work_content,
    '주간 ' + (row.day || 0), '야간 ' + (row.night || 0), row.remark].filter(Boolean).join(' · ');
}

export default function DailyConflictDialog({ project, date, workers, onClose }) {
  const [latest, setLatest] = useState(null);
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const { data, error } = await supabase.from('daily_reports')
          .select('status,workers,daily_report_sheet_notes(payload)')
          .eq('project_name', project).eq('date', date).maybeSingle();
        if (!active) return;
        if (error) throw error;
        const notes = data?.daily_report_sheet_notes;
        setLatest({ status: !data ? '저장본 없음' : data.status === 'closed' ? '마감' : '작성 중',
          workers: withReportNotes(data?.workers || [], (Array.isArray(notes) ? notes[0] : notes)?.payload) });
      } catch {
        if (active) setLatest({ error: true });
      }
    }
    load();
    return () => { active = false; };
  }, [project, date]);
  const diff = latest?.workers && Array.from({ length: Math.max(workers.length, latest.workers.length) },
    (_, i) => [i+1, display(workers[i]), display(latest.workers[i])]).filter(([, a, b]) => a !== b);
  return <Dialog open fullWidth maxWidth="md" onClose={onClose}>
    <DialogTitle>출력일보 변경 확인 · {project} · {date}</DialogTitle>
    <DialogContent dividers sx={{ fontSize: 14 }}>
      다른 창에서 변경되어 저장을 중단했습니다. 필요한 입력 내용을 따로 복사한 뒤 최신 일보를 다시 열어 주세요.
      {!latest ? <p>최신 명단 조회 중…</p> : latest.error ? <p>최신 명단을 조회하지 못했습니다.</p> :
        <><p>입력 {workers.length}명 · 최신 {latest.workers.length}명 ({latest.status}) · 명단 순서 기준 {diff.length}행 차이</p>
        {diff.length ? <table style={{width:'100%',tableLayout:'fixed',borderCollapse:'collapse'}}>
          <thead><tr><th style={{width:52}}>순번</th><th>내 입력</th><th>최신 저장본</th></tr></thead>
          <tbody>{diff.map(row => <tr key={row[0]}>{row.map((cell,i) =>
            <td key={i} style={{border:'1px solid #c8d9e8',padding:8,overflowWrap:'anywhere'}}>{cell}</td>)}</tr>)}</tbody>
        </table> : <p>표시된 명단은 같습니다. 마감 상태와 비고, 작업 내용도 확인해 주세요.</p>}</>}
    </DialogContent>
    <DialogActions><Button variant="contained" onClick={onClose}>입력 화면으로 돌아가기</Button></DialogActions>
  </Dialog>;
}
