import {useState} from 'react';
import {PROCESS_STANDARDS} from '../config/laborStatementStandards';

export default function ConstructionProcessPicker({groups,unlinked,actual,activeCode,hidden,lastVisibleProcess,orderTarget,onSelectOrder,onMove,onToggle,onView,onConnect,canConnect}){
  const [openGroup,setOpenGroup]=useState(null);
  const open=openGroup??(activeCode||'unlinked');
  const [target,setTarget]=useState('');
  const [code,setCode]=useState('');
  const [pending,setPending]=useState(false);
  const [error,setError]=useState('');
  const orderGroup=(groups.find(group=>group.details.includes(orderTarget))?.details??unlinked);
  const index=orderGroup.indexOf(orderTarget);

  function renderProcess(name){
    return <div key={name} className={orderTarget===name?'lw-process-order-target':''}>
      <div className="lw-process-detail">
        <input aria-label={name+' 표시'} type="checkbox" checked={!hidden.includes(name)} disabled={name===lastVisibleProcess}
          title={name===lastVisibleProcess?'공정은 최소 1개를 표시해야 합니다.':undefined} onChange={()=>onToggle(name)}/>
        <button type="button" className="lw-process-name" aria-pressed={orderTarget===name} aria-current={actual===name||undefined}
          title="더블클릭하여 공정 보기" onClick={()=>onSelectOrder(name)} onDoubleClick={()=>onView(name)}>{name}</button>
        <button type="button" aria-label={name+' 골구도 보기'} onClick={()=>onView(name)}>보기</button>
      </div>
      {open==='unlinked'&&canConnect&&<div className="lw-process-link">
        {target===name?<form onSubmit={connect}>
          <select aria-label={name+' 기준 공종'} value={code} onChange={event=>setCode(event.target.value)} disabled={pending}>
            <option value="">당사 공종 선택</option>
            {PROCESS_STANDARDS.map(item=><option key={item.code} value={item.code}>{item.code} {item.label}</option>)}
          </select>
          <button type="submit" disabled={!code||pending}>{pending?'연결 중…':'연결'}</button>
        </form>:<button type="button" disabled={pending} onClick={()=>{setTarget(name);setCode('');setError('');}}>기준 공종 연결</button>}
      </div>}
    </div>;
  }

  async function connect(event){
    event.preventDefault();
    if(!canConnect||!target||!code||pending)return;
    setPending(true);
    setError('');
    try{
      await onConnect(target,code);
      setOpenGroup(code);
      setTarget('');
    }catch(failure){setError(failure.message);}
    finally{setPending(false);}
  }

  function renderGroup({code,label,details}){
    return <section key={code} className="lw-process-group">
      <button type="button" className="lw-process-group-toggle" aria-expanded={open===code}
        onClick={()=>setOpenGroup(open===code?'':code)}>
        <span>{label}</span><span aria-hidden="true">{open===code?'▾':'▸'}</span>
      </button>
      {open===code&&details.map(renderProcess)}
    </section>;
  }

  return <div className="lw-process-popover" aria-label="공정표시 설정">
    <header>
      <button type="button" aria-label="선택 공정 위로" disabled={index<=0} onClick={()=>onMove(orderGroup[index],orderGroup[index-1])}>↑</button>
      <button type="button" aria-label="선택 공정 아래로" disabled={index<0||index>=orderGroup.length-1} onClick={()=>onMove(orderGroup[index],orderGroup[index+1])}>↓</button>
    </header>
    <div className="lw-process-options">
      {groups.map(group=>renderGroup({...group,label:group.code+' '+group.label}))}
      {unlinked.length>0&&renderGroup({code:'unlinked',label:'기준 공종 미연결',details:unlinked})}
    </div>
    {error&&<p className="lw-process-link-error" role="alert">{error}</p>}
  </div>;
}
