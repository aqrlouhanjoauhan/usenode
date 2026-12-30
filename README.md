# UseNode

> Turn your idle local Node.js into a safe, wish-based mini-tool workshop.

You probably installed **Node.js** just to run MCP servers. If you're not a programmer, it's been sitting quietly on your computer ever since—and you're missing out on what it can actually do.

**UseNode** solves that. No coding background required, no terminal commands to memorize. Just describe the small task you want in plain language, and the AI builds, explains, and runs it for you locally.

## Quick Start

Add this to your MCP client configuration (Claude Desktop, Cursor, Cherry Studio, Windsurf, etc.):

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

> **Local development:** If you cloned this repository and haven't used the npm package yet, point `command` to `"node"` and `args` to `["/path/to/usenode/mcp/src/index.js"]`.

## Key Ideas

- **Wish-based coding:** Tell the AI what you need in everyday language—no programming skills required.
- **Zero junk left behind:** Every tool lives inside a folder you choose. Delete the folder anytime, and it leaves no junk files behind or affects anything else on your computer.
- **Plain-language review:** Before anything runs, the AI explains what the script does and points out any sensitive actions.
- **Natural-language input & chaining:** Just provide your inputs in chat, get results directly, and even chain multiple small tools together.

## Links

- Website: [https://usenode.pages.dev/](https://usenode.pages.dev/)
- MCP Documentation: [`mcp/README.md`](./mcp/README.md)

## License

This project is open source and licensed under the [MIT License](../LICENSE) © 2026 UseNode.

You are free to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the software under the terms of the license. The software is provided "as is", without warranty of any kind.