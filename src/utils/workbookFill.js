export function fillArea(source, row, column) {
  const [top,bottom,left,right]=source;
  const dr=row<top?row-top:Math.max(0,row-bottom);
  const dc=column<left?column-left:Math.max(0,column-right);
  if(!dr&&!dc)return null;
  if(Math.abs(dr)>=Math.abs(dc))return [Math.min(top,row),Math.max(bottom,row),left,right];
  return [top,bottom,Math.min(left,column),Math.max(right,column)];
}

const wrap=(index,length)=>((index%length)+length)%length;

function series(values,alternate){
  if(values.every(value=>typeof value==='number'&&Number.isFinite(value))){
    if(values.length===1)return alternate?offset=>values[0]+offset:undefined;
    if(alternate)return undefined;
    const step=values[1]-values[0];
    if(values.every((value,index)=>Math.abs(value-(values[0]+index*step))<1e-9)){
      return offset=>Number((values[0]+step*offset).toPrecision(15));
    }
  }
  const parts=values.map(value=>typeof value==='string'&&!value.startsWith('=')&&value.match(/^(.*?)(\d+)$/u));
  if(!alternate&&parts.every(Boolean)&&parts.every(part=>part[1]===parts[0][1])){
    const step=parts.length===1?1:Number(parts[1][2])-Number(parts[0][2]);
    const start=Number(parts[0][2]);
    if(parts.every((part,index)=>Number(part[2])===start+index*step)){
      const width=parts[0][2].startsWith('0')?parts[0][2].length:0;
      return offset=>{
        const value=start+step*offset;
        return parts[0][1]+(value<0?'-':'')+String(Math.abs(value)).padStart(width,'0');
      };
    }
  }
}

export function eachFillCell(source, target, {read, shift, alternate, copyOnly, visit}) {
  const [top,bottom,left,right]=source;
  const vertical=target[0]!==top||target[1]!==bottom;
  const lanes=vertical
    ?Array.from({length:right-left+1},(_,c)=>Array.from({length:bottom-top+1},(_,r)=>read(top+r,left+c)))
    :Array.from({length:bottom-top+1},(_,r)=>Array.from({length:right-left+1},(_,c)=>read(top+r,left+c)));
  const generators=lanes.map(values=>series(values,alternate));
  for(let row=target[0];row<=target[1];row++){
    for(let column=target[2];column<=target[3];column++){
      if(row>=top&&row<=bottom&&column>=left&&column<=right)continue;
      const fromRow=top+wrap(row-top,bottom-top+1);
      const fromColumn=left+wrap(column-left,right-left+1);
      const generate=generators[vertical?column-left:row-top];
      const generated=copyOnly?.(row,column)?undefined:generate?.(vertical?row-top:column-left);
      visit(row,column,generated??shift(read(fromRow,fromColumn),fromRow,fromColumn,row,column));
    }
  }
}
