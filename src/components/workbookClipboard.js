import {copyFormat} from '../utils/laborSheetFormatting';
import {excelColumn} from '../utils/laborWorkbookLayout';
import {parseTsv} from '../utils/laborSheetGrid';
import {parseInsertAddress} from '../utils/laborWorkbookInsert';
import {shiftExpression} from '../utils/workbookExpression';

const clips=new WeakMap();
const clipboardType='application/x-labor-workbook-copy';
const normalizeText=text=>text.replace(/\r\n/g,'\n');

export function writeWorkbookCopy(win,data,text){
  data.setData('text/plain',text);
  const clip=clips.get(win);
  if(clip)data.setData(clipboardType,clip.token);
}

function pasteSource(win,text,html='',token=''){
  const clip=clips.get(win);
  if(clip&&(clip.token===token||!html&&typeof text==='string'&&normalizeText(text)===normalizeText(clip.text)))return {clip};
  if(text||html)clip?.stop();
  return {text:text??'',html};
}
export function readWorkbookCopy(win,data){
  return pasteSource(win,data.getData('text/plain'),data.getData('text/html'),data.getData(clipboardType));
}

export async function readPasteSource(win){
  const {clipboard,permissions}=win.navigator;
  if(clips.has(win)){
    const permission=await permissions?.query({name:'clipboard-read'}).catch(()=>null);
    const clip=clips.get(win);
    if(clip&&permission?.state!=='granted')return clip.needsConfirmation?null:{clip};
  }
  try{
    if(clipboard?.read){
      const items=await clipboard.read();
      const item=items.find(item=>item.types.some(type=>type==='text/plain'||type==='text/html'));
      if(!item)return {text:''};
      const read=async type=>item.types.includes(type)?(await item.getType(type)).text():'';
      const [text,html]=await Promise.all([read('text/plain'),read('text/html')]);
      return pasteSource(win,text,html);
    }
    return pasteSource(win,await clipboard.readText());
  }catch{
    const clip=clips.get(win);
    return clip&&!clip.needsConfirmation?{clip}:null;
  }
}
export function rememberCopy(view,text,values,readFormat,start,sourceAt){
  const win=view.ownerDocument.defaultView;
  clips.get(win)?.stop();
  const edges=new Map();
  const addr=td=>td.dataset.extraAddress||td.dataset.noteAddress;
  for(const mark of view.querySelectorAll('.lw-selection-edge')){
    if(!mark.getClientRects().length||win.getComputedStyle(mark).display==='none')continue;
    const td=mark.closest('td');
    if(td&&addr(td))edges.set(addr(td),['top','right','bottom','left'].filter(side=>mark.hasAttribute('data-'+side)).join(' '));
  }
  const points=[...edges.keys()].map(parseInsertAddress).filter(Boolean);
  const origin=start??(points.length?{row:Math.min(...points.map(p=>p.row)),column:Math.min(...points.map(p=>p.column))}:null);
  function draw(){
    for(const td of view.querySelectorAll('td[data-note-address],td[data-extra-address]')){
      const sides=edges.get(addr(td));
      if(sides)td.dataset.copyEdges=sides;else delete td.dataset.copyEdges;
    }
  }
  const observer=new win.MutationObserver(draw);
  function requireClipboardCheck(){
    clip.needsConfirmation=true;
  }
  function stop(){
    win.removeEventListener('blur',requireClipboardCheck);
    observer.disconnect();win.removeEventListener('keydown',key,true);win.removeEventListener('pagehide',stop);
    for(const td of view.querySelectorAll('[data-copy-edges]'))delete td.dataset.copyEdges;
    clips.delete(win);
  }
  function key(e){
    if(e.key!=='Escape')return;
    stop();
    const target=e.target;
    const grid=target.closest?.('.sheet-scroll,.lw-grid-scroll');
    if(!grid||target.matches?.('input:not(.lw-ime-ready):not(.lw-extra-ime-ready),textarea,select'))return;
    // Ending copy mode must preserve both the active cell and its selection.
    e.preventDefault();e.stopPropagation();
  }
  const formats=origin&&readFormat?parseTsv(text).map((row,i)=>row.map((_,j)=>{
    const address=sourceAt?.(i,j)??{row:origin.row+i,column:origin.column+j};
    return copyFormat(readFormat(address.row,address.column)??{});
  })):null;
  const clip={text,values,origin,sourceAt,view,formats,stop,token:win.crypto.randomUUID(),needsConfirmation:false};
  clips.set(win,clip);
  win.addEventListener('blur',requireClipboardCheck);
  observer.observe(view,{childList:true,subtree:true});draw();
  win.addEventListener('keydown',key,true);win.addEventListener('pagehide',stop);
}
const numberFields=['numberFormat','decimals','thousands','symbol','negativeStyle','dateStyle','timeStyle','customMask'];
function externalTable(view,html){
  if(!html)return null;
  const template=view.ownerDocument.createElement('template');
  template.innerHTML=html;
  const rows=[...(template.content.querySelector('table')?.rows??[])];
  if(!rows.length)return null;
  const values=[],formats=[];
  const classStyles=new Map();
  for(const style of template.content.querySelectorAll('style')){
    for(const [,name,css] of style.textContent.matchAll(/\.([\w-]+)\s*\{([^}]*)\}/g)){
      classStyles.set(name,(classStyles.get(name)??'')+';'+css);
    }
  }
  const declarations=view.ownerDocument.createElement('span').style;
  rows.forEach((row,r)=>{
    values[r]??=[];
    formats[r]??=[];
    let c=0;
    for(const cell of row.cells){
      while(values[r][c]!==undefined)c++;
      const display=cell.textContent.trim();
      const raw=cell.getAttribute('x:num');
      const numeric=raw!=null&&raw.trim()!==''&&Number.isFinite(Number(raw));
      const value=numeric?String(Number(raw)):cell.textContent;
      const format={};
      const inline=[...cell.classList].map(name=>classStyles.get(name)??'').concat(cell.getAttribute('style')??'').join(';');
      declarations.cssText=inline;
      const numberMask=inline.match(/(?:^|;)\s*mso-number-format\s*:\s*([^;]+)/i)?.[1]??'';
      if(numeric||/^[+-]?\d+(?:\.\d+)?%$/.test(display)){
        if(display.endsWith('%')||numberMask.includes('%'))format.numberFormat='percent';
        else if(/#,##0/.test(numberMask)||/^[-+]?\d{1,3}(,\d{3})+/.test(display))format.numberFormat='comma';
        else if(/0\.0/.test(numberMask))format.numberFormat='number';
        if(format.numberFormat)format.decimals=display.match(/\.(\d+)%?$/)?.[1].length??0;
      }
      const {fontWeight,fontStyle,textDecorationLine}=declarations;
      const align=declarations.textAlign||cell.getAttribute('align');
      if(['left','center','right'].includes(align))format.align=align;
      if(fontWeight)format.bold=fontWeight==='bold'||Number(fontWeight)>=600;
      if(fontStyle)format.italic=fontStyle==='italic';
      if(textDecorationLine){
        format.underline=textDecorationLine.includes('underline');
        format.strike=textDecorationLine.includes('line-through');
      }
      values[r][c]=value;
      formats[r][c]=Object.keys(format).length?format:undefined;
      for(let dr=0;dr<Math.min(cell.rowSpan,rows.length-r);dr++){
        for(let dc=0;dc<cell.colSpan;dc++){
          if(dr===0&&dc===0)continue;
          (values[r+dr]??=[])[c+dc]='';
        }
      }
      c+=cell.colSpan;
    }
  });
  return {values,formats};
}

export function pasteGrid(source,mode,height,width,addressAt,view){
  const {clip}=source;
  const valuesOnly=['values','numbers'].includes(mode);
  if(mode==='link'&&(!clip?.origin||clip.view!==view))throw Error('연결하여 붙여넣기는 같은 시트에서 복사한 셀을 선택하세요.');
  const external=source.html&&mode!=='formulas'&&mode!=='formulaNumbers'?externalTable(view,source.html):null;
  const text=clip?(valuesOnly?clip.values:clip.text):source.text;
  if(!clip&&!external&&!text)throw Error('클립보드에 붙여넣을 내용이 없습니다.');
  const table=external?.values??parseTsv(text??'');
  const formats=clip?.formats??external?.formats;
  if(mode==='formats'&&!formats?.some(row=>row.some(Boolean)))throw Error('복사한 데이터에 적용할 수 있는 셀 서식이 없습니다.');
  if(!clip&&valuesOnly&&table.some(row=>row.some(v=>v.trimStart().startsWith('='))))throw Error('복사한 데이터에 계산된 값이 없습니다. 원본에서 값으로 복사해 주세요.');
  const sourceHeight=table.length,sourceWidth=Math.max(1,...table.map(row=>row.length));
  const transpose=mode==='transpose';
  const blockHeight=transpose?sourceWidth:sourceHeight,blockWidth=transpose?sourceHeight:sourceWidth;
  const singleTarget=height===1&&width===1;
  if(!singleTarget&&(height<blockHeight||width<blockWidth)){
    throw Error('원본이 들어갈 범위를 선택하거나 시작 셀 하나를 선택해 주세요.');
  }
  // Excel repeats only complete blocks. Otherwise, paste one block at the selection's start.
  const repeated=!singleTarget&&height%blockHeight===0&&width%blockWidth===0;
  const rows=repeated?height:blockHeight,columns=repeated?width:blockWidth;
  const keepStyles=['all','formats','numbers','formulaNumbers','transpose'].includes(mode);
  return Array.from({length:rows},(_,r)=>Array.from({length:columns},(_,c)=>{
    const dr=r%blockHeight,dc=c%blockWidth;
    const sr=transpose?dc:dr,sc=transpose?dr:dc;
    let value=table[sr]?.[sc]??'';
    const origin=clip?.origin&&(clip.sourceAt?.(sr,sc)??{row:clip.origin.row+sr,column:clip.origin.column+sc});
    if(mode==='link')value='=$'+excelColumn(origin.column)+'$'+origin.row;
    else if(mode==='formats')value=undefined;
    else if(origin&&!valuesOnly&&value.startsWith('=')){
      const address=addressAt(r,c);
      if(address)value=shiftExpression(value,address.row-origin.row,address.column-origin.column);
    }
    let format=keepStyles?formats?.[sr]?.[sc]:undefined;
    if(format&&['numbers','formulaNumbers'].includes(mode)){
      format=Object.fromEntries(numberFields.filter(key=>key in format).map(key=>[key,format[key]]));
    }
    return {value,format};
  }));
}
export const clipboardTsv=matrix=>matrix.map(row=>row.map(v=>'"'+String(v??'').replaceAll('"','""')+'"').join('\t')).join('\n');
