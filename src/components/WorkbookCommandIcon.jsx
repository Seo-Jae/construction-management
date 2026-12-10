const blue='#3977a8',dark='#566a79',pale='#e4eef7',gold='#dfad56',teal='#569984',red='#c76c5d';
const sheet=<><rect x="3.5" y="4" width="17" height="16" fill="#fff" stroke={dark}/><path d="M4 9h16m-16 5h16M9.5 5v14m5-14v14" stroke="#a7b5c0"/></>;
const bubble=<path d="M3 4.5h18v12H10l-5 4v-4H3z" fill={pale} stroke={dark}/>;
const magnifier=<><circle cx="10" cy="10" r="5.5" fill={pale} stroke={blue} strokeWidth="1.6"/><path d="m14 14 6 6" stroke={blue} strokeWidth="2.3"/></>;
const icons={
  formula:<path d="M3 20c4 2 4.8-7.5 5.7-12.5.5-2.6 1.6-4.8 4.4-4M4 10h8.5m1.3 3 5.5 6m.5-6-6 6" stroke={blue} strokeWidth="1.75"/>,
  sum:<path d="M20 4H5l7.2 8L5 20h15" stroke={blue} strokeWidth="2.8"/>,
  math:<><rect x="4" y="3" width="16" height="18" rx="1.5" fill={teal}/><path d="M8 8h8m-4-3v6m-4 4h8m-8 3h8" stroke="#fff" strokeWidth="1.4"/></>,
  stats:<><path d="M3 3v17h18" stroke={dark}/><path d="M7 18v-6m5 6V6m5 12V9" stroke={blue} strokeWidth="3"/><path d="m6 9 7-4 6 2" stroke={gold} strokeWidth="1.5"/></>,
  logic:<><rect x="4" y="3" width="16" height="18" rx="2" fill="#7863a3"/><path d="M9 8c0-3 6-3 6 0 0 2-3 2-3 5m0 3v1" stroke="#fff" strokeWidth="1.7"/></>,
  audit:<>{sheet}<path d="m15 16 2.5 2.5L22 14" stroke={teal} strokeWidth="2.2"/></>,
  links:<><path d="M4 5h6v5H4zm10 9h6v5h-6z" fill={pale} stroke={blue}/><path d="M10 7h6v5m-2-2 2 2 2-2" stroke={dark} strokeWidth="1.25"/></>,
  recalc:<><path d="M5 10a7 7 0 1 1 2 8m-4-10 2 3 3-2" stroke={teal} strokeWidth="1.65"/><path d="M10 10h6l-3 3 3 3h-6" stroke={blue}/></>,
  search:magnifier,
  asc:<><path d="M7 19V5m-3 3 3-3 3 3" stroke={blue} strokeWidth="1.55"/><path d="M13 6h4m-4 5h6m-6 5h8" stroke={dark} strokeWidth="1.6"/></>,
  desc:<><path d="M7 5v14m-3-3 3 3 3-3" stroke={blue} strokeWidth="1.55"/><path d="M13 6h8m-8 5h6m-6 5h4" stroke={dark} strokeWidth="1.6"/></>,
  filter:<><path d="M3.5 4.5h17L14 12v5.5l-4 2V12z" fill={pale} stroke={blue} strokeWidth="1.3"/><path d="M6 7.3h12" stroke={blue}/></>,
  reset:<><path d="M4 9h7m-7 4h6m-6 4h5" stroke={dark} strokeWidth="1.3"/><path d="M13 8a5 5 0 1 1-.2 8m-.5-10.5v4h4" stroke={blue} strokeWidth="1.45"/></>,
  group:<>{sheet}<path d="M7 2h10m-10 0v2m10-2v2" stroke={blue}/><path d="M17 13h6v6h-6z" fill={pale} stroke={blue}/><path d="M18 16h4m-2-2v4" stroke={blue}/></>,
  ungroup:<>{sheet}<path d="M7 2h10m-10 0v2m10-2v2" stroke={blue}/><path d="M17 13h6v6h-6z" fill={pale} stroke={blue}/><path d="M18 16h4" stroke={blue}/></>,
  note:<>{bubble}<path d="M8 10h8m-8 3h6" stroke={blue}/><path d="M16 4h6m-3-3v6" stroke={teal} strokeWidth="1.6"/></>,
  eraseNote:<>{bubble}<path d="m14 7 6 6m0-6-6 6" stroke={red} strokeWidth="1.7"/></>,
  previous:<>{bubble}<path d="M17 11H8m4-4-4 4 4 4" stroke={blue} strokeWidth="1.7"/></>,
  next:<>{bubble}<path d="M7 11h9m-4-4 4 4-4 4" stroke={blue} strokeWidth="1.7"/></>,
  notes:<>{bubble}<path d="M7 8h10m-10 3h10m-10 3h7" stroke={blue}/></>,
  normal:sheet,
  page:<>{sheet}<path d="M3.5 4h17v3h-17z" fill={gold}/><path d="M6 7v12m12-12v12" stroke={blue} strokeDasharray="1.5 1.5"/></>,
  breaks:<>{sheet}<path d="M3 12h18" stroke={blue} strokeWidth="1.6" strokeDasharray="2.5 1"/></>,
  zoom:magnifier,
  fit:<>{sheet}<path d="M6 12h12m-9-3-3 3 3 3m6-6 3 3-3 3" stroke={blue} strokeWidth="1.4"/></>,
  freeze:<>{sheet}<path d="M3.5 4h17v4h-17zM4 8h4v12H4z" fill={blue}/></>,
};
export default function WorkbookCommandIcon({kind}){
  return <svg className="lw-command-icon" viewBox="0 0 24 24" fill="none" strokeLinecap="round" strokeLinejoin="round"
    aria-hidden="true" focusable="false">{icons[kind]}</svg>;
}
