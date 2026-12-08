import { type App, PluginSettingTab, Setting } from 'obsidian';
import type TravelOS from './main.ts';
import { hasSecret, setSecret, type ServiceKey, type Services } from './services.ts';

export class TravelSettings extends PluginSettingTab {
  constructor(app: App, private readonly plugin: TravelOS) { super(app, plugin); }

  display(): void {
    const el = this.containerEl;
    el.empty();
    new Setting(el).setName('Travel OS 在线服务').setHeading();
    el.createEl('p', { text: '默认离线。点击查询或发送后，Travel OS 才会访问配置的服务。密钥使用 Obsidian 密钥存储。' });
    this.setting('aiUrl', 'AI 请求地址', '填写完整的 HTTPS Chat Completions 地址');
    this.setting('aiModel', 'AI 模型', '填写服务提供方支持的模型 ID');
    this.secret('ai', 'AI API Key');
    this.setting('weatherUrl', '天气查询地址', '支持 Travel OS 查询格式的 HTTPS POST 地址');
    this.secret('weather', '天气令牌');
    this.setting('infoUrl', '景点与道路查询地址', '支持 Travel OS 查询格式的 HTTPS POST 地址');
    this.secret('info', '信息查询令牌');
  }

  private setting(key: keyof Services, name: string, description: string): void {
    new Setting(this.containerEl).setName(name).setDesc(description).addText(input => input
      .setValue(this.plugin.settings[key])
      .onChange(value => this.plugin.configure(key, value)));
  }

  private secret(kind: ServiceKey, name: string): void {
    new Setting(this.containerEl).setName(name).addText(input => {
      input.inputEl.type = 'password';
      input.inputEl.autocomplete = 'new-password';
      input.setPlaceholder(hasSecret(this.app, kind) ? '已设置，输入可替换' : '留空可匿名访问');
      input.onChange(value => { if (value.trim()) setSecret(this.app, kind, value); });
    }).addButton(button => button.setButtonText('清除').onClick(() => {
      setSecret(this.app, kind, '');
      this.display();
    }));
  }
}
