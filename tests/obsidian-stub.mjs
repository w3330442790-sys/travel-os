export class TFile {
  constructor(path, markdown = '') {
    this.path = path;
    this.markdown = markdown;
  }
  get parent() { return { path: this.path.slice(0, this.path.lastIndexOf('/')) }; }
}
export class TFolder { constructor(path) { this.path = path; } }
export class ItemView {
  constructor(leaf) {
    this.app = leaf.app;
    this.contentEl = globalThis.document.createElement('div');
  }
}
export class Modal {
  constructor(app) {
    this.app = app;
    this.modalEl = document.createElement('div');
    this.contentEl = this.modalEl.createDiv();
    this.scope = {register: (mods,key,fn) => { this.shortcut = fn; }};
  }
  setTitle(title) { this.title = title; }
  open() { document.body.append(this.modalEl); this.modalEl.instance = this; this.onOpen?.(); }
  close() { this.modalEl.remove(); this.onClose?.(); }
}
export class Plugin {}
export class Notice {}
export class PluginSettingTab {}
export class Setting {}
export const Platform = { isMobile: true, isAndroidApp: false };
export function normalizePath(value) { return value.replaceAll('\\', '/'); }
export async function requestUrl() { throw new Error('No networking in the test'); }
