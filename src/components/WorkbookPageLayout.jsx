import {preparePrintTables} from './WorkbookPrintTables';
import {useWorksheetSetting} from './WorkbookViewState';
import {useLayoutEffect,useMemo,useState} from 'react';
import {getPrintGeometry,normalizePageSettings,PAGE_THEMES,PRINT_DEFAULTS} from '../utils/laborWorksheetPrint';
import WorkbookPageIcon from './WorkbookPageIcon';

const CHOICES={
  paper:[['A4','A4'],['A3','A3'],['Letter','Letter'],['Legal','Legal']],
  orientation:[['portrait','세로'],['landscape','가로']],
  margins:[['normal','보통'],['narrow','좁게'],['wide','넓게']],
  theme:[['default','기본'],['teal','청록'],['slate','회색']],
  font:['맑은 고딕','돋움','굴림','바탕','Arial'].map(font=>[font,font]),
  pages:[[0,'자동'],...[1,2,3,4].map(value=>[value,value+'페이지'])],
};
const numbers=['width','height','scale'];

export function useWorksheetPrintGuides(sheet){
  const [printArea,setPrintArea]=useWorksheetSetting(sheet,'printArea',null);
  const [pageBreaks,setPageBreaks]=useWorksheetSetting(sheet,'pageBreaks',()=>new Set());
  const [breakPositions,setBreakPositions]=useWorksheetSetting(sheet,'printBreakPositions',null);
  const rows=useMemo(()=>breakPositions?.rows?new Set(breakPositions.rows):pageBreaks,[breakPositions,pageBreaks]);
  const columns=useMemo(()=>new Set(breakPositions?.columns),[breakPositions]);
  function addRowBreak(key){
    if(breakPositions?.rows)setBreakPositions(current=>({...current,rows:[...new Set([...current.rows,key])]}));
    else setPageBreaks(current=>new Set([...current,key]));
  }
  function clearBreaks(){
    setPageBreaks(new Set());
    setBreakPositions(null);
  }
  return {printArea,setPrintArea,rows,columns,breakPositions,addRowBreak,clearBreaks,
    hasBreaks:rows.size>0||columns.size>0,
    onAreaChange:(axis,keys)=>setPrintArea(current=>({...current,[axis]:new Set(keys)})),
    onBreakChange:(axis,keys)=>setBreakPositions(current=>({...current,[axis]:keys})),
  };
}

export function useWorksheetPageSettings({sheet,popup,viewport,root,storageKey,printing,printOptions,fitContent}){
  const [settings,setSettings]=useWorksheetSetting(sheet,'page',()=>{
    try{return normalizePageSettings(JSON.parse(popup.localStorage.getItem(storageKey)||'{}'));}
    catch{return PRINT_DEFAULTS;}
  });
  const [showSetup,setShowSetup]=useState(false);
  function update(key,value){
    setSettings(current=>normalizePageSettings({...current,[key]:value}));
  }
  useLayoutEffect(()=>{
    try{popup.localStorage.setItem(storageKey,JSON.stringify(settings));}catch{/* In-session settings remain available. */}
  },[popup,settings,storageKey]);
  useLayoutEffect(()=>{
    if(!printing)return;
    const sheet=root.current,table=viewport.current?.querySelector('table');
    if(!sheet||!table)return;
    const content=fitContent?.current;
    const fragments=content?null:preparePrintTables(table,settings,printOptions);
    if(content)content.style.setProperty('--lw-print-content-width',Math.max(content.offsetWidth,table.offsetWidth)+'px');
    const width=content?content.offsetWidth+2:fragments?.width??table.offsetWidth;
    const height=content?content.offsetHeight+2:fragments?.height??table.offsetHeight;
    const geometry=getPrintGeometry(content?{...settings,width:1,height:1}:settings,width,height);
    if(fragments&&(printOptions?.fixedRows||fragments.columns>1)){
      const fit=getPrintGeometry({...settings,width:1,height:printOptions?.fixedRows?1:0},width,height);
      geometry.scale=Math.min(geometry.scale,fit.scale);
    }
    const style=popup.document.createElement('style');
    style.media='print';
    style.textContent='@page {size:'+geometry.pageWidth+'mm '+geometry.pageHeight+'mm;margin:'+geometry.vertical+'mm '+geometry.horizontal+'mm}';
    popup.document.head.append(style);
    sheet.style.setProperty('--lw-print-scale',String(geometry.scale));
    return ()=>{
      fragments?.cleanup();
      content?.style.removeProperty('--lw-print-content-width');
      style.remove();
      sheet.style.removeProperty('--lw-print-scale');
    };
  },[popup,printing,settings,root,viewport,printOptions,fitContent]);
  return {settings,update,showSetup,setShowSetup,
    sheetStyle:{'--lw-section-bg':PAGE_THEMES[settings.theme],'--lw-worksheet-font':settings.font},
    sheetData:{'data-headings':settings.headings,'data-print-headings':settings.printHeadings,
      'data-print-gridlines':settings.printGridlines,'data-print-titles':settings.repeatTitles}};
}

function SettingSelect({field,label,settings,update,options=CHOICES[field]}){
  return <select aria-label={label} value={settings[field]}
    onChange={event=>update(field,numbers.includes(field)?Number(event.target.value):event.target.value)}>
    {options.map(([value,text])=><option key={value} value={value}>{text}</option>)}
  </select>;
}

function PageScale({settings,update}){
  return <div className="lw-page-scale">
    {['width','height'].map((field,i)=><label key={field}><WorkbookPageIcon kind={field}/><span>{i===0?'너비':'높이'}</span>
      <SettingSelect field={field} label={i===0?'인쇄 너비':'인쇄 높이'} settings={settings} update={update} options={CHOICES.pages}/>
    </label>)}
    <label><WorkbookPageIcon kind="scale"/><span>배율</span>
      <select aria-label="인쇄 배율" value={settings.scale} disabled={Boolean(settings.width||settings.height)}
        onChange={event=>update('scale',Number(event.target.value))}>
        {[10,25,50,65,75,90,100,125,150,175,200].map(value=><option key={value} value={value}>{value}%</option>)}
      </select>
    </label>
  </div>;
}

function SheetOptions({settings,update,gridlines,onGridlines}){
  const printToggle=(field,label)=><label><input type="checkbox" aria-label={label} checked={settings[field]}
    onChange={event=>update(field,event.target.checked)}/>인쇄</label>;
  return <div className="lw-page-options">
    <fieldset><legend>눈금선</legend>
      <label><input type="checkbox" aria-label="눈금선 보기" checked={gridlines} onChange={onGridlines}/>보기</label>
      {printToggle('printGridlines','눈금선 인쇄')}
    </fieldset>
    <fieldset><legend>머리글</legend>
      <label><input type="checkbox" aria-label="행·열 머리글 보기" checked={settings.headings}
        onChange={event=>update('headings',event.target.checked)}/>보기</label>
      {printToggle('printHeadings','행·열 머리글 인쇄')}
    </fieldset>
  </div>;
}

function PageSelect({icon,label,children}){
  return <label className="lw-page-select">
    <WorkbookPageIcon kind={icon}/><span>{label}</span><span aria-hidden="true">▾</span>{children}
  </label>;
}

export function pageLayoutGroups({group,pageLayout,onDimensions,canSelect,onPrint}){
  const command=(label,icon,action,disabled,pressed)=><button type="button" className="lw-page-command" aria-label={label} disabled={disabled} aria-pressed={pressed}
    onClick={action}><WorkbookPageIcon kind={icon}/><span>{label}</span></button>;
  const sizeGroup=onDimensions&&group('셀 크기',<div className="lw-page-tools">
    {command('행 높이','row',()=>onDimensions('rows'),!canSelect)}
    {command('열 너비','column',()=>onDimensions('columns'),!canSelect)}
  </div>,'lw-page-group');
  if(!pageLayout)return <>{sizeGroup}{onPrint&&group('출력',<div className="lw-page-tools">{command('인쇄 / PDF','print',onPrint,false)}</div>,'lw-page-group')}</>;
  const {settings,update,gridlines,onGridlines}=pageLayout;
  const setting=(field,label)=> <SettingSelect field={field} label={label} settings={settings} update={update}/>;
  const commands=(label,items)=><select aria-label={label} value="" onChange={event=>{const choice=event.target.value;if(choice!=='')items[Number(choice)]?.[1]?.();}}>
    <option value="">{label}</option>{items.map(([caption,action],index)=><option key={caption} value={index} disabled={!action}>{caption}</option>)}
  </select>;
  return <>
    {group('테마',<div className="lw-page-tools">
      <PageSelect icon="theme" label="색">{setting('theme','테마 색')}</PageSelect>
      <PageSelect icon="font" label="글꼴">{setting('font','테마 글꼴')}</PageSelect>
    </div>,'lw-page-group')}
    {group('페이지 설정',<div className="lw-page-tools">
      <PageSelect icon="margins" label="여백">{setting('margins','여백')}</PageSelect>
      <PageSelect icon="orientation" label="용지 방향">{setting('orientation','용지 방향')}</PageSelect>
      <PageSelect icon="paper" label="크기">{setting('paper','용지 크기')}</PageSelect>
      <PageSelect icon="area" label="인쇄 영역">{commands('인쇄 영역',[['선택 영역 설정',pageLayout.setArea],['인쇄 영역 지우기',pageLayout.clearArea]])}</PageSelect>
      <PageSelect icon="breaks" label="나누기">{commands('나누기',[['페이지 나누기 삽입',pageLayout.addBreak],['모든 나누기 다시 설정',pageLayout.clearBreaks]])}</PageSelect>
      {command('인쇄 제목','titles',()=>update('repeatTitles',!settings.repeatTitles),false,settings.repeatTitles)}
      {command('페이지 설정','print',pageLayout.openSetup,false)}
    </div>,'lw-page-group')}
    {group('크기 조정',<PageScale settings={settings} update={update}/>,'lw-page-group')}
    {group('시트 옵션',<SheetOptions settings={settings} update={update} gridlines={gridlines} onGridlines={onGridlines}/>,'lw-page-group')}
    {sizeGroup}
  </>;
}

export function WorkbookPageSetup({settings,update,onClose,onPrint}){
  return <div className="sheet-dialog-backdrop" onClick={event=>{if(event.target===event.currentTarget)onClose();}}>
    <section className="sheet-dialog lw-page-setup" role="dialog" aria-modal="true" aria-label="페이지 설정"
      onKeyDown={event=>{if(event.key==='Escape'){event.stopPropagation();onClose();}}}>
      <h3>페이지 설정</h3>
      {[['paper','용지 크기'],['orientation','용지 방향'],['margins','여백']].map(([field,label])=>
        <label key={field}>{label}<SettingSelect field={field} label={label} settings={settings} update={update}/></label>)}
      <PageScale settings={settings} update={update}/>
      <label className="lw-page-repeat"><input type="checkbox" checked={settings.repeatTitles}
        onChange={event=>update('repeatTitles',event.target.checked)}/>페이지마다 표 머리글 반복</label>
      <footer><button type="button" className="primary" onClick={()=>{onClose();onPrint();}}>인쇄 / PDF</button>
        <button type="button" onClick={onClose}>닫기</button></footer>
    </section>
  </div>;
}
