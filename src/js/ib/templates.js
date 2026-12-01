/**
 * Interface Builder starter templates: complete projects with screens,
 * connections, transitions, and hand-written `ctl_<screen>.py` controllers
 * that already compile against `ib.py` / `ib_wire.py`.
 */
const IBTemplates = (() => {
  const SCR = { bg: '#0b1120', bg2: '#172554', grad: 1, dir: 'v', s1: 0, s2: 100 };

  const label = (id, name, x, y, w, h, text, extra = {}) => Object.assign({
    id, t: 'label', name, x, y, w, h, text, tc: '#f8fafc', fs: 16, ta: 'left',
    tsx: 0, tsy: 0, tsc: '#000000', tso: 0, op: 100
  }, extra);

  const button = (id, name, x, y, w, h, text, extra = {}) => Object.assign({
    id, t: 'button', name, x, y, w, h, text, tc: '#ffffff', fs: 16, r: 10, bw: 0,
    bc: '#000000', bg: '#2563eb', bg2: '#1d4ed8', grad: 1, dir: 'v', s1: 0, s2: 100, op: 100
  }, extra);

  const screen = (name, nodes) => ({ name, scr: JSON.parse(JSON.stringify(SCR)), nodes });

  const outlet = (screenName, elementId, outletName, type) => ({ screen: screenName, elementId, outletName, type });
  const act = (screenName, elementId, event, methodName) => ({ screen: screenName, elementId, event, methodName, args: 'none' });
  const segue = (fromScreen, elementId, toScreen, style) => ({
    fromScreen, elementId, event: 'tap', toScreen, style: style || 'slide_left', duration: 300
  });

  const counter = {
    id: 'ib-counter',
    name: 'IB Counter',
    desc: 'Outlet-bound label and two @action buttons, count persisted with store.',
    icon: 'bolt',
    build: () => ({
      orient: 'landscape', cur: 0,
      pages: [screen('main', [
        label(1, 'title', 16, 18, 288, 24, 'Tap Counter', { fs: 18 }),
        label(2, 'count', 16, 64, 288, 64, '0', { tc: '#38bdf8', fs: 48, ta: 'center' }),
        button(3, 'inc_btn', 32, 164, 120, 48, '+1', { bg: '#0ea5e9', bg2: '#0284c7' }),
        button(4, 'reset_btn', 168, 164, 120, 48, 'Reset', { bg: '#334155', bg2: '#1e293b', tc: '#e2e8f0' })
      ])],
      connections: {
        outlets: [outlet('main', 2, 'count', 'label')],
        actions: [act('main', 3, 'tap', 'increment'), act('main', 4, 'tap', 'reset')],
        transitions: []
      }
    }),
    ufiles: {
      'ctl_main.py': `from ib import Controller, outlet, action, store
import ui


class MainController(Controller):
    count = outlet()  # label

    def on_load(self):
        self._value = store.get("count", 0)
        self._render()

    def _render(self):
        if self.count is not None:
            self.count.text = str(self._value)

    @action
    def increment(self, sender=None):
        self._value += 1
        store.set("count", self._value)
        self._render()
        if self.count is not None:
            self.count.animate(x=self.count.x + 3, ms=70)
            self.count.after(70, lambda: self.count.animate(x=self.count.x - 3, ms=70))

    @action
    def reset(self, sender=None):
        self._value = 0
        store.set("count", 0)
        self._render()
`
    }
  };

  const toggle = {
    id: 'ib-toggle-light',
    name: 'IB Toggle Light',
    desc: 'Switch outlet, brightness slider, and a screen-to-screen segue.',
    icon: 'toggle',
    build: () => ({
      orient: 'landscape', cur: 0,
      pages: [
        screen('home', [
          label(1, 'title', 16, 16, 200, 24, 'Living Room', { fs: 20 }),
          label(2, 'light_lbl', 24, 70, 160, 24, 'Ceiling light', { tc: '#cbd5e1', fs: 14 }),
          { id: 3, t: 'switch', name: 'light_sw', x: 240, y: 66, w: 56, h: 30, chk: 0, bg: '#334155', ic: '#22c55e', kc: '#ffffff', bw: 0, bc: '#000000', op: 100 },
          label(4, 'state_lbl', 24, 108, 200, 22, 'Off', { tc: '#94a3b8', fs: 14 }),
          button(5, 'open_settings', 16, 180, 288, 44, 'Settings', { bg: '#1e293b', bg2: '#0f172a', tc: '#e2e8f0', r: 8 })
        ]),
        screen('settings', [
          label(1, 'title', 16, 16, 200, 24, 'Display', { fs: 20 }),
          label(2, 'bright_lbl', 16, 66, 288, 22, 'Brightness', { tc: '#cbd5e1', fs: 14 }),
          { id: 3, t: 'slider', name: 'bright_slider', x: 16, y: 96, w: 288, h: 16, min: 10, max: 100, val: 80, bg: '#334155', ic: '#38bdf8', kc: '#ffffff', r: 8, bw: 0, bc: '#000000', op: 100 },
          label(4, 'bright_val', 16, 122, 288, 22, '80%', { tc: '#94a3b8', fs: 14, ta: 'right' }),
          button(5, 'back_btn', 16, 180, 288, 44, 'Back', { bg: '#1e293b', bg2: '#0f172a', tc: '#e2e8f0', r: 8 })
        ])
      ],
      connections: {
        outlets: [outlet('home', 3, 'light', 'switch'), outlet('settings', 3, 'bright', 'slider')],
        actions: [act('home', 3, 'value_changed', 'on_light'), act('settings', 3, 'value_changed', 'on_brightness')],
        transitions: [
          segue('home', 5, 'settings', 'slide_left'),
          segue('settings', 5, 'home', 'slide_right')
        ]
      }
    }),
    ufiles: {
      'ctl_home.py': `from ib import Controller, outlet, action, store, hw
import ui


class HomeController(Controller):
    light = outlet()  # switch

    def on_load(self):
        self._on = bool(store.get("light", 0))
        if self.light is not None:
            self.light.checked = self._on

    @action
    def on_light(self, sender=None):
        self._on = self.light is not None and self.light.checked
        store.set("light", 1 if self._on else 0)
        hw.gpio(27, self._on)
        print("[Light]", "on" if self._on else "off")
`,
      'ctl_settings.py': `from ib import Controller, outlet, action, store, hw
import ui


class SettingsController(Controller):
    bright = outlet()  # slider

    def on_load(self):
        pct = int(store.get("bright", 80))
        if self.bright is not None:
            self.bright.value = pct
        hw.backlight(pct)

    @action
    def on_brightness(self, sender=None):
        pct = int(self.bright.value) if self.bright is not None else 80
        store.set("bright", pct)
        hw.backlight(pct)
`
    }
  };

  const settings = {
    id: 'ib-settings',
    name: 'IB Settings Screen',
    desc: 'Menu with Wi-Fi and Display screens, back navigation, and will_transition.',
    icon: 'sliders',
    build: () => ({
      orient: 'landscape', cur: 0,
      pages: [
        screen('menu', [
          label(1, 'title', 16, 16, 240, 24, 'Settings', { fs: 20 }),
          button(2, 'wifi_btn', 16, 60, 288, 52, 'Wi-Fi', { bg: '#1e293b', bg2: '#0f172a', tc: '#e2e8f0', r: 8, fs: 16 }),
          button(3, 'display_btn', 16, 124, 288, 52, 'Display', { bg: '#1e293b', bg2: '#0f172a', tc: '#e2e8f0', r: 8, fs: 16 }),
          label(4, 'footer', 16, 196, 288, 20, 'CYD Studio · IB starter', { tc: '#64748b', fs: 12, ta: 'center' })
        ]),
        screen('wifi', [
          label(1, 'title', 16, 16, 240, 24, 'Wi-Fi', { fs: 20 }),
          label(2, 'wifi_state', 16, 62, 288, 24, 'Not connected', { tc: '#94a3b8', fs: 14 }),
          { id: 3, t: 'checkbox', name: 'wifi_chk', x: 16, y: 100, w: 220, h: 24, text: 'Enable Wi-Fi', chk: 0, tc: '#e2e8f0', fs: 14, ic: '#3b82f6', op: 100 },
          button(4, 'back_btn', 16, 180, 288, 44, 'Back', { bg: '#1e293b', bg2: '#0f172a', tc: '#e2e8f0', r: 8 })
        ]),
        screen('display', [
          label(1, 'title', 16, 16, 240, 24, 'Display', { fs: 20 }),
          label(2, 'bright_lbl', 16, 62, 288, 22, 'Brightness', { tc: '#cbd5e1', fs: 14 }),
          { id: 3, t: 'slider', name: 'bright_slider', x: 16, y: 92, w: 288, h: 16, min: 10, max: 100, val: 90, bg: '#334155', ic: '#38bdf8', kc: '#ffffff', r: 8, bw: 0, bc: '#000000', op: 100 },
          button(4, 'back_btn', 16, 180, 288, 44, 'Back', { bg: '#1e293b', bg2: '#0f172a', tc: '#e2e8f0', r: 8 })
        ])
      ],
      connections: {
        outlets: [
          outlet('wifi', 3, 'wifi_chk', 'checkbox'),
          outlet('display', 3, 'bright', 'slider')
        ],
        actions: [act('wifi', 3, 'value_changed', 'on_wifi'), act('display', 3, 'value_changed', 'on_brightness')],
        transitions: [
          segue('menu', 2, 'wifi', 'slide_left'),
          segue('menu', 3, 'display', 'slide_left'),
          segue('wifi', 4, 'menu', 'slide_right'),
          segue('display', 4, 'menu', 'slide_right')
        ]
      }
    }),
    ufiles: {
      'ctl_menu.py': `from ib import Controller
import ui


class MenuController(Controller):
    def on_load(self):
        print("[Menu] ready")
`,
      'ctl_wifi.py': `from ib import Controller, outlet, action
import ui


class WifiController(Controller):
    wifi_chk = outlet()  # checkbox

    def on_load(self):
        if self.wifi_chk is not None:
            self.wifi_chk.checked = False

    @action
    def on_wifi(self, sender=None):
        on = self.wifi_chk is not None and self.wifi_chk.checked
        print("[Wi-Fi]", "enabled" if on else "disabled")
        if on:
            self.wifi_chk.text = "Wi-Fi: connecting"
        else:
            self.wifi_chk.text = "Wi-Fi: off"
`,
      'ctl_display.py': `from ib import Controller, outlet, action, store, hw
import ui


class DisplayController(Controller):
    bright = outlet()  # slider

    def on_load(self):
        pct = int(store.get("bright", 90))
        if self.bright is not None:
            self.bright.value = pct
        hw.backlight(pct)

    @action
    def on_brightness(self, sender=None):
        pct = int(self.bright.value) if self.bright is not None else 90
        store.set("bright", pct)
        hw.backlight(pct)
`
    }
  };

  const lock = {
    id: 'ib-lock',
    name: 'IB Lock Screen',
    desc: 'PIN entry, persisted code, and will_transition gating the home screen.',
    icon: 'lock',
    build: () => ({
      orient: 'landscape', cur: 0,
      pages: [
        screen('lock', [
          label(1, 'clock', 16, 14, 288, 22, 'CYD Studio', { tc: '#94a3b8', fs: 14, ta: 'center' }),
          label(2, 'hint', 16, 44, 288, 24, 'Enter PIN', { fs: 18, ta: 'center' }),
          { id: 3, t: 'textarea', name: 'pin', x: 32, y: 84, w: 256, h: 44, text: '', bg: '#0f172a', tc: '#e2e8f0', fs: 20, r: 8, bw: 1, bc: '#334155', op: 100 },
          label(4, 'msg', 16, 134, 288, 20, '', { tc: '#ef4444', fs: 12, ta: 'center' }),
          button(5, 'unlock_btn', 32, 170, 256, 46, 'Unlock', { bg: '#0ea5e9', bg2: '#0284c7' })
        ]),
        screen('home', [
          label(1, 'title', 16, 16, 240, 24, 'Unlocked', { fs: 20 }),
          label(2, 'body', 16, 58, 288, 24, 'Welcome back.', { tc: '#94a3b8', fs: 14 }),
          button(3, 'lock_btn', 16, 180, 288, 44, 'Lock', { bg: '#1e293b', bg2: '#0f172a', tc: '#e2e8f0', r: 8 })
        ])
      ],
      connections: {
        outlets: [outlet('lock', 3, 'pin', 'textarea'), outlet('lock', 4, 'msg', 'label')],
        actions: [act('lock', 5, 'tap', 'on_unlock')],
        transitions: [
          segue('lock', 5, 'home', 'fade'),
          segue('home', 3, 'lock', 'slide_down')
        ]
      }
    }),
    ufiles: {
      'ctl_lock.py': `from ib import Controller, outlet, action, store
import ui


class LockController(Controller):
    pin = outlet()   # textarea
    msg = outlet()   # label

    def on_load(self):
        self._code = str(store.get("pin", "1234"))
        self._try = 0
        if self.pin is not None:
            self.pin.text = ""

    def will_transition(self, destination):
        if destination != "home":
            return True
        entered = ""
        if self.pin is not None:
            entered = str(self.pin.text or "").strip()
        if entered == self._code:
            return True
        self._try += 1
        if self.msg is not None:
            self.msg.text = "Wrong PIN (%d)" % self._try
        return False

    @action
    def on_unlock(self, sender=None):
        # The segue on this button calls will_transition(), which checks the PIN.
        print("[Lock] unlock requested")
`,
      'ctl_home.py': `from ib import Controller
import ui


class HomeController(Controller):
    def on_load(self):
        print("[Home] unlocked")
`
    }
  };

  const list = () => [counter, toggle, settings, lock];

  return { list };
})();
