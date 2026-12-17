// Source: 노임작성_VBA_신규검증_배포준비_노임초기화.xlsm
// B.공사설정 B3:C8 ("L"00), E3:F22; A.안내 C9:C14.
export const LOCATION_STANDARDS = [
  ['L01','단위세대'], ['L02','공용부'], ['L03','지하주차장'],
  ['L04','커뮤니티시설'], ['L05','근린생활시설'], ['L06','기타'],
].map(([code,label])=>({code,label}));
const LAMINATED_GYPSUM_LABEL='합지(단열+석고)';
export const PROCESS_STANDARDS = [
  ['P01','먹매김'],['P02','단열재 붙이기'],['P03','석고 붙이기'],
  ['P04',LAMINATED_GYPSUM_LABEL],['P05','경량벽체'],['P06','천정_석고'],
  ['P07','천정_텍스'],['P08','천정_SMC'],['P09','천정_AL TILE'],
  ['P10','천정_Louver'],['P11','몰딩'],['P12','걸레받이'],
  ['P13','아트월'],['P14','바닥'],['P15','금속'],['P16','그라스크로스'],
  ['P17','기타외주'],['P18','직영'],['P19','양중'],['P20','기타'],
].map(([code,label])=>({code,label}));
export const PROCESS_STANDARD_VERSION=2;
export const COMPOSITION_STANDARDS = [{code:'단독',label:'한 가지 공종'},{code:'복합',label:'서로 다른 공종 2~3개'}];
export const PROCESS_ITEM_GUIDE=`단열재 붙이기(P02), 석고 붙이기(P03), ${LAMINATED_GYPSUM_LABEL}(P04), 경량벽체(P05)는 각각 한 공종입니다.`;
export const COMPOSITE_PROCESS_GUIDE='독립 품목은 단독으로, 한 품목에 서로 다른 공종이 따로 포함될 때는 복합으로 분류합니다.';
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
  if(list===PROCESS_STANDARDS&&text==='합지석고')return 'P04';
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

const classificationText=value=>String(value??'').normalize('NFKC').toUpperCase().replace(/\s+/g,'');
const knownProcessCodes=new Set(PROCESS_STANDARDS.map(item=>item.code));
const knownLocationCodes=new Set(LOCATION_STANDARDS.map(item=>item.code));
const locationLabels=new Map(LOCATION_STANDARDS.filter(item=>item.code!=='L06')
  .map(({code,label})=>[classificationText(label),code]));
const isLaminatedGypsum=(item,spec)=>/^(?:합지(?:석고|공사|판|보드|\(단열\+석고\)|$)|석고합지)/.test(item)||
  /^단열재붙이기/.test(item)&&/(?=.*(?:단열(?!무|없음)|우레탄|EPS|PF보드))(?=.*(?:석고|GB\d))/.test(spec);
const isLightweightWall=item=>/경량벽체|경량칸막이|경량골조|경량석고|건식벽체/.test(item);
const familyRules=[
  {name:/^먹[매메]김/,codes:['P01']},
  {name:/^경량천[정장]틀설치.*<INT>/,codes:['P07']},
  {name:/^경량천[정장]틀설치/,codes:['P06']},
  {name:/^SMC천[정장]/,codes:['P08']},
  {name:/^(AL|알루미늄)타일(?:판|천[정장])/,codes:['P09']},
  {name:/^(AL|알루미늄)루버천[정장]재.*<특화>/,codes:['P10']},
  {name:/^.*몰딩(?:설치)?$/,codes:['P11']},
  {name:/^걸레받이설치/,codes:['P12']},
  {name:/^비닐타일붙이기/,codes:['P14']},
  {name:/^(숙소|지게차|식대|생수|렌탈)(?:\d+|\([^()]+\))?$/,codes:['P20']},
];

function codeLists(row){
  const composite=COMPOSITE_PROCESS_FIELDS.map(key=>row[key]).filter(Boolean);
  if(row.process&&!composite.length)return [row.process];
  return row.process?[]:composite;
}

function withProcessCodes(row,codes){
  return codes.length===1?{...setCompositeProcesses(row,[]),composition:'단독',process:codes[0]}
    :{...setCompositeProcesses(row,codes),composition:'복합'};
}

export function upgradeStatementProcessRow(row){
  if(row.processStandardVersion===PROCESS_STANDARD_VERSION)return row;
  const next={...row,processStandardVersion:PROCESS_STANDARD_VERSION};
  const oldCodes=codeLists(row);
  if(!oldCodes.length)return next;
  if(row.composition==='단독'&&['P02','P03'].includes(row.process)&&
    isLaminatedGypsum(classificationText(row.item_name),classificationText(row.specification)))return withProcessCodes(next,['P04']);
  const legacyComposite=row.composition==='복합'&&oldCodes.length>=2;
  const laminated=legacyComposite&&oldCodes.includes('P02')&&oldCodes.includes('P03');
  const codes=[...new Set(oldCodes.map(code=>laminated&&['P02','P03'].includes(code)?'P04':code==='P04'?'P05':code))];
  if(!legacyComposite&&row.composition!=='단독'){
    for(const key of ['process',...COMPOSITE_PROCESS_FIELDS])if(next[key]==='P04')next[key]='P05';
    return next;
  }
  return withProcessCodes(next,codes);
}

export function classifyStatementRows(rows,referenceRows=[]){
  const exact=new Map(),byName=new Map(),locationsByItem=new Map();
  const keyOf=row=>JSON.stringify([row.item_name,row.specification,row.unit].map(classificationText));
  function remember(index,key,codes){
    if(!index.has(key))index.set(key,codes);
    else if(index.get(key)?.join('|')!==codes.join('|'))index.set(key,null);
  }
  for(const source of referenceRows){
    const row=upgradeStatementProcessRow(source);
    if(!row.item_name)continue;
    if(knownLocationCodes.has(row.location))remember(locationsByItem,keyOf(row),[row.location]);
    const codes=codeLists(row);
    const complete=row.composition==='단독'?codes.length===1:row.composition==='복합'&&codes.length>=2;
    if(!complete||codes.some(code=>!knownProcessCodes.has(code))
      ||new Set(codes).size!==codes.length)continue;
    remember(exact,keyOf(row),codes);
    remember(byName,classificationText(row.item_name),codes);
  }
  function classifyLocation(row,reference){
    if(row.location||reference===null)return row;
    const locations=new Set(reference);
    for(const value of [row.item_name,row.specification]){
      const text=String(value??'').normalize('NFKC');
      const labels=[text,...Array.from(text.matchAll(/\[([^\]]+)\]|\(([^)]+)\)|<([^>]+)>/g),match=>match[1]??match[2]??match[3])];
      for(const label of labels){
        const location=locationLabels.get(classificationText(label));
        if(location)locations.add(location);
      }
    }
    return locations.size===1?{...row,location:locations.values().next().value}:row;
  }
  return rows.map(source=>{
    if(!source.item_name)return source;
    const key=keyOf(source);
    const row=classifyLocation(source,locationsByItem.get(key));
    const explicit=codeLists(row);
    if(row.composition||explicit.length){
      return !row.composition&&explicit.length&&explicit.every(code=>knownProcessCodes.has(code))&&
        (row.process||explicit.length>1)?withProcessCodes(row,explicit):row;
    }
    const name=classificationText(row.item_name),spec=classificationText(row.specification);
    if(isLaminatedGypsum(name,spec))return withProcessCodes(row,['P04']);
    if(isLightweightWall(name))return withProcessCodes(row,['P05']);
    if(/^단열재붙이기/.test(name))return withProcessCodes(row,['P02']);
    if(/^석고(?:보드)?붙이기/.test(name))return withProcessCodes(row,['P03']);
    if(exact.has(key))return exact.get(key)?withProcessCodes(row,exact.get(key)):row;
    const family=familyRules.find(rule=>rule.name.test(name)&&(!rule.spec||rule.spec.test(spec)))?.codes;
    if(family?.length>1)return withProcessCodes(row,family);
    const confirmed=byName.get(name);
    if(confirmed)return withProcessCodes(row,confirmed);
    if(byName.has(name))return row;
    const standard=PROCESS_STANDARDS.find(item=>classificationText(item.label)===name);
    const suggested=standard?[standard.code]:family;
    return suggested?withProcessCodes(row,suggested):row;
  });
}

export function standardIssues(row,{complete=false,allowUnrecognizedLocation=false}={}) {
  const issues=[];
  for(const [key,field] of Object.entries(STANDARD_FIELDS)) {
    const value=String(row[key]??'').trim();
    if(value&&!(allowUnrecognizedLocation&&key==='location')&&!field.items.some(item=>item.code===value)){
      issues.push({key,message:field.title+' 기준표에 없는 값입니다: '+value});
    }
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
