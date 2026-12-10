use serde_json::json;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Emitter, Manager, Runtime};

pub fn build_app_menu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let export_submenu = Submenu::with_items(
        app,
        "导出",
        true,
        &[
            &MenuItem::with_id(app, "file.exportPdf", "PDF…", true, None::<&str>)?,
            &MenuItem::with_id(app, "file.exportHtml", "HTML…", true, None::<&str>)?,
            &MenuItem::with_id(app, "file.exportUnstyledHtml", "HTML (无样式)…", true, None::<&str>)?,
            &MenuItem::with_id(app, "file.exportDocx", "Word (.docx)…", true, None::<&str>)?,
            &MenuItem::with_id(app, "file.exportPng", "长图 (.png)…", true, None::<&str>)?,
        ],
    )?;

    let file_menu = Submenu::with_items(
        app,
        "文件",
        true,
        &[
            &MenuItem::with_id(app, "file.new", "新建", true, Some("CmdOrCtrl+N"))?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "file.open", "打开…", true, Some("CmdOrCtrl+O"))?,
            &MenuItem::with_id(app, "file.openFolder", "打开文件夹…", true, Some("CmdOrCtrl+Shift+O"))?,
            &MenuItem::with_id(app, "file.quickOpen", "快速打开 / 最近文件…", true, Some("CmdOrCtrl+Shift+P"))?,
            &MenuItem::with_id(app, "file.revealInFolder", "在文件管理器中显示", true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "file.save", "保存", true, Some("CmdOrCtrl+S"))?,
            &MenuItem::with_id(app, "file.saveAs", "另存为…", true, Some("CmdOrCtrl+Shift+S"))?,
            &PredefinedMenuItem::separator(app)?,
            &export_submenu,
            &MenuItem::with_id(app, "file.print", "打印…", true, Some("CmdOrCtrl+P"))?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "settings.open", "偏好设置…", true, Some("CmdOrCtrl+,"))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::quit(app, Some("退出"))?,
        ],
    )?;

    let edit_menu = Submenu::with_items(
        app,
        "编辑",
        true,
        &[
            &PredefinedMenuItem::undo(app, Some("撤销"))?,
            &PredefinedMenuItem::redo(app, Some("重做"))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::cut(app, Some("剪切"))?,
            &PredefinedMenuItem::copy(app, Some("复制"))?,
            &MenuItem::with_id(app, "edit.copyAsMarkdown", "复制为 Markdown", true, None::<&str>)?,
            &MenuItem::with_id(app, "edit.copyAsHtml", "复制为 HTML 代码", true, None::<&str>)?,
            &PredefinedMenuItem::paste(app, Some("粘贴"))?,
            &MenuItem::with_id(app, "edit.pastePlainText", "粘贴为纯文本", true, Some("CmdOrCtrl+Shift+V"))?,
            &PredefinedMenuItem::select_all(app, Some("全选"))?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "edit.find", "查找…", true, Some("CmdOrCtrl+F"))?,
            &MenuItem::with_id(app, "edit.replace", "替换…", true, Some("CmdOrCtrl+H"))?,
            &MenuItem::with_id(app, "edit.searchWorkspace", "工作区搜索…", true, Some("CmdOrCtrl+Shift+F"))?,
        ],
    )?;

    let paragraph_menu = Submenu::with_items(
        app,
        "段落",
        true,
        &[
            &MenuItem::with_id(app, "paragraph.heading1", "一级标题", true, Some("CmdOrCtrl+1"))?,
            &MenuItem::with_id(app, "paragraph.heading2", "二级标题", true, Some("CmdOrCtrl+2"))?,
            &MenuItem::with_id(app, "paragraph.heading3", "三级标题", true, Some("CmdOrCtrl+3"))?,
            &MenuItem::with_id(app, "paragraph.heading4", "四级标题", true, Some("CmdOrCtrl+4"))?,
            &MenuItem::with_id(app, "paragraph.heading5", "五级标题", true, Some("CmdOrCtrl+5"))?,
            &MenuItem::with_id(app, "paragraph.heading6", "六级标题", true, Some("CmdOrCtrl+6"))?,
            &MenuItem::with_id(app, "paragraph.paragraph", "段落", true, Some("CmdOrCtrl+0"))?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "paragraph.increaseHeading", "提升标题级别", true, Some("CmdOrCtrl+]"))?,
            &MenuItem::with_id(app, "paragraph.decreaseHeading", "降低标题级别", true, Some("CmdOrCtrl+["))?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "paragraph.table", "表格", true, Some("CmdOrCtrl+T"))?,
            &MenuItem::with_id(app, "paragraph.codeBlock", "代码块", true, Some("CmdOrCtrl+Shift+K"))?,
            &MenuItem::with_id(app, "paragraph.mathBlock", "公式块", true, Some("CmdOrCtrl+Shift+M"))?,
            &MenuItem::with_id(app, "paragraph.blockquote", "引用", true, Some("CmdOrCtrl+Shift+Q"))?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "paragraph.orderedList", "有序列表", true, Some("CmdOrCtrl+Shift+7"))?,
            &MenuItem::with_id(app, "paragraph.bulletList", "无序列表", true, Some("CmdOrCtrl+Shift+8"))?,
            &MenuItem::with_id(app, "paragraph.taskList", "任务列表", true, Some("CmdOrCtrl+Shift+9"))?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "paragraph.horizontalRule", "水平分割线", true, None::<&str>)?,
            &MenuItem::with_id(app, "paragraph.toc", "内容目录 [TOC]", true, None::<&str>)?,
            &MenuItem::with_id(app, "paragraph.yamlFrontMatter", "YAML Front Matter", true, None::<&str>)?,
        ],
    )?;

    let format_menu = Submenu::with_items(
        app,
        "格式",
        true,
        &[
            &MenuItem::with_id(app, "format.bold", "加粗", true, Some("CmdOrCtrl+B"))?,
            &MenuItem::with_id(app, "format.italic", "斜体", true, Some("CmdOrCtrl+I"))?,
            &MenuItem::with_id(app, "format.underline", "下划线", true, Some("CmdOrCtrl+U"))?,
            &MenuItem::with_id(app, "format.inlineCode", "代码", true, Some("CmdOrCtrl+Shift+`"))?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "format.strike", "删除线", true, Some("CmdOrCtrl+Shift+X"))?,
            &MenuItem::with_id(app, "format.highlight", "高亮", true, None::<&str>)?,
            &MenuItem::with_id(app, "format.superscript", "上标", true, None::<&str>)?,
            &MenuItem::with_id(app, "format.subscript", "下标", true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "format.link", "超链接", true, Some("CmdOrCtrl+K"))?,
            &MenuItem::with_id(app, "format.image", "图像", true, Some("CmdOrCtrl+Shift+I"))?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "format.clearFormat", "清除样式", true, Some("CmdOrCtrl+\\"))?,
        ],
    )?;

    let view_menu = Submenu::with_items(
        app,
        "视图",
        true,
        &[
            &MenuItem::with_id(app, "view.toggleSidebar", "显示/隐藏侧边栏", true, Some("CmdOrCtrl+Shift+L"))?,
            &MenuItem::with_id(app, "view.toggleOutline", "大纲", true, Some("CmdOrCtrl+Shift+1"))?,
            &MenuItem::with_id(app, "view.toggleFiles", "文件树", true, Some("CmdOrCtrl+Shift+2"))?,
            &MenuItem::with_id(app, "view.toggleSearch", "文件搜索", true, Some("CmdOrCtrl+Shift+3"))?,
            &MenuItem::with_id(app, "view.toggleAssets", "图片资源", true, Some("CmdOrCtrl+Shift+4"))?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "view.toggleSource", "源代码模式", true, Some("CmdOrCtrl+/"))?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "view.toggleFocus", "专注模式", true, Some("F8"))?,
            &MenuItem::with_id(app, "view.toggleTypewriter", "打字机模式", true, Some("F9"))?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "view.resetZoom", "实际大小", true, Some("CmdOrCtrl+Shift+0"))?,
            &MenuItem::with_id(app, "view.zoomIn", "放大", true, Some("CmdOrCtrl+="))?,
            &MenuItem::with_id(app, "view.zoomOut", "缩小", true, Some("CmdOrCtrl+-"))?,
        ],
    )?;

    let theme_menu = Submenu::with_items(
        app,
        "主题",
        true,
        &[
            &MenuItem::with_id(app, "theme:github", "GitHub", true, None::<&str>)?,
            &MenuItem::with_id(app, "theme:gothic", "Gothic", true, None::<&str>)?,
            &MenuItem::with_id(app, "theme:newsprint", "Newsprint", true, None::<&str>)?,
            &MenuItem::with_id(app, "theme:night", "Night", true, None::<&str>)?,
            &MenuItem::with_id(app, "theme:pixyll", "Pixyll", true, None::<&str>)?,
            &MenuItem::with_id(app, "theme:whitey", "Whitey", true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "settings.openTheme", "打开主题设置与导入…", true, None::<&str>)?,
        ],
    )?;

    let help_menu = Submenu::with_items(
        app,
        "帮助",
        true,
        &[
            &MenuItem::with_id(app, "help.shortcuts", "快捷键参考", true, None::<&str>)?,
            &MenuItem::with_id(app, "help.welcomeDocument", "功能全景指南", true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "settings.open", "偏好设置…", true, Some("CmdOrCtrl+,"))?,
        ],
    )?;

    Menu::with_items(
        app,
        &[
            &file_menu,
            &edit_menu,
            &paragraph_menu,
            &format_menu,
            &view_menu,
            &theme_menu,
            &help_menu,
        ],
    )
}

pub fn handle_menu_event<R: Runtime>(app: &AppHandle<R>, id: &str) {
    if let Some(theme_id) = id.strip_prefix("theme:") {
        if let Some(win) = app.get_webview_window("main") {
            let _ = win.emit("menu-command", json!({ "type": "theme.select", "themeId": theme_id }));
        }
        return;
    }
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.emit("menu-command", id);
    }
}
