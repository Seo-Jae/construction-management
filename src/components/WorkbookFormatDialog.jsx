import {useState} from 'react';
import WorkbookColorMenu,{ColorSwatches} from './WorkbookColorMenu';
import {THEME_COLORS,TINT_COLORS,STANDARD_COLORS} from './workbookColors';
import {cellStyle,FONTS,FONT_SIZES,formatCell,NUMBER_FORMATS} from '../utils/laborSheetFormatting';
import {BORDER_LINES,customMaskFormat,formattedTextStyle,resolveFormatPatch} from '../utils/workbookCellFormat';

const tabs=['표시 형식','맞춤','글꼴','테두리','채우기','보호'];
const categories=NUMBER_FORMATS.filter(([kind])=>kind!=='comma');
const formatsWithPrecision=['number','comma','currency','accounting','percent','scientific'];
const defaults={number:2,scientific:2};
const dateStyles=['yyyy-mm-dd','yyyy.mm.dd','yyyy년 m월 d일','m/d'];
const timeStyles=['hh:mm:ss','h:mm','오전/오후 h:mm'];
const specialStyles=[['00000','우편번호'],['000-0000-0000','전화번호'],['000000-0000000','주민등록번호']];
const masks=['0','0.00','#,##0','#,##0.00','0%','0.00%','000-000','000-0000-0000','yyyy-mm-dd','yyyy.mm.dd','hh:mm:ss','@'];
const fonts=FONTS.filter(font=>font!=='기본 글꼴').sort((a,b)=>a.localeCompare(b,'ko'));
const fontStyles=[['normal','보통'],['italic','기울임꼴'],['bold','굵게'],['boldItalic','굵은 기울임꼴']];
const vertical=[['top','위쪽'],['middle','가운데'],['bottom','아래쪽']];
const alignment=[['','일반'],['left','왼쪽'],['center','가운데'],['right','오른쪽']];
const styles=[['none','없음'],['thin','가는 실선'],['hair','가는 점선'],['dotted','점선'],['dashed','파선'],['medium','중간 실선'],['mediumDashed','굵은 파선'],['bold','굵은 실선'],['double','이중선']];
const fillPatterns=[['','없음'],['horizontal','가로줄'],['vertical','세로줄'],['stripe','대각선'],['cross','격자'],['gradient','그라데이션']];

function Options({options}){
  return options.map(item=>{
    const [value,label]=Array.isArray(item)?item:[item,item];
    return <option key={value} value={value}>{label}</option>;
  });
}

function Select({label,value,onChange,options}){
  return <label className="lw-format-field"><span>{label}</span><select value={value??''} onChange={event=>onChange(event.target.value)}>
    <Options options={options}/>
  </select></label>;
}

function Check({label,checked,onChange,disabled=false,title}){
  return <label className="lw-format-check" title={title}><input type="checkbox" checked={Boolean(checked)} disabled={disabled}
    onChange={event=>onChange?.(event.target.checked)}/>{label}</label>;
}

function Stepper({label,value,onChange,min=0,max=10}){
  return <label className="lw-format-field lw-format-step"><span>{label}</span><input type="number" min={min} max={max}
    value={value} onChange={event=>onChange(Math.max(min,Math.min(max,Number(event.target.value))))}/></label>;
}

function FormatColor({label,value,fallback,onChange,resetLabel='자동'}){
  return <div className="lw-format-field"><span>{label}</span><WorkbookColorMenu compact label={label} value={value} fallback={fallback}
    resetLabel={resetLabel} onChange={onChange}/></div>;
}

function NumberPanel({meta,set,update,value}){
  const kind=meta.numberFormat||'';
  const category=kind==='comma'?'number':kind;
  const sample=value??'';
  return <div className="lw-format-number">
    <label className="lw-format-category"><span>범주</span><select aria-label="범주" size={categories.length} value={category}
      onChange={event=>{
        const numberFormat=event.target.value;
        const next={numberFormat,decimals:defaults[numberFormat]??0};
        if(numberFormat==='special')next.customMask=specialStyles[0][0];
        if(numberFormat==='custom')next.customMask=masks[0];
        if(numberFormat==='number')next.thousands=false;
        update(next);
      }}><Options options={categories}/></select></label>
    <div>
      <fieldset className="lw-format-sample"><legend>보기</legend><output>{String(formatCell(sample,meta,true))}</output></fieldset>
      {formatsWithPrecision.includes(kind)&&<Stepper label="소수 자릿수" value={meta.decimals===''||meta.decimals==null?defaults[kind]??0:meta.decimals} onChange={value=>set('decimals',value)}/>}
      {['currency','accounting'].includes(kind)&&<Select label="기호" value={meta.symbol??'₩'} onChange={value=>set('symbol',value)} options={ [['','없음'],'₩','$','€','¥'] }/>}
      {category==='number'&&<Check label="천 단위 구분 기호 사용" checked={kind==='comma'||meta.thousands!==false} onChange={checked=>update({numberFormat:'number',thousands:checked})}/>}
      {['number','currency'].includes(category)&&<Select label="음수 표시" value={meta.negativeStyle||'minus'} onChange={value=>set('negativeStyle',value)} options={[['minus','-1,234'],['parentheses','(1,234)']]}/>}
      {kind==='date'&&<Select label="형식" value={meta.dateStyle||dateStyles[0]} onChange={value=>set('dateStyle',value)} options={dateStyles}/>}
      {kind==='time'&&<Select label="형식" value={meta.timeStyle||timeStyles[0]} onChange={value=>set('timeStyle',value)} options={timeStyles}/>}
      {kind==='special'&&<Select label="형식" value={meta.customMask} onChange={value=>set('customMask',value)} options={specialStyles}/>}
      {kind==='custom'&&<div className="lw-format-mask">
        <label htmlFor="lw-custom-mask">형식 코드</label>
        <input id="lw-custom-mask" value={meta.customMask??''} maxLength={100}
          onChange={event=>set('customMask',event.target.value)}/>
        <select aria-label="기본 형식 목록" size={8} value={masks.includes(meta.customMask)?meta.customMask:''}
          onChange={event=>set('customMask',event.target.value)}>
          <Options options={masks}/>
        </select>
      </div>}
    </div>
    <p className="lw-format-explanation">{kind==='accounting'?'회계 서식은 통화 기호와 자릿수를 맞춰 표시합니다.':
      kind==='custom'?'숫자·날짜·시간 형식 코드를 입력할 수 있습니다.':
      kind==='text'?'셀의 값을 문자로 표시합니다.':'범주를 선택하면 표시 형태를 확인할 수 있습니다.'}</p>
  </div>;
}

function AlignmentPanel({meta,set,update}){
  const rotation=meta.orientation==='vertical'?0:Number(meta.orientation)||0;
  return <div className="lw-format-align">
    <div>
      <fieldset className="lw-format-align-fields"><legend>텍스트 맞춤</legend>
        <Select label="가로" value={meta.align} options={alignment} onChange={value=>set('align',value)}/>
        <Select label="세로" value={meta.vertical||'middle'} options={vertical} onChange={value=>set('vertical',value)}/>
        <Stepper label="들여쓰기" value={Number(meta.indent)||0} max={8} onChange={value=>set('indent',value)}/>
      </fieldset>
      <fieldset><legend>텍스트 조정</legend>
        <Check label="자동 줄 바꿈" checked={meta.wrap} onChange={value=>update(value?{wrap:true,shrink:false}:{wrap:false})}/>
        <Check label="셀에 맞춤" checked={meta.shrink!==false&&!meta.wrap} onChange={value=>update(value?{shrink:true,wrap:false}:{shrink:false})}/>
        <Check label="셀 병합" disabled title="이 문서의 셀 병합은 양식에서 관리합니다."/>
      </fieldset>
      <fieldset><legend>텍스트 방향</legend><Select label="방향" value={meta.direction}
        options={[['','텍스트 방향대로'],['ltr','왼쪽에서 오른쪽'],['rtl','오른쪽에서 왼쪽']]} onChange={value=>set('direction',value)}/></fieldset>
    </div>
    <fieldset className="lw-format-orientation"><legend>텍스트 회전</legend>
      <div className="lw-format-orientation-controls">
        <button className="lw-orientation-vertical" type="button" aria-pressed={meta.orientation==='vertical'}
          onClick={()=>set('orientation',meta.orientation==='vertical'?0:'vertical')} aria-label="세로 쓰기"><span aria-hidden="true">세로쓰기</span></button>
        <div className="lw-orientation-dial" role="group" aria-label="텍스트 회전 각도">
          <span className="lw-orientation-needle" style={{transform:'rotate('+(-rotation)+'deg)'}} aria-hidden="true">텍스트</span>
          {[90,60,30,0,-30,-60,-90].map(angle=><button type="button" key={angle} aria-label={angle+'도'}
            aria-pressed={meta.orientation!=='vertical'&&rotation===angle}
            style={{'--angle':-angle+'deg'}} onClick={()=>set('orientation',angle)}/>)}
        </div>
      </div>
      <Stepper label="각도" value={rotation} min={-90} max={90} onChange={value=>set('orientation',value)}/>
    </fieldset>
  </div>;
}

function FontPanel({meta,set,update}){
  const activeFont=meta.font&&meta.font!=='기본 글꼴'?meta.font:'맑은 고딕';
  const fontStyle=meta.bold?(meta.italic?'boldItalic':'bold'):(meta.italic?'italic':'normal');
  const size=meta.fontSize||11;
  function list(label,value,options,onChange){
    const selected=options.find(option=>Array.isArray(option)&&option[0]===value);
    return <div className="lw-format-font-list">
      <span>{label}</span><output aria-hidden="true">{selected?.[1]??value}</output>
      <select aria-label={label} size={6} value={value} onChange={event=>onChange(event.target.value)}>
        <Options options={options}/>
      </select>
    </div>;
  }
  return <>
    <div className="lw-format-font">
      {list('글꼴',activeFont,fonts,value=>set('font',value))}
      {list('글꼴 스타일',fontStyle,fontStyles,value=>update({bold:['bold','boldItalic'].includes(value),italic:['italic','boldItalic'].includes(value)}))}
      {list('크기',size,FONT_SIZES,value=>set('fontSize',Number(value)))}
    </div>
    <div className="lw-format-font-details">
      <Select label="밑줄" value={meta.underline?meta.underlineStyle||'single':''}
        options={[['','없음'],['single','한 줄'],['double','두 줄']]} onChange={value=>update({underline:Boolean(value),underlineStyle:value})}/>
      <FormatColor label="색" value={meta.color} fallback="#000000" onChange={value=>set('color',value)}/>
      <Check label="기본 글꼴" checked={meta.font==='기본 글꼴'} onChange={value=>update(value?{font:'기본 글꼴',fontSize:11,bold:false,italic:false}:{font:'맑은 고딕'})}/>
    </div>
    <div className="lw-format-font-preview">
      <fieldset><legend>효과</legend>
        <Check label="취소선" checked={meta.strike} onChange={value=>set('strike',value)}/>
        <Check label="위 첨자" checked={meta.script==='super'} onChange={value=>set('script',value?'super':'')}/>
        <Check label="아래 첨자" checked={meta.script==='sub'} onChange={value=>set('script',value?'sub':'')}/>
      </fieldset>
      <fieldset className="lw-format-sample"><legend>미리 보기</legend>
        <output><span style={{...cellStyle({...meta,font:activeFont}),...formattedTextStyle(meta),fontSize:size+'pt'}}>가나다 Aa 123</span></output>
      </fieldset>
    </div>
  </>;
}

function BorderPanel({meta,border,choose,multipleRows,multipleColumns}){
  const [line,setLine]=useState('thin'),[color,setColor]=useState('');
  const ink=color||'#555555';
  const current=line==='none'?'none':BORDER_LINES[line]+' '+ink;
  const edgeKeys=[['top','위쪽'],['bottom','아래쪽'],['left','왼쪽'],['right','오른쪽'],
    ['innerRows','안쪽 가로'],['innerColumns','안쪽 세로'],['borderDiagonalUp','상향 대각선'],['borderDiagonalDown','하향 대각선']];
  const preview=resolveFormatPatch({borderPlan:border},{top:true,bottom:true,left:true,right:true});
  function appliedEdge(key){
    const existing=meta['border'+key[0].toUpperCase()+key.slice(1)]||meta[key]||
      (meta.border==='all'&&['top','bottom','left','right'].includes(key)?'1px solid #555555':'');
    return border[key]??(border.reset?'none':existing);
  }
  function toggleEdge(key){
    choose({...border,[key]:appliedEdge(key)===current?'none':current});
  }
  function selectPreviewEdge(event){
    const box=event.currentTarget.getBoundingClientRect();
    const x=event.clientX-box.left,y=event.clientY-box.top;
    const edges=[['left',x],['right',box.width-x],['top',y],['bottom',box.height-y]];
    if(multipleColumns)edges.push(['innerColumns',Math.abs(x-box.width/2)]);
    if(multipleRows)edges.push(['innerRows',Math.abs(y-box.height/2)]);
    const [edge,distance]=edges.sort((a,b)=>a[1]-b[1])[0];
    if(distance<=14)toggleEdge(edge);
  }
  return <div className="lw-format-borders">
    <fieldset><legend>선</legend>
      <div className="lw-format-line-list" role="group" aria-label="선 스타일">
        {styles.map(([key,label])=><button type="button" key={key} aria-label={label} title={label} aria-pressed={line===key}
          onClick={()=>setLine(key)}>{key==='none'?'없음':<i style={{borderTop:BORDER_LINES[key]+' '+ink}}/>}</button>)}
      </div>
      <FormatColor label="선 색" value={color} fallback="#555555" onChange={setColor}/>
    </fieldset>
    <div>
      <fieldset><legend>미리 설정</legend><div className="lw-format-buttons" style={{'--lw-preset-line':current}}>
        <button type="button" onClick={()=>choose({reset:true})}><i aria-hidden="true" data-border-preset="none"><b/><em/></i>없음</button>
        <button type="button" onClick={()=>choose({...border,top:current,bottom:current,left:current,right:current})}><i aria-hidden="true" data-border-preset="outline"><b/><em/></i>윤곽선</button>
        <button type="button" disabled={!multipleRows&&!multipleColumns} onClick={()=>choose({...border,innerRows:current,innerColumns:current})}><i aria-hidden="true" data-border-preset="inside"><b/><em/></i>안쪽</button>
      </div></fieldset>
      <fieldset><legend>테두리</legend>
        <div className="lw-format-border-layout">
          <div className="lw-format-border-sample" onClick={selectPreviewEdge} title="미리 보기의 경계선을 클릭하여 적용하거나 해제합니다" style={cellStyle({...meta,...preview,pattern:'',fill:'#ffffff'})}>
            {border.innerRows&&border.innerRows!=='none'&&multipleRows&&<i className="lw-format-border-h" style={{borderTop:border.innerRows}}/>}
            {border.innerColumns&&border.innerColumns!=='none'&&multipleColumns&&<i className="lw-format-border-v" style={{borderLeft:border.innerColumns}}/>}
            <span className="lw-border-preview-labels" style={{gridTemplateColumns:multipleColumns?'1fr 1fr':'1fr'}}>
              {Array.from({length:(multipleRows?2:1)*(multipleColumns?2:1)},(_,i)=><span key={i}>텍스트</span>)}
            </span>
          </div>
          {edgeKeys.map(([key,label])=>{
            const applied=appliedEdge(key);
            const active=Boolean(applied&&applied!=='none');
            return <button key={key} type="button" title={label} aria-label={label} data-edge={key}
              disabled={key==='innerRows'&&!multipleRows||key==='innerColumns'&&!multipleColumns}
              aria-pressed={active} onClick={()=>toggleEdge(key)}>
              <span aria-hidden="true"/>
            </button>;
          })}
        </div>
      </fieldset>
    </div>
  </div>;
}

function FillPanel({meta,set,update}){
  return <div className="lw-format-fill">
    <fieldset><legend>배경색</legend>
      <button type="button" className="lw-format-no-fill" onClick={()=>update({fill:'',pattern:'',patternColor:''})}>색 없음</button>
      <ColorSwatches colors={THEME_COLORS} value={meta.fill} onChange={value=>set('fill',value)}/>
      <ColorSwatches colors={TINT_COLORS} value={meta.fill} onChange={value=>set('fill',value)}/>
      <ColorSwatches colors={STANDARD_COLORS} value={meta.fill} onChange={value=>set('fill',value)}/>
      <FormatColor label="다른 색" value={meta.fill} fallback="#ffffff" resetLabel="색 없음" onChange={value=>set('fill',value)}/>
    </fieldset>
    <fieldset><legend>무늬</legend>
      <FormatColor label="무늬 색" value={meta.patternColor} fallback="#808080" onChange={value=>set('patternColor',value)}/>
      <Select label="무늬 스타일" value={meta.pattern} options={fillPatterns} onChange={value=>set('pattern',value)}/>
    </fieldset>
    <fieldset className="lw-format-fill-preview"><legend>보기</legend><output style={cellStyle(meta)}/></fieldset>
  </div>;
}

export default function WorkbookFormatDialog({meta,value,multipleRows,multipleColumns,onClose,onSave}){
  const [tab,setTab]=useState(0),[patch,setPatch]=useState({}),[border,setBorder]=useState(null);
  const current={...meta,...patch};
  const update=changes=>setPatch(previous=>({...previous,...changes}));
  const set=(key,value)=>update({[key]:value});
  const invalid=current.numberFormat==='custom'&&customMaskFormat(1234.5,current.customMask)===null
    &&customMaskFormat(1234,current.customMask)===null;
  return <div className="sheet-dialog-backdrop" onClick={event=>{if(event.target===event.currentTarget)onClose();}}>
    <form className="lw-format-window" role="dialog" aria-modal="true" aria-label="셀 서식"
      onKeyDown={event=>{if(event.key==='Escape'){event.stopPropagation();onClose();}}}
      onSubmit={event=>{event.preventDefault();if(!invalid)onSave(border?{...patch,borderPlan:border}:patch);}}>
      <header><h3>셀 서식</h3><button type="button" aria-label="셀 서식 닫기" onClick={onClose}>×</button></header>
      <div role="tablist" aria-label="셀 서식 항목" className="lw-format-tabs">
        {tabs.map((label,index)=><button key={label} autoFocus={index===0} type="button" role="tab" aria-selected={tab===index} tabIndex={tab===index?0:-1}
          onKeyDown={event=>{
            if(!['ArrowLeft','ArrowRight'].includes(event.key))return;
            event.preventDefault();
            const next=(index+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;
            setTab(next);event.currentTarget.parentElement.children[next]?.focus();
          }} onClick={()=>setTab(index)}>{label}</button>)}
      </div>
      <div role="tabpanel" aria-label={tabs[tab]} className="lw-format-body">
        {tab===0&&<NumberPanel meta={current} value={value} set={set} update={update}/>}
        {tab===1&&<AlignmentPanel meta={current} set={set} update={update}/>}
        {tab===2&&<FontPanel meta={current} set={set} update={update}/>}
        {tab===3&&<BorderPanel meta={current} border={border||{}} choose={setBorder} multipleRows={multipleRows} multipleColumns={multipleColumns}/>}
        {tab===4&&<FillPanel meta={current} set={set} update={update}/>}
        {tab===5&&<>
          <Check label="잠금" checked disabled/>
          <Check label="숨김" disabled/>
          <p>이 문서의 셀 편집 가능 여부는 시트와 문서 권한을 따릅니다.</p>
        </>}
      </div>
      <footer>{invalid&&<span role="status">지원되는 형식 코드를 입력하세요.</span>}
        <button type="submit" disabled={invalid}>확인</button><button type="button" onClick={onClose}>취소</button></footer>
    </form>
  </div>;
}
