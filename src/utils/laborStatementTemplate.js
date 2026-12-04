import JSZip from 'jszip';
const escapeXml=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&apos;');
// Patch only the project-name cells; preserve all other XML parts and native formatting.
export async function prepareStatementTemplate(buffer,projectName) {
  const zip=await JSZip.loadAsync(buffer);
  for(const [path,address] of [['xl/worksheets/sheet1.xml','B2'],['xl/worksheets/sheet3.xml','B1']]) {
    const part=zip.file(path);if(!part)throw Error('기준 양식 파일을 확인해 주세요.');
    let found=false;
    const xml=(await part.async('string')).replace(new RegExp('<c\\b([^>]*\\br="'+address+'"[^>]*?)(?:/>|>.*?</c>)'),(_,attributes)=>{
      found=true;return '<c'+attributes.replace(/\s+t="[^"]*"/,'')+' t="inlineStr"><is><t xml:space="preserve">'+escapeXml(projectName)+'</t></is></c>';
    });
    if(!found)throw Error('기준 양식의 현장 정보가 없습니다.');
    zip.file(path,xml);
  }
  return zip.generateAsync({type:'uint8array',compression:'DEFLATE',compressionOptions:{level:9}});
}
