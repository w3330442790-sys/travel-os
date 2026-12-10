import type { Kind } from './fields.ts';

type GuideFields = Record<string, string>;

export function guidePath(directory: string, reference = '00-详细攻略.md'): string | undefined {
  const path = reference.trim();
  if (!/\.md$/i.test(path) || /[:\\]/.test(path) ||
      path.split('/').some(part => !part || part === '.' || part === '..')) return;
  return directory ? directory + '/' + path : path;
}

export function dayGuide(fields: GuideFields, note: string) {
  // Older plans store the same meal text in a readable table and sometimes in notes.
  const header = note.split('<!-- travel-os:managed:start -->', 1)[0];
  const section = header.split(/^## 当天怎么走[ \t]*\r?\n/m)[1]?.split(/^## /m, 1)[0] || '';
  const tableMeal = /^\|\s*早餐、午餐、晚餐\s*\|\s*((?:\\\||[^|\r\n])+?)\s*\|\s*$/m.exec(section)?.[1]
    ?.replace(/\\\|/g, '|').trim();
  const meals = fields.meals || (tableMeal === '—' ? '' : tableMeal) || '';
  const raw = fields.plan || '';
  const split = /[。；;\n]\s*(?=(?:若|如果|否则|备选))/u.exec(raw);
  return {
    plan: !fields.alternative && split ? raw.slice(0, split.index + 1).trim() : raw,
    alternative: fields.alternative || (split ? raw.slice(split.index + split[0].length).trim() : ''),
    meals,
    checks: fields.checks || fields.warning || '',
    notes: fields.notes === meals ? '' : fields.notes || ''
  };
}

function mapTerm(value = ''): string {
  const text = value.trim();
  return /^(?:暂无|无必去|待补|待确认|待核实|待查询|以.{1,40}为准)|^[-—]+$/u.test(text) ? '' : text;
}

export function routeStops(fields: GuideFields): string[] {
  if (fields.stops?.trim()) return fields.stops.split(/\r?\n/).map(value => mapTerm(value)).filter(Boolean);
  const raw = mapTerm(fields.destination).replace(/后(?:返|返回|回到).+$/u, '');
  const roundTrip = /^经(.+?)往返(.+)$/u.exec(raw);
  const terms = (roundTrip ? roundTrip.slice(1) : raw.split(/[→、]/u)).map(value => mapTerm(value));
  return terms.filter((term, index) => term && !/^(?:市区|城区|酒店|原地|起点|出发地)$/u.test(term) &&
    (index === 0 || term !== terms[index - 1]));
}

export function placeQuery(kind: Kind, fields: GuideFields): string {
  const city = mapTerm(fields.city);
  const name = mapTerm(fields.name);
  const address = mapTerm(fields.address);
  const location = mapTerm(fields.location);
  let term = name;
  if (kind === 'hotel') {
    const generalArea = !name || name === fields.area || /附近住宿$/u.test(name);
    term = generalArea ? address || mapTerm(fields.area) || name : name;
  }
  if (kind === 'food') term = address || mapTerm(fields.restaurant) || name;
  if (kind === 'spot') {
    term = [name.replace(/（(?:备选|可选|待核实)[^）]*）/gu, ''), location !== city && location !== name ? location : '']
      .filter(Boolean).join(' ');
  }
  return term && city && !term.includes(city) ? city + ' ' + term : term;
}
