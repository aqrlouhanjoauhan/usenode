# usenode-mcp

**UseNode MCP** turns your local Node.js environment into a safe, beginner-friendly single-file script workshop—built for non-technical users who installed Node.js for MCP and want to unlock its power through plain language.

## Features

- **Batch Import & Session Task List:** Paste one or multiple local folder paths at once. UseNode inspects every folder:
  - Existing projects (`package.json`, `index.js`, or `usenode.json`) are **automatically added to the current session's in-memory task list** without overwriting your code.
  - Empty folders can be initialized as a new project.
  - The task list lives in memory for the current session and clears automatically when the session ends.
- **Wish-Based Single-File Scripting:** Describe any small automation task in plain language. UseNode generates a clean single-file `index.js` and keeps a dedicated `usenode.json` metadata file inside each project folder so AI can easily understand and resume work later.
- **Local Dependencies Only:** Any required npm packages are installed strictly inside that project's folder—never globally. Delete the folder anytime and it leaves zero junk behind or affects any existing functions on your computer.
- **Plain-Language Code Translation & Risk Self-Review:** Before running new or updated code, UseNode runs a lightweight static risk radar (file operations, system commands/registry, network requests, dynamic execution, external paths/env vars). The AI translates the code into plain language and highlights every flagged item for your confirmation—reminding rather than blindly blocking.
- **Natural-Language Execution:** Once approved, simply give your input data in plain language. The AI automatically converts your intent into script arguments, runs it in an isolated OS subprocess (no open local ports, automatic timeouts, truncated logs), and prints the results right back in chat.
- **Multi-Project Chaining:** Batch-import multiple project folders into your session task list and let the AI chain them together—passing the output of one tool directly as the input to another.
- **Small Tools Only:** Strictly focused on lightweight single-file scripts (up to 1,000 lines). Large or multi-module applications are politely declined in favor of dedicated coding workflows.

## Installation

Add `usenode-mcp` to your MCP client configuration (Claude Desktop, Cursor, Cherry Studio, Windsurf, etc.):

```json
{
  "mcpServers": {
    "usenode": {
      "command": "npx",
      "args": ["-y", "usenode-mcp"]
    }
  }
}
```

## Available Tools

| Tool | Purpose |
| --- | --- |
| `project_list` | List all local tool tasks loaded in the current session (in-memory only). |
| `folder_inspect` | Inspect one or multiple pasted folder paths. Auto-adds existing projects to the session task list and prevents overwriting. |
| `project_create` | Initialize a new single-file project (`package.json`, `index.js`, `usenode.json`) in an empty folder. |
| `project_remove` | Remove a task from the current session list without deleting local files. |
| `project_install` | Install npm packages locally inside a project folder (never globally). |
| `project_write_and_scan` | Write/update `index.js`, update `usenode.json`, and run the static risk scan before asking for confirmation. |
| `project_run` | Run `index.js` in an isolated subprocess with AI-translated arguments and return captured output. |

## Data Storage & Cleanup

- The task list lives strictly in memory for the current session—simply paste one or more folder paths whenever you want to load tools back in.
- Each tool's code, dependencies, and `usenode.json` live entirely inside the folder you chose. Delete the folder anytime to remove it cleanly with zero impact on the rest of your computer.

## Links

- Website: [https://usenode.pages.dev/](https://usenode.pages.dev/)
- GitHub: [https://github.com/aqrlouhanjoauhan/usenode](https://github.com/aqrlouhanjoauhan/usenode)
- npm: [https://www.npmjs.com/package/usenode-mcp](https://www.npmjs.com/package/usenode-mcp)

## License

This project is open source and licensed under the [MIT License](./LICENSE) © 2026 UseNode.

You are free to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the software under the terms of the license. The software is provided "as is", without warranty of any kind.