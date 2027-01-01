import {createRoot} from 'react-dom/client';
import {ThemeProvider,CssBaseline} from '@mui/material';
import {appTheme} from '../../src/theme.js';
import Dashboard from '../../src/Dashboard.jsx';
import SignupWizard from '../../src/components/SignupWizard.jsx';
import {account,projects} from './mock.js';
import '../../src/steelBlue.css';
import '../../src/workspace.css';
import '../../src/index.css';

const root=createRoot(document.getElementById('root'));
window.demo=(mode,scale)=>{
  const profile=account(mode);
  localStorage.setItem('constructionManagementDashboard:uiScale:'+profile.auth_user_id,String(scale));
  root.render(<ThemeProvider theme={appTheme}><CssBaseline/>
    {mode==='signup'?<SignupWizard projects={projects} onBack={()=>{}}/>:
      <Dashboard key={mode+scale} user={{id:profile.auth_user_id}} userProfile={profile} onLogout={()=>{}}/>}
  </ThemeProvider>);
};
