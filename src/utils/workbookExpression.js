import * as formulas from '@formulajs/formulajs';

formulas.utils.date.useSerial();
const functions=new Map();
function register(group,prefix=''){
  for(const [key,value] of Object.entries(group)){
    if(!/^[A-Z][A-Z0-9_]*$/.test(key)||value==null)continue;
    const name=prefix+key;
    if(typeof value==='function')functions.set(name,value);
    if(typeof value==='object'||typeof value==='function')register(value,name+'.');
  }
}
register(formulas);
// Formula.js supplies the older lookups. XLOOKUP uses a single row or column
// of keys and returns the corresponding row or column of the result range.
function xlookup(key,lookup,results,missing,mode=0,search=1){
  if(!Array.isArray(lookup)||!Array.isArray(results))throw Error('#VALUE!');
  const horizontal=lookup.length===1;
  if(!horizontal&&lookup.some(row=>row.length!==1))throw Error('#VALUE!');
  const keys=lookup.flat();
  if((horizontal?results[0]?.length:results.length)!==keys.length||
     ![0,-1,1,2].includes(mode)||![1,-1,2,-2].includes(search))throw Error('#VALUE!');
  const norm=v=>typeof v==='string'?v.toUpperCase():v;
  const needle=norm(key);
  let best=-1;
  if(Math.abs(search)===2){
    if(mode===2)throw Error('#VALUE!');
    let lo=0,hi=keys.length-1;
    while(lo<=hi){
      const mid=Math.floor((lo+hi)/2),v=norm(keys[mid]);
      if(v===needle){best=mid;break;}
      if(mode===1&&v>needle||mode===-1&&v<needle)best=mid;
      if(search===2?v<needle:v>needle)lo=mid+1;else hi=mid-1;
    }
  }else{
    for(let n=0;n<keys.length;n++){
      const i=search===1?n:keys.length-1-n,v=norm(keys[i]);
      if(mode===2?typeof v==='string'&&formulas.COUNTIF([v],key)===1:v===needle){best=i;break;}
      if(mode===1&&v>needle&&(best<0||v<norm(keys[best]))||
         mode===-1&&v<needle&&(best<0||v>norm(keys[best])))best=i;
    }
  }
  if(best<0){if(missing!==undefined)return missing;throw Error('#N/A');}
  const found=horizontal?results.map(row=>[row[best]]):[results[best]];
  return found.length===1&&found[0].length===1?found[0][0]:found;
}
functions.set('XLOOKUP',xlookup);
export const worksheetFunctionNames=Object.freeze([...functions.keys()].sort());

const cellPattern=/^(?:(?:'[^']+'|[A-Z_가-힣][A-Z_가-힣0-9.]*)!)?\$?([A-Z]{1,3})\$?([1-9]\d*)$/i;
const numeric=value=>{if(value===''||value==null)return 0;const result=typeof value==='boolean'?Number(value):Number(String(value).replaceAll(',',''));if(!Number.isFinite(result))throw Error('#VALUE!');return result;};
export const columnName=index=>{let s='';for(let n=index+1;n>0;n=Math.floor((n-1)/26))s=String.fromCharCode(65+(n-1)%26)+s;return s;};
export function splitReference(ref){const i=ref.lastIndexOf('!');return {sheet:i<0?null:ref.slice(0,i).replace(/^'|'$/g,''),address:ref.slice(i+1).replaceAll('$','').toUpperCase()};}
function coordinates(ref){const m=ref.match(/^([A-Z]+)([1-9]\d*)$/i);if(!m)throw Error('#REF!');const c=[...m[1].toUpperCase()].reduce((v,ch)=>v*26+ch.charCodeAt(0)-64,0)-1,r=Number(m[2])-1;if(c>16383||r>1048575)throw Error('#REF!');return [r,c];}
export function completeFormula(value){
  if(typeof value!=='string'||!value.startsWith('='))return value;
  const syntax=value.replace(/'(?:[^']|'')*'|"(?:[^"]|"")*"/g,'');
  let depth=0;
  for(const ch of syntax){
    if(ch==='(')depth++;
    if(ch===')'&&--depth<0)return value;
  }
  return depth<=64?value+')'.repeat(depth):value;
}
export function parseFormula(source) {
  if(source.includes('#REF!'))throw Error('#REF!');
  if(source.length>1000)throw Error('#LIMIT!');
  const tokens=source.slice(1).match(/"(?:[^"]|"")*"|[A-Z_][A-Z_0-9.]*(?=\s*\()|\s+|(?:(?:'[^']+'|[A-Z_가-힣][A-Z_가-힣0-9.]*)!)?\$?[A-Z]{1,3}\$?[1-9]\d*|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|[A-Z_]+|>=|<=|<>|[+\-*/^%(),:=<>&]/gi)||[];
  if(tokens.join('')!==source.slice(1))throw Error('#FORMULA!');
  const ts=tokens.filter(t=>!/^\s+$/.test(t));let pos=0,depth=0;
  const take=t=>ts[pos]===t?(pos++,true):false;
  const need=t=>{if(!take(t))throw Error('#FORMULA!');};
  function atom() {
    if(++depth>64)throw Error('#LIMIT!');
    let node; const t=ts[pos++];
    if(t==='+'||t==='-')node={op:'unary'+t,args:[atom()]};
    else if(t==='('){node=expression(0);need(')');}
    else if(t?.startsWith('"'))node={value:t.slice(1,-1).replaceAll('""','"')};
    else if(/^(TRUE|FALSE)$/i.test(t)&&ts[pos]!=='(')node={value:t.toUpperCase()==='TRUE'};
    else if(cellPattern.test(t||'')&&ts[pos]!=='(') {
      node={ref:t};
      if(take(':')){const to=ts[pos++];if(!cellPattern.test(to||''))throw Error('#REF!');node={range:[t,to]};}
    } else if(t && /^(\d|\.)/.test(t))node={value:Number(t)};
    else if(t && /^[A-Z_][A-Z_0-9.]*$/i.test(t)) {
      const fn=t.toUpperCase();need('(');const args=[];
      if(!take(')')){do{args.push(ts[pos]===','||ts[pos]===')'?{value:undefined}:expression(0));}while(take(','));need(')');}
      node={fn,args};
    } else throw Error('#FORMULA!');
    while(take('%'))node={op:'percent',args:[node]};
    depth--;return node;
  }
  const precedence={'&':1.5,'=':1,'<>':1,'>':1,'<':1,'>=':1,'<=':1,'+':2,'-':2,'*':3,'/':3,'^':4};
  function expression(min) {
    let left=atom();
    while((precedence[ts[pos]]||0)>min){const op=ts[pos++],p=precedence[op];left={op,args:[left,expression(p)]};}
    return left;
  }
  const ast=expression(0);if(pos!==ts.length)throw Error('#FORMULA!');return ast;
}
export function formulaReferences(expression){
  const references=[];
  function visit(node){
    if(node.range)references.push({from:node.range[0],to:node.range[1]});
    else if(node.ref)references.push({from:node.ref});
    else node.args?.forEach(visit);
  }
  if(typeof expression==='string'&&expression.startsWith('=')){
    try{visit(parseFormula(expression));}catch{/* Invalid formulas are reported by the calculation engine. */}
  }
  return references;
}
export function referencesWorksheetCell(reference,address){
  const from=splitReference(reference.from),to=reference.to?splitReference(reference.to):from;
  if(from.sheet||to.sheet)return false;
  try{
    const [r,c]=coordinates(address),[r0,c0]=coordinates(from.address),[r1,c1]=coordinates(to.address);
    return r>=Math.min(r0,r1)&&r<=Math.max(r0,r1)&&c>=Math.min(c0,c1)&&c<=Math.max(c0,c1);
  }catch{return false;}
}
export function evaluateExpression(source,resolve=()=>{throw Error("#REF!");}, {scalar=false}={}) {
  let steps=0;
  function evalNode(node) {
    if(++steps>1000000)throw Error('#LIMIT!');
    if('value' in node)return node.value;
    if(node.ref)return resolve(node.ref);
    if(node.range){const from=splitReference(node.range[0]),to=splitReference(node.range[1]);const rangeSheet=from.sheet||to.sheet; if(from.sheet&&to.sheet&&from.sheet!==to.sheet)throw Error('#REF!');const [r0,c0]=coordinates(from.address),[r1,c1]=coordinates(to.address);if((Math.abs(r1-r0)+1)*(Math.abs(c1-c0)+1)>100000)throw Error('#LIMIT!');const values=[];
      for(let r=Math.min(r0,r1);r<=Math.max(r0,r1);r++){
        const row=[];for(let c=Math.min(c0,c1);c<=Math.max(c0,c1);c++)row.push(resolve(columnName(c)+(r+1),rangeSheet));
        values.push(row);
      }
      return values;}
    if(['ROW','COLUMN'].includes(node.fn)&&(node.args[0]?.ref||node.args[0]?.range)&&node.args.length===1){
      const [r,c]=coordinates(splitReference(node.args[0].ref||node.args[0].range[0]).address);
      return node.fn==='ROW'?r+1:c+1;
    }
    if(['ISERROR','ISERR','ISNA','IFNA'].includes(node.fn)){
      if(node.args.length!==(node.fn==='IFNA'?2:1))throw Error('#ARGS!');
      try{const result=evalNode(node.args[0]);return node.fn==='IFNA'?result:false;}
      catch(error){
        if(error.message.startsWith('#LIMIT!')||error.message.startsWith('#CYCLE!'))throw error;
        const missing=error.message==='#N/A';
        if(node.fn==='IFNA'){if(!missing)throw error;return evalNode(node.args[1]);}
        return node.fn==='ISERROR'||(node.fn==='ISNA'?missing:!missing);
      }
    }
    if(node.fn==='IFERROR'){
      if(node.args.length!==2)throw Error('#ARGS!');
      try{return evalNode(node.args[0]);}catch(error){if(error.message.startsWith('#LIMIT!')||error.message.startsWith('#CYCLE!'))throw error;return evalNode(node.args[1]);}
    }
    if(node.fn==='IF'){if(node.args.length!==3)throw Error('#ARGS!');return evalNode(node.args[numeric(evalNode(node.args[0]))?1:2]);}
    const values=node.args.map(evalNode);
    if(node.fn) {
      const nums=values.flat(2).filter(v=>v!==''&&v!=null&&Number.isFinite(Number(String(v).replaceAll(',','')))).map(numeric);
      switch(node.fn){
        case 'SUM':return nums.reduce((a,b)=>a+b,0);
        case 'AVERAGE':if(!nums.length)throw Error('#DIV/0!');return nums.reduce((a,b)=>a+b,0)/nums.length;
        case 'MIN':return nums.length?Math.min(...nums):0;
        case 'MAX':return nums.length?Math.max(...nums):0;
        case 'COUNT':return nums.length;
        case 'COUNTA':return values.flat(2).filter(v=>v!==''&&v!=null).length;
        case 'PRODUCT':return nums.length?nums.reduce((a,b)=>a*b,1):0;
        case 'INT':if(values.length!==1)throw Error('#ARGS!');return Math.floor(numeric(values[0]));
        case 'MOD':{
          if(values.length!==2)throw Error('#ARGS!');
          const a=numeric(values[0]),b=numeric(values[1]);
          if(!b)throw Error('#DIV/0!');
          return a-b*Math.floor(a/b);
        }
        case 'ABS':if(values.length!==1)throw Error('#ARGS!');return Math.abs(numeric(values[0]));
        case 'ROUND': {if(values.length!==2)throw Error('#ARGS!');const n=numeric(values[0]),digits=numeric(values[1]);if(!Number.isInteger(digits)||Math.abs(digits)>12)throw Error('#NUM!');const factor=10**digits;return Math.sign(n)*Math.round((Math.abs(n)+Number.EPSILON)*factor)/factor;}
        default:{
          const fn=functions.get(node.fn);
          if(!fn)throw Error('#NAME?');
          if(node.fn==='MUNIT'&&values[0]**2>100000||
             node.fn==='EXPAND'&&values[1]*(values[2]??values[0]?.[0]?.length??1)>100000||
             node.fn==='REPT'&&String(values[0]).length*values[1]>32767)throw Error('#LIMIT!');
          const result=fn(...values);
          if(result instanceof Error)throw result;
          return result;
        }
      }
    }
    if(node.op==='&')return values.map(v=>String(v??'')).join('');
    if(['=','<>','>','>=','<','<='].includes(node.op)&&values.some(v=>typeof v==='string'&&v!==''&&!Number.isFinite(Number(v)))){
      const [a,b]=values.map(v=>typeof v==='string'?v.toUpperCase():v);
      return {'=':a===b,'<>':a!==b,'>':a>b,'>=':a>=b,'<':a<b,'<=':a<=b}[node.op];
    }
    const [a,b]=values.map(v=>{if(Array.isArray(v))throw Error('#VALUE!');return numeric(v);});
    switch(node.op){case 'unary+':return a;case 'unary-':return -a;case 'percent':return a/100;case '+':return a+b;case '-':return a-b;case '*':return a*b;case '/':if(b===0)throw Error('#DIV/0!');return a/b;case '^':return a**b;case '=':return a===b;case '<>':return a!==b;case '>':return a>b;case '<':return a<b;case '>=':return a>=b;case '<=':return a<=b;default:throw Error('#FORMULA!');}
  }
  const result=evalNode(typeof source==='string'?parseFormula(source):source);
  if(Array.isArray(result))throw Error('#VALUE!');
  if(scalar&&(typeof result==='string'||typeof result==='boolean'))return result;
  const value=numeric(result);if(!Number.isFinite(value)||Math.abs(value)>1e15)throw Error('#NUM!');return value;
}
export function shiftExpression(source,dr,dc){return source.replace(/"(?:[^"]|"")*"|[A-Z_][A-Z_0-9.]*(?=\s*\()|((?:(?:'[^']+'|[A-Z_가-힣][A-Z_가-힣0-9.]*)!)?)(\$?)([A-Z]{1,3})(\$?)([1-9]\d*)/gi,(full,sheet,ac,col,ar,row)=>{if(!col)return full;const [r,c]=coordinates(col+row),nr=r+(ar?0:dr),nc=c+(ac?0:dc);return nr<0||nc<0?'#REF!':sheet+ac+columnName(nc)+ar+(nr+1);});}

// The existing Excel report has a different column layout. Translate references
// through cell bindings instead of writing screen addresses into that layout.
export function translateExpression(source,reference){
  function visit(node){
    if('value' in node)return node.value===undefined?'':typeof node.value==='string'?'"'+node.value.replaceAll('"','""')+'"':String(node.value).toUpperCase();
    if(node.ref)return reference(node.ref);
    if(node.range){
      const a=splitReference(node.range[0]),b=splitReference(node.range[1]),[r0,c0]=coordinates(a.address),[r1,c1]=coordinates(b.address);
      if((Math.abs(r1-r0)+1)*(Math.abs(c1-c0)+1)>100000)throw Error('#LIMIT!');
      const rows=[];
      for(let r=Math.min(r0,r1);r<=Math.max(r0,r1);r++){
        const row=[];
        for(let c=Math.min(c0,c1);c<=Math.max(c0,c1);c++)row.push(reference((a.sheet?"'"+a.sheet+"'!":'')+columnName(c)+(r+1)));
        rows.push(row);
      }
      const start=rows[0][0],first=splitReference(start);
      if(cellPattern.test(start)){
        const [sr,sc]=coordinates(first.address);
        if(rows.every((row,i)=>row.every((v,j)=>{const p=splitReference(v);return p.sheet===first.sheet&&p.address===columnName(sc+j)+(sr+i+1);}))){
          return start+':'+rows.at(-1).at(-1).split('!').at(-1);
        }
      }
      const lines=rows.map(row=>row.length===1?row[0]:'_xlfn.HSTACK('+row.join(',')+')');
      return lines.length===1?lines[0]:'_xlfn.VSTACK('+lines.join(',')+')';
    }
    const args=node.args.map(visit);
    if(node.fn)return (node.fn==='XLOOKUP'?'_xlfn.XLOOKUP':node.fn)+'('+args.flat().join(',')+')';
    if(node.op==='percent')return '('+args[0]+')%';
    if(node.op.startsWith('unary'))return '('+node.op.slice(5)+args[0]+')';
    return '('+args[0]+node.op+args[1]+')';
  }
  return visit(parseFormula(source));
}
