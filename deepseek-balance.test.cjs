// node deepseek-balance.test.cjs: checks the plugin's pure part (key choice, the pills, the price period, the icons).
const assert = require("node:assert");
const fs = require("node:fs");
const { pickKey, view, fail, gaugeIcon, limits, SETTINGS, balancePill, ratePill, nextPeakEdge, icons, CN_HOLIDAYS, HOLIDAYS_URL } =
    require("./balance");

// The 2.5 file carries a copy of balance.js's helpers: they must not drift apart.
const helpers = (file, end) => {
    const text = fs.readFileSync(`${__dirname}/${file}`, "utf8");
    return text.slice(text.indexOf("const SYMBOLS"), text.indexOf(end));
};
assert.strictEqual(helpers("gui-experimental.cjs", "exports.default"), helpers("balance.js", "module.exports"));

// OpenCode 2.6 reads the icons from icons/*.svg; after changing icons(), rewrite them with
// node -e 'const fs=require("fs");for(const [n,s] of Object.entries(require("./balance").icons()))fs.writeFileSync(`icons/${n}.svg`,s+"\n")'
const all = icons();
assert.deepStrictEqual(fs.readdirSync(`${__dirname}/icons`).sort(), Object.keys(all).map((name) => `${name}.svg`).sort());
for (const [name, svg] of Object.entries(all)) {
    assert.strictEqual(fs.readFileSync(`${__dirname}/icons/${name}.svg`, "utf8"), `${svg}\n`, `icons/${name}.svg is out of date`);
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="16" height="16" viewBox="0 0 16 16" fill="none">/);
}

// A reminder rather than a check of the code: China's holidays must be listed for this year or the next.
const year = new Date().getUTCFullYear();
assert.ok(
    CN_HOLIDAYS.some((day) => day.startsWith(`${year}-`) || day.startsWith(`${year + 1}-`)),
    "add China's public holidays for this year or the next to CN_HOLIDAYS",
);
assert.match(HOLIDAYS_URL, /^https:\/\/www\.gov\.cn\//);

const creds = {
    data: [
        { integrationID: "openai", active: true, value: { type: "key", key: "sk-openai" } },
        { integrationID: "deepseek", active: false, value: { type: "key", key: "sk-old" } },
        { integrationID: "deepseek", active: true, value: { type: "key", key: "sk-new" } },
    ],
};
assert.strictEqual(pickKey(creds), "sk-new");
assert.strictEqual(pickKey({ data: [{ integrationID: "deepseek", active: true, value: { type: "oauth" } }] }), null);
assert.strictEqual(pickKey(null), null);

// The gauge: red under $1.5, orange under $3, green under $5, light blue under $10, gold from $10;
// full from $5, a quarter less per $1.25 below that.
assert.strictEqual(gaugeIcon(0), "gauge-red-0");
assert.strictEqual(gaugeIcon(1.2), "gauge-red-0");
assert.strictEqual(gaugeIcon(1.49), "gauge-red-25");
assert.strictEqual(gaugeIcon(1.5), "gauge-orange-25");
assert.strictEqual(gaugeIcon(2), "gauge-orange-25");
assert.strictEqual(gaugeIcon(2.5), "gauge-orange-50");
assert.strictEqual(gaugeIcon(2.99), "gauge-orange-50");
assert.strictEqual(gaugeIcon(3), "gauge-green-50");
assert.strictEqual(gaugeIcon(3.75), "gauge-green-75");
assert.strictEqual(gaugeIcon(4.99), "gauge-green-75");
assert.strictEqual(gaugeIcon(5), "gauge-blue-100");
assert.strictEqual(gaugeIcon(9.99), "gauge-blue-100");
assert.strictEqual(gaugeIcon(10), "gauge-gold-100");
assert.strictEqual(gaugeIcon(250), "gauge-gold-100");
assert.strictEqual(gaugeIcon(-0.5), "gauge-red-0");
assert.strictEqual(gaugeIcon(null), "gauge");
assert.strictEqual(gaugeIcon(NaN), "gauge");
assert.strictEqual(Object.keys(all).length, 28); // 5 colours × 5 levels, the plain gauge, the moon and the flame
for (const name of ["gauge-red-0", "gauge-gold-100", "gauge"]) assert.ok(name in all, `${name} has an icon`);
// The needle points left when empty, straight up at half and right when full; the coloured arc ends under it.
const needle = (name) => all[name].match(/M8 9\.9L([\d.]+ [\d.]+)"/)[1];
assert.deepStrictEqual(["gauge-red-0", "gauge-green-50", "gauge-blue-100"].map(needle), ["3.4 9.9", "8 5.3", "12.6 9.9"]);
assert.strictEqual(all["gauge-red-0"].match(/A6\.6/g).length, 1); // empty: the faint dial alone
assert.match(all["gauge-green-50"], /A6\.6 6\.6 0 0 1 8 3\.3" stroke="#2FA36B" stroke-width="2\.5" stroke-linecap="round" fill="none"/);
// The faint part: the colour mixed 7:2 with white at 45 %, which on white looks like the colour at 35 %.
assert.match(all["gauge-orange-25"], /14\.6 9\.9" stroke="#f5914e" opacity="0\.45"/);
assert.match(all.gauge, /14\.6 9\.9" stroke="currentColor" opacity="0\.35"/);

// The example answer from api-docs.deepseek.com/api/get-user-balance: a yuan account, so the plain gauge.
const documented = {
    is_available: true,
    balance_infos: [{ currency: "CNY", total_balance: "110.00", granted_balance: "10.00", topped_up_balance: "100.00" }],
};
assert.deepStrictEqual(view(documented), {
    label: "¥110.00",
    title: "DeepSeek API balance: ¥110.00 (topped up 100.00, granted 10.00).",
    icon: "gauge",
});
const one = (currency, total) => ({ balance_infos: [{ currency, total_balance: total, granted_balance: "0", topped_up_balance: total }] });
assert.deepStrictEqual(
    [view(one("USD", "2")).label, view(one("USD", "2")).icon],
    ["$2.00", "gauge-orange-25"],
);
assert.strictEqual(view(one("EUR", "5")).label, "5.00 EUR");
assert.strictEqual(view(one("USD", "n/a")).label, "$n/a");
assert.strictEqual(view(one("USD", "n/a")).icon, "gauge");

const twoCurrencies = {
    is_available: false,
    balance_infos: [
        { currency: "CNY", total_balance: "0.5", granted_balance: "0", topped_up_balance: "0.5" },
        { currency: "USD", total_balance: "4.2", granted_balance: "0", topped_up_balance: "4.2" },
    ],
};
assert.strictEqual(view(twoCurrencies).label, "¥0.50 · $4.20");
assert.strictEqual(view(twoCurrencies).icon, "gauge-green-75");
assert.match(view(twoCurrencies).title, /Not enough balance/);
assert.doesNotMatch(view(documented).title, /Not enough balance/);

// Settings: the settings page beats opencode.json, which beats the defaults, key by key; anything bad keeps nothing.
assert.deepStrictEqual(SETTINGS.map((s) => s.key), ["orange", "green", "lightBlue", "gold", "full"]);
assert.deepStrictEqual(limits([]), { value: { orange: 1.5, green: 3, lightBlue: 5, gold: 10, full: 5 }, bad: [] });
assert.deepStrictEqual(limits([{ gold: "100" }, { gold: 50, full: 20 }]).value, { orange: 1.5, green: 3, lightBlue: 5, gold: 100, full: 20 });
assert.strictEqual(limits([{ orange: " 2,5 " }]).value.orange, 2.5);
assert.strictEqual(limits([{ gold: "  " }, { gold: 30 }]).value.gold, 30);
assert.deepStrictEqual(limits([{ gold: "lots" }]), { value: null, bad: ["gold"] });
assert.deepStrictEqual(limits([{ full: "0" }]).bad, ["full"]);
assert.deepStrictEqual(limits([{ orange: -1 }]).bad, ["orange"]);
assert.deepStrictEqual(limits([{ green: "20" }]).bad, ["green", "lightBlue"]);
const rich = limits([{ gold: 100, full: 50 }]).value;
assert.strictEqual(gaugeIcon(25, rich), "gauge-blue-50");
assert.strictEqual(gaugeIcon(60, rich), "gauge-blue-100");
assert.strictEqual(gaugeIcon(100, rich), "gauge-gold-100");
assert.strictEqual(view(one("USD", "60"), rich).icon, "gauge-blue-100");

assert.deepStrictEqual(view({ balance_infos: [] }), fail("DeepSeek returned no balance"));
assert.deepStrictEqual(view(undefined), fail("DeepSeek returned no balance"));
assert.strictEqual(fail("x").icon, "gauge");
assert.deepStrictEqual(balancePill(view(documented)), {
    label: "¥110.00",
    title: "DeepSeek API balance: ¥110.00 (topped up 100.00, granted 10.00). Click to open usage on platform.deepseek.com.",
    icon: "gauge",
});

// The rate pill: high rate on weekdays 01–04 and 06–10 UTC, low rate otherwise, including weekends and China's holidays.
const MSK = 3 * 3600;
const at = Date.parse;
const rate = (iso, offset = MSK) => ratePill(at(iso), () => offset).label;
// Friday 18.12.2026 in Moscow.
assert.strictEqual(rate("2026-12-18T07:00:00Z"), "high rate until 13:00");
assert.strictEqual(rate("2026-12-18T06:00:00Z"), "high rate until 13:00");
assert.strictEqual(rate("2026-12-18T09:59:59Z"), "high rate until 13:00");
assert.strictEqual(rate("2026-12-18T10:00:00Z"), "low rate until Mon 04:00");
assert.strictEqual(rate("2026-12-18T05:00:00Z"), "low rate until 09:00");
assert.strictEqual(rate("2026-12-18T01:00:00Z"), "high rate until 07:00");
assert.strictEqual(rate("2026-12-18T00:59:59Z"), "low rate until 04:00");
assert.strictEqual(rate("2026-12-18T03:59:59Z"), "high rate until 07:00");
assert.strictEqual(rate("2026-12-18T04:00:00Z"), "low rate until 09:00");
assert.strictEqual(rate("2026-12-19T07:00:00Z"), "low rate until Mon 04:00"); // Saturday
assert.strictEqual(rate("2026-12-20T22:00:00Z"), "low rate until 04:00"); // Monday 01:00 in Moscow
// China's holidays: the Spring Festival runs into a weekend, so the next peak is a week away.
assert.strictEqual(rate("2027-02-08T07:00:00Z"), "low rate until Feb 15 04:00");
assert.strictEqual(rate("2027-02-04T11:00:00Z"), "low rate until Feb 15 04:00");
assert.strictEqual(rate("2027-01-01T07:00:00Z"), "low rate until Mon 04:00"); // New Year, a Friday
assert.strictEqual(rate("2027-10-07T07:00:00Z"), "low rate until Fri 04:00"); // the last weekday of National Day
assert.strictEqual(rate("2027-04-06T07:00:00Z"), "high rate until 13:00"); // the first workday after Qingming
assert.strictEqual(rate("2027-05-08T07:00:00Z"), "low rate until Mon 04:00"); // a Saturday China works: DeepSeek's rule is Monday to Friday
// Other time zones, including ends that fall on another local day.
assert.strictEqual(rate("2027-02-15T07:00:00Z", 5 * 3600), "high rate until 15:00");
assert.strictEqual(rate("2026-12-18T07:00:00Z", 5.5 * 3600), "high rate until 15:30");
assert.strictEqual(rate("2026-12-18T02:00:00Z", -8 * 3600), "high rate until 20:00");
assert.strictEqual(rate("2026-12-18T07:00:00Z", -8 * 3600), "high rate until Fri 02:00");
assert.strictEqual(rate("2026-12-18T07:00:00Z", 14 * 3600), "high rate until Sat 00:00");
assert.strictEqual(rate("2026-12-18T10:30:00Z", -8 * 3600), "low rate until Sun 17:00");
assert.strictEqual(rate("2026-12-21T00:30:00Z", -8 * 3600), "low rate until 17:00"); // Sunday 16:30 local
// A clock change between now and the end: the end is shown in the offset that applies then (US DST, 14.03.2027).
const pacific = (ms) => (ms < at("2027-03-14T10:00:00Z") ? -8 : -7) * 3600;
assert.strictEqual(ratePill(at("2027-03-12T10:30:00Z"), pacific).label, "low rate until Sun 18:00");
assert.deepStrictEqual(ratePill(at("2026-12-18T07:00:00Z"), () => MSK), {
    label: "high rate until 13:00",
    title: "High rate: DeepSeek peak prices (×2) until 13:00. Click to open China's holiday schedule on gov.cn.",
    icon: "flame",
});
assert.deepStrictEqual(ratePill(at("2026-12-18T05:00:00Z"), () => MSK), {
    label: "low rate until 09:00",
    title: "Low rate: DeepSeek off-peak prices until 09:00. Click to open China's holiday schedule on gov.cn.",
    icon: "moon",
});
assert.strictEqual(nextPeakEdge(at("2026-12-18T05:00:00Z")), at("2026-12-18T06:00:00Z"));
assert.strictEqual(nextPeakEdge(at("2026-12-18T06:00:00Z")), at("2026-12-18T10:00:00Z"));
assert.strictEqual(nextPeakEdge(at("2026-12-18T10:30:00Z")), at("2026-12-19T01:00:00Z"));
assert.strictEqual(nextPeakEdge(at("2026-12-18T04:00:00Z")), at("2026-12-18T06:00:00Z"));
assert.strictEqual(nextPeakEdge(at("2026-12-18T10:00:00Z")), at("2026-12-19T01:00:00Z"));
assert.strictEqual(nextPeakEdge(at("2026-12-18T07:00:00Z") + 0.5), at("2026-12-18T10:00:00Z"));

// The OpenCode 2.5 file, evaluated the way 2.5 does it (packages/plugin/src/gui/host.ts:264), with the app's modules stubbed.
async function legacy() {
    const code = fs.readFileSync(`${__dirname}/gui-experimental.cjs`, "utf8");
    const modules = {
        "@opencode/plugin/gui": {
            Plugin: { define: (definition) => definition },
            ComposerPill: "ComposerPill",
            createKeyed: (source, fn) => {
                const value = source();
                if (value) fn(value);
            },
        },
        "solid-js": {
            createSignal: (initial) => {
                let value = initial;
                return [() => value, (next) => (value = typeof next === "function" ? next(value) : next)];
            },
            onCleanup: () => {},
        },
    };
    const module = { exports: {} };
    new Function("require", "module", "exports", code)((id) => modules[id], module, module.exports);
    const definition = module.exports.default;
    assert.deepStrictEqual(definition.icons, all);

    let credentials = creds.data;
    let answer = { ok: true, status: 200, json: async () => documented };
    const calls = [];
    global.fetch = async (url, init) => {
        calls.push({ url, auth: init.headers.Authorization });
        return answer;
    };
    const pills = {};
    const handlers = {};
    const opened = [];
    const ctx = {
        system: { openExternal: (url) => opened.push(url) },
        options: { gold: 6 }, // from opencode.json: gold from $6 instead of $10
        add: (registry, spec) => {
            assert.strictEqual(registry, "ComposerPill");
            pills[spec.id] = spec;
        },
        client: { credential: { list: async () => credentials } },
        icons: Object.fromEntries(Object.keys(all).map((name) => [name, `deepseek-balance:${name}`])),
        servers: {
            get: (id) =>
                id === "sidecar"
                    ? { data: { on: (type, handler) => ((handlers[type] = handler), () => {}) } }
                    : undefined,
        },
    };
    const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
    const local = (ms) => -new Date(ms).getTimezoneOffset() * 60; // this machine's offset, as the file computes it
    const realNow = Date.now;
    const offPeak = at("2026-12-18T05:00:00Z");
    const peak = at("2026-12-18T07:00:00Z");
    Date.now = () => offPeak;

    const stop = definition.setup(ctx);
    await settle();
    assert.deepStrictEqual(Object.keys(pills).sort(), ["balance", "rate"]);
    assert.ok(pills.balance.order < pills.rate.order);
    assert.strictEqual(pills.balance.show().label, "¥110.00");
    assert.strictEqual(pills.balance.show().icon, "deepseek-balance:gauge");
    assert.strictEqual(pills.rate.show().label, ratePill(offPeak, local).label);
    assert.strictEqual(pills.rate.show().icon, "deepseek-balance:moon");
    pills.rate.show().run();
    assert.deepStrictEqual(opened, [HOLIDAYS_URL]);
    Date.now = () => peak;
    assert.strictEqual(pills.rate.show().label, ratePill(peak, local).label);
    assert.strictEqual(pills.rate.show().icon, "deepseek-balance:flame");
    Date.now = () => offPeak;
    assert.deepStrictEqual(calls, [{ url: "https://api.deepseek.com/user/balance", auth: "Bearer sk-new" }]);
    assert.deepStrictEqual(Object.keys(handlers).sort(), [
        "credential.switched",
        "credential.updated",
        "session.execution.failed",
        "session.execution.interrupted",
        "session.execution.succeeded",
    ]);

    answer = { ok: true, status: 200, json: async () => one("USD", "7") };
    handlers["session.execution.succeeded"]();
    await settle();
    assert.deepStrictEqual([pills.balance.show().label, pills.balance.show().icon], ["$7.00", "deepseek-balance:gauge-gold-100"]);

    answer = { ok: false, status: 401, json: async () => ({}) };
    handlers["session.execution.failed"]();
    await settle();
    assert.deepStrictEqual([pills.balance.show().label, pills.balance.show().icon], ["DeepSeek —", "deepseek-balance:gauge"]);
    assert.match(pills.balance.show().title, /DeepSeek returned 401/);

    credentials = [];
    pills.balance.show().run();
    await settle();
    assert.deepStrictEqual(opened, [HOLIDAYS_URL, "https://platform.deepseek.com/usage"]);
    assert.match(pills.balance.show().title, /no DeepSeek key is saved/);
    assert.match(pills.balance.show().title, /platform\.deepseek\.com/);
    assert.strictEqual(calls.length, 3);

    stop();
    Date.now = realNow;
}

legacy().then(() => console.log("ok"));
