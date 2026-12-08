# Travel OS

Travel OS 是一个以 Obsidian Vault 为资料库的旅行规划插件。旅行、每日行程、路线、住宿、景点、美食和预算均保存为本地笔记。简体中文界面，面向 Windows、macOS、iOS 和 Android，要求 Obsidian 1.11.4 或更新版本。

## 功能

- 旅行控制台包含进行中的旅行、档案、最近访问、日期日历、预算和攻略搜索。
- 每日行程按日期查阅、前后切换和复制，通过稳定 ID 关联路线、住宿、景点与美食。景点顺序可编辑。
- 管理自驾距离、预计时间、收费、途经地点、服务区和风险。离线显示本地路线示意。高德有坐标时提供路径规划，无坐标时打开目的地搜索。百度提供名称路线查询。手机可以尝试调起已安装的地图 App。
- 保存住宿、景点和城市美食。住宿与美食支持收藏。开放状态保留手动核查标识。图片可通过表单导入 Vault。
- 预算及实际支出按分类和币种汇总，分别显示总预算与分类预算。没有汇率换算。按区间估算时填写上下限。
- 用户触发后可查询天气、开放与道路信息，也可用 AI 分析行程并保存本地建议草稿。

## 安装

1. 在 Obsidian 设置中启用社区插件，搜索并安装 **BRAT**。
2. 打开 BRAT 设置，选择 **Add beta plugin**，输入 `w3330442790-sys/travel-os`。首发标签为 `0.1.0`。
3. 启用 **Travel OS**。点指南针图标或在命令面板选择 **Travel OS: 打开旅行控制台**。

也可从 [Releases](https://github.com/w3330442790-sys/travel-os/releases) 下载 `manifest.json`、`main.js` 和 `styles.css`，放进 Vault 的 `.obsidian/plugins/travel-os/`，再重新加载 Obsidian 并启用 Travel OS。移动端可先通过文件管理器复制插件，或使用 BRAT 安装。

## 数据、同步和备份

- 默认目录为 `Travel OS/Trips/`。每条记录是一个 Markdown 文件，含可查询的 YAML 属性、人可读摘要、结构化 JSON 管理区和自由笔记。
- 界面编辑会更新管理区和生成的 YAML 属性，并保留自由笔记。手工维护结构化字段时请同步更新 JSON 和对应 YAML。避免删除记录标识及管理区边界。
- Obsidian Sync 可同步这些 Vault 文件和附件。密钥存入 Obsidian 密钥存储。住宿订单编号和状态留在当前设备的本地存储，备份时不会复制这些字段。
- 移动或重命名笔记时插件按 ID 重新查找。Obsidian 的重命名链接功能负责更新普通 Wiki 链接。删除关联笔记后界面显示缺失。重名路径不会覆盖。检测到同 ID 副本后，控制台显示问题并保留副本，请检查、合并或移出副本。
- 控制台的 **备份** 将笔记、发现的图片、附件和缓存按 Vault 相对路径复制到 `Travel OS/Backups/`。复制该文件夹到自己的备份位置，以便独立恢复。旅行页面的 **导出攻略** 会生成合并的 Markdown。
- 如果 Vault 本身使用 Git，请确保旅行目录和个人照片不被提交。插件仓库只发布程序。需要跨设备同步的是 Vault 资料，BRAT 负责更新插件程序。
- 卸载插件后，仍可直接阅读 Markdown、使用 Wiki 链接，并查看已保存的本地附件。
- 日历日期和旅行倒计时使用 Asia/Shanghai 时区。

## 在线服务

默认离线。只有点击查询、地图链接或发送按钮时，才打开外部服务。地图链接会提供搜索关键词或路线端点。地图瓦片不由插件下载或缓存。

在 Travel OS 设置中填写完整的 HTTPS Chat Completions URL、模型 ID 及可选 Bearer API Key。发送前在 AI 页面选择任务和范围。插件可发送日期、计划、规划路线、景点名称、已存天气摘要和预算分析所需的分类金额。AI 内容作为建议显示，可手动保存。住宿订单字段不会加入请求。

天气、景点开放和道路信息使用可选的 HTTPS POST 接口。天气使用单独配置的服务，景点开放与道路使用同一信息服务，服务方应使用真实数据来源返回结果。以下是请求示例：

```json
{"kind":"attractions","date":"2032-06-15","destination":"示例城市","subjects":["示例景点"]}
```

`kind` 可为 `weather`、`attractions` 或 `roads`。响应格式：

```json
{
  "summary": "数据来源给出的摘要",
  "source": "提供方名称及原始页面链接",
  "observedAt": "2026-01-01T09:00:00+08:00",
  "warnings": ["需复核的风险提示"],
  "entries": [{"name":"示例景点","status":"待核实","details":"开放日期需关注官方公告"}]
}
```

`summary` 和 `source` 为必填。插件记录实际请求时间。再次打开时显示上次成功查询及时间，失败不会清空原缓存。没有配置服务时可编辑行程与景点笔记手工填写。请求不会自动执行。

## 开发与发布

要求 Node.js 24。运行 `npm ci`、`npm test`、`npm run check:version` 和 `npm run package`。安装文件生成在 `dist/travel-os/`。

更新 `manifest.json`、`versions.json`、`package.json` 与锁文件中的版本，提交构建后的 `main.js`，再推送与 manifest 一致的 SemVer 标签，例如 `0.1.0`。GitHub Actions 在标签上重新运行测试与构建，并为 Release 上传 BRAT 文件。
