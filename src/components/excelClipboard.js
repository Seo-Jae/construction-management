import {excelColumn} from '../utils/laborWorkbookLayout.js';

const spreadsheet='urn:schemas-microsoft-com:office:spreadsheet';
const clipboardRows=100_000;
const maxRow=1_048_576,maxColumn=16_384;
const formats={
  Continuous:'solid',Dash:'dashed',Dot:'dotted',Double:'double',
  DashDot:'dashed',DashDotDot:'dashed',
};

function attribute(node,name){
  return node?.getAttributeNS(spreadsheet,name)??node?.getAttribute('ss:'+name);
}

function child(node,localName){
  return Array.from(node?.children??[]).find(item=>item.localName===localName);
}

function styleFromXml(node){
  const style={};
  const font=child(node,'Font'),fill=child(node,'Interior'),alignment=child(node,'Alignment');
  const number=attribute(child(node,'NumberFormat'),'Format');
  const color=attribute(font,'Color'),background=attribute(fill,'Color');
  const horizontal=attribute(alignment,'Horizontal')?.toLowerCase();
  const vertical=attribute(alignment,'Vertical')?.toLowerCase();
  if(color)style.color=color;
  if(background)style.fill=background;
  if(font){
    const name=attribute(font,'FontName'),size=Number(attribute(font,'Size'));
    if(name)style.font=name;
    if(size>0)style.fontSize=size;
    for(const [xml,key] of [['Bold','bold'],['Italic','italic'],['StrikeThrough','strike']]){
      const flag=attribute(font,xml);
      if(flag!=null)style[key]=flag==='1';
    }
    if(attribute(font,'Underline'))style.underline=true;
  }
  if(['left','center','right'].includes(horizontal))style.align=horizontal;
  if(['top','center','bottom'].includes(vertical))style.vertical=vertical;
  if(attribute(alignment,'WrapText'))style.wrap=true;
  if(number&&number!=='General'&&number!=='Standard'){
    if(number==='@')style.numberFormat='text';
    else if(number==='Percent'){style.numberFormat='percent';style.decimals=2;}
    else if(number.includes('%')){style.numberFormat='percent';style.decimals=number.match(/\.(0+)/u)?.[1].length??0;}
    else if(/^[#0,.]+(?:;[\s\S]+)?$/.test(number)){
      style.numberFormat=number.includes(',')?'comma':'number';
      style.decimals=number.match(/\.(0+)/)?.[1].length??0;
    }
  }
  for(const border of Array.from(child(node,'Borders')?.children??[])){
    const side=attribute(border,'Position'),line=formats[attribute(border,'LineStyle')];
    if(['Top','Right','Bottom','Left'].includes(side)&&line){
      style['border'+side]=Math.max(1,Math.min(3,Number(attribute(border,'Weight'))||1))+'px '+line+' '+(attribute(border,'Color')||'#000000');
    }
  }
  return Object.keys(style).length?style:undefined;
}

export function excelClipboardTable(xml,window){
  if(typeof xml!=='string'||xml.length>6*1024*1024||/<!DOCTYPE/i.test(xml))return null;
  const book=new window.DOMParser().parseFromString(xml,'application/xml').documentElement;
  if(book?.localName!=='Workbook'||book.namespaceURI!==spreadsheet)return null;
  const table=child(child(book,'Worksheet'),'Table');
  if(!table)return null;
  const values=[],formulas=[],formatsByCell=[],notes=[],widths=[];
  const styles=new Map(Array.from(child(book,'Styles')?.children??[]).map(node=>[attribute(node,'ID'),styleFromXml(node)]));
  let row=0,width=Number(attribute(table,'ExpandedColumnCount'))||0;
  let columnSpec=0;
  const declaredRows=Number(attribute(table,'ExpandedRowCount'))||0;
  if(width>maxColumn||declaredRows>clipboardRows||width*declaredRows>clipboardRows)return null;
  for(const line of table.children){
    if(line.localName==='Column'){
      columnSpec=Math.max(columnSpec,Number(attribute(line,'Index'))-1||0);
      const last=Math.min(maxColumn,columnSpec+Math.max(0,Number(attribute(line,'Span'))||0)+1);
      const pixels=Number(attribute(line,'Width'))*4/3;
      if(Number.isFinite(pixels)&&pixels>0)for(let c=columnSpec;c<last;c++)widths[c]=pixels;
      columnSpec=last;
      continue;
    }
    if(line.localName!=='Row')continue;
    row=Math.max(row,Number(attribute(line,'Index'))-1||0);
    if(row>=clipboardRows)return null;
    values[row]=[];
    formulas[row]=[];
    formatsByCell[row]=[];
    let column=0;
    for(const cell of line.children){
      if(cell.localName!=='Cell')continue;
      column=Math.max(column,Number(attribute(cell,'Index'))-1||0);
      if(column>=maxColumn||(row+1)*(column+1)>clipboardRows)return null;
      const data=child(cell,'Data');
      values[row][column]=data?.textContent??'';
      formulas[row][column]=attribute(cell,'Formula');
      formatsByCell[row][column]=styles.get(attribute(cell,'StyleID'));
      const comment=child(cell,'Comment');
      const note=child(comment,'Data')?.textContent;
      if(note)(notes[row]??=[])[column]={note,noteVisible:attribute(comment,'ShowAlways')==='1'};
      column+=Math.max(0,Number(attribute(cell,'MergeAcross'))||0)+1;
    }
    width=Math.max(width,column);
    row+=Math.max(0,Number(attribute(line,'Span'))||0)+1;
    if(row*width>clipboardRows)return null;
  }
  const height=Math.max(declaredRows,row);
  if(!height||!width||height*width>clipboardRows)return null;
  for(let i=0;i<height;i++){
    values[i]??=[];
    values[i].length=width;
  }
  return {values,formulas,formats:formatsByCell,notes,widths};
}

export function excelR1C1ToA1(formula,address,transpose=false){
  if(!formula||!address)return formula;
  const axis=/^(?:\[([+-]?\d+)\]|(\d+))?$/;
  function position(text,anchor){
    const [,offset,fixed]=axis.exec(text??'');
    return fixed?{index:Number(fixed)-1,absolute:true}:{index:anchor+Number(offset??0),absolute:false};
  }
  // Protect string literals, quoted sheet names and function names.
  const references=/"(?:[^"]|"")*"|'(?:[^']|'')*'|[A-Z_][\w.]*(?=\s*\()|(?<![\w.])R(\[[+-]?\d+\]|\d+)?C(\[[+-]?\d+\]|\d+)?(?![\w.(])/gi;
  return formula.replace(references,(token,row,column)=>{
    if(!/^R(?:\[|\d|C)/i.test(token)||!/^R(?:\[[+-]?\d+\]|\d+)?C(?:\[[+-]?\d+\]|\d+)?$/i.test(token))return token;
    const relativeRow=!row||row.startsWith('['),relativeColumn=!column||column.startsWith('[');
    const r=position(transpose&&relativeRow&&relativeColumn?column:row,address.row-1);
    const c=position(transpose&&relativeRow&&relativeColumn?row:column,address.column);
    if(r.index<0||r.index>=maxRow||c.index<0||c.index>=maxColumn)return '#REF!';
    return (c.absolute?'$':'')+excelColumn(c.index)+(r.absolute?'$':'')+(r.index+1);
  });
}
