# Roadmap

## Goals

- [/] [Wallmap v0.1: CLI, MCP and dashboard](goals/v01-core.md) ^v01-core
  - outcome: `wallmap` makes and edits Boards of Images (with Backdrops, Placeholder Images, Links, Stacks and undo) from the CLI, from an AI through MCP, and in a live web dashboard that looks like Lineage.
  - restore point: 6dae502c9874487a88cf10591832fcc33c6ea7ab
  - check: Run `npm link` in C:\Programming\wallmap, then `wallmap new test` and `wallmap open`
  - check: Type a Caption in the bottom box to add a Placeholder Image, drag from its edge to another to draw a Link
  - check: Drop a picture from your desktop onto the Board, then press Ctrl+Z
  - waiting on: hand tests
  - added: 2026-12-15T14:34:21.718Z by AI
  - updated: 2026-12-15T14:55:38.032Z by AI
- [/] [Lineage-style dashboard UI](goals/lineage-ui.md) ^lineage-ui
  - outcome: Wallmap's dashboard looks and works like Lineage's: header with search, theme toggle, settings gear and sponsor button; Settings sheet (You / This Board) shared with the CLI; Lineage-style home page, History sheet, Image side panel, empty and stopped screens.
  - claimed by: s-85d0f0 (pid 23960) on homepc since 2026-12-15T15:09:04.373Z
  - added: 2026-12-15T15:09:04.369Z by AI
  - updated: 2026-12-15T15:09:04.373Z by AI

## Standing Instructions

- Don't run CI for every commit; run it only when we are going to publish a release (v* tag or a manual run). ^s1
