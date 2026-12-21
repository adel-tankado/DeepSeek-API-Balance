// Two pills above the session composer: the DeepSeek API balance with a gauge (refreshed every minute and
// after every model run; a click opens the usage page in the default browser) and DeepSeek's low or high rate period
// (a click opens China's holiday schedule on gov.cn). Where the gauge changes colour comes from the plugin's settings
// page, then its options in opencode.json, then the defaults.
const plugin = require("@opencode/plugin");
const ui = require("@opencode/ui");
const balance = require("./balance");

const EVERY_S = 60;

module.exports = plugin.defineWindow((ctx) => {
    const Server = ctx.GetService("Server");
    const Http = ctx.GetService("Http");
    const System = ctx.GetService("System");
    const Store = ctx.GetService("Store");

    // What the user typed on the settings page, by key: an empty field falls back to opencode.json, then the default.
    const saved = Store.Value("thresholds", /** @type {Record<string, string>} */ ({}));
    const options = ctx.options || {};
    const typed = (/** @type {string} */ key) => {
        const value = saved.Get()[key];
        return value === undefined || value === null ? "" : String(value);
    };
    const fields = balance.SETTINGS.map((setting) => ({ setting, editor: ctx.CreateEditor(typed(setting.key)) }));
    const rev = ctx.CreateSignal();
    const defaults = balance.limits([]).value;
    // The last settings that were all good: while a value is bad the gauge keeps them, also after a restart.
    const good = Store.Value("lastGood", /** @type {Record<string, number> | null} */ (null));
    let limits = balance.limits([saved.Get(), options]).value || good.Get() || balance.limits([options]).value || defaults;
    // What an empty field falls back to: the plugin's option in opencode.json as written, else the default.
    const inherited = (/** @type {string} */ key) => {
        const value = options[key];
        return value != null && String(value).trim() !== "" ? String(value).trim() : String(defaults[key]);
    };
    let answer = null; // the last balance DeepSeek sent, so new settings redraw the gauge without asking again

    let shown = { label: "DeepSeek …", title: "DeepSeek API balance: loading.", icon: "gauge" };
    let running = false;
    let again = false;
    let timer = null;
    let edge = null;

    // No renderMenu or rows: the labels are always visible and a click goes straight to a page: usage, or China's holidays.
    const pill = ctx.AddComposerPill({
        id: "balance",
        order: 0,
        show: () => balance.balancePill(shown),
        run: () => {
            System.OpenExternal(balance.USAGE_URL);
            refresh();
        },
    });
    const rate = ctx.AddComposerPill({
        id: "rate",
        order: 1,
        show: () => balance.ratePill(System.Now(), (ms) => System.UtcOffset(ms)),
        run: () => System.OpenExternal(balance.HOLIDAYS_URL),
    });

    for (const f of fields) {
        f.editor.Changed.Connect((text) => {
            const value = text.trim();
            if (value === typed(f.setting.key)) return;
            const next = { ...saved.Get() };
            if (value) next[f.setting.key] = value;
            else delete next[f.setting.key];
            saved.Set(next);
        });
    }
    // Also when another window changes them. While a value is bad the gauge keeps the last good settings.
    saved.Changed.Connect(() => {
        for (const f of fields) {
            if (!f.editor.Focused() && f.editor.Text().trim() !== typed(f.setting.key)) f.editor.SetText(typed(f.setting.key));
        }
        const next = balance.limits([saved.Get(), options]).value;
        if (next) {
            limits = next;
            good.Set(next);
        }
        if (answer) shown = balance.view(answer, limits);
        pill.Refresh();
        rev.Fire();
    });

    ctx.AddSettingsPage({
        id: "settings",
        icon: "gauge",
        title: "DeepSeek API Balance",
        description: "Where the balance gauge changes colour and when it is full, in USD. An empty field uses opencode.json or the default.",
        entries: fields.map((f) => ({
            id: `deepseek-balance-${f.setting.key}`,
            title: f.setting.title,
            description: f.setting.description,
            keywords: "deepseek balance gauge colour threshold",
        })),
        render: (v) =>
            v.Memo("page", `${rev.Version()}|${fields.map((f) => f.editor.Version()).join(",")}`, () => {
                const bad = balance.limits([saved.Get(), options]).bad;
                return ui.settingsList(
                    { key: "deepseek-balance-settings" },
                    fields.map((f) =>
                        ui.settingsRow(
                            { id: `deepseek-balance-${f.setting.key}`, title: f.setting.title, description: f.setting.description },
                            ui.field({
                                key: `deepseek-balance-${f.setting.key}-field`,
                                editor: f.editor,
                                placeholder: inherited(f.setting.key),
                                invalid: bad.includes(f.setting.key),
                            }),
                        ),
                    ),
                );
            }),
    });

    // Built-in plugins guard task.cancel the same way: a handle that already fired may throw.
    function cancel(handle) {
        try {
            if (handle) task.cancel(handle);
        } catch {}
    }

    async function read() {
        answer = null;
        // The key the user already saved in OpenCode, so it is never typed twice.
        const creds = await Server.RequestAsync("GET", "local:/api/credential", undefined, { timeout: 15 });
        if (!creds.ok) return balance.fail(`OpenCode returned no credentials (${creds.status || creds.error})`);
        const key = balance.pickKey(creds.json);
        if (!key) return balance.fail("no DeepSeek key is saved in OpenCode");
        const res = await Http.FetchAsync({
            url: "https://api.deepseek.com/user/balance",
            headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
            timeout: 15,
        });
        if (!res.ok) return balance.fail(`DeepSeek returned ${res.status || res.error}`);
        answer = res.json;
        return balance.view(res.json, limits);
    }

    function refresh() {
        if (running) {
            again = true;
            return;
        }
        cancel(timer);
        timer = null;
        running = true;
        task.spawn(async () => {
            try {
                shown = await read();
            } catch (error) {
                shown = balance.fail(String((error && error.message) || error));
            }
            running = false;
            pill.Refresh();
            rate.Refresh(); // also heals a rate pill left stale by a sleep, as timers stop while the machine sleeps
            timer = task.delay(EVERY_S, () => {
                timer = null;
                refresh();
            });
            if (again) {
                again = false;
                refresh();
            }
        });
    }

    // The rate depends on the clock alone: redraw it at every window edge.
    function scheduleEdge() {
        const now = System.Now();
        edge = task.delay((balance.nextPeakEdge(now) - now) / 1000 + 1, () => {
            rate.Refresh();
            scheduleEdge();
        });
    }

    Server.OnEvent("session.execution.").Connect((event) => {
        if (event.type !== "session.execution.started") refresh();
    });
    Server.OnEvent("credential.").Connect(() => refresh());
    Server.Connected.Connect((up) => {
        if (up) refresh();
    });
    ctx.Disposing.Connect(() => {
        cancel(timer);
        cancel(edge);
    });

    scheduleEdge();
    refresh();
});
