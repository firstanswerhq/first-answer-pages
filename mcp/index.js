/**
 * mcp/index.js: a pointer, not code. Nothing imports this file.
 *
 * The Model Context Protocol endpoint is built and is served by the main Express server at `POST /mcp`:
 * the route is in server/routes/mcp.js and the JSON-RPC handling and the three tools are in server/lib/mcp.js
 * (see "Agent-ready: MCP (`/mcp`) and WebMCP" in the README). This folder is kept for a stand-alone entry point,
 * should one ever be needed.
 */
