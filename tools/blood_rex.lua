-- Rex lifecycle adapter for Blood applications. Only trusted configuration
-- supplies the command. Block options and key events are data in one argument.
local sdk = {}
local styles = {
    title=rex.tui.style{bold=true,fg="cyan"},
    selected=rex.tui.style{bold=true,fg="black",bg="cyan"},
    good=rex.tui.style{fg="green"}, bad=rex.tui.style{fg="red"},
    hint=rex.tui.style{fg="yellow"},
}

function sdk.register(app)
    local function update(block, key)
        local c = block.cache
        local event = {
            version=1, width=c.width or 80, height=c.height or 24,
            key=key or "", state=block.state.model or "",
            options=rex.json.encode(block.options),
        }
        local argv = {}
        for i, arg in ipairs(app.command) do argv[i] = arg end
        argv[#argv+1] = rex.json.encode(event)
        local result = rex.exec.start(argv):wait()
        assert(result.ok)
        local view = rex.json.decode(result.stdout)
        assert(view.version == 1 and type(view.state) == "string" and type(view.rows) == "table")
        if block.state.model ~= view.state then block.state.model = view.state end
        c.rows = view.rows
    end
    local function send(block, key)
        local ok = pcall(update, block, key)
        if not ok then block.cache.rows = {{text=app.title .. " unavailable",style="bad"}} end
        block:redraw()
    end
    local kind = rex.block_type{
        name=app.name, title=app.title, description=app.description,
        create=function(block)
            send(block)
            block:every(app.interval or 2, function() send(block) end)
        end,
        draw=function(block, frame)
            local c = block.cache
            c.width, c.height = frame.width, frame.height
            for y, row in ipairs(c.rows or {}) do
                if y > frame.height then break end
                local style = styles[row.style]
                if style then frame:print(1,y,style,row.text)
                else frame:print(1,y,row.text) end
            end
        end,
    }
    kind.key=function(block, ev) send(block, ev.key) end
    return kind
end
return sdk
