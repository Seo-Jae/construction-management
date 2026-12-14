export function worksheetCoordinateRow(head){
  return head.querySelector(':scope > .lw-letters, :scope > .lw-contract-letters')??head.rows[0];
}

function splitAt(items,hasBreak){
  const groups=[];
  for(const item of items){
    if(!groups.length||hasBreak(item)&&groups.at(-1).length)groups.push([]);
    groups.at(-1).push(item);
  }
  return groups;
}

function cellRanges(section){
  const occupied=[];
  return new Map(Array.from(section.rows,row=>{
    let column=0;
    const cells=Array.from(row.cells,cell=>{
      while(occupied[column]>0)column++;
      const start=column;
      column+=cell.colSpan;
      for(let c=start;c<column;c++)occupied[c]=cell.rowSpan;
      return {cell,start,end:column};
    });
    for(let c=0;c<occupied.length;c++)occupied[c]=Math.max(0,occupied[c]-1);
    return [row,cells];
  }));
}

function cloneRow(row,ranges,columns){
  const copy=row.cloneNode(false);
  copy.removeAttribute('data-page-break');
  for(const {cell,start,end} of ranges.get(row)){
    const span=columns.filter(column=>column>=start&&column<end).length;
    if(!span)continue;
    const next=cell.cloneNode(true);
    next.colSpan=span;
    copy.append(next);
  }
  return copy;
}

// Chromium paginates down a table only. Separate the column bands into printable tables.
export function preparePrintTables(table,settings,{area,fixedRows=false,rowBreaks,columnBreaks}={}){
  const head=table.tHead;
  if(!head?.rows.length)return null;
  const cols=Array.from(table.querySelectorAll(':scope > colgroup > col'));
  const bodies=Array.from(table.tBodies);
  if(!bodies.length||cols.length<2)return null;
  const contentColumns=cols.flatMap((col,index)=>{
    if(index===0)return [];
    const key=index-1;
    return !area?.columns||area.columns.has(key)?[{col,index,key}]:[];
  });
  const renderedRows=bodies.flatMap(body=>Array.from(body.rows)).map((row,key)=>({row,key}));
  const selectedRows=area?.rows?renderedRows.filter(({key})=>area.rows.has(key)):renderedRows;
  const bands=splitAt(contentColumns,({col,key})=>col.hasAttribute('data-print-column-break')||columnBreaks?.has(key));
  const pages=splitAt(selectedRows,({row,key})=>row.hasAttribute('data-page-break')||rowBreaks?.has(key));
  if(!bands.length||(!area&&bands.length===1&&!fixedRows))return null;
  if(!pages.length)pages.push([]);
  const coordinates=worksheetCoordinateRow(head);
  const scale=table.currentCSSZoom||1;
  const widthOf=index=>cols[index].getBoundingClientRect().width/scale;
  const heightOf=row=>row.getBoundingClientRect().height/scale;
  const headCells=cellRanges(head),bodyCells=new Map(bodies.flatMap(body=>[...cellRanges(body)]));
  const wrapper=table.ownerDocument.createElement('div');
  wrapper.className='lw-print-fragments';
  let width=0,height=0;
  pages.forEach((page,pageIndex)=>bands.forEach(band=>{
    const columns=[0,...band.map(({index})=>index)];
    const pageWidth=columns.reduce((sum,index)=>sum+widthOf(index),0);
    const clone=table.cloneNode(false),group=table.ownerDocument.createElement('colgroup');
    clone.style.width=pageWidth+'px';
    for(const index of columns)group.append(cols[index].cloneNode(false));
    clone.append(group);
    const header=head.cloneNode(false);
    const headerRows=Array.from(head.rows).filter(row=>row===coordinates?settings.printHeadings:pageIndex===0||settings.repeatTitles);
    headerRows.forEach(row=>{
      header.append(cloneRow(row,headCells,columns));
    });
    clone.append(header);
    const rows=table.ownerDocument.createElement('tbody');
    for(const {row} of page)rows.append(cloneRow(row,bodyCells,columns));
    clone.append(rows);
    const section=wrapper.appendChild(table.ownerDocument.createElement('section'));
    section.append(clone);
    width=Math.max(width,pageWidth);
    height=Math.max(height,headerRows.reduce((sum,row)=>sum+heightOf(row),0)+
      page.reduce((sum,{row})=>sum+heightOf(row),0));
  }));
  table.after(wrapper);
  table.classList.add('lw-print-source');
  return {width,height,columns:bands.length,cleanup(){wrapper.remove();table.classList.remove('lw-print-source');}};
}
