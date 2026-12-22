# Four animation beats without inserting spaces

In the edited Japanese fixture, `🚀静かな光が夜を描く` has no spaces. A whitespace split gives the animator one group. Three explicit boundaries in the exported timeline instead produce **four groups** without changing the displayed text.

The Arabic track takes a different approach: its editing segments remain in the timeline, but the browser shapes and draws one intact right-to-left run. Compare the edited JSON with the mobile preview. This is timing data for a title, not an exported video or a guarantee that fonts match across browsers.

[Edited Japanese timeline](../proof/edited-japanese-timeline.json) · [Arabic browser preview](../proof/arabic-native-run.png)
