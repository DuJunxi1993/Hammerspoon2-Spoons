// PaperWM — 配置
//
// 这里的取值对应 v1 时代 init.lua 里的设置，改动直接生效（不需要重载）。
//
// 窗口排除规则来自 v1 init.lua 里的那一大段 setAppFilter 调用，
// 原本靠 hs.window.filter 的应用级过滤实现。二代没有 hs.window.filter
// 子模块，过滤是一个普通函数，所以规则收在这里。

"use strict";

// 窗口间距：数字表示四边相同，也可以给 {top, bottom, left, right}
const DEFAULT_GAP = 8;

const config = {
    // 窗口之间的缝隙
    windowGap: 5,

    // 屏幕边缘留白：macOS 不允许窗口完全移出屏幕，超出的部分堆在边缘，
    // 留白越大越不容易被挤出屏幕
    screenMargin: 5,

    // 切换 Space 后是否把鼠标移到屏幕中央
    centerMouse: false,

    // 循环调整窗口宽/高时依次使用的比例
    windowRatios: [1 / 3, 1 / 2, 2 / 3],

    // 外部菜单栏占用的空间（给第三方菜单栏留位置）
    // 例如 { top: 25 }
    externalBar: null,

    // 过渡动画
    //
    // v1 是瞬移的（它专门把 macOS 的窗口动画关掉了，因为一次动好几个
    // 窗口时动画会乱）。这里反过来——自己实现补间动画，让窗口"滑"过去。
    //
    // 全部动画共用一个定时器，每帧推进一次，窗口多也不太费。
    animation: true,

    // 动画时长（秒）。0.18 左右接近系统窗口动画的观感。
    animationDuration: 0.18,

    // 新窗口的默认宽度（屏幕宽度的比例）
    defaultWidth: 0.5,

    // 按应用指定新窗口宽度（覆盖 defaultWidth）。
    // 键是应用显示名或 Bundle ID，值是比例。
    appWidths: {},

    // 有些应用明明能平铺，却报告"不可最大化"。
    // 这时可以把它的窗口 id 写进来（或者写成一个返回 true 的函数）。
    allowNonMaximizableWindow: null,

    // ---- 弹出式窗口 ----
    //
    // 文件选择面板（open-panel）、sheet、模态框这类临时窗口一出现，
    // 就不该动现有的平铺布局——它们会被当成浮动窗口跟随。
    //
    // 弹出的窗口默认按 AX 属性自动识别。除此之外用户还可以自己加规则：
    //
    //   panelRules: [
    //       { app: "某个应用", title: "^设置$" },   // 强制当成弹出窗口
    //   ],
    //   panelWhiteList: [
    //       { app: "另一个应用", title: "^我的面板$" },  // 强制当成普通窗口平铺
    //   ],
    //
    // 规则形如 { app?, title? }：
    //   app   —— 应用显示名（不区分大小写），省略表示不限应用
    //   title —— 标题正则（"/.../i" 写法）或普通字符串，省略表示不限标题
    //
    // 白名单优先级最高：命中的窗口一定是普通窗口，一定参与平铺。
    panelRules: [],

    // 弹出式窗口白名单：命中的窗口即使长得像弹出面板，也照样平铺。
    panelWhiteList: [],

    // 焦点走到两端时是否循环（从最左往左跳到最右）
    infiniteLoopWindow: false,

    // ---- 焦点窗口居中 ----
    //
    // 打开以后，点击（聚焦）一个窗口，它会被摆到画布正中间——
    // 相当于对当前窗口按一次 macOS 的 ⌥⌘H。其它窗口按原顺序
    // 分列它左右两侧。
    //
    // 关掉就是上游 PaperWM 的老行为：焦点窗口不会被强制挪动，
    // 布局只是围着它重排（锚点保持原位）。
    //
    // 用 ⌃⌥⇧H 可以在两种模式之间切换，选择会被记住。
    centerFocusedWindow: true,

    // 居中模式的开关存放在 userdefaults 里的键名
    centerModeKey: "paperwm.centerMode",

    // 切换 Space 时是否保留当前应用的前台状态
    preserveAppFocus: false,

    // 用 move_window_N 把窗口移到别的 Space 之后，是否留在当前 Space
    // （false = 跟着窗口过去）
    moveWindowKeepSpace: false,

    // 列的布局方式："tiled"（等分）还是 "stacked"（手风琴式叠放）
    columnLayout: "tiled",

    // 手风琴叠放时，每个折叠起来的窗口露出多少标题栏（像素）
    accordionPeek: 36,

    // 手风琴叠放时，窗口高度的下限（再矮就没法用了）
    stackMinHeight: 150,

    // 按住这些修饰键 + 拖动鼠标：整组窗口左右滑动
    //
    // ⚠️ 这里**不能**用 ⌃⌥——那是 ResizeMouse 的"移动窗口"手势，
    // 两个插件都会动同一个窗口，互相抢，表现就是拖动卡顿、不跟手。
    // 用 ⌥⌘，和 ResizeMouse 的 ⌃⇧（调大小）/ ⌃⌥（移动）完全分开。
    //
    // 键盘热键那边用的是 ⌃⌥，但那是"按键"，和"鼠标拖动"是两回事，
    // 不会冲突。
    dragWindow: ["alt", "cmd"],

    // 按住这些修饰键 + 拖动鼠标：把窗口从平铺里"抬"出来拖动，
    // 松手落在你放的位置
    liftWindow: ["alt", "cmd", "shift"],

    // 按住这些修饰键 + 滚轮：整组窗口左右滑动
    scrollWindow: null,

    // 滚轮滑动时每一格移动多少像素
    scrollGain: 10,

    // 帧位置比较的容差（px）：窗口位置落在容差内就认为是我们自己动的
    frameEpsilon: 2,

    // 浮动窗口列表的持久化键
    floatingKey: "paperwm.floatingWindows",


    // 热键表（沿用 v1 init.lua 里的分配）。
    //
    // 基础组合键是 ⌃⌥（和 macOS 原生窗口平铺用的组合一致），
    // 导航用 vim 风格的 hjkl，加 ⇧ 是"交换"那一组。
    //
    // 方向键刻意不放在 ⌃⌥ 上——那是系统"窗口移到半屏"用的，
    // PaperWM 只监听不拦截，让系统照常处理。移动窗口到别的 Space
    // 用的是 ⌃⌥⌘ + 方向键。
    //
    // 写法是 JS 的数组形式：[[修饰键...], 键名]。
    // 也可以在加载后调用 PaperWM.bindHotkeys({...}) 覆盖。
    hotkeys: {
        // 焦点移动
        focus_left: [["alt", "ctrl"], "j"],
        focus_right: [["alt", "ctrl"], "l"],
        focus_up: [["alt", "ctrl"], "i"],
        focus_down: [["alt", "ctrl"], "k"],
        // 上一个 / 下一个窗口（和 focus_left/right 不同：这两个会跨列，
        // 用在叠放的列里切换展开哪一个）
        focus_prev: [["alt", "ctrl", "shift"], "p"],
        focus_next: [["alt", "ctrl", "shift"], "n"],

        // 交换窗口
        swap_left: [["alt", "ctrl", "shift"], "j"],
        swap_right: [["alt", "ctrl", "shift"], "l"],
        swap_up: [["alt", "ctrl", "shift"], "i"],
        swap_down: [["alt", "ctrl", "shift"], "k"],

        // 窗口尺寸与位置
        center_window: [["alt", "ctrl"], "h"],
        toggle_center_mode: [["alt", "ctrl", "shift"], "h"],
        anchor_window_left: [["alt", "ctrl", "cmd"], ","],
        anchor_window_right: [["alt", "ctrl", "cmd"], "."],
        full_width: [["alt", "ctrl"], "f"],
        cycle_width: [["alt", "ctrl"], "r"],
        cycle_height: [["alt", "ctrl", "shift"], "r"],
        reverse_cycle_width: [["alt", "ctrl", "cmd"], "r"],
        reverse_cycle_height: [["alt", "ctrl", "cmd", "shift"], "r"],
        increase_width: [["alt", "ctrl"], "o"],
        decrease_width: [["alt", "ctrl"], "u"],

        // 列的拆分与合并
        slurp_in: [["alt", "ctrl"], "y"],
        barf_out: [["alt", "ctrl", "shift"], "y"],
        toggle_stack: [["alt", "ctrl", "shift"], "s"],
        split_screen: [["alt", "ctrl"], "s"],

        // 浮动窗口
        toggle_floating: [["alt", "ctrl"], "p"],
        focus_floating: [["alt", "ctrl", "shift"], "f"],

        // 切换 Space
        switch_space_l: [["alt", "ctrl"], ","],
        switch_space_r: [["alt", "ctrl"], "."],
        switch_recent_space: [["alt", "ctrl", "cmd"], "6"],
        switch_space_1: [["alt", "ctrl"], "1"],
        switch_space_2: [["alt", "ctrl"], "2"],
        switch_space_3: [["alt", "ctrl"], "3"],
        switch_space_4: [["alt", "ctrl"], "4"],
        switch_space_5: [["alt", "ctrl"], "5"],
        switch_space_6: [["alt", "ctrl"], "6"],
        switch_space_7: [["alt", "ctrl"], "7"],
        switch_space_8: [["alt", "ctrl"], "8"],
        switch_space_9: [["alt", "ctrl"], "9"],

        // 聚焦第 n 个窗口
        focus_window_1: [["cmd", "shift"], "1"],
        focus_window_2: [["cmd", "shift"], "2"],
        focus_window_3: [["cmd", "shift"], "3"],
        focus_window_4: [["cmd", "shift"], "4"],
        focus_window_5: [["cmd", "shift"], "5"],
        focus_window_6: [["cmd", "shift"], "6"],
        focus_window_7: [["cmd", "shift"], "7"],
        focus_window_8: [["cmd", "shift"], "8"],
        focus_window_9: [["cmd", "shift"], "9"],
        focus_window_first: [["cmd", "shift"], "home"],
        focus_window_last: [["cmd", "shift"], "end"],

        // 把窗口移到第 n 个 Space
        move_window_1: [["alt", "ctrl", "shift"], "1"],
        move_window_2: [["alt", "ctrl", "shift"], "2"],
        move_window_3: [["alt", "ctrl", "shift"], "3"],
        move_window_4: [["alt", "ctrl", "shift"], "4"],
        move_window_5: [["alt", "ctrl", "shift"], "5"],
        move_window_6: [["alt", "ctrl", "shift"], "6"],
        move_window_7: [["alt", "ctrl", "shift"], "7"],
        move_window_8: [["alt", "ctrl", "shift"], "8"],
        move_window_9: [["alt", "ctrl", "shift"], "9"],

        // 把窗口移到相邻显示器的 Space 上
        move_window_l: [["alt", "ctrl", "cmd"], "left"],
        move_window_r: [["alt", "ctrl", "cmd"], "right"],
        move_window_u: [["alt", "ctrl", "cmd"], "up"],
        move_window_d: [["alt", "ctrl", "cmd"], "down"],

        // 维护
        refresh_windows: [["alt", "ctrl", "shift"], "w"],
        refresh_windows_forcedly: [["alt", "ctrl", "shift"], "t"],
        dump_state: [["alt", "ctrl", "shift"], "d"],
    },
};

// ---------------------------------------------------------------- 窗口排除规则
//
// 每条规则针对一个应用（按显示名匹配），rejectTitles 里的每条是一个
// 正则字符串，匹配窗口标题就排除该窗口（标题为 null 的窗口不受影响）。
//
// 说明：v1 用的是 Lua 模式（^...$），这里换成 JS 正则字符串。
// v1 的 "^画中画$" 这种写法在这里要写成 "/^画中画$/" 或者直接用
// "^画中画$"（下面两种写法都支持）。

const defaultRules = {
    // Hammerspoon 自己的控制台不该被平铺
    "Hammerspoon": {
        rejectTitles: ["^Hammerspoon Console$", "^Console$", "^控制台$"],
    },
    // Finder 的简介窗口
    "Finder": {
        rejectTitles: ["^简介$", "^Info$"],
    },
    "访达": {
        rejectTitles: ["^简介$", "^Info$"],
    },
    // 微信的图片预览、通话窗口
    "WeChat": {
        rejectTitles: ["^图片和视频$", "^图片预览$", "^Image Preview$",
                       "^视频通话$", "^Video Call$", "^语音通话$", "^Audio Call$"],
    },
    "微信": {
        rejectTitles: ["^图片和视频$", "^图片预览$", "^Image Preview$",
                       "^视频通话$", "^Video Call$", "^语音通话$", "^Audio Call$"],
    },
    // 浏览器的画中画小窗
    "Safari": {
        rejectTitles: ["^画中画$", "^Picture in Picture$", "^Picture-in-Picture$"],
    },
    "Safari浏览器": {
        rejectTitles: ["^画中画$", "^Picture in Picture$", "^Picture-in-Picture$"],
    },
    "Google Chrome": {
        rejectTitles: ["^画中画$", "^Picture in Picture$", "^Picture-in-Picture$"],
    },
    "Microsoft Edge": {
        rejectTitles: ["^画中画$", "^Picture in Picture$", "^Picture-in-Picture$"],
    },
    "Arc": {
        rejectTitles: ["^画中画$", "^Picture in Picture$", "^Picture-in-Picture$"],
    },
    "Brave Browser": {
        rejectTitles: ["^画中画$", "^Picture in Picture$", "^Picture-in-Picture$"],
    },
    // 音乐 App 的迷你播放条
    "音乐": {
        rejectTitles: ["^迷你播放器$", "^MiniPlayer$", "^Mini Player$"],
    },
    "Music": {
        rejectTitles: ["^迷你播放器$", "^MiniPlayer$", "^Mini Player$"],
    },
    "网易云音乐": {
        rejectTitles: ["^迷你播放器$", "^MiniPlayer$", "^Mini Player$"],
    },
    "NeteaseMusic": {
        rejectTitles: ["^迷你播放器$", "^MiniPlayer$", "^Mini Player$"],
    },
    // Clash Verge
    "Clash Verge": {
        rejectTitles: ["^Clash Verge$"],
    },
};

// 按 Bundle ID 排除整个进程产生的窗口
const defaultBundleRules = {
    // 快捷指令的对话框宿主：它自己会弹一个窗口，不该被平铺
    "com.apple.WorkflowKit.ShortcutsViewService": true,
};

module.exports = {
    config,
    defaultRules,
    defaultBundleRules,
    DEFAULT_GAP,
};
