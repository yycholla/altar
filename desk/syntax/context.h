// The Linux UI host consumes only primary clicks. Observe secondary presses
// on Altar's window thread and wake its normal event loop with a private hotkey.
// Both X11 (scale 1 in ui) and Wayland report window-local logical points.
#include <stdint.h>
#include <dlfcn.h>
#include <string.h>

static _Thread_local uint64_t desk_window, desk_point;
void desk_context_window(uint64_t host) { desk_window = host; }
uint64_t desk_context_point(void) {
    uint64_t point = desk_point;
    desk_point = 0;
    return point;
}

#if __has_include(<wayland-client.h>) && __has_include(<xcb/xcb.h>)
#include <wayland-client.h>
#include <xcb/xcb.h>

extern uint64_t blood_ui_post_event(uint64_t, uint64_t, uint64_t, int64_t, int64_t) __attribute__((weak));
static void desk_press(int x, int y) {
    if (!desk_window || !blood_ui_post_event || x < 0 || y < 0) return;
    // EV_HOTKEY, id 1. Reserve zero for a notification already consumed.
    desk_point = 1 + (((uint64_t)x << 32) | (uint32_t)y);
    blood_ui_post_event(desk_window, 11, 0, 1, 0);
}

xcb_generic_event_t *xcb_poll_for_event(xcb_connection_t *connection) {
    static _Thread_local __typeof__(&xcb_poll_for_event) poll_event;
    if (!poll_event) poll_event = dlsym(RTLD_NEXT, "xcb_poll_for_event");
    xcb_generic_event_t *ev = poll_event(connection);
    if (ev && (ev->response_type & 127) == XCB_BUTTON_PRESS) {
        const xcb_button_press_event_t *press = (const void *)ev;
        if (press->detail == 3) desk_press(press->event_x, press->event_y);
    }
    return ev;
}

// Wayland sends position separately from the button event. Keep the listener
// and user data intact for every event forwarded to the host.
static _Thread_local struct wl_pointer_listener pointer;
static _Thread_local const struct wl_pointer_listener *original;
static _Thread_local int px, py;
static void desk_enter(void *data, struct wl_pointer *p, uint32_t serial,
                       struct wl_surface *surface, wl_fixed_t x, wl_fixed_t y) {
    px = wl_fixed_to_int(x);
    py = wl_fixed_to_int(y);
    original->enter(data, p, serial, surface, x, y);
}
static void desk_motion(void *data, struct wl_pointer *p, uint32_t time, wl_fixed_t x, wl_fixed_t y) {
    px = wl_fixed_to_int(x);
    py = wl_fixed_to_int(y);
    original->motion(data, p, time, x, y);
}
static void desk_button(void *data, struct wl_pointer *p, uint32_t serial, uint32_t time,
                        uint32_t button, uint32_t state) {
    original->button(data, p, serial, time, button, state);
    if (button == 0x111 && state == WL_POINTER_BUTTON_STATE_PRESSED) desk_press(px, py);
}

int wl_proxy_add_listener(struct wl_proxy *proxy, void (**listener)(void), void *data) {
    __typeof__(&wl_proxy_add_listener) add = dlsym(RTLD_NEXT, "wl_proxy_add_listener");
    const struct wl_pointer_listener *next = (const void *)listener;
    if (desk_window && (!original || original == next) && !strcmp(wl_proxy_get_class(proxy), "wl_pointer")) {
        original = next;
        pointer = *original;
        pointer.enter = desk_enter;
        pointer.motion = desk_motion;
        pointer.button = desk_button;
        listener = (void (**)(void))&pointer;
    }
    return add(proxy, listener, data);
}
#endif
