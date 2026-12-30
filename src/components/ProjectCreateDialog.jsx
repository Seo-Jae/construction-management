import { useRef, useState } from 'react';
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton } from '@mui/material';
import ApartmentOutlined from '@mui/icons-material/ApartmentOutlined';
import ArrowForwardRounded from '@mui/icons-material/ArrowForwardRounded';
import CloseRounded from '@mui/icons-material/CloseRounded';
import { supabase } from '../supabaseClient';
import { confirmAction } from '../utils/erpFeedback.js';
import { registrationDetails, registrationParams } from '../utils/projectRegistration.js';
import BuildingInitialSetupDialog from './BuildingInitialSetupDialog.jsx';
import NewProjectFields from './NewProjectFields.jsx';
import './SignupProjectSetup.css';

const initial = { contractor: '', site: '', later: true, start: '', end: '' };

export default function ProjectCreateDialog({ projects, onClose, onCreated }) {
  const [form, setForm] = useState(initial);
  const [error, setError] = useState('');
  const [editorName, setEditorName] = useState('');
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const name = [form.contractor.trim(), form.site.trim()].filter(Boolean).join(' ');
  const edit = (field, value) => {
    setForm(prev => ({ ...prev, [field]: value }));
    setError('');
  };
  const cancel = async () => {
    if (saving.current) return;
    if (editorName || name || form.start || form.end) {
      if (!await confirmAction('입력한 현장 정보와 골구도를 저장하지 않고 닫으시겠습니까?')) return;
    }
    onClose();
  };

  const register = async buildings => {
    if (saving.current) return;
    const params = registrationParams(form, projects, buildings);
    saving.current = true;
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc('admin_save_project_registration_v190', params);
      if (error) throw Error(error.code === '23505' ? '이미 등록된 현장입니다.' : error.message);
      onCreated(data.project_name, params.p_start_date, params.p_end_date);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  const proceed = async siteOnly => {
    if (saving.current) return;
    setError('');
    try {
      const details = registrationDetails(form, projects);
      if (!siteOnly) {
        setEditorName(details.requested_project_name);
        setEditing(true);
        return;
      }
      if (editorName && !await confirmAction('작성 중인 골구도를 제외하고 현장만 등록하시겠습니까?')) return;
      await register(null);
    } catch (issue) {
      setError(issue.message || '현장을 등록하지 못했습니다. 다시 시도해 주세요.');
    }
  };

  return <>
    <Dialog open={!editing} maxWidth={false} onClose={cancel} aria-labelledby="project-create-title"
      slotProps={{ paper: {
        component: 'form', className: 'project-setup project-create',
        onSubmit: event => { event.preventDefault(); void proceed(false); },
      } }}>
      <DialogTitle id="project-create-title">
        <ApartmentOutlined fontSize="small" />새 현장 추가
        <span>기본 정보</span>
        <IconButton aria-label="새 현장 추가 닫기" onClick={cancel} disabled={busy}><CloseRounded fontSize="small" /></IconButton>
      </DialogTitle>
      <DialogContent className="wj">
        <NewProjectFields form={form} edit={edit} disabled={busy} autoFocus>
          <div className="project-create-name">
            <span>등록 현장명</span><strong>{name || '건설사명과 현장명을 입력해 주세요.'}</strong>
          </div>
        </NewProjectFields>
        <p>공사기간은 확정된 날짜만 입력해도 됩니다. 현장만 등록하면 골구도는 나중에 설정할 수 있습니다.</p>
        <p>삭제한 현장과 이름이 같으면 재등록 번호가 붙습니다. 이전 자료와 담당자는 승계되지 않습니다.</p>
        {error && <p role="alert">{error}</p>}
      </DialogContent>
      <DialogActions disableSpacing>
        <Button disabled={busy} onClick={cancel}>취소</Button>
        <Button disabled={busy} variant="outlined" type="button" onClick={e => {
          if (e.currentTarget.form.reportValidity()) void proceed(true);
        }}>{busy ? '등록 중…' : '현장만 등록'}</Button>
        <Button disabled={busy} variant="contained" disableElevation endIcon={<ArrowForwardRounded />}
          type="submit">{editorName ? '골구도 이어서 설정' : '골구도 설정'}</Button>
      </DialogActions>
    </Dialog>
    {editorName && <BuildingInitialSetupDialog open={editing} projectName={editorName} onRegister={register}
      onClose={hasDraft => {
        setEditing(false);
        if (!hasDraft) setEditorName('');
      }} />}
  </>;
}
