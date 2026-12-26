// Colors Blood code with Tree-sitter. The grammar, its scanner and the patterns in this folder are
// from anomalyco/blood v0.0.22, editors/tree-sitter, MIT, Copyright (c) 2026 Anomaly.
// See ../assets/Blood-LICENSE. `build` makes parser.c and patterns.inc from them.
#include <string.h>
#include <tree_sitter/api.h>

const TSLanguage *tree_sitter_blood(void);
static const char patterns[] =
#include "patterns.inc"
;

// The numbers that `tone_color` in shade.blood knows. Signs keep the color of the line.
static uint8_t tone(const char *name, uint32_t n) {
#define IS(s) (n >= sizeof(s)-1 && !memcmp(name, s, sizeof(s)-1) && (n == sizeof(s)-1 || name[sizeof(s)-1] == '.'))
    if (IS("keyword")) return 1;
    if (IS("comment")) return 2;
    if (IS("string.escape") || IS("string.special") || IS("attribute")) return 3;
    if (IS("string")) return 4;
    if (IS("number") || IS("boolean")) return 5;
    if (IS("type") || IS("constructor") || IS("variant")) return 6;
    if (IS("function")) return 7;
    return 0;
#undef IS
}

/// Writes one tone for each byte of `src`. If anything fails, `out` stays as it is.
void desk_tones(const uint8_t *src, size_t len, uint8_t *out, size_t cap) {
    if (!len || len > UINT32_MAX || cap < len) return;
    static _Thread_local TSQuery *query;
    if (!query) {
        uint32_t at;
        TSQueryError error;
        query = ts_query_new(tree_sitter_blood(), patterns, sizeof(patterns)-1, &at, &error);
        if (!query) return;
    }
    TSParser *parser = ts_parser_new();
    TSTree *tree = ts_parser_set_language(parser, tree_sitter_blood()) ? ts_parser_parse_string(parser, NULL, (const char *)src, (uint32_t)len) : NULL;
    ts_parser_delete(parser);
    if (!tree) return;
    TSQueryCursor *cursor = ts_query_cursor_new();
    ts_query_cursor_exec(cursor, query, ts_tree_root_node(tree));
    TSQueryMatch match;
    uint32_t index;
    while (ts_query_cursor_next_capture(cursor, &match, &index)) {
        TSQueryCapture c = match.captures[index];
        uint32_t n, from = ts_node_start_byte(c.node), to = ts_node_end_byte(c.node);
        const char *name = ts_query_capture_name_for_id(query, c.index, &n);
        uint8_t t = tone(name, n);
        if (t && from < to && to <= len) memset(out+from, t, to-from);
    }
    ts_query_cursor_delete(cursor);
    ts_tree_delete(tree);
}
