export const BORDER_SIDES=['Top','Right','Bottom','Left'];
export const BORDER_LINES={
  none:'',thin:'1px solid',hair:'1px dotted',dotted:'2px dotted',dashed:'1px dashed',
  medium:'2px solid',bold:'3px solid',mediumDashed:'2px dashed',double:'3px double',
};
export const BORDER_FIELDS=[...BORDER_SIDES.map(side=>'border'+side),'borderDiagonalUp','borderDiagonalDown'];
export const FORMAT_EXTRAS=[
  'symbol','thousands','negativeStyle','dateStyle','timeStyle','customMask','orientation','direction','script',
  'underlineStyle','pattern','patternColor',...BORDER_FIELDS,
];
const validColor=value=>/^#[0-9a-f]{6}$/i.test(value);
const allowedLine=value=>/^(1|2|3)px (solid|dotted|dashed|double) #[0-9a-f]{6}$/i.test(value);

export function resolveFormatPatch(patch,{top,bottom,left,right}){
  if(!patch.borderPlan){
    if(!Object.hasOwn(patch,'border'))return patch;
    const cleared=Object.fromEntries(BORDER_FIELDS.map(field=>[field,'']));
    if(patch.border==='all'&&!BORDER_FIELDS.some(field=>Object.hasOwn(patch,field))){
      return {...cleared,...patch,borderTop:top?'1px solid #555555':'none',borderLeft:left?'1px solid #555555':'none'};
    }
    return {...cleared,...patch};
  }
  const {borderPlan,...result}=patch;
  const {innerRows,innerColumns,reset,...edges}=borderPlan;
  if(reset){
    result.border='none';
    for(const key of BORDER_FIELDS)result[key]='none';
  }
  for(const [side,outer,inner] of [
    ['Top',top,innerRows===undefined?undefined:'none'],['Bottom',bottom,innerRows],
    ['Left',left,innerColumns===undefined?undefined:'none'],['Right',right,innerColumns],
  ]){
    const line=outer?edges[side.toLowerCase()]:inner;
    if(line!==undefined)result['border'+side]=line;
  }
  for(const key of ['borderDiagonalUp','borderDiagonalDown']){
    if(edges[key]!==undefined)result[key]=edges[key];
  }
  return result;
}

export function additionalCellStyle(meta){
  if(!meta.underlineStyle&&!meta.pattern&&!meta.border&&!BORDER_FIELDS.some(field=>meta[field]))return undefined;
  const result={};
  if(meta.underline&&meta.underlineStyle==='double')result.textDecorationStyle='double';
  for(const side of BORDER_SIDES){
    const value=meta['border'+side];
    if(value==='none'||allowedLine(value)){
      result['border'+side]=value==='none'?'1px solid transparent':value;
    }else if(meta.border==='all'){
      result['border'+side]='1px solid #555555';
    }else if(meta.border==='none'){
      result['border'+side]='1px solid transparent';
    }else if(side==='Bottom'&&(meta.border==='bottom'||meta.border==='double')){
      result.borderBottom=meta.border==='double'?'3px double #555555':'1px solid #555555';
    }
  }
  const ink=validColor(meta.patternColor)?meta.patternColor:'#808080';
  const patterns={
    horizontal:`repeating-linear-gradient(0deg, transparent 0 4px, ${ink} 4px 5px)`,
    vertical:`repeating-linear-gradient(90deg, transparent 0 4px, ${ink} 4px 5px)`,
    stripe:`repeating-linear-gradient(135deg, transparent 0 4px, ${ink} 4px 5px)`,
    cross:`repeating-linear-gradient(0deg, transparent 0 5px, ${ink} 5px 6px), repeating-linear-gradient(90deg, transparent 0 5px, ${ink} 5px 6px)`,
    gradient:`linear-gradient(135deg, transparent, ${ink})`,
  };
  const layers=['borderDiagonalUp','borderDiagonalDown'].flatMap((key,index)=>{
    const line=meta[key];
    if(!allowedLine(line))return [];
    return [`linear-gradient(to ${index?'bottom':'top'} right,transparent 49%,${line.split(' ').at(-1)} 49% 51%,transparent 51%)`];
  });
  if(Object.hasOwn(patterns,meta.pattern))layers.push(patterns[meta.pattern]);
  if(layers.length)result.backgroundImage=layers.join(',');
  return result;
}

export function formattedTextStyle(meta={}){
  if(!meta.orientation&&!meta.direction&&!meta.script)return undefined;
  const angle=Math.max(-90,Math.min(90,Number(meta.orientation)||0));
  return {
    transform:angle?`rotate(${-angle}deg)`:undefined,
    whiteSpace:meta.orientation==='vertical'?'normal':undefined,
    writingMode:meta.orientation==='vertical'?'vertical-rl':undefined,
    textOrientation:meta.orientation==='vertical'?'upright':undefined,
    direction:['ltr','rtl'].includes(meta.direction)?meta.direction:undefined,
    verticalAlign:meta.script==='super'?'super':meta.script==='sub'?'sub':undefined,
    position:meta.script?'relative':undefined,
    top:meta.script==='super'?'-0.3em':meta.script==='sub'?'0.25em':undefined,
    scale:meta.script?'0.8':undefined,
  };
}

export function excelDateText(value,style){
  const date=new Date(Date.UTC(1899,11,30)+Math.floor(value)*86400000);
  if(!Number.isFinite(date.getTime()))return String(value);
  const [year,month,day]=date.toISOString().slice(0,10).split('-');
  if(style==='m/d')return Number(month)+'/'+Number(day);
  if(style==='yyyy년 m월 d일')return year+'년 '+Number(month)+'월 '+Number(day)+'일';
  if(style==='yyyy.mm.dd')return [year,month,day].join('.');
  return [year,month,day].join('-');
}

export function excelTimeText(value,style){
  const seconds=Math.round(((value%1+1)%1)*86400)%86400;
  const hour=Math.floor(seconds/3600),minute=String(Math.floor(seconds/60)%60).padStart(2,'0');
  if(style==='h:mm')return hour+':'+minute;
  if(style==='오전/오후 h:mm')return (hour<12?'오전 ':'오후 ')+(hour%12||12)+':'+minute;
  return String(hour).padStart(2,'0')+':'+minute+':'+String(seconds%60).padStart(2,'0');
}

export function customMaskFormat(value,mask){
  if(typeof mask!=='string')return null;
  if(mask==='@')return String(value);
  if(['yyyy-mm-dd','yyyy.mm.dd','m/d','yyyy년 m월 d일'].includes(mask))return excelDateText(value,mask);
  if(['h:mm','hh:mm:ss','오전/오후 h:mm'].includes(mask))return excelTimeText(value,mask);
  if(/^(0|#)[0#-]+$/.test(mask)&&mask.includes('-')&&Number.isInteger(value)&&value>=0){
    const digits=String(value).padStart(mask.replaceAll('-','').length,'0');
    if(digits.length>mask.replaceAll('-','').length)return digits;
    let index=0;
    return mask.replace(/[0#]/g,()=>digits[index++]);
  }
  const parts=mask?.match(/^(#,##0|0+)(?:\.(0{1,10}))?(%)?(?:\s*"([^"]*)")?$/);
  if(!parts)return null;
  const [,integer,decimal,percent,suffix]=parts;
  return (value*(percent?100:1)).toLocaleString('ko-KR',{
    useGrouping:integer.includes(','),minimumIntegerDigits:integer.includes(',')?1:Math.min(21,integer.length),
    minimumFractionDigits:decimal?.length??0,maximumFractionDigits:decimal?.length??0,
  })+(percent?'%':'')+(suffix!==undefined?' '+suffix:'');
}
