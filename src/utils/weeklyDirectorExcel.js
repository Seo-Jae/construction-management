import JSZip from 'jszip';
import {siteText, officeText,offset} from './weeklyDirector.js';

// Exclude characters forbidden in XML 1.0, retaining tabs and line breaks.
// eslint-disable-next-line no-control-regex
const encode=s=>String(s).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const shift=(row,n)=>row.replace(/r="([A-Z]*)(\d+)"/g,(_,c,r)=>'r="'+c+(Number(r)+n)+'"');
const height=(value,width)=>String(value).split('\n').reduce((a,l)=>a+Math.max(1,Math.ceil([...l].reduce((n,c)=>n+(c.charCodeAt(0)>127?1:.55),0)/width)),0)*32+8;

// Retain the printer layout, including the original hidden slots, without shipping any report data.
export async function weeklyWorkbook(template,doc,date){
  const zip=await JSZip.loadAsync(template);
  const path='xl/worksheets/sheet1.xml';
  let xml=await zip.file(path).async('string');
  const sites=doc.sites.filter(s=>s.visible);
  const add=Math.max(0,sites.length-29);
  const slots=[31,32,34,36,37,38,39,40,41];
  for(let r=30;slots.length<sites.length&&r>=13;r--)slots.unshift(r);
  for(const r of [33,35])if(slots.length<sites.length)slots.push(r);
  for(let n=1;n<=add;n++)slots.push(41+n);
  slots.sort((a,b)=>a-b);
  const used=slots.slice(0,sites.length);
  const values={A1:'업 무 보 고',C1:'주 요  현 황 (주 간)',C3:date,J1:'결 \n재',K1:'담 당',M1:'대표이사',A6:'구분',B6:'현장명',C6:'특기사항',A13:'현 장'};
  const sizes=new Map();
  sites.forEach((s,i)=>{
    const r=used[i];
    values['B'+r]=s.name;
    values['C'+r]=siteText(s);
    sizes.set(r,Math.max(height(s.name,11),height(siteText(s),46)));
  });
  const set=(col,r,v)=>{values[col+(r+add)]=v};
  set('A',42,'본 사');set('B',42,'공무');set('B',48,'설계');set('B',49,'관리');set('B',50,'안전');
  officeText(doc).forEach((v,i)=>{
    const r=[42,43,44,47,48,49,50][i];
    set('C',r,v);sizes.set(r+add,height(v,46));
  });
  'DEFGHIK'.split('').forEach((c,i)=>{
    set(c,45,Date.parse(offset(date,i))/86400000+25569);
    set(c,46,doc.schedule[i]);
  });
  sizes.set(46+add,Math.max(...doc.schedule.map(s=>height(s,6))));
  if(add){
    const model=xml.match(/<row r="37"[^>]*>.*?<\/row>/s)[0];
    xml=xml.replace(/<row r="(\d+)"[^>]*>.*?<\/row>/gs,(row,r)=>+r<42?row:
      (+r===42?Array.from({length:add},(_,i)=>shift(model,5+i)).join(''):'')+shift(row,add));
    xml=xml.replace(/<mergeCell ref="([A-Z]+)(\d+):([A-Z]+)(\d+)"\/>/g,(v,c,r,d,t)=>
      '<mergeCell ref="'+c+(+r>=42?+r+add:r)+':'+d+(+t>=42||v.includes('A13:A41')?+t+add:t)+'"/>')
      .replace('</mergeCells>',Array.from({length:add},(_,i)=>'<mergeCell ref="C'+(42+i)+':N'+(42+i)+'"/>').join('')+'</mergeCells>')
      .replace(/<mergeCells count="(\d+)"/,(_,n)=>'<mergeCells count="'+(+n+add)+'"').replace('A1:Q50','A1:Q'+(50+add));
  }
  xml=xml.replace(/<row r="(\d+)"[^>]*>/g,(row,n)=>{
    const r=Number(n);
    if(r>=13&&r<=41+add||r===48+add){
      row=row.replace(' hidden="1"','');
      if(r===48+add?!doc.design:!used.includes(r))row=row.replace('>',' hidden="1">');
    }
    return row.replace(/ht="([\d.]+)"/,(_,h)=>'ht="'+Math.min(409,Math.max(+h,sizes.get(r)||0))+'"');
  });
  const missing=new Set(Object.keys(values));
  xml=xml.replace(/<c r="([A-Z]+\d+)"([^>]*?)\/>/g,(cell,key,attrs)=>{
    if(!missing.delete(key))return cell;
    const v=values[key];
    if(!v)return cell;
    if(String(v).length>32767)throw Error(key+' 셀의 글자 수가 엑셀 한도를 넘었습니다.');
    return '<c r="'+key+'"'+attrs+(typeof v==='number'?'><v>'+v+'</v>':' t="inlineStr"><is><t xml:space="preserve">'+encode(v)+'</t></is>')+'</c>';
  });
  if(missing.size)throw Error('양식에서 셀을 찾지 못했습니다. '+[...missing].join(', '));
  zip.file(path,xml);
  const book='xl/workbook.xml';
  zip.file(book,(await zip.file(book).async('string')).replaceAll('26.07.13',date.slice(2).replaceAll('-','.')).replace('$N$50',()=>'$N$'+(50+add)));
  return zip.generateAsync({type:'uint8array',compression:'DEFLATE'});
}
