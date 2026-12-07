// PaperWM — 按应用记住窗口大小
//
// 问题：关掉一个窗口再打开，新窗口是应用的默认尺寸，
// 不是你之前调好的那个。布局就跟着变了——原来那列是 700 宽，
// 新窗口一上来就是 900，整列被撑宽。
//
// 做法：窗口关掉之前把它的尺寸记下来（按应用），
// 同一个应用下次开新窗口时，先把尺寸设成记住的那个，再进布局。
//
// 按应用记，不按标题记——同一个应用的窗口大小通常是一致的，
// 而且标题会变（文件名、网页标题……），按标题记等于记不住。
//
// 存放在 userdefaults 里，键名见 config.sizeKey。

"use strict";

const { config } = require("./config");

// 应用 -> { w, h }
const sizes = new Map();

/** 读出来的 userdefaults 是不是还没初始化 */
let loaded = false;

/** 应用的键：优先 bundle ID（改名了也不会失效），退回应用名 */
function appKey(win) {
    if (!win || !win.application) return null;
    const app = win.application;
    const bundle = app.bundleID;
    if (bundle) return String(bundle);
    const name = app.name;
    return name ? String(name) : null;
}

/** 从 userdefaults 里读出来 */
function load() {
    if (loaded) return;
    loaded = true;
    try {
        const raw = hs.userdefaults.get(config.sizeKey);
        if (typeof raw !== "string" || !raw) return;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object") return;
        for (const [key, value] of Object.entries(parsed)) {
            if (!value || typeof value.w !== "number" || typeof value.h !== "number") continue;
            sizes.set(key, { w: value.w, h: value.h });
        }
    } catch (err) {
        console.error("PaperWM: 读取窗口尺寸失败：" + err.message);
    }
}

/** 写回 userdefaults */
function save() {
    try {
        const obj = {};
        for (const [key, value] of sizes) obj[key] = value;
        hs.userdefaults.set(config.sizeKey, JSON.stringify(obj));
    } catch (err) {
        console.error("PaperWM: 保存窗口尺寸失败：" + err.message);
    }
}

/**
 * 记下某个窗口的尺寸。
 *
 * 在两个时机调用：
 *   · 窗口被关掉之前（最要紧——这正是"关掉再打开"的场景）
 *   · 用户自己改了窗口大小
 *
 * @param {object} win HSWindow
 * @param {object=} frame 用哪个 frame；不传就读窗口当前的
 */
function remember(win, frame) {
    if (!win) return false;
    const key = appKey(win);
    if (!key) return false;

    const f = frame || win.frame;
    if (!f) return false;

    // 太小的尺寸不记——那多半是窗口正在被拆成很窄的一列，
    // 记住了下次开窗口会开出一个怪东西
    if (f.w < 120 || f.h < 120) return false;

    const previous = sizes.get(key);
    if (previous && Math.abs(previous.w - f.w) < 1 && Math.abs(previous.h - f.h) < 1) {
        return false;   // 没变，不用写
    }

    sizes.set(key, { w: Math.round(f.w), h: Math.round(f.h) });
    save();
    return true;
}

/**
 * 把记住的尺寸应用到新窗口上。
 *
 * @param {object} win HSWindow
 * @returns {boolean} 有没有真的改
 */
function apply(win) {
    if (!win) return false;
    const key = appKey(win);
    if (!key) return false;

    const size = sizes.get(key);
    if (!size) return false;

    const frame = win.frame;
    if (!frame) return false;

    // 尺寸一样就不用碰
    if (Math.abs(frame.w - size.w) < 1 && Math.abs(frame.h - size.h) < 1) return false;

    // 只改大小，不动位置——位置交给布局去排
    const target = { x: frame.x, y: frame.y, w: size.w, h: size.h };
    try {
        win.frame = new HSRect(target.x, target.y, target.w, target.h);
        return true;
    } catch (err) {
        console.error("PaperWM: 应用记住的尺寸失败：" + err.message);
        return false;
    }
}

/** 某个应用记住的尺寸（调试用） */
function get(win) {
    const key = appKey(win);
    return key ? (sizes.get(key) || null) : null;
}

/** 忘掉某个应用的尺寸 */
function forget(win) {
    const key = appKey(win);
    if (!key || !sizes.has(key)) return false;
    sizes.delete(key);
    save();
    return true;
}

/** 全部清掉 */
function clear() {
    sizes.clear();
    save();
}

module.exports = {
    load,
    remember,
    apply,
    get,
    forget,
    clear,
    appKey,
};
