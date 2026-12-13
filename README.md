# Feishu to Zotero · 飞书思维导图迁移

[下载 Zotero 10 插件和 Python 脚本 / Download](https://github.com/HUANGWennan/feishu-to-zotero/releases/tag/v0.1.0)

将多张飞书思维导图转成 Zotero 原生独立笔记。每张图保留原件链接、节点层级、备注和 PNG/JPEG 图片。标题使用 H2–H6，更深层级使用嵌套列表。导入的笔记带有「大纲编辑」标签，可配合 [Zotero Outline Keys](https://github.com/HUANGWennan/zotero-outline-keys) 编辑。

## 首次导入

1. 备份文库。下载本版 XPI 和 prepare.py。在 Zotero 的工具 → 插件中从文件安装 XPI。准备 Python 3.9+ 和已登录的 lark-cli，确认当前账号可以读取导图和下载图片。
2. 在仓库外新建私有文件 maps.json。按下面的格式填写标题和真实导图链接。仅支持直接的 /mindnotes/ 链接，请先把知识库链接转换为导图地址。

```json
[
  {"title":"示例一","url":"https://example.feishu.cn/mindnotes/ExampleMindnote0000"},
  {"title":"示例二","url":"https://example.feishu.cn/mindnotes/ExampleMindnote0001"}
]
```

3. 在脚本所在目录运行以下命令。可追加 --profile NAME 指定已配置的账号，或用 --cli 指定可执行文件的绝对路径。默认按用户身份读取。输出目录须可写。

```sh
python3 prepare.py maps.json "$HOME/FeishuBatch01" --fetch
```

4. 核对命令输出的数量及 batch.json。先在测试分类导入少量数据。在「我的文库」中选中目标分类，点击工具 → 飞书导图导入，粘贴命令输出的文件夹绝对路径并确认。仅导入自己生成的可信批次。
5. 检查笔记、原图链接、嵌入图片与 report.json。原文件不变。相同目录下的 completed.json 记录已完成的笔记，再次导入到同一分类会跳过它们。请保留该文件。新建批次不跨目录去重。如果导入中断，检查标记 pending 的条目和目标文库，避免重复导入。导入不覆盖已有笔记，也不会自动回滚部分成功的批次。

## 离线使用与限制

不传 --fetch 时只读取本地文件。在批次目录放置 maps/导图ID.json（含 nodes 数组的 API data 对象）及 media/图片ID（无扩展名）。不支持的图片、缺失媒体或不可达节点会阻止生成完整批次。单图限 16 MiB，单篇笔记 HTML 限 900,000 个字符。复杂样式、布局及公式可能需要手动调整。

批次含私有原文、链接、图片及文库标识，请放在仓库外。使用 --fetch 会访问飞书。Zotero 若开启同步，导入内容可能同步到账户。插件仅在通过菜单确认时导入。

## English

Create a private JSON inventory as shown above. Use Python 3.9+ and an authenticated lark-cli with access to the maps and media. Run the command above, then select a personal collection in Zotero 10. Choose Tools → Import Feishu mindnotes and paste the absolute path printed by the script. Use only trusted batches. Back up first. If sync is on, your notes and images may sync.

For offline use, omit --fetch and supply maps/ID.json with a nodes array and media/ID files in the batch directory. Keep completed.json for repeat detection within the batch. Review partial failures manually. Import creates standalone notes, not a continuous sync. Private data stays outside this repository.

## Tests and packaging

```sh
python3 test_prepare.py
node test-headless.cjs
cd addon && zip -X ../feishu-to-zotero-0.1.0.xpi manifest.json bootstrap.js
```

The second test uses Node.js and the standard macOS Zotero installation in a disposable profile with sync disabled. It verifies two synthetic maps, embedded images, math, hierarchy, and a second import. The live download path requires your own authorized CLI session.
