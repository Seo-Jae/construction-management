// Preserve the saved sibling order and include staff who report to another person.
export function buildOrganizationDirectory(nodes, childrenByParent, rootKey) {
  const rows = [];
  const people = [];
  const byId = new Map();
  const groups = new Map();
  function visit(node, parents) {
    if (byId.has(node.id)) return;
    const department = node.node_type === 'department';
    const folders = parents.filter(parent => parent.node_type === 'department');
    const team = folders.at(-1);
    const path = folders.map(folder => folder.department).filter(Boolean).join(' › ');
    const row = {
      node, department, path, parents, depth: parents.length,
      groupId: team?.id,
      name: department ? node.department || '부서 미입력' : node.person_name || '이름 미입력',
    };
    rows.push(row);
    byId.set(node.id, row);
    if (!department) {
      people.push(row);
      if (team) {
        if (!groups.has(team.id)) groups.set(team.id, []);
        groups.get(team.id).push(row);
      }
    }
    for (const child of childrenByParent.get(node.id) || []) visit(child, [...parents, node]);
  }
  for (const root of childrenByParent.get(rootKey) || []) visit(root, []);
  // A missing or inactive parent must not make a staff record disappear.
  for (const node of nodes) visit(node, []);
  return { rows, people, byId, groups };
}

const compact = text => text.toLowerCase().replace(/\s+/g, '');
export function searchOrganization(people, query) {
  const term = compact(query);
  return people.filter(({ name, node, path }) =>
    [name, node.position_title, path, node.department].some(value => value && compact(value).includes(term))
  );
}

export function togglePerson(currentId, nextId) {
  return currentId === nextId ? null : nextId;
}

export function fitOrganization(rects, width, height, maxScale) {
  if (!rects.size || !width || !height) return null;
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const rect of rects.values()) {
    left = Math.min(left, rect.x);
    top = Math.min(top, rect.y);
    right = Math.max(right, rect.x + rect.width);
    bottom = Math.max(bottom, rect.y + rect.height);
  }
  const scale = Math.min(maxScale, Math.max(1, width - 40) / (right - left), Math.max(1, height - 32) / (bottom - top));
  return { scale, x: (width - (right + left) * scale) / 2, y: (height - (bottom + top) * scale) / 2 };
}
