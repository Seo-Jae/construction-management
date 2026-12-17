import {copyFormat,FONTS,FONT_SIZES} from '../utils/laborSheetFormatting.js';
import {BORDER_FIELDS} from '../utils/workbookCellFormat.js';
import {excelColumn} from '../utils/laborWorkbookLayout.js';
import {parseTsv} from '../utils/laborSheetGrid.js';
import {parseInsertAddress} from '../utils/laborWorkbookInsert.js';
import {mapWorksheetReferences,shiftExpression} from '../utils/workbookExpression.js';
import {excelClipboardTable,excelR1C1ToA1} from './excelClipboard.js';

const clips=new WeakMap();
let lastCopy;
const clipboardType='application/x-labor-workbook-copy';
const normalizeText=text=>text.replace(/\r\n/g,'\n');

export function isTextClipboardTarget(target){
  return Boolean(target?.closest?.(
    'textarea,select,input:not(.lw-ime-ready):not(.lw-extra-ime-ready),[contenteditable]:not([contenteditable="false"])'
  ));
}

export function writeWorkbookCopy(win,data,text){
  data.setData('text/plain',text);
  const clip=clips.get(win);
  if(clip)data.setData(clipboardType,clip.token);
}

function pasteSource(win,text,html='',token='',native=null){
  const clip=clips.get(win);
  if(lastCopy?.token===token&&token)return {clip:lastCopy};
  if(clip&&!clip.needsConfirmation&&!html&&!native?.xml&&!native?.binary&&typeof text==='string'&&normalizeText(text)===normalizeText(clip.text))return {clip};
  if(text||html||native)lastCopy?.stop();
  return {text:text??'',html,...(native?.xml?{xml:native.xml}:{}),...(native?.binary?{binary:native.binary}:{})};
}
export async function readWorkbookCopy(win,data){
  const text=data.getData('text/plain'),html=data.getData('text/html'),token=data.getData(clipboardType);
  const native=await win.desktopWorkbookPaste?.take();
  return pasteSource(win,text,html,token,native);
}
export async function takeDesktopPaste(win){
  const native=await win.desktopWorkbookPaste?.take();
  if(!native)return null;
  return pasteSource(win,native.text,native.html,undefined,native);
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
      const items=await clipboard.read({unsanitized:['text/html']}).catch(()=>clipboard.read());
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
export function rememberCopy(view,text,values,{readFormat,start,sourceAt,readWidth,worksheet}={}){
  const win=view.ownerDocument.defaultView;
  lastCopy?.stop();
  const edges=new Map();
  const addr=td=>td.dataset.extraAddress||td.dataset.noteAddress;
  for(const mark of view.querySelectorAll('.lw-selection-edge')){
    if(!mark.getClientRects().length||win.getComputedStyle(mark).display==='none')continue;
    const td=mark.closest('td');
    if(td&&addr(td))edges.set(addr(td),['top','right','bottom','left'].filter(side=>mark.hasAttribute('data-'+side)).join(' '));
  }
  const points=[...edges.keys()].map(parseInsertAddress).filter(Boolean);
  const origin=start??(points.length?{row:Math.min(...points.map(p=>p.row)),column:Math.min(...points.map(p=>p.column))}:null);
  const cellSelector='td[data-note-address],td[data-extra-address]';
  let marked=new Set(),frame=null;
  function draw(){
    frame=null;
    const visible=new Set();
    for(const td of view.querySelectorAll(cellSelector)){
      const sides=edges.get(addr(td));
      if(!sides)continue;
      if(td.dataset.copyEdges!==sides)td.dataset.copyEdges=sides;
      visible.add(td);
    }
    for(const td of marked)if(!visible.has(td))delete td.dataset.copyEdges;
    marked=visible;
  }
  const observer=new win.MutationObserver(records=>{
    if(frame!==null||!records.some(({addedNodes})=>Array.from(addedNodes).some(node=>
      node.nodeType===1&&(node.matches(cellSelector)||node.querySelector(cellSelector)))))return;
    frame=win.requestAnimationFrame(draw);
  });
  function requireClipboardCheck(){
    clip.needsConfirmation=true;
  }
  function stop(){
    win.removeEventListener('blur',requireClipboardCheck);
    observer.disconnect();win.removeEventListener('keydown',key,true);win.removeEventListener('pagehide',stop);
    if(frame!==null)win.cancelAnimationFrame(frame);
    for(const td of marked)delete td.dataset.copyEdges;
    marked.clear();
    if(clips.get(win)===clip)clips.delete(win);
    if(lastCopy===clip)lastCopy=null;
  }
  function key(e){
    if(e.key!=='Escape')return;
    const target=e.target;
    if(target.closest?.('.lw-worksheet-menu-popup,[role="dialog"]'))return;
    stop();
    const grid=target.closest?.('.sheet-scroll,.lw-grid-scroll');
    if(!grid||isTextClipboardTarget(target))return;
    // Let the worksheet restore focus while the copied range's outline is cleared.
    e.preventDefault();
  }
  const matrix=origin&&(readFormat||readWidth)?parseTsv(text):null;
  const position=(row,column)=>sourceAt?.(row,column)??{row:origin.row+row,column:origin.column+column};
  const notes=[];
  const formats=readFormat&&matrix?.map((row,r)=>row.map((_,c)=>{
    const point=position(r,c),meta=readFormat(point.row,point.column)??{};
    if(meta.note)(notes[r]??=[])[c]={note:meta.note,noteVisible:Boolean(meta.noteVisible)};
    return copyFormat(meta);
  }));
  const widths=readWidth&&matrix?.[0]?.map((_,i)=>readWidth(position(0,i).column));
  const clip={text,values,origin,sourceAt,view,formats,notes,widths,worksheet,stop,token:win.crypto.randomUUID(),needsConfirmation:false};
  clips.set(win,clip);
  lastCopy=clip;
  win.addEventListener('blur',requireClipboardCheck);
  observer.observe(view,{childList:true,subtree:true});draw();
  win.addEventListener('keydown',key,true);win.addEventListener('pagehide',stop);
}
const numberFields=['numberFormat','decimals','thousands','symbol','negativeStyle','dateStyle','timeStyle','customMask'];
const borderFields=new Set(['border',...BORDER_FIELDS]);
const groupedNumber=/^[+-]?\d{1,3}(,\d{3})+(?:\.\d+)?$/;
const percentNumber=/^[+-]?(?:\d+\.?\d*|\.\d+)%$/;
const textNumberMask=/^['"]?@['"]?$/;
const sideNames=['Top','Right','Bottom','Left'];

function cssHex(color){
  if(/^#[\da-f]{6}$/i.test(color))return color.toUpperCase();
  if(/^#[\da-f]{3}$/i.test(color))return '#'+[...color.slice(1)].map(ch=>ch.repeat(2)).join('').toUpperCase();
  const channels=color.match(/^rgba?\(\s*(\d{1,3}),\s*(\d{1,3}),\s*(\d{1,3})(?:,\s*1)?\s*\)$/i)?.slice(1).map(Number);
  if(channels?.every(n=>n<=255))return '#'+channels.map(n=>n.toString(16).padStart(2,'0')).join('').toUpperCase();
  return {black:'#000000',white:'#FFFFFF',red:'#FF0000',blue:'#0000FF',green:'#008000'}[color];
}

function externalNumberFormat(display,numberMask,numeric){
  if(textNumberMask.test(numberMask))return {numberFormat:'text'};
  const percent=percentNumber.test(display),grouped=groupedNumber.test(display);
  if(!numeric&&!grouped&&!percent)return null;
  const numberFormat=percent||numberMask.includes('%')?'percent':
    grouped||numberMask.includes('#,##0')?'comma':/0\.0/.test(numberMask)?'number':null;
  return numberFormat?{numberFormat,decimals:numberMask.match(/\.([0#]+)/)?.[1].length??display.match(/\.(\d+)%?$/)?.[1].length??0}:null;
}

function readExternalStyle(cell,declarations){
  const format={};
  const {fontWeight,fontStyle,textDecorationLine}=declarations;
  const align=declarations.textAlign||cell.getAttribute('align');
  const vertical=declarations.verticalAlign||cell.getAttribute('valign');
  const font=declarations.fontFamily.split(',')[0].trim().replace(/^['"]|['"]$/g,'');
  const fontSize=parseFloat(declarations.fontSize);
  if(['left','center','right'].includes(align))format.align=align;
  if(['top','middle','bottom'].includes(vertical))format.vertical=vertical==='middle'?'center':vertical;
  if(FONTS.includes(font))format.font=font;
  if(FONT_SIZES.includes(fontSize))format.fontSize=fontSize;
  if(fontWeight)format.bold=fontWeight==='bold'||Number(fontWeight)>=600;
  if(fontStyle)format.italic=fontStyle==='italic';
  if(textDecorationLine){
    format.underline=textDecorationLine.includes('underline');
    format.strike=textDecorationLine.includes('line-through');
  }
  const color=cssHex(declarations.color),fill=cssHex(declarations.backgroundColor);
  if(color)format.color=color;
  if(fill)format.fill=fill;
  if(declarations.whiteSpace)format.wrap=['normal','pre-wrap','break-spaces'].includes(declarations.whiteSpace);
  for(const side of sideNames){
    const style=declarations['border'+side+'Style'];
    const color=cssHex(declarations['border'+side+'Color']);
    const width=parseFloat(declarations['border'+side+'Width']);
    if(color&&['solid','dotted','dashed','double'].includes(style)){
      format['border'+side]=Math.max(1,Math.min(3,Math.round(width)||1))+'px '+style+' '+color;
    }
  }
  return Object.keys(format).length?format:undefined;
}

function externalTable(view,html){
  if(!html)return null;
  const template=view.ownerDocument.createElement('template');
  template.innerHTML=html;
  const rows=[...(template.content.querySelector('table')?.rows??[])];
  if(!rows.length)return null;
  const widths=[];
  for(const column of rows[0].closest('table').querySelectorAll(':scope > col, :scope > colgroup > col')){
    const width=column.style.width||column.getAttribute('width')||'';
    const size=!/%/.test(width)&&parseFloat(width)*(/pt$/i.test(width)?4/3:1);
    const span=Math.min(column.span,16_384-widths.length);
    for(let i=0;i<span;i++)widths.push(Number.isFinite(size)&&size>0?size:undefined);
  }
  const values=[],formats=[],formulas=[];
  const classStyles=new Map();
  let defaultStyle='';
  for(const style of template.content.querySelectorAll('style')){
    for(const [,css] of style.textContent.matchAll(/(?:^|[\n}])\s*td\s*\{([^}]*)\}/gi))defaultStyle+=';'+css;
    for(const [,name,css] of style.textContent.matchAll(/\.([\w-]+)\s*\{([^}]*)\}/g)){
      classStyles.set(name,(classStyles.get(name)??'')+';'+css);
    }
  }
  const declarations=view.ownerDocument.createElement('span').style;
  const parsedStyles=new Map();
  rows.forEach((row,r)=>{
    values[r]??=[];
    formats[r]??=[];
    formulas[r]??=[];
    let c=0;
    for(const cell of row.cells){
      while(values[r][c]!==undefined)c++;
      const display=cell.textContent.trim();
      const raw=cell.getAttribute('x:num');
      const numeric=raw!=null&&raw.trim()!==''&&Number.isFinite(Number(raw));
      const inline=[defaultStyle,...[...cell.classList].map(name=>classStyles.get(name)??''),cell.getAttribute('style')??''].join(';');
      const styleKey=[inline,cell.getAttribute('align'),cell.getAttribute('valign')].join('\u0001');
      let parsed=parsedStyles.get(styleKey);
      if(!parsed){
        declarations.cssText=inline;
        const numberMask=[...inline.matchAll(/(?:^|;)\s*mso-number-format\s*:\s*([^;]+)/gi)].at(-1)?.[1].replaceAll('\\','').trim()??'';
        parsed={numberMask,style:readExternalStyle(cell,declarations)};
        parsedStyles.set(styleKey,parsed);
      }
      const textFormat=textNumberMask.test(parsed.numberMask);
      const value=numeric?String(Number(raw)):!textFormat&&groupedNumber.test(display)?display.replaceAll(',',''):
        !textFormat&&percentNumber.test(display)?String(Number(display.slice(0,-1))/100):cell.textContent.replace(/^\u00a0$/,'');
      values[r][c]=value;
      formulas[r][c]=cell.getAttribute('x:fmla')??cell.getAttribute('ss:formula');
      const format=externalNumberFormat(display,parsed.numberMask,numeric);
      formats[r][c]=format?{...parsed.style,...format}:parsed.style;
      for(let dr=0;dr<Math.min(cell.rowSpan,rows.length-r);dr++){
        for(let dc=0;dc<cell.colSpan;dc++){
          if(dr===0&&dc===0)continue;
          (values[r+dr]??=[])[c+dc]='';
        }
      }
      c+=cell.colSpan;
    }
  });
  return {values,formats,formulas,widths};
}

function transposeFormula(value,origin,address,fromSource,atDestination){
  return mapWorksheetReferences(value,ref=>{
    if(!ref.absoluteColumn&&!ref.absoluteRow){
      return {...ref,row:address.row+ref.column-origin.column,column:address.column+ref.row-origin.row};
    }
    const cell=!ref.sheet&&fromSource(ref);
    if(!cell)return ref;
    const target=atDestination(cell.column,cell.row);
    return target?{...ref,...target,absoluteColumn:ref.absoluteRow,absoluteRow:ref.absoluteColumn}:ref;
  });
}

const arithmeticOperators={add:'+',subtract:'-',multiply:'*',divide:'/'};
const numberValue=value=>{
  if(typeof value==='boolean')return Number(value);
  const text=String(value??'').trim();
  if(groupedNumber.test(text))return Number(text.replaceAll(',',''));
  if(percentNumber.test(text))return Number(text.slice(0,-1))/100;
  return Number(text);
};

function pasteArithmetic(operator,source,destination,sourceValue,valuesOnly){
  const left=numberValue(destination.value),right=numberValue(sourceValue);
  if(!Number.isFinite(right)||!Number.isFinite(left))return source;
  const leftFormula=String(valuesOnly?'':destination.input??'');
  const rightFormula=String(valuesOnly?'':source??'');
  if(leftFormula.startsWith('=')||rightFormula.startsWith('=')){
    const operand=(formula,value)=>formula.startsWith('=')?'('+formula.slice(1)+')':String(value);
    return '='+operand(leftFormula,left)+operator+operand(rightFormula,right);
  }
  if(operator==='/'&&right===0)return '=#DIV/0!';
  const calculated=operator==='+'?left+right:operator==='-'?left-right:operator==='*'?left*right:left/right;
  return Number.isFinite(calculated)?String(Number(calculated.toPrecision(15))):'=#NUM!';
}

function linkPrefix(clip,view,worksheet){
  if(!clip?.origin)throw Error('연결할 원본 시트의 셀을 먼저 복사해 주세요.');
  const source=clip.worksheet;
  if(!source&&!worksheet&&clip.view===view)return '';
  if(!source||!worksheet||source.workbook!==worksheet.workbook||source.month!==worksheet.month){
    throw Error('같은 문서의 같은 작성월에서 복사한 셀을 선택하세요.');
  }
  if(source.sheet===worksheet.sheet)return '';
  if(!source.referenceName)throw Error('다른 시트의 수식에서 참조할 수 있는 원본 셀을 선택하세요.');
  return "'"+source.referenceName.replaceAll("'","''")+"'!";
}

export function pasteGrid(source,option,height,width,addressAt,view,{readDestination,worksheet}={}){
  const mode=option==='transpose'?'all':option?.mode??option;
  const transpose=mode!=='widths'&&(option==='transpose'||option?.transpose===true);
  const operator=arithmeticOperators[option?.operation];
  const pasteWidths=mode==='widths'||mode==='withWidths';
  const {clip,xml,binary}=source;
  const valuesOnly=['values','numbers','valuesFormats'].includes(mode);
  const link=mode==='link';
  const prefix=link?linkPrefix(clip,view,worksheet):'';
  const external=source.html?externalTable(view,source.html):null;
  const native=xml?excelClipboardTable(xml,view.ownerDocument.defaultView):null;
  const text=clip?(valuesOnly?clip.values:clip.text):source.text;
  if(!clip&&!external&&!native&&!text)throw Error('클립보드에 붙여넣을 내용이 없습니다.');
  const table=native?.values??external?.values??parseTsv(text??'',{keepTrailingEmptyRow:link});
  if(!clip&&!native&&valuesOnly&&table.some(row=>row.some(v=>v.trimStart().startsWith('='))))throw Error('복사한 데이터에 계산된 값이 없습니다. 원본에서 값으로 복사해 주세요.');
  const sourceHeight=table.length,sourceWidth=Math.max(1,...table.map(row=>row.length));
  const copiedBinary=binary?.height===sourceHeight&&binary.width===sourceWidth?binary:null;
  const binaryFormulas=new Map(copiedBinary?.formulas?.map(([r,c,formula])=>[r+':'+c,formula]));
  const binaryMasks=new Map(copiedBinary?.numberMasks?.map(([r,c,mask])=>[r+':'+c,mask]));
  const widthAt=c=>clip?.widths?.[c]??native?.widths?.[c]??external?.widths?.[c];
  if(mode==='widths'&&!Array.from({length:sourceWidth},(_,c)=>widthAt(c)).some(Boolean))throw Error('복사한 데이터에 원본 열 너비가 없습니다.');
  if(mode==='formats'&&!binaryMasks.size&&![clip?.formats,external?.formats,native?.formats].some(grid=>grid?.some(row=>row.some(Boolean))))throw Error('복사한 데이터에 적용할 수 있는 셀 서식이 없습니다.');
  function formatAt(r,c){
    if(clip)return clip.formats?.[r]?.[c];
    const htmlStyle=external?.formats[r]?.[c],xmlStyle=native?.formats[r]?.[c];
    const numberMask=binaryMasks.get(r+':'+c);
    const numberStyle=numberMask&&externalNumberFormat(table[r]?.[c]??'',numberMask,true);
    return xmlStyle||numberStyle?{...htmlStyle,...xmlStyle,...numberStyle}:htmlStyle;
  }
  const r1c1At=(r,c)=>native?.formulas[r]?.[c]??external?.formulas[r]?.[c];
  const blockHeight=transpose?sourceWidth:sourceHeight,blockWidth=transpose?sourceHeight:sourceWidth;
  const singleTarget=height===1&&width===1;
  // Excel repeats only complete blocks. Otherwise, paste one block at the selection's start.
  const repeated=!singleTarget&&height%blockHeight===0&&width%blockWidth===0;
  const rows=repeated?height:blockHeight,columns=repeated?width:blockWidth;
  const keepStyles=['all','formats','numbers','formulaNumbers','valuesFormats','sourceTheme','noBorders','withWidths'].includes(mode);
  const pasteNotes=['all','notes','sourceTheme','noBorders','withWidths'].includes(mode);
  const values=operator&&clip?parseTsv(clip.values):table;
  const inputs=valuesOnly&&clip&&option?.skipBlanks?parseTsv(clip.text):table;
  const sourceAt=(r,c)=>{
    if(clip?.origin)return clip.sourceAt?.(r,c)??{row:clip.origin.row+r,column:clip.origin.column+c};
    if(copiedBinary)return {row:copiedBinary.row+r,column:copiedBinary.column+c};
    return null;
  };
  let sourceIndices;
  const fromSource=ref=>{
    if(!sourceIndices){
      sourceIndices=new Map();
      for(let r=0;r<sourceHeight;r++)for(let c=0;c<sourceWidth;c++){
        const cell=sourceAt(r,c);
        if(cell)sourceIndices.set(cell.row+':'+cell.column,{row:r,column:c});
      }
    }
    return sourceIndices.get(ref.row+':'+ref.column);
  };
  return Array.from({length:rows},(_,r)=>Array.from({length:columns},(_,c)=>{
    const dr=r%blockHeight,dc=c%blockWidth;
    const sr=transpose?dc:dr,sc=transpose?dr:dc;
    let value=native?.values[sr]?.[sc]??table[sr]?.[sc]??'';
    const original=sourceAt(sr,sc),address=addressAt(r,c);
    if(link)return original?.covered?{value:undefined,format:undefined}:
      {value:'='+prefix+'$'+excelColumn(original.column)+'$'+original.row,format:undefined,link:true};
    const input=inputs[sr]?.[sc];
    const formula=binaryFormulas.get(sr+':'+sc)??(clip&&input?.startsWith('=')?input:null);
    const relativeFormula=r1c1At(sr,sc);
    const blank=value===''&&!formula&&!relativeFormula;
    const columnWidth=pasteWidths&&r===0?widthAt(sc):undefined;
    if(option?.skipBlanks&&blank&&mode!=='widths')return {value:undefined,format:undefined,...(columnWidth?{columnWidth}:{})};
    if(mode==='formats'||mode==='widths'||mode==='notes')value=undefined;
    else if(!valuesOnly){
      if(formula&&original&&address)value=transpose
        ?transposeFormula(formula,original,address,fromSource,(tr,tc)=>addressAt(r-dr+tr,c-dc+tc))
        :shiftExpression(formula,address.row-original.row,address.column-original.column);
      else if(relativeFormula)value=excelR1C1ToA1(relativeFormula,address,transpose);
    }
    if(operator&&readDestination&&value!==undefined){
      value=pasteArithmetic(operator,value,readDestination(address)??{},values[sr]?.[sc]??'',valuesOnly);
    }
    let format=keepStyles?formatAt(sr,sc):undefined;
    if(format&&['numbers','formulaNumbers'].includes(mode)){
      format=Object.fromEntries(numberFields.filter(key=>key in format).map(key=>[key,format[key]]));
    }else if(format&&mode==='noBorders'){
      format=Object.fromEntries(Object.entries(format).filter(([key])=>!borderFields.has(key)));
    }
    const note=pasteNotes&&(clip?.notes?.[sr]?.[sc]??native?.notes?.[sr]?.[sc]);
    if(note)format={...format,...note};
    return {value,format,...(columnWidth?{columnWidth}:{})};
  }));
}
export function clipboardTsv(matrix){
  return matrix.map(row=>row.map(value=>{
    const text=String(value??'');
    return /[\t\r\n"]/.test(text)?'"'+text.replaceAll('"','""')+'"':text;
  }).join('\t')).join('\n');
}

export function pastedColumnWidths(targets){
  const widths=new Map();
  for(const {block,addressAt} of targets)block[0]?.forEach(({columnWidth},index)=>{
    if(columnWidth)widths.set(addressAt(0,index).column,columnWidth);
  });
  return [...widths];
}
