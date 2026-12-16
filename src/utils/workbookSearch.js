const escapePattern=text=>text.replace(/[.*+?^$\{\}()|[\]\\]/g,'\\$&');

export function worksheetSearchMatcher({term,whole=false,matchCase=false}){
  const flags=matchCase?'':'i';
  const pieces=[''];
  for(const token of term.match(/~[~*?]|[\s\S]/g)??[]){
    if(token==='*'){
      if(pieces.length===1||pieces.at(-1))pieces.push('');
      continue;
    }
    pieces[pieces.length-1]+=token==='?'?'[\\s\\S]':escapePattern(token.length===2?token[1]:token);
  }
  if(pieces.length===1){
    const pattern=whole?'^'+pieces[0]+'$':pieces[0];
    const search=new RegExp(pattern,flags),replace=new RegExp(pattern,flags+'g');
    return {test:value=>search.test(value),replace:(value,withText)=>value.replace(replace,()=>withText)};
  }

  const leading=!pieces[0],trailing=!pieces.at(-1);
  const chunks=pieces.filter(Boolean).map(part=>new RegExp(part,flags));
  const first=!leading&&chunks.length?new RegExp('^'+chunks[0].source,flags):null;
  const last=!trailing&&chunks.length?new RegExp(chunks.at(-1).source+'$',flags):null;
  // Match fixed-length chunks on either side of '*' without recursive backtracking.
  function span(value){
    if(!chunks.length)return [0,value.length];
    const tail=whole&&last?last.exec(value):null;
    if(whole&&last&&!tail)return null;
    if(tail&&chunks.length===1)return [0,value.length];
    let start=leading?0:null,cursor=0;
    const limit=tail?.index??value.length;
    const count=tail?chunks.length-1:chunks.length;
    for(let i=0;i<count;i++){
      const chunk=whole&&i===0&&first?first:chunks[i];
      const found=chunk.exec(value.slice(cursor,limit));
      if(!found)return null;
      start??=cursor+found.index;
      cursor+=found.index+found[0].length;
    }
    return [start,trailing||tail?value.length:cursor];
  }

  return {
    test:value=>span(value)!==null,
    replace:(value,withText)=>{
      const range=span(value);
      return range?value.slice(0,range[0])+withText+value.slice(range[1]):value;
    },
  };
}

export const compareWorksheetSearchCells=(a,b,order='rows')=>order==='columns'
  ?a.column-b.column||a.row-b.row
  :a.row-b.row||a.column-b.column;

export function matchesWorksheetSearchCell(matcher,source,value,raw,note){
  const matches=input=>input!=null&&input!==''&&matcher.test(String(input));
  if(source==='notes')return matches(note);
  if(source==='values')return matches(value);
  if(typeof raw==='string'&&raw.startsWith('='))return matches(raw);
  return matches(raw)||matches(value);
}
