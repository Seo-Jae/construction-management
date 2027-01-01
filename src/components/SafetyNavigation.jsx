import { ListItemButton, ListItemIcon, ListItemText, Tooltip } from '@mui/material';
import { DashboardOutlined, FindInPageOutlined, FactCheckOutlined, AccountCircleOutlined } from '@mui/icons-material';
import { safetyPages } from '../utils/safetyWorkspace.js';

const icons=[DashboardOutlined, FindInPageOutlined, FactCheckOutlined];

export default function SafetyNavigation({expanded, page, onChange, user, count}) {
  return <nav className="sf-rail" aria-label="안전 업무">
    {expanded && <strong>안전 업무</strong>}
    {safetyPages.map((title,i)=>{
      const Icon=icons[i];
      return <Tooltip key={title} title={expanded?'':title} placement="right">
        <ListItemButton selected={page===i} className="erp-area-link" aria-label={title}
          aria-current={page===i?'page':undefined} onClick={()=>onChange(i)}>
          <ListItemIcon><Icon/></ListItemIcon>
          {expanded && <ListItemText primary={title}/>}
        </ListItemButton>
      </Tooltip>
    })}
    {expanded && <div className="sf-person"><AccountCircleOutlined/>
      <div><b>{user.manager_name}</b><small>{user.role==='최고관리자'?'최고관리자':count>1?'안전관리자':'현장 안전담당자'} · {count}개 현장</small></div>
    </div>}
  </nav>;
}
