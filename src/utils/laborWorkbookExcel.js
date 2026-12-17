import {formulaEntries,sheetCells,canonicalCell,rawCell,upgradeWorkbookWorksheetLayouts,workbookFormulaReferences} from './laborWorkbookCells.js';
import {translateExpression,splitReference} from './workbookExpression.js';
import {extraAddress,extraInputValue,extraKey,worksheetExtraEntries} from './workbookExtras.js';
import {parseInsertAddress} from './laborWorkbookInsert.js';
import {dayTone,workbookLayout,LEDGER_BALANCE_ZERO_LIMIT,LEDGER_ZERO_BALANCE_STYLE,LEDGER_PROGRESS_EPSILON,
  LEDGER_PROGRESS_OVERRUN_COLOR} from './laborWorkbookLayout.js';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { workbookView,LABOR_WORKBOOK_TABS,WORKER_COLUMNS,PAYROLL_PERSON_COLUMNS } from './laborWorkbookViews.js';
import { PROCESS_STANDARDS } from '../config/laborStatementStandards.js';
import { uid,monthDays,n,sum,payrollSummary,laborDeductionCover,LABOR_COVER_AMOUNTS,COST_POSTED,visibleCostMonths,expenseCategory,monthCloseAmounts,processExecutionEntries,laborCostAttribution,ledgerRows,OUTSIDE_EXPENSE_PROCESS,workbookSignatureLabel } from './laborWorkbook.js';
import {additionalCellStyle,BORDER_SIDES,customMaskFormat} from './workbookCellFormat.js';
import {WORKER_STATEMENT_COLUMNS,workerStatementOffset} from './laborWorkerExcelImport.js';
import {QUANTITY_SHEET_NAME} from './laborWorkbookQuantities.js';

const letter=value=>{let s='';for(let x=value;x>0;x=Math.floor((x-1)/26))s=String.fromCharCode(65+(x-1)%26)+s;return s;};
const ORIGINAL_PAYROLL_JOB_HEADER='원본 직종';
function sheetFor(workbook,name,columns,rows,title){
  const sheet=workbook.addWorksheet(name,{views:[{state:'frozen',ySplit:4}]});
  sheet.columns=columns.map(c=>({key:c.key,width:Math.max(9,(c.width||120)/7)}));
  sheet.mergeCells(1,1,1,columns.length);sheet.getCell(1,1).value=title||name;sheet.getRow(1).height=26;sheet.getCell(1,1).font={name:'맑은 고딕',size:14,bold:true};
  sheet.getRow(4).values=columns.map(c=>c.label);sheet.getRow(4).height=30;
  rows.forEach((row,i)=>{const r=sheet.getRow(i+5);r.height=22;columns.forEach((c,j)=>{const cell=r.getCell(j+1);cell.value=row[c.key]??null;cell.numFmt=c.numeric?(c.percent?'0.00%':'#,##0.####'):'@';cell.font={name:'맑은 고딕',size:10,color:{argb:c.readonly?'FF475569':'FF172033'}};cell.alignment={vertical:'middle',shrinkToFit:true,horizontal:c.numeric?'right':'left'};cell.border={top:{style:'thin',color:{argb:'FFCBD5E1'}},left:{style:'thin',color:{argb:'FFCBD5E1'}},bottom:{style:'thin',color:{argb:'FFCBD5E1'}},right:{style:'thin',color:{argb:'FFCBD5E1'}}};});});
  sheet.getRow(4).eachCell(cell=>{cell.font={name:'맑은 고딕',size:10,bold:true,color:{argb:'FF17334E'}};cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFEDF2F7'}};cell.alignment={vertical:'middle',horizontal:'center',wrapText:true};});
  sheet.pageSetup={orientation:'landscape',paperSize:9,fitToPage:true,fitToWidth:1,fitToHeight:0,printTitlesRow:'1:4'};
  sheet.autoFilter={from:{row:4,column:1},to:{row:Math.max(4,rows.length+4),column:columns.length}};
  return sheet;
}
function addLaborCoverSheet(workbook,state,project){
  const cover=laborDeductionCover(state);
  const sheet=sheetFor(workbook,'노임현황 갑지',[
    {key:'sheetRow',label:'명세서 행',width:118},{key:'name',label:'성명',width:135},
    {key:'reason',label:'공제 사유',width:240},{key:'amount',label:'공제액 (원)',width:128,numeric:true},
  ],cover.details,`${project} · ${state.month} · 노임현황 갑지`);
  sheet.getRow(2).values=LABOR_COVER_AMOUNTS.map(([,label])=>label);
  sheet.getRow(2).height=20;
  sheet.getRow(3).height=21;
  for(let column=1;column<=LABOR_COVER_AMOUNTS.length;column++){
    for(const row of [2,3]){
      const cell=sheet.getCell(row,column);
      cell.font={name:'맑은 고딕',size:10,bold:true,color:{argb:'FF17334E'}};
      cell.alignment={horizontal:'center',vertical:'middle'};
      cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFEDF2F7'}};
      if(row===3)cell.numFmt='#,##0.####';
    }
  }
  const payrollRows=new Map(cover.details.map(entry=>[entry.payrollId,entry.sheetRow]));
  const lastRow=cover.details.length+4;
  sheet.pageSetup.printArea='A1:D'+lastRow;
  return {sheet,cover,deductionRef:id=>{
    const row=payrollRows.get(id);
    return row?`SUMIF('${sheet.name}'!$A$5:$A$${lastRow},${row},'${sheet.name}'!$D$5:$D$${lastRow})`:'';
  }};
}
function downloadBytes(bytes,name,document){
  const blob=new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
  const url=URL.createObjectURL(blob),link=document.createElement('a');
  link.href=url;
  link.download=name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}
async function download(workbook,name,document){
  downloadBytes(await workbook.xlsx.writeBuffer(),name,document);
}
export async function downloadConstructionRange({columns,rowHeights,cells},process,document){
  const workbook=new ExcelJS.Workbook();
  const sheet=workbook.addWorksheet('골구도',{views:[{showGridLines:false}]});
  // OOXML column widths use the default Calibri 11 digit width (7 px at 96 DPI).
  columns.forEach((pixels,i)=>{sheet.getColumn(i+1).width=Math.round(pixels/7*256)/256;});
  rowHeights.forEach((pixels,i)=>{sheet.getRow(i+1).height=pixels*.75;});
  const argb=color=>'FF'+color.slice(1).toUpperCase();
  for(const {r,c,span,value,fill,line,rim,strong} of cells){
    const row=r+1,first=c+1;
    if(span>1)sheet.mergeCells(row,first,row,first+span-1);
    sheet.getCell(row,first).value=value;
    const border=edge=>strong[edge]?{style:'thick',color:{argb:argb(rim)}}:
      {style:'thin',color:{argb:argb(line)}};
    for(let i=0;i<span;i++){
      sheet.getCell(row,first+i).style={
        font:{name:'맑은 고딕',size:8.25},
        alignment:{vertical:'middle',horizontal:'center',shrinkToFit:true},
        fill:{type:'pattern',pattern:'solid',fgColor:{argb:argb(fill)}},
        border:{top:border('top'),bottom:border('bottom'),
          ...(i===0?{left:border('left')}:{}),...(i===span-1?{right:border('right')}:{})},
      };
    }
  }
  const safeProcess=String(process).replace(/[<>:"/\\|?*]/g,'_').trim();
  // Keep the Normal font's Calibri metrics instead of allowing Excel's locale-dependent theme font.
  const archive=await JSZip.loadAsync(await workbook.xlsx.writeBuffer());
  const styles=await archive.file('xl/styles.xml').async('string');
  archive.file('xl/styles.xml',styles.replace(/(<fonts\b[^>]*>\s*<font>)([\s\S]*?)(<\/font>)/,
    (_,open,font,close)=>open+font.replace('<scheme val="minor"/>','')+close));
  const bytes=await archive.generateAsync({type:'uint8array',compression:'DEFLATE'});
  downloadBytes(bytes,'골구도_'+safeProcess+'_선택범위.xlsx',document);
}

function formatPayrollReport(view,state){
  const {sheet,columns,rows}=view;
  const {physicalColumns,allPhysicalColumns}=workbookLayout('payroll',columns,state.month);
  for(const {keys} of allPhysicalColumns.slice(physicalColumns.length)){
    for(const key of keys)sheet.getColumn(key).hidden=true;
  }
  const {workDays,gross,attendance,totalAttendance}=payrollSummary(state);
  for(const column of columns){
    const cell=sheet.getCell(2,sheet.getColumn(column.key).number);
    cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFE5E7EB'}};
    cell.border={right:{style:'thin',color:{argb:'FFCBD5E1'}},bottom:{style:'thin',color:{argb:'FFCBD5E1'}}};
  }
  const lastRow=rows.length+4;
  const range=key=>{
    const column=letter(columns.findIndex(c=>c.key===key)+1);
    return column+'5:'+column+lastRow;
  };
  const setTotal=(cell,expression,result,{count=false,array=false}={})=>{
    const formula=array?{formula:expression,result,shareType:'array',ref:cell.address}:{formula:expression,result};
    cell.value=rows.length&&expression?formula:result;
    cell.numFmt=count?'#,##0;-#,##0;"-"':'#,##0.####';
    cell.font={name:'맑은 고딕',size:10,bold:true,color:{argb:'FF172B43'}};
    cell.alignment={horizontal:count?'center':'right',vertical:'middle',shrinkToFit:true};
    if(count)cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFEDF2F7'}};
  };
  sheet.getCell('A3').value='총 공수';
  setTotal(sheet.getCell('B3'),'SUM('+range('workDays')+')',workDays);
  sheet.getCell('D3').value='총 노임';
  setTotal(sheet.getCell('E3'),'SUM('+range('gross')+')',gross);
  // Use one hidden number per worker so same-name and repeated entries count correctly.
  const workerColumn=sheet.getColumn(columns.length+1);
  workerColumn.hidden=true;
  const workerNumbers=new Map();
  const idLetter=letter(workerColumn.number);
  const ids='$'+idLetter+'$5:$'+idLetter+'$'+lastRow;
  rows.forEach((_,i)=>{
    const worker=state.payroll[i].workerId;
    if(!worker)return;
    if(!workerNumbers.has(worker))workerNumbers.set(worker,workerNumbers.size+1);
    sheet.getCell(i+5,workerColumn.number).value=workerNumbers.get(worker);
  });
  sheet.getRow(4).eachCell(cell=>{cell.font={...cell.font,size:12};});
  for(let day=1;day<=31;day++){
    const key='day'+(day-1),column=sheet.getColumn(key).number,tone=dayTone(state.month,day);
    const cell=sheet.getCell(4,column);
    const argb=tone==='day-saturday'?'FF1565C0':tone==='day-sunday'?'FFC62828':tone==='day-unavailable'?'FF737C85':'FF243447';
    cell.font={...cell.font,color:{argb}};
    cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFFFFFFF'}};
    const dates=range(key);
    const formula=day<=attendance.length
      ?`SUM(--(FREQUENCY(IF(ISNUMBER(${dates})*(${dates}>0)*(${ids}>0),${ids},""),ROW(${ids})-ROW(${idLetter}5)+1)>0))`:null;
    setTotal(sheet.getCell(2,column),formula,attendance[day-1]??0,{count:true,array:true});
  }
  const firstDay=letter(sheet.getColumn('day0').number),lastDay=letter(sheet.getColumn('day30').number);
  setTotal(sheet.getCell(2,sheet.getColumn('workDays').number),'SUM('+firstDay+'2:'+lastDay+'2)',totalAttendance,{count:true});
}

function reportNumberFormat(meta){
  const {numberFormat:kind}=meta;
  const precision=Number.isInteger(meta.decimals)?Math.max(0,Math.min(10,meta.decimals)):null;
  const zeros=count=>count?'.'+'0'.repeat(count):'';
  if(kind==='text')return '@';
  if(kind==='date')return meta.dateStyle==='yyyy년 m월 d일'?'yyyy"년" m"월" d"일"':meta.dateStyle||'yyyy-mm-dd';
  if(kind==='time')return meta.timeStyle||'h:mm:ss';
  if(kind==='custom'||kind==='special')return meta.customMask;
  if(kind==='percent')return (precision===null?'0.##':'0'+zeros(precision))+'%';
  if(kind==='scientific')return '0'+zeros(precision??2)+'E+00';
  if(kind==='fraction')return '# ??/??';
  if(!kind&&precision===null)return undefined;
  const grouping=kind==='comma'||kind==='accounting'||meta.thousands!==false;
  const digits=precision??(['number','decimal'].includes(kind)?2:0);
  const number=(grouping?'#,##0':'0')+zeros(digits);
  if(kind==='comma')return number+';-'+number+';"-"';
  if(kind!=='currency'&&kind!=='accounting')return number;
  const symbol=String(meta.symbol??'₩').replaceAll('"','""');
  const amount=(symbol?'"'+symbol+(kind==='accounting'?'   ':'')+'"':'')+number;
  const negative=meta.negativeStyle==='red-minus'?'[Red]-'+amount
    :kind==='accounting'||meta.negativeStyle==='parentheses'?'('+amount+')':'-'+amount;
  return amount+';'+negative+(kind==='accounting'?';"-"':'');
}

function formatReportCell(cell,meta){
  const argb=color=>/^#[0-9a-f]{6}$/i.test(color)?'FF'+color.slice(1):null;
  if(meta.note)cell.note=meta.note;
  cell.font={...cell.font,...(meta.fontSize?{size:meta.fontSize}:{}),
    ...(meta.font&&meta.font!=='기본 글꼴'?{name:meta.font}:{}),
    bold:!!meta.bold,italic:!!meta.italic,underline:meta.underline&&(meta.underlineStyle==='double'?'double':true),
    strike:!!meta.strike,...(argb(meta.color)?{color:{argb:argb(meta.color)}}:{})};
  if(argb(meta.fill))cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:argb(meta.fill)}};
  cell.alignment={...cell.alignment,
    ...(meta.align?{horizontal:meta.align}:{}),...(meta.vertical?{vertical:meta.vertical==='center'?'middle':meta.vertical}:{}),
    ...(meta.wrap!==undefined?{wrapText:!!meta.wrap,...(meta.wrap?{shrinkToFit:false}:{})}:{}),
    ...(meta.shrink!==undefined&&!meta.wrap?{shrinkToFit:!!meta.shrink}:{}),
    ...(meta.indent?{indent:Math.max(0,Math.min(8,Number(meta.indent)||0))}:{})};
  const numberFormat=reportNumberFormat(meta);
  if(numberFormat)cell.numFmt=numberFormat;
  const borders=additionalCellStyle(meta);
  if(!borders)return;
  const border={...cell.border};
  for(const side of BORDER_SIDES){
    const css=borders['border'+side],key=side.toLowerCase();
    if(css==='1px solid transparent'){delete border[key];continue;}
    const match=/^([123])px (solid|dotted|dashed|double) (#[0-9a-f]{6})$/i.exec(css??'');
    if(!match)continue;
    const [,size,line,color]=match;
    const style=line==='solid'?({1:'thin',2:'medium',3:'thick'})[size]
      :line==='dashed'&&size==='2'?'mediumDashed':line==='dotted'&&size==='1'?'hair':line;
    border[key]={style,color:{argb:argb(color)}};
  }
  cell.border=border;
}

export function createLaborWorkbook(state,project){
  state=upgradeWorkbookWorksheetLayouts({...state});
  const workbook=new ExcelJS.Workbook();workbook.creator='욱림건설';workbook.calcProperties={fullCalcOnLoad:true,forceFullCalc:true};
  const months=visibleCostMonths(state,[...new Set([...Object.keys(state.costs),state.month])]).sort(), views={};
  for(const id of ['ledger','payroll','split','expenses','adjustments','process','cost','workers','quantity','units','specialFloors','teams','payments']){const view=workbookView(state,id,months,{template:false});const sheet=sheetFor(workbook,view.name,view.columns,view.rows,`${project} · ${state.month} · ${view.name}`);views[id]={...view,sheet};}
  const {sheet:coverSheet,cover,deductionRef}=addLaborCoverSheet(workbook,state,project);
  formatPayrollReport(views.payroll,state);
  const payroll=views.payroll;
  const originalJobColumn=payroll.columns.length+2;
  if(payroll.rows.some(row=>row.originalProcess!==undefined)){
    payroll.sheet.getColumn(originalJobColumn).hidden=true;
    payroll.sheet.getCell(4,originalJobColumn).value=ORIGINAL_PAYROLL_JOB_HEADER;
  }
  const ref=(id,key,row)=>`${letter(views[id].columns.findIndex(c=>c.key===key)+1)}${row}`;
  const formula=(id,key,row,expression,result)=>{views[id].sheet.getCell(ref(id,key,row)).value={formula:expression,result:result??0};};
  const cross=(id,key,row)=>`'${views[id].name}'!${ref(id,key,row)}`;
  for(const [i,item] of views.ledger.rows.entries()){
    const r=i+5,c=k=>ref('ledger',k,r);
    const outsideQuantity=item.outsidePreviousQuantity+(item.outsideCurrentAmount?item.current:0);
    const outsideAmount=item.outsidePreviousAmount+item.outsideCurrentAmount;
    const fs={budget:`TRUNC(${c('quantity')}*${c('rate')},0)`,
      cumulative:`${c('previous')}+${c('current')}`,cumulativeAmount:`${c('previousAmount')}+${c('currentAmount')}`,
      remaining:`${c('quantity')}-${c('cumulative')}${outsideQuantity?'+'+outsideQuantity:''}`,
      remainingAmount:`${c('budget')}-${c('cumulativeAmount')}${outsideAmount?'+'+outsideAmount:''}`};
    if(!item.outsideCurrentAmount)fs.currentAmount=`${c('current')}*${c('rate')}`;
    for(const [key,f] of Object.entries(fs))formula('ledger',key,r,f,item[key]);
    formula('ledger','progressRate',r,`IF(${c('budget')}=0,"-",(${c('budget')}-${c('remainingAmount')})/${c('budget')})`,item.progressRate??'-');
  }
  const rates=workbook.addWorksheet('계산기준');rates.state='hidden';Object.entries(state.rates).forEach(([key,value],i)=>{rates.getCell(i+1,1).value=key;rates.getCell(i+1,2).value=n(value);});
  const rateRef=k=>`'계산기준'!$B$${Object.keys(state.rates).indexOf(k)+1}`;
  for(const [i,item] of views.payroll.rows.entries()){
    const r=i+5,c=k=>ref('payroll',k,r),raw=state.payroll[i];
    const income=`ROUNDDOWN(MAX(0,${c('rate')}-${rateRef('exempt')})*${c('workDays')}*${rateRef('income')},-1)`;
    const fs={workDays:`SUM(${c('day0')}:${c('day'+(monthDays(state.month)-1))})`,gross:`${c('workDays')}*${c('rate')}`,income:`IF(${income}>${rateRef('minIncome')},${income},0)`,resident:`ROUNDDOWN(${c('income')}*${rateRef('resident')},-1)`,pension:`IF(${c('workDays')}>=${rateRef('insuranceDays')},ROUNDDOWN(${c('gross')}*${rateRef('pension')},-1),0)`,health:`IF(${c('workDays')}>=${rateRef('insuranceDays')},ROUNDDOWN(${c('gross')}*${rateRef('health')},-1),0)`,care:`ROUNDDOWN(${c('health')}*${rateRef('care')},-1)`,employment:`ROUNDDOWN(${c('gross')}*${rateRef('employment')},-1)`,deduction:`SUM(${c('income')}:${c('construction')})`,net:`${c('gross')}-${c('deduction')}`};
    for(const [key,f] of Object.entries(fs))if(!['income','resident','pension','health','care','employment'].includes(key)||raw[key]===''||raw[key]==null)formula('payroll',key,r,f,item[key]);
    for(const column of views.payroll.columns.filter(c=>c.numeric&&!c.readonly)){const value=column.key.startsWith('day')?raw.days?.[Number(column.key.slice(3))]:raw[column.key];if(typeof value==='string'&&value.startsWith('='))formula('payroll',column.key,r,value.slice(1),n(value));}
    payroll.sheet.getCell(c('workerId')).value=item.name;
    if(item.originalProcess!==undefined)payroll.sheet.getCell(r,originalJobColumn).value=item.originalProcess||' ';
    for(const key of ['laborAssignment','process','workerId','english','nationality','visa','residentId','phone','bank','holder','holderEnglish','account'])views.payroll.sheet.getCell(c(key)).alignment={vertical:'middle',horizontal:'center',shrinkToFit:true};
  }
  views.split.sheet.getColumn('process').width=23;
  for(const [i,item] of views.split.rows.entries()){
    if(item._source==='teamPayment')continue;
    const r=i+5;
    for(const key of ['name','english','phone','residentId','bank','holder','account']){
      formula('split',key,r,cross('payroll',key==='name'?'workerId':key,r),item[key]);
    }
    const assignment=cross('payroll','laborAssignment',r);
    const job=payroll.rows[i]?.originalProcess===undefined
      ?cross('payroll','process',r):`'${payroll.name}'!${letter(originalJobColumn)}${r}`;
    formula('split','process',r,`IF(ISNUMBER(FIND("(",${assignment})),${assignment},${job})`,item.process);
    formula('split','amount',r,cross('payroll','gross',r),item.amount);
    const deduction=deductionRef(item.id);
    formula('split','payout',r,`${ref('split','amount',r)}-SUM(${ref('split','lodging',r)}:${ref('split','construction',r)})${deduction?'-'+deduction:''}`,item.payout);
  }
  for(const id of ['expenses','adjustments'])for(const [i,item] of views[id].rows.entries()){const r=i+5;formula(id,'payout',r,`${ref(id,'amount',r)}-SUM(${ref(id,'lodging',r)}:${ref(id,'construction',r)})`,item.payout);}
  const processSources=sheetFor(workbook,'연동기준',[{key:'id',label:'품목ID'},{key:'process',label:'공종'},{key:'contract',label:'계약노무비',numeric:true},{key:'budget',label:'실행예산',numeric:true},{key:'spent',label:'누계집행',numeric:true},
    {key:'current',label:'금월 집행',numeric:true}],[],project);
  processSources.state='hidden';
  const ledger=ledgerRows(state),attribution=laborCostAttribution(state,ledger);
  const entries=processExecutionEntries(state,ledger,attribution);
  let sourceRow=5;
  for(const [i,entry] of entries.entries()){
    const cumulativeRef=cross('ledger','cumulativeAmount',i+5);
    const currentRef=cross('ledger','currentAmount',i+5);
    const spentFormula=entry.excludedAmount?`${cumulativeRef}-${entry.excludedAmount}`:cumulativeRef;
    const currentFormula=entry.currentExcluded?`${currentRef}-${entry.currentExcluded}`:currentRef;
    processSources.getRow(sourceRow++).values=[entry.id,entry.code,entry.contract,entry.budget,
      {formula:spentFormula,result:entry.spent},{formula:currentFormula,result:entry.currentAmount}];
  }
  const directLabor=attribution.records;
  if(directLabor.length){
    const directSheet=sheetFor(workbook,'계약 외 노무비',[
      {key:'month',label:'발생월'},{key:'costProcess',label:'원가 공종'},
      {key:'relatedProcess',label:'관련 공종'},{key:'reason',label:'사유',width:320},{key:'amount',label:'지급액',numeric:true},
    ],directLabor,project+' · 계약 외 노무비');
    const splitRowById=new Map(views.split.rows.map((row,index)=>[row.id,index+5]));
    for(const [index,entry] of directLabor.entries()){
      const r=index+5;
      const splitRow=entry.month===state.month?splitRowById.get(entry.payrollId):null;
      if(splitRow){
        const deduction=deductionRef(entry.payrollId);
        directSheet.getCell('E'+r).value={formula:cross('split','payout',splitRow)+(deduction?'+'+deduction:''),result:entry.amount};
      }
      if(!entry.recognizedAmount)continue;
      const source=entry.recognizedAmount===entry.amount?{formula:`'계약 외 노무비'!E${r}`,result:entry.amount}:entry.recognizedAmount;
      processSources.getRow(sourceRow++).values=[entry.payrollId,entry.costProcess,0,0,source,entry.month===state.month?source:0];
    }
  }
  const outside=views.process.rows.find(row=>row.code===OUTSIDE_EXPENSE_PROCESS.code);
  if(outside){
    const categories=new Set(monthCloseAmounts(state).outsideExpenses.map(expense=>expense.category));
    const links=views.expenses.rows.flatMap((expense,i)=>categories.has(expenseCategory(expense.category))?[cross('expenses','payout',i+5)]:[]);
    const currentFormula=links.join('+')||String(outside.laborPaymentAmount);
    const outsideFormula=sum(views.ledger.rows,'outsidePreviousAmount')+'+'+currentFormula;
    processSources.getRow(sourceRow++).values=['',outside.code,0,0,
      {formula:outsideFormula,result:outside.spent},{formula:currentFormula,result:outside.laborPaymentAmount}];
  }
  const lastPaymentRow=views.payments.rows.length+4;
  const paymentRange=key=>`${cross('payments',key,5)}:${ref('payments',key,lastPaymentRow)}`;
  for(const [i,item] of views.process.rows.entries()){
    const r=i+5,c=key=>ref('process',key,r);
    const lastSource=sourceRow-1;
    for(const [key,source] of [['contract','C'],['budget','D'],['spent','E'],['laborPaymentAmount','F']]){
      const f=item._footer?`SUM(${ref('process',key,5)}:${ref('process',key,r-1)})`:
        lastSource>=5?`SUMIF('연동기준'!$B$5:$B$${lastSource},${c('code')},'연동기준'!$${source}$5:$${source}$${lastSource})`:'0';
      formula('process',key,r,f,item[key]);
    }
    const constructionFormula=item._footer?`SUM(${ref('process','constructionPaymentAmount',5)}:${ref('process','constructionPaymentAmount',r-1)})`:
      lastPaymentRow>=5?`SUMIF(${paymentRange('process')},${c('code')},${paymentRange('net')})`:'0';
    formula('process','constructionPaymentAmount',r,constructionFormula,item.constructionPaymentAmount);
    const metrics={
      paymentGap:`${c('laborPaymentAmount')}-${c('constructionPaymentAmount')}`,
      difference:`${c('contract')}-${c('budget')}`,remaining:`${c('budget')}-${c('spent')}`,
      actualDifference:`${c('contract')}-${c('spent')}`,ratio:`IF(${c('budget')}=0,"",${c('spent')}/${c('budget')})`,
    };
    for(const [key,f] of Object.entries(metrics))formula('process',key,r,f,item[key]??'');
  }
  const processLastRow=views.process.rows.length+4;
  views.process.sheet.addConditionalFormatting({
    ref:`${ref('process','contract',5)}:${ref('process','paymentGap',processLastRow)}`,
    rules:[{type:'cellIs',operator:'lessThan',formulae:[0],style:{font:{color:{argb:'FFC62828'}}}}],
  });
  const sumRef=(id,key)=>views[id].rows.length?`SUM('${views[id].name}'!${ref(id,key,5)}:${ref(id,key,views[id].rows.length+4)})`:'0';
  const coverFormulas={
    gross:sumRef('split','amount'),
    legacyDeduction:['lodging','meal','construction'].map(key=>sumRef('split',key)).join('+'),
    settlementDeduction:cover.details.length?'SUM(D5:D'+(cover.details.length+4)+')':'0',
    payout:sumRef('split','payout'),
  };
  LABOR_COVER_AMOUNTS.forEach(([key],index)=>{
    coverSheet.getCell(3,index+1).value={formula:coverFormulas[key],result:cover[key]};
  });
  const cr=id=>views.cost.rows.findIndex(r=>r.id===id)+5;
  for(const [i,item] of views.cost.rows.entries())for(const month of ['initial','changed',...months]){const r=i+5,c=id=>ref('cost',month,cr(id));let f;
    const ranges={17:[5,16],20:[18,19],24:[21,23],29:[25,28],42:[30,41],45:[43,44]};
    if(ranges[item.id]){const [a,b]=ranges[item.id];f=`SUM(${c(a)}:${c(b)})`;}
    if(item.id===46)f=[20,24,29,42,45].map(c).join('+');if(item.id===48)f=`${c(5)}-${c(46)}`;
    if(item.id===49&&months.includes(month)){const mi=months.indexOf(month);f=mi?`${ref('cost',months[mi-1],r)}+${c(48)}`:c(48);}
    if(month===state.month&&COST_POSTED.has(item.id)){
      if(item.id>=25){const category={25:'지게차',26:'숙소',27:'생수',28:'렌탈'}[item.id];const refs=views.expenses.rows.flatMap((e,j)=>expenseCategory(e.category)===category?[cross('expenses','payout',j+5)]:[]);f=refs.length?refs.join('+'):'0';}
      if(item.id===19){const refs=state.basis.flatMap((b,j)=>b.item_name.replaceAll(' ','')==='식대'?[cross('ledger','currentAmount',j+5)]:[]);f=`(${refs.join('+')||'0'})-${c(27)}`;}
      if(item.id===18)f=`${sumRef('split','payout')}-${sumRef('adjustments','payout')}-${c(19)}`;
    }
    if(f)formula('cost',month,r,f,item[month]);
  }
  for(const [i,item] of views.cost.rows.entries()){const r=i+5;formula('cost','total',r,item.id===49?ref('cost',months.at(-1),r):`SUM(${ref('cost',months[0],r)}:${ref('cost',months.at(-1),r)})`,item.total);if(item.id!==49)formula('cost','remaining',r,`${ref('cost','changed',r)}-${ref('cost','total',r)}`,item.remaining);}
  const statusColumns=[{key:'building',label:'동'},{key:'unit',label:'호'},...PROCESS_STANDARDS.map(p=>({key:p.code,label:p.code,numeric:true}))];
  const source=state.systemConstruction?.month===state.month?state.systemConstruction:null;
  if(source){
    const labels={previous:'전월시공',current:'금월시공',pending:'미시공',working:'작업중',undated:'완료일 미등록',future:'작성월 이후 완료'};
    const sourceRows=source.processes.flatMap(process=>(source.rowsByProcess[process]||[]).map(row=>({...row,process,status:labels[row.status],quantity:row.quantity??'물량 미등록'})));
    sheetFor(workbook,'6.공종별시공현황',[{key:'process',label:'공정'},{key:'building',label:'동'},{key:'unit',label:'호'},{key:'unitType',label:'타입'},{key:'quantity',label:'물량',numeric:true},{key:'measurementUnit',label:'단위'},{key:'status',label:'시공현황'},{key:'date',label:'완료일',width:145}],sourceRows,`${project} · ${state.month} · 시스템 시공자료`);
  }else sheetFor(workbook,'6.공종별시공현황',statusColumns,state.units.map(u=>({...u,...u.status})),`${project} · ${state.month} · 0 미시공 / 1 전월시공 / 2 금월시공`);
  sheetFor(workbook,'00.골구도시공DB',statusColumns,state.units.map(u=>({...u,...u.status})));
  const assignments=state.units.flatMap(u=>Object.entries(u.teams||{}).filter(([,t])=>t).map(([process,team])=>({month:state.month,process,building:u.building,unit:u.unit,team:state.teams.find(t=>t.id===team)?.name||team})));
  sheetFor(workbook,'00.팀배정DB',['month','process','building','unit','team'].map((key,i)=>({key,label:['작성월','공종','동','호','팀'][i]})),assignments);
  sheetFor(workbook,'00.노무지급DB',[{key:'month',label:'작성월'},...views.payments.columns],views.payments.rows.map(r=>({...r,month:state.month})));
  for(const [id,{sheet,columns,rows}] of Object.entries(views))for(const [i,row] of rows.entries())for(const [j,column] of columns.entries()){
    const meta=state.formats?.[`${id}:${row.id}:${column.key}`];
    const subtotalStyle=id==='process'&&row._footer?{fill:'#FFF2CC',bold:true}:null;
    if(meta||column.defaultFormat||subtotalStyle)formatReportCell(sheet.getCell(i+5,j+1),{...column.defaultFormat,...meta,...subtotalStyle});
  }
  const ledgerReport=views.ledger,firstBalance=ref('ledger','remaining',5),lastLedgerRow=ledgerReport.rows.length+4;
  if(ledgerReport.rows.length){
    for(let row=5;row<=lastLedgerRow;row++){
      for(const key of ['remaining','remainingAmount'])ledgerReport.sheet.getCell(ref('ledger',key,row)).numFmt=
        `[>=${LEDGER_BALANCE_ZERO_LIMIT}]#,##0.####;[<=-${LEDGER_BALANCE_ZERO_LIMIT}]-#,##0.####;"-"`;
      ledgerReport.sheet.getCell(ref('ledger','progressRate',row)).numFmt='00.0%';
    }
    const argb=color=>'FF'+color.slice(1).toUpperCase();
    // Excel reads the background channel for conditional fills.
    const completedStyle={font:{color:{argb:argb(LEDGER_ZERO_BALANCE_STYLE.color)}},
      fill:{type:'pattern',pattern:'solid',bgColor:{argb:argb(LEDGER_ZERO_BALANCE_STYLE.fill)}}};
    const firstItem=ref('ledger','item_name',5);
    const firstProgress=ref('ledger','progressRate',5);
    const laborBalance='$'+ref('ledger','remainingAmount',5);
    const balanceIsZero=`IF(ISNUMBER(${laborBalance}),ABS(${laborBalance})<${LEDGER_BALANCE_ZERO_LIMIT},FALSE)`;
    ledgerReport.sheet.addConditionalFormatting({ref:firstItem+':'+ref('ledger','progressRate',lastLedgerRow),rules:[{
      type:'expression',formulae:[balanceIsZero],style:completedStyle,
    }]});
    ledgerReport.sheet.addConditionalFormatting({ref:firstBalance+':'+ref('ledger','remainingAmount',lastLedgerRow),rules:[{
      type:'expression',formulae:[`AND(ISNUMBER(${firstBalance}),ABS(${firstBalance})<${LEDGER_BALANCE_ZERO_LIMIT})`],
      style:completedStyle,
    }]});
    ledgerReport.sheet.addConditionalFormatting({ref:firstProgress+':'+ref('ledger','progressRate',lastLedgerRow),rules:[{
      type:'expression',formulae:[`IF(ISNUMBER(${firstProgress}),ABS(${firstProgress}-1)<=${LEDGER_PROGRESS_EPSILON},FALSE)`],
      style:completedStyle,
    },{
      type:'expression',formulae:[`IF(ISNUMBER(${firstProgress}),AND(${firstProgress}>1+${LEDGER_PROGRESS_EPSILON},NOT(${balanceIsZero})),FALSE)`],
      style:{font:{color:{argb:argb(LEDGER_PROGRESS_OVERRUN_COLOR)}}},
    }]});
  }
  const costSheet=views.cost.sheet,currentCostColumn=costSheet.getColumn(state.month).number,lastCostRow=views.cost.rows.length+4;
  costSheet.properties.outlineLevelRow=1;
  views.cost.rows.forEach((row,index)=>{if(row.group==='간접비')costSheet.getRow(index+5).outlineLevel=1;});
  const monthBorder={style:'thick',color:{argb:'FFD32F2F'}};
  for(let row=4;row<=lastCostRow;row++){
    const cell=costSheet.getCell(row,currentCostColumn);
    cell.border={...cell.border,left:monthBorder,right:monthBorder,
      ...(row===4?{top:monthBorder}:row===lastCostRow?{bottom:monthBorder}:{})};
  }
  const geometry=new Map();
  function sourceGeometry(sheet){
    if(!geometry.has(sheet))geometry.set(sheet,sheetCells(state,sheet));
    return geometry.get(sheet);
  }
  const extensionEntries=Object.entries(state.extraCells??{}).flatMap(([sheet,cells])=>{
    if(!Object.hasOwn(views,sheet)||!Object.keys(cells??{}).length)return [];
    return worksheetExtraEntries(cells,sourceGeometry(sheet).geometry).map(point=>({
      sheet,address:extraAddress(point),entry:point.entry,
    }));
  });
  const extensionCells=new Map();
  const extensionKey=(sheet,address)=>JSON.stringify([sheet,address]);
  if(extensionEntries.length){
    const columns=[{key:'sheet',label:'시트',width:185},{key:'address',label:'셀 주소',width:75},
      {key:'value',label:'값',width:270}];
    const extensionSheet=sheetFor(workbook,'확장 셀',columns,extensionEntries.map(({sheet,address,entry})=>({
      sheet:views[sheet].name,address,value:extraInputValue(entry),
    })),project+' · '+state.month+' · 확장 셀');
    for(const [index,{sheet,address,entry}] of extensionEntries.entries()){
      const cell=extensionSheet.getCell(index+5,3);
      cell.numFmt='General';
      if(entry.format)formatReportCell(cell,entry.format);
      extensionCells.set(extensionKey(sheet,address),{name:extensionSheet.name,address:cell.address,cell});
    }
  }
  const entriesToExport=formulaEntries(state);
  const extensionFormulas=extensionEntries.filter(({entry})=>entry.value?.startsWith('=')&&entry.format?.numberFormat!=='text');
  if(entriesToExport.length||extensionFormulas.length){
    const names=new Map(Object.entries(views).map(([id,view])=>[view.name,id]));
    for(const [id,label] of LABOR_WORKBOOK_TABS)if(views[id])names.set(label,id);
    names.set('복합공종 배분','allocations');
    const mirrors=new Map();
    const references=workbookFormulaReferences(state);
    const unmapped=Symbol('unmapped report reference');
    const indices=new Map(Object.entries(views).map(([id,view])=>[id,{
      rows:new Map(view.rows.map((row,index)=>[String(row.id),index+5])),
      columns:new Map(view.columns.map((column,index)=>[column.key,letter(index+1)])),
    }]));
    function reportLocation(sheet,address){
      const binding=sourceGeometry(sheet).addresses.get(address);
      if(!binding)return null;
      const cell=canonicalCell(sheet,binding.row,binding.key),index=indices.get(cell.sheet);
      const row=index?.rows.get(cell.row),column=index?.columns.get(cell.key);
      return row&&column?{name:views[cell.sheet].name,address:column+row}:null;
    }
    function excelReference(name,address,original){
      const [,column,row]=address.match(/^([A-Z]+)(\d+)$/);
      return "'"+name.replaceAll("'","''")+"'!"+(/\$[A-Z]/i.test(original)?'$':'')+column+(/\$\d/.test(original)?'$':'')+row;
    }
    function translate(expression,origin,locate,includeExtras){
      const sourceSheet=name=>name?(names.get(name)||name):origin;
      return translateExpression(expression,refText=>{
        const {sheet,address}=splitReference(refText);
        const target=locate(sourceSheet(sheet),address);
        if(!target)throw unmapped;
        return excelReference(target.name,target.address,refText);
      },{columnRangeEnd:name=>{
        const geometry=sourceGeometry(sourceSheet(name));
        return includeExtras?geometry.extendedLastRow:geometry.lastRow;
      }});
    }
    function readResult(sheet,address,includeExtras){
      try{return {value:references.read(sheet,address,includeExtras)};}
      catch(error){
        const message=error.message;
        if(Object.values(ExcelJS.ErrorValue).includes(message))return {value:{error:message}};
        if(message?.startsWith('#')||message==='알 수 없는 노임 시트입니다.')return {value:message,blocked:true};
        throw error;
      }
    }
    function preserveFormula(cell,source,result){
      cell.value=result??null;
      cell.note=[cell.note,`원본 수식: ${source}`].filter(Boolean).join('\n');
    }
    // When the printed layout splits a range, keep its original cell positions on a hidden sheet.
    function mirrorLocation(sheet,address,includeExtras){
      const mirrorKey=JSON.stringify([sheet,includeExtras]);
      if(!mirrors.has(mirrorKey)){
        const source=workbook.addWorksheet('수식 참조 '+(mirrors.size+1));
        source.state='veryHidden';
        mirrors.set(mirrorKey,{source,written:new Set()});
      }
      const {source,written}=mirrors.get(mirrorKey);
      if(!written.has(address)){
        written.add(address);
        const destination=reportLocation(sheet,address);
        const extension=includeExtras&&extensionCells.get(extensionKey(sheet,address));
        const {value:result}=readResult(sheet,address,includeExtras);
        const cell=source.getCell(address);
        if(destination&&result!=null)cell.value={formula:excelReference(destination.name,destination.address,''),result};
        else if(extension)cell.value={formula:excelReference(extension.name,extension.address,''),result:result??0};
        else if(!destination){
          const point=parseInsertAddress(address),geometry=sourceGeometry(sheet).geometry;
          const key=includeExtras&&point&&extraKey(point.row,point.column,geometry);
          const entry=key?state.extraCells?.[sheet]?.[key]:undefined;
          if(entry?.value?.startsWith('=')&&entry.format?.numberFormat!=='text'){
            const locate=(id,a)=>mirrorLocation(id,a,true);
            cell.value={formula:translate(entry.value,sheet,locate,true),result};
          }else cell.value=result;
        }
      }
      return {name:source.name,address};
    }
    function exportFormula(cell,source,origin,includeExtras,result){
      try{
        let expression;
        try{
          expression=translate(source,origin,reportLocation,includeExtras);
          if(/_xlfn\.[HV]STACK\(/.test(expression))throw unmapped;
        }catch(error){
          if(error!==unmapped)throw error;
          const locate=(sheet,address)=>mirrorLocation(sheet,address,includeExtras);
          expression=translate(source,origin,locate,includeExtras);
        }
        cell.value={formula:expression,result:result??0};
      }catch(error){
        if(error?.message!=='#LIMIT!'&&error?.message!=='알 수 없는 노임 시트입니다.')throw error;
        preserveFormula(cell,source,result);
      }
    }
    for(const entry of entriesToExport){
      const target=views[entry.sheet],row=indices.get(entry.sheet)?.rows.get(entry.row);
      if(!target||!row)continue;
      const result=rawCell(state,entry.sheet,entry.row,entry.key);
      exportFormula(target.sheet.getCell(ref(entry.sheet,entry.key,row)),
        entry.expression,entry.context||entry.sheet,entry.fullWorksheet===true,result);
    }
    for(const {sheet,address,entry} of extensionFormulas){
      const {cell}=extensionCells.get(extensionKey(sheet,address));
      const {value,blocked}=readResult(sheet,address,true);
      if(blocked)preserveFormula(cell,entry.value,value);
      else exportFormula(cell,entry.value,sheet,true,value);
    }
  }
  if(state.author){
    const signatureLabel=workbookSignatureLabel(state);
    for(const sheet of workbook.worksheets.filter(sheet=>sheet.state==='visible')){
      const title=sheet.getCell('A1');
      title.value=title.value+'\n'+signatureLabel;
      title.alignment={vertical:'middle',wrapText:true};
      sheet.getRow(1).height=42;
    }
  }
  return workbook;
}
export const downloadLaborWorkbook=(state,project,document)=>download(createLaborWorkbook(state,project),`${project}_${state.month}_노임문서.xlsx`,document);
function createWorkerRegistrationSheet(workbook){
  const sheet=workbook.addWorksheet('근로자',{views:[{state:'frozen',ySplit:4}]});
  sheet.columns=WORKER_STATEMENT_COLUMNS.map(({width})=>({width}));
  sheet.mergeCells('A1:H1');
  sheet.mergeCells('A2:H2');
  sheet.getCell('A1').value='근로자 등록 양식';
  sheet.getCell('A1').font={name:'맑은 고딕',size:14,bold:true};
  sheet.getRow(1).height=25;
  sheet.getCell('A2').value='순서까지 복사한 범위는 A5에, 직종부터 복사한 범위는 B5에 붙여넣으세요.';
  sheet.getCell('A2').font={name:'맑은 고딕',size:10,color:{argb:'FF475569'}};
  sheet.getRow(2).height=20;
  sheet.mergeCells('F3:H3');
  sheet.getCell('F3').value='인적사항';

  const font={name:'맑은 고딕',size:10};
  const alignment={horizontal:'center',vertical:'middle',shrinkToFit:true};
  const line={style:'thin',color:{argb:'FF555555'}};
  const dotted={style:'dotted',color:{argb:'FF777777'}};
  const border={top:line,bottom:line,left:line,right:line};
  const jobFill={type:'pattern',pattern:'solid',fgColor:{argb:'FFFBD7B8'}};
  for(const [index,column] of WORKER_STATEMENT_COLUMNS.entries()){
    const number=index+1;
    if(column.top)sheet.getCell(3,number).value=column.top;
    if(column.bottom)sheet.getCell(4,number).value=column.bottom;
    else sheet.mergeCells(3,number,4,number);
    for(const row of [3,4])sheet.getCell(row,number).style={font,alignment,border};
  }
  for(let index=0;index<100;index++){
    const top=5+2*index;
    sheet.getRow(top).height=19;
    sheet.getRow(top+1).height=19;
    for(const [offset,column] of WORKER_STATEMENT_COLUMNS.entries()){
      const number=offset+1;
      if(!column.lowerKey)sheet.mergeCells(top,number,top+1,number);
      const upper=sheet.getCell(top,number),lower=sheet.getCell(top+1,number);
      const style={font,alignment,numFmt:column.key==='sequence'?'0':'@',...(column.key==='job'?{fill:jobFill}:{})};
      upper.style={...style,border:column.lowerKey?{...border,bottom:dotted}:border};
      lower.style={...style,border:column.lowerKey?{...border,top:dotted}:border};
      if(column.key==='sequence')upper.value=index+1;
    }
  }
}
export function createLaborInput(kind){
  const workbook=new ExcelJS.Workbook();
  if(kind==='workers')createWorkerRegistrationSheet(workbook);
  else{
    const columns=workbookView({units:[]},'units').columns;
    const sheet=sheetFor(workbook,'물량',columns,Array.from({length:100},()=>({})),'동·호별 공종 물량 입력 양식');
    sheet.getCell('A2').value='공종별 물량을 입력하세요. 시공상태·팀·이력은 업로드하지 않습니다.';
  }
  return workbook;
}
export const downloadLaborInput=(kind,document)=>download(createLaborInput(kind),kind==='workers'?'근로자_등록양식.xlsx':'골구도_물량양식.xlsx',document);
function inputCellValue(cell){
  const value=cell.formula?cell.result:cell.value;
  if(cell.formula&&value===undefined)throw Error(cell.row+'행 수식에 계산 결과가 없습니다. 엑셀에서 저장한 뒤 업로드하세요.');
  if(value&&typeof value==='object'){
    if(value.richText)return cell.text;
    throw Error(cell.row+'행에는 텍스트 또는 숫자만 입력하세요.');
  }
  return value;
}
export function createWorkbookQuantityExcel({columns,rows},project){
  const workbook=new ExcelJS.Workbook();
  const sheet=sheetFor(workbook,QUANTITY_SHEET_NAME,columns,rows,`${project} · ${QUANTITY_SHEET_NAME}`);
  sheet.getCell('A2').value='동·호는 유지하고 공정별 물량을 입력하세요. 업로드할 때 빈칸은 건너뜁니다.';
  return workbook;
}
export const downloadWorkbookQuantities=(view,project,document)=>
  download(createWorkbookQuantityExcel(view,project),QUANTITY_SHEET_NAME+'.xlsx',document);

export async function readWorkbookQuantities(file,{columns,rows}){
  if(file.size>15*1024*1024)throw Error('15MB 이하의 파일을 업로드하세요.');
  const workbook=new ExcelJS.Workbook();
  await workbook.xlsx.load(new Uint8Array(await file.arrayBuffer()));
  const sheet=workbook.getWorksheet(QUANTITY_SHEET_NAME);
  if(!sheet)throw Error('세대물량DB에서 받은 엑셀 파일을 선택해 주세요.');
  if(sheet.rowCount>15004)throw Error('최대 15,000행까지 업로드할 수 있습니다.');
  const header=new Map();
  sheet.getRow(4).eachCell((cell,col)=>header.set(cell.text.trim(),col));
  if(!header.has('동')||!header.has('호'))throw Error('세대물량DB 엑셀의 동·호 열을 확인해 주세요.');
  const inputs=columns.filter(column=>!column.readonly&&header.has(column.label));
  if(!inputs.length)throw Error('등록된 공정과 일치하는 물량 열이 없습니다.');
  const normalize=(value,suffix)=>String(value??'').trim().replace(suffix,'').trim();
  const unitKey=(building,unit)=>JSON.stringify([normalize(building,/동$/),normalize(unit,/호$/)]);
  const byUnit=new Map(rows.map(row=>[unitKey(row.building,row.unit),row]));
  const seen=new Set(),changes=[];
  for(let index=5;index<=sheet.rowCount;index++){
    const row=sheet.getRow(index);
    const values=inputs.map(column=>[column.key,inputCellValue(row.getCell(header.get(column.label)))])
      .filter(([,value])=>value!=null&&String(value).trim()!=='');
    if(!values.length)continue;
    const key=unitKey(row.getCell(header.get('동')).text,row.getCell(header.get('호')).text);
    const unit=byUnit.get(key);
    if(!unit||seen.has(unit.id))throw Error(index+'행의 동·호가 없거나 중복됩니다.');
    seen.add(unit.id);
    for(const [column,value] of values){
      const quantity=n(value),current=unit[column];
      if(current!==''&&current!=null&&Number(Number(current).toFixed(4))===Number(quantity.toFixed(4)))continue;
      changes.push({id:unit.id,key:column,value:quantity});
    }
  }
  if(!changes.length)throw Error('변경된 물량이 없습니다.');
  return changes;
}
function workerInputText(cell,key){
  if(cell.isMerged&&cell.master!==cell)return '';
  const value=inputCellValue(cell);
  if(Number.isSafeInteger(value)&&['residentId','account','phone'].includes(key)){
    const mask=cell.numFmt?.replace(/["\\]/g,'');
    if(/^0+(?:-0+)*$/.test(mask??''))return customMaskFormat(value,mask);
  }
  return String(value??'').trim();
}
function pairedWorkerFields(offset){
  return WORKER_STATEMENT_COLUMNS.flatMap(({key,lowerKey},index)=>{
    if(key==='sequence')return [];
    const column=index+1+offset;
    return lowerKey?[{key,column},{key:lowerKey,column,lower:true}]:[{key,column}];
  });
}
const payrollWorkerFields=PAYROLL_PERSON_COLUMNS.map(({key,label},index)=>({
  key:({workerId:'name',process:'job'})[key]??key,label,column:index+1,
}));
function readWorkerRows(sheet,fields,{paired=false,statement=false,originalJobColumn=0}={}){
  if(sheet.rowCount>15004)throw Error('최대 15,000행까지 업로드할 수 있습니다.');
  const rows=[],nameColumn=fields.find(field=>field.key==='name').column;
  for(let top=5;top<=sheet.rowCount;top+=paired?2:1){
    const nameCell=sheet.getCell(top,nameColumn);
    if(['소계','합계','총계','계'].includes(nameCell.master.text.replace(/\s+/g,'')))continue;
    const info=fields.map(({key,column,lower})=>{
      const originalJob=key==='job'&&originalJobColumn>0?sheet.getCell(top,originalJobColumn):null;
      const cell=originalJob?.value!=null?originalJob:sheet.getCell(top+(lower?1:0),column);
      return [key,workerInputText(cell,key)];
    });
    const entered=info.filter(([,value])=>value!=='');
    if(!entered.length)continue;
    const worker=Object.fromEntries(statement?entered:info);
    if(!worker.name){
      if(statement&&!worker.residentId)continue;
      throw Error(`${sheet.name} 시트 ${top}행에 성명이 없습니다.`);
    }
    rows.push({id:uid(),...worker});
  }
  return rows;
}
function readPayrollStatements(workbook){
  const rows=[];
  let recognized=false;
  for(const sheet of workbook.worksheets){
    if(sheet.state!=='visible')continue;
    const offset=workerStatementOffset(sheet);
    if(offset!==null){
      recognized=true;
      rows.push(...readWorkerRows(sheet,pairedWorkerFields(offset),{paired:true,statement:true}));
      continue;
    }
    const fields=[1,2,0].map(offset=>{
      const nameFirst=sheet.getCell(4,offset+1).text===payrollWorkerFields[1].label;
      return payrollWorkerFields.map(field=>({
        ...field,column:offset+(nameFirst&&field.column<=2?3-field.column:field.column),
      }));
    }).find(candidate=>candidate.every(({column,label})=>sheet.getCell(4,column).text===label));
    if(fields){
      recognized=true;
      const originalJobColumn=sheet.getRow(4).values.indexOf(ORIGINAL_PAYROLL_JOB_HEADER);
      rows.push(...readWorkerRows(sheet,fields,{statement:true,originalJobColumn}));
    }
  }
  if(!recognized)return null;
  if(!rows.length)throw Error('일용노무비명세서에 등록할 근로자 인적사항이 없습니다.');
  return rows;
}
export async function readLaborInput(file,kind,report){
  if(!['workers','units'].includes(kind))throw Error('이 화면에서는 업로드할 수 없습니다.');
  if(file.size>15*1024*1024)throw Error('15MB 이하의 파일을 업로드하세요.');
  const bytes=await file.arrayBuffer();
  report?.(35,'엑셀 시트와 양식을 확인하고 있습니다.');
  const workbook=new ExcelJS.Workbook();
  // Personal details are stored in the upper-left cell of each merged range.
  // Skip rebuilding the sheet layout, including thousands of merged attendance cells.
  const options=kind==='workers'?{ignoreNodes:['mergeCells','dataValidations','conditionalFormatting','extLst']}:undefined;
  await workbook.xlsx.load(new Uint8Array(bytes),options);
  report?.(65,'엑셀에 입력된 정보를 읽고 있습니다.');
  const sheet=workbook.getWorksheet(kind==='workers'?'근로자':'물량');
  if(kind==='workers'){
    const offset=sheet?workerStatementOffset(sheet):null;
    if(offset!==null)return readWorkerRows(sheet,pairedWorkerFields(offset),{paired:true});
    if(!sheet||WORKER_COLUMNS.some(({label},index)=>sheet.getCell(4,index+1).text!==label)){
      const workers=readPayrollStatements(workbook);
      if(workers)return workers;
      if(!sheet)throw Error('근로자 등록 양식 또는 일용노무비명세서를 업로드하세요.');
    }
  }
  if(!sheet)throw Error('시스템에서 내려받은 물량 양식을 사용하세요.');
  if(sheet.rowCount>15004)throw Error('최대 15,000행까지 업로드할 수 있습니다.');
  const columns=kind==='workers'?WORKER_COLUMNS:workbookView({units:[]},'units').columns;
  columns.forEach((c,i)=>{if(sheet.getCell(4,i+1).text!==c.label)throw Error('양식의 열 이름이나 순서를 변경하지 마세요: '+c.label);});
  const rows=[];for(let r=5;r<=sheet.rowCount;r++){const row={id:uid()};let any=false;columns.forEach((c,i)=>{const value=inputCellValue(sheet.getCell(r,i+1));if(value!=null&&value!=='')any=true;row[c.key]=c.numeric&&value!=null&&value!==''?n(value):value==null?'':String(value);});if(!any)continue;
    if(kind==='workers'&&!row.name.trim())throw Error(r+'행: 성명이 없습니다.');
    if(kind==='units'){if(!row.building||!row.unit)throw Error(r+'행: 동과 호를 입력하세요.');row.quantities=Object.fromEntries(PROCESS_STANDARDS.map(p=>[p.code,row[p.code]]));row.status={};row.teams={};PROCESS_STANDARDS.forEach(p=>delete row[p.code]);}
    rows.push(row);
  }return rows;
}
