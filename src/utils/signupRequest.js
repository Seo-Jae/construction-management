export function newProjectDetails(form) {
  const contractor = form.contractor.trim(), site = form.site.trim();
  if (!contractor || !site) throw Error('건설사명과 현장명을 입력해 주세요.');
  if (/\(재등록[0-9]+\)$/.test(projectKey(site))) throw Error('재등록 번호는 자동으로 부여됩니다. 현장명만 입력해 주세요.');
  const start = form.later ? null : form.start || null;
  const end = form.later ? null : form.end || null;
  if (start && end && start > end) throw Error('종료일은 시작일보다 빠를 수 없습니다.');
  return {contractor, site, start_date: start, end_date: end, requested_project_name: contractor+' '+site};
}

export function signupMetadata(form) {
  const name = form.managerName.trim();
  const title = form.positionTitle.trim();
  if (!name || !title) throw Error('이름과 직책을 모두 입력해 주세요.');
  if (form.password.length < 8) throw Error('비밀번호는 8자 이상으로 입력해 주세요.');
  if (form.password !== form.passwordConfirm) throw Error('비밀번호 확인 값이 일치하지 않습니다.');
  const safety = form.area === 'safety';
  const hq = safety || form.kind === 'hq';
  if (safety && form.kind === 'new') throw Error('안전관리는 기존 현장 또는 본사를 선택해 주세요.');
  const data = {
    ...(safety ? {requested_area: 'safety'} : {}),
    manager_name: name,
    position_title: title,
    organization_type: hq ? '본사' : '현장',
    requested_project_name: hq ? '본사' : form.projectName.trim(),
    registration_kind: hq ? 'hq' : form.kind,
  };
  if (form.kind === 'new') {
    Object.assign(data, newProjectDetails(form));
  } else if (!data.requested_project_name) {
    throw Error('근무할 현장을 선택해 주세요.');
  }
  return data;
}
export const projectKey = name => name.replace(/\s/g,'').toLowerCase();
// Only for matching new requests against live registrations. Access checks,
// documents and saved selections must always use the full server-issued key.
export function matchesRegistration(registered, requested) {
  const name = projectKey(registered);
  const candidate = projectKey(requested);
  return name === candidate || name.replace(/\(재등록[0-9]+\)$/, '') === candidate;
}
