use serde_json::json;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Emitter, Manager, Runtime};

pub fn build_app_menu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let file_menu = Submenu::with_items(
        app,
        "文件",
        true,
        &[
            &MenuItem::with_id(app, "file.new", "新建", true, Some("CmdOrCtrl+N"))?,
            &MenuItem::with_id(app, "file.open", "打开文件…", true, Some("CmdOrCtrl+O"))?,
            &MenuItem::with_id(app, "file.openFolder", "打开工作区…", true, Some("CmdOrCtrl+Shift+O"))?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "file.save", "保存", true, Some("CmdOrCtrl+S"))?,
            &MenuItem::with_id(app, "file.saveAs", "另存为…", true, Some("CmdOrCtrl+Shift+S"))?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "file.exportHtml", "导出 HTML…", true, None::<&str>)?,
            &MenuItem::with_id(app, "file.exportUnstyledHtml", "导出无样式 HTML…", true, None::<&str>)?,
            &MenuItem::with_id(app, "file.exportPdf", "导出 PDF…", true, None::<&str>)?,
            &MenuItem::with_id(app, "file.exportDocx", "导出 Word (.docx)…", true, None::<&str>)?,
            &MenuItem::with_id(app, "file.exportPng", "导出 PNG…", true, None::<&str>)?,
            &MenuItem::with_id(app, "file.print", "打印…", true, Some("CmdOrCtrl+P"))?,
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
            &PredefinedMenuItem::paste(app, Some("粘贴"))?,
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
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "paragraph.table", "插入表格", true, None::<&str>)?,
            &MenuItem::with_id(app, "paragraph.bulletList", "无序列表", true, Some("CmdOrCtrl+Shift+8"))?,
            &MenuItem::with_id(app, "paragraph.orderedList", "有序列表", true, Some("CmdOrCtrl+Shift+7"))?,
            &MenuItem::with_id(app, "paragraph.taskList", "任务列表", true, Some("CmdOrCtrl+Shift+9"))?,
            &MenuItem::with_id(app, "paragraph.blockquote", "引用块", true, Some("CmdOrCtrl+Shift+Q"))?,
            &MenuItem::with_id(app, "paragraph.codeBlock", "代码块", true, Some("CmdOrCtrl+Shift+K"))?,
            &MenuItem::with_id(app, "paragraph.horizontalRule", "分割线", true, None::<&str>)?,
        ],
    )?;

    let format_menu = Submenu::with_items(
        app,
        "格式",
        true,
        &[
            &MenuItem::with_id(app, "format.bold", "加粗", true, Some("CmdOrCtrl+B"))?,
            &MenuItem::with_id(app, "format.italic", "斜体", true, Some("CmdOrCtrl+I"))?,
            &MenuItem::with_id(app, "format.strike", "删除线", true, Some("CmdOrCtrl+Shift+X"))?,
            &MenuItem::with_id(app, "format.inlineCode", "行内代码", true, None::<&str>)?,
        ],
    )?;

    let view_menu = Submenu::with_items(
        app,
        "视图",
        true,
        &[
            &MenuItem::with_id(app, "view.toggleSidebar", "显示/隐藏侧栏", true, Some("CmdOrCtrl+Shift+L"))?,
            &MenuItem::with_id(app, "view.toggleOutline", "大纲面板", true, None::<&str>)?,
            &MenuItem::with_id(app, "view.toggleSource", "源码模式", true, Some("CmdOrCtrl+/"))?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "view.toggleFocus", "专注模式", true, Some("F8"))?,
            &MenuItem::with_id(app, "view.toggleTypewriter", "打字机模式", true, Some("F9"))?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "view.zoomIn", "放大", true, Some("CmdOrCtrl+="))?,
            &MenuItem::with_id(app, "view.zoomOut", "缩小", true, Some("CmdOrCtrl+-"))?,
            &MenuItem::with_id(app, "view.resetZoom", "重置缩放", true, None::<&str>)?,
        ],
    )?;

    let theme_menu = Submenu::with_items(
        app,
        "主题",
        true,
        &[
            &MenuItem::with_id(app, "theme:github", "GitHub", true, None::<&str>)?,
            &MenuItem::with_id(app, "theme:newsprint", "Newsprint", true, None::<&str>)?,
            &MenuItem::with_id(app, "theme:night", "Night", true, None::<&str>)?,
            &MenuItem::with_id(app, "theme:pixyll", "Pixyll", true, None::<&str>)?,
            &MenuItem::with_id(app, "theme:gothic", "Gothic", true, None::<&str>)?,
            &MenuItem::with_id(app, "theme:whitey", "Whitey", true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "settings.openTheme", "主题设置与导入…", true, None::<&str>)?,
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
            &MenuItem::with_id(app, "settings.open", "首选项与设置…", true, Some("CmdOrCtrl+,"))?,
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
