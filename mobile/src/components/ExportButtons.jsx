import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useToast } from '../context/ToastContext';
import { shareExport } from '../lib/files';
import { FileTextIcon, SheetIcon } from './icons';
import { Button } from './ui';

/** "PDF" and "Excel" buttons that export what the screen shows (same API as the web dashboard). */
export function ExportButtons({ url, params = {}, filename = 'report', style }) {
  const toast = useToast();
  const [busy, setBusy] = useState(null);
  const run = async (format) => {
    setBusy(format);
    try {
      await shareExport(url, params, filename, format);
    } catch (err) {
      toast.error(err?.message || 'Export failed');
    } finally {
      setBusy(null);
    }
  };
  return (
    <View style={[styles.row, style]}>
      <Button size="sm" variant="secondary" icon={FileTextIcon} loading={busy === 'pdf'} disabled={Boolean(busy)} onPress={() => run('pdf')} style={styles.flex}>
        PDF
      </Button>
      <Button size="sm" variant="secondary" icon={SheetIcon} loading={busy === 'xlsx'} disabled={Boolean(busy)} onPress={() => run('xlsx')} style={styles.flex}>
        Excel
      </Button>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8 },
  flex: { flex: 1 },
});
