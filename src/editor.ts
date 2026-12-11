import { Modal, Notice, Platform, type App } from 'obsidian';
import { fields, labels, type Field, type Kind } from './fields.ts';
import { createRecord, dateOffset, validDate } from './model.ts';
import { randomId, type Entry } from './store.ts';
import type TravelOS from './main.ts';

export type HotelPrivate = { status: string; number: string };
const emptyBooking = { status: '', number: '' };
export function booking(app: App, id: string): HotelPrivate {
  const data: unknown = app.loadLocalStorage('travel-os/booking/' + id);
  if (!data || typeof data !== 'object') return emptyBooking;
  const item = data as Partial<HotelPrivate>;
  return { status: typeof item.status === 'string' ? item.status : '', number: typeof item.number === 'string' ? item.number : '' };
}

export function button(parent: HTMLElement, label: string, callback: () => void, primary = false): HTMLButtonElement {
  const result = parent.createEl('button', { text: label, cls: primary ? 'mod-cta' : '' });
  result.type = 'button';
  result.addEventListener('click', callback);
  return result;
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : '操作失败，请重试';
}

const common: Record<Kind, string[]> = {
  trip: ['name','destination','start','end','state','style','totalMin','total','currency','preparation'],
  day: ['name','date','departure','origin','destination','transport','plan','alternative','meals','checks','notes'],
  hotel: ['name','city','area','address','phone','price','currency','checkin','checkout','parking','notes'],
  spot: ['name','city','location','status','hours','ticket','duration','checked','source','notes'],
  route: ['name','origin','destination','distance','duration','estimate','toll','stops','risk','notes'],
  food: ['name','city','restaurant','address','price','currency','hours','signature','rating','notes'],
  expense: ['name','date','category','actual','currency','plannedMin','planned','notes']
};

export const dayGroups = {
  '时间与安排': ['date','departure','origin','destination','transport','plan','alternative'],
  '用餐与备注': ['meals','notes','checks','warning'],
  '天气与路况': ['weather','road','source','checked'],
  '当日预算': ['planned','currency'],
  '调整路线': ['route'],
  '更换住宿': ['hotel'],
  '安排景点': ['spots'],
  '安排美食': ['foods']
};
type Options = { group?: keyof typeof dayGroups; quickExpense?: boolean; onSaved?: (date: string) => void };

export class RecordEditor extends Modal {
  private readonly draft: Record<string, string>;
  private privateInfo: HotelPrivate;
  private baseline = '';
  private saving = false;
  private importing = 0;
  private pendingClose?: Modal;

  private snapshot(): string {
    return JSON.stringify([Object.entries(this.draft).filter(([,v]) => v).sort(([a],[b]) => a.localeCompare(b)), this.privateInfo]);
  }

  close(): void {
    if (this.saving || this.pendingClose) return;
    if (this.importing) { new Notice('图片正在导入，请稍候'); return; }
    if (!this.baseline || this.snapshot() === this.baseline) { super.close(); return; }
    const confirm = new Modal(this.app);
    this.pendingClose = confirm;
    confirm.setTitle('还有未保存的修改');
    confirm.contentEl.createEl('p', {text:'放弃后，本次修改将丢失。'});
    const actions = confirm.contentEl.createDiv({cls:'modal-button-container'});
    button(actions,'继续编辑',()=>confirm.close(),true);
    button(actions,'放弃修改',()=>{ confirm.close(); super.close(); }).addClass('mod-warning');
    confirm.onClose = () => { this.pendingClose = undefined; };
    confirm.open();
  }

  constructor(private plugin: TravelOS, private kind: Kind, private trip: string,
    private existing?: Entry, initial: Record<string, string> = {}, private options: Options = {}) {
    super(plugin.app);
    this.draft = { ...initial, ...existing?.record.fields };
    this.privateInfo = existing && kind === 'hotel' ? { ...booking(this.app, existing.record.id) } : { ...emptyBooking };
  }

  onOpen(): void {
    const {group, quickExpense} = this.options;
    this.modalEl.addClass('travel-os-modal','tos-editor');
    this.setTitle(group || (quickExpense ? '记一笔' : (this.existing ? '编辑' : '新增') + labels[this.kind]));
    const form = this.contentEl.createEl('form', { cls: 'tos-form' });
    if (this.existing) form.createDiv({cls:'tos-edit-context', text:
      [this.existing.record.fields.date, this.existing.record.fields.name].filter(Boolean).join(' · ')});
    const stack = form.createDiv({ cls: 'tos-form-grid tos-primary-fields' });
    const all: Field[] = [{ key: 'name', label: quickExpense ? '名称（默认使用分类）' : '名称', required: !quickExpense }, ...fields[this.kind]];
    const first = group ? dayGroups[group] : quickExpense ? ['actual','category','notes','date','currency','name'] : common[this.kind];
    for (const key of first) {
      const descriptor = all.find(field => field.key === key);
      if (descriptor) this.field(stack,descriptor);
    }
    const extra = all.filter(field => !first.includes(field.key));
    if (extra.length) {
      const more = form.createEl('details',{cls:'tos-more'});
      more.createEl('summary',{text:'更多字段 · ' + extra.length});
      const grid = more.createDiv({cls:'tos-form-grid'});
      for (const field of extra) this.field(grid,field);
      form.addEventListener('invalid', event => {
        if (grid.contains(event.target as Node)) more.open = true;
      },true);
    }
    if (this.kind === 'hotel') {
      const status = stack.createEl('label', { text: '订单状态（仅本机）' }).createEl('select');
      for (const value of ['', '待预订', '已预订', '已入住', '已退房', '已取消']) status.createEl('option', { text: value || '—', value });
      status.value = this.privateInfo.status;
      status.onchange = () => { this.privateInfo.status = status.value; };
      const number = stack.createEl('label', { text: '订单编号（仅本机）' }).createEl('input', { type: 'password' });
      number.value = this.privateInfo.number;
      number.autocomplete = 'off';
      number.oninput = () => { this.privateInfo.number = number.value.trim(); };
    }
    this.baseline = this.snapshot();
    const footer = form.createDiv({cls:'tos-savebar'});
    const error = footer.createDiv({ cls: 'tos-error', attr: { role: 'alert' } });
    const row = footer.createDiv({ cls: 'tos-actions' });
    if (!Platform.isMobile) row.createEl('small',{text:Platform.isMacOS ? '⌘ S 保存' : 'Ctrl + S 保存'});
    button(row, '取消', () => this.close());
    const save = row.createEl('button', { text: '保存到 Vault', cls: 'mod-cta', type: 'submit' });
    this.scope.register(['Mod'],'s',event => {
      event.preventDefault();
      if (!this.saving && !this.pendingClose) form.requestSubmit(save);
      return false;
    });
    form.onsubmit = event => {
      event.preventDefault();
      if (this.saving || this.pendingClose) return;
      if (this.importing) { error.setText('图片正在导入，请稍候'); return; }
      this.saving = true;
      form.inert = true;
      save.setText('保存中…');
      error.setText('');
      void this.commit().then(() => {
        this.saving = false;
        super.close();
        new Notice('已保存' + labels[this.kind]);
        this.options.onSaved?.(this.draft.date || '');
      }).catch(reason => {
        this.saving = false;
        form.inert = false;
        save.setText('保存到 Vault');
        error.setText(errorText(reason));
      });
    };
  }

  private field(parent: HTMLElement, field: Field): void {
    const value = this.draft[field.key] || '';
    const container = parent.createDiv({ cls: field.type === 'memo' || field.type === 'relations' ? 'tos-wide tos-field' : 'tos-field' });
    const label = container.createEl('label', { text: field.label });
    const id = 'travel-field-' + field.key;
    label.htmlFor = id;
    if (field.type === 'relation' || field.type === 'relations') {
      this.relation(container, id, field, value);
      return;
    }
    const input = field.type === 'memo' ? container.createEl('textarea', { attr: { rows: '3' } }) :
      field.type === 'select' ? container.createEl('select') :
      container.createEl('input', { type: field.type === 'check' ? 'checkbox' : field.type === 'image' ? 'text' : field.type || 'text' });
    input.id = id;
    if (input instanceof HTMLSelectElement) {
      input.createEl('option', { text: '—', value: '' });
      for (const option of field.options || []) input.createEl('option', { text: option, value: option });
    }
    if (input instanceof HTMLInputElement && field.type === 'number') {
      input.min = '0';
      input.step = 'any';
    }
    if (input instanceof HTMLInputElement && field.type === 'check') input.checked = value === 'true';
    else input.value = value;
    input.required = Boolean(field.required || (this.options.quickExpense && field.key === 'actual'));
    if (field.type === 'number') input.setAttribute('inputmode','decimal');
    if (this.options.quickExpense && field.key === 'actual') input.setAttribute('placeholder','0.00');
    input.oninput = () => {
      this.draft[field.key] = field.type === 'check' && input instanceof HTMLInputElement ?
        (input.checked ? 'true' : '') : input.value;
    };
    if (field.type === 'image') {
      input.setAttribute('placeholder', 'Vault 内图片路径');
      const picker = container.createEl('input', { type: 'file', attr: {
        accept: 'image/jpeg,image/png,image/webp,image/gif,image/avif', 'aria-label': '导入本地图片'
      } });
      picker.onchange = () => {
        const file = picker.files?.[0];
        if (!file) return;
        this.importing++;
        picker.disabled = true;
        void this.plugin.store.importImage(file).then(path => {
          this.draft[field.key] = path;
          input.value = path;
        }).catch(error => new Notice(errorText(error))).finally(() => { this.importing--; picker.disabled = false; });
      };
    }
  }

  private relation(parent: HTMLElement, id: string, field: Field, value: string): void {
    const items = this.plugin.store.list().filter(item => item.record.kind === field.kind &&
      (item.record.trip === this.trip || field.kind === 'spot' || field.kind === 'food'));
    const search = parent.createEl('input',{type:'search',placeholder:'输入名称、城市或日期查找',attr:{'aria-label':'搜索' + field.label}});
    search.onkeydown = e => { if (e.key === 'Enter') e.preventDefault(); };
    const select = parent.createEl('select', { attr: { id } });
    const unavailable = (key: string) => '暂未找到 · ' + key;
    const filter = () => {
      const current = field.type === 'relation' ? this.draft[field.key] || '' : '';
      const term = search.value?.trim().toLocaleLowerCase() || '';
      select.empty();
      select.createEl('option', { text: field.type === 'relations' ? '添加一条…' : '未关联', value: '' });
      for (const {record} of items) {
        const f = record.fields;
        const text = [f.name,f.city,f.checkin,f.restaurant].filter(Boolean).join(' · ');
        if (record.id === current || text.toLocaleLowerCase().includes(term)) select.createEl('option',{text,value:record.id});
      }
      if (current && !items.some(item => item.record.id === current)) select.createEl('option',{text:unavailable(current),value:current});
      select.value = current;
    };
    search.oninput = filter;
    filter();
    if (field.type === 'relation') {
      select.onchange = () => { this.draft[field.key] = select.value; };
      return;
    }
    const ordered = value.split(',').filter(Boolean);
    const list = parent.createEl('ol', { cls: 'tos-order' });
    const draw = () => {
      list.empty();
      ordered.forEach((key, index) => {
        const row = list.createEl('li');
        row.createSpan({ text: items.find(item => item.record.id === key)?.record.fields.name || unavailable(key) });
        const move = (offset: number) => {
          [ordered[index], ordered[index + offset]] = [ordered[index + offset], ordered[index]];
          draw();
        };
        const up = button(row, '上移', () => move(-1));
        const down = button(row, '下移', () => move(1));
        up.disabled = index === 0;
        down.disabled = index === ordered.length - 1;
        button(row, '移除', () => { ordered.splice(index, 1); draw(); });
      });
      this.draft[field.key] = ordered.join(',');
    };
    select.onchange = () => {
      if (select.value && !ordered.includes(select.value)) ordered.push(select.value);
      select.value = '';
      draw();
    };
    draw();
  }

  private async commit(): Promise<void> {
    for (const field of fields[this.kind]) {
      const value = this.draft[field.key];
      if (field.required && !value?.trim()) throw new Error('请填写' + field.label);
      if (field.type === 'date' && value && !validDate(value)) throw new Error(field.label + '无效');
    }
    if (this.draft.start && this.draft.end && this.draft.start > this.draft.end) throw new Error('结束日期必须在开始日期之后');
    if (this.draft.checkin && this.draft.checkout && this.draft.checkin >= this.draft.checkout) throw new Error('退房日期必须晚于入住日期');
    if (this.draft.currency && !/^[A-Za-z]{3}$/.test(this.draft.currency.trim())) throw new Error('请输入三字母货币代码，例如 CNY');
    if (this.draft.image && this.draft.image !== this.existing?.record.fields.image && !this.plugin.store.imageFile(this.draft.image)) throw new Error('请填写可读取的 Vault 图片路径');
    if (this.kind === 'route') {
      const previous = this.existing?.record.fields || {};
      for (const [label, min, max, unit] of [
        ['distance', 'distanceMin', 'distanceMax', ''], ['duration', 'minutesMin', 'minutesMax', ' 分钟']
      ] as const) {
        if (this.draft[min] && this.draft[max] && +this.draft[min] > +this.draft[max]) {
          throw new Error('预计驾驶时间和路线里程的上限必须大于或等于下限');
        }
        const changedRange = this.draft[min] !== previous[min] || this.draft[max] !== previous[max];
        const changedLabel = this.draft[label] !== previous[label];
        if (changedRange) {
          const values = [...new Set([this.draft[min], this.draft[max]].filter(Boolean))];
          if (values.length) this.draft[label] = values.join('–') + unit;
        } else if (changedLabel) {
          delete this.draft[min];
          delete this.draft[max];
        }
      }
    }
    if (this.options.quickExpense) {
      if (!this.draft.actual?.trim() || !Number.isFinite(+this.draft.actual) || +this.draft.actual < 0) throw new Error('请填写有效金额');
      this.draft.category ||= '其他消费';
      if (!this.draft.name?.trim()) this.draft.name = this.draft.category;
    }
    const id = this.existing?.record.id || this.kind + '-' + randomId();
    const record = createRecord(this.kind, id, this.trip, this.draft);
    await this.plugin.store.save(record, this.existing);
    if (this.kind === 'hotel') this.app.saveLocalStorage('travel-os/booking/' + id, this.privateInfo);
    this.plugin.redraw();
  }
}

export class CopyDayModal extends Modal {
  constructor(private readonly plugin: TravelOS, private readonly entry: Entry, private readonly onSaved: (date: string) => void) {
    super(plugin.app);
  }
  onOpen(): void {
    this.setTitle('复制每日行程');
    const form = this.contentEl.createEl('form');
    const input = form.createEl('label', { text: '目标日期 ' }).createEl('input', { type: 'date' });
    input.value = dateOffset(this.entry.record.fields.date, 1);
    input.required = true;
    const error = form.createDiv({ cls: 'tos-error', attr: { role: 'alert' } });
    const submit = form.createEl('button', { text: '复制', cls: 'mod-cta', type: 'submit' });
    form.onsubmit = event => {
      event.preventDefault();
      if (!validDate(input.value) || submit.disabled) return;
      submit.disabled = true;
      const date = input.value;
      void this.plugin.store.copyDay(this.entry, date).then(() => {
        this.onSaved(date);
        this.close();
      }).catch(reason => error.setText(errorText(reason))).finally(() => { submit.disabled = false; });
    };
  }
}
