import { useEffect, useState } from 'react';
import { Button, Dialog, DialogTitle, DialogContent, DialogActions } from '@mui/material';
import Refresh from '@mui/icons-material/Refresh';
import History from '@mui/icons-material/History';
import VisibilityOutlined from '@mui/icons-material/VisibilityOutlined';
import Tune from '@mui/icons-material/Tune';
import FolderOpenOutlined from '@mui/icons-material/FolderOpenOutlined';
import KeyboardArrowDown from '@mui/icons-material/KeyboardArrowDown';
import KeyboardArrowRight from '@mui/icons-material/KeyboardArrowRight';
import Search from '@mui/icons-material/Search';
import LockOutlined from '@mui/icons-material/LockOutlined';
import { supabase } from '../supabaseClient';
import { MenuTree } from '../components/Sidebar.jsx';
import { useDashboardToast } from '../contexts/DashboardToast.js';
import { useDraftGuard } from '../hooks/useDraftNavigation.jsx';
import { previewNavigation, registeredPreviewMember } from '../utils/menuPreview.js';
import { applyEdits, configuredState, displayState, editRoles, effectiveState, menuByKey, menuItems, menuLeaves,
  menuSections, roleEligible, stateNames } from '../utils/menuPublication.js';
import './MenuManagement.css';

const folders = menuItems.filter(item => item.children).map(item => item.key);
const statuses = ['published','preparing','hidden'];
const clock = value => new Intl.DateTimeFormat('ko-KR',{
  timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23',
}).format(new Date(value));
const compact = text => text.replace(/\s/g,'').toLowerCase();

function Status({value}) {
  return <span className={'mp-status mp-'+value}>{stateNames[value]}</span>;
}

function MenuList({rules, changes, selected, select}) {
  const [expanded,setExpanded] = useState(['group-construction','group-daily','group-material','group-report','group-office']);
  const [search,setSearch] = useState('');
  const [filter,setFilter] = useState('');
  const forced = Boolean(compact(search) || filter);
  const matching = menuItems.filter(item => compact(item.path).includes(compact(search)) &&
    (!filter || editRoles.some(role => roleEligible(item.key,role) && displayState(rules,role,item) === filter)));
  const visible = new Set(matching.flatMap(item => [item.key,...item.parents.map(p=>p.key)]));
  const allOpen = expanded.length === folders.length;
  const toggle = key => setExpanded(list => list.includes(key) ? list.filter(k => k!==key) : [...list,key]);
  const renderRow = ({key}) => {
    if (!visible.has(key)) return null;
    const item = menuByKey[key];
    const open = forced || expanded.includes(key);
    const dirty = changes.some(c => c.key === key);
    return <div key={key}>
      <div className={'mp-row'+(selected===key?' mp-chosen':'')+(item.children?' mp-folder':'')}
        style={{'--depth':item.parents.length}}>
        {item.children && <button type="button" disabled={forced} className="mp-expander" aria-expanded={open}
          aria-label={item.label + (open?' 접기':' 펼치기')} onClick={()=>toggle(key)}>
          {open ? <KeyboardArrowDown/> : <KeyboardArrowRight/>}
        </button>}
        <button type="button" className="mp-record" onClick={()=>select(key)} aria-pressed={selected===key}>
          <span className="mp-name">{item.children && <FolderOpenOutlined/>}{item.label}
            {dirty && <b aria-label="저장 전 변경">●</b>}
          </span>
          {editRoles.map(role => <span key={role}>
            {roleEligible(key,role) ? <Status value={displayState(rules,role,item)}/> :
              <span title="역할 전용 메뉴" className="mp-dash">—</span>}
          </span>)}
        </button>
      </div>
      {open && item.children?.map(renderRow)}
    </div>;
  };
  return <div className="mp-card mp-list">
    <div className="mp-tools">
      <label className="mp-search"><Search/><input type="search" placeholder="메뉴 검색" aria-label="공개 설정 메뉴 검색"
        value={search} onChange={e=>setSearch(e.target.value)}/></label>
      <select aria-label="공개 상태 필터" value={filter} onChange={e=>setFilter(e.target.value)}>
        <option value="">전체 상태</option>
        {Object.entries(stateNames).map(([id,text])=><option key={id} value={id}>{text}</option>)}
      </select>
      <button type="button" className="mp-btn" disabled={forced} onClick={()=>setExpanded(allOpen?[]:folders)}>
        {allOpen?'전체 접기':'전체 펼치기'}
      </button>
    </div>
    <div className="mp-headings"><span>메뉴명</span><span>관리자</span><span>담당자</span></div>
    <div className="mp-scroll mp-body" key={search+filter}>
      {!matching.length && <div className="mp-empty">일치하는 메뉴가 없습니다.</div>}
      {menuSections.filter(section=>section.nodes.some(node=>visible.has(node.key))).map(section=>
        <div key={section.title}><h3>{section.title}</h3>{section.nodes.map(renderRow)}</div>)}
    </div>
    <div className="mp-note">— 역할 제한<span>● 저장 전 변경</span></div>
  </div>;
}

function Detail({item,rules,setStatus,inspect,site,projects}) {
  const [selection,setSelection] = useState('');
  const project = [selection,site].find(name => projects.includes(name)) || '';
  const roles = editRoles.filter(role=>roleEligible(item.key,role));
  const descendants = item.children ? menuLeaves.filter(leaf => leaf.parents.some(p=>p.key===item.key)) : [];
  const path = [item.section,...item.parents.map(p=>p.label)].join('  ›  ');
  return <div className="mp-scroll mp-detail">
    <div className="mp-path">{path}</div>
    <div className="mp-title"><h2>{item.label}</h2>
      {item.children && <small>하위 메뉴 {descendants.length}개</small>}
      {!roles.length && <span className="mp-fixed"><LockOutlined/>최고관리자 전용</span>}
    </div>
    {item.children && <p>상위 메뉴를 다시 게시하면 하위 메뉴는 각각 저장해 둔 상태로 돌아갑니다.</p>}
    {item.key==='group-material' && <p>상단 자재 마스터는 ‘상단 자재 관리’에서 별도로 설정합니다.</p>}
    {item.key==='user-management' && <p>관리자에게는 위임받은 경우에만 ‘가입 승인’으로 표시됩니다. 회원 관리 권한은 부여되지 않습니다.</p>}
    {item.unfinished && <p className="mp-alert">업무 화면이 완성되지 않아 준비중 또는 숨김만 선택할 수 있습니다.</p>}
    {!roles.length && <p>시스템 관리에 필요한 메뉴입니다. 일반 관리자와 담당자에게는 공개할 수 없습니다.</p>}
    {roles.map(role=>{
      const own = configuredState(rules,role,item.key);
      const effective = effectiveState(rules,role,item.key);
      const mask = item.parents.find(p=>configuredState(rules,role,p.key)===effective);
      const count = status => descendants.filter(child=>effectiveState(rules,role,child.key)===status).length;
      return <div key={role} className="mp-role">
        <div className="mp-title"><strong>{role}</strong><Status value={displayState(rules,role,item)}/></div>
        <div className="mp-choices" role="group" aria-label={role+' 공개 상태'}>
          {statuses.map(status=><button type="button" key={status} className={'mp-'+status}
            disabled={status==='published' && item.unfinished}
            aria-label={role+' '+stateNames[status]} aria-pressed={own===status}
            onClick={()=>setStatus(role,status)}>{stateNames[status]}</button>)}
        </div>
        {effective!==own && <p className="mp-warn">‘{mask?.label}’ 설정으로 현재 {stateNames[effective]} 상태입니다.</p>}
        {item.children && <small>게시 중 {count('published')} · 준비중 {count('preparing')} · 숨김 {count('hidden')}</small>}
      </div>;
    })}
    {roles.length>0 && <div className="mp-help">
      <p><strong>게시 중</strong> 조회 권한이 있는 회원이 이용할 수 있습니다.</p>
      <p><strong>준비중</strong> 메뉴는 보이고 업무 화면은 열리지 않습니다.</p>
      <p><strong>숨김</strong> 메뉴 검색과 즐겨찾기에서도 보이지 않습니다.</p>
    </div>}
    {['option-insulation-status','payment-contract-mapping','drawing-quantity'].includes(item.key) &&
      <div className="mp-test">
        <select aria-label="확인할 현장" value={project} onChange={e=>setSelection(e.target.value)}>
          <option value="">현장 선택</option>
          {projects.map(name=><option key={name}>{name}</option>)}
        </select>
        <Button variant="outlined" disabled={!project} onClick={()=>inspect(item.key,project)}>최고관리자 화면 확인</Button>
        <small>선택한 현장의 실제 업무 화면이 열립니다.</small>
      </div>}
  </div>;
}

function Preview({rules, dirty, select, site, projects}) {
  const [role,setRole] = useState('담당자');
  const [members,setMembers] = useState(null);
  const [memberId,setMemberId] = useState('');
  const [project,setProject] = useState('');
  useEffect(()=>{
    let active = true;
    async function load() {
      try {
        const {data,error} = await supabase.rpc('admin_menu_preview_v1');
        if (active) setMembers(!error && Array.isArray(data) ? data : false);
      } catch { if (active) setMembers(false); }
    }
    load();
    return ()=>{active=false;};
  },[]);
  const options = (members || []).filter(row=>row.role===role).map(row=>registeredPreviewMember(row,projects));
  const person = options.find(row=>row.id===memberId);
  const sites = person?.project_names || [];
  const active = [project,site,person?.home].find(name=>sites.includes(name)) || sites[0] || '';
  const preview = previewNavigation(rules, role, person, active);
  return <>
    <div className="mp-preview-controls">
      <div className="mp-choices" role="group" aria-label="미리보기 역할">
        {['최고관리자',...editRoles].map(r=><button key={r} type="button" aria-pressed={role===r}
          onClick={()=>{setRole(r);setMemberId('');setProject('');}}>{r}</button>)}
      </div>
      {role!=='최고관리자' && <div className="mp-selects">
        <select aria-label="미리보기 회원" value={memberId} onChange={e=>{setMemberId(e.target.value);setProject('');}}>
          <option value="">역할 기준</option>
          {options.map((row,i)=><option key={row.id} value={row.id}>
            {row.name || '성명 미등록'} · {row.position || row.home || (i+1)+'번'}
          </option>)}
        </select>
        {person && <select aria-label="미리보기 현장" disabled={!sites.length} value={active} onChange={e=>setProject(e.target.value)}>
          {!sites.length && <option value="">등록 현장 없음</option>}
          {sites.map(name=><option key={name}>{name}</option>)}
        </select>}
      </div>}
      {members === false && role!=='최고관리자' && <p className="mp-warn">회원별 권한을 불러오지 못했습니다.</p>}
      <p>{role==='최고관리자'?'최고관리자의 기존 메뉴입니다.':person?'선택한 회원과 현장의 조회 권한을 반영했습니다.':
        '개인 권한 적용 전입니다. 회원을 선택하면 해당 권한으로 표시됩니다.'}</p>
      {dirty && <small className="mp-warn">저장 전 변경을 포함한 미리보기입니다.</small>}
    </div>
    <div className="mp-scroll mp-preview-body">
      <div className="erp-nav mp-sample" key={role+memberId+active}>
        <MenuTree preview drawerOpen sections={preview.sections} userRole={role} onViewChange={select}/>
        {!preview.sections.length && <p className="mp-empty">표시할 업무 메뉴가 없습니다.</p>}
      </div>
      {preview.master && <div className="mp-area">상단 자재 관리 · 자재 마스터 관리<span>{preview.master}</span></div>}
    </div>
  </>;
}

function Diff({item}) {
  return <div className="mp-diff">
    <span>{menuByKey[item.key]?.path || item.key}</span>
    <div><strong>{item.role}</strong><Status value={item.before}/> → <Status value={item.after}/></div>
  </div>;
}

function HistoryPanel() {
  const [rows,setRows] = useState([]);
  const [more,setMore] = useState(false);
  const [before,setBefore] = useState(null);
  const [retry,setRetry] = useState(0);
  const [state,setState] = useState('loading');
  useEffect(()=>{
    let live=true;
    async function load() {
      try {
        const {data,error} = await supabase.rpc('admin_menu_history_v1',{p_before:before});
        if (!live) return;
        if (error || !Array.isArray(data)) throw Error();
        setRows(previous=>before ? [...previous,...data.slice(0,20)] : data.slice(0,20));
        setMore(data.length>20);
        setState('ready');
      } catch { if (live) setState('failed'); }
    }
    load();
    return ()=>{live=false;};
  },[before,retry]);
  return <div className="mp-scroll mp-history">
    {rows.map(row=><article key={row.revision}>
      <header><b>{row.actor_name}</b><time>{clock(row.saved_at)}</time></header>
      {row.changes.map(item=><Diff item={item} key={item.key+item.role}/>)}
      {row.reason && <p>{row.reason}</p>}
    </article>)}
    {state==='loading' && <p role="status">변경 이력 확인 중…</p>}
    {state==='failed' && <button className="mp-btn" onClick={()=>{setState('loading');setRetry(n=>n+1);}}>이력 다시 불러오기</button>}
    {state==='ready' && !rows.length && <div className="mp-empty"><History/>저장된 변경 이력이 없습니다.</div>}
    {state==='ready' && more && <button className="mp-btn" onClick={()=>{setState('loading');setBefore(rows.at(-1).revision);}}>이전 이력 더 보기</button>}
  </div>;
}

const tabs = [
  ['settings','공개 설정',Tune],
  ['preview','미리보기',VisibilityOutlined],
  ['history','변경 이력',History],
];

export default function MenuManagement({publication,activeProjectName,onInspect,projects=[]}) {
  const notify = useDashboardToast();
  const [tab,setTab] = useState('settings');
  const [selected,setSelected] = useState('group-construction');
  const [draft,setDraft] = useState(null);
  const [busy,setBusy] = useState(false);
  const [dialog,setDialog] = useState('');
  const [reason,setReason] = useState('');
  const [previewVersion,setPreviewVersion] = useState(0);
  const base = draft?.base || publication.current;
  const changes = draft?.changes || [];
  const dirty = changes.length > 0;
  const stale = base.revision !== publication.current.revision;
  const shown = applyEdits(base.rules,changes);
  const select = key => { setSelected(key); setTab('settings'); };
  const discard = () => { setDraft(null); setReason(''); setDialog(''); };
  const setStatus = (role,status) => {
    if (busy) return;
    const next = changes.filter(change=>change.key!==selected || change.role!==role);
    if (status!==configuredState(base.rules,role,selected)) next.push({key:selected,role,status});
    if (next.length) setDraft({base,changes:next});
    else discard();
  };
  const reload = async () => {
    setBusy(true);
    const ok = await publication.reload();
    if (ok) {
      discard();
      setPreviewVersion(v=>v+1);
      notify('메뉴 설정을 불러왔습니다.','success');
    } else {
      setDialog('');
      notify('메뉴 설정을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.','error');
    }
    setBusy(false);
  };
  const conflict = '다른 최고관리자가 설정을 변경했습니다. 변경 내용을 확인한 후 새로고침해 주세요.';
  const save = async () => {
    if (busy || !dirty) return false;
    if (stale) { notify(conflict,'warning'); setDialog(''); return false; }
    setBusy(true);
    try {
      await publication.save(base.revision,changes,reason);
      discard();
      notify('메뉴 공개 설정을 저장했습니다.','success');
      return true;
    } catch(error) {
      if (error.code==='PT409') await publication.reload();
      notify(error.code==='PT409' ? conflict : error.code==='42501' ? '최고관리자만 설정을 변경할 수 있습니다.' :
        '저장 결과를 확인할 수 없습니다. 새로고침 후 변경 이력을 확인해 주세요.','error');
      setDialog('');
      return false;
    } finally { setBusy(false); }
  };
  useDraftGuard({title:'메뉴 공개 설정', detail:'전체 현장에 적용되는 변경 '+changes.length+'건', dirty, busy, save});
  const confirm = dialog==='save';
  return <div className="mp-page">
    <header className="mp-top">
      <h1>메뉴 관리</h1><span>전체 현장 공통</span>
      <div>{base.savedAt ? '최근 변경  '+clock(base.savedAt) : '기본 설정'}</div>
      <button type="button" className="mp-btn" disabled={busy} onClick={()=>dirty ? setDialog('reload') : reload()}>
        <Refresh/>새로고침
      </button>
    </header>
    {(stale || publication.failed) && <div role="alert" className="mp-warning">
      {stale ? conflict : '최신 설정을 확인하지 못했습니다. 새로고침해 주세요.'}</div>}
    <section className="mp-panels">
      <MenuList rules={shown} changes={changes} selected={selected} select={select}/>
      <div className="mp-card">
        <div className="mp-tabs">
          {tabs.map(([key,label,Icon])=><button type="button" key={key} aria-pressed={key===tab}
            onClick={()=>setTab(key)}><Icon/>{label}</button>)}
        </div>
        {tab==='settings' && <Detail item={menuByKey[selected]} rules={shown} setStatus={setStatus}
          inspect={onInspect} site={activeProjectName} projects={projects}/>}
        {tab==='preview' && <Preview key={previewVersion} rules={shown} dirty={dirty} select={select} site={activeProjectName} projects={projects}/>}
        {tab==='history' && <HistoryPanel key={publication.current.revision+'-'+previewVersion}/>}
      </div>
    </section>
    <footer className="mp-footer">
      <span>{dirty ? '저장 전 변경 '+changes.length+'건' : '공개 설정을 변경해도 회원별 권한은 유지됩니다.'}</span>
      <Button variant="outlined" disabled={!dirty || busy} onClick={()=>setDialog('discard')}>변경 취소</Button>
      <Button variant="contained" disabled={!dirty || busy || stale} onClick={()=>setDialog('save')}>변경 저장</Button>
    </footer>
    <Dialog open={!!dialog} fullWidth maxWidth="sm" className="erp-dialog mp-dialog" aria-labelledby="mp-confirm"
      onClose={()=>{ if(!busy) setDialog(''); }}>
      <DialogTitle id="mp-confirm">{confirm ? '메뉴 공개 설정 저장' : dialog==='reload' ? '최신 설정 불러오기' : '변경 취소'}</DialogTitle>
      <DialogContent>
        <p>{confirm ? '전체 현장에 적용됩니다. 회원별 권한과 하위 메뉴의 개별 설정은 유지됩니다.' :
          '저장하지 않은 변경 '+changes.length+'건을 취소합니다.'}</p>
        {changes.map(change=><Diff key={change.role+change.key} item={{...change,after:change.status,
          before:configuredState(base.rules,change.role,change.key)}}/>)}
        {confirm && <label className="mp-reason">변경 사유 (선택)
          <input value={reason} maxLength={200} onChange={event=>setReason(event.target.value)} disabled={busy}
            placeholder="변경 이력에 남길 사유를 입력하세요"/></label>}
        {confirm && stale && <p className="mp-warn">{conflict}</p>}
      </DialogContent>
      <DialogActions>
        <Button variant="outlined" disabled={busy} onClick={()=>setDialog('')}>돌아가기</Button>
        <Button variant="contained" disabled={busy || (confirm && stale)}
          onClick={confirm ? save : dialog==='reload' ? reload : discard}>
          {confirm ? '전체 현장에 적용' : dialog==='reload' ? '새로고침' : '변경 취소'}
        </Button>
      </DialogActions>
    </Dialog>
  </div>;
}
