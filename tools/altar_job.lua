-- Rex owns the block and frame. Blood supplies a bounded, read-only job view.
local altar = os.getenv("ALTAR_BIN") or "altar"
local bold = rex.tui.style{bold=true}
local colors = {done="green", error="red", working="cyan", ["blocked:kind=permission"]="yellow"}

local function snapshot(job)
    local result = rex.exec.start({altar, "panel", job, "--json"}):wait()
    if not result.ok then return nil end
    local view = rex.json.decode(result.stdout)
    if view.id == job then return view end
end

local function refresh(block)
    local job = block.options.job
    if type(job) ~= "string" or not job:match("^[%w_-]+$") or #job > 72 then
        block.cache.error = "Provide a job ID in the job option."
    else
        local ok, view = pcall(snapshot, job)
        if ok and view then
            block.cache.view = view
            block.cache.error = nil
        else
            block.cache.view = nil
            block.cache.error = "Cannot read job " .. job .. ". Check the Altar binary and job ID."
        end
    end
    block:redraw()
end

rex.block_type{
    name="com.altar.job",
    title="Altar",
    description="Follow an Altar job on this host.",
    create=function(block)
        refresh(block)
        block:every(2, function() refresh(block) end)
    end,
    draw=function(block, frame)
        local view = block.cache.view
        if not view then
            frame:print(1, 1, bold, "ALTAR")
            frame:print(1, 3, block.cache.error or "Loading…")
            return
        end
        local style = rex.tui.style{fg=colors[view.state] or "white", bold=true}
        frame:print(1, 1, bold, "ALTAR   ", style, view.label, "   " .. view.id)
        local y = 3
        for line in view.body:gmatch("([^\n]*)\n") do
            if y > frame.height then break end
            frame:print(1, y, line)
            y = y + 1
        end
    end,
}

require("blood_rex").register{
    name="com.altar.workspace",
    title="Altar workspace",
    description="Browse jobs, reports, gates and diffs on this host.",
    command={altar, "block"},
}
