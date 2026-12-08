import { Notice, type App } from 'obsidian';
import { aiTasks, type Query, type QueryKind, type Report } from './services.ts';
import { booking, button, errorText, RecordEditor } from './editor.ts';
import { moneyFormat, currencyCode, summarizeBudget, ROOT } from './model.ts';
import type TravelOS from './main.ts';
import type { Entry } from './store.ts';

export function card(parent: HTMLElement, title: string): HTMLElement {
  const panel = parent.createEl('section', { cls: 'tos-panel' });
  panel.createEl('h3', { text: title });
  return panel;
}

export function facts(parent: HTMLElement, rows: [string, string][]): void {
  const list = parent.createEl('dl', { cls: 'tos-facts' });
  for (const [key, value] of rows) {
    list.createEl('dt', { text: key });
    list.createEl('dd', { text: value || '待填写' });
  }
}

export function link(parent: HTMLElement, title: string, href: string): void {
  parent.createEl('a', { text: title, href, cls: 'tos-link',
    attr: { target: '_blank', rel: 'noopener noreferrer' } });
}

export function openFile(app: App, item: Entry): void {
  void app.workspace.getLeaf('tab').openFile(item.file).catch(reason => new Notice(errorText(reason)));
}

export function asyncButton(parent: HTMLElement, title: string, work: () => Promise<void>, primary = false): HTMLButtonElement {
  const control = button(parent, title, () => {
    control.disabled = true;
    void work().catch(reason => new Notice(errorText(reason))).finally(() => { control.disabled = false; });
  }, primary);
  return control;
}

export function hotelStatus(app: App, item: Entry): string {
  return booking(app, item.record.id).status || '待确认';
}

export function budgetPanel(parent: HTMLElement, plugin: TravelOS, trip: Entry | undefined, items: Entry[], showEntries: boolean): void {
  const panel = card(parent, '预算与实际支出');
  const data = items.map(({ record }) => record.fields);
  const totals = summarizeBudget(data);
  if (trip) {
    const f = trip.record.fields;
    const currency = f.currency || 'CNY';
    const minimum = f.totalMin ? moneyFormat(+f.totalMin, currency) : '';
    const maximum = f.total ? moneyFormat(+f.total, currency) : '';
    const recorded = data.some(item => currencyCode(item.currency || 'CNY') === currencyCode(currency) && item.actual !== undefined);
    const spent = totals[currencyCode(currency)]?.actual ?? 0;
    facts(panel, [
      ['总预算', [minimum, maximum].filter(Boolean).join(' — ')],
      ['同币种实际支出', recorded ? moneyFormat(spent, currency) : '尚未记录'],
      ['预算余额（按上限）', maximum && recorded ? moneyFormat(+f.total - spent, currency) : '待计算']
    ]);
  }
  if (!Object.keys(totals).length) panel.createEl('p', { cls: 'tos-muted', text: '暂无分类预算或消费记录' });
  for (const [currency, total] of Object.entries(totals)) {
    const itemsInCurrency = data.filter(row => currencyCode(row.currency || 'CNY') === currency);
    const minimum = summarizeBudget(itemsInCurrency.filter(row => row.plannedMin !== undefined)
      .map(row => ({ ...row, planned: row.plannedMin })))[currency]?.planned;
    const actual = itemsInCurrency.some(row => row.actual !== undefined);
    panel.createEl('h4', { text: currency + ' · 分类预算 ' +
      (minimum === undefined ? moneyFormat(total.planned, currency) : moneyFormat(minimum, currency) + ' — ' + moneyFormat(total.planned, currency)) +
      ' · 实际 ' + (actual ? moneyFormat(total.actual, currency) : '待录入') });
    const scale = Math.max(1, ...Object.values(total.categories).flatMap(row => [row.planned, row.actual]));
    const chart = panel.createDiv({ cls: 'tos-chart' });
    for (const [name, row] of Object.entries(total.categories)) {
      const group = chart.createDiv({ cls: 'tos-bars' });
      group.createEl('strong', { text: name });
      for (const [label, value] of [['预算上限', row.planned], ['实际', row.actual]] as const) {
        const line = group.createDiv({ cls: 'tos-bar' });
        line.createSpan({ text: label });
        line.createEl('progress', { attr: { value: String(value), max: String(scale), 'aria-label': name + label } });
        const hasActual = itemsInCurrency.some(item => (item.category || '其他消费') === name && item.actual !== undefined);
        line.createSpan({ text: label === '实际' && !hasActual ? '待录入' : moneyFormat(value, currency) });
      }
    }
  }
  if (trip && showEntries) {
    button(panel.createDiv({ cls: 'tos-actions' }), '记录消费 / 分类预算',
      () => new RecordEditor(plugin, 'expense', trip.record.id, undefined, { currency: trip.record.fields.currency || 'CNY' }).open(), true);
    const list = panel.createEl('ul', { cls: 'tos-clean' });
    for (const item of items) {
      const f = item.record.fields;
      const row = list.createEl('li');
      row.createSpan({ text: [f.name, f.date, f.planned && '计划上限 ' + moneyFormat(+f.planned, f.currency),
        f.actual && '实付 ' + moneyFormat(+f.actual, f.currency)].filter(Boolean).join(' · ') });
      button(row, '编辑', () => new RecordEditor(plugin, 'expense', trip.record.id, item).open());
    }
  }
}

const queryNames: Record<QueryKind, string> = { weather: '天气', attractions: '景区开放', roads: '道路风险' };
function reportContent(panel: HTMLElement, report: Report, fresh: boolean): void {
  panel.empty();
  panel.createEl('p', { text: fresh ? '本次查询 · ' + report.summary : '上次成功查询 · ' + report.summary });
  panel.createEl('small', { text: [
    '来源 ' + report.source,
    '查询于 ' + new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(report.retrievedAt)),
    report.observedAt && '来源时间 ' + report.observedAt
  ].filter(Boolean).join(' · ') });
  for (const warning of report.warnings) panel.createEl('p', { cls: 'tos-alert', text: warning });
  for (const entry of report.entries) panel.createEl('p', { cls: /关闭|暂停|封闭|管制|高风险/.test(entry.status) ? 'tos-alert' : '',
    text: [entry.name, entry.status, entry.details].filter(Boolean).join(' · ') });
}

export function queryPanel(parent: HTMLElement, plugin: TravelOS, day: Entry, attractions: string[], route: string[]): void {
  const panel = card(parent, '天气、开放与道路');
  const f = day.record.fields;
  facts(panel, [['本地天气', f.weather || '待查询'], ['本地路况', f.road || '待查询'],
    ['本地记录来源与日期', [f.source, f.checked].filter(Boolean).join(' · ')]]);
  for (const kind of Object.keys(queryNames) as QueryKind[]) {
    const area = panel.createDiv({ cls: 'tos-query' });
    area.createEl('strong', { text: queryNames[kind] });
    const display = area.createDiv({ cls: 'tos-report', attr: { 'aria-live': 'polite' } });
    const query: Query = { kind, date: f.date, destination: f.destination || '', subjects: kind === 'attractions' ? attractions : kind === 'roads' ? route : [] };
    display.createEl('p', { cls: 'tos-muted', text: '待查询' });
    let queried = false;
    void plugin.online.cached(day.record.id, query).then(result => {
      if (result && !queried) reportContent(display, result, false);
    });
    const configured = kind === 'weather' ? plugin.settings.weatherUrl : plugin.settings.infoUrl;
    if (configured) {
      asyncButton(area, '查询' + queryNames[kind], async () => {
        const result = await plugin.online.query(day.record.id, query);
        queried = true;
        reportContent(display, result, true);
        const alerts = result.warnings.length +
          result.entries.filter(entry => /关闭|暂停|封闭|管制|高风险/.test(entry.status)).length;
        if (alerts) new Notice(queryNames[kind] + '查询返回 ' + alerts + ' 条提醒，请查看来源');
      });
    } else {
      area.createEl('small', { cls: 'tos-muted', text: '可在设置中配置接口，或编辑行程手动记录。' });
    }
  }
}

export function assistantPanel(parent: HTMLElement, plugin: TravelOS, trip: Entry, days: Entry[]): void {
  const panel = card(parent, 'AI 旅行助手');
  panel.createEl('p', { text: '发送时会向已配置服务提供所选的日期、地点和规划字段。住宿预订资料及自由笔记不随请求发送。' });
  const form = panel.createDiv({ cls: 'tos-form' });
  const task = form.createEl('label', { text: '任务 ' }).createEl('select');
  for (const option of aiTasks) task.createEl('option', { text: option, value: option });
  const scope = form.createEl('label', { text: '范围 ' }).createEl('select');
  scope.createEl('option', { text: '全程', value: '' });
  for (const day of days) scope.createEl('option', { text: day.record.fields.date + ' · ' + day.record.fields.name, value: day.record.id });
  const instructions = form.createEl('textarea', { attr: { placeholder: '额外要求（可选）', rows: '3', 'aria-label': '额外要求' } });
  const actions = form.createDiv({ cls: 'tos-actions' });
  const result = form.createEl('pre', { cls: 'tos-ai-response', attr: { 'aria-live': 'polite' } });
  let answer = '';
  const send = asyncButton(actions, '发送给 AI', async () => {
    const chosen = days.filter(day => !scope.value || day.record.id === scope.value);
    const data = await Promise.all(chosen.slice(0, 60).map(async ({ record: { id, fields: f } }) => {
      const route = plugin.store.get(f.route)?.record.fields;
      const attractions = (f.spots || '').split(',').flatMap(id => plugin.store.get(id)?.record.fields.name || []);
      const weather = await plugin.online.cached(id, { kind: 'weather', date: f.date, destination: f.destination || '', subjects: [] });
      return { date: f.date, destination: f.destination, plan: f.plan || f.transport,
        departure: f.departure, attractions, route: route && { distance: route.distance, duration: route.duration },
        weather: weather ? { summary: weather.summary, checked: weather.retrievedAt, source: weather.source } : undefined };
    }));
    const expense = plugin.store.list().filter(item => item.record.trip === trip.record.id && item.record.kind === 'expense')
      .map(({ record: { fields: { category, currency, planned, actual, date } } }) => ({ category, currency, planned, actual, date }));
    const selected = aiTasks.find(option => option === task.value) || aiTasks[0];
    result.setText('正在请求…');
    try {
      answer = await plugin.online.ai(selected, { days: data, budget: selected === '预算分析' ?
        summarizeBudget(expense.filter(item => !scope.value || chosen.some(day => day.record.fields.date === item.date))) : undefined }, instructions.value);
      result.setText(answer);
      save.disabled = false;
    } catch (error) {
      result.setText(errorText(error));
    }
  }, true);
  send.disabled = !plugin.settings.aiUrl || !plugin.settings.aiModel;
  if (send.disabled) form.createEl('p', { cls: 'tos-muted', text: '在设置里填写 Chat Completions 地址、模型及服务令牌。' });
  const save = asyncButton(actions, '保存为本地草稿', async () => {
    const folder = ROOT + '/AI Drafts';
    await plugin.store.ensureFolder(folder);
    const file = await plugin.app.vault.create(folder + '/' + Date.now() + '-' + trip.record.id + '.md',
      '# AI 旅行建议草稿\n\n生成于 ' + new Date().toISOString() + '\n\n' + answer);
    await plugin.app.workspace.getLeaf('tab').openFile(file);
  });
  save.disabled = true;
}
