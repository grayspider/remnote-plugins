import { declareIndexPlugin, type ReactRNPlugin, WidgetLocation } from '@remnote/plugin-sdk';
import '../style.css';
import '../index.css';

async function onActivate(plugin: ReactRNPlugin) {
  await plugin.app.registerWidget('bubble_map', WidgetLocation.Popup, {
    dimensions: { height: 780, width: 1200 },
  });

  const openMap = () => plugin.widget.openPopup('bubble_map', undefined, true);

  await plugin.app.registerCommand({
    id: 'open-knowledge-graph',
    name: 'Open Knowledge Graph',
    description: 'Show folders and documents as bubbles sized by how many Rems they hold',
    keyboardShortcut: 'mod+shift+g',
    action: openMap,
  });
}

async function onDeactivate(_: ReactRNPlugin) {}

declareIndexPlugin(onActivate, onDeactivate);
