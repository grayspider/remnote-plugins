# RemNote Plugins

Three plugins for [RemNote](https://www.remnote.com). Each one lives in its own folder and builds on its own.

| Plugin | What it does |
| --- | --- |
| [**Knowledge Bubble Graph**](knowledge-bubble-graph) | An animated force graph of your folders and documents. Each bubble is sized by how many Rems it holds, with every Rem shown as a dot orbiting the bubble it belongs to. |
| [**RemNote Rewind**](rewind) | Your year in RemNote as an animated story: Rems written, reviews, streaks, study habits, your nemesis card and your study personality. |
| [**Rem Reminders**](reminders) | Reminders on any Rem, plus automatic reminders for to-dos with dates. Snooze, mark done, or jump to the Rem. |

![Knowledge Bubble Graph](docs/knowledge-bubble-graph.png)
![RemNote Rewind](docs/rewind-1.png)
![RemNote Rewind, later slides](docs/rewind-2.png)
![Rem Reminders](docs/reminders.png)

*(Screenshots use sample data.)*

## Running a plugin locally

You need [Node.js](https://nodejs.org). Open a terminal in one plugin's folder:

```bash
npm install
npm run dev
```

Then in RemNote, go to **Settings → Plugins → Build → Develop from localhost** and enter `http://localhost:8080`.

All three plugins use port 8080, so run one at a time: stop the current one with Ctrl+C before starting another.

## Installing permanently (unlisted)

The plugins are marked `"unlisted": true`, so they won't appear in the public marketplace.

1. In a plugin's folder, run `npm run build`. This creates `PluginZip.zip` there.
2. In RemNote, go to **Settings → Plugins → Build** and click **Upload plugin**, then choose that zip.
3. A RemNote team member reviews the code. The repo must be public for the review.
4. Once approved, open `https://www.remnote.com/plugins/<id>` to install it:
   - `https://www.remnote.com/plugins/knowledge_bubble_graph`
   - `https://www.remnote.com/plugins/remnote_rewind`
   - `https://www.remnote.com/plugins/rem_reminders`

To update a plugin, bump `version` in its `public/manifest.json`, rebuild and upload again.

See RemNote's docs on [unlisted plugins](https://plugins.remnote.com/advanced/unlisted_plugins) and [submitting plugins](https://plugins.remnote.com/advanced/submitting_plugins).

## Shortcuts

| Plugin | Command | Shortcut |
| --- | --- | --- |
| Knowledge Bubble Graph | Open Knowledge Graph | Ctrl/⌘+Shift+G |
| RemNote Rewind | Open RemNote Rewind | Ctrl/⌘+Shift+Y |
| Rem Reminders | Remind me about this Rem | Ctrl/⌘+Alt+R |
| Rem Reminders | Show my reminders | Ctrl/⌘+Alt+Shift+R |

## License

Each plugin is built on RemNote's official plugin template (MIT, © RemNote Inc.). See the `LICENSE` file in each folder.
