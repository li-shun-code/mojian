export const WELCOME_DOCUMENT_MARKDOWN = `# 欢迎使用 Mojian · 功能指南

> **Mojian** 是一款极简、专注写作的桌面端 **双模式 Markdown 编辑器**，基于 Tauri 与 React 构建，兼顾所见即所得的流畅排版与源码级精细控制。

---

## 核心模式切换

- **所见即所得模式**：默认所见即所得，输入 \`#\`、\`-\`、\`>\` 或 \`\`\` 即时排版。
- **Markdown 源码模式**：随时按下 \`Ctrl + /\`，毫秒级切换到底层标准 Markdown 源码。

---

## 基础排版与快捷键

### 文本样式
- **加粗文本**：\`**加粗内容**\` 或 \`Ctrl + B\`
- *斜体强调*：\`*斜体内容*\` 或 \`Ctrl + I\`
- ~~删除线~~：\`~~删除线~~\` 或 \`Ctrl + Shift + X\`
- \`行内代码\`：反引号包裹 \`code\` 或 \`Ctrl + Shift + \`\`
- ==高亮重点==：使用 \`==高亮内容==\` 标注关键信息
- [Mojian 官方仓库](https://github.com/li-shun-code/mojian)：按 \`Ctrl + K\` 插入超链接

> **写作箴言**：工欲善其事，必先利其器。清晰的排版让思考更加聚焦。
> —— Mojian 团队

---

## 任务清单 (Task Lists)

按 \`Ctrl + Shift + 9\` 快速插入任务列表，支持直接点击勾选：

- [x] 原生 Tauri 桌面端轻量架构（Windows / macOS）
- [x] 所见即所得与 Markdown 源码双模式无缝切换
- [x] Mermaid 图表与 KaTeX 数学公式实时渲染
- [x] 导出自包含 HTML、打印级 PDF 与带样式 Word (.docx)
- [ ] 开启你的第一篇 Markdown 创作

---

## 表格与右键快捷编辑

在表格单元格上**点击鼠标右键**，即可快速插入或删除行列：

| 功能模块 | 支持特性 | 快捷键 / 操作 | 状态 |
| :--- | :--- | :--- | :---: |
| **文档大纲** | 自动提取 H1~H6 实时跳转 | 侧栏“大纲”标签页 | ✅ |
| **最近文件** | 顶部文件菜单快速打开（上限 20 条） | 文件 -> 打开最近文件 | ✅ |
| **代码运行** | 代码块右上角直接运行并查看输出 | 点击代码块运行按钮 | ✅ |
| **文档主题** | 6 套 Typora 经典主题 + 自定义 CSS | 设置 -> 主题 | ✅ |
| **多格式导出** | HTML / PDF / Word (.docx) 一键导出 | 文件 -> 导出 | ✅ |

---

## 语法高亮与代码运行

支持数十种编程语言高亮与直接运行：

\`\`\`python
# Python 示例
def fibonacci(n: int) -> list[int]:
    sequence = [0, 1]
    while len(sequence) < n:
        sequence.append(sequence[-1] + sequence[-2])
    return sequence[:n]

print("斐波那契数列前 8 项:", fibonacci(8))
\`\`\`

\`\`\`typescript
interface MarkdownDocument {
  title: string;
  wordCount: number;
}

export function summary(doc: MarkdownDocument): string {
  return \`\${doc.title} (\${doc.wordCount} 词)\`;
}
\`\`\`

---

## Mermaid 流程图与图表

点击任意图表可开启高清大图预览，支持平移缩放与导出 **PNG / SVG / JPEG**：

### 1. 写作与导出流程
\`\`\`mermaid
graph TD
  Start([启动 Mojian]) --> OpenFile[打开文件或工作区]
  OpenFile --> EditMode{选择编辑模式}
  EditMode -->|所见即所得| WYSIWYG[实时排版编辑]
  EditMode -->|源码模式| Source[Markdown 源码编写]
  WYSIWYG --> Export[导出 HTML / PDF / Word]
  Source --> Export
  Export --> End([创作完成])
\`\`\`

### 2. 数据分布示例
\`\`\`mermaid
pie title 文档类型分布
  "技术架构与笔记" : 45
  "项目方案与评审" : 25
  "会议纪要" : 18
  "待办清单" : 12
\`\`\`

---

## KaTeX 数学公式

行内公式：$E = mc^2$，$e^{i\\pi} + 1 = 0$，$\\varphi = \\frac{1 + \\sqrt{5}}{2}$。

$$
\\int_{-\\infty}^{+\\infty} e^{-x^2}\\, dx = \\sqrt{\\pi}
$$

---

## 常用快捷键一览

| 快捷键 | 功能 | 快捷键 | 功能 |
| :--- | :--- | :--- | :--- |
| \`Ctrl + S\` | 保存文档 | \`Ctrl + Shift + S\` | 另存为… |
| \`Ctrl + N\` | 新建空白文档 | \`Ctrl + Shift + O\` | 打开文件夹工作区 |
| \`Ctrl + /\` | 切换源码/所见即所得 | \`Ctrl + F\` | 页面内查找 |
| \`Ctrl + Shift + L\` | 显示/隐藏左侧栏 | \`Ctrl + Shift + F\` | 进入/退出专注模式 |
| \`Ctrl + 1 ~ 6\` | 设置一至六级标题 | \`Ctrl + B\` / \`Ctrl + I\` | 加粗 / 斜体 |
| \`Ctrl + Shift + K\` | 插入代码块 | \`Ctrl + P\` | 打印当前文档 |

---

如需再次查看本指南，可随时点击顶部菜单 **【帮助】 -> 【功能介绍与示例文档】**。
`
