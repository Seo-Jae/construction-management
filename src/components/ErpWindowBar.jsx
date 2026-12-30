import { useLayoutEffect } from 'react';
import { AppBar, Box, Button, IconButton, Toolbar, Tooltip } from '@mui/material';
import ChevronLeftRoundedIcon from '@mui/icons-material/ChevronLeftRounded';
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded';
import FileDownloadOutlinedIcon from '@mui/icons-material/FileDownloadOutlined';
import MoreHorizIcon from '@mui/icons-material/MoreHoriz';

export const drawerWidth = 'clamp(188px, 18vw, 240px)';

export function WindowUpdate() {
  return (
    <Button className="erp-screen-update" data-window-command="update" size="small" aria-live="polite" aria-atomic="true">
      <span data-update-label="current">최신 버전</span>
      <span data-update-label="unknown">업데이트 확인</span>
      <span data-update-label="available">일반 업데이트</span>
      <span data-update-label="important">중요 업데이트</span>
    </Button>
  );
}

function syncFrame() {
  window.dispatchEvent(new Event('wooklim-frame-change'));
}

export function ErpWindowBar({ expanded = true, onToggle, children }) {
  const entry = !onToggle;
  useLayoutEffect(() => {
    syncFrame();
    // Inspect the final DOM after React removes or replaces this header.
    return () => queueMicrotask(syncFrame);
  }, []);

  return (
    <AppBar position={entry ? 'sticky' : 'absolute'}
      className={entry ? 'erp-bar erp-entry-bar' : 'erp-bar'}
      data-window-bar={entry ? 'entry' : 'workspace'}
      sx={{ zIndex: (theme) => theme.zIndex.drawer + 1 }} elevation={0}>
      <Toolbar disableGutters>
        <Box className="erp-brand" sx={{ width: expanded ? drawerWidth : 72 }}>
          <img src="/images/wooklim-logo-transparent.png" alt="욱림건설" />
          {expanded && <strong>욱림건설 ERP</strong>}
          {onToggle && (
            <IconButton aria-label={expanded ? '메뉴 접기' : '메뉴 펼치기'} onClick={onToggle}>
              {expanded ? <ChevronLeftRoundedIcon /> : <ChevronRightRoundedIcon />}
            </IconButton>
          )}
        </Box>
        {children ?? <><div className="erp-tools" /><WindowUpdate /></>}
        <div className="erp-window-tools">
          <Tooltip disableInteractive title="최근 다운로드 (Ctrl+J)">
            <IconButton aria-label="최근 다운로드" data-window-command="recentDownloads">
              <FileDownloadOutlinedIcon />
            </IconButton>
          </Tooltip>
          <Tooltip disableInteractive title="더보기 · 새로고침, 인쇄, PDF 저장, 업데이트">
            <IconButton aria-label="프로그램 더보기" aria-haspopup="menu" data-window-command="menu">
              <MoreHorizIcon />
            </IconButton>
          </Tooltip>
        </div>
      </Toolbar>
    </AppBar>
  );
}

export function EntryBar() {
  return window.desktopEntryBar === true ? <ErpWindowBar /> : null;
}

export function BrandWait() {
  return <><EntryBar /><div hidden data-brand-wait="" /></>;
}
