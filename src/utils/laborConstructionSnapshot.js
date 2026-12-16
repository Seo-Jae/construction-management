import JSZip from 'jszip';

const CONSTRUCTION_ENCODING='zip-json-v1';
const CONSTRUCTION_FILENAME='construction.json';

export async function packConstructionSource(source){
  if(!source?.rowsByProcess)return source;
  const zip=new JSZip();
  zip.file(CONSTRUCTION_FILENAME,JSON.stringify(source));
  const data=await zip.generateAsync({type:'base64',compression:'DEFLATE'});
  return {month:source.month,encoding:CONSTRUCTION_ENCODING,data};
}

export async function restoreWorkbookConstruction(snapshot){
  const source=snapshot.systemConstruction;
  if(source?.encoding!==CONSTRUCTION_ENCODING)return snapshot;
  try{
    const zip=await JSZip.loadAsync(source.data,{base64:true});
    const entry=zip.file(CONSTRUCTION_FILENAME);
    const construction=JSON.parse(await entry.async('string'));
    if(construction?.month!==source.month||!construction?.rowsByProcess)throw Error('Invalid construction snapshot');
    return {...snapshot,systemConstruction:construction};
  }catch(error){
    throw new Error('저장된 시공현황 자료를 읽을 수 없습니다.',{cause:error});
  }
}
