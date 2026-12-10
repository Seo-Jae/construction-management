const blue='#386e9e',ink='#536b7c',pale='#e3eef8',gold='#e2ad55',green='#55947e';
const paper=<path d="M5 2.5h10l4 4.5v14.5H5z M15 3v4.5h3.5" fill="#fff" stroke={ink}/>;
const icons={
  theme:<>{paper}<path d="M7 10h10v8H7z" fill={pale}/><path d="m8.5 16 2-4 2 4m3 0v-4" stroke={blue}/>
    <path d="M7 20h3m2 0h2m1 0h2" stroke={gold}/></>,
  font:<><rect x="3" y="4" width="18" height="16" rx="1" fill={pale} stroke={ink}/>
    <path d="m6 16 4-8 4 8m-6.5-2.5h5m3.5 2.5v-4m0 2 2-2" stroke={blue} strokeWidth="1.4"/></>,
  margins:<>{paper}<path d="M8 7.5h8M8 17h8M8 7.5V17m8-9.5V17" stroke={blue} strokeDasharray="2 1.4"/></>,
  orientation:<><rect x="2.5" y="8.5" width="14" height="11" fill={pale} stroke={ink}/>
    <path d="M10 3h8l3 3v15h-11z" fill="white" stroke={ink}/><path d="M12 7h5m-2-2 2 2-2 2" stroke={blue} strokeWidth="1.25"/></>,
  paper:<>{paper}<path d="M2.5 4v16m-1.5-2h3m-3-12h3M6 23h12m-11-1.5v3m10-3v3" stroke={blue}/></>,
  area:<><rect x="3.5" y="4" width="17" height="16" fill={pale} stroke={ink}/>
    <path d="M4 9h16m-16 5h16M9 5v14m6-14v14" stroke="#aab9c5"/><path d="M8.5 8.5h7v7h-7z" fill={pale} stroke={blue} strokeWidth="1.5"/></>,
  breaks:<>{paper}<path d="M3 11.5h18" stroke={blue} strokeWidth="1.4" strokeDasharray="2.4 1.5"/>
    <path d="m2 9 2 2.5L2 14" stroke={blue}/></>,
  titles:<><rect x="3.5" y="4" width="17" height="16" fill="#fff" stroke={ink}/>
    <path d="M4 4.5h16v4H4z" fill={gold}/><path d="M4 13h16m-16 3.5h16M9 9v10m6-10v10" stroke={ink}/></>,
  width:<>{paper}<path d="M4 13h16m-13-3-3 3 3 3m10-6 3 3-3 3" stroke={blue} strokeWidth="1.3"/></>,
  height:<>{paper}<path d="M12 5v14M9 8l3-3 3 3m-6 8 3 3 3-3" stroke={blue} strokeWidth="1.3"/></>,
  scale:<>{paper}<path d="M8 17l8-8m-7 1a1 1 0 1 0 2 0 1 1 0 1 0-2 0m4 6a1 1 0 1 0 2 0 1 1 0 1 0-2 0" stroke={blue}/></>,
  print:<><path d="M7 3h10v7H7zM7 15.5h10V22H7z" fill="white" stroke={ink}/>
    <path d="M4 9h16v9h-3v-4H7v4H4z" fill={pale} stroke={ink}/>
    <path d="M16 11.5h1.5" stroke={green}/></>,
  row:<><path d="M5 5h15v14H5zM5 12h15" fill={pale} stroke={ink}/>
    <path d="M3 6v12m-1.5-10L3 6l1.5 2m-3 8L3 18l1.5-2" stroke={blue}/></>,
  column:<><path d="M4 6h16v14H4zM12 6v14" fill={pale} stroke={ink}/>
    <path d="M5 3.5h14m-11-2-3 2 3 2m8-4 3 2-3 2" stroke={blue}/></>,
};
export default function WorkbookPageIcon({kind}){
  return <svg className="lw-page-icon" viewBox="0 0 24 24" fill="none" strokeLinecap="round" strokeLinejoin="round"
    aria-hidden="true" focusable="false">{icons[kind]}</svg>;
}
