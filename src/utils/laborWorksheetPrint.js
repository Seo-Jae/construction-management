export const PAPER_SIZES={A3:[297,420],A4:[210,297],Letter:[215.9,279.4],Legal:[215.9,355.6]};
export const PAGE_MARGINS={normal:[12,12],narrow:[8,8],wide:[22,20]};
export const PAGE_THEMES={default:'#002060',teal:'#164d52',slate:'#384b5d'};
export const PRINT_DEFAULTS={
  paper:'A3',orientation:'landscape',margins:'narrow',scale:65,width:1,height:0,
  headings:true,printHeadings:false,printGridlines:true,repeatTitles:true,theme:'default',font:'맑은 고딕',
};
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
