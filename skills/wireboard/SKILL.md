---
name: wireboard
description: Use ONLY when the user explicitly asks to visualize or explain architecture, class dependencies, or a flow involving external services (Customer.io, Firebase, webhooks) on the WireBoard canvas. Do not use for normal coding tasks.
---

# WireBoard

The canvas already tracks files automatically (zero tokens). Only act on explicit requests.

## Tools
- `open_blueprint_canvas` — opens the canvas. Optional `focus`: a class name to center.
- `render_explanation_flow` — draws an explanatory flow on top of the canvas.
- `send_agent_toast` — short message to the canvas corner (max ~120 chars).

## Rules
1. Open the canvas first if the user has not seen it this session.
2. Build flows from real code you have already read. Never invent classes.
3. Use `kind: EXTERNAL_SERVICE` or `WEBHOOK` for third-party systems; `SERVICE` for internal glue.
4. `from` / `to` accept a flow node `id` or the exact name of an existing class.
5. Keep flows small: 3-10 nodes, one-line `description` each, labels like `POST /events`.
6. After rendering, answer in one or two sentences. The diagram carries the detail.
7. Use a toast for progress or a pointer ("Check UserModule"), never for long text.
