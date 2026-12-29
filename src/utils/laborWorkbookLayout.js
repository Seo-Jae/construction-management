// Screen geometry follows the supplied XLSM; bindings keep the saved document schema.
export const excelColumn = index => { let s=''; for(let n=index+1;n>0;n=Math.floor((n-1)/26))s=String.fromCharCode(65+(n-1)%26)+s;return s; };
export const CLASSIFICATION_COLUMN_COUNT=6;
export function worksheetColumnGroup(id){
  if(id==='claim')return {start:4,end:10,collapsed:true};
  if(id==='ledger')return {start:0,end:CLASSIFICATION_COLUMN_COUNT,collapsed:false};
  return null;
}
export const CLAIM_FIRST_ROW=6;
// Two title lines, ten merged summary/section rows and the worker field names.
export const DAILY_FIRST_ROW=14;
export const PAYROLL_ASSIGNMENT_COLUMN={key:'laborAssignment',label:'노무 원가 지정',width:148,readonly:true};
export const PAYROLL_LAYOUT_VERSION=4;
export const PAYROLL_DEDUCTION_COLUMN_INDEX=41;
export const SPLIT_LAYOUT_VERSION=1;
export const SPLIT_OTHER_DEDUCTION_COLUMN_INDEX=12;
export const PROCESS_REPORT_LAYOUT_VERSION=3;
export const LEDGER_LAYOUT_VERSION=1;
export const LEDGER_PROGRESS_COLUMN_INDEX=20;
// Residuals below half the worksheet's fourth decimal display as zero.
export const LEDGER_BALANCE_ZERO_LIMIT=0.00005;
export const isZeroLedgerBalance=value=>typeof value==='number'&&Math.abs(value)<LEDGER_BALANCE_ZERO_LIMIT;
export const LEDGER_ZERO_BALANCE_STYLE={fill:'#e5e7eb',color:'#64748b'};
export const LEDGER_CURRENT_FILL='#fff0f0';
// Ignore floating-point noise at 100% without rounding a real overrun away.
export const LEDGER_PROGRESS_EPSILON=1e-10;
export const LEDGER_PROGRESS_OVERRUN_COLOR='#c62828';
export const isLedgerBalanceColumn=key=>key==='remaining'||key==='remainingAmount';
export const PAYROLL_FIRST_ROW=5;
export function worksheetExtraGeometry(layout,rows){
  const lines=layout.pair?2:1;
  const firstRow=layout.firstRow;
  return {
    firstRow,lastRow:firstRow+rows.length*lines-1,columnCount:layout.allPhysicalColumns.length,
    ...(layout.freeColumns && { freeColumns:true }),
    rowKey(row){
      if(layout.freeColumns)return 'daily:'+row;
      const offset=row-firstRow,item=rows[Math.floor(offset/lines)];
      return !item?null:item._footer?'footer':String(item.id)+':'+offset%lines;
    },
  };
}
export function worksheetCellAddress(layout,column,row,key=column.keys[0]){
  const part=layout.pair?Math.max(0,column.keys.indexOf(key)):0;
  return excelColumn(column.index)+(layout.firstRow+row*(layout.pair?2:1)+part);
}
export function filterWorksheetHeaders(headers,shownColumns){
  const occupied=[];
  return headers.map((row,rowIndex)=>{
    let start=0;
    return row.flatMap(header=>{
      while((occupied[start]??0)>rowIndex)start++;
      const end=start+header.span;
      let span=0;
      for(let column=start;column<end;column++){
        if(shownColumns.has(column))span++;
        occupied[column]=rowIndex+header.rows;
      }
      start=end;
      return span?[{...header,span}]:[];
    });
  });
}
export function positionWorksheetHeaders(headers,firstRow,columns){
  const occupied=[];
  return headers.map((cells,index)=>{
    let start=0;
    return cells.map(cell=>{
      while((occupied[start]??0)>index)start++;
      const end=start+cell.span,row=firstRow+index;
      for(let col=start;col<end;col++)occupied[col]=index+cell.rows;
      const position={...cell,row,lastRow:row+cell.rows-1,column:columns[start],lastColumn:columns[end-1]};
      start=end;
      return position;
    });
  });
}
export function dayTone(month,day) {
  const [year,m]=month.split('-').map(Number);
  if(day>new Date(year,m,0).getDate())return 'day-unavailable';
  const weekday=new Date(year,m-1,day).getDay();
  return weekday===0?'day-sunday':weekday===6?'day-saturday':'';
}
export function workbookLayout(id, columns, month, collapsed=worksheetColumnGroup(id)?.collapsed, documentRows=[]) {
  const byKey=new Map(columns.map(c=>[c.key,c]));
  const physical=(keys,width)=>({keys:Array.isArray(keys)?keys:[keys],width});
  const h=(label,span=1,rows=1,tone='')=>({label,span,rows,tone});
  let physicalColumns=columns.map(c=>physical(c.key,c.width||110)),headers=null,firstRow=4,title='',rowHeight=28,pair=false;
  if(id==='claim'){
    title='기 성 내 역 서'; firstRow=CLAIM_FIRST_ROW; rowHeight=26;
    headers=[
      [h('품명',1,3),h('규격',1,3),h('단위',1,3),
        h('계약내역',9),h('전회 누계',2,2),h('금회기성',2,2,'yellow lw-current-heading'),
        h('누계기성',2,2),h('잔여기성',2,2),h('진행률',1,3),h('공정 연결',1,3)],
      [h('수량',1,2),h('재료비',2),h('노무비',2),h('경비',2),h('합계',2)],
      [h('단가'),h('금액'),h('단가'),h('금액'),h('단가'),h('금액'),h('단가'),h('금액'),
        h('수량'),h('금액'),h('수량',1,1,'yellow lw-current-current'),
        h('금액',1,1,'yellow lw-current-currentAmount'),h('수량'),h('금액'),h('수량'),h('금액')]];
  }else if(id==='daily'){
    title='출 력 일 보';rowHeight=32;firstRow=DAILY_FIRST_ROW;
    headers=Array.from({length:firstRow-4},(_,i)=>[{...h('',columns.length),...documentRows[i]}]);
    const last=headers.at(-1);
    last[0].span=columns.length-1;
    last.push(h('비고',1,2,'daily-remark'));
    headers.push(columns.slice(0,-1).map(column=>h(column.label)));
  }else if(id==='quantity'){
    title='세 대 물 량 D B';rowHeight=26;
  }else if(id==='ledger'){
    title='노 임 내 역 서';
    physicalColumns=columns.map((c,i)=>physical(c.key,i<6?76:i===6?205:i===7?451:i===8?48:c.key.toLowerCase().includes('amount')||c.key==='budget'?120:94));
    headers=[[h('①공사구분'),h('②공종구성'),h('③공종구분'),h('④복합공종',3),h('품명',1,2),h('규격',1,2),h('단위',1,2),h('계약내역',3,1,'blue'),h('전회기성',2),h('금회기성',2,1,'yellow lw-current-heading'),h('누계기성',2,1,'green'),h('잔여기성',2),h('진행률',1,2)],
      [h('담당 작성'),h('담당 작성'),h('당사 기준표'),h('A'),h('B'),h('C'),h('수량'),h('단가'),h('금액'),h('수량'),h('금액'),h('수량',1,1,'yellow lw-current-current'),h('금액',1,1,'yellow lw-current-currentAmount'),h('수량',1,1,'green'),h('금액',1,1,'green'),h('수량'),h('금액')]];
  }else if(id==='payroll'){
    title='일용노무비지급명세서';pair=true;rowHeight=32;firstRow=PAYROLL_FIRST_ROW;
    physicalColumns=[physical(PAYROLL_ASSIGNMENT_COLUMN.key,PAYROLL_ASSIGNMENT_COLUMN.width),physical('process',90),physical(['workerId','english'],140),physical(['nationality','visa'],80),physical(['residentId','phone'],145),physical('bank',95),physical(['holder','holderEnglish'],135),physical('account',160),...Array.from({length:31},(_,i)=>physical('day'+i,38)),physical('workDays',65),physical('rate',100),physical('settlementAdjustment',108),physical('gross',125),physical(['income','resident'],105),physical(['pension','health'],105),physical(['care','employment'],105),physical(['meal','construction'],100),physical('deduction',120),physical('net',125)];
    headers=[[h(PAYROLL_ASSIGNMENT_COLUMN.label,1,2),h('직 종',1,2),h('성 명',1,2),h('내/외국인',1,2),h('주민등록번호'),h('인적사항',3),h(month.replace('-','년 ')+'월',31),h('합 계',1,2),h('노무비',3),h('소득세'),h('국민연금'),h('장기요양보험료'),h('식대공제'),h('공제액',1,2),h('수령액',1,2)],
      [h('연락처'),h('은행명'),h('예금주'),h('계좌번호'),...Array.from({length:31},(_,i)=>h(String(i+1),1,1,['lw-payroll-day',dayTone(month,i+1)].filter(Boolean).join(' '))),h('단 가'),h('공제 내역'),h('총 액'),h('주민세'),h('건강보험료'),h('고용보험료'),h('시공공제')]];
  }else if(['split','expenses','adjustments'].includes(id)){
    title=`( ${month.replace('-','. ')} )월 노임분할표`;firstRow=8;rowHeight=26;
    const split=id==='split';
    const keys=[split?'process':'category','name','phone','english','residentId','bank','holder','account','amount','lodging','meal','construction',...(split?['otherDeduction']:[]),'payout','note'];
    physicalColumns=keys.map((k,i)=>physical(k,[split?180:100,100,135,130,155,95,115,175,120,100,100,100,...(split?[100]:[]),125,165][i]));
    headers=[[h('공종',1,2),h('이름',1,2),h('연락처',1,2),h('영문',1,2),h('송금자료',4),h('금액',1,2),h('공제내역',split?4:3),h('지급금액',1,2),h('비고',1,2)],[h('주민번호'),h('은행명'),h('예금주'),h('계좌번호'),h('(숙박)공제'),h('(식대)공제'),h('(시공)공제'),...(split?[h('(기타)공제')]:[])]];
  }else if(id==='process'){
    title='공종별 노무비 집계표';firstRow=8;rowHeight=26;
    physicalColumns=columns.map(c=>physical(c.key,c.width));
    headers=[[h('공종코드',1,2),h('공종명',1,2),h('노무비 현황',3),h('예산 대비 현황',5),h('내역서 기준 집행액',1,2),h('시공팀 지급작성액',1,2),h('집행·지급 차액',1,2)],
      [h('계약금액'),h('실행예산'),h('누계 집행액'),h('계약·실행 차액'),h('실행잔액'),h('집행률'),h('집행상태'),h('계약 대비 집행 차액')]];
  }else if(id==='cost'){
    title='매 입 · 매 출 투 입 현 황';firstRow=5;rowHeight=26;
    const months=columns.filter(c=>/^\d{4}-\d{2}$/.test(c.key));
    const years=[];for(const c of months){const year=c.key.slice(0,4);if(years.at(-1)?.label===year+'년')years.at(-1).span++;else years.push(h(year+'년'));}
    headers=[[h('구분',1,2),h('항목',1,2),h('최초계약',1,2),h('변경계약',1,2),...years,h('누계',1,2),h('잔여기성\n(변경계약 기준)',1,2)],[...months.map(c=>h(Number(c.key.slice(5))+'월',1,1,c.key===month?'lw-cost-current-heading':''))]];
  }
  if(!headers)headers=[physicalColumns.map(p=>h(byKey.get(p.keys[0])?.label||''))];
  const allPhysicalColumns=physicalColumns.map((p,index)=>({...p,index,
    columns:p.keys.map(key=>byKey.get(key)||{key,label:key,readonly:true}),
  }));
  const group=worksheetColumnGroup(id);
  // Keep the original addresses for formulas saved before the payroll columns were hidden.
  const end=id==='payroll'?allPhysicalColumns.findIndex(column=>column.keys[0]==='gross')+1:undefined;
  physicalColumns=allPhysicalColumns.slice(0,end);
  if(group&&collapsed){
    physicalColumns=physicalColumns.filter(c=>c.index<group.start||c.index>=group.end);
    headers=filterWorksheetHeaders(headers,new Set(physicalColumns.map(c=>c.index)));
  }
  return {physicalColumns,allPhysicalColumns,headers,firstRow,title,rowHeight,pair,...(id==='daily'&&{freeColumns:true})};
}
