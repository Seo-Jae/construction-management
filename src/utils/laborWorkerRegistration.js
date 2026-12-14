export const WORKER_FORMATTED_SEPARATORS=new Set(['residentId','phone','visa']);

const digits=value=>value.replace(/\D/g,'');

export function newWorkerRegistration(query=''){
  const text=query.trim();
  const name=/\p{L}/u.test(text)&&!/\p{N}/u.test(text)?text:'';
  return {nationality:'내국인',name};
}

export function workerRegistrationPayee(draft){
  const name=draft.name??'';
  const holder=draft.holder??name;
  const sameHolder=holder.trim().toUpperCase()===name.trim().toUpperCase();
  return {holder,holderEnglish:draft.holderEnglish??(sameHolder?draft.english??'':'')};
}

function formatResidentId(value){
  const number=digits(value).slice(0,13);
  return number.length<6?number:number.slice(0,6)+'-'+number.slice(6);
}

function formatContact(value){
  const number=digits(value);
  if(value.trimStart().startsWith('+'))return '+'+number;
  const service=/^1[568]/.test(number);
  const prefix=number.startsWith('02')?2:service||number.startsWith('050')?4:3;
  if(number.length<prefix)return number;
  const local=number.slice(prefix),start=number.slice(0,prefix)+'-';
  if(service)return start+local;
  const middle=local.length===7&&!number.startsWith('010')?3:4;
  return local.length<middle?start+local:start+local.slice(0,middle)+'-'+local.slice(middle);
}

function formatVisa(value){
  const upper=value.toUpperCase();
  const code=/^([A-Z])[\s-]*(?:(\d)[\s-]*(\d*))?\s*$/.exec(upper);
  return code?code.slice(1).filter(Boolean).join('-'):upper;
}

export function formatWorkerRegistrationField(key,value){
  switch(key){
    case 'residentId':return formatResidentId(value);
    case 'phone':return formatContact(value);
    case 'visa':return formatVisa(value);
    case 'english':
    case 'holderEnglish':return value.toUpperCase();
    default:return value;
  }
}

export function workerRegistrationInput(key,previous,value,cursor,inputType){
  const separated=WORKER_FORMATTED_SEPARATORS.has(key);
  if(separated&&cursor!=null&&previous[cursor]==='-'&&previous.slice(0,cursor)+previous.slice(cursor+1)===value){
    // Deleting at an automatic separator should delete the adjacent character.
    if(inputType==='deleteContentBackward'&&cursor>0){
      value=value.slice(0,cursor-1)+value.slice(cursor);
      cursor--;
    }else if(inputType==='deleteContentForward'){
      value=value.slice(0,cursor)+value.slice(cursor+1);
    }
  }
  const formatted=formatWorkerRegistrationField(key,value);
  if(cursor==null)return {value:formatted,cursor};
  const prefix=formatWorkerRegistrationField(key,value.slice(0,cursor));
  const length=separated?prefix.replaceAll('-','').length:prefix.length;
  let at=0,characters=0;
  while(at<formatted.length&&(characters<length||separated&&formatted[at]==='-')){
    if(!separated||formatted[at]!=='-')characters++;
    at++;
  }
  return {value:formatted,cursor:at};
}

export function prepareWorkerRegistration(draft){
  const worker={...draft,...workerRegistrationPayee(draft)};
  worker.holder=worker.holder.trim();
  for(const key of ['english','holderEnglish',...WORKER_FORMATTED_SEPARATORS]){
    if(worker[key]!==undefined){
      const value=formatWorkerRegistrationField(key,worker[key].trim());
      worker[key]=WORKER_FORMATTED_SEPARATORS.has(key)?value.replace(/-$/,''):value;
    }
  }
  return worker;
}
