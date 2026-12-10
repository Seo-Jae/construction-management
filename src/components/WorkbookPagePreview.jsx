import {useLayoutEffect,useRef,useState} from 'react';
import {getPrintGeometry,PRINT_DEFAULTS} from '../utils/laborWorksheetPrint';

// Split only between grid entries. A repeated title consumes space on each new page.
function bands(items,capacity,firstTitle=0,repeatTitle=0){
  const result=[];
  let start=0,size=firstTitle,used=firstTitle;
  for(const item of items){
    if(size>0&&(item.manual||used+item.size>capacity+0.5)&&size!==(result.length?0:firstTitle)){
      result.push({start,size});
      start+=size;size=0;used=repeatTitle;
    }
    size+=item.size;used+=item.size;
  }
  if(size>0)result.push({start,size});
  return result;
}

export default function WorkbookPagePreview({settings=PRINT_DEFAULTS}){
  const layer=useRef(null),[pages,setPages]=useState([]);
  useLayoutEffect(()=>{
    const table=layer.current.previousElementSibling,win=table.ownerDocument.defaultView;
    function measure(){
      const zoom=table.currentCSSZoom||table.getBoundingClientRect().width/table.offsetWidth||1;
      const size=(el,axis)=>el.getBoundingClientRect()[axis]/zoom;
      const head=table.tHead;
      if(!head?.rows.length)return;
      const first=head.rows[0],left=settings.printHeadings?0:size(first.cells[0],'width');
      const top=settings.printHeadings?0:size(first,'height');
      const title=size(head,'height')-top;
      const cols=Array.from(first.cells).slice(settings.printHeadings?0:1).map(c=>({size:size(c,'width')}));
      const rows=[];
      for(const body of table.tBodies){
        for(let i=0;i<body.rows.length;i++){
          const row=body.rows[i],span=Math.max(1,...Array.from(row.cells,c=>c.rowSpan));
          let height=size(row,'height');
          for(let j=1;j<span&&i+1<body.rows.length;j++)height+=size(body.rows[++i],'height');
          rows.push({size:height,manual:row.hasAttribute('data-page-break')});
        }
      }
      const width=cols.reduce((s,c)=>s+c.size,0),height=rows.reduce((s,r)=>s+r.size,title);
      const g=getPrintGeometry(settings,width,height),unit=96/25.4/g.scale;
      const x=bands(cols,(g.pageWidth-2*g.horizontal)*unit);
      const y=bands(rows,(g.pageHeight-2*g.vertical)*unit,title,settings.repeatTitles?title:0);
      setPages(x.flatMap(col=>y.map(row=>({left:left+col.start,top:top+row.start,width:col.size,height:row.size}))));
    }
    measure();
    const resize=new win.ResizeObserver(measure);resize.observe(table);
    const changes=new win.MutationObserver(measure);
    changes.observe(table,{childList:true,subtree:true,attributes:true,attributeFilter:['data-page-break','rowspan','colspan','style']});
    return ()=>{resize.disconnect();changes.disconnect()};
  },[settings]);
  return <div className="lw-preview-pages" ref={layer} aria-label="인쇄 페이지 구분">
    {pages.map((style,i)=><div key={i} style={style}><span>{i+1}페이지</span></div>)}
  </div>;
}
