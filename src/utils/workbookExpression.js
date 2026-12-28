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

const MAX_ROWS=1048576, MAX_COLUMNS=16384, MAX_RANGE_CELLS=100000;
const NUMERIC_AGGREGATES=new Set(['SUM','AVERAGE','MIN','MAX','COUNT','COUNTA','PRODUCT']);
const CONDITIONAL_AGGREGATES=new Set(['SUMIF','SUMIFS','COUNTIF','COUNTIFS']);
const normalizedText=value=>typeof value==='string'?value.toUpperCase():value;
const presentNumber=value=>typeof value==='number'&&Number.isFinite(value);
const excelNumber=source=>{
  if(typeof source!=='string')return presentNumber(source)?source:typeof source==='boolean'?Number(source):NaN;
  const text=source.trim();
  if(!/^[+-]?(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?%?$/i.test(text))return NaN;
  return Number(text.replace(/[,%]/g,''))/(text.endsWith('%')?100:1);
};
function compareValues(left,right){
  if(left==null)left=typeof right==='string'?'':typeof right==='boolean'?false:0;
  if(right==null)right=typeof left==='string'?'':typeof left==='boolean'?false:0;
  const rank={number:0,string:1,boolean:2},a=normalizedText(left),b=normalizedText(right);
  if(typeof a!==typeof b)return rank[typeof a]-rank[typeof b];
  return a===b?0:a<b?-1:1;
}
function excelWildcard(pattern){
  const tokens=[];
  for(let i=0;i<pattern.length;i++){
    const ch=pattern[i],next=pattern[i+1];
    if(ch==='~'&&['~','*','?'].includes(next)){tokens.push({text:next});i++;}
    else if(ch==='*'||ch==='?')tokens.push({wildcard:ch});
    else tokens.push({text:ch.toUpperCase()});
  }
  return value=>{
    let index=0,position=0,lastStar=-1,starEnd=0;
    while(index<value.length){
      const token=tokens[position];
      if(token?.wildcard==='*'){lastStar=position++;starEnd=index;}
      else if(token?.wildcard==='?'||token?.text===value[index].toUpperCase()){index++;position++;}
      else if(lastStar>=0){index=++starEnd;position=lastStar+1;}
      else return false;
    }
    while(tokens[position]?.wildcard==='*')position++;
    return position===tokens.length;
  };
}
function criteriaPredicate(condition){
  if(condition instanceof Error)throw condition;
  const raw=String(condition??0),comparison=raw.match(/^(<=|>=|<>|=|<|>)(.*)$/s);
  const operator=comparison?.[1]||'=',operand=comparison?.[2]??raw;
  const target=excelNumber(operand);
  const boolean=/^(TRUE|FALSE)$/i.test(operand)?operand.toUpperCase()==='TRUE':null;
  const equality=operator==='='||operator==='<>';
  const pattern=equality&&/[~*?]/.test(operand)&&!Number.isFinite(target)?excelWildcard(operand):null;
  return source=>{
    if(source instanceof Error)return operator===(operand.toUpperCase()===source.message?'=':'<>');
    if(operand==='')return operator==='='?(source==null||source===''):operator==='<>'&&source!=null&&source!=='';
    if(source==null)return operator==='<>';
    if(pattern){const matches=typeof source==='string'&&pattern(source);return operator==='='?matches:!matches;}
    let value=source,expected=operand;
    if(Number.isFinite(target)){
      // Excel lets numeric-looking text match equal criteria, but ignores it in numeric comparisons.
      if(!presentNumber(source)&&!(equality&&typeof source==='string'&&Number.isFinite(excelNumber(source))))return operator==='<>';
      value=excelNumber(source);expected=target;
    }else if(boolean!==null){if(typeof source!=='boolean')return operator==='<>';expected=boolean;}
    else if(typeof source!=='string')return operator==='<>';
    const order=compareValues(value,expected);
    return operator==='='?order===0:operator==='<>'?order!==0:operator==='<'?order<0:operator==='>'?order>0:operator==='<='?order<=0:order>=0;
  };
}

function numericAggregate(name,args,read){
  const values=[];
  for(const arg of args){
    const value=read(arg,name==='COUNT'||name==='COUNTA');
    const referenced=arg.ref||arg.range||Array.isArray(value);
    for(const entry of Array.isArray(value)?value.flat(2):[value]){
      if(name==='COUNTA'){if(entry!=null)values.push(1);continue;}
      if(entry==null)continue;
      if(entry instanceof Error){if(name==='COUNT')continue;throw entry;}
      const number=referenced?(presentNumber(entry)?entry:NaN):excelNumber(entry);
      if(Number.isFinite(number))values.push(number);
      else if(!referenced&&name!=='COUNT')throw Error('#VALUE!');
    }
  }
  if(name==='COUNT'||name==='COUNTA')return values.length;
  if(name==='SUM')return values.reduce((sum,value)=>sum+value,0);
  if(name==='AVERAGE'){if(!values.length)throw Error('#DIV/0!');return values.reduce((sum,value)=>sum+value,0)/values.length;}
  if(name==='PRODUCT')return values.length?values.reduce((product,value)=>product*value,1):0;
  if(!values.length)return 0;
  return values.reduce(name==='MIN'?(left,right)=>Math.min(left,right):(left,right)=>Math.max(left,right));
}

function lookupVector(value){
  if(!Array.isArray(value))return [value];
  if(value.length===1)return value[0];
  if(value.some(row=>row.length!==1))throw Error('#N/A');
  return value.map(row=>row[0]);
}
function match(key,lookup,mode=1){
  if(![0,1,-1].includes(mode))throw Error('#N/A');
  const keys=lookupVector(lookup),pattern=mode===0&&typeof key==='string'?excelWildcard(key):null;
  let matchIndex=-1;
  for(let i=0;i<keys.length;i++){
    const item=keys[i];
    if(item==null||item instanceof Error||typeof key!==typeof item)continue;
    const order=compareValues(item,key);
    if(mode===0){if(pattern?pattern(item):order===0)return i+1;}
    else if((mode===1?order<=0:order>=0)&&
      (matchIndex<0||(mode===1?compareValues(item,keys[matchIndex])>=0:compareValues(item,keys[matchIndex])<=0)))matchIndex=i;
  }
  if(matchIndex<0)throw Error('#N/A');
  return matchIndex+1;
}
functions.set('MATCH',match);

// Formula.js supplies the older lookups. XLOOKUP uses a single row or column
// of keys and returns the corresponding row or column of the result range.
function xlookup(key,lookup,results,missing,mode=0,search=1){
  if(!Array.isArray(lookup))lookup=[[lookup]];
  if(!Array.isArray(results))results=[[results]];
  const horizontal=lookup.length===1;
  if(!horizontal&&lookup.some(row=>row.length!==1))throw Error('#VALUE!');
  const keys=lookup.flat();
  if((horizontal?results[0]?.length:results.length)!==keys.length||
     ![0,-1,1,2].includes(mode)||![1,-1,2,-2].includes(search))throw Error('#VALUE!');
  const pattern=mode===2&&typeof key==='string'?excelWildcard(key):null;
  let best=-1;
  if(Math.abs(search)===2){
    if(mode===2)throw Error('#VALUE!');
    let lo=0,hi=keys.length-1;
    while(lo<=hi){
      const mid=Math.floor((lo+hi)/2),v=keys[mid],order=compareValues(v,key);
      if(order===0&&v!=null){best=mid;break;}
      if(mode===1&&order>0||mode===-1&&order<0)best=mid;
      if(search===2?order<0:order>0)lo=mid+1;else hi=mid-1;
    }
  }else{
    for(let n=0;n<keys.length;n++){
      const i=search===1?n:keys.length-1-n,v=keys[i];
      if(v==null||v instanceof Error||typeof v!==typeof key)continue;
      const order=compareValues(v,key);
      if(mode===2?pattern?.(v):order===0){best=i;break;}
      if(mode===1&&order>0&&(best<0||compareValues(v,keys[best])<0)||
         mode===-1&&order<0&&(best<0||compareValues(v,keys[best])>0))best=i;
    }
  }
  if(best<0){if(missing!==undefined)return missing;throw Error('#N/A');}
  const found=horizontal?results.map(row=>[row[best]]):[results[best]];
  return found.length===1&&found[0].length===1?found[0][0]:found;
}
functions.set('XLOOKUP',xlookup);
export const worksheetFunctionNames=Object.freeze([...functions.keys()].sort());

const cellPattern=/^(?:(?:'(?:[^']|'')+'|[A-Z_가-힣][A-Z_가-힣0-9.]*)!)?\$?([A-Z]{1,3})\$?([1-9]\d*)$/i;
const columnPattern=/^(?:(?:'(?:[^']|'')+'|[A-Z_가-힣][A-Z_가-힣0-9.]*)!)?\$?([A-Z]{1,3})$/i;
const excelErrorPattern=/^#(?:REF!|N\/A|VALUE!|DIV\/0!|NUM!|NAME\?|NULL!|SPILL!|CALC!)$/i;
const numeric=value=>{if(value===''||value==null)return 0;const result=typeof value==='boolean'?Number(value):Number(String(value).replaceAll(',',''));if(!Number.isFinite(result))throw Error('#VALUE!');return result;};
export const columnName=index=>{let s='';for(let n=index+1;n>0;n=Math.floor((n-1)/26))s=String.fromCharCode(65+(n-1)%26)+s;return s;};
export function splitReference(ref){const i=ref.lastIndexOf('!');return {sheet:i<0?null:ref.slice(0,i).replace(/^'|'$/g,'').replaceAll("''","'"),address:ref.slice(i+1).replaceAll('$','').toUpperCase()};}
function coordinates(ref){const m=ref.match(/^([A-Z]+)([1-9]\d*)$/i);if(!m)throw Error('#REF!');const c=[...m[1].toUpperCase()].reduce((v,ch)=>v*26+ch.charCodeAt(0)-64,0)-1,r=Number(m[2])-1;if(c>=MAX_COLUMNS||r>=MAX_ROWS)throw Error('#REF!');return [r,c];}
function rangeBounds(node,columnRangeEnd){
  const a=splitReference(node.range?.[0]??node.ref),b=splitReference(node.range?.[1]??node.ref);
  if(a.sheet&&b.sheet&&a.sheet!==b.sheet)throw Error('#REF!');
  const sheet=a.sheet||b.sheet;
  const [r0,c0]=coordinates(a.address+(node.wholeColumn?'1':''));
  const [r1,c1]=coordinates(b.address+(node.wholeColumn?'1':''));
  const lastRow=node.wholeColumn?columnRangeEnd?.(sheet):Math.max(r0,r1)+1;
  if(!Number.isInteger(lastRow)||lastRow<1||lastRow>MAX_ROWS)throw Error('#REF!');
  return {sheet,row:Math.min(r0,r1),column:Math.min(c0,c1),height:lastRow-Math.min(r0,r1),width:Math.abs(c1-c0)+1};
}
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
const formulaTokens=source=>source.match(/"(?:[^"]|"")*"|#(?:REF!|N\/A|VALUE!|DIV\/0!|NUM!|NAME\?|NULL!|SPILL!|CALC!)|[A-Z_][A-Z_0-9.]*(?=\s*\()|\s+|(?:(?:'(?:[^']|'')+'|[A-Z_가-힣][A-Z_가-힣0-9.]*)!)?\$?[A-Z]{1,3}(?:\$?[1-9]\d*|(?![A-Z0-9_.]))|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|[A-Z_]+|>=|<=|<>|[+\-*/^%(),:=<>&]/gi)||[];

export function remapFormulaColumns(source,remap){
  if(typeof source!=='string'||!source.startsWith('='))return source;
  const expression=source.slice(1),tokens=formulaTokens(expression);
  if(tokens.join('')!==expression)return source;
  const indexes=tokens.flatMap((token,i)=>/^\s+$/.test(token)?[]:[i]);
  const original=[...tokens];
  for(const [position,index] of indexes.entries()){
    const token=original[index],next=original[indexes[position+1]];
    const other=next===':'?original[indexes[position+2]]:
      original[indexes[position-1]]===':'?original[indexes[position-2]]:undefined;
    if(next==='('||(!cellPattern.test(token)&&!(other&&columnPattern.test(token))))continue;
    const sheet=splitReference(token).sheet??(other?splitReference(other).sheet:null);
    const start=token.lastIndexOf('!')+1;
    const [,absolute,letters,row]=token.slice(start).match(/^(\$?)([A-Z]{1,3})(\$?\d*)$/i);
    const column=[...letters.toUpperCase()].reduce((n,letter)=>n*26+letter.charCodeAt(0)-64,0)-1;
    const moved=remap({sheet,column,row:row?Number(row.replace('$','')):null,range:Boolean(other)});
    if(!moved)continue;
    const address=moved.column>=0&&moved.column<MAX_COLUMNS
      ?token.slice(0,start)+absolute+columnName(moved.column)+row:'#REF!';
    tokens[index]=moved.render?moved.render(address):address;
  }
  return '='+tokens.join('');
}

export function parseFormula(source) {
  if(source.length>1000)throw Error('#LIMIT!');
  const tokens=formulaTokens(source.slice(1));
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
    else if(excelErrorPattern.test(t||'')){
      node={error:t.toUpperCase()};
      if(take(':')){
        const to=ts[pos++]||'';
        if(!cellPattern.test(to)&&!columnPattern.test(to)&&!excelErrorPattern.test(to))throw Error(node.error);
      }
    }
    else if(/^(TRUE|FALSE)$/i.test(t)&&ts[pos]!=='(')node={value:t.toUpperCase()==='TRUE'};
    else if(cellPattern.test(t||'')&&ts[pos]!=='(') {
      node={ref:t};
      if(take(':')){
        const to=ts[pos++];
        if(excelErrorPattern.test(to||''))node={error:to.toUpperCase()};
        else if(!cellPattern.test(to||''))throw Error('#REF!');
        else node={range:[t,to]};
      }
    } else if(columnPattern.test(t||'')&&take(':')){
      const to=ts[pos++];
      if(excelErrorPattern.test(to||''))node={error:to.toUpperCase()};
      else if(!columnPattern.test(to||''))throw Error('#REF!');
      else node={range:[t,to],wholeColumn:true};
    } else if(t && /^(\d|\.)/.test(t))node={value:Number(t)};
    else if(t && /^[A-Z_][A-Z_0-9.]*$/i.test(t)) {
      const fn=t.toUpperCase().replace(/^_XLFN\.(?:_XLWS\.)?/,'');need('(');const args=[];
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
    if(node.range)references.push({from:node.range[0],to:node.range[1],...(node.wholeColumn&&{wholeColumn:true})});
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
    const [r,c]=coordinates(address),{row,column,height,width}=rangeBounds(
      {range:[reference.from,reference.to||reference.from],wholeColumn:reference.wholeColumn},()=>MAX_ROWS);
    return r>=row&&r<row+height&&c>=column&&c<column+width;
  }catch{return false;}
}
export function evaluateExpression(source,resolve=()=>{throw Error("#REF!");}, {scalar=false,columnRangeEnd}={}) {
  let steps=0;
  function captured(run,keepErrors){
    try{return run();}catch(error){
      if(!keepErrors||!excelErrorPattern.test(String(error.message).split(' ')[0]))throw error;
      return error;
    }
  }
  function readRange({sheet,row,column,height,width},keepErrors){
    if(row+height>MAX_ROWS||column+width>MAX_COLUMNS)throw Error('#REF!');
    if(height*width>MAX_RANGE_CELLS)throw Error('#LIMIT!');
    return Array.from({length:height},(_,r)=>Array.from({length:width},(_,c)=>
      captured(()=>resolve(columnName(column+c)+(row+r+1),sheet),keepErrors)));
  }
  function conditionalAggregate(name,args){
    const single=name==='SUMIF'||name==='COUNTIF',sum=name.startsWith('SUM');
    const pairs=single?args.slice(0,2):args.slice(sum?1:0);
    if(!pairs.length||pairs.length%2||single&&(args.length<2||args.length>(sum?3:2)))throw Error('#VALUE!');
    const ranges=pairs.filter((_,index)=>index%2===0);
    const sumNode=sum?(single?args[2]:args[0]):null;
    const sumBounds=sumNode&&(sumNode.range||sumNode.ref)?rangeBounds(sumNode,columnRangeEnd):null;
    const wholeColumn=ranges[0].wholeColumn;
    if(ranges.some(node=>Boolean(node.wholeColumn)!==Boolean(wholeColumn))||
       sum&&!single&&Boolean(sumNode.wholeColumn)!==Boolean(wholeColumn))throw Error('#VALUE!');
    // Different sheets may stop at different rows. Pad the shorter used ranges
    // to the same height while accounting for the remaining blank Excel rows.
    const columnHeight=wholeColumn?Math.max(...ranges.map(node=>rangeBounds(node,columnRangeEnd).height),
      sumBounds?(columnRangeEnd?.(sumBounds.sheet)??0)-sumBounds.row:0):null;
    const matrix=node=>{
      if(node.wholeColumn)return readRange({...rangeBounds(node,columnRangeEnd),height:columnHeight},true);
      const output=evalNode(node,true);
      return Array.isArray(output)?output:[[output]];
    };
    const checks=ranges.map((node,index)=>({cells:matrix(node),test:criteriaPredicate(evalNode(pairs[index*2+1]))}));
    const height=checks[0].cells.length,width=checks[0].cells[0].length;
    const sums=sum?(single&&sumBounds
      ?readRange({...sumBounds,height,width},true)
      :sumNode?matrix(sumNode):checks[0].cells):null;
    if([...checks.map(check=>check.cells),...(sums?[sums]:[])].some(grid=>
      grid.length!==height||grid.some(row=>row.length!==width)))throw Error('#VALUE!');
    let total=0;
    for(let r=0;r<height;r++)for(let c=0;c<width;c++){
      if(!checks.every(({cells,test})=>test(cells[r][c])))continue;
      if(!sum){total++;continue;}
      const value=sums[r][c];
      if(value instanceof Error)throw value;
      if(presentNumber(value))total+=value;
    }
    if(!sum&&wholeColumn&&checks.every(({test})=>test(null)))total+=(MAX_ROWS-height)*width;
    return total;
  }
  function evalNode(node,keepErrors=false){
    return captured(()=>evaluateNode(node,keepErrors),keepErrors);
  }
  function evaluateNode(node,keepErrors) {
    if(++steps>1000000)throw Error('#LIMIT!');
    if('value' in node)return node.value;
    if(node.error)throw Error(node.error);
    if(node.ref)return resolve(node.ref);
    if(node.range)return readRange(rangeBounds(node,columnRangeEnd),keepErrors);
    if(node.args?.length===1&&node.args[0]?.wholeColumn){
      if(node.fn==='ROWS')return MAX_ROWS;
      if(node.fn==='COLUMNS')return rangeBounds(node.args[0],()=>MAX_ROWS).width;
    }
    if(['ROW','COLUMN'].includes(node.fn)&&(node.args[0]?.ref||node.args[0]?.range)&&node.args.length===1){
      const {row,column}=rangeBounds(node.args[0],()=>MAX_ROWS);
      return node.fn==='ROW'?row+1:column+1;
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
    if(node.fn==='IF'){
      if(node.args.length<2||node.args.length>3)throw Error('#ARGS!');
      const choice=numeric(evalNode(node.args[0]))?node.args[1]:node.args[2];
      return choice?evalNode(choice)??0:false;
    }
    if(NUMERIC_AGGREGATES.has(node.fn))return numericAggregate(node.fn,node.args,evalNode);
    if(CONDITIONAL_AGGREGATES.has(node.fn))return conditionalAggregate(node.fn,node.args);
    const values=node.args.map((arg,index)=>evalNode(arg,
      (node.fn==='MATCH'&&index===1)||(node.fn==='INDEX'&&index===0)||(node.fn==='XLOOKUP'&&(index===1||index===2))));
    if(node.fn) {
      switch(node.fn){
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
    if(['=','<>','>','>=','<','<='].includes(node.op)){
      if(values.some(Array.isArray))throw Error('#VALUE!');
      const order=compareValues(values[0],values[1]);
      return {'=':order===0,'<>':order!==0,'>':order>0,'>=':order>=0,'<':order<0,'<=':order<=0}[node.op];
    }
    const [a,b]=values.map(v=>{if(Array.isArray(v))throw Error('#VALUE!');return numeric(v);});
    switch(node.op){case 'unary+':return a;case 'unary-':return -a;case 'percent':return a/100;case '+':return a+b;case '-':return a-b;case '*':return a*b;case '/':if(b===0)throw Error('#DIV/0!');return a/b;case '^':return a**b;default:throw Error('#FORMULA!');}
  }
  const result=evalNode(typeof source==='string'?parseFormula(source):source);
  if(Array.isArray(result))throw Error('#VALUE!');
  if(scalar&&(typeof result==='string'||typeof result==='boolean'))return result;
  const value=numeric(result);if(!Number.isFinite(value)||Math.abs(value)>1e15)throw Error('#NUM!');return value;
}
export function mapWorksheetReferences(source,move,{moveColumn,maxRow=MAX_ROWS,maxColumn=MAX_COLUMNS-1}={}){
  const tokens=/"(?:[^"]|"")*"|[A-Z_][A-Z_0-9.]*(?=\s*\()|(?:\d+\.?\d*|\.\d+)[eE][+-]?\d+|(?<cols>(?<![\w.$!])(?:(?:'(?:[^']|'')+'|[A-Z_가-힣][A-Z_가-힣0-9.]*)!)?\$?[A-Z]{1,3}\s*:\s*(?:(?:'(?:[^']|'')+'|[A-Z_가-힣][A-Z_가-힣0-9.]*)!)?\$?[A-Z]{1,3}(?![\w.$!]))|(?<![\w.$!])(?<sheet>(?:(?:'(?:[^']|'')+'|[A-Z_가-힣][A-Z_가-힣0-9.]*)!)?)(?<ac>\$?)(?<col>[A-Z]{1,3})(?<ar>\$?)(?<row>[1-9]\d*)(?![\w.$!])/gi;
  let previousEnd=0,previousSheet='';
  return source.replace(tokens,(full,...args)=>{
    const {cols,sheet,ac,col,ar,row}=args.at(-1);
    const offset=args.at(-3);
    const inherited=col&&!sheet&&source.slice(previousEnd,offset).trim()===':'?previousSheet:'';
    previousEnd=offset+full.length;
    previousSheet=col?sheet||inherited:'';
    if(cols&&moveColumn)return cols.replace(/('(?:[^']|'')+'!|[A-Z_가-힣][A-Z_가-힣0-9.]*!)|(\$?)([A-Z]{1,3})/gi,
      (token,prefix,absolute,letters)=>{
        if(prefix)return token;
        const [,column]=coordinates(letters+'1');
        const shifted=moveColumn({column,absoluteColumn:Boolean(absolute)});
        return shifted<0||shifted>maxColumn?'#REF!':absolute+columnName(shifted);
      });
    if(!col)return full;
    const [r,c]=coordinates(col+row);
    const ref=move({sheet:sheet||inherited,row:r+1,column:c,absoluteColumn:Boolean(ac),absoluteRow:Boolean(ar)});
    if(ref.row<1||ref.column<0||ref.row>maxRow||ref.column>maxColumn)return '#REF!';
    return sheet+(ref.absoluteColumn?'$':'')+columnName(ref.column)+(ref.absoluteRow?'$':'')+ref.row;
  });
}
export function shiftExpression(source,dr,dc,bounds){
  return mapWorksheetReferences(source,ref=>({
    ...ref,row:ref.row+(ref.absoluteRow?0:dr),column:ref.column+(ref.absoluteColumn?0:dc),
  }),{...bounds,moveColumn:ref=>ref.column+(ref.absoluteColumn?0:dc)});
}

function mappedRangeCorners(node,start,end){
  const corners=node.range.map(ref=>{
    const [,absoluteColumn,letters,absoluteRow='',digits='1']=ref.slice(ref.lastIndexOf('!')+1).match(/^(\$?)([A-Z]{1,3})(?:(\$?)(\d+))?$/i);
    const [row,column]=coordinates(letters+digits);
    return {row,column,absoluteRow,absoluteColumn};
  });
  const [from,to]=corners;
  const columns=from.column<=to.column?corners:[to,from];
  const rows=from.row<=to.row?corners:[to,from];
  return [start,end].map((ref,index)=>{
    const [,letters,digits]=splitReference(ref).address.match(/^([A-Z]+)(\d+)$/);
    const prefix=index===0?ref.slice(0,ref.lastIndexOf('!')+1):'';
    return prefix+columns[index].absoluteColumn+letters+rows[index].absoluteRow+digits;
  }).join(':');
}

// The existing Excel report has a different column layout. Translate references
// through cell bindings instead of writing screen addresses into that layout.
export function translateExpression(source,reference,{columnRangeEnd}={}){
  function visit(node){
    if('value' in node)return node.value===undefined?'':typeof node.value==='string'?'"'+node.value.replaceAll('"','""')+'"':String(node.value).toUpperCase();
    if(node.error)return node.error;
    if(node.ref)return reference(node.ref);
    if(node.range){
      const {sheet,row,column,height,width}=rangeBounds(node,columnRangeEnd);
      if(height*width>MAX_RANGE_CELLS)throw Error('#LIMIT!');
      const rows=[];
      for(let r=row;r<row+height;r++){
        const refs=[];
        for(let c=column;c<column+width;c++)refs.push(reference((sheet?"'"+sheet.replaceAll("'","''")+"'!":'')+columnName(c)+(r+1)));
        rows.push(refs);
      }
      const start=rows[0][0],first=splitReference(start);
      if(cellPattern.test(start)){
        const [sr,sc]=coordinates(first.address);
        if(rows.every((row,i)=>row.every((v,j)=>{const p=splitReference(v);return p.sheet===first.sheet&&p.address===columnName(sc+j)+(sr+i+1);}))){
          return mappedRangeCorners(node,start,rows.at(-1).at(-1));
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
  return visit(typeof source === 'string' ? parseFormula(source) : source);
}
