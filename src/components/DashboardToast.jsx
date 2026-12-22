import { createPortal } from 'react-dom';
import { Alert, Fade, Snackbar } from '@mui/material';

export default function DashboardToast({ message, severity = 'info', onClose }) {
  return createPortal(
    <Snackbar
      className="erp-toast"
      key={message || 'closed'}
      open={Boolean(message)}
      autoHideDuration={severity === 'error' ? 5500 : 3200}
      anchorOrigin={{ vertical: 'top', horizontal: 'center' }}
      slots={{ transition: Fade }}
      transitionDuration={{ enter: 160, exit: 200 }}
      onClose={(_, reason) => { if (reason !== 'clickaway') onClose(); }}
    >
      <Alert closeText="닫기" severity={severity} onClose={onClose} variant="standard">
        {message}
      </Alert>
    </Snackbar>,
    document.body,
  );
}
