import {copyFormat} from '../utils/laborSheetFormatting';
import {excelColumn} from '../utils/laborWorkbookLayout';
import {parseTsv} from '../utils/laborSheetGrid';
import {parseInsertAddress} from '../utils/laborWorkbookInsert';
import {shiftExpression} from '../utils/workbookExpression';

const clips=new WeakMap();
const clipboardType='application/x-labor-workbook-copy';
export function writeWorkbookCopy(win,data,text){
  data.setData('text/plain',text);
  const clip=clips.get(win);
  if(clip)data.setData(clipboardType,clip.token);
}
export function readWorkbookCopy(win,data){
  const clip=clips.get(win);
  if(clip&&data.getData(clipboardType)===clip.token)return clip.text;
  return data.getData('text/plain').replace(/\r\n/g,'\n');
}
export function rememberCopy(view,text,values,readFormat,start){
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
  function stop(){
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
  const formats=origin&&readFormat?parseTsv(text).map((row,i)=>row.map((_,j)=>copyFormat(readFormat(origin.row+i,origin.column+j)??{}))):null;
  clips.set(win,{text,values,origin,view,formats,stop,token:win.crypto.randomUUID()});
  observer.observe(view,{childList:true,subtree:true});draw();
  win.addEventListener('keydown',key,true);win.addEventListener('pagehide',stop);
}
export function copiedFormats(win,text,mode){
  const clip=clips.get(win);
  if(clip?.text!==text||!clip.formats)return null;
  if(mode!=='numbers'&&mode!=='formulaNumbers')return clip.formats;
  const fields=['numberFormat','decimals','thousands','symbol','customFormat'];
  return clip.formats.map(row=>row.map(style=>Object.fromEntries(fields.filter(k=>k in style).map(k=>[k,style[k]]))));
}
export function pasteMatrix(win,text,mode,destination,view){
  const clip=clips.get(win),same=clip?.text===text;
  if(mode==='link'&&(!same||!clip.origin||clip.view!==view))throw Error('연결하여 붙여넣기는 같은 시트에서 복사한 셀을 선택하세요.');
  const table=parseTsv(same&&['values','numbers'].includes(mode)?clip.values:text);
  if(!same&&['values','numbers'].includes(mode)&&table.some(row=>row.some(v=>v.startsWith('='))))throw Error('계산된 값을 붙여넣으려면 원본 셀을 다시 복사하세요.');
  const target=parseInsertAddress(destination);
  return (mode==='transpose'?Array.from({length:Math.max(...table.map(row=>row.length))},(_,i)=>table.map(row=>row[i]??'')):table)
    .map((row,r)=>row.map((v,c)=>{
      if(mode==='link')return '=$'+excelColumn(clip.origin.column+c)+'$'+(clip.origin.row+r);
      if(['values','numbers'].includes(mode)||!same||!target||!clip.origin||!v.startsWith('='))return v;
      return shiftExpression(v,target.row-clip.origin.row+(mode==='transpose'?r-c:0),target.column-clip.origin.column+(mode==='transpose'?c-r:0));
    }));
}
export const clipboardTsv=matrix=>matrix.map(row=>row.map(v=>'"'+String(v??'').replaceAll('"','""')+'"').join('\t')).join('\n');
