# DeepSeek API Balance

A plugin for [OpenCode Desktop](https://opencode.ai) that shows two pills above the message box: your DeepSeek API balance and whether DeepSeek's low or high rate is on right now.

![The plugin in OpenCode: dark mode on the left, light mode on the right](images/opencode.png)

## Icons

![Gauge states by balance, the moon and the flame](images/icons.png)

- **Gauge**: your balance in USD. It is gold from $10, light blue from $5, green from $3, orange from $1.50 and red below that. It is full from $5, three quarters full from $3.75, half full from $2.50, a quarter full from $1.25 and empty below that.
- **Moon**: low rate. DeepSeek's off-peak prices apply until the time shown.
- **Flame**: high rate. DeepSeek's peak prices (×2) apply until the time shown.

Peak hours are 01:00–04:00 and 06:00–10:00 UTC on weekdays, except Chinese public holidays ([DeepSeek pricing](https://api-docs.deepseek.com/quick_start/pricing)). The pill shows the time in your time zone.

Where the pills sit above the message box is set by OpenCode, not by this plugin: Settings → Preferences → Timeline → Background activity (Left, Center or Right).

## Clicks

- **Balance pill** opens [platform.deepseek.com/usage](https://platform.deepseek.com/usage) in your default browser and refreshes the balance.
- **Rate pill** opens China's official holiday schedule on gov.cn (in Chinese). The plugin takes its holiday dates from it.

Hover a pill for details. The balance also refreshes every minute and after every model run.

## Install

1. Connect DeepSeek in OpenCode with an API key (Settings → Providers). The plugin reads the key from OpenCode and sends it only to `api.deepseek.com`.
2. Clone or download this repository, for example to `~/opencode-plugins/DeepSeek-API-Balance`.
3. Add the folder's full path to the `plugins` list in `~/.config/opencode/opencode.json`:
   ```json
   "plugins": ["/home/you/opencode-plugins/DeepSeek-API-Balance"]
   ```
4. Restart OpenCode and allow the plugin when asked.

Made for OpenCode Desktop 2.6. Version 2.5.1 loads `gui-experimental.cjs` from the same folder instead.

## Notes

- If the balance pill shows `DeepSeek —`, hover it to see why.
- The holiday list covers 2027. When China publishes the next year (usually in November), add its weekday holidays to `CN_HOLIDAYS` and point `HOLIDAYS_URL` at its notice, in both `balance.js` and `gui-experimental.cjs` (the tests check that they match).
- Run the tests with `node deepseek-balance.test.cjs`.
