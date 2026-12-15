local function checked(value, err)
  if err ~= nil then error(err, 0) end
  if value == nil then error("Rex returned no result", 0) end
  return value
end

local args = rex.args
if type(args.parent_block) ~= "string" or type(args.label) ~= "string"
    or type(args.command) ~= "table" or #args.command == 0
    or type(args.cwd) ~= "string" then
  error("Invalid agent launch", 0)
end
local parent = checked(rex.session.describe_block{ block_id = args.parent_block })
if parent.block.block_id ~= args.parent_block or not parent.block.window_id then
  error("Parent pane is detached or unavailable", 0)
end
local window_id = parent.block.window_id
local view = checked(rex.session.view{})
for _, window in ipairs(view.windows or {}) do
  for _, layer in ipairs(window.layers or {}) do
    for _, block in ipairs(layer.blocks or {}) do
      if block.label == args.label or (type(block.label) == "string"
          and type(args.child_id) == "string" and string.find(block.label, args.child_id, 1, true)) then
        error("Agent launch already exists", 0)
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
  local _, cleanup_error = rex.call("block.close", { session_id = rex.session_id, block_id = created.block_ids[1] })
  error((err or "Minimize failed") .. (cleanup_error and "; cleanup: " .. cleanup_error or ""), 0)
end
return { window_id = window_id, layer_id = created.layer_id, block_ids = created.block_ids }
