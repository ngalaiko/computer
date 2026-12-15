local function checked(value, err)
  if err ~= nil then error(err, 0) end
  if value == nil then error("Rex returned no result", 0) end
  return value
end

rex.action{
  name = "process_start",
  title = "Start background process",
  description = "Run a command in a minimized pane in the selected tab without taking focus.",
  args = {
    label = "string",
    cwd = "string",
    command = "array",
    owner_id = "string?",
  },
  run = function(ctx, args)
    if not ctx.session_id or not ctx.block_id then
      error("Select a Rex session and anchor pane", 0)
    end
    if not args.label:find("%S") or #args.label > 128 or args.label:find("%c") then
      error("Invalid pane label", 0)
    end
    if args.cwd:sub(1, 1) ~= "/" then error("cwd must be absolute", 0) end
    if #args.command == 0 or args.command[1] == "" then
      error("Expected a command and argument array", 0)
    end
    for _, arg in ipairs(args.command) do
      if type(arg) ~= "string" then error("Command arguments must be strings", 0) end
    end
    if args.owner_id and (args.owner_id == "" or not args.label:find(args.owner_id, 1, true)) then
      error("The label must contain the owner ID", 0)
    end

    local anchor = checked(rex.session.describe_block{ block_id = ctx.block_id })
    if anchor.block.block_id ~= ctx.block_id or not anchor.block.window_id then
      error("Anchor pane is detached or unavailable", 0)
    end
    local window_id = anchor.block.window_id
    local view = checked(rex.session.view{})
    for _, window in ipairs(view.windows or {}) do
      for _, layer in ipairs(window.layers or {}) do
        for _, block in ipairs(layer.blocks or {}) do
          local same_owner = args.owner_id and type(block.label) == "string"
            and block.label:find(args.owner_id, 1, true)
          if same_owner or (window.window_id == window_id and block.label == args.label) then
            error("A process pane already exists for this label or owner", 0)
          end
        end
      end
    end

    local created = checked(rex.session.new_layer{
      window_id = window_id,
      bounds = { 0.1, 0.1, 0.8, 0.8 },
      focus = false,
      layout = rex.layout.block{
        flavor = "com.superlogical.terminal.shell",
        label = args.label,
        options = { shell = "none", command = args.command, cwd = args.cwd },
      },
    })
    local minimized, err = rex.session.set_layer_state{
      layer_id = created.layer_id, state = "minimized", focus = false,
    }
    if minimized == nil or err ~= nil then
      local _, cleanup_error = rex.call("block.close", {
        session_id = ctx.session_id, block_id = created.block_ids[1],
      })
      error((err or "Minimize failed") .. (cleanup_error and "; cleanup: " .. cleanup_error or ""), 0)
    end
    return {
      session_id = ctx.session_id,
      window_id = window_id,
      layer_id = created.layer_id,
      block_ids = created.block_ids,
    }
  end,
}
