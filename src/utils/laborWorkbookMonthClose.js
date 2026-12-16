const resultUnconfirmed='서버 응답이 끊겨 월마감 결과를 확인하지 못했습니다. 문서를 다시 열어 연월 목록에서 마감 여부를 확인해 주세요.';

export function isWorkbookConnectionError(error,status){
  return status===0||status===408||status>=502||
    /^PGRST00[0-3]$/.test(error?.code??'')||
    /failed to fetch|fetch failed|network\s*error|load failed/i.test(error?.message??'');
}

export async function submitWorkbookMonthClose(client,{project,month,revision,posting,construction,author},onConfirm){
  const response=await client.rpc('close_labor_workbook_month_v2',{
    p_project:project,p_expected_revision:revision,p_posting:posting,p_construction:construction??null,p_author:author??null,
  }).then(result=>result,error=>({error}));
  if(!response.error)return response.data;
  if(response.error.code==='57014')throw Error('서버의 월마감 처리 시간이 초과되었습니다. 잠시 후 다시 시도해 주세요.');
  if(!isWorkbookConnectionError(response.error,response.status)){
    throw Object.assign(new Error(response.error.message),response.error);
  }

  onConfirm();
  // A lost response does not establish whether the server committed the close.
  try{
    const {data:archive,error:archiveError}=await client.from('labor_workbook_months')
      .select('month,closed_at,payments:snapshot->payments,close_summary:snapshot->monthClose')
      .eq('project_name',project).eq('month',month).maybeSingle();
    if(!archiveError&&archive){
      const {data:document,error:documentError}=await client.from('labor_workbooks')
        .select('snapshot,revision').eq('project_name',project).maybeSingle();
      if(!documentError&&document?.snapshot?.month>month&&Number(document.revision)>Number(revision)){
        return {...document,closed_month:archive.month,closed_at:archive.closed_at,
          close_summary:archive.close_summary,closed_payments:archive.payments};
      }
    }
  }catch{
    throw Error(resultUnconfirmed);
  }
  throw Error(resultUnconfirmed);
}
