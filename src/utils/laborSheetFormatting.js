export const FONTS=['기본 글꼴','맑은 고딕','돋움','굴림','Arial'];
export function cellStyle(meta={}) {
  return {fontFamily:FONTS.includes(meta.font)&&meta.font!=='기본 글꼴'?meta.font:undefined,fontSize:[10,11,12,14,16,18,20,24].includes(meta.fontSize)?meta.fontSize:undefined,fontWeight:meta.bold?'700':undefined,fontStyle:meta.italic?'italic':undefined,textDecoration:meta.underline?'underline':undefined,color:/^#[0-9a-f]{6}$/i.test(meta.color)?meta.color:undefined,backgroundColor:/^#[0-9a-f]{6}$/i.test(meta.fill)?meta.fill:undefined,textAlign:['left','center','right'].includes(meta.align)?meta.align:undefined};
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
  if(meta.numberFormat==='percent')return (value*100).toLocaleString('ko-KR',{maximumFractionDigits:2})+'%';
  return value.toLocaleString('ko-KR',{minimumFractionDigits:meta.numberFormat==='decimal'?2:0,maximumFractionDigits:meta.numberFormat==='integer'?0:meta.numberFormat==='decimal'?2:4});
}
