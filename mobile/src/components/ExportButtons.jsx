import { StyleSheet, View } from 'react-native';
import { useDocuments } from '../hooks/useDocuments';
import { exportDocument } from '../lib/files';
import { FileTextIcon, SheetIcon } from './icons';
import { Button } from './ui';

/**
 * Exports what the screen shows (same API as the web dashboard). "PDF" opens inside the app, with
 * Download and Share there; "Excel" is saved to the phone.
 */
export function ExportButtons({ url, params = {}, filename = 'report', style }) {
  const { open, save, busy } = useDocuments();
  return (
    <View style={[styles.row, style]}>
      <Button size="sm" variant="secondary" icon={FileTextIcon} disabled={busy} onPress={() => open(exportDocument(url, params, filename, 'pdf'))} style={styles.flex}>
        PDF
      </Button>
      <Button size="sm" variant="secondary" icon={SheetIcon} loading={busy} onPress={() => save(exportDocument(url, params, filename, 'xlsx'))} style={styles.flex}>
        Excel
      </Button>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8 },
  flex: { flex: 1 },
});
