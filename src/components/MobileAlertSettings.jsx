import { useEffect, useState } from 'react';
import {
  Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle,
  ListItemButton, ListItemIcon, ListItemText, Stack, Switch, Tooltip, Typography,
} from '@mui/material';
import NotificationsActiveOutlined from '@mui/icons-material/NotificationsActiveOutlined';
import { androidChrome, matchPhone, mobileAlertsUrl, pushSupport, removePhone, subscribePhone } from '../utils/erpWebPush.js';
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
  network:'연결 상태를 확인한 뒤 다시 시도해 주세요.',
  chrome:'갤럭시에서 Chrome으로 이 페이지를 열어 주세요.',
  unsupported:'일반 Chrome 탭에서 알림을 허용해 주세요. 시크릿 탭에서는 연결할 수 없습니다.',
  blocked:'Chrome의 사이트 설정에서 이 주소의 알림을 허용하고, 휴대폰 설정에서 Chrome 알림도 켜 주세요.',
  dismissed:'알림을 허용해야 연결됩니다. 다시 눌러 허용해 주세요.',
  busy:'알림 요청이 많습니다. 잠시 후 다시 시도해 주세요.',
  expired:'브라우저 알림 등록이 만료되었습니다. 휴대폰을 다시 연결해 주세요.',
  occupied:'이미 연결된 기기가 있습니다. 기존 연결을 해제한 뒤 등록해 주세요.',
  unlinked:'연결된 기기가 없습니다. 휴대폰에서 다시 연결해 주세요.',
  unavailable:'발송 서버가 준비되지 않았습니다. 잠시 후 다시 확인해 주세요.',
};

async function settings(action = 'read', choices = null) {
  const { data, error } = await supabase.rpc('erp_mobile_settings', {p_action:action,p_choices:choices});
  if (error) throw Error('network');
  return data?.owner ? data : null;
}

function ConnectGuide() {
  const [qr,setQr] = useState('');
  useEffect(() => {
    QRCode.toDataURL(mobileAlertsUrl, { width:240,margin:2 }).then(setQr).catch(() => {});
  }, []);
  return <Stack direction="row" gap={1.5} mt={1.25} alignItems="center">
    {qr && <img src={qr} alt="갤럭시 연결 페이지" width={112} height={112}/>}
    <Box sx={{fontSize:13,color:'#274763',lineHeight:1.7}}>
      <strong>갤럭시에서 QR 코드를 스캔하세요.</strong><br/>
      Chrome에서 본인 계정으로 로그인한 뒤 ‘이 휴대폰 연결 및 테스트’를 누르고 알림을 허용하세요.
    </Box>
  </Stack>;
}

export default function MobileAlertSettings({ drawerOpen, standalone=false, onLogout }) {
  const toast = useDashboardToast();
  const [config,setConfig] = useState(null);
  const [enabled,setEnabled] = useState([]);
  const [open,setOpen] = useState(standalone);
  const [busy,setBusy] = useState(false);
  const [confirm,setConfirm] = useState(false);
  const [warning,setWarning] = useState('');
  const [notice,setNotice] = useState('');
  const [local,setLocal] = useState(false);
  const [initial,setInitial] = useState('loading');
  const mobile = androidChrome();
  const support = pushSupport();

  useEffect(() => {
    let active = true;
    settings().then(data => {
      if (!active) return;
      if (!data) return setInitial('denied');
      setConfig(data);
      setEnabled(data.enabled);
      setInitial('ready');
    }).catch(() => { if (active) setInitial('failed'); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!open) return;
    let active = true;
    const refresh = () => settings().then(data => {
      if (!active) return;
      setConfig(data);
      if (!data) setInitial('denied');
    }).catch(() => { if (active) setWarning(messages.network); });
    window.addEventListener('focus',refresh);
    // Keep the desktop QR dialog in sync when the phone registers.
    const timer = !mobile && !config?.connected && initial === 'ready' && setInterval(refresh,7000);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener('focus',refresh);
    };
  }, [open,mobile,config?.connected,initial]);
  useEffect(() => {
    let active = true;
    matchPhone(config?.deviceKey).catch(() => false).then(ok => { if (active) setLocal(ok); });
    return () => { active = false; };
  }, [config?.deviceKey]);

  if (!config) return standalone ? <Box sx={{p:3}}>
    <Typography>{initial === 'denied' ? '모바일 알림은 지정된 계정만 사용할 수 있습니다.'
      : initial === 'failed' ? messages.network : '알림 설정을 확인하고 있습니다.'}</Typography>
    {initial === 'failed' && <Button onClick={() => window.location.reload()}>다시 시도</Button>}
    <Button href="/">ERP 홈</Button><Button onClick={onLogout}>로그아웃</Button>
  </Box> : null;

  const close = () => {
    setOpen(false);
    setConfirm(false);
    setWarning('');
    setNotice('');
  };
  const success = text => standalone ? setNotice(text) : toast(text,'success');
  const run = async action => {
    if (busy) return;
    setBusy(true);
    setWarning('');
    setNotice('');
    try {
      let data;
      if (action === 'open') {
        data = await settings();
        if (!data) throw Error('unavailable');
        setEnabled(data.enabled);
        setOpen(true);
      } else if (action === 'save' || action === 'disconnect') {
        data = await settings(action, action === 'save' ? enabled : null);
        if (!data) throw Error('unavailable');
        setConfirm(false);
        if (action === 'disconnect') await removePhone(config.deviceKey).catch(() => {});
        if (action === 'save' && !standalone) close();
        success(action === 'save' ? '모바일 알림 설정을 저장했습니다.' : '휴대폰 연결을 해제했습니다.');
      } else {
        const body = { action };
        if (action === 'register') body.subscription = await subscribePhone(config.publicKey);
        const {data:result,error} = await supabase.functions.invoke('erp-mobile-alerts', {body});
        data = await settings();
        if (result?.status === 'expired') {
          await removePhone(body.subscription?.keys?.p256dh || config.deviceKey).catch(() => {});
        }
        if (error || result?.status !== 'sent') setWarning(messages[result?.status] || messages.network);
        else success('테스트 알림을 발송했습니다. 갤럭시 알림창에서 확인해 주세요.');
      }
      setConfig(data);
      if (!data) setInitial('denied');
    } catch (err) {
      if (open) setWarning(messages[err.message] || messages.network);
      else toast('모바일 알림 설정을 불러오지 못했습니다.', 'error');
    } finally { setBusy(false); }
  };

  const connected = config.connected;
  const content = <Stack spacing={1.5}>
    <Box sx={{p:1.5,bgcolor:'#f2f7fc',border:'1px solid #ccdcec',borderRadius:1}}>
      <Stack direction="row" alignItems="center" gap={1} flexWrap="wrap">
        <Typography sx={{fontSize:14,fontWeight:700,color:'#173854'}}>ERP 푸시 알림</Typography>
        <Chip size="small" label={connected ? local ? '이 휴대폰 연결됨' : '기기 1대 연결됨' : '미연결'}
          color={connected ? 'success' : 'default'} />
        <Box sx={{flexGrow:1}}/>
        {connected && <>
          <Button size="small" variant="outlined" disabled={busy || confirm} onClick={() => run('test')}>테스트 발송</Button>
          <Button size="small" disabled={busy} onClick={() => setConfirm(!confirm)}>연결 해제</Button>
        </>}
      </Stack>
      {connected ? <Typography sx={{fontSize:13,color:'#47617a',mt:1}}>
        {local ? '이 기기에서 로그아웃한 뒤에도 알림을 받습니다.' : '등록된 휴대폰 한 대로만 발송합니다. 기기 변경 시 기존 연결을 먼저 해제해 주세요.'}
        {config.lastSent && <><br/>최근 발송 {new Date(config.lastSent).toLocaleString('ko-KR')}</>}
      </Typography> : mobile ? <Stack gap={1} mt={1}>
        <Typography sx={{fontSize:13,color:'#47617a'}}>로그아웃 후에도 이 기기에 알림이 표시됩니다. 본인 휴대폰에서만 연결하세요.</Typography>
        <Button variant="contained" sx={{minHeight:44}} disabled={busy || !!support || !config.publicKey}
          onClick={() => run('register')}>이 휴대폰 연결 및 테스트</Button>
      </Stack> : standalone ? <Typography sx={{mt:1,fontSize:13}}>{messages.chrome}</Typography> : <ConnectGuide/>}
      {confirm && <Box sx={{mt:1,fontSize:13}}>
        연결을 해제하면 대기 중인 알림도 삭제됩니다.
        <Button color="error" disabled={busy} onClick={() => run('disconnect')}>해제 확인</Button>
        <Button onClick={() => setConfirm(false)} disabled={busy}>취소</Button>
      </Box>}
    </Box>
    {notice && <Alert severity="success">{notice}</Alert>}
    {(warning || config.problem || (mobile && support) || !config.publicKey) && <Alert severity="warning">
      {warning || messages[config.problem] || (mobile && messages[support]) || messages.unavailable}
    </Alert>}
    {sections.map(([title,items]) => <Box key={title}>
      <Typography sx={{fontSize:13,fontWeight:700,color:'#254666',mb:0.5}}>{title}</Typography>
      <Box sx={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(205px,100%),1fr))',
        borderTop:'1px solid #cfdeec',borderLeft:'1px solid #cfdeec'}}>
        {items.map(([key,label]) => <Box component="label" key={key} sx={{display:'flex',alignItems:'center',justifyContent:'space-between',
          fontSize:13,py:standalone ? 1.1 : 0.6,px:1.2,borderRight:'1px solid #cfdeec',borderBottom:'1px solid #cfdeec',cursor:'pointer'}}>
          {label}
          <Switch size="small" checked={enabled.includes(key)} disabled={busy || confirm}
            onChange={(_,on) => setEnabled(prev => on ? [...prev,key] : prev.filter(k => k !== key))}/>
        </Box>)}
      </Box>
    </Box>)}
    <Typography sx={{fontSize:12.5,color:'#526a82'}}>
      1분 단위로 묶어 보내며 같은 유형의 자동 감지 오류는 5분 단위로 중복을 줄입니다. 제보 본문과 직원 정보는 전송하지 않습니다.
    </Typography>
  </Stack>

  const save = <Button disabled={busy || confirm} variant="contained" onClick={() => run('save')}>설정 저장</Button>;
  if (standalone) return <Box component="main" sx={{display:'flex',flexDirection:'column',height:'100dvh',bgcolor:'#f4f7fb',color:'#193751'}}>
    <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{py:1.5,px:2,bgcolor:'#173854',color:'#fff'}}>
      <Typography component="h1" sx={{fontSize:16,fontWeight:700}}>욱림건설 ERP · 모바일 알림</Typography>
      <Button size="small" color="inherit" onClick={onLogout}>로그아웃</Button>
    </Stack>
    <Box sx={{flex:1,overflowY:'auto',minHeight:0}}>
      <Box sx={{p:1.75,maxWidth:600,mx:'auto',bgcolor:'white'}}>{content}</Box>
    </Box>
    <Stack direction="row" justifyContent="space-between" sx={{p:1.5,pb:'max(12px,env(safe-area-inset-bottom))',
      bgcolor:'white',borderTop:'1px solid #ccdaea','& .MuiButton-root':{minHeight:44,px:3}}}>
      <Button href="/">ERP 홈</Button>{save}
    </Stack>
  </Box>;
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
      <DialogContent dividers>{content}</DialogContent>
      <DialogActions>
        <Button disabled={busy} onClick={close}>닫기</Button>{save}
      </DialogActions>
    </Dialog>
  </>;
}
