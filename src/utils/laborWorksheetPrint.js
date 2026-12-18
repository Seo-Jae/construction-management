export const PAPER_SIZES={A3:[297,420],A4:[210,297],Letter:[215.9,279.4],Legal:[215.9,355.6]};
export const PAGE_MARGINS={normal:[12,12],narrow:[8,8],wide:[22,20]};
export const PAGE_THEMES={default:'#002060',teal:'#164d52',slate:'#384b5d'};
export const PRINT_DEFAULTS={
  paper:'A3',orientation:'landscape',margins:'narrow',scale:65,width:1,height:0,
  headings:true,printHeadings:false,printGridlines:true,repeatTitles:true,theme:'default',font:'맑은 고딕',
};
const payrollPrintPrefix='payroll-slot:';
const blankPayrollIndex=key=>/^__blank:payroll:(\d+)$/.exec(key)?.[1];
export const payrollPrintRowKey=index=>payrollPrintPrefix+index;

function payrollPrintLists(settings){
  return [settings?.printArea?.rows,settings?.pageBreaks,settings?.printBreakPositions?.rows].filter(Array.isArray);
}

export function payrollPrintNeedsArchive(state){
  const keys=new Set(state.payroll.map(row=>row.id));
  return payrollPrintLists(state.sheetSettings?.payroll).some(list=>list.some(key=>
    typeof key==='string'&&!key.startsWith(payrollPrintPrefix)&&!key.startsWith('extra-row:')&&
    blankPayrollIndex(key)===undefined&&!keys.has(key)));
}

export function normalizePayrollPrintRows(state,archivedPayroll=[]){
  const settings=state.sheetSettings?.payroll;
  const rowLists=payrollPrintLists(settings);
  if(!rowLists.some(keys=>keys.some(key=>typeof key==='string'&&!key.startsWith(payrollPrintPrefix)&&!key.startsWith('extra-row:'))))
    return state;
  const slots=new Map(archivedPayroll.map((row,index)=>[row.id,index]));
  state.payroll.forEach((row,index)=>slots.set(row.id,index));
  const area=Array.isArray(settings.printArea?.rows)?settings.printArea.rows:[];
  const slotOf=key=>typeof key==='string'&&key.startsWith(payrollPrintPrefix)?Number(key.slice(payrollPrintPrefix.length)):slots.get(key);
  const firstKnown=area.findIndex(key=>Number.isInteger(slotOf(key)));
  const areaStart=firstKnown>=0?Math.max(0,slotOf(area[firstKnown])-firstKnown):0;
  const firstBlank=area.findIndex(key=>blankPayrollIndex(key)!==undefined);
  // The old list contains the occupied rows at the time of selection, followed by relative blank IDs.
  const preceding=firstBlank>0?area.slice(0,firstBlank):[];
  const priorAreaEnd=preceding.reduce((next,key,index)=>typeof key==='string'&&!key.startsWith('extra-row:')?
    Math.max(next,(slotOf(key)??areaStart+index)+1):next,0);
  const blankStart=firstBlank===0?0:priorAreaEnd||state.payroll.length;
  function convert(keys,printArea=false){
    return [...new Set(keys.flatMap((key,index)=>{
      if(typeof key!=='string')return [];
      if(key.startsWith(payrollPrintPrefix)||key.startsWith('extra-row:'))return [key];
      const blank=blankPayrollIndex(key);
      if(blank!==undefined)return [payrollPrintRowKey(blankStart+Number(blank))];
      const known=slots.get(key);
      return known!==undefined||printArea?[payrollPrintRowKey(known??areaStart+index)]:[];
    }))];
  }
  const next={...settings};
  if(Array.isArray(settings.printArea?.rows))next.printArea={...settings.printArea,rows:convert(settings.printArea.rows,true)};
  if(Array.isArray(settings.pageBreaks))next.pageBreaks=convert(settings.pageBreaks);
  if(Array.isArray(settings.printBreakPositions?.rows))
    next.printBreakPositions={...settings.printBreakPositions,rows:convert(settings.printBreakPositions.rows)};
  return {...state,sheetSettings:{...state.sheetSettings,payroll:next}};
}

export function normalizePageSettings(input={}){
  const allowed=(value,options,fallback)=>options.includes(value)?value:fallback;
  const settings={...PRINT_DEFAULTS};
  for(const [key,options] of Object.entries({
    paper:Object.keys(PAPER_SIZES),orientation:['portrait','landscape'],margins:Object.keys(PAGE_MARGINS),
    theme:Object.keys(PAGE_THEMES),font:['맑은 고딕','돋움','굴림','바탕','Arial'],
  }))settings[key]=allowed(input?.[key],options,settings[key]);
  for(const key of ['width','height'])settings[key]=allowed(input?.[key],[0,1,2,3,4],settings[key]);
  if(Number.isInteger(input?.scale)&&input.scale>=10&&input.scale<=200)settings.scale=input.scale;
  for(const key of ['headings','printHeadings','printGridlines','repeatTitles']){
    if(typeof input?.[key]==='boolean')settings[key]=input[key];
  }
  return settings;
}

export function getPrintGeometry(settings,contentWidth,contentHeight){
  const [short,long]=PAPER_SIZES[settings.paper],landscape=settings.orientation==='landscape';
  const [pageWidth,pageHeight]=landscape?[long,short]:[short,long];
  const [vertical,horizontal]=PAGE_MARGINS[settings.margins],pxPerMm=96/25.4;
  const widthRatio=settings.width&&contentWidth>0?(pageWidth-horizontal*2)*pxPerMm*settings.width/contentWidth:Infinity;
  const heightRatio=settings.height&&contentHeight>0?(pageHeight-vertical*2)*pxPerMm*settings.height/contentHeight:Infinity;
  const scale=settings.width||settings.height?Math.min(1,widthRatio,heightRatio):settings.scale/100;
  return {scale,vertical,horizontal,pageWidth,pageHeight};
}
