const ink='#586b79';
const grid='#a2acb4';
const paper='#f6f8fb';
const blue='#356da6';
const lightBlue='#8eb8dc';
const gold='#e7af59';
const teal='#559984';
const red='#c66c58';

function TableGrid(){
  return <>
    <rect x="2.5" y="3.5" width="19" height="17" rx=".7" fill={paper} stroke={ink}/>
    <path d="M3 4h18v4H3z" fill={blue}/>
    <path d="M3 12h18m-18 4h18M8.5 8v12m7-12v12" stroke={grid}/>
  </>;
}

function ChartAxes(){
  return <>
    <path d="M3.5 4v16.5H22" stroke={ink}/>
    <path d="M4 8.5h17m-17 5.5h17" stroke={grid} strokeDasharray="2 2"/>
  </>;
}

function ChartBars(){
  return <>
    <path d="M6 18v-7h3v7z" fill={lightBlue}/>
    <path d="M11 18V6h3v12z" fill={blue}/>
    <path d="M16 18V9h3v9z" fill={gold}/>
  </>;
}

function SparklineFrame(){
  return <rect x="2.5" y="5.5" width="19" height="13" rx=".7" fill={paper} stroke={grid}/>;
}

const icons={
  table:<TableGrid/>,
  pivot:<>
    <TableGrid/>
    <path d="M10 14h5l4-4m-2.5.5h3v3M19 16h-4l-4 4m2.5-.5h-3v-3" stroke={paper} strokeWidth="4"/>
    <path d="M10 14h5l4-4m-2.5.5h3v3M19 16h-4l-4 4m2.5-.5h-3v-3" stroke={blue} strokeWidth="1.6"/>
  </>,
  image:<>
    <rect x="2.5" y="3" width="19" height="17.5" rx="1" fill={paper} stroke={ink}/>
    <path d="m3 17 5-6 6 7 3-3 4 4v1H3z" fill={blue}/>
    <path d="m10 15 3.5-4.5 7.5 8.5h-3l-2-2-2 2z" fill={lightBlue}/>
    <circle cx="17.2" cy="7.5" r="2" fill={gold}/>
  </>,
  shape:<>
    <circle cx="15.5" cy="8" r="5.5" fill={paper} stroke={blue}/>
    <rect x="2.5" y="6" width="10.5" height="10.5" fill="#e7eff7" stroke={ink}/>
    <path d="m15.5 10.5 6 5.5-6 5.5L10 16z" fill={lightBlue} stroke={blue}/>
  </>,
  diagram:<>
    <path d="M12 8v5m-7 3v-3h14v3" stroke={ink}/>
    <rect x="8" y="3" width="8" height="6" rx="1" fill={teal}/>
    <rect x="2" y="15.5" width="7" height="5" rx="1" fill={lightBlue} stroke={blue}/>
    <rect x="15" y="15.5" width="7" height="5" rx="1" fill={paper} stroke={ink}/>
  </>,
  recommend:<>
    <ChartAxes/><ChartBars/>
    <circle cx="17.5" cy="9.5" r="5.5" fill={paper} stroke={blue}/>
    <path d="M16 8c0-2 3.3-2 3.3 0 0 1.4-1.8 1.4-1.8 2.5" stroke={blue} strokeWidth="1.4"/>
    <circle cx="17.5" cy="12.7" r=".75" fill={blue}/>
  </>,
  bar:<><ChartAxes/><ChartBars/></>,
  line:<>
    <ChartAxes/>
    <path d="m5 17 5-7 5 4 6-7" stroke={blue} strokeWidth="1.7"/>
    <circle cx="10" cy="10" r="1.5" fill={blue}/>
    <circle cx="15" cy="14" r="1.5" fill={gold}/>
    <circle cx="21" cy="7" r="1.5" fill={blue}/>
  </>,
  pie:<>
    <path d="M11 3a9 9 0 1 0 9 9h-9z" fill={blue}/>
    <path d="M13 2.5v7.5h7.5A7.5 7.5 0 0 0 13 2.5z" fill={gold}/>
    <path d="M11 12h9a9 9 0 0 1-4 7.5z" fill={lightBlue}/>
  </>,
  pivotChart:<>
    <rect x="2.5" y="3.5" width="19" height="17" rx=".7" fill={paper} stroke={ink}/>
    <path d="M3 4h18v3.5H3z" fill={blue}/>
    <path d="M6 17v-5h2.5v5zM10.5 17V9.5H13V17z" fill={lightBlue}/>
    <path d="M15 16.5h4v-4m-1.6 1.4L19 12l1.6 1.9" stroke={blue} strokeWidth="1.5"/>
  </>,
  sparkLine:<>
    <SparklineFrame/>
    <path d="m5 15 4-6 4 4 6-5" stroke={blue} strokeWidth="1.55"/>
  </>,
  sparkColumn:<>
    <SparklineFrame/>
    <path d="M5 16h14" stroke={grid}/>
    <path d="M6 15.5v-3m4 3V8.5m4 7v-5m4 5v-6" stroke={blue} strokeWidth="2.3"/>
  </>,
  sparkWin:<>
    <SparklineFrame/>
    <path d="M5 12h14" stroke={grid}/>
    <path d="M6 10.5V8m8 2.5V8m4 2.5V8" stroke={blue} strokeWidth="2.4"/>
    <path d="M10 13.5V16" stroke={red} strokeWidth="2.4"/>
  </>,
  link:<>
    <circle cx="10" cy="10" r="7" stroke={ink}/>
    <path d="M3 10h14m-7-7v14M10 3a9.8 9.8 0 0 0 0 14m0-14a9.8 9.8 0 0 1 0 14" stroke={grid}/>
    <path d="m15.5 14.5 2-2a2.7 2.7 0 0 1 3.8 3.8l-2 2m-2.2 1.5-1.5 1.4a2.7 2.7 0 0 1-3.8-3.8l1.5-1.4m1.3 3.1 4.3-4.3" stroke={paper} strokeWidth="4"/>
    <path d="m15.5 14.5 2-2a2.7 2.7 0 0 1 3.8 3.8l-2 2m-2.2 1.5-1.5 1.4a2.7 2.7 0 0 1-3.8-3.8l1.5-1.4m1.3 3.1 4.3-4.3" stroke={blue} strokeWidth="1.65"/>
  </>,
  text:<>
    <rect x="2.5" y="4" width="19" height="15.5" fill={paper} stroke={ink}/>
    <path d="m5.5 13 2.5-6 2.5 6m-4.1-2h3.2" stroke={blue} strokeWidth="1.25"/>
    <path d="M13 8h5m-5 3h5M13 14h5m-12 2.5h12" stroke={grid}/>
  </>,
  wordArt:<>
    <path d="m4.5 18.5 7.2-13 3 13m-7-4.3h6" stroke={blue} strokeWidth="2.1"/>
    <path d="M8.5 5.8 4.5 8m14 1.7 2-3m-2.2 11.5 3 1.5" stroke={lightBlue} strokeWidth="1.6"/>
  </>,
  formula:<>
    <path d="M3.8 7c1-1.7 3.3-2 5.1-2H20M9.6 6.7l-2 8.5c-.5 2.1-1.2 3.6-2.8 3.6M15.9 6.7l-1.2 7.4c-.5 2.8.2 4.7 2.3 4.7 1 0 2-.4 2.7-1.1"
      stroke={blue} strokeWidth="2.35"/>
  </>,
  symbol:<path d="M4.2 18.7h4.6V17a6.9 6.9 0 1 1 6.4 0v1.7h4.6" stroke={blue} strokeWidth="2.2"/>,
  note:<>
    <path d="M3 4h18v13H10l-4 4v-4H3z" fill="#fff3d5" stroke={ink}/>
    <path d="M6.5 8.5h11m-11 3.5h7" stroke={blue}/>
    <path d="M4 4.5h16v2H4z" fill={gold}/>
  </>,
  view:<>
    <rect x="3" y="3.5" width="18" height="17" rx="1" fill={paper} stroke={ink}/>
    <path d="M3.5 4h17v3.5h-17z" fill={blue}/>
    <path d="M6.5 11h6v6h-6z" fill={lightBlue}/>
    <path d="M15 11h3m-3 3h3m-3 3h3" stroke={ink}/>
  </>,
};

export default function WorkbookInsertIcon({kind}) {
  return <svg className="lw-insert-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"
    fill="none" strokeLinecap="round" strokeLinejoin="round">
    {icons[kind]}
  </svg>;
}
