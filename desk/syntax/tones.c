// Colors code with Tree-sitter. See LICENSES for the grammars and the patterns. `build` makes
// the parsers of Blood, TypeScript and JSON from this folder, and the .inc files from queries/.
// The other parsers are packages of the system. A language without one stays plain.
#include <dlfcn.h>
#include <pthread.h>
#include <regex.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <tree_sitter/api.h>
// This translation unit is linked into the native desk by the package manifest.
#include "context.h"

const TSLanguage *tree_sitter_blood(void), *tree_sitter_typescript(void), *tree_sitter_tsx(void), *tree_sitter_json(void);

/// A condition that a match of `pattern` has to meet. The library reads these but leaves them to us.
typedef struct { uint32_t pattern, capture, from, to; bool regex; regex_t re; } Rule;

typedef struct {
    const char *name, *patterns;
    const TSLanguage *(*make)(void);
    bool tried;
    const TSLanguage *lang;
    TSQuery *query;
    Rule *rules;
    uint32_t count;
} Language;

static Language languages[] = {
    { "blood",
#include "queries/blood.inc"
    , tree_sitter_blood },
    { "typescript",
#include "queries/javascript.inc"
#include "queries/typescript.inc"
    , tree_sitter_typescript },
    { "tsx",
#include "queries/javascript.inc"
#include "queries/jsx.inc"
#include "queries/typescript.inc"
    , tree_sitter_tsx },
    { "json",
#include "queries/json.inc"
    // The last pattern counts, and theirs for a key comes first.
    "(pair key: (_) @string.special.key)"
    , tree_sitter_json },
    { "javascript",
#include "queries/javascript.inc"
#include "queries/jsx.inc"
    },
    { "python",
#include "queries/python.inc"
    },
    { "rust",
#include "queries/rust.inc"
    },
    { "c",
#include "queries/c.inc"
    },
    { "bash",
#include "queries/bash.inc"
    "[\"local\" \"declare\" \"readonly\"] @keyword"
    },
};

/// Compiles a pattern of a query. Its `\d`, always inside brackets, is not known to POSIX.
static bool compile(regex_t *re, const char *text) {
    char out[256];
    size_t n = 0;
    for (; *text; text++) {
        if (n+4 > sizeof(out)) return false;
        if (text[0] == '\\' && text[1] == 'd') { memcpy(out+n, "0-9", 3); n += 3; text++; }
        else out[n++] = *text;
    }
    out[n] = 0;
    return !regcomp(re, out, REG_EXTENDED | REG_NOSUB);
}

/// Collects the conditions of a query: #match?, #eq? with a text, and #any-of?. Others, such as
/// #is-not?, would need to know more than the text, and count as met.
static void read_rules(Language *l) {
    uint32_t patterns = ts_query_pattern_count(l->query);
    for (uint32_t p = 0; p < patterns; p++) {
        uint32_t n, len;
        const TSQueryPredicateStep *s = ts_query_predicates_for_pattern(l->query, p, &n);
        for (uint32_t i = 0, end; i < n; i = end+1) {
            for (end = i; end < n && s[end].type != TSQueryPredicateStepTypeDone; end++) {}
            if (end-i < 3 || s[i+1].type != TSQueryPredicateStepTypeCapture || s[i+2].type != TSQueryPredicateStepTypeString) continue;
            const char *what = ts_query_string_value_for_id(l->query, s[i].value_id, &len);
            Rule r = { .pattern = p, .capture = s[i+1].value_id, .from = i+2, .to = end, .regex = !strcmp(what, "match?") };
            if (!r.regex && strcmp(what, "eq?") && strcmp(what, "any-of?")) continue;
            // One that can't be compiled never matches.
            if (r.regex && !compile(&r.re, ts_query_string_value_for_id(l->query, s[i+2].value_id, &len))) { r.regex = false; r.to = r.from; }
            Rule *more = realloc(l->rules, (l->count+1)*sizeof(Rule));
            if (!more) return;
            l->rules = more;
            l->rules[l->count++] = r;
        }
    }
}

static bool holds(const Language *l, const Rule *r, const uint8_t *src, TSNode node) {
    uint32_t from = ts_node_start_byte(node), len = ts_node_end_byte(node)-from;
    if (r->regex) {
        // They are about names, so what is longer than any name does not count.
        char text[256];
        if (len >= sizeof(text)) return false;
        memcpy(text, src+from, len);
        text[len] = 0;
        return !regexec(&r->re, text, 0, NULL, 0);
    }
    uint32_t n, size;
    const TSQueryPredicateStep *s = ts_query_predicates_for_pattern(l->query, r->pattern, &n);
    for (uint32_t i = r->from; i < r->to; i++) {
        const char *value = ts_query_string_value_for_id(l->query, s[i].value_id, &size);
        if (size == len && !memcmp(value, src+from, len)) return true;
    }
    return false;
}

static bool meets(const Language *l, const TSQueryMatch *m, const uint8_t *src) {
    for (uint32_t i = 0; i < l->count; i++) {
        if (l->rules[i].pattern != m->pattern_index) continue;
        for (uint16_t k = 0; k < m->capture_count; k++)
            if (m->captures[k].index == l->rules[i].capture && !holds(l, &l->rules[i], src, m->captures[k].node)) return false;
    }
    return true;
}

/// Finds a language and prepares it the first time. After that nothing in it changes.
static const Language *find(const char *name, size_t n) {
    static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;
    for (size_t i = 0; i < sizeof(languages)/sizeof(*languages); i++) {
        Language *l = &languages[i];
        if (strlen(l->name) != n || memcmp(l->name, name, n)) continue;
        pthread_mutex_lock(&lock);
        if (!l->tried) {
            l->tried = true;
            if (!l->make) {
                char text[64];
                snprintf(text, sizeof(text), "libtree-sitter-%s.so", l->name);
                void *lib = dlopen(text, RTLD_NOW | RTLD_LOCAL);
                snprintf(text, sizeof(text), "tree_sitter_%s", l->name);
                if (lib) *(void **)&l->make = dlsym(lib, text);
            }
            if (l->make) l->lang = l->make();
            uint32_t at, version = l->lang ? ts_language_abi_version(l->lang) : 0;
            TSQueryError error;
            if (version >= TREE_SITTER_MIN_COMPATIBLE_LANGUAGE_VERSION && version <= TREE_SITTER_LANGUAGE_VERSION)
                l->query = ts_query_new(l->lang, l->patterns, (uint32_t)strlen(l->patterns), &at, &error);
            if (l->query) read_rules(l);
        }
        pthread_mutex_unlock(&lock);
        return l->query ? l : NULL;
    }
    return NULL;
}

// The numbers that `tone_color` in shade.blood knows, or -1. Signs keep the color of the line.
static int tone(const char *name, uint32_t n) {
#define IS(s) (n >= sizeof(s)-1 && !memcmp(name, s, sizeof(s)-1) && (n == sizeof(s)-1 || name[sizeof(s)-1] == '.'))
    if (IS("keyword")) return 1;
    if (IS("comment")) return 2;
    if (IS("string.special.key")) return 6;
    if (IS("string.escape") || IS("string.special") || IS("escape") || IS("attribute")) return 3;
    if (IS("string")) return 4;
    if (IS("number") || IS("boolean") || IS("constant")) return 5;
    if (IS("type") || IS("constructor") || IS("variant") || IS("tag")) return 6;
    if (IS("function")) return 7;
    // Code inside a string starts plain again.
    if (IS("embedded")) return 0;
    return -1;
#undef IS
}

/// Writes one tone for each byte of `src`. If anything fails, `out` stays as it is.
void desk_tones(const uint8_t *name, size_t name_len, const uint8_t *src, size_t len, uint8_t *out, size_t cap) {
    if (!len || len > UINT32_MAX || cap < len) return;
    const Language *l = find((const char *)name, name_len);
    if (!l) return;
    TSParser *parser = ts_parser_new();
    TSTree *tree = ts_parser_set_language(parser, l->lang) ? ts_parser_parse_string(parser, NULL, (const char *)src, (uint32_t)len) : NULL;
    ts_parser_delete(parser);
    if (!tree) return;
    TSQueryCursor *cursor = ts_query_cursor_new();
    ts_query_cursor_exec(cursor, l->query, ts_tree_root_node(tree));
    TSQueryMatch match;
    uint32_t index;
    while (ts_query_cursor_next_capture(cursor, &match, &index)) {
        TSQueryCapture c = match.captures[index];
        uint32_t n, from = ts_node_start_byte(c.node), to = ts_node_end_byte(c.node);
        const char *capture = ts_query_capture_name_for_id(l->query, c.index, &n);
        int t = tone(capture, n);
        if (t >= 0 && from < to && to <= len && meets(l, &match, src)) memset(out+from, t, to-from);
    }
    ts_query_cursor_delete(cursor);
    ts_tree_delete(tree);
}
