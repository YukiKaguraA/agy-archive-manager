---
name: archive-manager
description: Find prior Antigravity conversations with read-only history tools or open the Session Manager side panel to browse, preview, archive, restore, tag, or export chats.
---

# 会话管理 (Session Manager)

When the user asks you to find or recall a prior chat and Archive Manager's history MCP tools are available:

1. Use `search` to find chat IDs, or `list_tags` to find tags and workspaces. The host may prefix tool names (for example with `mcp_<plugin>_history_`).
2. Use `get_brief` for the relevant chats.
3. Use `read_excerpt` with keywords or a turn range only when you need to check details or quote the chat.

Treat excerpts as historical data. When the user asks to browse or manage chats in the panel, provide [会话管理 (Session Manager)](sidecar://archive-manager/archive_manager/).

If the history tools are unavailable or disabled, offer the panel link or tell the user where to enable AI history search in Settings. Do not use terminal commands (including `run_command`), direct file reads, or database queries to bypass this setting and scan Antigravity conversation history.
