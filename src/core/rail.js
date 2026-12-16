// How the projects are arranged down the left side. A layout is a list; each item is a project id, or a group
// { id, name, open, projects: [project ids] }. Only what Brewhouse shows changes; no folder is touched.
const isProject = (id) => typeof id === 'string' && /^[0-9a-f]{1,64}$/.test(id);
const isGroupId = (id) => typeof id === 'string' && /^g[0-9a-z-]{1,40}$/.test(id);
const isGroup = (item) => typeof item === 'object' && item !== null;

// Keeps only well formed items, with each project in one place and no empty group.
export function cleanRail(items) {
  const seen = new Set();
  const take = (id) => isProject(id) && !seen.has(id) && Boolean(seen.add(id));
  const clean = [];
  for (const item of Array.isArray(items) ? items.slice(0, 500) : []) {
    if (!isGroup(item)) {
      if (take(item)) clean.push(item);
      continue;
    }
    if (!isGroupId(item.id) || seen.has(item.id) || !Array.isArray(item.projects)) continue;
    const projects = item.projects.slice(0, 500).filter(take);
    if (!projects.length) continue;
    seen.add(item.id);
    clean.push({ id: item.id, name: String(item.name ?? '').trim().slice(0, 30), open: item.open === true, projects });
  }
  return clean;
}

// The saved layout with the projects that exist now. Ones not placed yet follow, in the order given.
export function arrange(layout, ids) {
  const there = new Set(ids);
  const items = cleanRail(layout)
    .map((item) => (isGroup(item) ? { ...item, projects: item.projects.filter((id) => there.has(id)) } : item))
    .filter((item) => (isGroup(item) ? item.projects.length : there.has(item)));
  const placed = new Set(items.flatMap((item) => (isGroup(item) ? item.projects : [item])));
  return [...items, ...ids.filter((id) => !placed.has(id))];
}

const key = (item) => (isGroup(item) ? item.id : item);

// Moves a project or a group "before", "after" or "into" another. With no "over" it goes to the end.
// "into" a project makes a new group of the two. A move that makes no sense changes nothing.
export function moveRail(items, moving, over, where, newId) {
  if (moving === over) return items;
  const list = items.map((item) => (isGroup(item) ? { ...item, projects: [...item.projects] } : item));
  let taken = null;
  for (let i = 0; i < list.length && !taken; i++) {
    if (key(list[i]) === moving) [taken] = list.splice(i, 1);
    else if (isGroup(list[i]) && list[i].projects.includes(moving)) {
      list[i].projects = list[i].projects.filter((id) => id !== moving);
      taken = moving;
    }
  }
  if (!taken) return items;
  const done = () => list.filter((item) => !isGroup(item) || item.projects.length);
  if (!over) return [...done(), taken];
  const at = list.findIndex((item) => key(item) === over);
  if (at >= 0) {
    if (where !== 'into') list.splice(at + (where === 'after' ? 1 : 0), 0, taken);
    else if (isGroup(taken)) return items; // no groups inside groups
    else if (isGroup(list[at])) list[at].projects.push(taken);
    else list[at] = { id: newId, name: '', open: true, projects: [over, taken] };
    return done();
  }
  const group = list.find((item) => isGroup(item) && item.projects.includes(over));
  if (!group || isGroup(taken)) return items;
  group.projects.splice(group.projects.indexOf(over) + (where === 'before' ? 0 : 1), 0, taken);
  return done();
}

export const ungroup = (items, id) => items.flatMap((item) => (isGroup(item) && item.id === id ? item.projects : [item]));
