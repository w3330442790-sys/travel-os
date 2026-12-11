import { MarkdownRenderChild, Notice, Plugin, TFile } from 'obsidian';
import { errorText, RecordEditor } from './editor.ts';
import { decorateNote } from './reading.ts';
import { ROOT } from './model.ts';
import { defaults, OnlineServices, type Services } from './services.ts';
import { TravelSettings } from './settings.ts';
import { TravelStore } from './store.ts';
import { TRAVEL_VIEW, TravelView } from './view.ts';

export default class TravelOS extends Plugin {
  store!: TravelStore;
  online!: OnlineServices;
  settings: Services = defaults;
  ready!: Promise<void>;
  private refreshTimer?: ReturnType<typeof setTimeout>;
  private writeSettings: Promise<void> = Promise.resolve();

  async onload(): Promise<void> {
    const saved = await this.loadData() as Partial<Services> | null;
    this.settings = Object.fromEntries(Object.entries(defaults).map(([key, value]) =>
      [key, typeof saved?.[key as keyof Services] === 'string' ? saved[key as keyof Services] : value])) as Services;
    this.store = new TravelStore(this.app);
    this.online = new OnlineServices(this.app, this.store, () => this.settings);
    this.registerView(TRAVEL_VIEW, leaf => new TravelView(leaf, this));
    this.addSettingTab(new TravelSettings(this.app, this));
    this.addRibbonIcon('compass', 'Travel OS', () => this.open());
    this.addCommand({ id: 'open-dashboard', name: '打开旅行控制台', callback: () => this.open() });
    this.addCommand({ id: 'edit-active-record', name: '编辑当前旅行笔记', callback: () => {
      const file = this.app.workspace.getActiveFile();
      void this.ready.then(() => {
        const entry = this.store.list().find(item => item.file === file);
        if (!file || !entry || this.store.issues.has(file.path)) {
          new Notice('请先打开一篇没有同步冲突的 Travel OS 记录笔记');
          return;
        }
        new RecordEditor(this, entry.record.kind, entry.record.trip, entry).open();
      });
    } });
    this.addCommand({ id: 'refresh-notes', name: '刷新旅行记录', callback: () => {
      void this.ready.then(() => this.store.run(() => this.store.refresh(true))).then(() => {
        this.redraw();
        new Notice('旅行记录已重新读取');
      }).catch(reason => new Notice(errorText(reason)));
    } });
    this.addCommand({ id: 'backup-vault', name: '创建旅行数据备份', callback: () => this.backup() });
    this.ready = this.store.initialize().catch(reason => {
      new Notice('Travel OS：' + errorText(reason), 6500);
    });
    this.registerMarkdownPostProcessor(async (element, context) => {
      if (!element.querySelector('h1, pre > code')) return;
      const id = context.frontmatter?.travel_id;
      if (typeof id !== 'string') return;
      await this.ready;
      const entry = this.store.get(id);
      if (!entry || entry.file.path !== context.sourcePath || this.store.issues.has(context.sourcePath)) return;
      const child = new MarkdownRenderChild(element);
      child.register(decorateNote(element, entry, this.store, (key, date) => this.open(key, date)));
      context.addChild(child);
    }, 50);
    const relevant = (file: { path: string }) => !file.path.startsWith(ROOT + '/Backups/') &&
      (file.path.startsWith(ROOT + '/') || file.path.endsWith('.md'));
    const changed = (file: { path: string }) => { if (relevant(file)) this.schedule(); };
    this.registerEvent(this.app.vault.on('create', changed));
    this.registerEvent(this.app.vault.on('modify', changed));
    this.registerEvent(this.app.vault.on('delete', changed));
    this.registerEvent(this.app.vault.on('rename', (file, oldPath) => {
      if (relevant(file) || relevant({ path: oldPath })) this.schedule();
      if (file instanceof TFile) this.schedule();
    }));
    this.registerEvent(this.app.metadataCache.on('changed', file => {
      if (file.path.endsWith('.md') && this.app.metadataCache.getFileCache(file)?.frontmatter?.travel_os === 1) this.schedule();
    }));
    this.app.workspace.onLayoutReady(() => this.schedule());
  }

  onunload(): void {
    clearTimeout(this.refreshTimer);
  }

  private schedule(): void {
    clearTimeout(this.refreshTimer);
    this.refreshTimer = setTimeout(() => {
      void this.store.run(() => this.store.refresh()).then(() => this.redraw()).catch(reason => new Notice(errorText(reason)));
    }, 240);
  }

  redraw(): void {
    for (const leaf of this.app.workspace.getLeavesOfType(TRAVEL_VIEW)) {
      if (leaf.view instanceof TravelView) leaf.view.draw();
    }
  }

  private open(id?: string, date?: string): void {
    void (async () => {
      const leaf = this.app.workspace.getLeavesOfType(TRAVEL_VIEW)[0] || this.app.workspace.getLeaf('tab');
      if (leaf.view.getViewType() !== TRAVEL_VIEW) await leaf.setViewState({ type: TRAVEL_VIEW, active: true });
      await this.app.workspace.revealLeaf(leaf);
      if (id && leaf.view instanceof TravelView) {
        await this.ready;
        leaf.view.openTrip(id, date);
      }
    })().catch(reason => new Notice(errorText(reason)));
  }

  backup(): void {
    void this.ready.then(() => this.store.backup()).then(path => new Notice('已备份到 ' + path, 7500))
      .catch(reason => new Notice(errorText(reason)));
  }

  async configure(key: keyof Services, value: string): Promise<void> {
    this.settings = { ...this.settings, [key]: value.trim() };
    const snapshot = this.settings;
    const pending = this.writeSettings.then(() => this.saveData(snapshot));
    this.writeSettings = pending.catch(reason => { new Notice(errorText(reason)); });
    await this.writeSettings;
  }
}
