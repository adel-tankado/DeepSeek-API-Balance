// The OpenCode 2.5 (Electron) part of this plugin: 2.5 loads gui-experimental.cjs from a plugin folder,
// 2.6+ loads plugin.toml first and never reads this file. The same two pills as init.js above the session composer:
// the balance with a gauge (a click opens the usage page in the default browser) and the low or high rate period
// (a click opens China's holiday schedule on gov.cn). The gauge's settings come from the plugin's options in
// opencode.json alone: 2.5 has no settings page for it.
"use strict";
const { Plugin, ComposerPill, createKeyed } = require("@opencode/plugin/gui");
const { createSignal, onCleanup } = require("solid-js");

const EVERY_MS = 60 * 1000;
const REFRESH_ON = [
    "session.execution.succeeded",
    "session.execution.failed",
    "session.execution.interrupted",
    "credential.updated",
    "credential.switched",
];
// shortcut: a copy of balance.js, because 2.5 loads one file and no relative require; delete this file once every OpenCode is on 2.6+.
const SYMBOLS = { CNY: "¥", USD: "$" };
const USAGE_URL = "https://platform.deepseek.com/usage";
const HINT = "Click to open usage on platform.deepseek.com.";
const RATE_HINT = "Click to open China's holiday schedule on gov.cn.";
const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// DeepSeek doubles its prices on weekdays 01:00–04:00 and 06:00–10:00 UTC (api-docs.deepseek.com/quick_start/pricing).
const PEAK_UTC = [
    [1, 4],
    [6, 10],
];
// China's public holidays are off-peak too: the State Council's notice the rate pill opens, and its weekday dates.
// shortcut: 2027 only (notice of 2026-11-05); add 2028 and its notice once it is out, around November 2027.
const HOLIDAYS_URL = "https://www.gov.cn/zhengce/zhengceku/202611/content_7085102.htm";
const CN_HOLIDAYS = [
    "2027-01-01",
    "2027-02-05", "2027-02-08", "2027-02-09", "2027-02-10", "2027-02-11", "2027-02-12",
    "2027-04-05",
    "2027-05-03", "2027-05-04", "2027-05-05",
    "2027-06-09",
    "2027-09-15",
    "2027-10-01", "2027-10-04", "2027-10-05", "2027-10-06", "2027-10-07",
];
// The gauge's colours from the lowest balance to the highest.
const COLORS = [
    ["red", "#E5484D"],
    ["orange", "#F2711C"],
    ["green", "#2FA36B"],
    ["blue", "#36B3F0"],
    ["gold", "#F5B400"],
];
// What the user can change, in USD: where each colour after red starts, and from what balance the gauge is full.
const SETTINGS = [
    {
        key: "orange",
        title: "Orange from",
        description: "The balance in USD from which the gauge turns orange. Below it, it is red.",
        value: 1.5,
    },
    { key: "green", title: "Green from", description: "The balance in USD from which the gauge turns green.", value: 3 },
    {
        key: "lightBlue",
        title: "Light blue from",
        description: "The balance in USD from which the gauge turns light blue.",
        value: 5,
    },
    { key: "gold", title: "Gold from", description: "The balance in USD from which the gauge turns gold.", value: 10 },
    {
        key: "full",
        title: "Full gauge from",
        description: "The balance in USD from which the gauge is full. Below it, it drops a quarter at a time.",
        value: 5,
    },
];
const LEVELS = [0, 25, 50, 75, 100];
// Fixed colours, as the theme's own colours vary: a light green moon, a light orange flame.
const MOON =
    '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16" fill="none">' +
    '<path d="M10.2 2.3A6 6 0 1 0 13.8 11.4A5.2 5.2 0 0 1 10.2 2.3Z" fill="#6FCF97"/></svg>';
const FLAME =
    '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16" fill="none">' +
    '<path d="M8 1.5C8.7 4 12.5 5.6 12.5 9.7A4.5 4.5 0 0 1 3.5 9.7C3.5 7.5 4.6 6 5.9 5C6 6.6 6.7 7.6 7.7 8C7.1 5.9 7.3 3.5 8 1.5Z" fill="#FFA94D"/></svg>';

// The DeepSeek key OpenCode itself uses: the active "deepseek" entry of GET /api/credential.
function pickKey(body) {
    const list = body && Array.isArray(body.data) ? body.data : [];
    const keys = list.filter(
        (c) => c && c.integrationID === "deepseek" && c.value && c.value.type === "key" && c.value.key,
    );
    const chosen = keys.find((c) => c.active) || keys[keys.length - 1];
    return chosen ? chosen.value.key : null;
}

function amount(value) {
    const n = Number(value);
    return Number.isFinite(n) ? n.toFixed(2) : String(value);
}

function money(info) {
    const symbol = SYMBOLS[info.currency];
    return symbol ? `${symbol}${amount(info.total_balance)}` : `${amount(info.total_balance)} ${info.currency}`;
}

function fail(reason) {
    return { label: "DeepSeek —", title: `DeepSeek API balance unavailable: ${reason}.`, icon: "gauge" };
}

// The settings from `layers`, the first layer with a value winning key by key (the settings page, then
// opencode.json), over the defaults: { value, bad }. A value is a number of USD, with a dot or a comma; the colours must
// go up and the gauge be full above 0. While they don't, `value` is null and `bad` names the keys at fault.
function limits(layers) {
    const value = /** @type {Record<string, number>} */ ({});
    const bad = [];
    for (const setting of SETTINGS) {
        value[setting.key] = setting.value;
        const raw = layers.map((layer) => layer && layer[setting.key]).find((v) => v != null && String(v).trim() !== "");
        if (raw === undefined) continue;
        const n = Number(String(raw).trim().replace(",", "."));
        if (Number.isFinite(n) && n >= 0 && (setting.key !== "full" || n > 0)) value[setting.key] = n;
        else bad.push(setting.key);
    }
    const order = ["orange", "green", "lightBlue", "gold"];
    for (let i = 1; i < order.length; i++) {
        if (!(value[order[i]] > value[order[i - 1]])) bad.push(order[i - 1], order[i]);
    }
    return { value: bad.length ? null : value, bad: bad.filter((key, i) => bad.indexOf(key) === i) };
}

const DEFAULTS = limits([]).value;

// The gauge for a USD balance under settings `t` (the defaults if none): "gauge-<colour>-<percent full>", or the plain
// "gauge" without a balance.
function gaugeIcon(usd, t) {
    if (usd === null || !Number.isFinite(usd)) return "gauge";
    const s = t || DEFAULTS;
    const color = COLORS[[s.orange, s.green, s.lightBlue, s.gold].filter((from) => usd >= from).length][0];
    const level = Math.max(0, Math.min(4, Math.floor((usd / s.full) * 4))) * 25;
    return `gauge-${color}-${level}`;
}

// The balance pill's text and gauge for a GET /user/balance answer, under gauge settings `t`.
function view(body, t) {
    const infos = body && Array.isArray(body.balance_infos) ? body.balance_infos : [];
    if (infos.length === 0) return fail("DeepSeek returned no balance");
    const details = infos.map(
        (i) => `${money(i)} (topped up ${amount(i.topped_up_balance)}, granted ${amount(i.granted_balance)})`,
    );
    const empty = body.is_available === false ? " Not enough balance for API calls." : "";
    const usd = infos.find((i) => i.currency === "USD");
    return {
        label: infos.map(money).join(" · "),
        title: `DeepSeek API balance: ${details.join(", ")}.${empty}`,
        icon: gaugeIcon(usd ? Number(usd.total_balance) : null, t),
    };
}

// What the balance pill shows: the balance, its gauge, and the click hint.
function balancePill(shown) {
    return { label: shown.label, title: `${shown.title} ${HINT}`, icon: shown.icon };
}

function pad(n) {
    return String(n).padStart(2, "0");
}

// Whether DeepSeek charges peak prices at all on the UTC day that starts at `midnight`.
function peakDay(midnight) {
    const date = new Date(midnight);
    const day = `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
    return date.getUTCDay() !== 0 && date.getUTCDay() !== 6 && !CN_HOLIDAYS.includes(day);
}

// The price period `nowMs` falls in and when it ends: { peak, until }, until null if no peak in two weeks.
function period(nowMs) {
    const midnight = nowMs - (nowMs % DAY);
    if (peakDay(midnight)) {
        for (const [from, to] of PEAK_UTC) {
            if (nowMs >= midnight + from * HOUR && nowMs < midnight + to * HOUR) {
                return { peak: true, until: midnight + to * HOUR };
            }
        }
    }
    for (let day = midnight; day < midnight + 15 * DAY; day += DAY) {
        if (!peakDay(day)) continue;
        for (const [from] of PEAK_UTC) {
            if (day + from * HOUR > nowMs) return { peak: false, until: day + from * HOUR };
        }
    }
    return { peak: false, until: null };
}

// `ms` in local time, `offsetAt(ms)` being the UTC offset in seconds then:
// "13:00" the same day, "Mon 04:00" within a week, "Feb 15 04:00" later.
function when(ms, nowMs, offsetAt) {
    const local = ms + offsetAt(ms) * 1000;
    const date = new Date(local);
    const time = `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
    const days = Math.floor(local / DAY) - Math.floor((nowMs + offsetAt(nowMs) * 1000) / DAY);
    if (days === 0) return time;
    if (days < 7) return `${WEEKDAYS[date.getUTCDay()]} ${time}`;
    return `${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()} ${time}`;
}

// The next moment the price period may change: the next window edge, on any day.
function nextPeakEdge(nowMs) {
    const midnight = nowMs - (nowMs % DAY);
    const edges = [];
    for (const day of [midnight, midnight + DAY]) {
        for (const [from, to] of PEAK_UTC) edges.push(day + from * HOUR, day + to * HOUR);
    }
    return edges.find((edge) => edge > nowMs);
}

// The rate pill at `nowMs`: high rate with a flame at peak, low rate with a moon otherwise.
function ratePill(nowMs, offsetAt) {
    const { peak, until } = period(nowMs);
    if (until === null) return null;
    const at = when(until, nowMs, offsetAt);
    const title = peak ? `High rate: DeepSeek peak prices (×2) until ${at}.` : `Low rate: DeepSeek off-peak prices until ${at}.`;
    return { label: `${peak ? "high" : "low"} rate until ${at}`, title: `${title} ${RATE_HINT}`, icon: peak ? "flame" : "moon" };
}

function pt(p) {
    return `${Number(p[0].toFixed(2))} ${Number(p[1].toFixed(2))}`;
}

// The faint part of the dial looks like 35 % of its colour on white; a colour mixed 7:2 with white and drawn at 45 %
// looks the same there but stays visible on dark themes. currentColor is tinted by the theme, so it stays at 35 %.
function pale(color) {
    if (!color.startsWith("#")) return `stroke="${color}" opacity="0.35"`;
    const mix = (i) => Math.round((parseInt(color.slice(i, i + 2), 16) * 7 + 255 * 2) / 9).toString(16).padStart(2, "0");
    return `stroke="#${mix(1)}${mix(3)}${mix(5)}" opacity="0.45"`;
}

// The gauge in `color`: a faint half dial round (8, 9.9) of radius 6.6, its coloured part up to `level` percent,
// a needle 4.6 long pointing there, and a base line.
function gaugeSvg(color, level) {
    const angle = (Math.PI * level) / 100;
    const at = (r) => pt([8 - r * Math.cos(angle), 9.9 - r * Math.sin(angle)]);
    const dial = "M1.4 9.9A6.6 6.6 0 0 1 ";
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16" fill="none">' +
        `<path d="${dial}14.6 9.9" ${pale(color)} stroke-width="2.5" stroke-linecap="round" fill="none"/>` +
        (level > 0 ? `<path d="${dial}${at(6.6)}" stroke="${color}" stroke-width="2.5" stroke-linecap="round" fill="none"/>` : "") +
        `<path d="M8 9.9L${at(4.6)}" stroke="${color}" stroke-width="1.6" stroke-linecap="round" fill="none"/>` +
        `<circle cx="8" cy="9.9" r="1.8" fill="${color}"/>` +
        `<path d="M2.7 13.2H13.3" stroke="${color}" stroke-width="1.4" stroke-linecap="round" fill="none"/></svg>`
    );
}

// Every icon by name. OpenCode 2.6 reads them from icons/<name>.svg, which the test keeps equal to this.
function icons() {
    // The plain gauge, for no USD balance, in the theme's colour with the needle straight up.
    const all = { gauge: gaugeSvg("currentColor", 50), moon: MOON, flame: FLAME };
    for (const [color, hex] of COLORS) {
        for (const level of LEVELS) all[`gauge-${color}-${level}`] = gaugeSvg(hex, level);
    }
    return all;
}

exports.default = Plugin.define({
    icons: icons(),
    setup(ctx) {
        const [shown, setShown] = createSignal({ label: "DeepSeek …", title: "DeepSeek API balance: loading.", icon: "gauge" });
        const [tick, setTick] = createSignal(0);
        const thresholds = limits([ctx.options || {}]).value || limits([]).value;
        let running = false;
        let again = false;

        async function read() {
            // The key the user already saved in OpenCode, so it is never typed twice.
            const key = pickKey({ data: await ctx.client.credential.list() });
            if (!key) return fail("no DeepSeek key is saved in OpenCode");
            const res = await fetch("https://api.deepseek.com/user/balance", {
                headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
                signal: AbortSignal.timeout(15000),
            });
            if (!res.ok) return fail(`DeepSeek returned ${res.status}`);
            return view(await res.json(), thresholds);
        }

        function refresh() {
            if (running) {
                again = true;
                return;
            }
            running = true;
            read()
                .catch((error) => fail(String((error && error.message) || error)))
                .then((next) => {
                    setShown(next);
                    setTick((n) => n + 1); // also heals a rate pill left stale by a sleep
                    running = false;
                    if (again) {
                        again = false;
                        refresh();
                    }
                });
        }

        // No rows: the labels are always visible and a click goes straight to a page: usage, or China's holidays.
        function open() {
            ctx.system.openExternal(USAGE_URL);
            refresh();
        }
        function holidays() {
            ctx.system.openExternal(HOLIDAYS_URL);
        }
        ctx.add(ComposerPill, {
            id: "balance",
            order: 0,
            show: () => {
                const pill = balancePill(shown());
                return { label: pill.label, title: pill.title, icon: ctx.icons[pill.icon], run: open };
            },
        });
        ctx.add(ComposerPill, {
            id: "rate",
            order: 1,
            show: () => {
                tick();
                const pill = ratePill(Date.now(), (ms) => -new Date(ms).getTimezoneOffset() * 60);
                return pill && { label: pill.label, title: pill.title, icon: ctx.icons[pill.icon], run: holidays };
            },
        });

        // Runs at start and again whenever the app's own server comes back with new data.
        createKeyed(
            () => ctx.servers.get("sidecar")?.data,
            (data) => {
                for (const type of REFRESH_ON) onCleanup(data.on(type, () => refresh()));
                refresh();
            },
        );

        // The rate depends on the clock alone: redraw it at every window edge.
        let edge = null;
        function scheduleEdge() {
            const now = Date.now();
            edge = setTimeout(() => {
                setTick((n) => n + 1);
                scheduleEdge();
            }, nextPeakEdge(now) - now + 1000);
        }
        scheduleEdge();

        const timer = setInterval(refresh, EVERY_MS);
        return () => {
            clearInterval(timer);
            clearTimeout(edge);
        };
    },
});
