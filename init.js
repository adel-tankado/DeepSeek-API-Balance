// Two pills above the session composer: the DeepSeek API balance with a gauge (refreshed every minute and
// after every model run; a click opens the usage page in the default browser) and DeepSeek's low or high rate period
// (a click opens China's holiday schedule on gov.cn).
const plugin = require("@opencode/plugin");
const balance = require("./balance");

const EVERY_S = 60;

module.exports = plugin.defineWindow((ctx) => {
    const Server = ctx.GetService("Server");
    const Http = ctx.GetService("Http");
    const System = ctx.GetService("System");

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

    // Built-in plugins guard task.cancel the same way: a handle that already fired may throw.
    function cancel(handle) {
        try {
            if (handle) task.cancel(handle);
        } catch {}
    }

    async function read() {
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
        return balance.view(res.json);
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
