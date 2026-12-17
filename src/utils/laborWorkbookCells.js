import {LABOR_WORKBOOK_TABS,workbookView} from './laborWorkbookViews.js';
import {constructionTeamIdsInUse,monthDays,n,payrollWorkDays,syncLinkedLaborCurrent} from './laborWorkbook.js';
import {PAYROLL_FIRST_ROW,PAYROLL_LAYOUT_VERSION,PAYROLL_DEDUCTION_COLUMN_INDEX,SPLIT_LAYOUT_VERSION,SPLIT_OTHER_DEDUCTION_COLUMN_INDEX,PROCESS_REPORT_LAYOUT_VERSION,LEDGER_LAYOUT_VERSION,LEDGER_PROGRESS_COLUMN_INDEX,workbookLayout,worksheetCellAddress,worksheetExtraGeometry} from './laborWorkbookLayout.js';
import {MIN_PAYROLL_ROWS,patchSplitTemplate} from './laborWorkbookEntry.js';
import {evaluateExpression,remapFormulaColumns,splitReference} from './workbookExpression.js';
import {workbookFormulaErrorCode,workbookWarningText} from './workbookWarning.js';
import {extraExtent,extraInputValue,extraKey} from './workbookExtras.js';
import {parseInsertAddress} from './laborWorkbookInsert.js';

export const cellId=(sheet,row,key)=>JSON.stringify([sheet,String(row),key]);
export const workbookMonths=state=>[...new Set([...Object.keys(state.costs),...Array.from({length:12},(_,i)=>state.month.slice(0,4)+'-'+String(i+1).padStart(2,'0'))])].sort();
export function formulaEntries(state){return state.cellFormulas?.month===state.month?state.cellFormulas.entries||[]:[];}
const carriedPayrollFields=new Set(['id','workerId','process','rate','days']);
export function isPayrollCarryoverCandidate(row){
  return !!row.id&&!!row.workerId&&Array.isArray(row.days)&&row.days.length===0&&
    Object.keys(row).every(key=>carriedPayrollFields.has(key));
}
export function removeUntouchedPayrollCarryover(state,previous){
  const archivedRows=new Map(previous.payroll.map(row=>[row.id,row]));
  const annotatedRows=new Set(formulaEntries(state).filter(cell=>['payroll','split'].includes(cell.sheet)).map(cell=>String(cell.row)));
  const changedFormats=Object.entries(state.formats??{}).filter(([key,value])=>
    (key.startsWith('payroll:')||key.startsWith('split:'))&&JSON.stringify(value)!==JSON.stringify(previous.formats?.[key]));
  const payroll=state.payroll.filter(row=>{
    if(!isPayrollCarryoverCandidate(row))return true;
    const archived=archivedRows.get(row.id);
    if(!archived||row.workerId!==archived.workerId||(row.process??null)!==(archived.process??null)||(row.rate??null)!==(archived.rate??null))return true;
    return Object.hasOwn(state.split??{},row.id)||annotatedRows.has(String(row.id))||changedFormats.some(([key])=>
      key.startsWith('payroll:'+row.id+':')||key.startsWith('split:'+row.id+':'));
  });
  return payroll.length===state.payroll.length?state:{...state,payroll};
}
export function removeWorkbookRows(state,sheet,ids){
  if(!ids.size)return state;
  state[sheet]=state[sheet].filter(row=>!ids.has(String(row.id)));
  if(sheet==='payroll')for(const payment of state.payments){
    if(payment.payrollLinks)payment.payrollLinks=payment.payrollLinks.filter(link=>!ids.has(String(link.payrollId)));
  }
  if(state.cellFormulas)state.cellFormulas.entries=formulaEntries(state).filter(cell=>cell.sheet!==sheet||!ids.has(String(cell.row)));
  return state;
}
export function pruneEmptyConstructionTeams(state,used=constructionTeamIdsInUse(state)){
  const blankIds=new Set(state.teams.filter(team=>!used.has(team.id)&&!String(team.process??'').trim()&&!String(team.name??'').trim()).map(team=>String(team.id)));
  return removeWorkbookRows(state,'teams',blankIds);
}
export function canonicalCell(sheet,row,key){
  if(sheet==='split'&&/^(expenses|adjustments):/.test(String(row))){const i=row.indexOf(':');return {sheet:row.slice(0,i),row:row.slice(i+1),key:key==='process'?'category':key};}
  return {sheet,row:String(row),key};
}
function inputSlot(state,sheet,row,key,create=false,payrollIndex){
  ({sheet,row,key}=canonicalCell(sheet,row,key));
  const ensure=(obj,k)=>create?(obj[k]??={}):obj[k];
  let object,field=key;
  if(sheet.startsWith('construction:')){const item=state.units.find(r=>String(r.id)===row);field=sheet.split(':')[1];const group=key==='team'?'teams':'status';object=item&&(create?(item[group]??={}):item[group]);}
  else if(sheet==='ledger')object=ensure(state.ledger,row);
  else if(sheet==='split')object=ensure(state.split,row);
  else if(sheet==='cost'){
    if(key==='label')object=state.costLabels;
    else if(['initial','changed'].includes(key)){state.costPlan||={initial:{},changed:{}};object=state.costPlan[key];}
    else object=ensure(state.costs,key);
    field=row;
  }else if(sheet==='allocations'){
    const item=state.basis.find(r=>String(r.id)===row);field=item?.['process_'+key.slice(-1)];object=ensure(state.allocations,row);
  }else{
    const rows=sheet==='quantity'?state.quantitySheet?.rows:state[sheet];
    object=sheet==='payroll'&&payrollIndex?payrollIndex.get(row):rows?.find?.(r=>String(r.id)===row);
    if(sheet==='payroll'&&key.startsWith('day')){if(object){if(create)object.days||=[];object=object.days;}field=Number(key.slice(3));}
    else if(sheet==='units'&&key.startsWith('P'))object=object&&(create?(object.quantities??={}):object.quantities);
  }
  return {object,field};
}
export function rawCell(state,sheet,row,key,payrollIndex){
  const {object,field}=inputSlot(state,sheet,row,key,false,payrollIndex);
  return object?.[field];
}
function put(state,sheet,row,key,value,payrollIndex){
  const {object,field}=inputSlot(state,sheet,row,key,true,payrollIndex);
  if(!object||field==null)throw Error('입력 셀을 찾을 수 없습니다.');
  object[field]=value;
}
export function cellFormula(state,sheet,row,key){const c=canonicalCell(sheet,row,key);return formulaEntries(state).find(f=>cellId(f.sheet,f.row,f.key)===cellId(c.sheet,c.row,c.key))?.expression;}
export function withCellFormulas(state,sheet,rows){
  const byRow=new Map();
  for(const entry of formulaEntries(state)){
    const splitExpense=sheet==='split'&&['expenses','adjustments'].includes(entry.sheet);
    if(entry.sheet!==sheet&&!splitExpense)continue;
    const row=splitExpense?entry.sheet+':'+entry.row:String(entry.row);
    const key=splitExpense&&entry.key==='category'?'process':entry.key;
    if(!byRow.has(row))byRow.set(row,new Map());
    byRow.get(row).set(key,entry.expression);
  }
  return rows.map(row=>{
    const formulas=byRow.get(String(row.id));
    if(!formulas)return row;
    return {...row,_formulas:Object.fromEntries([...formulas].filter(([key,expression])=>expression&&Object.hasOwn(row,key)))};
  });
}

export function sheetCells(state,sheet){
  const view=workbookView(state,sheet,workbookMonths(state));
  const layout=workbookLayout(sheet,view.columns,state.month),addresses=new Map(),bindings=new Map();
  view.rows.forEach((row,i)=>layout.allPhysicalColumns.forEach(p=>p.columns.forEach(column=>{
    const address=worksheetCellAddress(layout,p,i,column.key);
    const binding={sheet,row:String(row.id),key:column.key,column,display:row,address};
    addresses.set(address,binding);bindings.set(cellId(sheet,row.id,column.key),binding);
  })));
  const geometry=worksheetExtraGeometry(layout,view.rows);
  const lastRow=Math.max(1,geometry.lastRow);
  const extendedLastRow=lastRow+extraExtent(state.extraCells?.[sheet]??{},geometry.columnCount).rows;
  return {view,layout,geometry,addresses,bindings,lastRow,extendedLastRow};
}

const payrollSheetNames=['payroll','2.일용노무비명세서','일용노무비명세서'];
function upgradePayrollAssignmentColumns(state){
  const pairedColumns=state.payrollLayoutVersion===2;
  const lastRow=PAYROLL_FIRST_ROW-1+2*Math.max(MIN_PAYROLL_ROWS,state.payroll.length+1);
  const shift=(expression,context)=>remapFormulaColumns(expression,({sheet,column,row,range})=>{
    if(!payrollSheetNames.includes(sheet??context))return null;
    if(!pairedColumns)return {column:column+1};
    if(row>lastRow)return null; // Keep the addresses of user-entered cells below the form.
    if(!range&&row>=PAYROLL_FIRST_ROW&&column<2){
      // The two previous classification cells are now displayed as one value.
      const render=ref=>{
        const open=`FIND("(",${ref})`;
        return column===0?`IFERROR(LEFT(${ref},${open}-1),${ref}&"")`:
          `IFERROR(MID(${ref},${open}+1,LEN(${ref})-${open}-1),"")`;
      };
      return {column:0,render};
    }
    return {column:Math.max(0,column-1)};
  });
  if(state.cellFormulas?.entries){
    state.cellFormulas={...state.cellFormulas,entries:state.cellFormulas.entries.map(entry=>
      ({...entry,expression:shift(entry.expression,entry.context??entry.sheet)}))};
  }
  if(state.extraCells?.payroll){
    const payroll=Object.fromEntries(Object.entries(state.extraCells.payroll).map(([key,entry])=>{
      let parts;
      try{parts=JSON.parse(key);}catch{return [key,entry];}
      if(!Array.isArray(parts))return [key,entry];
      const [side,row,column]=parts;
      const address=!pairedColumns&&side==='bottom'&&Number.isInteger(column)?JSON.stringify([side,row,column+1]):key;
      return [address,typeof entry?.value==='string'&&entry.value.startsWith('=')?{...entry,value:shift(entry.value,'payroll')}:entry];
    }));
    state.extraCells={...state.extraCells,payroll};
  }
}

function shiftWorksheetTail(state,sheetId,sheetNames,insertedColumn,shiftBy){
  const shift=(expression,context)=>remapFormulaColumns(expression,({sheet,column})=>
    sheetNames.includes(sheet??context)&&column>=insertedColumn?{column:column+shiftBy}:null);
  if(state.cellFormulas?.entries){
    state.cellFormulas={...state.cellFormulas,entries:state.cellFormulas.entries.map(entry=>
      ({...entry,expression:shift(entry.expression,entry.context??entry.sheet)}))};
  }
  if(state.extraCells){
    state.extraCells=Object.fromEntries(Object.entries(state.extraCells).map(([sheet,cells])=>[
      sheet,Object.fromEntries(Object.entries(cells??{}).map(([key,entry])=>{
        let address=key,format=entry?.format;
        if(sheet===sheetId){
          // Right-hand cells are relative to the form. Only cells below it have absolute columns.
          const bottom=key.match(/^\["bottom",(\d+),(\d+)\]$/);
          if(bottom){
            const row=Number(bottom[1]),column=Number(bottom[2]);
            const mergeWidth=Number(format?.mergeWidth)||1;
            if(column>=insertedColumn)address=JSON.stringify(['bottom',row,column+shiftBy]);
            else if(column+mergeWidth>insertedColumn)format={...format,mergeWidth:mergeWidth+shiftBy};
          }
        }
        const value=shift(entry?.value,sheet);
        return [address,value===entry?.value&&format===entry?.format?entry:{...entry,value,...(format&&{format})}];
      })),
    ]));
  }
}
export function upgradePayrollWorksheet(state){
  if((state.payrollLayoutVersion??0)>=PAYROLL_LAYOUT_VERSION)return state;
  if((state.payrollLayoutVersion??0)<3)upgradePayrollAssignmentColumns(state);
  shiftWorksheetTail(state,'payroll',payrollSheetNames,PAYROLL_DEDUCTION_COLUMN_INDEX,1);
  state.payrollLayoutVersion=PAYROLL_LAYOUT_VERSION;
  return state;
}

export function upgradeProcessReportWorksheet(state){
  if(state.processReportLayoutVersion>=PROCESS_REPORT_LAYOUT_VERSION)return state;
  const previousLayout=state.processReportLayoutVersion??0;
  shiftWorksheetTail(state,'process',['process','공종별집계표','4.공종별집계표'],10+previousLayout,PROCESS_REPORT_LAYOUT_VERSION-previousLayout);
  state.processReportLayoutVersion=PROCESS_REPORT_LAYOUT_VERSION;
  return state;
}

export function upgradeWorkbookWorksheetLayouts(state){
  upgradePayrollWorksheet(state);
  upgradeProcessReportWorksheet(state);
  if((state.ledgerLayoutVersion??0)<LEDGER_LAYOUT_VERSION){
    shiftWorksheetTail(state,'ledger',['ledger','내역서','1.내역서'],LEDGER_PROGRESS_COLUMN_INDEX,1);
    state.ledgerLayoutVersion=LEDGER_LAYOUT_VERSION;
  }
  if((state.splitLayoutVersion??0)<SPLIT_LAYOUT_VERSION){
    shiftWorksheetTail(state,'split',['split','노임분할표','3.노임분할표'],SPLIT_OTHER_DEDUCTION_COLUMN_INDEX,1);
    state.splitLayoutVersion=SPLIT_LAYOUT_VERSION;
  }
  return state;
}

const payrollDayKeys=Array.from({length:31},(_,i)=>'day'+i);
const legacyPayrollFormulaKeys=['rate','income','resident','pension','health','care','employment','meal','construction',...payrollDayKeys];

export function recalculateWorkbook(state,{linkedItems}={}){
  calculateWorkbookFormulas(state);
  if(!syncLinkedLaborCurrent(state,linkedItems)||!formulaEntries(state).length)return state;
  const linkedItemCount=Object.values(state.ledger).filter(entry=>entry.autoLaborCurrent!==undefined).length;
  for(let pass=0;pass<=linkedItemCount;pass++){
    calculateWorkbookFormulas(state);
    if(!syncLinkedLaborCurrent(state,linkedItems))return state;
  }
  throw Error('연결 노무비와 자동 반영할 금회기성이 서로 참조합니다. 연결액이나 금회기성 수식을 확인해 주세요.');
}

// All formula results remain numeric in the business snapshot, so totals and the
// server's month-close calculation use the same values. Expressions are separate.
function calculateWorkbookFormulas(state){
  upgradeWorkbookWorksheetLayouts(state);
  if(state.cellFormulas?.month!==state.month)state.cellFormulas={month:state.month,entries:[]};
  // Migrate arithmetic formulas saved by the earlier payroll implementation.
  for(const row of state.payroll){
    for(const key of legacyPayrollFormulaKeys){
      const day=key.startsWith('day')?Number(key.slice(3)):null;
      const value=day===null?row[key]:row.days?.[day];
      if(typeof value!=='string'||!value.startsWith('='))continue;
      if(!cellFormula(state,'payroll',row.id,key))state.cellFormulas.entries.push({sheet:'payroll',row:String(row.id),key,expression:value});
      const result=evaluateExpression(value);
      if(day===null)row[key]=result;
      else row.days[day]=result;
    }
  }
  const entries=formulaEntries(state);
  if(entries.length)workbookFormulaReferences(state,{recalculate:true}).calculate();
  return state;
}

export function workbookFormulaReferences(state,{recalculate=false}={}){
  const entries=formulaEntries(state);
  const payrollIndex=new Map(state.payroll.map(row=>[String(row.id),row]));
  const daysInMonth=monthDays(state.month);
  const formulas=new Map(entries.map(f=>[cellId(f.sheet,f.row,f.key),f])),results=new Map(),visiting=new Set(),layouts=new Map();
  const sheets=['ledger','payroll','split','expenses','adjustments','process','allocations','cost','workers','units','quantity','specialFloors','teams','payments'];
  const names=new Map([['1.내역서','ledger'],['2.일용노무비명세서','payroll'],['3.노임분할표','split'],['4.공종별집계표','process'],['5.매입매출투입현황','cost'],['근로자DB','workers'],['00.근로자DB','workers'],['노임분할표_경비','expenses'],['노임분할표_공제분','adjustments'],['복합공종 배분','allocations'],['00.골구도물량DB','units'],['00.특수층설정','specialFloors'],['00.시공팀DB','teams'],['00.노무지급작성','payments']]);
  for(const [id,label] of LABOR_WORKBOOK_TABS)if(sheets.includes(id))names.set(label,id);
  function layout(sheet){if(!layouts.has(sheet))layouts.set(sheet,sheetCells(state,sheet));return layouts.get(sheet);}
  function resolveSheet(f,name){
    const sheet=name?(names.get(name)||name):(f.context||f.sheet);
    if(!sheets.includes(sheet))throw Error('#REF! 시트를 찾을 수 없습니다: '+sheet);
    return sheet;
  }
  function resolveFormula(f){
    if(!recalculate)return rawCell(state,f.sheet,f.row,f.key,payrollIndex)??null;
    const id=cellId(f.sheet,f.row,f.key);if(results.has(id))return results.get(id);
    if(visiting.has(id))throw Error('#CYCLE! 순환 참조입니다.');if(visiting.size>150)throw Error('#LIMIT!');
    visiting.add(id);
    let emptyWorkDays=false;
    try{const result=evaluateExpression(f.expression,(ref,specifiedSheet)=>{
      const parsed=splitReference(ref);
      const sheet=resolveSheet(f,specifiedSheet||parsed.sheet);
      const value=read(sheet,parsed.address,f.fullWorksheet===true);
      if(value===0&&sheet==='payroll'&&f.sheet===sheet&&f.key==='rate'){
        const input=layout(sheet).addresses.get(parsed.address);
        if(input?.key==='workDays'&&input.row===String(f.row))emptyWorkDays=true;
      }
      return value;
    },{scalar:true,columnRangeEnd:name=>{
      const geometry=layout(resolveSheet(f,name));
      return f.fullWorksheet?geometry.extendedLastRow:geometry.lastRow;
    }});
      // Keep typed references within recalculation. The stored payroll values remain numeric.
      const value=typeof result==='string'?Number(result.replaceAll(',','')):Number(result);
      if(!Number.isFinite(value))throw Error('#VALUE!');
      if(Math.abs(value)>1e15)throw Error('#NUM!');
      const binding=layout(f.sheet).bindings.get(id);
      if(!binding||binding.display._placeholder)throw Error('#REF! 수식이 입력된 행이 삭제되었습니다.');
      if(binding.display._footer)throw Error('합계 행의 수식은 수정할 수 없습니다.');
      if(binding.column.min!=null&&value<binding.column.min)throw Error(binding.column.label+': '+binding.column.min+' 이상 입력하세요.');
      put(state,f.sheet,f.row,f.key,value,payrollIndex);results.set(id,result);return result;
    }catch(error){
      const code=workbookFormulaErrorCode(error);
      if(code&&!error.workbookCell)error.workbookCell={
        sheet:f.sheet,rowId:String(f.row),key:f.key,code,expression:f.expression,
        detail:code==='#DIV/0!'&&emptyWorkDays?'출역 합계가 0이라 단가를 계산할 수 없습니다.':workbookWarningText(error.message),
      };
      throw error;
    }finally{visiting.delete(id);}
  }
  function dependencies(b){
    const {sheet,row,key}=b;
    const same=keys=>entries.filter(f=>f.sheet===sheet&&f.row===row&&(!keys||keys.includes(f.key)));
    if(sheet==='payroll'){
      const days=payrollDayKeys,base=[...days,'rate'];
      const dep={workDays:days,gross:base,income:base,resident:[...base,'income'],pension:base,health:base,care:[...base,'health'],employment:base,deduction:[...base,'income','resident','pension','health','care','employment','meal','construction'],net:[...base,'income','resident','pension','health','care','employment','meal','construction']};
      return same(dep[key]||[]);
    }
    if(sheet==='ledger'){
      const amountDependencies=['previous','previousAmount','current'];
      const keys=({previousAmount:['previous'],currentAmount:['current'],cumulative:['previous','current'],cumulativeAmount:amountDependencies,remaining:['previous','current'],remainingAmount:amountDependencies,progressRate:amountDependencies})[key]||[];
      if(!b.display._footer)return same(keys);
      if(!Object.hasOwn(b.display,key))return [];
      return entries.filter(f=>f.sheet===sheet&&(f.key===key||keys.includes(f.key)));
    }
    if(sheet==='expenses'||sheet==='adjustments'||sheet==='payments')return same().filter(f=>f.key!==key);
    if(sheet==='split'&&key==='amount')return entries.filter(f=>f.sheet==='payroll'&&f.row===row);
    if(sheet==='split'&&key==='otherDeduction')return [];
    if(sheet==='split'){
      const total=b.display._subtotal||b.display._footer&&key==='payout';
      return entries.filter(f=>(f.sheet==='payroll'&&(total||f.row===row))||(f.sheet==='split'&&(total||f.row===row))||(['expenses','adjustments'].includes(f.sheet)&&total));
    }
    if(sheet==='process'){
      if(key==='paymentGap')return [...dependencies({...b,key:'laborPaymentAmount'}),...dependencies({...b,key:'constructionPaymentAmount'})];
      if(key==='constructionPaymentAmount'){
        const ids=new Set(state.payments.filter(item=>b.display._footer||item.process===b.display.code).map(item=>String(item.id)));
        return entries.filter(f=>f.sheet==='payments'&&ids.has(f.row));
      }
      const directIds=new Set(['spent','remaining','actualDifference','ratio','laborPaymentAmount'].includes(key)?state.payroll.filter(item=>
        item.directLabor&&(b.display._footer||item.directLabor.costProcess===b.display.code)).map(item=>String(item.id)):[]);
      return entries.filter(f=>['ledger','expenses'].includes(f.sheet)||(['payroll','split'].includes(f.sheet)&&directIds.has(f.row)));
    }
    if(sheet==='allocations')return same().filter(f=>f.key!==key);
    if(sheet==='cost'){
      const needed=new Set(),seen=new Set();let posted=false;
      const groups={17:[5,16],20:[18,19],24:[21,23],29:[25,28],42:[30,41],45:[43,44]};
      function collect(r,k){const token=cellId('cost',r,k);if(seen.has(token))return;seen.add(token);
        if(k==='remaining'){collect(r,'changed');collect(r,'total');return;}
        if(k==='total'){for(const m of workbookMonths(state))collect(r,m);return;}
        if(Number(r)===49){for(const m of workbookMonths(state).filter(m=>m<=k))collect(48,m);return;}
        const g=groups[r];if(g){for(let i=g[0];i<=g[1];i++)collect(i,k);return;}
        if(Number(r)===46){for(const i of [20,24,29,42,45])collect(i,k);return;}
        if(Number(r)===48){collect(5,k);collect(46,k);return;}
        if(k===state.month&&[18,19,25,26,27,28].includes(Number(r)))posted=true;
        else needed.add(token);
      }
      collect(row,key);
      return entries.filter(f=>needed.has(cellId(f.sheet,f.row,f.key))||(posted&&['ledger','payroll','split','expenses','adjustments','payments'].includes(f.sheet)));
    }
    return [];
  }
  function readExtra(sheet,address,geometry){
    const cells=state.extraCells?.[sheet];
    if(!cells)return null;
    const point=parseInsertAddress(address);
    if(!point)return null;
    const key=extraKey(point.row,point.column,geometry),entry=cells[key];
    if(!entry)return null;
    if(!entry.value?.startsWith('=')||entry.format?.numberFormat==='text')return extraInputValue(entry);
    const id=cellId(sheet,key,'extra');
    if(results.has(id))return results.get(id);
    if(visiting.has(id))throw Error('#CYCLE! 순환 참조입니다.');
    if(visiting.size>150)throw Error('#LIMIT!');
    visiting.add(id);
    try{
      const value=evaluateExpression(entry.value,(ref,specifiedSheet)=>{
        const parsed=splitReference(ref);
        return read(resolveSheet({sheet},specifiedSheet||parsed.sheet),parsed.address,true);
      },{scalar:true,columnRangeEnd:name=>layout(resolveSheet({sheet},name)).extendedLastRow});
      results.set(id,value);
      return value;
    }finally{visiting.delete(id);}
  }
  function read(sheet,address,includeExtras){
    const {addresses,geometry}=layout(sheet);
    const b=addresses.get(address);
    if(!b)return includeExtras?readExtra(sheet,address,geometry):null;
    if(b.display._placeholder)return null;
    if(sheet==='payroll'&&b.key==='process'&&b.display.laborAssignment)return b.display.process;
    const c=canonicalCell(sheet,b.row,b.key),id=cellId(c.sheet,c.row,c.key),f=formulas.get(id);
    const settlement=sheet==='split'&&c.sheet==='split'?b.display.settlementByCategory?.[b.key]:0;
    if(f){
      const value=resolveFormula(f);
      return settlement?n(value)+settlement:value;
    }
    const input=rawCell(state,c.sheet,c.row,c.key,payrollIndex);
    if(settlement)return n(input)+settlement;
    if(!b.column.readonly&&input!==undefined&&input!=='')return input;
    if(!b.column.readonly&&b.column.numeric&&!b.column.formula&&b.key!=='previousAmount')return null;
    if(recalculate)for(const dependency of dependencies(b))resolveFormula(dependency);
    if(sheet==='payroll'&&b.key==='workDays')return payrollWorkDays(payrollIndex.get(b.row),daysInMonth);
    const projection=sheet==='payroll'?{...state,payroll:[payrollIndex.get(b.row)].filter(Boolean)}:state;
    const row=workbookView(projection,sheet,workbookMonths(state),{template:sheet!=='payroll'}).rows.find(r=>String(r.id)===b.row);
    const value=row?.[b.key];return value===''?null:value??null;
  }
  return {
    read:(name,address,includeExtras=true)=>read(resolveSheet({},name),splitReference(address).address,includeExtras),
    lastRow:name=>layout(resolveSheet({},name)).extendedLastRow,
    sheetName:sheet=>sheets.includes(sheet)?LABOR_WORKBOOK_TABS.find(([id])=>id===sheet)?.[1]??sheet:undefined,
    calculate(){for(const formula of entries)resolveFormula(formula);},
  };
}

function validateRemainingPayrollAttendance(state,previousAttendance){
  if(!previousAttendance?.size)return;
  const daysInMonth=monthDays(state.month);
  const rateFormulas=new Set(formulaEntries(state).filter(f=>f.sheet==='payroll'&&f.key==='rate').map(f=>String(f.row)));
  const blocked=[];
  for(const row of state.payroll){
    const id=String(row.id),address=previousAttendance.get(id);
    if(!address||(!rateFormulas.has(id)&&n(row.rate)===0))continue;
    const days=payrollWorkDays(row,daysInMonth);
    if(days<=0)blocked.push({id,address});
  }
  if(!blocked.length)return;
  const addresses=blocked.slice(0,6).map(row=>row.address).join(', ')+(blocked.length>6?' 외 '+(blocked.length-6)+'곳':'');
  const error=Error('일용노무비명세서 '+addresses+'에 노무비 단가 값이나 수식이 있습니다.\n출역은 한 칸 이상 남겨 주세요. 모두 지우려면 해당 행의 단가 값 또는 수식도 지워 주세요.');
  error.attendanceRows=new Set(blocked.map(row=>row.id));
  throw error;
}

export function patchWorkbookCells(state,sheet,changes){
  upgradeWorkbookWorksheetLayouts(state);
  if(state.cellFormulas?.month!==state.month)state.cellFormulas={month:state.month,entries:[]};
  const payroll=sheet==='payroll'?state.payroll:null;
  const view=payroll?workbookView({...state,payroll:[]},sheet,[state.month],{template:false}):workbookView(state,sheet,workbookMonths(state));
  const payrollIndex=payroll&&new Map(payroll.map(row=>[String(row.id),row]));
  const attendanceEdits=payroll?new Set(changes.filter(({key})=>/^day\d+$/.test(key)).map(({id})=>String(id))):null;
  const daysInMonth=monthDays(state.month);
  const previousAttendance=attendanceEdits?.size?new Map(payroll.flatMap((row,index)=>{
    if(!attendanceEdits.has(String(row.id))||!(payrollWorkDays(row,daysInMonth)>0))return [];
    const first=PAYROLL_FIRST_ROW+2*index;
    return [[String(row.id),first+'~'+(first+1)+'행']];
  })):null;
  const createdRows=new Map(),numericKeys=new Set(view.columns.filter(c=>c.numeric).map(c=>c.key));
  const changedFormulaIds=new Set(),newFormulas=new Map();
  const footerIds=new Set(view.rows.filter(row=>row._footer).map(row=>String(row.id)));
  const splitRows=sheet==='split'?new Map(view.rows.map(row=>[String(row.id),row])):null;
  const splitColumns=splitRows&&new Map(view.columns.map(column=>[column.key,column]));
  for(const change of changes){
    let {id:row,key,value}=change;
    if(footerIds.has(String(row)))continue;
    if(splitRows){
      const display=splitRows.get(String(row)),column=splitColumns.get(key);
      if(!display||display._readonly||!column||column.readonly||(column.canEdit&&!column.canEdit(display)))continue;
    }
    if(createdRows.has(row))row=createdRows.get(row);
    if(sheet==='split'&&String(row).startsWith('__blank:')){
      const source=row.split(':')[1],before=new Set(state[source]?.map(r=>r.id));
      patchSplitTemplate(state,[{id:row,key,value:typeof value==='string'&&value.startsWith('=')?0:value}]);
      const created=state[source]?.find(r=>!before.has(r.id));if(!created)continue;const original=row;row=source+':'+created.id;createdRows.set(original,row);
    }
    const c=canonicalCell(sheet,row,key),id=cellId(c.sheet,c.row,c.key);
    if(c.sheet==='ledger'&&c.key==='current'&&state.ledger[c.row])delete state.ledger[c.row].autoLaborCurrent;
    changedFormulaIds.add(id);
    newFormulas.delete(id);
    if(numericKeys.has(key)&&typeof value==='string'&&value.trim().startsWith('=')){
      // Older saved formulas used the form bounds. Re-entered formulas can use the entire worksheet.
      newFormulas.set(id,{...c,context:sheet,expression:value.trim(),fullWorksheet:true});
      if(typeof rawCell(state,c.sheet,c.row,c.key,payrollIndex)!=='number')put(state,c.sheet,c.row,c.key,0,payrollIndex);
    }else put(state,c.sheet,c.row,c.key,value,payrollIndex);
  }
  state.cellFormulas.entries=state.cellFormulas.entries.filter(f=>!changedFormulaIds.has(cellId(f.sheet,f.row,f.key)));
  state.cellFormulas.entries.push(...newFormulas.values());
  try{recalculateWorkbook(state);}
  catch(error){
    if(error.message==='#DIV/0!')validateRemainingPayrollAttendance(state,previousAttendance);
    throw error;
  }
  validateRemainingPayrollAttendance(state,previousAttendance);
  return state;
}
