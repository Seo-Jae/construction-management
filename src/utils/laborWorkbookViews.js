import {payrollTemplateRows,splitTemplateRows,splitTeamPaymentRows} from './laborWorkbookEntry.js';
import { PAYROLL_ASSIGNMENT_COLUMN } from './laborWorkbookLayout.js';
import { PROCESS_STANDARDS } from '../config/laborStatementStandards.js';
import {monthlyLaborPaymentGroups} from './laborPaymentReview.js';
import {QUANTITY_SHEET_NAME,workbookQuantitySheet} from './laborWorkbookQuantities.js';
import { workerDetails,ledgerRows,ledgerProgressRate,payrollRows,splitRows,laborCostProcesses,combinedLaborProcess,processRows,costRows,visibleCostMonths,paymentResult,constructionRows,otherPayout,monthDays,sum } from './laborWorkbook.js';
export const LABOR_WORKBOOK_TABS=[
  ['contract','계약·실행내역'],
  ['cost','매입매출투입현황'],
  ['process','공종별집계표',{alwaysVisible:true}],
  ['split','노임분할표'],
  ['payroll','일용노무비명세서'],
  ['ledger','내역서'],
  ['construction','공종별시공현황'],
  ['workers','근로자DB'],
  ['quantity',QUANTITY_SHEET_NAME,{alwaysVisible:true}],
];
export const PROCESS_OPTIONS=PROCESS_STANDARDS.map(p=>({value:p.code,label:p.code+' · '+p.label}));
export const CONSTRUCTION_TEAM_COLORS=[
  ['#2563eb','파랑'],['#16a34a','초록'],['#d97706','주황'],['#9333ea','보라'],
  ['#db2777','분홍'],['#0891b2','청록'],['#dc2626','빨강'],['#b45309','갈색'],
  ['#ca8a04','황금색'],['#65a30d','연두'],['#0f766e','진한 청록'],['#15803d','진한 초록'],
  ['#1e3a8a','남색'],['#0284c7','하늘색'],['#4338ca','쪽색'],['#7e22ce','진한 보라'],
  ['#c2410c','다홍'],['#be123c','장미색'],['#881337','와인색'],['#64748b','회색'],
].map(([value,label])=>({value,label}));
const col=(key,label,extra={})=>({key,label,width:120,...extra});
const num=(key,label,extra={})=>col(key,label,{numeric:true,min:0,...extra});
const calc=(key,label,formula,extra)=>num(key,label,{readonly:true,formula,...extra});
const totalRow=values=>({id:'print-footer',_readonly:true,_footer:true,...values});
const ledgerTotalKeys=['budget','previousAmount','currentAmount','cumulativeAmount','remainingAmount'];
const costAmountFormat={numberFormat:'accounting',symbol:'',negativeStyle:'red-minus'};
function ledgerWorksheetRows(state,template){
  const rows=ledgerRows(state);
  if(!template)return rows;
  const amounts=Object.fromEntries(ledgerTotalKeys.map(key=>[key,sum(rows,key)]));
  return [...rows,totalRow({item_name:'합계',...amounts,progressRate:ledgerProgressRate(amounts.budget,amounts.remainingAmount)})];
}
function payrollWorksheetRows(state,template){
  const rows=template?payrollTemplateRows(state):payrollRows(state);
  const itemIds=template&&new Set(state.basis.map(row=>row.id));
  const teamPayrollIds=template&&new Set(state.payments.flatMap(payment=>
    (payment.payrollLinks??[]).filter(link=>link.amount>0&&itemIds.has(link.itemId)).map(link=>link.payrollId)));
  return rows.map(row=>{
    const {cost}=laborCostProcesses(row.directLabor);
    const laborAssignment=combinedLaborProcess(row.directLabor)||cost||'';
    const days=Object.fromEntries(Array.from({length:31},(_,i)=>['day'+i,row.days?.[i]??'']));
    const assignment=row.directLabor;
    const isLinked=template&&(teamPayrollIds.has(row.id)||
      assignment?.posting==='linked'&&assignment.ledgerLinks?.some(link=>itemIds.has(link.itemId)));
    const laborPosting=isLinked?'연결됨':assignment?.posting==='outside'?'별도 집행':assignment?'미확인':'';
    return {...row,...days,gross:row.statementTotal,laborAssignment,...(cost&&{
      process:cost,originalProcess:row.process,_inputs:{...row._inputs,process:cost},
    }),...(template&&laborPosting&&{_laborPosting:laborPosting})};
  });
}
function splitWorksheetRows(state,template){
  const rows=(template?splitTemplateRows(state):[...splitRows(state),...splitTeamPaymentRows(state)]).map(row=>{
    const process=combinedLaborProcess(row.directLabor);
    return process?{...row,process}:row;
  });
  if(!template)return rows;
  return [...rows,totalRow({process:'합계',payout:rows.at(-1).payout})];
}
export const WORKER_COLUMNS=[col('name','성명'),col('english','영문명',{width:180}),col('residentId','주민등록번호',{width:170}),col('phone','연락처',{width:145}),col('nationality','내·외국인',{options:[{value:'내국인',label:'내국인'},{value:'외국인',label:'외국인'}]}),col('visa','체류자격'),col('bank','은행'),col('holder','예금주'),col('account','계좌번호',{width:200}),col('address','주소',{width:250}),col('note','비고',{width:200}),col('job','직종'),col('holderEnglish','예금주 영문',{width:180}),col('phoneType','연락처 구분'),col('accountType','지급계좌 구분'),col('reviewStatus','검토상태'),col('reviewItems','확인필요 항목',{width:200}),col('firstMonth','최초 기록월',{readonly:true}),col('lastMonth','최근 기록월',{readonly:true}),num('recordCount','기록횟수',{readonly:true})];
export const PAYROLL_PERSON_COLUMNS=[
  col('process','직종',{width:170,canEdit:row=>!row.laborAssignment}),col('workerId','근로자',{width:150}),
  ...WORKER_COLUMNS.filter(column=>['english','residentId','phone','nationality','visa','bank','holder','account','holderEnglish'].includes(column.key))
    .map(column=>({...column,readonly:true})),
];
export const OTHER_COLUMNS=[col('category','분류',{options:['지게차','숙소','생수','렌탈'].map(v=>({value:v,label:v}))}),col('name','성명 / 업체',{width:160}),col('phone','연락처'),col('residentId','주민·사업자번호',{width:180}),col('bank','은행'),col('holder','예금주'),col('account','계좌번호',{width:180}),num('amount','금액'),num('lodging','숙박 공제'),num('meal','식대 공제'),num('construction','시공 공제'),calc('payout','지급금액','금액 − 숙박·식대·시공 공제'),col('note','비고',{width:200})];
export function workbookView(state,view,months=[state.month],{template=true,firstCostMonth,closedCostMonths}={}) {
  if(view==='ledger')return {name:'1.내역서',columns:[...['location','composition','process','process_a','process_b','process_c'].map((key,i)=>col(key,['공사위치','공종구성','공종','복합공종 A','복합공종 B','복합공종 C'][i],{readonly:true})),col('item_name','품명',{width:190,readonly:true}),col('specification','규격',{width:260,readonly:true}),col('unit','단위',{width:70,readonly:true}),calc('quantity','실행수량','시스템 적용 실행수량'),calc('rate','노무비 단가','시스템 적용 실행 노무비 단가'),calc('budget','노무비 예산','실행수량 × 실행 노무비 단가 (원 미만 절사)'),num('previous','전회 수량'),num('previousAmount','전회 금액'),num('current','금회 수량'),calc('currentAmount','금회 금액','금회수량 × 단가'),calc('cumulative','누계 수량','전회수량 + 금회수량'),calc('cumulativeAmount','누계 금액','전회금액 + 금회금액'),calc('remaining','잔여 수량','실행수량 − 누계수량'),calc('remainingAmount','잔여 금액','노무비 예산 − 누계금액'),calc('progressRate','진행률','집행한 노무비 ÷ 실행 노무비 예산',{percent:true,defaultFormat:{numberFormat:'percent',decimals:1}})],rows:ledgerWorksheetRows(state,template)};
  if(view==='payroll')return {name:'2.일용노무비명세서',columns:[PAYROLL_ASSIGNMENT_COLUMN,...PAYROLL_PERSON_COLUMNS.map(column=>column.key==='workerId'?{...column,options:state.workers.map(worker=>({value:worker.id,label:worker.name}))}:column),...Array.from({length:31},(_,i)=>num('day'+i,`${i+1}일`,{width:56,readonly:i>=monthDays(state.month)})),calc('workDays','공수 합계','해당 월 출역 공수 합계'),num('rate','일당'),calc('settlementAdjustment','공제 내역','명세서에 입력한 공제액',{min:undefined,defaultFormat:costAmountFormat}),calc('gross','총액','공수 × 일당 − 명세서 공제액'),...['income','resident','pension','health','care','employment'].map((k,i)=>num(k,['소득세','주민세','국민연금','건강보험','장기요양','고용보험'][i],{formula:'공제율 설정으로 자동 계산 · 입력하면 수동 금액, 비우면 자동'})),num('meal','식대공제'),num('construction','시공공제'),calc('deduction','공제합계','소득세 + 주민세 + 보험 + 식대·시공 공제'),calc('net','수령액','공제 전 노임 − 공제합계'),col('note','비고',{width:180})],rows:payrollWorksheetRows(state,template)};
  if(view==='split'){
    const other=r=>['expenses','adjustments'].includes(r._source);
    const input=r=>other(r)||(!r._placeholder&&!r._readonly);
    const deductions=['lodging','meal','construction'].map((key,index)=>num(key,['숙박 공제','식대 공제','시공 공제'][index],{
      canEdit:row=>input(row)&&!row.settlementByCategory?.[key],
    }));
    return {name:'3.노임분할표',columns:[col('process','공종 / 분류',{canEdit:other,width:170}),...WORKER_COLUMNS.filter(c=>['name','english','phone','residentId','bank','holder','account'].includes(c.key)).map(c=>({...c,canEdit:other})),num('amount','금액',{canEdit:other}),...deductions,calc('otherDeduction','(기타)공제','명세서의 기타 공제액'),calc('payout','지급금액','금액 − 숙박·식대·시공·기타 공제'),col('note','비고',{width:180,canEdit:input})],rows:splitWorksheetRows(state,template)};
  }
  if(view==='expenses'||view==='adjustments')return {name:view==='expenses'?'노임분할표_경비':'노임분할표_공제분',columns:OTHER_COLUMNS.map(c=>view==='adjustments'&&c.key==='category'?{...c,options:null}:c),rows:state[view].map(r=>({...r,payout:otherPayout(r)}))};
  if(view==='process'){
    const columns=[
      col('code','공종코드',{readonly:true,width:85}),
      col('label','공종명',{readonly:true,width:200}),
      calc('contract','계약 노무비','계약수량 × 계약 노무비 단가',{width:115}),
      calc('budget','실행예산','실행수량 × 실행 노무비 단가',{width:115}),
      calc('spent','누계 집행액','내역서 누계기성 및 계약 외 경비',{width:115}),
      calc('difference','계약·실행 차액','계약 노무비 − 실행예산',{width:115}),
      calc('remaining','실행잔액','실행예산 − 누계 집행액',{width:115}),
      calc('ratio','집행률','누계 집행액 ÷ 실행예산',{percent:true,width:70}),
      col('status','집행상태',{readonly:true,width:95,defaultFormat:{align:'right'}}),
      calc('actualDifference','계약 대비 집행 차액','계약 노무비 − 누계 집행액',{width:145}),
      calc('laborPaymentAmount','내역서 기준 집행액','공종별 금회 기성 및 별도 집행 합계',{width:142}),
      calc('constructionPaymentAmount','시공팀 지급작성액','공종별시공현황 지급작성 합계',{width:142}),
      calc('paymentGap','집행·지급 차액','내역서 기준 집행액 − 시공팀 지급작성액',{width:142}),
    ].map(column=>({...column,defaultFormat:{
      fontSize:9,...(column.numeric&&!column.percent?costAmountFormat:null),...column.defaultFormat,
    }}));
    const paymentsByProcess=new Map(monthlyLaborPaymentGroups(state.payments).map(group=>[group.code,group.total]));
    const rows=processRows(state).map(row=>{
      const constructionPaymentAmount=paymentsByProcess.get(row.code)??0;
      return {...row,id:row.code,laborPaymentAmount:row.currentAmount,constructionPaymentAmount,
        paymentGap:row.currentAmount-constructionPaymentAmount,
        _hasLaborPayments:row.currentDetails.length>0,_hasConstructionPayments:paymentsByProcess.has(row.code)};
    });
    const contract=sum(rows,'contract'),budget=sum(rows,'budget'),spent=sum(rows,'spent');
    const laborPaymentAmount=sum(rows,'laborPaymentAmount'),constructionPaymentAmount=sum(rows,'constructionPaymentAmount');
    const subtotal=totalRow({label:'소계',contract,budget,spent,laborPaymentAmount,constructionPaymentAmount,
      paymentGap:laborPaymentAmount-constructionPaymentAmount,_hasPaymentGap:rows.some(row=>row.paymentGap!==0),
      _hasConstructionPayments:paymentsByProcess.size>0,
      _hasLaborPayments:rows.some(row=>row._hasLaborPayments),difference:contract-budget,
      remaining:budget-spent,actualDifference:contract-spent,ratio:budget?spent/budget:null});
    return {name:'4.공종별집계표',columns,rows:[...rows,subtotal]};
  }
  // Keep references from existing worksheet formulas readable after retiring the allocation sheet.
  if(view==='allocations')return {name:'복합공종 배분',columns:[col('item_name','품명',{readonly:true,width:180}),col('specification','규격',{readonly:true,width:260}),calc('rate','실행 노무비 단가','내역서 실행 노무비'),...['a','b','c'].flatMap(letter=>[col('process_'+letter,'공종 '+letter.toUpperCase(),{readonly:true,options:PROCESS_OPTIONS,width:170}),num('rate_'+letter,'배분 단가 '+letter.toUpperCase(),{canEdit:r=>Boolean(r['process_'+letter])})]),calc('balance','미배분 단가','실행노무비 − 배분단가 합계')],rows:ledgerRows(state).filter(r=>r.composition==='복합').map(r=>{const rates=state.allocations[r.id]||{};return {...r,rate_a:rates[r.process_a]??'',rate_b:rates[r.process_b]??'',rate_c:rates[r.process_c]??'',balance:r.rate-Number(rates[r.process_a]||0)-Number(rates[r.process_b]||0)-Number(rates[r.process_c]||0)};})};
  if(view==='cost'){
    const visibleMonths=new Set(visibleCostMonths(state,months,firstCostMonth));
    let unclassifiedExpenses=0;
    const rows=costRows(state,months,{},template?{onUnclassified:count=>{unclassifiedExpenses=count;}}:undefined);
    const monthColumns=months.map(month=>num(month,month,{readonly:month!==state.month,hiddenCostMonth:!visibleMonths.has(month),
      canEdit:row=>![17,18,19,20,24,25,26,27,28,29,42,45,46,48,49].includes(row.id)}));
    const columns=[col('group','구분',{readonly:true}),col('label','항목',{width:230}),num('initial','최초계약',{canEdit:r=>![17,20,24,29,42,45,46,48,49].includes(r.id)}),num('changed','변경계약',{canEdit:r=>![17,20,24,29,42,45,46,48,49].includes(r.id)}),...monthColumns,calc('total','누계','월별 금액 합계'),calc('remaining','잔여기성','변경계약 − 누계')];
    return {name:'5.매입매출투입현황',columns:columns.map(column=>column.numeric?{...column,
      defaultFormat:closedCostMonths?.has(column.key)?{...costAmountFormat,emptyText:'−'}:costAmountFormat}:column),rows,unclassifiedExpenses};
  }
  if(view==='workers')return {name:'00.근로자DB',columns:WORKER_COLUMNS,rows:state.workers.map(workerDetails)};
  if(view==='quantity')return {name:QUANTITY_SHEET_NAME,...(state.quantitySheet??workbookQuantitySheet(state.systemConstruction))};
  if(view==='units')return {name:'00.골구도물량DB',columns:[col('building','동'),num('floor','층',{min:-20}),col('unit','호'),col('type','타입'),...PROCESS_STANDARDS.map(p=>num(p.code,p.code+' '+p.label,{width:150}))],rows:state.units.map(u=>({...u,...u.quantities}))};
  if(view==='specialFloors')return {name:'00.특수층설정',columns:[col('building','동'),num('floor','층',{min:-20}),num('start','시작 호라인'),num('end','끝 호라인'),col('type','구분'),col('label','표시문구'),col('unit','실제 호수')],rows:state.specialFloors};
  if(view==='teams')return {name:'00.시공팀DB',columns:[col('process','공종',{options:PROCESS_OPTIONS,width:170}),col('name','팀명',{width:180}),col('color','색상',{options:CONSTRUCTION_TEAM_COLORS})],rows:state.teams};
  if(view==='payments')return {name:'00.노무지급작성',columns:[col('process','공종',{options:PROCESS_OPTIONS,width:170}),col('team','시공팀',{options:state.teams.map(t=>({value:t.id,label:t.process+' '+t.name})),width:160}),col('name','지급대상자'),col('specification','규격',{width:180}),col('unit','단위'),num('rate','단가'),num('quantity','수량 입력'),num('amount','금액 입력'),num('cut','절사단위',{options:[1,10,100,1000,10000].map(value=>({value,label:String(value)}))}),calc('settled','정산물량','수량 입력 또는 금액 ÷ 단가'),calc('gross','금회금액','수량 × 단가를 절사단위로 절사 또는 금액 입력'),num('extra','공종외 청구'),num('deduction','공제'),calc('net','지급액','금회금액 + 공종외 청구 − 공제'),col('note','비고',{width:180})],rows:state.payments.map(row=>{try{return paymentResult(row);}catch(error){return {...row,settled:'',gross:'',net:error.message};}})};
  if(view.startsWith('construction:')){const process=view.split(':')[1];return {name:'6.공종별시공현황',columns:[col('building','동',{readonly:true}),col('floor','층',{readonly:true}),col('unit','호',{readonly:true}),col('type','타입',{readonly:true}),calc('quantity','물량','물량DB에서 연동'),num('status','시공상태',{canEdit:r=>r.status!==1,options:[{value:0,label:'미시공'},{value:1,label:'전월시공'},{value:2,label:'금월시공'}]}),col('team','시공팀',{canEdit:r=>r.status===2,options:state.teams.filter(t=>t.process===process).map(t=>({value:t.id,label:t.name})),width:180})],rows:constructionRows(state,process)};}
  throw Error('알 수 없는 노임 시트입니다.');
}
