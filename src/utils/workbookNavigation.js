export const ARROW_STEPS={
  ArrowUp:[-1,0],ArrowDown:[1,0],ArrowLeft:[0,-1],ArrowRight:[0,1],
};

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
  const activeArea=areas.findIndex(area=>inWorksheetArea(area,point));
  for(let step=0;step<=areas.length;step++){
    const index=(Math.max(0,activeArea)+step*direction+areas.length)%areas.length;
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
