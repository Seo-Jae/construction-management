import JSZip from 'jszip';
import {COMPOSITE_PROCESS_GUIDE} from '../config/laborStatementStandards.js';
const escapeXml=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&apos;');
// Update the guide and project name without regenerating the native Excel formatting.
export async function prepareStatementTemplate(buffer,projectName) {
  const zip=await JSZip.loadAsync(buffer);
  const updates=[
    ['xl/worksheets/sheet1.xml',[
      ['B2',projectName],
      ['B3','계약·실행내역 시트 5행부터 작성 → 내역서작성에서 업로드 → 자동 분류 검토 및 공사위치 지정 → 시스템 적용'],
      ['B5','단독은 공종 1개, 복합은 서로 다른 공종 2~3개로 분류합니다. '+COMPOSITE_PROCESS_GUIDE],
    ]],
    ['xl/worksheets/sheet3.xml',[['B1',projectName]]],
  ];
  for(const [path,entries] of updates) {
    const part=zip.file(path);if(!part)throw Error('기준 양식 파일을 확인해 주세요.');
    let xml=await part.async('string');
    for(const [address,value] of entries){
      let found=false;
      xml=xml.replace(new RegExp('<c\\b([^>]*\\br="'+address+'"[^>]*?)(?:/>|>.*?</c>)'),(_,attributes)=>{
        found=true;return '<c'+attributes.replace(/\s+t="[^"]*"/,'')+' t="inlineStr"><is><t xml:space="preserve">'+escapeXml(value)+'</t></is></c>';
      });
      if(!found)throw Error('기준 양식의 작성 안내 또는 현장 정보가 없습니다.');
    }
    zip.file(path,xml);
  }
  return zip.generateAsync({type:'uint8array',compression:'DEFLATE',compressionOptions:{level:9}});
}
