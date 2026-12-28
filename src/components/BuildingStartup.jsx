import { useState } from 'react';
import { Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material';
import { ApartmentOutlined, ArrowForward, LogoutOutlined } from '@mui/icons-material';
import BuildingInitialSetupDialog from './BuildingInitialSetupDialog.jsx';
import './BuildingStartup.css';

export default function BuildingStartup({ status, projectName, onLogout, onRetry, onSaved }) {
  const [editing, setEditing] = useState(false);
  if (status === 'checking') {
    return <div className="bs-wait" role="status"><CircularProgress size={20}/>현장 설정을 확인하고 있습니다.</div>;
  }
  const failed = status === 'retry';
  if (!failed && editing) {
    return <BuildingInitialSetupDialog open mandatory projectName={projectName}
      onClose={() => setEditing(false)} onSaved={onSaved}/>;
  }
  return (
    <div className="bs-wait">
      <Dialog open aria-labelledby="bs-title" maxWidth="xs" fullWidth
        slotProps={{paper:{className:'bs-guide',sx:{borderRadius:'6px'}}}}>
        <DialogTitle id="bs-title"><ApartmentOutlined/> {failed ? '현장 설정 확인' : '골구도 최초 설정'}</DialogTitle>
        <DialogContent>
          <div className="bs-site">{projectName}</div>
          {failed ? <div role="alert">
            <h2>현장 정보를 확인하지 못했습니다.</h2>
            <p>등록된 골구도와 설정 권한을 다시 확인해 주세요. 기존 자료는 그대로 유지됩니다.</p>
          </div> : <>
            <h2>먼저 현장의 골구도를 작성해 주세요.</h2>
            <p>동과 세대를 등록해야 세대별 공정과 물량을 관리할 수 있습니다.</p>
            <ol>
              <li><b>동 명칭 입력</b><span>예시 101동</span></li>
              <li><b>라인별 세대 구성</b><span>최고층, 타입, 필로티와 특수층 설정</span></li>
              <li><b>미리보기 확인 후 저장</b><span>동이 더 있으면 ‘동 추가’로 이어서 작성</span></li>
            </ol>
            <p>공사기간은 나중에 입력할 수 있습니다.</p>
          </>}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => onLogout()} startIcon={<LogoutOutlined/>}>로그아웃</Button>
          <Button variant="contained" disableElevation endIcon={<ArrowForward/>}
            onClick={failed ? onRetry : () => setEditing(true)}>
            {failed ? '다시 확인' : '골구도 작성 시작'}
          </Button>
        </DialogActions>
      </Dialog>
    </div>
  );
}
