import {useWorkbookNewWindow,useWorkbookRibbonTab} from './WorkbookViewState';
import {Children,Fragment,isValidElement,useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react';
import WorkbookColorMenu from './WorkbookColorMenu';
import WorkbookInsertIcon from './WorkbookInsertIcon';
import {pageLayoutGroups} from './WorkbookPageLayout';
import {commandTabGroups} from './WorkbookCommandTabs';
import WorkbookInsertDialog,{INSERT_GROUPS} from './WorkbookInsertDialog';
import {FONTS,FONT_SIZES,NUMBER_FORMATS,EMPTY_FORMAT,copyFormat} from '../utils/laborSheetFormatting';
import Undo from '@mui/icons-material/Undo';
import Redo from '@mui/icons-material/Redo';
import FormatColorFill from '@mui/icons-material/FormatColorFill';
const TABS=['홈','삽입','페이지 레이아웃','수식','데이터','검토','보기'];
const INSERT_CAPTIONS={sparkLine:'꺾은선',sparkColumn:'열',sparkWin:'승패'};
const ALIGNMENT_ROWS=[
  ['vertical','세로 맞춤',[['top','위쪽 맞춤'],['middle','가운데 맞춤'],['bottom','아래쪽 맞춤']]],
  ['align','가로 정렬',[['left','왼쪽 맞춤'],['center','가운데 정렬'],['right','오른쪽 맞춤']]],
];
const STYLES=[['표준','#ffffff','#172033'],['나쁨','#ffc7ce','#9c0006'],['보통','#ffeb9c','#9c6500'],['좋음','#c6efce','#006100'],['경고문','#ffffff','#ff0000'],['계산','#f2f2f2','#e26b0a'],['메모','#ffffcc','#172033'],['설명 텍스트','#ffffff','#808080']];
function ribbonGroups(children){
  return Children.toArray(children).flatMap(child=>
    isValidElement(child)&&child.type===Fragment?ribbonGroups(child.props.children):[child]);
}

function RibbonBody({tab,children}){
  const groups=ribbonGroups(children);
  const [visible,setVisible]=useState(groups.length),[open,setOpen]=useState(false);
  const body=useRef(null),more=useRef(null);
  useLayoutEffect(()=>{
    const element=body.current;
    const buttons=[...element.querySelectorAll('.lw-ribbon-group')];
    const measure=()=>{
      const styles=element.ownerDocument.defaultView.getComputedStyle(element);
      const available=element.clientWidth-parseFloat(styles.paddingLeft)-parseFloat(styles.paddingRight);
      const widths=buttons.map(group=>group.getBoundingClientRect().width);
      const total=widths.reduce((sum,width)=>sum+width,0);
      const budget=total<=available?available:available-90;
      let width=0,count=0;
      while(count<widths.length&&width+widths[count]<=budget)width+=widths[count++];
      setVisible(count);
    };
    measure();
    const observer=new element.ownerDocument.defaultView.ResizeObserver(measure);
    observer.observe(element);
    buttons.forEach(group=>observer.observe(group));
    return ()=>observer.disconnect();
  },[tab,groups.length,visible]);
  useEffect(()=>{
    if(!open)return;
    const doc=body.current.ownerDocument;
    const closeOutside=event=>{if(!more.current?.contains(event.target))setOpen(false);};
    doc.addEventListener('pointerdown',closeOutside);
    return ()=>doc.removeEventListener('pointerdown',closeOutside);
  },[open]);
  return <div ref={body} className={'lw-ribbon-body'+(tab==='홈'?' lw-ribbon-home':'')}>
    {groups.slice(0,visible)}
    {visible<groups.length&&<div className="lw-ribbon-more" ref={more} onKeyDown={event=>{
      if(event.key==='Escape'){event.stopPropagation();setOpen(false);more.current.firstElementChild.focus();}
    }}>
      <button type="button" className="lw-ribbon-more-button" aria-expanded={open} onClick={()=>setOpen(value=>!value)}>더 보기 ▾</button>
      <div className="lw-ribbon-more-panel" aria-label="추가 리본 명령" inert={!open} data-open={open}>
        {groups.slice(visible)}
      </div>
    </div>}
  </div>;
}

export default function LaborWorkbookRibbon({initiallyFolded=false,meta={},disabled=true,onFormat=()=>{},onNote=()=>{},onAdd,onRemove,onCopy,onCut,onPaste,onClear,onFill,onAutoSum,onFind,onSort,onPaint,painting=false,canSelect=false,freeze,onFreeze,gridlines,onGridlines,onPrint,pageLayout,onFit,onFormula,onUndo,onRedo,onDimensions,onNormalZoom,formulaBar,onFormulaBar,insertTools,mergeTools,commands,tabTools,readonly=false}){
  const [insertKind,setInsertKind]=useState(null),[functionGroup,setFunctionGroup]=useState(null);
  const [conditional,setConditional]=useState(false),[rule,setRule]=useState('gt'),[threshold,setThreshold]=useState('0'),[ruleColor,setRuleColor]=useState('#ffc7ce');
  const onNewWindow=useWorkbookNewWindow();
  const [tab,setTab]=useWorkbookRibbonTab(),[fold,setFold]=useState(initiallyFolded);
  const ribbon=useRef(null);
  const printSheet=useRef(onPrint);
  printSheet.current=onPrint;
  useEffect(()=>{
    const sheet=ribbon.current?.closest('.lw-page-sheet,.sheet-app');
    if(!sheet)return;
    const print=event=>{
      if((!event.ctrlKey&&!event.metaKey)||event.shiftKey||event.altKey||
        event.key.toLowerCase()!=='p'||event.isComposing||!printSheet.current||
        event.target.closest?.('[aria-modal="true"],.lw-cell-input:not(.lw-ime-ready)'))return;
      event.preventDefault();
      event.stopPropagation();
      if(!event.repeat)printSheet.current();
    };
    sheet.addEventListener('keydown',print,true);
    return ()=>sheet.removeEventListener('keydown',print,true);
  },[]);
  const [paletteShortcut,setPaletteShortcut]=useState(null);
  const closePalette=useCallback(()=>setPaletteShortcut(null),[]);
  useEffect(()=>{
    if(disabled||readonly){closePalette();return;}
    const root=ribbon.current;
    const doc=root.ownerDocument,win=doc.defaultView;
    const sheet=root.closest('.lw-page-sheet,.sheet-app,.lw-grid');
    const openPalette=event=>{
      if(!event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||
        event.isComposing||event.keyCode===229||!root.getClientRects().length)return;
      const key=event.key==='2'||['Digit2','Numpad2'].includes(event.code)?'fill':
        event.key==='3'||['Digit3','Numpad3'].includes(event.code)?'color':null;
      const target=event.target;
      const inPalette=target.closest?.('[data-workbook-shortcut]');
      if(!key||(!sheet?.contains(target)&&!inPalette)||
        target.closest?.('[role="dialog"]:not(.lw-color-popup)')||
        !inPalette&&target.matches?.('textarea,select,input:not(.lw-ime-ready):not(.lw-extra-ime-ready),[contenteditable="true"]'))return;
      event.preventDefault();
      event.stopPropagation();
      if(event.repeat)return;
      const selected=sheet.querySelector('td[data-extra-selected]')||sheet.querySelector('td[data-active],td.active');
      const rect=(selected?.getClientRects().length?selected:root).getBoundingClientRect();
      const position={left:Math.max(4,Math.min(rect.left,win.innerWidth-227)),
        top:Math.max(4,Math.min(rect.bottom+3,win.innerHeight-323))};
      const focus=sheet.querySelector('.lw-ime-ready:focus,.lw-extra-ime-ready:focus')||sheet.querySelector('.sheet-scroll,.lw-grid-scroll');
      if(paletteShortcut?.key===key){
        closePalette();
        paletteShortcut.focus?.focus({preventScroll:true});
      }else setPaletteShortcut({key,position,document:doc,focus:paletteShortcut?.focus||focus});
    };
    doc.addEventListener('keydown',openPalette,true);
    return()=>doc.removeEventListener('keydown',openPalette,true);
  },[disabled,readonly,paletteShortcut,closePalette]);

  const colorProperties=key=>key==='fill'
    ?{label:'채우기 색',value:meta.fill,fallback:'#ffff00',resetLabel:'채우기 없음',accessKey:'2',onChange:fill=>onFormat({fill})}
    :{label:'글꼴 색',value:meta.color,fallback:'#ff0000',resetLabel:'자동',accessKey:'3',onChange:color=>onFormat({color})};
  const group=(name,children,cls='')=><div className={'lw-ribbon-group '+cls}><div>{children}</div><small>{name}</small></div>;
  const button=(label,icon,action,off=disabled,pressed,cls='')=><button type="button" title={label} aria-label={label} aria-pressed={pressed} disabled={off} onClick={action} className={cls}>{icon}</button>;

  const decimals=delta=>onFormat({decimals:Math.max(0,Math.min(10,(Number.isInteger(meta.decimals)?meta.decimals:['decimal','number'].includes(meta.numberFormat)?2:0)+delta))});
  const sizeStep=delta=>onFormat({fontSize:FONT_SIZES[Math.max(0,Math.min(FONT_SIZES.length-1,FONT_SIZES.indexOf(meta.fontSize||11)+delta))]});
  const openFunction=category=>{setFunctionGroup(category);setInsertKind('formula');};
  const availableCommands={...commands,formula:{...commands?.formula,
    insert:insertTools?.canWriteFormula&&(()=>openFunction('all')),
    math:insertTools?.canWriteFormula&&(()=>openFunction('math')),
    stats:insertTools?.canWriteFormula&&(()=>openFunction('stats')),
    logic:insertTools?.canWriteFormula&&(()=>openFunction('logic')),
  }};
  return <div className="lw-ribbon" ref={ribbon}><div className={tabTools?"lw-ribbon-tab-row":undefined}><div className="lw-ribbon-tabs" role="tablist" aria-label="리본 메뉴">{TABS.map(t=><button role="tab" aria-selected={tab===t} key={t} onClick={()=>{setTab(t);setFold(false);}}>{t}</button>)}<span className="spacer"/>{(onUndo!==undefined||onRedo!==undefined)&&<div className="lw-ribbon-history" aria-label="편집 이력">{button('실행 취소',<Undo/>,onUndo,!onUndo)}{button('다시 실행',<Redo/>,onRedo,!onRedo)}</div>}<button aria-label={fold?'리본 펼치기':'리본 접기'} onClick={()=>setFold(!fold)}>{fold?'⌄':'⌃'}</button></div>{tabTools}</div>
    {!fold&&<RibbonBody key={tab} tab={tab}>
      {tab==='홈'&&<>
        {group('클립보드',<div className="lw-ribbon-paired lw-ribbon-compact" role="group" aria-label="클립보드 도구">
          {[
            ['붙여넣기','paste',onPaste,!onPaste||disabled],
            ['잘라내기','cut',onCut,!onCut||disabled],
            ['복사','copy',onCopy,!canSelect||!onCopy],
            ['서식 복사','paint',()=>onPaint?.(painting?null:copyFormat(meta)),!onPaint||disabled,painting],
          ].map(([label,shape,action,off,pressed])=><span key={shape} data-workbook-paste-trigger={shape==='paste'&&!off||undefined}>{button(label,
            <><span className="lw-ribbon-glyph lw-clipboard-glyph" data-shape={shape} aria-hidden="true"><span/><span/></span><span>{label}</span></>,
            action,off,pressed)}</span>)}
        </div>)}
        {group('글꼴',<>
          <div className="xl-row lw-ribbon-compact">
            <select className="xl-font" aria-label="글꼴" disabled={disabled} value={!meta.font||meta.font==='기본 글꼴'?'맑은 고딕':meta.font}
              onChange={e=>onFormat({font:e.target.value})}>{FONTS.map(f=><option key={f} style={{fontFamily:f==='기본 글꼴'?undefined:f}}>{f}</option>)}</select>
            <select className="xl-size" aria-label="글씨 크기" disabled={disabled} value={meta.fontSize||11}
              onChange={e=>onFormat({fontSize:Number(e.target.value)})}>{FONT_SIZES.map(s=><option key={s}>{s}</option>)}</select>
            {button('글꼴 크기 늘림','가⌃',()=>sizeStep(1))}{button('글꼴 크기 줄임','가⌄',()=>sizeStep(-1))}
          </div>
          <div className="xl-row lw-ribbon-compact lw-font-tools" role="group" aria-label="글꼴 서식">
            {[['bold','굵게',<b key="b">가</b>],['italic','기울임',<em key="i">가</em>],['underline','밑줄',<u key="u">가</u>],['strike','취소선',<s key="s">가</s>]].map(([key,label,icon])=>
              <span key={key}>{button(label,<span className="lw-ribbon-glyph lw-font-glyph" aria-hidden="true">{icon}</span>,()=>onFormat({[key]:!meta[key]}),disabled,!!meta[key])}</span>)}
            <label className="lw-border-control" title="테두리">
              <span className="lw-ribbon-glyph lw-border-glyph" aria-hidden="true"><span className="lw-conditional-glyph"><i/><i/><i/><i/></span></span>
              <select aria-label="테두리" disabled={disabled} value={meta.border||''} onChange={e=>onFormat({border:e.target.value})}>
                <option value="">기본 테두리</option><option value="all">모든 테두리</option><option value="bottom">아래쪽 테두리</option><option value="double">아래쪽 이중 테두리</option><option value="none">테두리 없음</option>
              </select>
            </label>
            <WorkbookColorMenu {...colorProperties('fill')} disabled={disabled}
              icon={<span className="lw-ribbon-glyph lw-fill-glyph" aria-hidden="true"><span/></span>}/>
            <WorkbookColorMenu {...colorProperties('color')} disabled={disabled}
              icon={<span className="lw-ribbon-glyph lw-font-glyph" aria-hidden="true">A</span>}/>
          </div>
        </>,'xl-font-group')}
        {group('맞춤',<div className="lw-align-tools">
          <div className="lw-align-axis">
            {ALIGNMENT_ROWS.map(([field,title,options])=><div key={field} className="xl-row lw-ribbon-compact" role="group" aria-label={title}>
              {options.map(([value,label])=><span key={value}>{button(label,
                <span className="lw-ribbon-glyph" data-axis={field} data-position={value} aria-hidden="true"><i/><i/><i/></span>,
                ()=>onFormat({[field]:value}),disabled,(meta[field]||(field==='vertical'?'middle':undefined))===value)}</span>)}
            </div>)}
          </div>
          <div className="lw-align-indent xl-row lw-ribbon-compact" role="group" aria-label="들여쓰기 조절">
            {[['내어쓰기','left',-1],['들여쓰기','right',1]].map(([label,direction,delta])=><span key={direction}>{button(label,
              <span className="lw-ribbon-glyph lw-indent-glyph" aria-hidden="true"><i/><i/><i/><span className="lw-ribbon-arrow" data-direction={direction}/></span>,
              ()=>onFormat({indent:Math.max(0,Math.min(8,(Number(meta.indent)||0)+delta))}))}</span>)}
          </div>
          <div className="lw-align-text lw-ribbon-compact">
            {button('자동 줄 바꿈',<><span className="lw-ribbon-glyph lw-wrap-glyph" aria-hidden="true"><i/><span/></span><span>자동 줄 바꿈</span></>,()=>onFormat({wrap:!meta.wrap}),disabled,!!meta.wrap)}
            {mergeTools&&button(mergeTools.merged?'병합 해제':'셀 병합',mergeTools.merged?'병합 해제':'셀 병합',mergeTools.toggleMerge,!mergeTools.canMerge,mergeTools.merged)}
            {button('셀에 맞춤',<><span className="lw-ribbon-glyph lw-fit-glyph" aria-hidden="true"><span><i/><i/></span></span><span>셀에 맞춤</span></>,()=>onFormat({shrink:meta.shrink===false}),disabled,meta.shrink!==false)}
          </div>
        </div>,'lw-align-group')}
        {group('표시 형식',<>
          <select className="xl-number-format" aria-label="표시 형식" disabled={disabled} value={['integer','decimal'].includes(meta.numberFormat)?'number':meta.numberFormat||''}
            onChange={e=>onFormat({numberFormat:e.target.value,decimals:''})}>
            {NUMBER_FORMATS.map(([value,label])=><option key={value} value={value}>{label}</option>)}
          </select>
          <div className="xl-row lw-ribbon-compact" role="group" aria-label="숫자 형식 바로 적용">
            {[['회계 표시 형식','₩','accounting',0],['백분율 스타일','%','percent',0],['쉼표 스타일',',','comma',0]].map(([label,symbol,numberFormat,precision])=>
              <span key={numberFormat}>{button(label,
                <span className="lw-ribbon-glyph lw-number-glyph" aria-hidden="true">{symbol}</span>,
                ()=>onFormat({numberFormat,decimals:precision}))}</span>
            )}
            {[['자릿수 늘림','left',1],['자릿수 줄임','right',-1]].map(([label,direction,delta])=>
              <span key={direction}>{button(label,
                <span className="lw-ribbon-glyph lw-decimal-glyph" aria-hidden="true">
                  <span className="lw-ribbon-arrow" data-direction={direction}/><span>.0</span>
                </span>,()=>decimals(delta))}</span>
            )}
          </div>
        </>,'xl-number-group')}
        {group('스타일',<div className="xl-row">
          <button type="button" disabled={disabled} className="xl-large lw-conditional-button"
            aria-label="조건부 서식" aria-expanded={conditional} onClick={()=>setConditional(value=>!value)}>
            <span className="lw-ribbon-glyph" aria-hidden="true"><span className="lw-conditional-glyph"><i/><i/><i/><i/></span></span>
            <span>조건부</span><span>서식 ▾</span>
          </button>
          <div className="xl-styles" role="group" aria-label="셀 스타일">
            {STYLES.map(([name,fill,color])=><button type="button" key={name} disabled={disabled} style={{background:fill,color}}
              onClick={()=>onFormat({...EMPTY_FORMAT,fill,color,bold:name==='표준'?false:!!meta.bold})}>{name}</button>)}
          </div>
        </div>)}
        {group('셀',<div className="lw-ribbon-paired lw-ribbon-compact" role="group" aria-label="셀 편집">
          {[
            ['삽입','insert',()=>onAdd(1),!onAdd||readonly],
            ['행 높이','height',()=>onDimensions('rows'),!onDimensions||!canSelect],
            ['삭제','delete',onRemove,!onRemove||!canSelect||readonly],
            ['열 너비','width',()=>onDimensions('columns'),!onDimensions||!canSelect],
          ].map(([label,shape,action,off])=><span key={shape}>{button(label,
            <><span className="lw-ribbon-glyph lw-cell-glyph" data-shape={shape} aria-hidden="true"><span/></span><span>{label}</span></>,
            action,off)}</span>)}
        </div>)}
        {group('편집',<div className="lw-edit-tools lw-ribbon-compact" role="group" aria-label="시트 편집">
          {[
            ['자동 합계','sum',onAutoSum,!onAutoSum||disabled],
            ['찾기','find',onFind,!onFind],
            ['아래로 채우기','fill',()=>onFill('down'),!onFill||disabled],
            ['오른쪽으로 채우기','fill-right',()=>onFill('right'),!onFill||disabled],
            ['서식 지우기','erase',()=>onFormat(EMPTY_FORMAT),disabled],
            ['내용 지우기','clear',onClear,!onClear||disabled],
          ].map(([label,shape,action,off])=><span key={shape}>{button(label,
            <><span className="lw-ribbon-glyph lw-edit-glyph" data-shape={shape} aria-hidden="true">
              {shape==='sum'?'Σ':shape==='fill-right'?'→':<span className={shape==='fill'?'lw-ribbon-arrow':undefined}/>}
            </span><span>{label}</span></>,action,off)}</span>)}
          {onSort&&<label className="lw-edit-select">
            <span className="lw-ribbon-glyph lw-edit-glyph" data-shape="filter" aria-hidden="true"><i/><i/><i/></span>
            <select aria-label="정렬 및 필터" value="" onChange={e=>onSort(e.target.value)}>
              <option value="">정렬 및 필터</option><option value="asc">오름차순</option><option value="desc">내림차순</option><option value="reset">원래 순서</option>
            </select>
          </label>}
        </div>)}
      </>}
      {tab==='삽입'&&<>
        {insertTools&&INSERT_GROUPS.map(([name,items])=><div key={name} className="lw-ribbon-group lw-insert-category">
          <div><div className="xl-row lw-ribbon-compact lw-inline-tools">
            {items.map(({kind,label})=><span key={kind}>{button(label,
              <><WorkbookInsertIcon kind={kind}/><span>{INSERT_CAPTIONS[kind]||label}</span></>,
              ()=>{setFunctionGroup(null);setInsertKind(kind);},kind==='formula'?!insertTools.canWriteFormula:kind==='symbol'?!insertTools.canWriteText:!insertTools.canChange)}</span>)}
          </div></div><small>{name}</small>
        </div>)}
        {group('메모 및 항목',<div className="xl-row lw-ribbon-compact lw-inline-tools">
          {button('셀 메모',<><WorkbookInsertIcon kind="note"/><span>셀 메모</span></>,onNote,!canSelect)}
          {insertTools&&button('삽입 항목',<><WorkbookInsertIcon kind="view"/><span>삽입 항목</span></>,()=>setInsertKind('view'),!insertTools.current)}
        </div>,'lw-insert-category')}
      </>}
      {tab==='페이지 레이아웃'&&pageLayoutGroups({group,pageLayout,onDimensions,canSelect,onPrint})}
      {commandTabGroups({tab,group,commands:availableCommands,
        onFind,onSort,onAutoSum:disabled?null:onAutoSum,onFormula,onDimensions,canSelect,
        onNormalZoom,onFit,gridlines,onGridlines,formulaBar,onFormulaBar,freeze,onFreeze,pageLayout,onNewWindow})}
    </RibbonBody>}
    {insertKind&&insertTools&&(insertKind!=='view'||insertTools.current)&&<WorkbookInsertDialog key={insertKind} kind={insertKind} tools={insertTools} functionGroup={functionGroup} onInserted={()=>setInsertKind('view')} onClose={()=>setInsertKind(null)}/>}
    {paletteShortcut&&!disabled&&!readonly&&<WorkbookColorMenu key={paletteShortcut.key} {...colorProperties(paletteShortcut.key)}
      launch={paletteShortcut} onDismiss={closePalette}/>}
    {conditional&&<div className="xl-find"><b>조건부 서식</b><select aria-label="조건 종류" value={rule} onChange={e=>setRule(e.target.value)}><option value="gt">보다 큼</option><option value="lt">보다 작음</option><option value="eq">같음</option><option value="blank">빈 셀</option></select><input type="number" aria-label="조건 기준값" disabled={rule==='blank'} value={threshold} onChange={e=>setThreshold(e.target.value)}/><WorkbookColorMenu label="조건부 채우기 색" icon={<FormatColorFill/>} value={ruleColor} fallback="#ffc7ce" disabled={disabled} onChange={setRuleColor}/><button disabled={disabled||(rule!=='blank'&&(threshold===''||!Number.isFinite(Number(threshold))))} onClick={()=>{onFormat({condition:rule,threshold:Number(threshold),conditionFill:ruleColor});setConditional(false);}}>선택 영역 적용</button><button disabled={disabled} onClick={()=>onFormat({condition:'',threshold:'',conditionFill:''})}>규칙 지우기</button><button onClick={()=>setConditional(false)}>닫기</button></div>}
    {painting&&<div className="xl-find">서식을 적용할 셀을 클릭하세요.<button onClick={()=>onPaint(null)}>취소</button></div>}
  </div>;
}
