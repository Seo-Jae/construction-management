import { useState } from 'react';
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Tooltip } from '@mui/material';
import PrintOutlined from '@mui/icons-material/PrintOutlined';
import { defaultLayout, paperSizes } from './layout.js';

// Windows has the same settings in its native preview. The browser button uses
// the normal print dialog, so the browser still owns the printer and PDF target.
export default function PrintSettings({ mode }) {
  const [open, setOpen] = useState(false);
  const original = { ...defaultLayout, orientation: mode };
  const [values, setValues] = useState(original);
  const field = key => ({
    value: values[key],
    onChange: event => setValues({ ...values, [key]: event.target.value }),
  });
  function openPreview() {
    if (!window.dispatchEvent(new Event('erp-print-open-workbook', { cancelable: true }))) return;
    if (mode === 'document' || document.querySelector('main iframe[data-erp-workbook]')) window.print();
    else setOpen(true);
  }
  function print(event) {
    event.preventDefault();
    document.documentElement.dataset.erpPrintSettings = JSON.stringify({
      ...values, margin: Number(values.margin), scale: Number(values.scale),
    });
    try {
      window.print();
    } finally {
      delete document.documentElement.dataset.erpPrintSettings;
      setOpen(false);
    }
  }
  return <>
    <span className="erp-web-print">
      <Tooltip title="인쇄 및 PDF 저장" disableInteractive>
        <IconButton aria-label="인쇄 및 PDF 저장" onClick={openPreview}>
          <PrintOutlined />
        </IconButton>
      </Tooltip>
    </span>
    <Dialog className="erp-dialog" open={open} onClose={() => setOpen(false)} aria-labelledby="erp-print-title" maxWidth="xs" fullWidth>
      <form onSubmit={print}>
        <DialogTitle id="erp-print-title">인쇄 및 PDF 저장</DialogTitle>
        <DialogContent>
          <div className="erp-paper-options">
            <label>용지 크기<select {...field('paper')}>{Object.keys(paperSizes).map(size => <option key={size}>{size}</option>)}</select></label>
            <label>방향<select {...field('orientation')}><option value="portrait">세로</option><option value="landscape">가로</option></select></label>
            <label>여백 (mm)<input type="number" min="0" max="30" required {...field('margin')} /></label>
            <label>배율 (%)<input type="number" min="50" max="150" required {...field('scale')} /></label>
          </div>
          <p>넓은 표와 골구도는 용지 안에 맞춥니다. 다음 창에서 프린터 또는 PDF 저장을 선택하세요.</p>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setValues(original)} sx={{ mr: 'auto' }}>기본값</Button>
          <Button onClick={() => setOpen(false)}>취소</Button>
          <Button variant="contained" type="submit">미리보기</Button>
        </DialogActions>
      </form>
    </Dialog>
  </>;
}
