// Source: 노임작성_VBA_신규검증_배포준비_노임초기화.xlsm
// B.공사설정 B3:C8 ("L"00), E3:F22; A.안내 C9:C14.
export const LOCATION_STANDARDS = [
  ['L01','단위세대'], ['L02','공용부'], ['L03','지하주차장'],
  ['L04','커뮤니티시설'], ['L05','근린생활시설'], ['L06','기타'],
].map(([code,label])=>({code,label}));
export const PROCESS_STANDARDS = [
  ['P01','먹매김'],['P02','단열재 붙이기'],['P03','석고 붙이기'],
  ['P04','벽체_경량골조'],['P05','벽체_경량석고'],['P06','천정_석고'],
  ['P07','천정_텍스'],['P08','천정_SMC'],['P09','천정_AL TILE'],
  ['P10','천정_Louver'],['P11','몰딩'],['P12','걸레받이'],
  ['P13','아트월'],['P14','바닥'],['P15','금속'],['P16','그라스크로스'],
  ['P17','기타외주'],['P18','직영'],['P19','양중'],['P20','기타'],
].map(([code,label])=>({code,label}));
export const COMPOSITION_STANDARDS = [{code:'단독',label:'한 가지 공종'},{code:'복합',label:'서로 다른 공종 2~3개'}];
export const COMPOSITE_PROCESS_FIELDS=['process_a','process_b','process_c'];
export const STANDARD_FIELDS = {
  location:{title:'공사위치',items:LOCATION_STANDARDS},
  composition:{title:'공종구성',items:COMPOSITION_STANDARDS},
  process:{title:'단독 공종',items:PROCESS_STANDARDS},
  process_a:{title:'복합공종 A',items:PROCESS_STANDARDS},
  process_b:{title:'복합공종 B',items:PROCESS_STANDARDS},
  process_c:{title:'복합공종 C',items:PROCESS_STANDARDS},
};
export function canonicalStandard(key,value) {
  const text=String(value??'').trim();
  if(!text)return '';
  const list=STANDARD_FIELDS[key]?.items;
  if(!list)return text;
  return list.find(item=>item.code.toUpperCase()===text.toUpperCase()||item.label===text)?.code??text;
}
const setCompositeProcesses=(row,codes)=>({...row,process:'',
  ...Object.fromEntries(COMPOSITE_PROCESS_FIELDS.map((key,index)=>[key,codes[index]||'']))});

export function setProcessComposition(row,composition){
  if(!composition||row.composition===composition)return {...row,composition};
  const codes=[...new Set([row.process,...COMPOSITE_PROCESS_FIELDS.map(key=>row[key])].filter(Boolean))];
  const next=setCompositeProcesses({...row,composition},composition==='복합'?codes:[]);
  if(composition==='단독')next.process=codes[0]||'';
  return next;
}

export function toggleCompositeProcess(row,code){
  const codes=COMPOSITE_PROCESS_FIELDS.map(key=>row[key]).filter(Boolean);
  if(row.composition!=='복합'||(!codes.includes(code)&&codes.length===3))return row;
  return setCompositeProcesses(row,codes.includes(code)?codes.filter(value=>value!==code):[...codes,code]);
}

export function standardIssues(row,{complete=false}={}) {
  const issues=[];
  for(const [key,field] of Object.entries(STANDARD_FIELDS)) {
    const value=String(row[key]??'').trim();
    if(value&&!field.items.some(item=>item.code===value))issues.push({key,message:field.title+' 기준표에 없는 값입니다: '+value});
  }
  const codes=COMPOSITE_PROCESS_FIELDS.map(key=>row[key]).filter(Boolean);
  if(row.composition==='단독'&&codes.length)issues.push({key:'composition',message:'단독은 공종 열만 입력할 수 있습니다. 복합공종을 비워 주세요.'});
  if(row.composition==='복합'&&row.process)issues.push({key:'process',message:'복합은 복합공종 A~C만 입력할 수 있습니다. 단독 공종을 비워 주세요.'});
  if(row.process&&codes.length&&!row.composition)issues.push({key:'composition',message:'단독 공종과 복합공종을 함께 입력할 수 없습니다.'});
  if(new Set(codes).size!==codes.length)issues.push({key:'process_a',message:'복합공종은 서로 다른 코드를 선택해 주세요.'});
  if(complete) {
    if(!row.location)issues.push({key:'location',message:'공사위치를 선택해 주세요.'});
    if(!row.composition)issues.push({key:'composition',message:'단독 또는 복합을 선택해 주세요.'});
    if(row.composition==='단독'&&!row.process)issues.push({key:'process',message:'단독 공종을 선택해 주세요.'});
    if(row.composition==='복합'&&codes.length<2)issues.push({key:'process_a',message:'복합공종은 2~3개를 선택해 주세요.'});
  }
  return issues;
}
export function normalizeStandardRows(rows) {
  return rows.map(row=>{
    const next={...row};
    for(const key of Object.keys(STANDARD_FIELDS))next[key]=canonicalStandard(key,next[key]);
    return next;
  });
}
