export const ARROW_STEPS={
  ArrowUp:[-1,0],ArrowDown:[1,0],ArrowLeft:[0,-1],ArrowRight:[0,1],
};

export const isWorksheetFormula=value=>String(value??'').trimStart().startsWith('=');

export function worksheetF2TextMode(value,textMode){
  return isWorksheetFormula(value)?!textMode:true;
}

export function worksheetEntryArrow(event,value,textMode){
  if(textMode||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey||event.isComposing||
    isWorksheetFormula(value))return null;
  return ARROW_STEPS[event.key]??null;
}

export function worksheetPageKey(event){
  if(event.ctrlKey||event.metaKey||event.isComposing)return null;
  if(event.key!=='PageUp'&&event.key!=='PageDown')return null;
  return {horizontal:event.altKey,direction:event.key==='PageDown'?1:-1};
}

export function worksheetTraversalKey(event){
  if(event.ctrlKey||event.metaKey||event.altKey||event.isComposing)return null;
  if(event.key!=='Enter'&&event.key!=='Tab')return null;
  return {across:event.key==='Tab',direction:event.shiftKey?-1:1};
}

const formatToggles={b:'bold',i:'italic',u:'underline','2':'bold','3':'italic','4':'underline','5':'strike'};
const quickNumberFormats={
  Backquote:{numberFormat:'',decimals:''},
  Digit1:{numberFormat:'number',decimals:2,thousands:true,negativeStyle:''},
  Digit2:{numberFormat:'time',timeStyle:'오전/오후 h:mm'},
  Digit3:{numberFormat:'date',dateStyle:'yyyy-mm-dd'},
  Digit4:{numberFormat:'currency',decimals:2,thousands:true,negativeStyle:'parentheses'},
  Digit5:{numberFormat:'percent',decimals:0},
  Digit6:{numberFormat:'scientific',decimals:2},
};

export function worksheetFormatShortcut(event,format={}){
  if((!event.ctrlKey&&!event.metaKey)||event.altKey||event.isComposing)return null;
  if(event.shiftKey)return quickNumberFormats[event.code]??null;
  const field=formatToggles[event.key.toLowerCase()];
  return field?{[field]:!format[field]}:null;
}

export function worksheetPageViewport(view,table){
  const style=node=>view.ownerDocument.defaultView.getComputedStyle(node);
  const heading=table.tHead;
  const gutter=table.querySelector('.lw-grid-corner,.lw-contract-corner,.lw-construction-row-index');
  let top=heading&&style(heading).position==='sticky'?heading.getBoundingClientRect().height:0;
  // On daily sheets the summary scrolls away between the letters and the roster headings.
  if(!top&&heading&&table.classList?.contains('lw-template-daily')){
    for(const row of [heading.rows[0], ...Array.from(heading.rows).slice(-2)]){
      if(row&&style(row).position==='sticky')top+=row.getBoundingClientRect().height;
    }
  }
  const left=gutter&&style(gutter).position==='sticky'?gutter.getBoundingClientRect().width:0;
  return {top,left,width:Math.max(1,view.clientWidth-left),height:Math.max(1,view.clientHeight-top)};
}

// The offsets describe the displayed cells, plus a uniformly sized virtual tail.
export function worksheetPageDestination(index,distance,direction,{indices,offsets,extraFirst,extraCount,extraSize,skip}){
  const baseCount=indices.length,count=baseCount+extraCount;
  if(!count)return null;
  const offset=position=>position<=baseCount?offsets[position]:offsets[baseCount]+(position-baseCount)*extraSize;
  const virtual=index-extraFirst;
  const current=virtual>=0&&virtual<extraCount?baseCount+virtual:Math.max(0,indices.indexOf(index));
  const aim=offset(current)+distance*direction;
  let low=0,high=count-1;
  while(low<high){
    const middle=Math.ceil((low+high)/2);
    if(offset(middle)<=aim)low=middle;
    else high=middle-1;
  }
  const indexAt=position=>position<baseCount?indices[position]:extraFirst+position-baseCount;
  const first=direction>0?current+1:0,last=direction>0?count-1:current-1;
  let before=Math.min(low,last),after=Math.max(low+1,first);
  while(before>=first&&skip?.(indexAt(before)))before--;
  while(after<=last&&skip?.(indexAt(after)))after++;
  let next=current;
  if(before>=first)next=before;
  if(after<=last&&(before<first||Math.abs(offset(after)-aim)<Math.abs(offset(before)-aim)))next=after;
  return {
    index:indexAt(next),
    offset:offset(next),end:offset(next+1),delta:offset(next)-offset(current),
  };
}

export function worksheetPageScroll(previous,delta,first,last,size,frozen){
  const maximum=first-frozen,minimum=Math.min(maximum,last-size);
  return Math.max(0,Math.min(maximum,Math.max(minimum,previous+delta)));
}

export function arrowDestination(start,delta,{step,occupied},jump=false){
  let target=step(start,delta);
  if(!jump)return target;
  const block=occupied(start)&&occupied(target);
  while(block||!occupied(target)){
    const next=step(target,delta);
    if(next.row===target.row&&next.column===target.column||block&&!occupied(next))break;
    target=next;
  }
  return target;
}

export function worksheetArea(first,last=first){
  return [Math.min(first.row,last.row),Math.max(first.row,last.row),
    Math.min(first.column,last.column),Math.max(first.column,last.column)];
}

export function inWorksheetArea([top,bottom,left,right],{row,column}){
  return row>=top&&row<=bottom&&column>=left&&column<=right;
}

function subtractWorksheetArea(area,[top,bottom,left,right]){
  const [a,b,c,d]=area;
  top=Math.max(a,top);bottom=Math.min(b,bottom);
  left=Math.max(c,left);right=Math.min(d,right);
  if(top>bottom||left>right)return [area];
  return [[a,top-1,c,d],[bottom+1,b,c,d],[top,bottom,c,left-1],[top,bottom,right+1,d]]
    .filter(([first,last,start,end])=>first<=last&&start<=end);
}

export function changeWorksheetAreas(areas,area,remove=false){
  if(remove)return areas.flatMap(current=>subtractWorksheetArea(current,area));
  // Prefer the last selected rectangle so a border operation uses its outer edges.
  return [...areas.flatMap(current=>subtractWorksheetArea(current,area)),area];
}

export function packWorksheetAreas(areas,limit=100000){
  const count=areas.reduce((size,[top,bottom,left,right])=>size+(bottom-top+1)*(right-left+1),0);
  if(count>limit)throw Error('한 번에 복사할 수 있는 셀 수를 초과했습니다.');
  const rows=new Set(),columns=new Set();
  for(const [top,bottom,left,right] of areas){
    for(let row=top;row<=bottom;row++)rows.add(row);
    for(let column=left;column<=right;column++)columns.add(column);
  }
  if(rows.size*columns.size!==count)return null;
  const sortedRows=[...rows].sort((a,b)=>a-b),sortedColumns=[...columns].sort((a,b)=>a-b);
  return {rows:sortedRows,columns:sortedColumns,sourceAt:(row,column)=>({row:sortedRows[row],column:sortedColumns[column]})};
}

export function nextWorksheetAreaCell(areas,point,across,direction,available){
  if(!areas.length)return point;
  const activeArea=areas.findIndex(area=>inWorksheetArea(area,point));
  const startArea=activeArea<0?(direction>0?0:areas.length-1):activeArea;
  for(let step=0;step<=areas.length;step++){
    const index=(startArea+step*direction+areas.length)%areas.length;
    const [top,bottom,left,right]=areas[index],height=bottom-top+1,width=right-left+1;
    const stride=across?width:height,size=height*width;
    const current=across?(point.row-top)*width+point.column-left:(point.column-left)*height+point.row-top;
    const first=step===0&&activeArea>=0?current+direction:direction>0?0:size-1;
    for(let offset=first;offset>=0&&offset<size;offset+=direction){
      const outer=Math.floor(offset/stride),inner=offset%stride;
      const candidate={row:top+(across?outer:inner),column:left+(across?inner:outer)};
      if(available(candidate))return candidate;
    }
  }
  return point;
}
