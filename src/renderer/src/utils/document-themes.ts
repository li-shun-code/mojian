import { BUILT_IN_DOCUMENT_THEME_OPTIONS, normalizeDocumentThemeId } from '../../../shared/document-theme-options'

export type BuiltInDocumentTheme = {
  id: string
  name: string
  description: string
  swatches: string[]
  css: string
}

const THEME_STYLES: Record<string, string> = {
  github: `
:scope:scope, :scope:scope .tiptap-editor {
  color: rgb(51, 51, 51);
  background: #ffffff;
  font-family: "Open Sans", "Clear Sans", "Helvetica Neue", Helvetica, Arial, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  line-height: 1.6;
}
:scope:scope h1, :scope:scope .tiptap-editor h1,
:scope:scope h2, :scope:scope .tiptap-editor h2,
:scope:scope h3, :scope:scope .tiptap-editor h3,
:scope:scope h4, :scope:scope .tiptap-editor h4,
:scope:scope h5, :scope:scope .tiptap-editor h5,
:scope:scope h6, :scope:scope .tiptap-editor h6 {
  color: rgb(51, 51, 51);
  font-weight: 700;
  line-height: 1.4;
  letter-spacing: 0;
}
:scope:scope h1, :scope:scope .tiptap-editor h1 {
  font-size: 2.25em;
  line-height: 1.2;
  padding-bottom: 0.3em;
  border-bottom: 1px solid #eeeeee;
  margin: 0.67em 0 1rem;
}
:scope:scope h2, :scope:scope .tiptap-editor h2 {
  font-size: 1.75em;
  line-height: 1.225;
  padding-bottom: 0.3em;
  border-bottom: 1px solid #eeeeee;
  margin: 1.2em 0 0.8rem;
}
:scope:scope h3, :scope:scope .tiptap-editor h3 { font-size: 1.5em; line-height: 1.43; margin: 1.1em 0 0.7rem; }
:scope:scope h4, :scope:scope .tiptap-editor h4 { font-size: 1.25em; margin: 1em 0 0.6rem; }
:scope:scope h5, :scope:scope .tiptap-editor h5 { font-size: 1em; margin: 0.9em 0 0.5rem; }
:scope:scope h6, :scope:scope .tiptap-editor h6 { font-size: 1em; color: #777777; margin: 0.9em 0 0.5rem; }
:scope:scope p, :scope:scope .tiptap-editor p { color: rgb(51, 51, 51); margin: 0.8em 0; }
:scope:scope a, :scope:scope .tiptap-editor a { color: #4183c4; text-decoration: none; }
:scope:scope a:hover, :scope:scope .tiptap-editor a:hover { text-decoration: underline; }
:scope:scope blockquote, :scope:scope .tiptap-editor blockquote {
  border-left: 4px solid #dfe2e5;
  padding: 0 15px;
  color: #777777;
  background: transparent;
  border-radius: 0;
}
:scope:scope code, :scope:scope .tiptap-editor code {
  color: rgb(51, 51, 51);
  background: #f3f4f4;
  border: 0;
  border-radius: 3px;
  padding: 0.12em 0.3em;
  font-size: 0.9em;
}
:scope:scope pre, :scope:scope .tiptap-editor pre {
  border: 1px solid #e7eaed;
  border-radius: 3px;
  color: #333333;
  background: #f8f8f8;
  box-shadow: none;
}
:scope:scope pre code, :scope:scope .tiptap-editor pre code {
  background: transparent;
  padding: 0;
}
:scope:scope table, :scope:scope .tiptap-editor table {
  border-radius: 0;
  border: 0;
}
:scope:scope th, :scope:scope .tiptap-editor th {
  background: #ffffff;
  color: rgb(51, 51, 51);
  font-weight: 700;
}
:scope:scope th, :scope:scope .tiptap-editor th,
:scope:scope td, :scope:scope .tiptap-editor td {
  border: 1px solid #dfe2e5;
  padding: 6px 13px;
}
:scope:scope tbody tr:nth-child(2n), :scope:scope .tiptap-editor tbody tr:nth-child(2n) {
  background: #f8f8f8;
}
:scope:scope hr, :scope:scope .tiptap-editor hr {
  height: 2px;
  border: 0;
  background: #e7e7e7;
}
`,
  newsprint: `
:scope:scope, :scope:scope .tiptap-editor {
  color: #1f0909;
  background: #f3f2ee;
  font-family: "PT Serif", Georgia, "Songti SC", "SimSun", serif;
  line-height: 1.55;
}
:scope:scope h1, :scope:scope .tiptap-editor h1,
:scope:scope h2, :scope:scope .tiptap-editor h2,
:scope:scope h3, :scope:scope .tiptap-editor h3,
:scope:scope h4, :scope:scope .tiptap-editor h4,
:scope:scope h5, :scope:scope .tiptap-editor h5,
:scope:scope h6, :scope:scope .tiptap-editor h6 {
  color: #1f0909;
  font-family: "PT Serif", Georgia, "Songti SC", serif;
  font-weight: 400;
}
:scope:scope h1, :scope:scope .tiptap-editor h1 {
  font-size: 2.1em;
  padding-bottom: 0.35em;
  border-bottom: 1px solid #c5c5c5;
  text-align: center;
  font-style: italic;
}
:scope:scope h2, :scope:scope .tiptap-editor h2 { font-size: 1.55em; border-bottom: 0; }
:scope:scope p, :scope:scope .tiptap-editor p { color: #1f0909; }
:scope:scope a, :scope:scope .tiptap-editor a { color: #065588; text-decoration: none; }
:scope:scope a:hover, :scope:scope .tiptap-editor a:hover { text-decoration: underline; }
:scope:scope blockquote, :scope:scope .tiptap-editor blockquote {
  border-left: 3px solid #bababa;
  color: #555555;
  background: transparent;
  font-style: italic;
  border-radius: 0;
}
:scope:scope code, :scope:scope .tiptap-editor code {
  color: #1f0909;
  background: #dadada;
  border: 0;
  border-radius: 2px;
}
:scope:scope pre, :scope:scope .tiptap-editor pre {
  border: 1px solid #d5d4cf;
  border-radius: 2px;
  color: #1f0909;
  background: #eae9e4;
  box-shadow: none;
}
:scope:scope th, :scope:scope .tiptap-editor th,
:scope:scope td, :scope:scope .tiptap-editor td { border: 1px solid #cfceca; padding: 6px 12px; }
:scope:scope th, :scope:scope .tiptap-editor th { background: #e8e7e2; }
`,
  night: `
:scope:scope, :scope:scope .tiptap-editor {
  color: #b8bfc6;
  background: #363b40;
  font-family: "Helvetica Neue", Helvetica, Arial, "PingFang SC", "Microsoft YaHei", sans-serif;
  line-height: 1.6;
  color-scheme: dark;
}
:scope:scope h1, :scope:scope .tiptap-editor h1,
:scope:scope h2, :scope:scope .tiptap-editor h2,
:scope:scope h3, :scope:scope .tiptap-editor h3,
:scope:scope h4, :scope:scope .tiptap-editor h4,
:scope:scope h5, :scope:scope .tiptap-editor h5,
:scope:scope h6, :scope:scope .tiptap-editor h6 {
  color: #dedede;
  font-weight: 600;
}
:scope:scope h1, :scope:scope .tiptap-editor h1 {
  font-size: 2.15em;
  border-bottom: 1px solid #474d54;
  padding-bottom: 0.3em;
}
:scope:scope h2, :scope:scope .tiptap-editor h2 {
  font-size: 1.65em;
  border-bottom: 1px solid #474d54;
  padding-bottom: 0.25em;
}
:scope:scope p, :scope:scope .tiptap-editor p { color: #b8bfc6; }
:scope:scope a, :scope:scope .tiptap-editor a { color: #6dc1e7; text-decoration: none; }
:scope:scope a:hover, :scope:scope .tiptap-editor a:hover { text-decoration: underline; }
:scope:scope blockquote, :scope:scope .tiptap-editor blockquote {
  border-left: 4px solid #5a626a;
  color: #9da5ae;
  background: transparent;
  border-radius: 0;
}
:scope:scope code, :scope:scope .tiptap-editor code {
  color: #e6c07b;
  background: #2b3036;
  border: 0;
  border-radius: 3px;
}
:scope:scope pre, :scope:scope .tiptap-editor pre {
  border: 1px solid #474d54;
  border-radius: 3px;
  color: #d7dae0;
  background: #2d3237;
  box-shadow: none;
}
:scope:scope th, :scope:scope .tiptap-editor th,
:scope:scope td, :scope:scope .tiptap-editor td { border: 1px solid #474d54; padding: 6px 12px; }
:scope:scope th, :scope:scope .tiptap-editor th { background: #2f3439; color: #dedede; }
:scope:scope tbody tr:nth-child(2n), :scope:scope .tiptap-editor tbody tr:nth-child(2n) { background: #3b4046; }
`,
  pixyll: `
:scope:scope, :scope:scope .tiptap-editor {
  color: #333333;
  background: #ffffff;
  font-family: Merriweather, Georgia, "Songti SC", serif;
  line-height: 1.75;
}
:scope:scope h1, :scope:scope .tiptap-editor h1,
:scope:scope h2, :scope:scope .tiptap-editor h2,
:scope:scope h3, :scope:scope .tiptap-editor h3,
:scope:scope h4, :scope:scope .tiptap-editor h4,
:scope:scope h5, :scope:scope .tiptap-editor h5,
:scope:scope h6, :scope:scope .tiptap-editor h6 {
  color: #111111;
  font-family: Lato, "Helvetica Neue", Helvetica, Arial, "PingFang SC", "Microsoft YaHei", sans-serif;
  font-weight: 900;
  line-height: 1.25;
}
:scope:scope h1, :scope:scope .tiptap-editor h1 { font-size: 2.5em; border-bottom: 0; }
:scope:scope h2, :scope:scope .tiptap-editor h2 { font-size: 1.85em; border-bottom: 0; }
:scope:scope p, :scope:scope .tiptap-editor p { color: #333333; }
:scope:scope a, :scope:scope .tiptap-editor a { color: #0076df; text-decoration: none; }
:scope:scope a:hover, :scope:scope .tiptap-editor a:hover { text-decoration: underline; }
:scope:scope blockquote, :scope:scope .tiptap-editor blockquote {
  border-left: 5px solid #7a7a7a;
  color: #555555;
  background: transparent;
  font-style: italic;
  border-radius: 0;
}
:scope:scope code, :scope:scope .tiptap-editor code {
  color: #333333;
  background: #f5f5f5;
  border: 0;
  border-radius: 3px;
}
:scope:scope pre, :scope:scope .tiptap-editor pre {
  border: 1px solid #eaeaea;
  border-radius: 3px;
  color: #333333;
  background: #fafafa;
  box-shadow: none;
}
:scope:scope th, :scope:scope .tiptap-editor th,
:scope:scope td, :scope:scope .tiptap-editor td { border: 0; border-bottom: 1px solid #e0e0e0; padding: 8px 12px; }
:scope:scope th, :scope:scope .tiptap-editor th { background: transparent; border-bottom: 2px solid #cccccc; }
`,
  gothic: `
:scope:scope, :scope:scope .tiptap-editor {
  color: #444444;
  background: #fcfcfc;
  font-family: "Century Gothic", "Avenir Next", "Helvetica Neue", Arial, "PingFang SC", "Microsoft YaHei", sans-serif;
  line-height: 1.65;
}
:scope:scope h1, :scope:scope .tiptap-editor h1,
:scope:scope h2, :scope:scope .tiptap-editor h2,
:scope:scope h3, :scope:scope .tiptap-editor h3,
:scope:scope h4, :scope:scope .tiptap-editor h4,
:scope:scope h5, :scope:scope .tiptap-editor h5,
:scope:scope h6, :scope:scope .tiptap-editor h6 {
  color: #222222;
  font-family: "Century Gothic", "Avenir Next", Arial, "PingFang SC", "Microsoft YaHei", sans-serif;
  font-weight: 400;
  letter-spacing: 0.04em;
  text-align: center;
  text-transform: uppercase;
}
:scope:scope h1, :scope:scope .tiptap-editor h1 { padding-bottom: 0.4em; border-bottom: 1px solid #dadada; }
:scope:scope h2, :scope:scope .tiptap-editor h2 { border-bottom: 0; }
:scope:scope p, :scope:scope .tiptap-editor p { color: #444444; }
:scope:scope a, :scope:scope .tiptap-editor a { color: #467b96; text-decoration: none; }
:scope:scope a:hover, :scope:scope .tiptap-editor a:hover { text-decoration: underline; }
:scope:scope blockquote, :scope:scope .tiptap-editor blockquote {
  border-left: 3px solid #dadada;
  color: #666666;
  background: transparent;
  border-radius: 0;
}
:scope:scope code, :scope:scope .tiptap-editor code { color: #444444; background: #f0f0f0; border: 0; }
:scope:scope pre, :scope:scope .tiptap-editor pre {
  border: 1px solid #e2e2e2;
  border-radius: 2px;
  color: #333333;
  background: #f5f5f5;
  box-shadow: none;
}
:scope:scope th, :scope:scope .tiptap-editor th,
:scope:scope td, :scope:scope .tiptap-editor td { border: 1px solid #dadada; padding: 6px 12px; }
:scope:scope th, :scope:scope .tiptap-editor th { background: #f2f2f2; }
`,
  whitey: `
:scope:scope, :scope:scope .tiptap-editor {
  color: #2e2e2e;
  background: #ffffff;
  font-family: Vollkorn, "Palatino Linotype", Palatino, "Songti SC", Georgia, serif;
  line-height: 1.7;
}
:scope:scope h1, :scope:scope .tiptap-editor h1,
:scope:scope h2, :scope:scope .tiptap-editor h2,
:scope:scope h3, :scope:scope .tiptap-editor h3,
:scope:scope h4, :scope:scope .tiptap-editor h4,
:scope:scope h5, :scope:scope .tiptap-editor h5,
:scope:scope h6, :scope:scope .tiptap-editor h6 {
  color: #222222;
  font-family: Vollkorn, "Palatino Linotype", Palatino, "Songti SC", serif;
  font-weight: 400;
  text-align: center;
}
:scope:scope h1, :scope:scope .tiptap-editor h1 { padding-bottom: 0.4em; border-bottom: 1px solid #d9d9d9; }
:scope:scope h2, :scope:scope .tiptap-editor h2 { border-bottom: 0; }
:scope:scope p, :scope:scope .tiptap-editor p { color: #2e2e2e; text-align: justify; }
:scope:scope a, :scope:scope .tiptap-editor a { color: #3572b0; text-decoration: none; }
:scope:scope a:hover, :scope:scope .tiptap-editor a:hover { text-decoration: underline; }
:scope:scope blockquote, :scope:scope .tiptap-editor blockquote {
  border-left: 3px solid #cccccc;
  color: #666666;
  background: transparent;
  font-style: italic;
  border-radius: 0;
}
:scope:scope code, :scope:scope .tiptap-editor code { color: #333333; background: #f2f2f2; border: 0; }
:scope:scope pre, :scope:scope .tiptap-editor pre {
  border: 1px solid #e0e0e0;
  border-radius: 2px;
  color: #333333;
  background: #f8f8f8;
  box-shadow: none;
}
:scope:scope th, :scope:scope .tiptap-editor th,
:scope:scope td, :scope:scope .tiptap-editor td { border: 1px solid #dedede; padding: 6px 12px; }
:scope:scope th, :scope:scope .tiptap-editor th { background: #f6f6f6; }
`,
}

const THEME_DETAILS: Record<string, { description: string; swatches: string[] }> = {
  github: { description: 'Typora 经典 GitHub 风格', swatches: ['#ffffff', '#333333', '#4183c4'] },
  newsprint: { description: '暖纸色与报刊衬线排版', swatches: ['#f3f2ee', '#1f0909', '#065588'] },
  night: { description: 'Typora 经典深色低光主题', swatches: ['#363b40', '#b8bfc6', '#6dc1e7'] },
  pixyll: { description: '大标题与轻盈长文排版', swatches: ['#ffffff', '#333333', '#0076df'] },
  gothic: { description: '居中大写标题与清晰层次', swatches: ['#fcfcfc', '#444444', '#467b96'] },
  whitey: { description: '书页白与居中衬线标题', swatches: ['#ffffff', '#2e2e2e', '#3572b0'] },
}

export const BUILT_IN_DOCUMENT_THEMES: BuiltInDocumentTheme[] = BUILT_IN_DOCUMENT_THEME_OPTIONS.map((theme) => ({
  ...theme,
  ...THEME_DETAILS[theme.id],
  css: THEME_STYLES[theme.id],
}))

export const DEFAULT_DOCUMENT_THEME_ID = BUILT_IN_DOCUMENT_THEMES[0].id

export function getBuiltInDocumentTheme(themeId: string): BuiltInDocumentTheme | undefined {
  const normalizedId = normalizeDocumentThemeId(themeId)
  return BUILT_IN_DOCUMENT_THEMES.find((theme) => theme.id === normalizedId)
}

export function scopeDocumentThemeCss(css: string, scope = '.mojian-document'): string {
  const cssWithThemeSpecificity = css.replace(/:scope\b/g, ':scope:scope')
  return `@scope (${scope}) {\n${cssWithThemeSpecificity}\n}`
}
