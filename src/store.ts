import { type App, type Vault, TFile, TFolder, normalizePath } from 'obsidian';
import { ROOT, createRecord, notePath, readNote, relatedIds, renderNote, replaceNote, type TripRecord } from './model.ts';
import { dashboardTemplate, DAY_TEMPLATE, dayTemplate, templateDirectories } from './templates.ts';

const BACKUPS = ROOT + '/Backups/';
export type Entry = { record: TripRecord; managed: string; file: TFile };
export class TravelStore {
  readonly entries = new Map<string, Entry[]>();
  readonly issues = new Map<string, string>();
  private queue: Promise<void> = Promise.resolve();
  constructor(private readonly app: App) {}

  get metadata() { return this.app.metadataCache; }
  get vault(): Vault { return this.app.vault; }

  list(): Entry[] {
    return [...this.entries.values()].map(items => items[0]);
  }

  get(id: string | undefined): Entry | undefined {
    return id ? this.entries.get(id)?.[0] : undefined;
  }

  async refresh(fresh = false): Promise<void> {
    const candidates = this.vault.getMarkdownFiles().filter(file => {
      if (file.path.startsWith(BACKUPS)) return false;
      const cache = this.app.metadataCache.getFileCache(file);
      return file.path.startsWith(ROOT + '/') || !cache || cache.frontmatter?.travel_os === 1;
    });
    const indexed = new Map<string, Entry[]>();
    const issues = new Map<string, string>();
    candidates.sort((a, b) => a.path.localeCompare(b.path));
    for (let i = 0; i < candidates.length; i += 24) {
      await Promise.all(candidates.slice(i, i + 24).map(async file => {
        try {
          const contents = await (fresh ? this.vault.read(file) : this.vault.cachedRead(file));
          const parsed = readNote(contents);
          if (parsed) {
            const group = indexed.get(parsed.record.id) || [];
            group.push({ ...parsed, file });
            indexed.set(parsed.record.id, group);
          }
        } catch {
          if (this.vault.getAbstractFileByPath(file.path) === file) issues.set(file.path, '无法读取记录，请检查 Markdown 中的 JSON');
        }
      }));
    }
    this.entries.clear();
    this.issues.clear();
    for (const [id, group] of indexed) {
      group.sort((a, b) => a.file.path.localeCompare(b.file.path));
      this.entries.set(id, group);
      if (group.length > 1) for (const entry of group) issues.set(entry.file.path, '同步副本：此 ID 有多份记录');
    }
    for (const [path, reason] of issues) this.issues.set(path, reason);
  }

  run<T>(job: () => Promise<T>): Promise<T> {
    const next = this.queue.then(job);
    this.queue = next.then(() => undefined, () => undefined);
    return next;
  }

  async ensureFolder(path: string): Promise<void> {
    const parts = normalizePath(path).split('/');
    let current = '';
    for (const name of parts) {
      current = current ? current + '/' + name : name;
      const existing = this.vault.getAbstractFileByPath(current);
      if (existing instanceof TFolder) continue;
      if (existing) throw new Error('目录被现有笔记占用：' + current);
      try {
        await this.vault.createFolder(current);
      } catch (error) {
        if (!(this.vault.getAbstractFileByPath(current) instanceof TFolder)) throw error;
      }
    }
  }

  private async createOnce(path: string, contents: string): Promise<boolean> {
    await this.ensureFolder(path.slice(0, path.lastIndexOf('/')));
    if (this.vault.getAbstractFileByPath(path)) return false;
    try {
      await this.vault.create(path, contents);
      return true;
    } catch (error) {
      if (!this.vault.getAbstractFileByPath(path)) throw error;
      return false;
    }
  }

  async initialize(): Promise<void> {
    await this.run(async () => {
      for (const directory of templateDirectories) await this.ensureFolder(ROOT + '/' + directory);
      await this.createOnce(ROOT + '/Dashboard.md', dashboardTemplate);
      await this.createOnce(DAY_TEMPLATE, dayTemplate);
      await this.refresh(true);
    });
  }

  save(record: TripRecord, baseline?: Entry): Promise<void> {
    return this.run(async () => {
      await this.refresh();
      const current = this.get(record.id);
      if (record.trip && !this.get(record.trip)) throw new Error('关联旅行已删除，请重新打开控制台');
      if (record.kind === 'day' && this.list().some(({ record: entry }) =>
        entry.id !== record.id && entry.kind === 'day' && entry.trip === record.trip && entry.fields.date === record.fields.date)) {
        throw new Error('该日期已有行程。请编辑现有记录');
      }
      const relations = new Set(relatedIds(record));
      for (const item of this.list()) {
        if (item.record.id !== record.id && relatedIds(item.record).includes(record.id)) relations.add(item.record.id);
      }
      const related = [...relations].flatMap(id => {
        const item = this.get(id);
        return item ? [{ path: item.file.path, name: item.record.fields.name }] : [];
      });
      if (baseline) {
        if (!current || current.managed !== baseline.managed || current.file !== baseline.file) {
          throw new Error('记录已变化或被移除。请重新打开并合并更改');
        }
        if ((this.entries.get(record.id)?.length || 0) > 1) throw new Error('请先处理此记录的同步副本');
        await this.vault.process(current.file, text => replaceNote(text, baseline.managed, record, related));
      } else {
        if (current) throw new Error('相同记录已存在。请刷新后编辑');
        const directory = this.get(record.trip)?.file.parent?.path;
        if (!await this.createOnce(notePath(record, directory), renderNote(record, related))) {
          throw new Error('目标文件已存在。请在 Vault 中检查文件');
        }
      }
      await this.refresh();
    });
  }

  async copyDay(entry: Entry, date: string): Promise<void> {
    const trip = entry.record.trip;
    await this.save(createRecord('day', trip + '-day-' + date, trip, { ...entry.record.fields, date }));
  }

  async importImage(file: File): Promise<string> {
    const extension = ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
      'image/gif': 'gif', 'image/avif': 'avif' } as Record<string, string>)[file.type];
    if (!extension || file.size > 20 * 1024 * 1024) throw new Error('请选择 20 MB 以内的 JPG、PNG、WebP、GIF 或 AVIF 图片');
    const folder = ROOT + '/Attachments';
    await this.ensureFolder(folder);
    const path = folder + '/' + randomId() + '.' + extension;
    await this.vault.createBinary(path, await file.arrayBuffer());
    return path;
  }

  backup(): Promise<string> {
    return this.run(async () => {
      await this.refresh();
      const folder = BACKUPS + new Date().toISOString().replace(/[:.]/g, '-') + '-' + randomId();
      const files = new Map<string, TFile>();
      for (const file of this.vault.getFiles()) {
        if (file.path.startsWith(ROOT + '/') && !file.path.startsWith(BACKUPS)) files.set(file.path, file);
      }
      for (const group of this.entries.values()) {
        for (const { file, record } of group) {
          files.set(file.path, file);
          const image = this.imageFile(record.fields.image);
          if (image) files.set(image.path, image);
        }
      }
      await this.ensureFolder(folder);
      for (const [path, file] of files) {
        const target = folder + '/Vault/' + path;
        await this.ensureFolder(target.slice(0, target.lastIndexOf('/')));
        await this.vault.createBinary(target, await this.vault.readBinary(file));
      }
      await this.vault.create(folder + '/index.json', JSON.stringify({
        schema: 1, exportedAt: new Date().toISOString(), files: [...files.keys()].sort()
      }, null, 2));
      await this.vault.create(folder + '/恢复说明.md',
        '# Travel OS 备份\n\nVault 文件夹内保留原路径。恢复前先停用插件，将所需文件复制到 Vault 对应位置，保留或手动合并已有文件。\n\n设备密钥与订房私密字段单独保存在本机。\n');
      return folder;
    });
  }

  imageFile(path?: string): TFile | undefined {
    if (!path || /[:<>\[\]|]/.test(path) || !/\.(jpe?g|png|webp|gif|avif)$/i.test(path)) return;
    const file = this.vault.getAbstractFileByPath(normalizePath(path));
    return file instanceof TFile ? file : undefined;
  }

  async exportTrip(trip: Entry): Promise<TFile> {
    await this.refresh();
    const folder = ROOT + '/Exports';
    await this.ensureFolder(folder);
    const related = this.list().filter(entry => entry.record.trip === trip.record.id);
    const rows = related.filter(entry => entry.record.kind === 'day')
      .sort((a, b) => a.record.fields.date.localeCompare(b.record.fields.date));
    const contents = await Promise.all([trip, ...rows, ...related.filter(item => item.record.kind !== 'day')]
      .map(async item => (await this.vault.read(item.file))
        .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '')
        .replace(/<!-- travel-os:record -->\r?\n```json[\s\S]*?\r?\n```\r?\n<!-- travel-os:managed:end -->/g, '')
        .replace('<!-- travel-os:managed:start -->', '')));
    return this.vault.create(folder + '/' + trip.record.id + '-' + randomId() + '.md', contents.join('\n\n---\n\n'));
  }
}

export function randomId(): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(12));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}
