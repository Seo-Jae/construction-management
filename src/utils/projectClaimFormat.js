const numericList = (list, length) =>
  Array.isArray(list) && list.length === length && list.every(Number.isFinite);
const text = value => typeof value === 'string' && value.trim().length > 0;

// A malformed or inaccessible registration must never be treated as an empty site.
export function validRegistration(value) {
  const format = value?.format;
  return text(format?.sheet) && text(format.cover) && numericList(format.starts, 4)
    && format.starts.every(start => Number.isInteger(start) && start >= 5 && start <= 128)
    && text(value.project) && text(value.header) && Number.isInteger(value.round) && value.round > 0
    && numericList(value.totals, 4) && Array.isArray(value.rows) && value.rows.length > 0
    && value.rows.length <= 20000 && value.rows.every(row =>
      text(row?.id) && text(row.source) && Number.isInteger(row.row) && row.row > 0
      && numericList(row.contract, 6) && numericList(row.end, 4))
    && new Set(value.rows.map(row => row.id)).size === value.rows.length;
}

function failure(code) {
  if (code === '42501') return Error('이 현장의 기성 양식 권한을 확인해 주세요.');
  if (code === 'PT409') return Error('다른 담당자가 현장 양식을 변경했습니다. 창을 닫고 다시 열어 주세요.');
  if (code === '23514') return Error('등록 양식의 항목이나 용량을 확인해 주세요.');
  return Error('현장 양식 서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.');
}

export async function getProjectFormat(client, site) {
  const { data, error } = await client.rpc('get_project_claim_format', { p_project_name: site });
  if (error) throw failure(error.code);
  if (!Number.isInteger(data?.revision) || data.revision < 0 ||
      !(data.revision === 0 ? data.registration === null : validRegistration(data.registration))) {
    throw Error('현장에 등록된 기성 양식을 확인할 수 없습니다. 관리자에게 문의해 주세요.');
  }
  return data;
}

export async function saveProjectFormat(client, site, previous, registration) {
  if (!(previous.revision ? previous.canEdit : previous.canCreate)) throw failure('42501');
  if (!validRegistration(registration)) throw Error('양식에 올바르지 않은 항목이 있습니다.');
  const { data, error } = await client.rpc('save_project_claim_format', {
    p_project_name: site, p_registration: registration, p_revision: previous.revision,
  });
  if (error || data !== previous.revision + 1) throw failure(error?.code);
  return { ...previous, registration, revision: data };
}

export async function checkProjectFormat(client, site, revision) {
  const latest = await getProjectFormat(client, site);
  if (latest.revision !== revision) throw failure('PT409');
  if (!latest.canCreate) throw failure('42501');
}
