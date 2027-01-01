import {useEffect,useState} from 'react';
import {supabase} from '../supabaseClient';
import {callWeekly} from '../utils/safetyWeekly.js';
import { ListItemButton, ListItemIcon, ListItemText, Tooltip } from '@mui/material';
import { DashboardOutlined, FindInPageOutlined, FactCheckOutlined, AccountCircleOutlined, EventNoteOutlined, GradingOutlined } from '@mui/icons-material';
import { safetyPages, safetyOffice } from '../utils/safetyWorkspace.js';

const icons=[DashboardOutlined, FindInPageOutlined, FactCheckOutlined,EventNoteOutlined,GradingOutlined];

export default function SafetyNavigation({expanded, page, onChange, user, count}) {
  const [pending,setPending]=useState(0);
  useEffect(()=>{
    if(user.role!=='안전관리자')return;
    let seq=0,revision;
    const update=async()=>{
      const ticket=++seq;
      try{
        const result=await callWeekly(supabase,'summary');
        if(ticket!==seq)return;
        setPending(result.pending);
        if(revision!==undefined&&revision!==result.revision)window.dispatchEvent(new Event('safety-week-access'));
        revision=result.revision;
      }catch{if(ticket===seq)setPending(0)}
    };
    update();
    const timer=setInterval(update,30000);
    window.addEventListener('focus',update);
    window.addEventListener('safety-week-changed',update);
    return ()=>{seq++;clearInterval(timer);window.removeEventListener('focus',update);window.removeEventListener('safety-week-changed',update)};
  },[user.role,user.auth_user_id]);
  return <nav className="sf-rail" aria-label="안전 업무">
    {expanded && <strong>안전 업무</strong>}
    {safetyPages.map((title,i)=>{
      if(i>=3&&!safetyOffice(user.role))return null;
      const Icon=icons[i];
      return <Tooltip key={title} title={expanded?'':title} placement="right">
        <ListItemButton selected={page===i} className="erp-area-link" aria-label={title}
          aria-current={page===i?'page':undefined} onClick={()=>onChange(i)}>
          <ListItemIcon><Icon/></ListItemIcon>
          {expanded && <ListItemText primary={title}/>}
          {expanded&&i===3&&pending>0&&user.role==='안전관리자'&&<b className="sf-trial" title="팀장 결재 대기">{pending}</b>}
          {expanded&&i===4&&<small className="sf-trial">시안</small>}
        </ListItemButton>
      </Tooltip>
    })}
    {expanded && <div className="sf-person"><AccountCircleOutlined/>
      <div><b>{user.manager_name}</b><small>{user.role==='담당자'?'공사담당자':user.role} · {count}개 현장</small></div>
    </div>}
  </nav>;
}
