import IconButton from '@mui/material/IconButton';
import CloseRounded from '@mui/icons-material/CloseRounded';

// Use the dialog's own cancel handler so closing never bypasses draft or busy guards.
export default function DialogCloseButton({ onClick, disabled = false }) {
  return (
    <IconButton className="erp-dialog-close" type="button" aria-label="닫기"
      onClick={onClick} disabled={disabled}>
      <CloseRounded fontSize="small" />
    </IconButton>
  );
}
