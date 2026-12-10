import {additionalCellStyle,customMaskFormat,excelDateText,excelTimeText,FORMAT_EXTRAS} from './workbookCellFormat.js';

export const FONTS=['기본 글꼴','맑은 고딕','돋움','굴림','바탕','궁서','Arial','Calibri','굴림체','궁서체','돋움체','바탕체'];
export const FONT_SIZES=[6,7,8,9,10,11,12,14,16,18,20,22,24,28,32,36,48,72];
export const FORMAT_FIELDS=['font','fontSize','bold','italic','underline','strike','color','fill','align','vertical','wrap','shrink','indent','border','numberFormat','decimals','condition','threshold','conditionFill',...FORMAT_EXTRAS,'note','noteVisible'];
export const NUMBER_FORMATS=[['','일반'],['number','숫자'],['comma','쉼표'],['currency','통화'],['accounting','회계'],['date','날짜'],['time','시간'],['percent','백분율'],['fraction','분수'],['scientific','지수'],['text','텍스트'],['special','기타'],['custom','사용자 지정']];
export const EMPTY_FORMAT=Object.fromEntries(FORMAT_FIELDS.filter(k=>k!=='note'&&k!=='noteVisible').map(k=>[k,'']));
export function copyFormat(meta={}){return {...EMPTY_FORMAT,...Object.fromEntries(FORMAT_FIELDS.filter(k=>k!=='note'&&k!=='noteVisible'&&meta[k]!==undefined).map(k=>[k,meta[k]]))};}
export function cellContentStyle(meta={}){return {display:'flex',alignItems:meta.vertical==='top'?'flex-start':meta.vertical==='bottom'?'flex-end':'center',justifyContent:meta.align==='center'?'center':meta.align==='right'?'flex-end':meta.align==='left'?'flex-start':undefined,paddingLeft:Math.max(0,Math.min(8,Number(meta.indent)||0))*8,whiteSpace:meta.wrap?'normal':'nowrap'};}
export function cellStyle(meta={},value) {
  const numeric=typeof value==='number'?value:typeof value==='string'&&value.trim()!==''?Number(value.replaceAll(',','')):NaN;
  const matches=meta.condition==='blank'?(value==null||value===''):Number.isFinite(numeric)&&Number.isFinite(Number(meta.threshold))&&(meta.condition==='gt'?numeric>Number(meta.threshold):meta.condition==='lt'?numeric<Number(meta.threshold):meta.condition==='eq'?numeric===Number(meta.threshold):false);
  if(matches&&/^#[0-9a-f]{6}$/i.test(meta.conditionFill))meta={...meta,fill:meta.conditionFill};
  return {fontFamily:FONTS.includes(meta.font)&&meta.font!=='기본 글꼴'?meta.font:undefined,fontSize:FONT_SIZES.includes(meta.fontSize)?meta.fontSize:undefined,fontWeight:meta.bold?'700':undefined,fontStyle:meta.italic?'italic':undefined,textDecoration:[meta.underline?'underline':'',meta.strike?'line-through':''].filter(Boolean).join(' ')||undefined,color:/^#[0-9a-f]{6}$/i.test(meta.color)?meta.color:undefined,backgroundColor:/^#[0-9a-f]{6}$/i.test(meta.fill)?meta.fill:undefined,textAlign:['left','center','right'].includes(meta.align)?meta.align:undefined,verticalAlign:meta.vertical||undefined,...(meta.border==='all'?{border:'1px solid #555'}:meta.border==='none'?{border:'1px solid transparent'}:meta.border==='bottom'?{borderBottom:'1px solid #555'}:meta.border==='double'?{borderBottom:'3px double #555'}:{}),...additionalCellStyle(meta)};
}
export function formatCell(value,meta={},numericColumn=false) {
  // Editing and paste preserve raw strings. Only numeric columns get number display.
  if(numericColumn&&typeof value==='string') {
    const raw=value.trim();
    if(/^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(raw)) {
      const number=Number(raw.replaceAll(',',''));
      if(Number.isFinite(number))value=number;
    }
  }
  if(typeof value!=='number')return value;
  const kind=meta.numberFormat,precision=Number.isInteger(meta.decimals)?Math.max(0,Math.min(10,meta.decimals)):null;
  if(kind==='text')return String(value);
  if(kind==='date')return excelDateText(value,meta.dateStyle);
  if(kind==='time')return excelTimeText(value,meta.timeStyle);
  if(kind==='custom'||kind==='special')return customMaskFormat(value,meta.customMask)??String(value);
  if(kind==='scientific')return value.toExponential(precision??2).replace('e','E');
  if(kind==='fraction'){const abs=Math.abs(value),whole=Math.floor(abs),part=abs-whole;let den=1,num=0,error=part;for(let d=1;d<=100;d++){const n=Math.round(part*d),diff=Math.abs(part-n/d);if(diff<error){den=d;num=n;error=diff;}}return (value<0?'-':'')+(num===den?String(whole+1):!num?String(whole):(whole?whole+' ':'')+num+'/'+den);}
  const digits=precision??(kind==='decimal'||kind==='number'?2:0);
  if(kind==='comma')return value===0?'-':value.toLocaleString('ko-KR',{minimumFractionDigits:precision??0,maximumFractionDigits:precision??4});
  if(kind==='percent')return (value*100).toLocaleString('ko-KR',{minimumFractionDigits:precision??0,maximumFractionDigits:precision??2})+'%';
  if(['number','currency','accounting'].includes(kind)){
    const amount=Math.abs(value).toLocaleString('ko-KR',{useGrouping:meta.thousands!==false||kind==='accounting',
      minimumFractionDigits:digits,maximumFractionDigits:digits});
    const symbol=kind==='number'?'':meta.symbol??'₩';
    if(kind==='accounting')return (symbol?symbol+'   ':'')+(value===0?'−':value<0?'('+amount+')':amount);
    const unsigned=symbol+amount;
    return value>=0?unsigned:meta.negativeStyle==='parentheses'?'('+unsigned+')':'-'+unsigned;
  }
  return value.toLocaleString('ko-KR',{minimumFractionDigits:precision??(kind==='decimal'||kind==='number'?2:0),maximumFractionDigits:precision??(kind==='integer'?0:kind==='decimal'||kind==='number'?2:4)});
}
