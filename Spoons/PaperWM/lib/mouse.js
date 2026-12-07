// PaperWM — 鼠标交互
//
// v1 的 events.lua 里有三个基于鼠标的功能：
//
//   drag_window  按住修饰键 + 拖动鼠标 → 整个 Space 的窗口一起左右滑动
//   lift_window  按住修饰键 + 拖动鼠标 → 把窗口从平铺里"抬"出来拖动，
//                松手后放回平铺
//   scroll_window 按住修饰键 + 滚轮     → 整组窗口左右滑动
//
// 滑动依赖"虚拟 X 坐标"：窗口被拖到屏幕外时，真实 frame 已经不能表达
// 它们的相对位置了，所以要额外记一份虚拟坐标（state.xPositions）。
//
// v1 用协程 + 定时器来节流（鼠标事件一秒能来 100~200 次，每次都改
// 窗口位置会让 AX 调用排队积压）。二代不用协程，直接按时间戳节流：
// 累计位移，到 16ms 边界才真正下发一次。

"use strict";

const state = require("./state");
const { config } = require("./config");
const tiling = require("./tiling");
const actions = require("./actions");

const APPLY_INTERVAL_MS = 16;   // 约 60Hz

const mouse = {
    tap: null,

    // 滑动中
    sliding: false,
    slideSpaceId: null,       // 正在滑动的 Space
    slideScreenFrame: null,   // 滑动时锁存的屏幕范围
    slideItems: [],           // [{ win, x }]  虚拟坐标
    pendingDx: 0,
    lastApplyAt: 0,

    // 鼠标事件的监听（每个事件类型一个）
    taps: [],

    // "用户点了"的回调（由 events.js 装上）
    //
    // 焦点兜底要用：有些应用（QQ 这类 Electron 应用）不发 AX 焦点通知，
    // 而点击一个**已经是焦点**的窗口压根不会产生焦点变化——
    // 这种时候连事件都没有，只能靠"用户点了"这个动作来问系统焦点是谁。
    onPointerDown: null,

    // 抬起中
    lifted: null,             // 正在被"抬起"的窗口
    liftedSpaceId: null,      // 抬起时它原本所在的 Space
    liftAnchor: null,         // 抓取点 { win, frameX, frameY, mouseX, mouseY }

};

/** 该 Space 上所有受管窗口（按列顺序） */
function slidingWindows(spaceId) {
    const columns = state.columns.get(spaceId);
    if (!columns) return [];
    const result = [];
    for (const column of columns) {
        for (const win of column) result.push(win);
    }
    return result;
}

/** 立刻把累计的位移应用出去 */
function flush() {
    if (mouse.pendingDx === 0 || !mouse.sliding) return;

    const screenFrame = mouse.slideScreenFrame;
    const leftMargin = screenFrame.x + config.screenMargin;
    const rightMargin = screenFrame.x + screenFrame.w - config.screenMargin;

    for (const item of mouse.slideItems) {
        const win = item.win;
        const frame = win.frame;
        if (!frame) continue;

        item.x += mouse.pendingDx;

        // 窗口不能完全移出屏幕，超出的部分堆在边缘
        const x = Math.max(leftMargin - frame.w, Math.min(item.x, rightMargin));
        // 只改 x，尺寸不变
        tiling.moveWindow(win, { x: x, y: frame.y, w: frame.w, h: frame.h }, true);
    }
    mouse.pendingDx = 0;
}

/** 开始滑动 */
function beginSlide(spaceId, screenFrame) {
    const positions = tiling.virtualPositions(spaceId);

    // 把窗口和它们的虚拟坐标缓存下来——拖动过程中每一帧都要用到，
    // 反复查窗口很贵
    mouse.slideItems = [];
    for (const win of slidingWindows(spaceId)) {
        const x = positions.get(win.id);
        if (x == null) {
            // 这个 Space 还没排过版（没有虚拟坐标），就用当前的真实位置
            const frame = win.frame;
            if (!frame) continue;
            mouse.slideItems.push({ win: win, x: frame.x });
            continue;
        }
        mouse.slideItems.push({ win: win, x: x });
    }

    mouse.sliding = true;
    mouse.slideSpaceId = spaceId;
    mouse.slideScreenFrame = screenFrame;
    mouse.pendingDx = 0;
    mouse.lastApplyAt = Date.now();
}

/**
 * 结束滑动。
 *
 * v1 的做法：把剩下的位移应用掉，然后看看焦点窗口是不是被拖出屏幕了——
 * 是的话把焦点交给那个方向上第一个看得见的窗口（换焦点会触发重排），
 * 否则就用同样的焦点窗口重新排一遍。
 */
function endSlide() {
    if (!mouse.sliding) return;

    flush();
    mouse.sliding = false;

    const spaceId = mouse.slideSpaceId;
    const screenFrame = mouse.slideScreenFrame;
    mouse.slideSpaceId = null;
    mouse.slideScreenFrame = null;
    mouse.slideItems = [];

    if (spaceId == null || !screenFrame) return;

    const focused = hs.window.focusedWindow();
    if (!focused) return;

    const frame = focused.frame;
    if (!frame) return;

    let visible = null;
    if (frame.x < screenFrame.x) {
        visible = tiling.firstVisibleWindow(spaceId, screenFrame, tiling.Direction.LEFT);
    } else if (frame.x + frame.w > screenFrame.x + screenFrame.w) {
        visible = tiling.firstVisibleWindow(spaceId, screenFrame, tiling.Direction.RIGHT);
    }

    if (visible && visible.id !== focused.id) {
        // 换焦点会触发重排
        visible.focus();
    } else {
        tiling.tileSpace(spaceId);
    }
}

/**
 * 把抬起来的窗口放回平铺布局。
 *
 * 关键在于"放到哪一列"：按松手时窗口的水平位置决定——
 * 落在哪一列的范围内，就插进哪一列。这样把窗口拖到屏幕别的地方，
 * 松手后它就留在那儿了。
 */
function dropLifted(win) {
    if (!win) return;

    // 先取消浮动标记，再按位置插回布局
    state.floating.delete(win.id);
    state.transient.delete(win.id);
    actions.persistFloating();

    const spaceId = actions.spaceIdOf(win);
    if (spaceId == null) {
        actions.addWindow(win);
        return;
    }

    // addWindow 默认会优先插到"上一个焦点窗口"右边，
    // 但拖放的时候应该以位置为准，所以这里先把锚点让开
    const savedPrev = state.prevFocused;
    state.prevFocused = null;
    const added = actions.addWindow(win);
    state.prevFocused = savedPrev;

    if (added != null) {
        tiling.tileSpace(added);
    }
    win.focus();
}

/**
 * 把抬起来的窗口拖到指定位置。
 *
 * 两个要点：
 *
 * 1. **位置从"抓取点"算起**，不是从窗口当前的位置累加。
 *    累加的话，窗口只要被系统挪动过一次（聚焦时滚进屏幕、应用自己
 *    调整位置……），那个偏移就会一直跟着窗口走，看起来像是被一个
 *    固定方向的力在牵引。从抓取点算，窗口就严格跟着鼠标走。
 *
 * 2. **只改位置，不改大小**。拖动过程中大小本来就不该变，而设置
 *    大小会让一些应用顺手调整位置（挂载点、标题栏偏移之类），
 *    表现出来就是"斜着走"。这里直接设 AXPosition，绕开
 *    HS2 设置 frame 时那套 enhanced-UI 的开关（一次拖动能省掉
 *    4 次 AX 往返）。
 */
function dragLiftedTo(location) {
    const anchor = mouse.liftAnchor;
    if (!anchor) return;

    const win = anchor.win;
    const x = anchor.frameX + (location.x - anchor.mouseX);
    const y = anchor.frameY + (location.y - anchor.mouseY);

    try {
        win.axElement().setAttributeValue("AXPosition", new HSPoint(x, y));
    } catch (err) {
        // 退回到普通方式
        const frame = win.frame;
        if (frame) {
            tiling.moveWindow(win, { x: x, y: y, w: frame.w, h: frame.h }, true);
        }
    }
}

/** 找到鼠标下面的受管窗口 */
function windowUnderCursor(x, y) {
    const spaceId = tiling.currentSpaceId();
    if (spaceId == null) return null;

    for (const win of slidingWindows(spaceId)) {
        const frame = win.frame;
        if (!frame) continue;
        if (x >= frame.x && x <= frame.x + frame.w && y >= frame.y && y <= frame.y + frame.h) {
            return win;
        }
    }
    return null;
}

/**
 * 修饰键是否与配置完全一致。
 *
 * v1 用的是 flags:containExactly()——多一个键（比如 shift）就不算。
 * 这里保持一致：⌃⌥ 拖动是滑动，⌃⌥⇧ 拖动是抬起，两种不能混。
 *
 * ⚠️ 二代的 flags 数组里除了 "cmd"、"alt" 这些基本名，还带着
 * 哪一侧按下的名字——按住左⌘是 ["cmd", "leftCmd"]，按住右⌘是
 * ["cmd", "rightCmd"]。v1 的 hs.eventtap 没有这些"侧面"名字，
 * 所以直接照搬 containExactly 的写法会永远匹配不上。
 *
 * 所以这里只取基本名来比，"left"/"right" 开头的一律忽略。
 * fn 和 capslock 也不参与比较：fn 是修饰键但不影响意图，
 * capslock 是个开关状态，开着的时候不该拦住拖动。
 */
const PRIMARY_FLAGS = new Set(["cmd", "shift", "alt", "ctrl", "fn", "capslock"]);
const IGNORED_FLAGS = new Set(["fn", "capslock"]);

function primaryFlags(flags) {
    const result = [];
    if (!flags) return result;
    for (const flag of flags) {
        if (!PRIMARY_FLAGS.has(flag)) continue;   // 跳过 leftCmd / rightAlt 之类
        if (IGNORED_FLAGS.has(flag)) continue;
        result.push(flag);
    }
    return result;
}

/**
 * 这次点击是不是"普通点击"（没有按着任何修饰键）。
 *
 * fn 和 capslock 不算——它们不影响意图。
 */
function isPlainClick(flags) {
    const active = primaryFlags(flags);
    for (const flag of active) {
        if (flag === "alt" || flag === "ctrl" || flag === "cmd" || flag === "shift") return false;
    }
    return true;
}

function flagsMatch(flags, mods) {
    if (!mods || mods.length === 0) return false;
    const active = primaryFlags(flags);
    if (active.length !== mods.length) return false;
    for (const mod of mods) {
        if (!active.includes(mod)) return false;
    }
    return true;
}

/**
 * 鼠标事件的类型。
 *
 * ⚠️ 必须靠"挂在哪个 watcher 上"来分辨，不能靠 event.type。
 *
 * 二代 beta.5 的事件对象上没有暴露 type 这个属性（读出来是 undefined），
 * 所以 `event.type === hs.eventtap.eventTypes.leftMouseDown` 永远不成立，
 * 整个鼠标处理根本进不去任何分支——拖动手势看起来就是"完全没反应"。
 *
 * 现在每个事件类型单独挂一个 watcher，类型由闭包传进来。
 * （新版的 hs.eventtap 确实有 event.type，但既然 beta.5 上没有，
 *   按 watcher 分就是唯一两边都管用的写法。）
 */
const EV_DOWN = "down";
const EV_DRAGGED = "dragged";
const EV_UP = "up";
const EV_SCROLL = "scroll";

/**
 * 鼠标事件的处理逻辑。
 *
 * kind 由外面传进来（见上面的说明）。没传的时候退回老的写法，
 * 让"直接喂假事件测试"这种用法还能рабо。
 */
function handleMouseEvent(event, kind) {
    if (!kind) {
        const T = hs.eventtap.eventTypes;
        if (event.type === T.leftMouseDown) kind = EV_DOWN;
        else if (event.type === T.leftMouseDragged) kind = EV_DRAGGED;
        else if (event.type === T.leftMouseUp) kind = EV_UP;
        else if (event.type === T.scrollWheel) kind = EV_SCROLL;
        else return hs.eventtap.emit;
    }

    const flags = event.flags || [];
    const location = event.location;

        if (kind === EV_DOWN) {
            // 拖动增量是拿相邻两次事件的位置差算出来的，
            // 所以按下时就得记下起点
            mouse.lastX = location.x;
            mouse.lastY = location.y;

            if (config.dragWindow && flagsMatch(flags, config.dragWindow)) {
                const win = windowUnderCursor(location.x, location.y);
                if (win) {
                    const index = state.index.get(win.id);
                    const space = index ? hs.screen.spaceForID(index.space) : null;
                    const screen = space ? space.screen : null;
                    if (screen) {
                        beginSlide(index.space, screen.frame);
                        return hs.eventtap.consume;
                    }
                }
            } else if (config.liftWindow && flagsMatch(flags, config.liftWindow)) {
                const win = windowUnderCursor(location.x, location.y);
                if (win) {
                    // 抬起来：临时变成浮动窗口
                    mouse.lifted = win;
                    mouse.liftedSpaceId = state.index.get(win.id)
                        ? state.index.get(win.id).space : null;

                    // 记下"抓取点"：窗口当时的位置 + 鼠标当时的位置。
                    // 之后窗口的位置一律从这两个值算起——
                    // 这样不管中间发生了什么（聚焦时系统把窗口滚进屏幕、
                    // 应用自己调整位置……），窗口都严格跟着鼠标走，
                    // 不会被一个固定方向的偏移拽着跑。
                    const grabbed = win.frame;
                    mouse.liftAnchor = {
                        win: win,
                        frameX: grabbed ? grabbed.x : location.x,
                        frameY: grabbed ? grabbed.y : location.y,
                        mouseX: location.x,
                        mouseY: location.y,
                    };

                    // silent：lift 是拖动手势，不弹提示
                    actions.toggleFloating(win, true);
                    return hs.eventtap.consume;
                }
            }

            // 通知外面"用户点了"——焦点兜底要用。
            //
            // 放在滑动/抬起这两个分支**之后**：那两种手势已经在改了布局，
            // 这时候再来一次重排会打架。
            // 普通点击才会走到这里。
            // 只在**没有修饰键**的时候通知。按着 ⌃⌥ / ⌃⌥⇧ 是在做拖动手势，
            // 不该在这里插手——免得"点一下窗口它就跳到正中间"，
            // 把接下来的拖动给搅了。
            if (mouse.onPointerDown && isPlainClick(flags)) {
                try {
                    mouse.onPointerDown(location);
                } catch (err) {
                    // 钩子出错不能影响点击
                }
            }

            return hs.eventtap.emit;
        }

        if (kind === EV_DRAGGED) {
            if (mouse.sliding) {
                // 用增量：鼠标事件给的是当前位置，差值才是位移
                const dx = location.x - mouse.lastX;
                mouse.lastX = location.x;
                mouse.pendingDx += dx;

                const now = Date.now();
                if (now - mouse.lastApplyAt >= APPLY_INTERVAL_MS) {
                    mouse.lastApplyAt = now;
                    flush();
                }
                return hs.eventtap.consume;
            }
            if (mouse.lifted) {
                // 跟着鼠标拖
                dragLiftedTo(location);
                mouse.lastX = location.x;
                mouse.lastY = location.y;
                return hs.eventtap.consume;
            }
            mouse.lastX = location.x;
            mouse.lastY = location.y;
            return hs.eventtap.emit;
        }

        if (kind === EV_UP) {
            mouse.lastX = null;
            mouse.lastY = null;

            if (mouse.sliding) {
                endSlide();
                return hs.eventtap.consume;
            }
            if (mouse.lifted) {
                // 松手：放回平铺。
                //
                // 放回去的时候要按"松手时窗口所在的位置"重新插入，
                // 而不是回到原来那一列——这样才能把窗口拖到新的位置。
                const win = mouse.lifted;
                mouse.lifted = null;
                dropLifted(win);
                return hs.eventtap.consume;
            }
            return hs.eventtap.emit;
        }

        if (kind === EV_SCROLL) {
            if (!config.scrollWindow || !flagsMatch(flags, config.scrollWindow)) {
                return hs.eventtap.emit;
            }
            const delta = event.scrollingDeltaX || 0;
            if (!delta) return hs.eventtap.emit;

            const focused = hs.window.focusedWindow();
            if (!focused) return hs.eventtap.emit;
            const index = state.index.get(focused.id);
            if (!index) return hs.eventtap.emit;
            const space = hs.screen.spaceForID(index.space);
            if (!space || !space.screen) return hs.eventtap.emit;

            if (!mouse.sliding) {
                beginSlide(index.space, space.screen.frame);
            }
            mouse.pendingDx += delta * config.scrollGain;
            const now = Date.now();
            if (now - mouse.lastApplyAt >= APPLY_INTERVAL_MS) {
                mouse.lastApplyAt = now;
                flush();
            }
            return hs.eventtap.consume;
        }

    return hs.eventtap.emit;
}

/**
 * 挂上鼠标事件监听。
 *
 * ⚠️ 每个事件类型挂**一个** watcher，不要挂一个监听好几种类型的。
 *
 * 原因：二代 beta.5 的事件对象上没有 type 属性（读出来是 undefined），
 * 分辨事件类型只能靠"挂在哪个 watcher 上"。挂成一个的话，
 * 回调里没法知道来的是按下还是拖动还是松开，整个鼠标处理就是死的。
 */
function start() {
    if (mouse.taps.length > 0) return;

    const T = hs.eventtap.eventTypes;
    const add = (type, kind) => {
        const tap = hs.eventtap.addWatcher([type], (event) => handleMouseEvent(event, kind), false);
        if (!tap) {
            console.error("PaperWM: 鼠标监听挂不上（" + kind + "）");
            return;
        }
        tap.start();
        mouse.taps.push(tap);
    };

    add(T.leftMouseDown, EV_DOWN);
    add(T.leftMouseDragged, EV_DRAGGED);
    add(T.leftMouseUp, EV_UP);
    if (config.scrollWindow) add(T.scrollWheel, EV_SCROLL);
}

function stop() {
    for (const tap of mouse.taps) {
        try {
            hs.eventtap.removeWatcher(tap);
        } catch (err) {
            // 忽略
        }
    }
    mouse.taps = [];
    mouse.sliding = false;
    mouse.lifted = null;
    mouse.liftAnchor = null;
    mouse.pendingDx = 0;
    mouse.slideItems = [];
    mouse.slideSpaceId = null;
    mouse.slideScreenFrame = null;
}

module.exports = {
    start,
    stop,
    endSlide,
    beginSlide,
    flush,
    windowUnderCursor,
    handleMouseEvent,
    flagsMatch,
    isPlainClick,
    primaryFlags,
    mouse,
};
