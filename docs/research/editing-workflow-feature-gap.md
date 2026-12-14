# Editing workflow feature-gap comparison

Reviewed 2026-12-01. This compares the current Mojian renderer/runtime source with target desktop Markdown editing workflows.

## Existing overlap

Mojian already has WYSIWYG and source editing, workspace files/search, a heading outline, tables, task lists, math, Mermaid, focus/typewriter modes, document themes, and HTML/PDF/DOCX export. See the [editor extensions](../../src/renderer/src/components/MarkdownEditor.tsx#L592), [workspace and outline UI](../../src/renderer/src/App.tsx#L1381), and [export implementation](../../src/renderer/src/App.tsx#L792). These are not gaps.

## Highest-confidence candidates

1. **Image asset lifecycle.** Mojian copies a dropped local image into the workspace `assets` folder and offers image preview or copying its Markdown reference from the image context menu ([App.tsx](../../src/renderer/src/App.tsx#L836), [MarkdownEditor.tsx](../../src/renderer/src/components/MarkdownEditor.tsx#L990)). Desktop Markdown editors commonly offer configurable copy/upload/TextBundle behavior, image sizing and metadata edits, bulk move/upload, and cleanup of unused assets. A focused candidate is image resizing plus an asset inventory/cleanup workflow.

2. **Export formats and profiles.** Mojian's document export handler accepts only `html`, `pdf`, and `docx` ([App.tsx](../../src/renderer/src/App.tsx#L792)). Additional common targets include built-in HTML without styles and whole-document image export, plus Pandoc formats such as EPUB, ODT, RTF, and LaTeX and configurable export profiles. A focused candidate is adding image export or user-configurable export profiles; Pandoc formats are a larger follow-on.

3. **Move sections from the outline.** Mojian's outline supports heading navigation and collapsing/expanding subsections; its heading row is a click action, with no drag/reorder behavior in the component ([Outline.tsx](../../src/renderer/src/components/Outline.tsx#L70)). Dragging a heading in the outline to move its whole section is a high-value workflow. A focused candidate is section reordering from the outline.

## Smaller gap

Mojian's table controls cover row/column insertion and deletion, cell merge/split, and header-row toggling ([MarkdownEditor.tsx](../../src/renderer/src/components/MarkdownEditor.tsx#L905)). I found no exposed column-alignment or “prettify source” action, both of which are common table-editing capabilities.

## Uncertainty

Beta-documented features in external references should not be treated as parity requirements without explicit confirmation. I did not assume that features absent from Mojian's visible source are impossible through every external workflow.
