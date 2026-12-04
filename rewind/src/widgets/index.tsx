import { declareIndexPlugin, type ReactRNPlugin, WidgetLocation } from '@remnote/plugin-sdk';
import '../style.css';
import '../index.css';

async function onActivate(plugin: ReactRNPlugin) {
  await plugin.app.registerWidget('rewind', WidgetLocation.Popup, {
    dimensions: { height: 760, width: 1100 },
  });
  await plugin.app.registerCommand({
    id: 'open-remnote-rewind',
    name: 'Open RemNote Rewind',
    description: 'Your year in RemNote as an animated story',
    keyboardShortcut: 'mod+shift+y',
    action: () => plugin.widget.openPopup('rewind', undefined, true),
  });
}

async function onDeactivate(_: ReactRNPlugin) {}

declareIndexPlugin(onActivate, onDeactivate);
