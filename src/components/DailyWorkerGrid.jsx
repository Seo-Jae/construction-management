import { lazy, Suspense, useState } from 'react';
import { Button, Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material';
import KoreanDatePicker from './KoreanDatePicker.jsx';
import { useDashboardToast } from '../contexts/DashboardToast.js';
import { formatYYMMDD } from '../utils/dailyReportCalendar.js';
import { editableWorkers } from '../utils/workerRowEditing.js';

const DailyWorkerWorksheet = lazy(() => import('./DailyWorkerWorksheet.jsx'));

function previousDate(date) {
  const previous = new Date(date.getFullYear(), date.getMonth(), date.getDate() - 1);
  return '20' + formatYYMMDD(previous).replaceAll('.', '-');
}

export default function DailyWorkerGrid({
  workers, updateWorkers, reportDate, savedData, renderHeader, closed, ...sheetProps
}) {
  const toast = useDashboardToast();
  const [fetchDate, setFetchDate] = useState(() => previousDate(reportDate));
  const [incoming, setIncoming] = useState(null);
  const [sheetRevision, setSheetRevision] = useState(0);
  const count = workers.length;

  function reviewCopies(rows) {
    const missing = rows.filter(row => !row.job).length;
    if (missing) toast(`복사한 명단 중 ${missing}명의 구분이 비어 있습니다. 회사 구분 목록에서 선택해 주세요.`, 'warning');
    return rows;
  }

  function replace(rows) {
    updateWorkers(() => rows);
    setSheetRevision(value => value + 1);
    setIncoming(null);
  }

  function fetchWorkers() {
    const source = savedData[fetchDate.slice(2).replaceAll('-', '.')]?.workers;
    if (!source?.length) return toast('선택한 날에 등록된 근로자가 없습니다.', 'warning');
    const imported = editableWorkers(source, true);
    if (count) setIncoming(imported);
    else replace(reviewCopies(imported));
  }

  return (
    <>
      {renderHeader(!closed && (
        <div className="daily-import">
          <KoreanDatePicker size="small" value={fetchDate} onChange={setFetchDate}
            ariaLabel="불러올 근로자 날짜" sx={{ width: 124 }} inputSx={{ py: 0.5, fontSize: 13 }} />
          <Button variant="outlined" size="small" onClick={fetchWorkers}>명단 가져오기</Button>
        </div>
      ))}
      <Suspense fallback={<div className="daily-empty" role="status">엑셀 편집기를 여는 중입니다.</div>}>
        <DailyWorkerWorksheet key={sheetRevision} {...sheetProps}
          workers={workers} updateWorkers={updateWorkers} reportDate={reportDate} closed={closed} />
      </Suspense>
      {incoming && (
        <Dialog className="erp-dialog daily-confirm" open fullWidth maxWidth="xs"
          onClose={() => setIncoming(null)} aria-labelledby="daily-import-title">
          <DialogTitle id="daily-import-title">근로자 명단 가져오기</DialogTitle>
          <DialogContent>
            <strong>{fetchDate} · {incoming.length}명</strong>
            <p>현재 명단 {count}명에 추가하거나 가져온 명단으로 교체할 수 있습니다.</p>
          </DialogContent>
          <DialogActions>
            <Button variant="outlined" onClick={() => setIncoming(null)}>취소</Button>
            <Button variant="outlined" onClick={() => replace(reviewCopies(incoming))}>명단 교체</Button>
            <Button variant="contained" onClick={() => replace([...workers, ...reviewCopies(incoming)])}>기존 명단에 추가</Button>
          </DialogActions>
        </Dialog>
      )}
    </>
  );
}
