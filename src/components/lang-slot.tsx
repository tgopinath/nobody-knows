import { Platform, View } from 'react-native';

/**
 * Where the shared language button (public/lang/lang.js) sits on the web: it looks for [data-lang-slot] on the
 * screen that is showing. The native apps have no such script, so nothing is drawn there.
 */
export function LangSlot() {
  if (Platform.OS !== 'web') return null;
  const web = { dataSet: { langSlot: '' } } as object;
  return <View {...web} style={{ flexDirection: 'row', flexShrink: 0 }} />;
}
