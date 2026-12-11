import { button } from './editor.ts';
import { dateOffset, daysUntil, relatedIds, today, validDate, type TripRecord } from './model.ts';
import type { Entry, TravelStore } from './store.ts';

export function diagnose(store: TravelStore, trip: TripRecord): string[] {
  const rows = store.list().filter(x => x.record.trip === trip.id);
  const dates = rows.filter(x => x.record.kind === 'day').map(x => x.record.fields.date);
  const {start, end} = trip.fields;
  const count = daysUntil(end, start) + 1;
  const issues = new Set<string>();
  if (validDate(start) && validDate(end) && count > 0 && count <= 3660) {
    for (let i = 0; i < count; i++) {
      const date = dateOffset(start, i);
      if (!dates.includes(date)) issues.add('未找到行程 · ' + date);
    }
  } else issues.add('日期范围未检查，请核对起止日期');
  if (dates.length !== new Set(dates).size) issues.add('存在重复行程日期');
  const photos = new Set<string>();
  for (const record of [trip, ...rows.map(x => x.record)]) {
    for (const id of relatedIds(record)) if (!store.get(id)) issues.add('缺少关联记录 · ' + id);
    const f = record.fields;
    for (const path of [f.image, ...(f.gallery || '').split('\n').map(row => row.split('|')[0])]) {
      if (!path) continue;
      photos.add(path);
      if (!store.imageFile(path)) issues.add('未找到图片 · ' + path);
    }
  }
  const linked = new Set<string>();
  for (const entry of [store.get(trip.id), ...rows]) {
    if (!entry) continue;
    const cache = store.metadata.getFileCache(entry.file);
    for (const ref of [...(cache?.embeds || []), ...(cache?.links || [])]) {
      const path = ref.link.split('#')[0];
      if (!path || /^(?:[a-z]+:|\/\/)/i.test(path)) continue;
      linked.add(path);
      if (!store.metadata.getFirstLinkpathDest(path, entry.file.path)) issues.add('未找到链接或附件 · ' + path);
    }
  }
  if (store.issues.size) issues.add('库中有 ' + store.issues.size + ' 条异常记录，请查看「记录问题」');
  return ['本机已索引 ' + new Set(dates).size + ' 天 · ' + photos.size + ' 张引用图片 · ' + linked.size + ' 个笔记或附件链接',
    ...(issues.size ? [...issues] : ['本地检查未发现缺失']),
    '仅检查本机已索引的记录及引用，无法判断云端进度或未引用的文件。'];
}

export function decorateNote(root: HTMLElement, entry: Entry, store: TravelStore,
  open: (id: string, date?: string) => void): () => void {
  const {record, managed} = entry;
  const hidden: HTMLElement[] = [];
  const json = managed.split('<!-- travel-os:record -->').at(-1)?.trim().split(/\r?\n/).slice(1,-2).join('\n');
  for (const code of root.querySelectorAll('pre > code')) {
    const pre = code.parentElement;
    if (pre && json && code.textContent?.trim().replace(/\r\n/g,'\n') === json && !pre.classList.contains('tos-record-data')) {
      pre.classList.add('tos-record-data');
      hidden.push(pre);
    }
  }
  const heading = root.querySelector('h1');
  let panel: HTMLElement | undefined;
  if (record.kind === 'trip' && heading && !root.querySelector('.tos-inline') &&
      heading.textContent?.trim() === record.fields.name.trim()) {
    panel = root.createDiv({cls:'tos-inline'});
    heading.after(panel);
    const f = record.fields;
    const days = store.list().filter(x => x.record.trip === record.id && x.record.kind === 'day')
      .sort((a,b) => (a.record.fields.date || '').localeCompare(b.record.fields.date || ''));
    const now = today();
    panel.createEl('strong',{text:'Travel OS  ·  ' + days.length + ' 天'});
    panel.createDiv({text:[f.start,f.end].filter(Boolean).join(' — ')});
    if (f.routeSummary || f.destination) panel.createDiv({text:f.routeSummary || f.destination});
    const actions = panel.createDiv({cls:'tos-inline-actions'});
    button(actions,'打开旅行控制台',()=>open(record.id),true);
    if (days.some(x=>x.record.fields.date === now)) button(actions,'今日行程',()=>open(record.id,now));
    const dates = panel.createDiv({cls:'tos-inline-dates'});
    for (const day of days) {
      const date = day.record.fields.date;
      if (!validDate(date)) continue;
      const cell = button(dates,date.slice(5).replace('-','/') + ' ' + (day.record.fields.destination || day.record.fields.name),()=>open(record.id,date));
      cell.classList.add('tos-inline-date');
    }
  }
  return () => {
    panel?.remove();
    for (const pre of hidden) pre.classList.remove('tos-record-data');
  };
}
