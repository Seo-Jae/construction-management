import { useEffect, useState } from 'react';
import {
  Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle,
  ListItemButton, ListItemIcon, ListItemText, Stack, Switch, Tooltip, Typography,
} from '@mui/material';
import NotificationsActiveOutlined from '@mui/icons-material/NotificationsActiveOutlined';
import QRCode from 'qrcode';
import DialogCloseButton from './DialogCloseButton.jsx';
import { supabase } from '../supabaseClient';
import { useDashboardToast } from '../contexts/DashboardToast.js';

const sections = [
  ['가입 및 현장', [['signup','회원가입 신청'], ['site','신규 현장 개설 신청']]],
  ['건의·오류 제보', [['bug','오류 제보'], ['improvement','기능 개선 건의'], ['question','사용 문의'], ['other','기타 제보']]],
  ['시스템 자동 감지', [['runtime','화면 실행 오류'], ['backend','통신·서버 오류']]],
  ['내 결재함', [['approval','내 결재 차례'], ['decision','내 문서 최종 승인·반려']]],
];
const messages = {
  token: 'Supabase Edge Functions의 Secrets에서 ERP_TELEGRAM_BOT_TOKEN을 등록하거나 확인해 주세요.',
  network: '연결 상태를 확인한 뒤 다시 시도해 주세요.',
  blocked: '텔레그램에서 봇 차단을 해제하고 개인 대화를 시작해 주세요.',
  changed: '등록된 봇이 변경되었습니다. 기존 연결을 해제하고 다시 연결해 주세요.',
  busy: '텔레그램 요청이 많습니다. 잠시 후 다시 시도해 주세요.',
  webhook: '다른 서비스에 연결되지 않은 ERP 전용 봇을 사용해 주세요.',
  expired: '연결 코드가 만료되었습니다. 새 코드를 발급해 주세요.',
  waiting: '개인 대화에서 시작을 누르거나 아래 명령을 전송한 뒤 다시 확인해 주세요.',
  unlinked: '연결이 해제되었습니다. 설정을 다시 열어 주세요.',
};

async function settings(action = 'read', choices = null) {
  const { data, error } = await supabase.rpc('erp_mobile_settings', { p_action: action, p_choices: choices });
  if (error || !data?.owner) throw Error('unavailable');
  return data;
}

export default function MobileAlertSettings({ drawerOpen }) {
  const toast = useDashboardToast();
  const [config, setConfig] = useState(null);
  const [enabled, setEnabled] = useState([]);
  const [pairing, setPairing] = useState(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [warning, setWarning] = useState('');

  useEffect(() => {
    let active = true;
    settings().then(data => { if (active) setConfig(data); }).catch(() => {});
    return () => { active = false; };
  }, []);
  if (!config) return null;

  const close = () => {
    setOpen(false);
    setConfirm(false);
    setPairing(null);
    setWarning('');
  };
  const run = async action => {
    if (busy) return;
    setBusy(true);
    setWarning('');
    try {
      if (action === 'open') {
        const data = await settings();
        setEnabled(data.enabled);
        setConfig(data);
        setOpen(true);
      } else if (action === 'save' || action === 'disconnect') {
        setConfig(await settings(action, action === 'save' ? enabled : null));
        setConfirm(false);
        setPairing(null);
        if (action === 'save') close();
        toast(action === 'save' ? '모바일 알림 설정을 저장했습니다.' : '텔레그램 연결을 해제했습니다.', 'success');
      } else {
        const { data, error } = await supabase.functions.invoke('erp-mobile-alerts', { body: { action } });
        if (error) throw error;
        if (data?.status === 'ready') {
          const url = 'https://t.me/' + data.username + '?start=' + data.challenge;
          const qr = await QRCode.toDataURL(url, { width: 164, margin: 2 }).catch(() => null);
          setPairing({ ...data, qr, url });
        }
        else if (data?.status === 'linked') {
          setConfig(await settings());
          setPairing(null);
          toast('개인 대화가 연결되었습니다.', 'success');
        } else if (data?.status === 'sent') toast('텔레그램으로 테스트 알림을 보냈습니다.', 'success');
        else {
          if (data?.status === 'expired') setPairing(null);
          setWarning(messages[data?.status] || messages.network);
        }
      }
    } catch {
      if (open) setWarning(messages.network);
      else toast('모바일 알림 설정을 불러오지 못했습니다.', 'error');
    } finally {
      setBusy(false);
    }
  };
  const command = '/start ' + pairing?.challenge;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(command);
      toast('연결 명령을 복사했습니다.', 'success');
    } catch {
      setWarning('명령을 직접 복사해서 봇과의 개인 대화에 붙여넣어 주세요.');
    }
  };
  return <>
    {drawerOpen && <div className="erp-nav-group">최고관리자 설정</div>}
    <Tooltip title={drawerOpen ? '' : '모바일 알림'} placement="right" arrow>
      <ListItemButton sx={{px:1.25}} onClick={() => run('open')} disabled={busy} selected={open}>
        <ListItemIcon sx={{minWidth:34,color:'inherit',justifyContent:'center'}}>
          <NotificationsActiveOutlined fontSize="small" />
        </ListItemIcon>
        <ListItemText primary="모바일 알림" />
      </ListItemButton>
    </Tooltip>
    <Dialog className="erp-dialog" fullWidth maxWidth="sm" open={open}
      aria-labelledby="mobile-alert-title" onClose={busy ? undefined : close}>
      <DialogTitle id="mobile-alert-title">모바일 알림 설정
        <DialogCloseButton onClick={close} disabled={busy} />
      </DialogTitle>
      <DialogContent dividers>
        <Stack spacing={1.5}>
          <Box sx={{p:1.5,bgcolor:'#f2f7fc',border:'1px solid #ccdcec',borderRadius:1}}>
            <Stack direction="row" alignItems="center" gap={1} flexWrap="wrap">
              <Typography sx={{fontSize:14,fontWeight:700,color:'#173854'}}>텔레그램 개인 대화</Typography>
              <Chip size="small" label={config.connected ? '연결됨' : '미연결'}
                color={config.connected ? 'success' : 'default'} />
              <Box sx={{flexGrow:1}}/>
              {config.connected ? <>
                <Button size="small" variant="outlined" disabled={busy || confirm} onClick={() => run('test')}>테스트 발송</Button>
                <Button size="small" disabled={busy} onClick={() => setConfirm(!confirm)}>연결 해제</Button>
              </> : <Button size="small" disabled={busy} variant="contained" onClick={() => run('begin')}>
                {pairing ? '코드 재발급' : '텔레그램 연결'}
              </Button>}
            </Stack>
            <Typography sx={{fontSize:12.5,color:'#47617a',mt:0.75}}>
              {config.connected ? '연결된 개인 대화 한 곳으로만 알림을 보냅니다.'
                : 'ERP 전용 봇과 연결하면 저장된 항목부터 알림을 받습니다.'}
              {config.lastSent && ' 최근 발송 ' + new Date(config.lastSent).toLocaleString('ko-KR')}
            </Typography>
            {confirm && <Box sx={{mt:1,fontSize:13}}>
              연결을 해제하면 대기 중인 알림도 삭제됩니다.
              <Button color="error" disabled={busy} onClick={() => run('disconnect')}>해제 확인</Button>
              <Button onClick={() => setConfirm(false)} disabled={busy}>취소</Button>
            </Box>}
            {pairing && <Stack direction={{ xs:'column', sm:'row' }} spacing={1.5} mt={1.5} alignItems="center">
              {pairing.qr && <img src={pairing.qr} alt="텔레그램 봇 개인 대화 연결" width={132} height={132} />}
              <Stack spacing={1} sx={{minWidth:0}}>
              <Typography sx={{fontSize:13}}>5분 안에 휴대폰으로 QR을 스캔하고 @{pairing.username}에서 시작을 누르세요. 직접 연결할 경우 아래 명령을 봇과의 개인 대화에 보내세요. 코드를 공유하지 마세요.</Typography>
              <Box component="code" sx={{bgcolor:'white',border:'1px solid #ccdaea',p:1,fontSize:13,overflowWrap:'anywhere',userSelect:'all'}}>{command}</Box>
              <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap">
                <Button size="small" variant="outlined" href={pairing.url}
                  target="_blank" rel="noreferrer noopener">봇 열기</Button>
                <Button size="small" variant="outlined" onClick={copy}>명령 복사</Button>
                <Button size="small" variant="contained" disabled={busy} onClick={() => run('pair')}>연결 확인</Button>
              </Stack>
              </Stack>
            </Stack>}
          </Box>
          {(warning || config.problem) && <Alert severity="warning">
            {warning || messages[config.problem] || messages.network}
          </Alert>}
          {sections.map(([title,items]) => <Box key={title}>
            <Typography sx={{fontSize:13,fontWeight:700,color:'#254666',mb:0.5}}>{title}</Typography>
            <Box sx={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(205px,100%),1fr))',
              borderTop:'1px solid #cfdeec',borderLeft:'1px solid #cfdeec'}}>
              {items.map(([key,label]) => <Box component="label" key={key} sx={{display:'flex',alignItems:'center',justifyContent:'space-between',
                fontSize:13,py:0.6,px:1.2,borderRight:'1px solid #cfdeec',borderBottom:'1px solid #cfdeec',cursor:'pointer'}}>
                {label}
                <Switch size="small" checked={enabled.includes(key)} disabled={busy || confirm}
                  onChange={(_,on) => setEnabled(prev => on ? [...prev,key] : prev.filter(k => k !== key))}/>
              </Box>)}
            </Box>
          </Box>)}
          <Typography sx={{fontSize:12.5,color:'#526a82'}}>
            1분 단위로 묶어 보내며 같은 유형의 자동 감지 오류는 5분 단위로 중복을 줄입니다. 제보 본문과 개인정보는 전송하지 않습니다.
          </Typography>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button disabled={busy} onClick={close}>닫기</Button>
        <Button disabled={busy || confirm} variant="contained" onClick={() => run('save')}>설정 저장</Button>
      </DialogActions>
    </Dialog>
  </>;
}
