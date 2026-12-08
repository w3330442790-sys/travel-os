import { fields, kinds, labels, type Kind } from './fields.ts';

export type TripRecord = {
  schema: 1;
  kind: Kind;
  id: string;
  trip: string;
  fields: Record<string, string>;
};
const START = '<!-- travel-os:managed:start -->';
const END = '<!-- travel-os:managed:end -->';
const YAML_START = '# travel-os:properties:start';
const YAML_END = '# travel-os:properties:end';
const LINKS_START = '<!-- travel-os:links:start -->';
const LINKS_END = '<!-- travel-os:links:end -->';
export const ROOT = 'Travel OS';
const JSON_FENCE = '```json';
const FENCE = '```';
const validId = /^[a-z0-9][a-z0-9-]{0,119}$/;

export function createRecord(kind: Kind, id: string, trip: string, values: Record<string, unknown>): TripRecord {
  if (!validId.test(id) || (kind !== 'trip' && !validId.test(trip))) throw new Error('记录 ID 无效');
  const allowed = new Set(['name', ...fields[kind].map(field => field.key)]);
  const data: Record<string, string> = {};
  for (const [key, value] of Object.entries(values)) {
    if (allowed.has(key) && typeof value === 'string' && value.trim()) data[key] = value.trim();
  }
  if (!data.name) throw new Error('请填写名称');
  return { schema: 1, kind, id, trip: kind === 'trip' ? '' : trip, fields: data };
}

function oneLine(value: string): string {
  return value.replace(/[\r\n]/g, ' ').replace(/[<>&`]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '`': '&#96;' })[c] ?? c);
}

function managed(record: TripRecord): string {
  const lines = fields[record.kind]
    .filter(field => record.fields[field.key])
    .map(field => {
      const value = record.fields[field.key];
      if (field.type === 'image' && /^(?!\/)[^\r\n[\]|<>]+\.(?:jpe?g|png|webp|gif|avif)$/i.test(value)) {
        return '- **' + field.label + '** ![[' + value + ']]';
      }
      if (field.type === 'check') return '- **' + field.label + '** 是';
      return '- **' + field.label + '** ' + oneLine(value);
    });
  return [START, '# ' + oneLine(record.fields.name), '', ...lines, '', '<!-- travel-os:record -->',
    JSON_FENCE, JSON.stringify(record, null, 2).replace(/</g, '\\u003c'), FENCE, END].join('\n');
}

function properties(record: TripRecord): string {
  const descriptors = new Map(fields[record.kind].map(field => [field.key, field]));
  const values = Object.entries(record.fields).map(([key, value]) => {
    const type = descriptors.get(key)?.type;
    const data = type === 'relations' ? value.split(',') : type === 'check' ? value === 'true' :
      type === 'number' && Number.isFinite(Number(value)) ? Number(value) : value;
    const yaml = type === 'date' && validDate(value) ? value : JSON.stringify(data);
    return 'travel_' + key.replace(/[A-Z]/g, char => '_' + char.toLowerCase()) + ': ' + yaml;
  });
  return [YAML_START, ...values, YAML_END].join('\n');
}

type NoteLink = { path: string; name: string };
function noteLinks(related: NoteLink[]): string {
  const links = related.map(item => '- [[' + item.path.replace(/\.md$/, '') + '|' + oneLine(item.name)
    .replace(/[|\[\]]/g, '') + ']]');
  return [LINKS_START, ...(links.length ? ['## 相关记录', '', ...links] : []), LINKS_END].join('\n');
}

export function renderNote(record: TripRecord, related: NoteLink[] = []): string {
  return ['---', 'travel_os: 1', 'travel_id: ' + record.id, 'travel_kind: ' + record.kind,
    ...(record.trip ? ['travel_trip: ' + record.trip] : []), properties(record), '---', '',
    managed(record), '', noteLinks(related), '', '## 自由笔记', ''].join('\n');
}

export function readNote(text: string): { managed: string; record: TripRecord } | null {
  const start = text.indexOf(START);
  if (start < 0) return null;
  const end = text.indexOf(END, start);
  if (end < 0 || text.indexOf(START, start + START.length) >= 0) throw new Error('记录区不完整或重复');
  const raw = text.slice(start, end + END.length);
  const match = /<!-- travel-os:record -->\r?\n```json\r?\n([\s\S]*?)\r?\n```\r?\n<!-- travel-os:managed:end -->$/.exec(raw);
  if (!match) throw new Error('JSON 记录区格式有误');
  const value = JSON.parse(match[1]) as Partial<TripRecord> | null;
  if (!value || value.schema !== 1 || !value.kind || !kinds.includes(value.kind) ||
      typeof value.id !== 'string' || typeof value.trip !== 'string' || !value.fields ||
      typeof value.fields !== 'object' || Array.isArray(value.fields)) throw new Error('旅行记录版本或类型无法读取');
  return { managed: raw, record: createRecord(value.kind, value.id, value.trip, value.fields) };
}

export function replaceNote(text: string, baseline: string, record: TripRecord, related?: NoteLink[]): string {
  const current = readNote(text);
  if (!current || current.managed !== baseline || current.record.id !== record.id ||
      current.record.kind !== record.kind || current.record.trip !== record.trip) {
    throw new Error('记录已变化。请重新打开并合并更改');
  }
  let updated = text.replace(baseline, () => managed(record));
  if (related) {
    updated = updated.replace(/^<!-- travel-os:links:start -->\r?\n[\s\S]*?^<!-- travel-os:links:end -->$/m,
      () => noteLinks(related));
  }
  return updated.replace(/^---\r?\n[\s\S]*?\r?\n---(?=\r?\n)/, yaml => yaml.replace(
    /^# travel-os:properties:start\r?\n[\s\S]*?^# travel-os:properties:end$/m, () => properties(record)));
}

export function notePath(record: TripRecord, directory?: string): string {
  const folder = directory || ROOT + '/Trips/' + (record.trip || record.id);
  if (record.kind === 'trip') return folder + '/00-旅行总览.md';
  const prefix = record.kind === 'day' && validDate(record.fields.date || '') ? record.fields.date + '-' : '';
  return folder + '/' + labels[record.kind] + '/' + prefix + record.id + '.md';
}

export function today(date = new Date()): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai', year: 'numeric',
    month: '2-digit', day: '2-digit' }).format(date);
}

export function daysUntil(date: string, from = today()): number {
  return (Date.parse(date + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000;
}

export function dateOffset(date: string, days: number): string {
  const value = new Date(date + 'T00:00:00Z');
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export function weekday(date: string): string {
  const value = new Date(date + 'T00:00:00Z');
  return Number.isNaN(+value) ? '' : '星期' + '日一二三四五六'[value.getUTCDay()];
}

export function validDate(date: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date + 'T00:00:00Z')) && dateOffset(date, 0) === date;
}

type Totals = { planned: number; actual: number };
type CurrencyTotal = Totals & { categories: Record<string, Totals> };
export function currencyCode(code = 'CNY'): string {
  return /^[A-Z]{3}$/.test(code.trim().toUpperCase()) ? code.trim().toUpperCase() : 'CNY';
}
export function moneyFormat(value: number, currency: string): string {
  return new Intl.NumberFormat('zh-CN', { style: 'currency', currency: currencyCode(currency), currencyDisplay: 'code' }).format(value);
}
export function summarizeBudget(records: Record<string, string>[]): Record<string, CurrencyTotal> {
  const result: Record<string, CurrencyTotal> = Object.create(null);
  for (const item of records) {
    const code = currencyCode(item.currency || 'CNY');
    const category = item.category || '其他消费';
    const scale = 10 ** (new Intl.NumberFormat('zh-CN', { style: 'currency', currency: code })
      .resolvedOptions().maximumFractionDigits ?? 2);
    const total = result[code] ??= { planned: 0, actual: 0, categories: Object.create(null) };
    const subtotal = total.categories[category] ??= { planned: 0, actual: 0 };
    for (const key of ['planned', 'actual'] as const) {
      const raw = Number(item[key] || 0);
      if (!Number.isFinite(raw) || !Number.isSafeInteger(Math.round(raw * scale))) continue;
      const minor = Math.round(raw * scale);
      total[key] += minor;
      subtotal[key] += minor;
    }
  }
  for (const [code, total] of Object.entries(result)) {
    const scale = 10 ** (new Intl.NumberFormat('zh-CN', { style: 'currency', currency: code })
      .resolvedOptions().maximumFractionDigits ?? 2);
    for (const group of [total, ...Object.values(total.categories)]) {
      group.actual /= scale;
      group.planned /= scale;
    }
  }
  return result;
}

export function navigationLinks(origin: string, destination: string, mobile = false, fromCoord = '', toCoord = '', android = false,
  originRegion = '全国', destinationRegion = '全国') {
  if (!origin.trim() || !destination.trim()) return [];
  const coord = (value: string) => {
    const [lon, lat] = value.split(',').map(Number);
    return /^-?\d{1,3}(?:\.\d{1,6})?,-?\d{1,2}(?:\.\d{1,6})?$/.test(value) && Math.abs(lon) <= 180 && Math.abs(lat) <= 90;
  };
  const params = new URLSearchParams({ mode: 'car', policy: '0', callnative: mobile ? '1' : '0', src: 'travel-os' });
  const routeSupported = coord(fromCoord) && coord(toCoord);
  if (routeSupported) {
    params.set('from', fromCoord + ',' + origin.replaceAll(',', ' '));
    params.set('to', toCoord + ',' + destination.replaceAll(',', ' '));
  }
  const baidu = new URLSearchParams({ origin, destination, origin_region: originRegion || '全国',
    destination_region: destinationRegion || '全国', mode: 'driving', output: 'html', src: 'webapp.travel-os.travel-os' });
  const links = [
    routeSupported ? { label: '高德路线', url: 'https://uri.amap.com/navigation?' + params } :
      { label: '高德地图（搜终点）', url: 'https://uri.amap.com/search?' +
        new URLSearchParams({ keyword: destination, callnative: mobile ? '1' : '0', src: 'travel-os' }) },
    { label: '百度地图', url: 'https://api.map.baidu.com/direction?' + baidu }
  ];
  if (mobile) {
    links.push({ label: '百度地图 App', url: 'baidumap://map/direction?' + baidu });
    const scheme = android ? 'androidamap' : 'iosamap';
    if (coord(toCoord)) {
      const [lon, lat] = toCoord.split(',');
      const app = new URLSearchParams({ sourceApplication: 'Travel OS', lat, lon, poiname: destination, dev: '0', style: '0' });
      links.splice(1, 0, { label: '高德地图 App（到终点）', url: scheme + '://navi?' + app });
    } else if (android) {
      const app = new URLSearchParams({ sourceApplication: 'Travel OS', keyword: destination, style: '0' });
      links.splice(1, 0, { label: '高德地图 App（搜终点）', url: scheme + '://keywordNavi?' + app });
    }
  }
  return links;
}

export function relatedIds(record: TripRecord): string[] {
  return [record.trip, ...fields[record.kind]
    .filter(field => field.kind)
    .flatMap(field => (record.fields[field.key] || '').split(','))].filter(Boolean);
}
