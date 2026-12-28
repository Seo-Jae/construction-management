import {useEffect,useState} from 'react';
import {Alert,Button,Dialog,DialogTitle,DialogContent,DialogActions,IconButton} from '@mui/material';
import ApartmentOutlinedIcon from '@mui/icons-material/ApartmentOutlined';
import ArrowForwardRoundedIcon from '@mui/icons-material/ArrowForwardRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import {supabase} from '../supabaseClient';
import BuildingInitialSetupDialog from './BuildingInitialSetupDialog.jsx';
import './SignupProjectSetup.css';

export default function SignupProjectSetup({projectName,onSaved}){
  const [info,setInfo]=useState(null);
  const [draft,setDraft]=useState(null);
  const [editor,open]=useState(false);
  const [error,fail]=useState('');
  const [busy,wait]=useState(false);
  useEffect(()=>{
    let active=true;
    let retry;
    const load=async(attempt=0)=>{
      const {data,error}=await supabase.rpc('my_signup_project',{p_project:projectName});
      if(!active)return;
      if(!error)setInfo(data);
      else if(attempt<2)retry=window.setTimeout(()=>load(attempt+1),1500*(attempt+1));
    };
    void load();
    return ()=>{active=false;window.clearTimeout(retry);};
  },[projectName]);
  if(!info)return null;
  const begin=async()=>{
    wait(true);fail('');
    try{
      const {data,error}=await supabase.rpc('my_signup_project',{p_project:projectName});
      if(error||!data)throw Error('현장 설정 권한과 연결 상태를 확인해 주세요.');
      setInfo(data);setDraft(data);
    }catch(e){fail(e.message);setDraft(info);}
    finally{wait(false);}
  };
  const datesChanged = draft && (draft.start !== info.start || draft.end !== info.end);
  const close = () => { if (!busy) setDraft(null); };
  const save=async(launch)=>{
    if(busy||!draft)return;
    fail('');
    if(draft.start&&draft.end&&draft.end<draft.start){fail('종료일은 시작일보다 빠를 수 없습니다.');return;}
    wait(true);
    try{
      if(datesChanged){
        const {error}=await supabase.rpc('set_signup_project_dates',{p_project:projectName,p_start:draft.start,p_end:draft.end,p_old_start:info.start,p_old_end:info.end});
        if(error)throw error;
        setInfo(draft);
        window.dispatchEvent(new CustomEvent('project-registry-changed',{detail:{projectName}}));
      }
      setDraft(null);open(launch);
    }catch(e){fail(e.message);}
    finally{wait(false);}
  };
  return <>
    <Button size="small" variant={info.configured?'outlined':'contained'} disabled={busy} onClick={begin}>{info.configured?'현장 설정':'골구도 최초 설정'}</Button>
    {draft && <Dialog open onClose={close} maxWidth={false}
      aria-labelledby="project-setup-heading" aria-describedby="project-dates-help"
      slotProps={{paper:{className:'project-setup'}}}>
      <DialogTitle id="project-setup-heading">
        <ApartmentOutlinedIcon fontSize="small" />현장 설정
        <span>{projectName}</span>
        <IconButton aria-label="현장 설정 닫기" disabled={busy} onClick={close}>
          <CloseRoundedIcon fontSize="small" />
        </IconButton>
      </DialogTitle>
      <DialogContent>
        <div className="project-dates-title">공사기간 <span>선택</span></div>
        <div className="project-dates">
          {[['start','시작일'],['end','종료일']].map(([key,label]) =>
            <label key={key}>{label}
              <span className="project-date-field">
                <input type="date" disabled={busy} value={draft[key] || ''}
                  onChange={event => {
                    fail('');
                    setDraft({...draft, [key]: event.target.value || null});
                  }} />
                <span aria-hidden="true" className={draft[key] ? '' : 'is-empty'}>
                  {draft[key] || '날짜 선택'}
                </span>
              </span>
            </label>)}
        </div>
        <p id="project-dates-help">아직 정해지지 않은 날짜는 비워 두고 골구도를 설정할 수 있습니다.</p>
        {error && <Alert severity="error">{error}</Alert>}
      </DialogContent>
      <DialogActions disableSpacing>
        <Button disabled={busy} onClick={close}>{datesChanged ? '취소' : '나중에 입력'}</Button>
        <Button disabled={busy || !datesChanged} variant="outlined" onClick={() => save(false)}>기간만 저장</Button>
        <Button disabled={busy} variant="contained" disableElevation endIcon={<ArrowForwardRoundedIcon />} onClick={() => save(true)}>
          {datesChanged ? '저장 후 골구도 설정' : '골구도 설정'}
        </Button>
      </DialogActions>
    </Dialog>}
    {editor&&<BuildingInitialSetupDialog open projectName={projectName} onClose={()=>open(false)}
      onSaved={(name,configs)=>{setInfo({...info,configured:Object.keys(configs).length>0});onSaved?.(name,configs);}}/>}
  </>;
}
