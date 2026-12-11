import { ItemView, Modal, Platform, TFile, type WorkspaceLeaf } from 'obsidian';
import { booking, button, CopyDayModal, dayGroups, RecordEditor } from './editor.ts';
import { fields, labels, type Kind } from './fields.ts';
import { dayGuide, guidePath, placeQuery, routeStops } from './guide.ts';
import { dateOffset, daysUntil, moneyFormat, navigationLinks, today, validDate, weekday } from './model.ts';
import { assistantPanel, asyncButton, budgetPanel, card, facts, hotelStatus, link, openFile, queryPanel } from './panels.ts';
import type TravelOS from './main.ts';
import type { Entry } from './store.ts';

import { diagnose } from './reading.ts';
export { diagnose, decorateNote } from './reading.ts';

export const TRAVEL_VIEW = 'travel-os-dashboard';
type Tab = 'overview' | 'day' | 'library' | 'budget' | 'ai';
const tabs: Record<Tab, string> = { overview: '旅行总览', day: '每日行程', library: '旅行资料', budget: '预算', ai: 'AI 助手' };
const libs = ['hotel', 'spot', 'food', 'route'] as const;
type Library = typeof libs[number];
const routeStamp = (entry: Entry) => {
  const f = entry.record.fields;
  const km = f.distance || [f.distanceMin, f.distanceMax].filter(Boolean).join('—');
  const duration = f.duration || [f.minutesMin, f.minutesMax].filter(Boolean).join('—') + ' 分钟';
  return [km && km + ' 公里', duration.trim() !== '分钟' && duration,
    f.toll && '过路费 ' + f.toll, f.estimate || (km ? '规划参考' : '')]
    .filter(Boolean).join(' · ') || '里程和时间待填写';
};

export class TravelView extends ItemView {
  private tripId = '';
  private tab: Tab = 'overview';
  private date = '';
  private library: Library = 'hotel';
  private filter = '';
  private homeMode: 'current' | 'archive' | 'all' = 'all';
  private city = '';
  private favorites = false;
  private loaded = false;
  private focus?: Modal;
  private get surface(): HTMLElement { return this.focus?.contentEl || this.contentEl; }

  openTrip(id: string, date?: string): void {
    const trip = this.plugin.store.get(id);
    if (trip?.record.kind === 'trip') this.enter(trip, date);
  }

  private expand(): void {
    const modal = new Modal(this.app);
    this.focus = modal;
    modal.modalEl.addClass('tos-focus');
    modal.contentEl.addClass('travel-os');
    modal.onClose = () => { this.focus = undefined; this.draw(); };
    modal.open();
    this.draw();
  }

  private diagnostics(trip: Entry): void {
    const modal = new Modal(this.app);
    modal.setTitle('同步诊断');
    const body = modal.contentEl.createDiv();
    const render = () => {
      body.empty();
      const current = this.plugin.store.get(trip.record.id);
      if (!current) { body.createEl('p', {text:'未找到旅行总览'}); return; }
      for (const text of diagnose(this.plugin.store, current.record)) body.createEl('p', {text});
    };
    render();
    asyncButton(modal.contentEl, '重新读取并检查', async () => {
      await this.plugin.store.run(() => this.plugin.store.refresh(true));
      render();
      this.plugin.redraw();
    });
    modal.open();
  }

  constructor(leaf: WorkspaceLeaf, private readonly plugin: TravelOS) { super(leaf); }
  getViewType(): string { return TRAVEL_VIEW; }
  getDisplayText(): string { return 'Travel OS'; }
  getIcon(): string { return 'compass'; }
  async onOpen(): Promise<void> {
    this.contentEl.addClass('travel-os');
    this.contentEl.createEl('p', { text: '正在读取 Vault…' });
    await this.plugin.ready;
    this.loaded = true;
    this.draw();
  }
  async onClose(): Promise<void> { this.loaded = false; this.focus?.close(); }

  draw(): void {
    if (!this.loaded) return;
    const scroll = this.surface.scrollTop;
    this.surface.empty();
    const wrap = this.surface.createDiv({ cls: 'tos-wrap' });
    const bar = wrap.createDiv({ cls: 'tos-top' });
    button(bar, 'Travel OS', () => { this.tripId = ''; this.go(); }).addClass('tos-brand');
    const tools = bar.createDiv({ cls: 'tos-actions' });
    button(tools, this.focus ? '退出全屏' : '全屏', () => this.focus ? this.focus.close() : this.expand());
    button(tools, '备份', () => this.plugin.backup());
    if (this.plugin.store.issues.size) {
      button(tools, '记录问题 ' + this.plugin.store.issues.size, () => this.conflicts());
    }
    const trip = this.plugin.store.get(this.tripId);
    if (trip?.record.kind === 'trip') this.trip(wrap, trip);
    else this.home(wrap);
    this.surface.scrollTop = scroll;
  }

  private go(): void { this.surface.scrollTop = 0; this.draw(); }
  private enter(trip: Entry, displayDate?: string): void {
    const now = today();
    const inTrip = now >= trip.record.fields.start && now <= trip.record.fields.end;
    this.tripId = trip.record.id;
    this.city = '';
    this.favorites = false;
    this.tab = displayDate || inTrip ? 'day' : 'overview';
    this.date = displayDate || (inTrip ? now : trip.record.fields.start || now);
    const previous = this.recent().filter(id => id !== trip.record.id).slice(0, 4);
    this.app.saveLocalStorage('travel-os/recent', [trip.record.id, ...previous]);
    this.go();
  }

  private recent(): string[] {
    const data: unknown = this.app.loadLocalStorage('travel-os/recent');
    return Array.isArray(data) ? data.filter((id): id is string => typeof id === 'string') : [];
  }

  private conflicts(): void {
    const modal = new Modal(this.app);
    modal.setTitle('待处理的旅行记录');
    modal.contentEl.createEl('p', { text: '保留同步副本。合并后，移出副本的 Travel OS 管理区或将备份副本移出 Vault，再刷新。' });
    const list = modal.contentEl.createEl('ul');
    for (const [path, reason] of this.plugin.store.issues) {
      const row = list.createEl('li', { text: reason + ' · ' });
      button(row, path, () => {
        const file = this.app.vault.getAbstractFileByPath(path);
        if (file instanceof TFile) void this.app.workspace.getLeaf('tab').openFile(file);
        modal.close();
      });
    }
    modal.open();
  }

  private photo(parent: HTMLElement, path: string | undefined, label: string): boolean {
    const image = this.plugin.store.imageFile(path);
    if (!image) return false;
    parent.createEl('img', { attr: { src: this.app.vault.getResourcePath(image), alt: label, loading: 'lazy' } });
    return true;
  }

  private home(parent: HTMLElement): void {
    const all = this.plugin.store.list();
    const trips = all.filter(item => item.record.kind === 'trip').sort((a, b) =>
      (b.record.fields.start || '').localeCompare(a.record.fields.start || ''));
    const dateToday = today();
    const active = trips.filter(({ record: { fields: f } }) => f.state !== '已归档' && dateToday >= f.start && dateToday <= f.end);
    const hero = parent.createEl('header', { cls: 'tos-hero' });
    const info = hero.createDiv({ cls: 'tos-hero-text' });
    info.createEl('h1', { text: '我的旅行' });
    info.createEl('p', { text: weekday(dateToday) + ' · ' + dateToday });
    const controls = info.createDiv({ cls: 'tos-actions' });
    button(controls, '新建旅行', () => new RecordEditor(this.plugin, 'trip', '', undefined, { currency: 'CNY', state: '规划中' }).open(), true);
    const todayTrip = active.find(trip => all.some(item => item.record.trip === trip.record.id && item.record.fields.date === dateToday));
    if (todayTrip) button(controls, '查看今日行程', () => this.enter(todayTrip, dateToday));
    const filter = parent.createDiv({ cls: 'tos-toolbar' });
    for (const [mode, label] of [['all', '全部旅行'], ['current', '当前旅行'], ['archive', '旅行档案']] as const) {
      const tab = button(filter, label, () => { this.homeMode = mode; this.go(); });
      tab.setAttribute('aria-pressed', String(this.homeMode === mode));
    }
    const search = filter.createEl('input', { type: 'search', placeholder: '搜索旅行、景点、美食或日期', attr: { 'aria-label': '搜索旅行攻略' } });
    search.value = this.filter;
    const grid = parent.createDiv({ cls: 'tos-card-grid' });
    const matchList = parent.createDiv();
    const render = () => {
      const keyword = this.filter.toLocaleLowerCase().trim();
      grid.empty();
      matchList.empty();
      const visible = trips.filter(item => {
        if (this.homeMode === 'current' && !active.includes(item)) return false;
        if (this.homeMode === 'archive' && item.record.fields.state !== '已归档' &&
          (!item.record.fields.end || item.record.fields.end >= dateToday)) return false;
        return !keyword || [item, ...all.filter(row => row.record.trip === item.record.id)]
          .some(row => Object.values(row.record.fields).some(value => value.toLowerCase().includes(keyword)));
      });
      if (!visible.length) grid.createEl('p', { cls: 'tos-muted', text: '没有匹配的旅行' });
      for (const trip of visible) this.tripCard(grid, trip);
      if (keyword) {
        const hits = all.filter(row => row.record.kind !== 'trip' && visible.some(item => item.record.id === row.record.trip) &&
          [row.record.fields.name, row.record.fields.date, row.record.fields.city, row.record.fields.destination]
            .some(value => value?.toLowerCase().includes(keyword))).slice(0, 30);
        if (hits.length) {
          const result = card(matchList, '攻略记录');
          for (const hit of hits) {
            button(result, [labels[hit.record.kind], hit.record.fields.date, hit.record.fields.name].filter(Boolean).join(' · '), () => {
              const trip = this.plugin.store.get(hit.record.trip);
              if (trip && hit.record.kind === 'day') this.enter(trip, hit.record.fields.date);
              else this.showRecord(hit);
            });
          }
        }
      }
    };
    search.oninput = () => { this.filter = search.value; render(); };
    render();
    const lower = parent.createDiv({ cls: 'tos-grid' });
    const recent = this.recent().flatMap(id => trips.find(item => item.record.id === id) || []);
    const history = card(lower, '最近访问');
    if (!recent.length) history.createEl('p', { cls: 'tos-muted', text: '还没有访问记录' });
    for (const trip of recent) button(history, trip.record.fields.name, () => this.enter(trip));
    const calendar = card(lower, '旅行日历');
    const input = calendar.createEl('input', { type: 'date', value: dateToday, attr: { 'aria-label': '查看日期所属旅行' } });
    const results = calendar.createDiv({ cls: 'tos-actions' });
    const lookup = () => {
      results.empty();
      const value = input.value;
      const matching = trips.filter(trip => trip.record.fields.start <= value && trip.record.fields.end >= value);
      if (!matching.length) results.createEl('p', { cls: 'tos-muted', text: '这天暂无旅行' });
      for (const trip of matching) button(results, trip.record.fields.name, () => this.enter(trip, value));
    };
    input.onchange = lookup;
    lookup();
    budgetPanel(parent, this.plugin, undefined, all.filter(item => item.record.kind === 'expense'), false);
  }

  private tripCard(parent: HTMLElement, item: Entry): void {
    const f = item.record.fields;
    const tile = parent.createEl('button', { cls: 'tos-trip-card', type: 'button' });
    const image = tile.createDiv({ cls: 'tos-trip-image' });
    this.photo(image, f.image, f.destination || f.name);
    const body = tile.createDiv({ cls: 'tos-trip-description' });
    body.createEl('strong', { text: f.name });
    body.createSpan({ text: f.destination || '待填写目的地' });
    body.createSpan({ text: [f.start, f.end].filter(Boolean).join(' — ') });
    tile.onclick = () => this.enter(item);
  }

  private trip(parent: HTMLElement, trip: Entry): void {
    const f = trip.record.fields;
    const days = this.plugin.store.list().filter(item => item.record.kind === 'day' && item.record.trip === trip.record.id)
      .sort((a, b) => (a.record.fields.date || '').localeCompare(b.record.fields.date || ''));
    const expenses = this.plugin.store.list().filter(item => item.record.kind === 'expense' && item.record.trip === trip.record.id);
    const hero = parent.createEl('header', { cls: 'tos-hero' });
    if (f.image) this.photo(hero, f.image, f.destination || f.name);
    const heading = hero.createDiv({ cls: 'tos-hero-text' });
    heading.createEl('h1', { text: f.name });
    const now = today();
    const distance = daysUntil(f.start, now);
    const status = distance > 0 ? '距出发 ' + distance + ' 天' : now <= f.end ? '旅途中 · 第 ' + (1 - distance) + ' 天' : '旅行已结束';
    heading.createEl('p', { text: [f.start + ' — ' + f.end, status, f.style].filter(Boolean).join(' · ') });
    const actions = heading.createDiv({ cls: 'tos-actions' });
    const guide = guidePath(trip.file.parent?.path || '', f.guide);
    const guideNote = guide && this.app.vault.getAbstractFileByPath(guide);
    if (guideNote instanceof TFile) {
      asyncButton(actions, '详细攻略', () => this.app.workspace.getLeaf('tab').openFile(guideNote), true);
    }
    if (days.some(day => day.record.fields.date === now)) button(actions, '今日行程', () => this.showDate(now));
    button(actions, '同步诊断', () => this.diagnostics(trip));
    button(actions, '编辑旅行', () => new RecordEditor(this.plugin, 'trip', '', trip).open());
    asyncButton(actions, '导出攻略', async () => {
      const file = await this.plugin.store.exportTrip(trip);
      await this.app.workspace.getLeaf('tab').openFile(file);
    });
    const navigation = parent.createEl('nav', { cls: 'tos-toolbar', attr: { 'aria-label': '旅行分区' } });
    for (const [tab, label] of Object.entries(tabs) as [Tab, string][]) {
      const control = button(navigation, label, () => { this.tab = tab; this.go(); });
      control.setAttribute('aria-pressed', String(tab === this.tab));
    }
    if (this.tab === 'budget') budgetPanel(parent, this.plugin, trip, expenses, true);
    if (this.tab === 'library') this.libraryPanel(parent, trip);
    if (this.tab === 'ai') assistantPanel(parent, this.plugin, trip, days);
    if (this.tab === 'day' || this.tab === 'overview') {
      const split = parent.createDiv({cls:'tos-split'});
      const aside = split.createDiv({cls:'tos-aside'});
      this.calendar(aside, trip, days);
      const detail = split.createDiv({cls:'tos-detail'});
      if (this.tab === 'overview') this.overview(detail, trip, days, expenses);
      else this.daily(detail, trip, days, expenses);
    }
    const dock = parent.createEl('nav', {cls:'tos-dock', attr:{'aria-label':'旅行快捷导航'}});
    const quick = (name: string, tab: Tab, library?: Library) => {
      const item = button(dock, name, () => {
        this.tab = tab;
        if (library) { this.library = library; this.city = ''; this.favorites = false; }
        this.go();
      });
      item.setAttribute('aria-pressed', String(this.tab === tab && (!library || library === this.library)));
    };
    button(dock, '首页', () => { this.tripId = ''; this.go(); });
    quick('行程','day');
    quick('住宿','library','hotel');
    quick('美食','library','food');
    quick('预算','budget');
  }

  private calendar(parent: HTMLElement, trip: Entry, days: Entry[]): void {
    const panel = card(parent, '行程日历');
    const start = trip.record.fields.start;
    const limit = daysUntil(trip.record.fields.end, start) + 1;
    const dates = validDate(start || '') && limit > 0 && limit <= 60
      ? Array.from({ length: limit }, (_, index) => dateOffset(start, index))
      : [...new Set(days.map(item => item.record.fields.date).filter(validDate))];
    const nav = panel.createDiv({ cls: 'tos-calendar', attr: { 'aria-label': '选择日期' } });
    for (const date of dates) {
      const day = days.find(item => item.record.fields.date === date);
      const cell = button(nav, date.slice(5).replace('-', '/') + ' ' + weekday(date).slice(-1), () => this.showDate(date));
      const label = day?.record.fields.destination || day?.record.fields.name;
      if (label) cell.createSpan({cls:'tos-stop', text:label});
      cell.setAttribute('aria-pressed', String(this.date === date && this.tab === 'day'));
      cell.setAttribute('title', day?.record.fields.name || '暂无行程');
    }
    const picker = panel.createEl('input', { type: 'date', value: this.date, attr: { 'aria-label': '跳转至任意日期' } });
    picker.onchange = () => { if (validDate(picker.value)) this.showDate(picker.value); };
  }

  private showDate(date: string): void { this.date = date; this.tab = 'day'; this.go(); }

  private overview(parent: HTMLElement, trip: Entry, days: Entry[], expenses: Entry[]): void {
    const f = trip.record.fields;
    const grid = parent.createDiv({ cls: 'tos-grid' });
    const route = card(grid, '全程路线示意');
    const schematic = route.createEl('ol', { cls: 'tos-route-chain', attr: { 'aria-label': '按顺序排列的旅行站点' } });
    const places = (f.routeSummary || days.map(item => item.record.fields.destination).filter(Boolean).join(' → ')).split(/\s*→\s*/).filter(Boolean);
    for (const stop of places) schematic.createEl('li', { text: stop });
    route.createEl('small', { cls: 'tos-muted', text: '离线示意。各日路线中可打开高德或百度导航。' });
    const prep = card(grid, '出发前准备与安全');
    for (const [title, value] of [['待确认事项', f.preparation], ['安全与应急', f.safety]]) {
      if (value) {
        prep.createEl('h4', { text: title });
        const list = prep.createEl('ul');
        for (const row of value.split('\n').filter(Boolean)) list.createEl('li', { text: row });
      }
    }
    const notes = prep.createDiv({ cls: 'tos-actions' });
    button(notes, '打开旅行笔记', () => openFile(this.app, trip));
    const directory = trip.file.parent?.path || '';
    for (const [path, title] of [['01-路线地图.md', '路线笔记'], ['03-出发前准备.md', '准备清单'],
      ['04-安全与应急.md', '应急笔记'], ['图片/图片来源和许可.md', '照片许可']]) {
      const file = this.app.vault.getAbstractFileByPath(directory + '/' + path);
      if (file instanceof TFile) asyncButton(notes, title, () => this.app.workspace.getLeaf('tab').openFile(file));
    }
    const gallery = (f.gallery || '').split('\n').map(row => row.split('|')).filter(([path, label]) => path && label);
    if (gallery.length) {
      const panel = card(parent, '目的地照片');
      const layout = panel.createDiv({ cls: 'tos-gallery' });
      for (const [path, label] of gallery) {
        const frame = layout.createEl('figure');
        if (this.photo(frame, path, label)) frame.createEl('figcaption', { text: label });
        else frame.remove();
      }
    }
    const list = card(parent, '逐日概览');
    for (const day of days) {
      const d = day.record.fields;
      const driver = this.plugin.store.get(d.route);
      const hotel = this.plugin.store.get(d.hotel);
      const row = list.createDiv({ cls: 'tos-itinerary-row' });
      const actions = row.createDiv({cls:'tos-actions'});
      button(actions, [d.date.slice(5), d.name].join(' · '), () => this.showDate(d.date));
      button(actions,'编辑行程',()=>new RecordEditor(this.plugin,'day',trip.record.id,day,{}, {
        onSaved: next => { if (next && next !== d.date) this.showDate(next); }
      }).open());
      const details = row.createDiv({ cls: 'tos-itinerary-details' });
      details.createEl('p', { text: driver ? routeStamp(driver) : d.transport || '交通待填写' });
      if (hotel) {
        const status = booking(this.app, hotel.record.id).status;
        details.createEl('small', { text: (status || '住宿候选') + ' · ' + hotel.record.fields.name });
      }
    }
    budgetPanel(parent, this.plugin, trip, expenses, false);
  }

  private daily(parent: HTMLElement, trip: Entry, days: Entry[], expenses: Entry[]): void {
    const date = validDate(this.date) ? this.date : today();
    const current = days.find(entry => entry.record.fields.date === date);
    const top = card(parent, date + ' · ' + weekday(date));
    const actions = top.createDiv({ cls: 'tos-actions' });
    button(actions, '前一天', () => this.showDate(dateOffset(date, -1)));
    button(actions, '后一天', () => this.showDate(dateOffset(date, 1)));
    if (!current) {
      top.createEl('p', { text: '这天暂无行程。' });
      button(top, '新增当日行程', () => new RecordEditor(this.plugin, 'day', trip.record.id, undefined, {
        date, currency: trip.record.fields.currency || 'CNY'
      }).open(), true);
      return;
    }
    const f = current.record.fields;
    top.createEl('h2', { text: f.name });
    const edit = (group?: keyof typeof dayGroups) => new RecordEditor(this.plugin, 'day', trip.record.id, current, {}, {
      group, onSaved: next => { if (next && next !== date) this.showDate(next); }
    }).open();
    button(actions, '编辑行程', () => edit(), true);
    const quick = top.createDiv({cls:'tos-actions tos-fast'});
    for (const key of ['时间与安排','用餐与备注','天气与路况','当日预算'] as const) button(quick,key,()=>edit(key));
    button(actions, '复制行程', () => new CopyDayModal(this.plugin, current, value => this.showDate(value)).open());
    button(actions, '打开笔记', () => openFile(this.app, current));
    facts(top, [['出发地', f.origin], ['目的地', f.destination], ['交通', f.transport], ['建议出发', f.departure],
      ['当日预算', f.planned ? moneyFormat(+f.planned, f.currency) : '待设置']]);
    this.dailyPlan(top, current);
    const grid = parent.createDiv({ cls: 'tos-grid' });
    const drive = card(grid, '驾驶路线');
    button(drive, '调整路线', () => edit('调整路线'));
    const route = this.plugin.store.get(f.route);
    if (route) this.recordSummary(drive, route, f.origin);
    else drive.createEl('p', { text: f.route ? '关联路线已移除' : '这天没有关联驾驶路线' });
    const stay = card(grid, '当日住宿');
    button(stay, '更换住宿', () => edit('更换住宿'));
    const hotel = this.plugin.store.get(f.hotel);
    if (hotel) this.recordSummary(stay, hotel, f.destination);
    else stay.createEl('p', { text: f.hotel ? '关联住宿已移除' : '这天暂无住宿安排' });
    const linked = (value?: string) => (value || '').split(',').filter(Boolean);
    for (const [name, ids] of [['景点与游览顺序', linked(f.spots)], ['当地美食', linked(f.foods)]] as const) {
      const panel = card(grid, name);
      const key = name === '当地美食' ? '安排美食' : '安排景点';
      button(panel,key,()=>edit(key));
      if (!ids.length) panel.createEl('p', { text: '暂未安排' });
      const list = panel.createEl('ol', { cls: 'tos-clean' });
      for (const id of ids) {
        const record = this.plugin.store.get(id);
        const line = list.createEl('li');
        if (record) this.recordSummary(line, record, f.destination);
        else line.createEl('span', { text: '关联项目已移除' });
      }
    }
    queryPanel(grid, this.plugin, current, linked(f.spots).flatMap(id => this.plugin.store.get(id)?.record.fields.name || []),
      route ? [route.record.fields.origin, route.record.fields.destination].filter(Boolean) : []);
    const spending = card(grid, '当日消费');
    const dayExpenses = expenses.filter(item => item.record.fields.date === date);
    for (const item of dayExpenses) {
      const row = spending.createDiv({cls:'tos-actions'});
      const f = item.record.fields;
      button(row, [f.name,f.actual && moneyFormat(+f.actual,f.currency)].filter(Boolean).join(' · '), () => this.showRecord(item));
      button(row,'编辑消费',()=>new RecordEditor(this.plugin,'expense',trip.record.id,item).open());
    }
    if (!dayExpenses.length) spending.createEl('p', { text: '尚未记录实际消费' });
    button(spending, '记一笔', () => new RecordEditor(this.plugin, 'expense', trip.record.id, undefined, {
      date, currency: trip.record.fields.currency || 'CNY'
    }, {quickExpense:true}).open(), true);
  }

  private dailyPlan(parent: HTMLElement, item: Entry): void {
    const fields = item.record.fields;
    const layout = parent.createDiv({ cls: 'tos-day-plan' });
    const render = (note: string) => {
      const plan = dayGuide(fields, note);
      layout.empty();
      for (const [label, value, css] of [
        ['主要安排', plan.plan, ''], ['备选方案', plan.alternative, 'tos-alternative'],
        ['用餐计划', plan.meals, ''], ['待核查与提醒', plan.checks, 'tos-checks'],
        ['特别提醒', fields.checks && fields.warning !== fields.checks ? fields.warning : '', 'tos-checks'],
        ['个人备注', plan.notes, '']
      ]) {
        if (!value) continue;
        const section = layout.createEl('section', { cls: 'tos-plan-card ' + css });
        section.createEl('h4', { text: label });
        section.createEl('p', { text: value, cls: 'tos-preline' });
      }
    };
    render('');
    if (!fields.meals) void this.app.vault.cachedRead(item.file).then(render).catch(() => undefined);
  }

  private libraryPanel(parent: HTMLElement, trip: Entry): void {
    const bar = parent.createDiv({ cls: 'tos-toolbar' });
    for (const kind of libs) {
      const control = button(bar, labels[kind], () => { this.library = kind; this.city = ''; this.favorites = false; this.go(); });
      control.setAttribute('aria-pressed', String(this.library === kind));
    }
    const reusable = this.library === 'spot' || this.library === 'food';
    const entries = this.plugin.store.list().filter(item => item.record.kind === this.library &&
      (item.record.trip === trip.record.id || reusable));
    const city = bar.createEl('select', { attr: { 'aria-label': '按城市筛选' } });
    city.createEl('option', { text: '全部城市', value: '' });
    for (const name of [...new Set(entries.map(item => item.record.fields.city).filter(Boolean))].sort()) {
      city.createEl('option', { text: name, value: name });
    }
    city.value = this.city;
    city.onchange = () => { this.city = city.value; this.go(); };
    if (this.library === 'hotel' || this.library === 'food') {
      const stars = button(bar, '仅收藏', () => { this.favorites = !this.favorites; this.go(); });
      stars.setAttribute('aria-pressed', String(this.favorites));
    }
    button(bar, '新增' + labels[this.library], () =>
      new RecordEditor(this.plugin, this.library, trip.record.id, undefined, { city: this.city, currency: trip.record.fields.currency || 'CNY' }).open(), true);
    const grid = parent.createDiv({ cls: 'tos-card-grid' });
    const filtered = entries.filter(item => (!this.city || this.city === item.record.fields.city) &&
      (!this.favorites || item.record.fields.favorite === 'true'));
    if (!filtered.length) grid.createEl('p', { text: '暂无匹配资料' });
    for (const item of filtered) {
      const panel = card(grid, item.record.fields.name);
      this.photo(panel, item.record.fields.image, item.record.fields.name);
      this.recordSummary(panel, item, trip.record.fields.destination, false);
    }
  }

  private recordSummary(parent: HTMLElement, item: Entry, origin?: string, heading = true): void {
    const { kind, fields: f } = item.record;
    if (heading) parent.createEl('h4', { text: f.name });
    if (kind === 'route') {
      parent.createEl('p', { text: routeStamp(item) });
      if (f.scope) parent.createEl('p', { cls: 'tos-muted', text: f.scope });
      if (f.risk) parent.createEl('p', { cls: 'tos-alert', text: f.risk });
    }
    if (kind === 'hotel') {
      facts(parent, [['状态', hotelStatus(this.app, item)], ['地址 / 区域', f.address || f.area],
        ['电话', f.phone], ['停车', f.parking], ['入住 / 退房', [f.checkin, f.checkout].filter(Boolean).join(' — ')]]);
    }
    if (kind === 'spot') parent.createEl('p', { text: [f.status || '待核实', f.hours, f.checked && '核查 ' + f.checked].filter(Boolean).join(' · ') });
    if (kind === 'food' && (f.restaurant || f.features)) parent.createEl('p', { text: [f.restaurant, f.features].filter(Boolean).join(' · ') });
    const actions = parent.createDiv({ cls: 'tos-actions' });
    button(actions, '详情', () => this.showRecord(item, origin));
    button(actions, '编辑' + labels[kind], () => new RecordEditor(this.plugin,kind,item.record.trip,item).open());
    if (kind === 'route') this.routeMapLinks(parent, f);
    if (kind === 'hotel') this.placeLinks(actions, kind, f);
  }

  private routeMapLinks(parent: HTMLElement, route: Record<string, string>): void {
    const stops = routeStops(route);
    if (stops.length === 1 && route.origin && route.origin !== stops[0]) {
      const sameDestination = route.destination === stops[0];
      this.mapLinks(parent.createDiv({ cls: 'tos-actions' }), route.origin, stops[0], route.fromCoord,
        sameDestination ? route.toCoord : '', route.originRegion, sameDestination ? route.destinationRegion : '');
      return;
    }
    if (!stops.length) return;
    const list = parent.createEl('ol', { cls: 'tos-map-stops', attr: { 'aria-label': '按顺序导航到停靠点' } });
    stops.forEach((stop, index) => {
      const row = list.createEl('li');
      row.createEl('strong', { text: stop });
      const bar = row.createDiv({ cls: 'tos-actions' });
      const origin = stops[index - 1] || route.origin;
      if (origin && origin !== stop) {
        this.mapLinks(bar, origin, stop, '', '', index === 0 ? route.originRegion : '',
          stop === route.destination ? route.destinationRegion : '');
      }
      else this.placeLinks(bar, 'route', { name: stop });
    });
  }

  private placeLinks(parent: HTMLElement, kind: Kind, fields: Record<string, string>): string {
    const term = placeQuery(kind, fields);
    if (!term) return '';
    const params = new URLSearchParams({ keyword: term, city: fields.city || '', src: 'travel-os', callnative: Platform.isMobile ? '1' : '0' });
    link(parent, '高德搜索', 'https://uri.amap.com/search?' + params);
    link(parent, '百度搜索', 'https://api.map.baidu.com/place/search?' +
      new URLSearchParams({ query: term, region: fields.city || '全国', output: 'html', src: 'webapp.travel-os.travel-os' }));
    return term;
  }

  private mapLinks(parent: HTMLElement, origin: string, destination: string, fromCoord?: string, toCoord?: string,
    originRegion?: string, destinationRegion?: string): void {
    for (const { label, url } of navigationLinks(origin || '', destination || '', Platform.isMobile, fromCoord, toCoord,
      Platform.isAndroidApp, originRegion, destinationRegion)) {
      link(parent, label, url);
    }
  }

  private showRecord(item: Entry, origin?: string): void {
    const { kind, fields: f } = item.record;
    const modal = new Modal(this.app);
    modal.modalEl.addClass('travel-os-modal');
    modal.setTitle(f.name);
    this.photo(modal.contentEl, f.image, f.name);
    facts(modal.contentEl, fields[kind].filter(field => field.type !== 'image' && !field.kind)
      .map(field => [field.label, field.type === 'check' ? (f[field.key] ? '是' : '否') : f[field.key]]));
    if (kind === 'hotel') {
      const information = booking(this.app, item.record.id);
      facts(modal.contentEl, [['订单状态（本机）', information.status || '待确认']]);
    }
    const bar = modal.contentEl.createDiv({ cls: 'tos-actions' });
    if (kind === 'hotel' || kind === 'food' || kind === 'spot') {
      const term = this.placeLinks(bar, kind, f);
      if (term && origin && origin !== term) this.mapLinks(bar, origin, term);
    }
    if (kind === 'route') this.routeMapLinks(modal.contentEl, f);
    button(bar, '打开笔记', () => { modal.close(); openFile(this.app, item); });
    button(bar, '编辑', () => { modal.close(); new RecordEditor(this.plugin, kind, item.record.trip, item).open(); }, true);
  }
}
