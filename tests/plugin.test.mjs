import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { parseHTML } from 'linkedom';
import test from 'node:test';

const root = fileURLToPath(new URL('../', import.meta.url));
const stub = fileURLToPath(new URL('./obsidian-stub.mjs', import.meta.url));
const result = await build({
  absWorkingDir: root,
  stdin: { contents: "export * from './src/store.ts'; export * from './src/view.ts'; export * from './src/model.ts'; export * from './tests/obsidian-stub.mjs';",
    resolveDir: root },
  write: false, bundle: true, platform: 'browser', format: 'cjs',
  plugins: [{ name: 'obsidian-test', setup(api) { api.onResolve({ filter: /^obsidian$/ }, () => ({ path: stub })); } }]
});
const compiled = { exports: {} };
new Function('module', 'exports', result.outputFiles[0].text)(compiled, compiled.exports);
const { TravelView, TravelStore, TFile, TFolder, createRecord, renderNote, readNote, today } = compiled.exports;

function setup() {
  const { document, window } = parseHTML('<html><head></head><body></body></html>');
  globalThis.document = document;
  globalThis.HTMLInputElement = window.HTMLInputElement;
  globalThis.HTMLSelectElement = window.HTMLSelectElement;
  const instance = Object.getPrototypeOf(document.createElement('div'));
  Object.assign(instance, {
    createEl(tag, properties = {}) {
      const node = this.ownerDocument.createElement(tag);
      // Linkedom implements only the getter for HTMLSelectElement.value.
      if (tag === 'select') Object.defineProperty(node,'value',{
        get() { return this.querySelector('option[selected]')?.value || ''; },
        set(value) { for (const option of this.options) option.removeAttribute('selected');
          [...this.options].find(option=>option.value===value)?.setAttribute('selected',''); }
      });
      if (!node.createEl) Object.setPrototypeOf(node, Object.assign(Object.getPrototypeOf(node), {
        createEl: instance.createEl, createDiv: instance.createDiv, createSpan: instance.createSpan,
        setText: instance.setText, addClass: instance.addClass, empty: instance.empty
      }));
      if (properties.text !== undefined) node.textContent = properties.text;
      if (properties.cls) node.className = properties.cls;
      for (const key of ['type', 'value', 'placeholder', 'href']) if (properties[key]) node.setAttribute(key, properties[key]);
      for (const [key, value] of Object.entries(properties.attr || {})) node.setAttribute(key, value);
      this.append(node);
      return node;
    },
    createDiv(options) { return this.createEl('div', options); },
    createSpan(options) { return this.createEl('span', options); },
    setText(value) { this.textContent = value; },
    addClass(...names) { this.classList.add(...names); },
    empty() { this.replaceChildren(); }
  });
  const fs = new Map();
  const local = new Map();
  const vault = {
    getAbstractFileByPath: path => fs.get(path),
    getFiles: () => [...fs.values()].filter(item => item instanceof TFile),
    getMarkdownFiles: () => vault.getFiles().filter(item => item.path.endsWith('.md')),
    createFolder: async path => fs.set(path, new TFolder(path)),
    create: async (path, text) => {
      if (fs.has(path)) throw new Error('exists');
      const item = new TFile(path, text);
      fs.set(path, item);
      return item;
    },
    cachedRead: async file => file.markdown,
    read: async file => file.markdown,
    process: async (file, operation) => { file.markdown = operation(file.markdown); },
    getResourcePath: () => 'local-photo'
  };
  const app = {
    vault, metadataCache: { getFileCache: () => ({ frontmatter: { travel_os: 1 } }) },
    loadLocalStorage: key => local.get(key), saveLocalStorage: (key, value) => local.set(key, value)
  };
  return { fs, app, vault, store: new TravelStore(app) };
}

async function fixture(env, active = false) {
  const date = active ? today() : '2032-08-17';
  const trip = createRecord('trip', 'test-trip', '', { name: '测试旅程', start: date, end: '2032-08-18', currency: 'CNY', total: '300' });
  await env.store.initialize();
  await env.store.save(trip);
  for (const [kind, id, fields] of [
    ['route', 'test-route', { name: '西站至山口', origin: '西站', destination: '山口', distance: '83', duration: '80 分钟', estimate: '规划估算' }],
    ['hotel', 'test-stay', { name: '山口附近住宿', area: '山口', city: '东城' }],
    ['spot', 'test-spot', { name: '森林公园', city: '东城', status: '待核实' }],
    ['food', 'test-food', { name: '面条', city: '东城' }]
  ]) await env.store.save(createRecord(kind, id, trip.id, fields));
  await env.store.save(createRecord('day', 'test-day', trip.id, { name: '第一天', date, origin: '西站', destination: '山口',
    route: 'test-route', hotel: 'test-stay', spots: 'test-spot', foods: 'test-food' }));
  await env.store.save(createRecord('expense', 'test-money', trip.id, {
    name: '租金', date, currency: 'CNY', category: '交通', planned: '150', actual: '90'
  }));
  return trip;
}

test('the vault keeps user edits and rejects duplicate dates, stale edits and sync copies', async () => {
  const env = setup();
  const trip = await fixture(env);
  const day = env.store.get('test-day');
  const updated = createRecord('day', 'test-day', trip.id, { ...day.record.fields, notes: '新增安排' });
  day.file.markdown += '\n用户自己的段落\n';
  await env.store.save(updated, day);
  assert.match(day.file.markdown, /用户自己的段落/);
  assert.match(day.file.markdown, /travel_notes: "新增安排"/);
  await assert.rejects(env.store.save(updated, day), /已变化/);
  await assert.rejects(env.store.copyDay(env.store.get('test-day'), day.record.fields.date), /该日期已有行程/);
  await env.store.copyDay(env.store.get('test-day'), '2032-08-18');
  const copy = env.store.list().find(row => row.record.fields.date === '2032-08-18');
  assert.equal(copy.record.fields.hotel, 'test-stay');
  assert.equal(readNote(copy.file.markdown).record.fields.spots, 'test-spot');
  const same = env.store.get('test-day');
  await env.vault.create('elsewhere-conflicting.md', renderNote(same.record));
  await env.store.refresh();
  assert.equal(env.store.issues.size, 2);
  await assert.rejects(env.store.save(same.record, same), /同步副本|已变化/);
  env.fs.delete('elsewhere-conflicting.md');
  env.fs.delete(same.file.path);
  same.file.path = 'renamed.md';
  env.fs.set(same.file.path, same.file);
  await env.store.refresh();
  assert.equal(env.store.get(same.record.id).file.path, 'renamed.md');
  env.fs.delete(same.file.path);
  await env.store.refresh();
  assert.equal(env.store.get(same.record.id), undefined);
});

test('a fresh reload reads on-disk notes even when the application cache is stale', async () => {
  const env = setup();
  const trip = await fixture(env);
  const day = env.store.get('test-day');
  const old = day.file.markdown;
  env.vault.cachedRead = async file => file === day.file ? old : file.markdown;
  const updated = createRecord('day', day.record.id, trip.id, { ...day.record.fields, name: '外部更新后' });
  day.file.markdown = renderNote(updated);
  await env.store.initialize();
  assert.equal(env.store.get(day.record.id).record.fields.name, '外部更新后');
});

test('the mobile Dashboard can open, switch days and display route, stay, food, budget and offline state', async () => {
  const env = setup();
  await fixture(env, true);
  const view = new TravelView({ app: env.app }, {
    app: env.app, ready: Promise.resolve(), store: env.store, settings: {},
    online: { cached: async () => undefined }, backup: () => {}
  });
  await view.onOpen();
  const click = name => {
    const element = [...view.contentEl.querySelectorAll('button')].find(button => button.textContent.trim() === name);
    assert.ok(element, 'Missing button ' + name);
    element.click();
  };
  assert.ok(view.contentEl.querySelector('.tos-trip-card'));
  click('查看今日行程');
  for (const expected of ['第一天', '西站至山口', '山口附近住宿', '森林公园', '面条', '待查询', '租金']) {
    assert.ok(view.contentEl.textContent.includes(expected), expected);
  }
  assert.ok([...view.contentEl.querySelectorAll('a')].some(item => item.getAttribute('href')?.startsWith('baidumap:')));
  click('后一天');
  assert.match(view.contentEl.textContent, /这天暂无行程/);
  click('前一天');
  assert.match(view.contentEl.textContent, /第一天/);
  click('预算');
  assert.match(view.contentEl.textContent, /90\.00/);
  assert.match(view.contentEl.textContent, /150\.00/);
  assert.ok(view.contentEl.querySelector('progress'));
  const css = await readFile(new URL('../styles.css', import.meta.url), 'utf8');
  assert.match(css, /@container \(max-width: 480px\)/);
});

test('reading cards open a date and mask only the stored record', async () => {
  const env = setup();
  const trip = await fixture(env);
  const entry = env.store.get(trip.id);
  const root = document.createElement('div');
  root.createEl('h1', { text: trip.fields.name });
  const pre = root.createEl('pre');
  pre.createEl('code', {cls:'language-json', text:JSON.stringify(trip,null,2)});
  const other = root.createEl('pre');
  other.createEl('code',{cls:'language-json', text:'{"other":true}'});
  const opened = [];
  const render = () => compiled.exports.decorateNote(root, entry, env.store, (...args)=>opened.push(args));
  render(); render();
  assert.equal(root.querySelectorAll('.tos-inline').length,1);
  assert.ok(pre.classList.contains('tos-record-data'));
  assert.ok(!other.classList.contains('tos-record-data'));
  root.querySelector('.tos-inline-date').click();
  assert.deepEqual(opened[0],[trip.id,trip.fields.start]);
});

test('local diagnostics report missing dates, files and references without writes', async () => {
  const env = setup();
  const trip = await fixture(env);
  trip.fields.gallery = 'missing.png|test';
  env.store.entries.delete('test-route');
  const before = env.fs.size;
  const report = compiled.exports.diagnose(env.store,trip).join(' ');
  for(const value of ['2032-08-18','missing.png','test-route']) assert.ok(report.includes(value),report);
  assert.equal(env.fs.size,before);
});

test('mobile shortcuts and split navigation keep the selected trip', async () => {
  const env = setup();
  const trip = await fixture(env);
  const view = new TravelView({app:env.app},{app:env.app,store:env.store,ready:Promise.resolve(),settings:{},online:{cached:async()=>undefined}});
  await view.onOpen();
  view.openTrip(trip.id,trip.fields.start);
  assert.ok(view.contentEl.querySelector('.tos-split .tos-calendar'));
  const dock = view.contentEl.querySelector('.tos-dock');
  assert.equal(dock.querySelectorAll('button').length,5);
  [...dock.querySelectorAll('button')].find(el=>el.textContent==='美食').click();
  assert.match(view.contentEl.textContent,/面条/);
});

async function editingFixture() {
  const env = setup();
  const trip = await fixture(env);
  const plugin = {app:env.app,ready:Promise.resolve(),store:env.store,settings:{},online:{cached:async()=>undefined},redraw:()=>view.draw()};
  const view = new TravelView({app:env.app},plugin);
  await view.onOpen();
  view.openTrip(trip.id,trip.fields.start);
  const click = (text,root=view.contentEl) => {
    const btn = [...root.querySelectorAll('button')].find(n=>n.textContent===text);
    assert.ok(btn, text);
    btn.click();
  };
  return {env,trip,view,click};
}
const submitEditor = async modal => {
  const form = modal.querySelector('form');
  form.onsubmit({preventDefault() {}});
  await new Promise(resolve=>setTimeout(resolve,0));
};

test('quick changes retain other fields and free text, guard dismissal and jump to the new date', async()=>{
  const {env,view,click} = await editingFixture();
  const day = env.store.get('test-day');
  day.file.markdown += '手写内容';
  click('时间与安排');
  const modal = document.body.lastElementChild;
  assert.ok(modal.querySelector('.tos-primary-fields #travel-field-departure'));
  assert.ok(modal.querySelector('details #travel-field-hotel'));
  const date = modal.querySelector('#travel-field-date');
  date.value='2032-08-18'; date.oninput();
  modal.instance.close();
  assert.ok(modal.isConnected);
  click('继续编辑',document.body);
  await submitEditor(modal);
  assert.equal(modal.isConnected,false);
  assert.match(day.file.markdown,/手写内容/);
  assert.equal(env.store.get('test-day').record.fields.route,'test-route');
  assert.match(view.contentEl.textContent,/2032-08-18/);
});

test('searching a stay never unlinks the original until a replacement is selected',async()=>{
  const {env,trip,click} = await editingFixture();
  await env.store.save(createRecord('hotel','other-hotel',trip.id,{name:'海边小屋',city:'北城'}));
  click('更换住宿');
  const modal = document.body.lastElementChild;
  const search = modal.querySelector('.tos-primary-fields input[type=search]');
  search.value='北城'; search.oninput();
  const select = modal.querySelector('#travel-field-hotel');
  assert.equal(select.value,'test-stay');
  select.value='other-hotel'; select.onchange();
  await submitEditor(modal);
  assert.equal(env.store.get('test-day').record.fields.hotel,'other-hotel');
});

test('direct card editing and amount-first expense entry work without a separate name',async()=>{
  const {env,click} = await editingFixture();
  click('编辑住宿');
  const editor = document.body.lastElementChild;
  assert.ok(editor.querySelector('#travel-field-price'));
  editor.instance.close();
  click('记一笔');
  const modal = document.body.lastElementChild;
  const amount = modal.querySelector('.tos-primary-fields #travel-field-actual');
  amount.value='32.50'; amount.oninput();
  await submitEditor(modal);
  const item = env.store.list().find(x=>x.record.fields.actual==='32.50');
  assert.equal(item.record.fields.date,'2032-08-17');
  assert.equal(item.record.fields.name,'其他消费');
});

test('keyboard save rejects a concurrent change and preserves the draft',async()=>{
  const {env,click} = await editingFixture();
  click('用餐与备注');
  const modal = document.body.lastElementChild;
  const notes = modal.querySelector('#travel-field-notes');
  notes.value = '我的修改'; notes.oninput();
  const entry = env.store.get('test-day');
  await env.store.save(createRecord('day',entry.record.id,entry.record.trip,{...entry.record.fields,notes:'其他设备'}),entry);
  let pending;
  modal.querySelector('form').requestSubmit = () => { pending = submitEditor(modal); };
  assert.equal(modal.instance.shortcut({preventDefault(){}}),false);
  await pending;
  assert.match(modal.querySelector('.tos-error').textContent,/已变化/);
  assert.equal(notes.value,'我的修改');
  assert.equal(env.store.get('test-day').record.fields.notes,'其他设备');
  modal.instance.close();
  click('放弃修改',document.body);
  assert.equal(modal.isConnected,false);
});
