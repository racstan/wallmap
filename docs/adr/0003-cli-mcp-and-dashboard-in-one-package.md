# CLI, MCP server and web dashboard in one package; no AI inside

One `wallmap` npm package gives the CLI, the MCP server (`wallmap mcp`) and a local web dashboard (`wallmap open`), following Lineage and Progressor. An AI works on Walls only from outside, through MCP or the CLI; the app contains no AI features. Because an AI can change anything, every Change records who made it and can be undone, and an open dashboard updates live. Desktop (a Tauri window around the dashboard, as Progressor does) and phone use (the dashboard installed from the browser) come later and add no second data store.
