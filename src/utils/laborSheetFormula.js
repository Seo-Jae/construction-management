import { COLUMNS, amountFor } from './laborStatementExcel.js';

const cellPattern = /^\$?([A-T])\$?([1-9]\d*)$/i;
const numeric = value => {
  if (value === '' || value == null) return 0;
  if (typeof value === 'boolean') return Number(value);
  const n = typeof value === 'number' ? value : Number(String(value).replaceAll(',', ''));
  if (!Number.isFinite(n)) throw Error('#VALUE!');
  return n;
};
export const isFormula = value => typeof value === 'string' && value.startsWith('=');
export function shiftFormula(value, dr, dc) {
  if (!isFormula(value)) return value;
  return value.replace(/\$?[A-T]\$?[1-9]\d*/gi, ref => {
    const m=ref.match(/^(\$?)([A-T])(\$?)(\d+)$/i);
    const c=m[2].toUpperCase().charCodeAt(0)-65+(m[1]?0:dc), r=Number(m[4])+(m[3]?0:dr);
    return c<0||c>19||r<1||r>5000?'#REF!':m[1]+String.fromCharCode(65+c)+m[3]+r;
  });
}
export function deleteFormulaRows(value, first, last) {
  if (!isFormula(value)) return value;
  return value.replace(/\$?[A-T]\$?[1-9]\d*/gi, ref => {
    const m=ref.match(/^(\$?[A-T]\$?)(\d+)$/i), r=Number(m[2])-1;
    return r>=first&&r<=last?'#REF!':m[1]+(r>last?r-(last-first+1)+1:r+1);
  });
}
function parse(source) {
  if(source.includes('#REF!'))throw Error('#REF!');
  if(source.length>1000)throw Error('#LIMIT!');
  const tokens=source.slice(1).match(/\s+|\$?[A-T]\$?[1-9]\d*|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|[A-Z_]+|>=|<=|<>|[+\-*/^%(),:=<>]/gi)||[];
  if(tokens.join('')!==source.slice(1))throw Error('#FORMULA!');
  const ts=tokens.filter(t=>!/^\s+$/.test(t));let pos=0,depth=0;
  const take=t=>ts[pos]===t?(pos++,true):false;
  const need=t=>{if(!take(t))throw Error('#FORMULA!');};
  function atom() {
    if(++depth>64)throw Error('#LIMIT!');
    let node; const t=ts[pos++];
    if(t==='+'||t==='-')node={op:'unary'+t,args:[atom()]};
    else if(t==='('){node=expression(0);need(')');}
    else if(cellPattern.test(t||'')) {
      node={ref:t};
      if(take(':')){const to=ts[pos++];if(!cellPattern.test(to||''))throw Error('#REF!');node={range:[t,to]};}
    } else if(t && /^(\d|\.)/.test(t))node={value:Number(t)};
    else if(t && /^[A-Z_]+$/i.test(t)) {
      const fn=t.toUpperCase();need('(');const args=[];
      if(!take(')')){do{args.push(expression(0));}while(take(','));need(')');}
      node={fn,args};
    } else throw Error('#FORMULA!');
    while(take('%'))node={op:'percent',args:[node]};
    depth--;return node;
  }
  const precedence={'=':1,'<>':1,'>':1,'<':1,'>=':1,'<=':1,'+':2,'-':2,'*':3,'/':3,'^':4};
  function expression(min) {
    let left=atom();
    while((precedence[ts[pos]]||0)>min){const op=ts[pos++],p=precedence[op];left={op,args:[left,expression(p)]};}
    return left;
  }
  const ast=expression(0);if(pos!==ts.length)throw Error('#FORMULA!');return ast;
}
export function evaluateSheet(rows) {
  const cache=new Map(), visiting=new Set(), errors=[];let steps=0;
  const coordinates=ref=>{const m=ref.match(cellPattern);if(!m)throw Error('#REF!');const r=Number(m[2])-1,c=m[1].toUpperCase().charCodeAt(0)-65;if(r>=rows.length)throw Error('#REF!');return [r,c];};
  function evalNode(node) {
    if(++steps>1000000)throw Error('#LIMIT!');
    if('value' in node)return node.value;
    if(node.ref)return cell(...coordinates(node.ref));
    if(node.range){const [r0,c0]=coordinates(node.range[0]),[r1,c1]=coordinates(node.range[1]);const values=[];for(let r=Math.min(r0,r1);r<=Math.max(r0,r1);r++)for(let c=Math.min(c0,c1);c<=Math.max(c0,c1);c++)values.push(cell(r,c));return values;}
    if(node.fn==='IF'){if(node.args.length!==3)throw Error('#ARGS!');return evalNode(node.args[numeric(evalNode(node.args[0]))?1:2]);}
    const values=node.args.map(evalNode);
    if(node.fn) {
      const nums=values.flat().filter(v=>v!==''&&v!=null&&Number.isFinite(Number(String(v).replaceAll(',','')))).map(numeric);
      switch(node.fn){
        case 'SUM':return nums.reduce((a,b)=>a+b,0);
        case 'AVERAGE':if(!nums.length)throw Error('#DIV/0!');return nums.reduce((a,b)=>a+b,0)/nums.length;
        case 'MIN':return nums.length?Math.min(...nums):0;
        case 'MAX':return nums.length?Math.max(...nums):0;
        case 'COUNT':return nums.length;
        case 'ABS':if(values.length!==1)throw Error('#ARGS!');return Math.abs(numeric(values[0]));
        case 'ROUND': {if(values.length!==2)throw Error('#ARGS!');const n=numeric(values[0]),digits=numeric(values[1]);if(!Number.isInteger(digits)||Math.abs(digits)>12)throw Error('#NUM!');const factor=10**digits;return Math.sign(n)*Math.round((Math.abs(n)+Number.EPSILON)*factor)/factor;}
        default:throw Error('#NAME?');
      }
    }
    const [a,b]=values.map(v=>{if(Array.isArray(v))throw Error('#VALUE!');return numeric(v);});
    switch(node.op){case 'unary+':return a;case 'unary-':return -a;case 'percent':return a/100;case '+':return a+b;case '-':return a-b;case '*':return a*b;case '/':if(b===0)throw Error('#DIV/0!');return a/b;case '^':return a**b;case '=':return a===b;case '<>':return a!==b;case '>':return a>b;case '<':return a<b;case '>=':return a>=b;case '<=':return a<=b;default:throw Error('#FORMULA!');}
  }
  function cell(r,c) {
    const id=r+':'+c;
    if(cache.has(id)){const result=cache.get(id);if(result.error)throw Error(result.error);return result.value;}
    if(visiting.has(id))throw Error('#CYCLE!');
    if(visiting.size>200)throw Error('#LIMIT!');
    visiting.add(id);
    try {
      const key=COLUMNS[c][0], raw=rows[r][key];let value=raw??'';
      if(key.endsWith('_amount')) {
        const prefix=key.split('_')[0],start=c-4,input={};let complete=true,hasInput=false;
        for(let i=start;i<c;i++){const v=cell(r,i);if(v!==''&&v!=null){hasInput=true;if(!/^\d+(\.\d{1,4})?$/.test(String(v).replaceAll(',','')))complete=false;}input[COLUMNS[i][0]]=numeric(v);}
        value=complete&&hasInput?amountFor(input,prefix):'';
      } else if(isFormula(raw))value=evalNode(parse(raw));
      if(Array.isArray(value)||typeof value==='boolean')value=Array.isArray(value)?(()=>{throw Error('#VALUE!');})():Number(value);
      if(typeof value==='number'&&!Number.isFinite(value))throw Error('#NUM!');
      cache.set(id,{value});return value;
    } catch(error){const message=error.message.startsWith('#')?error.message:'#VALUE!';cache.set(id,{error:message});throw Error(message,{cause:error});}
    finally{visiting.delete(id);}
  }
  const values=rows.map((row,r)=>Object.fromEntries(COLUMNS.map(([key],c)=>{try{return [key,cell(r,c)];}catch(error){errors.push(String.fromCharCode(65+c)+(r+1)+': '+error.message);return [key,error.message];}})));
  return {rows:values,errors};
}
