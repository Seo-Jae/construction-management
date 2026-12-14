import WorkbookPrintHandles from './WorkbookPrintHandles';
import {worksheetCoordinateRow} from './WorkbookPrintTables';
import {useLayoutEffect,useRef,useState} from 'react';
import {getPrintGeometry,PRINT_DEFAULTS} from '../utils/laborWorksheetPrint';

// Split only between grid entries. A repeated title consumes space on each new page.
function bands(items,capacity,firstTitle=0,repeatTitle=0,automatic=true,firstReserve=0){
  const result=[];
  let start=0,size=firstTitle,used=firstTitle+firstReserve;
  for(const [index,item] of items.entries()){
    if(size>0&&(item.manual||automatic&&used+item.size>capacity+0.5)&&size!==(result.length?0:firstTitle)){
      result.push({start,size,next:index});
      start+=size;size=0;used=repeatTitle;
    }
    size+=item.size;used+=item.size;
  }
  if(size>0)result.push({start,size});
  return result;
}

// Limit the page guides to the used range while keeping the full worksheet on screen.
function printExtent(items){
  const first=items.findIndex(item=>item.included);
  const last=items.findLastIndex(item=>item.included);
  const sum=items=>items.reduce((total,item)=>total+item.size,0);
  return first<0?{start:0,size:0,items:[],first:0,last:-1}:
    {start:sum(items.slice(0,first)),size:sum(items.slice(first,last+1)),items:items.slice(first,last+1),first,last};
}

export default function WorkbookPagePreview({settings=PRINT_DEFAULTS,columns,rows,outsideColumns=0,outsideRows=0,printArea,breakPositions,onAreaChange,onBreakChange}){
  const layer=useRef(null),[layout,setLayout]=useState({pages:[],outside:[],boundary:null});
  useLayoutEffect(()=>{
    const table=layer.current.previousElementSibling,win=table.ownerDocument.defaultView;
    const head=table.tHead;
    if(!head?.rows.length)return;
    function measure(){
      const box=table.getBoundingClientRect();
      const zoom=table.currentCSSZoom||box.width/table.offsetWidth||1;
      const size=(el,axis)=>el.getBoundingClientRect()[axis]/zoom;
      const coordinates=worksheetCoordinateRow(head);
      const gutter=size(coordinates.cells[0],'width'),coordinateHeight=size(coordinates,'height');
      const leadingTitle=Array.from(head.rows).slice(0,coordinates.sectionRowIndex)
        .reduce((height,row)=>height+size(row,'height'),0);
      const letters=leadingTitle+coordinateHeight;
      const title=size(head,'height')-letters;
      const measuredColumns=Array.from(coordinates.cells).slice(1).map((c,i)=>({size:size(c,'width'),
        included:i<coordinates.cells.length-1-outsideColumns,printable:i<coordinates.cells.length-1-outsideColumns}));
      const measuredRows=[];
      if(!rows){
        for(const body of table.tBodies){
          for(let i=0;i<body.rows.length;i++){
            const row=body.rows[i],span=Math.max(1,...Array.from(row.cells,c=>c.rowSpan));
            let height=size(row,'height');
            for(let j=1;j<span&&i+1<body.rows.length;j++)height+=size(body.rows[++i],'height');
            measuredRows.push({size:height,manual:row.hasAttribute('data-page-break'),included:i<body.rows.length-outsideRows,printable:i<body.rows.length-outsideRows});
          }
        }
      }
      const buildAxis=(axis,source)=>{
        const selected=printArea?.[axis],breaks=breakPositions?.[axis];
        const entries=source.map((item,index)=>{
          const key=item.key??index;
          return {...item,key,included:selected?item.printable!==false&&selected.has(key):item.included,
            manual:breaks?breaks.includes(key):item.manual};
        });
        return {entries,extent:printExtent(entries),automatic:!breaks};
      };
      const columnAxis=buildAxis('columns',columns??measuredColumns);
      const rowAxis=buildAxis('rows',rows??measuredRows);
      const horizontal=columnAxis.extent,vertical=rowAxis.extent;
      const firstTitle=vertical.start===0?title:0;
      const left=gutter+horizontal.start;
      const top=letters+(firstTitle?0:title+vertical.start);
      const width=horizontal.size,height=vertical.size+firstTitle;
      const bounds={left,top,width,height};
      // The header stays above the scrolling guides so its mask must move with the frozen rows.
      head.style.setProperty('--lw-preview-letters',letters+'px');
      head.style.setProperty('--lw-preview-gutter',gutter+'px');
      head.style.setProperty('--lw-preview-head-start',(firstTitle?left:0)+'px');
      head.style.setProperty('--lw-preview-head-width',(firstTitle?width:0)+'px');
      const shade='var(--lw-preview-shade)';
      const from=(left-gutter)+'px',to=(left-gutter+width)+'px';
      head.style.setProperty('--lw-preview-head-mask',firstTitle
        ?'linear-gradient(to right,'+shade+' '+from+',transparent '+from+' '+to+','+shade+' '+to+')'
        :shade);

      const tableWidth=box.width/zoom,tableHeight=box.height/zoom;
      const outside=[
        {left:gutter,top:letters,width:left-gutter,height:tableHeight-letters},
        {left:left+width,top:letters,width:tableWidth-left-width,height:tableHeight-letters},
        {left,top:letters,width,height:top-letters},
        {left,top:top+height,width,height:tableHeight-top-height},
      ].filter(rect=>rect.width>0.5&&rect.height>0.5);
      const printedCoordinates=settings.printHeadings?coordinateHeight:0;
      const printedLeadingTitle=firstTitle?leadingTitle:0;
      const g=getPrintGeometry(settings,width+(settings.printHeadings?gutter:0),height+printedCoordinates+printedLeadingTitle);
      const unit=96/25.4/g.scale;
      const x=bands(horizontal.items,(g.pageWidth-2*g.horizontal)*unit-(settings.printHeadings?gutter:0),0,0,columnAxis.automatic);
      const y=bands(vertical.items,(g.pageHeight-2*g.vertical)*unit-printedCoordinates,
        firstTitle,settings.repeatTitles?title+leadingTitle:0,rowAxis.automatic,printedLeadingTitle);
      const pages=y.flatMap(row=>x.map(col=>({left:left+col.start,top:top+row.start,width:col.size,height:row.size})));
      function guides({entries,extent},segments,start,firstEdge=start){
        const positions=[start];
        for(const entry of entries)positions.push(positions.at(-1)+entry.size);
        positions[0]=firstEdge;
        return {positions,first:extent.first,last:extent.last,keys:entries.map(item=>item.key),
          available:entries.filter(item=>item.printable!==false).length,
          startable:entries.filter(item=>item.startable!==false&&item.printable!==false).length,
          splits:segments.flatMap(segment=>segment.next==null?[]:[extent.first+segment.next])};
      }
      const next={pages,outside,boundary:width&&height?bounds:null,
        guides:{columns:guides(columnAxis,x,gutter),rows:guides(rowAxis,y,letters+title,letters)}};

      setLayout(previous=>JSON.stringify(previous)===JSON.stringify(next)?previous:next);
    }
    measure();
    const resize=new win.ResizeObserver(measure);resize.observe(table);
    resize.observe(table.tHead);
    const changes=new win.MutationObserver(measure);
    if(!rows||!columns)changes.observe(table,{childList:true,subtree:true,attributes:true,attributeFilter:['data-page-break','rowspan','colspan']});
    return ()=>{
      resize.disconnect();changes.disconnect();
      for(const suffix of ['letters','gutter','head-start','head-width','head-mask']){
        head.style.removeProperty('--lw-preview-'+suffix);
      }
    };
  },[settings,columns,rows,outsideColumns,outsideRows,printArea,breakPositions]);
  return <><div className="lw-preview-pages" ref={layer} aria-label="인쇄 페이지 구분">
    {layout.outside.map((style,i)=><div key={i} className="lw-preview-outside" style={style}/>)}
    {layout.pages.map((style,i)=><div key={i} className="lw-preview-page" style={style}><span>{i+1}페이지</span></div>)}
    {layout.boundary&&<div className="lw-preview-boundary" style={layout.boundary}/>}
  </div>
  {layout.boundary&&onAreaChange&&onBreakChange&&<div className="lw-preview-controls">
    <WorkbookPrintHandles layer={layer} bounds={layout.boundary} guides={layout.guides}
      onAreaChange={onAreaChange} onBreakChange={onBreakChange}/>
  </div>}</>;
}
