import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useNavigation } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { useDocuments } from '../../hooks/useDocuments';
import { fetchDocument, readBase64 } from '../../lib/files';
import { getOpenDocument } from '../../lib/openDocument';
import { colors } from '../../theme';
import { DownloadIcon, FileTextIcon, Share2Icon } from '../icons';
import { Button, EmptyState, ErrorState, Loading } from '../ui';

const CHUNK = 400000; // sent to the page in parts, so a long report is not one huge script

/** Shows a PDF (receipt, report) inside the app, with Download and Share. Works offline once downloaded. */
export function DocumentScreen() {
  const [doc] = useState(getOpenDocument);
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { save, share, busy } = useDocuments();
  const web = useRef(null);
  const [uri, setUri] = useState(null);
  const [error, setError] = useState(null);
  const [shown, setShown] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [action, setAction] = useState(null);

  useEffect(() => {
    if (doc?.title) navigation.setOptions({ title: doc.title });
  }, [doc, navigation]);

  useEffect(() => {
    if (!doc) return undefined;
    let alive = true;
    setError(null);
    setShown(false);
    setUri(null);
    fetchDocument(doc)
      .then((file) => alive && setUri(file))
      .catch((err) => alive && setError(err.message));
    return () => {
      alive = false;
    };
  }, [doc, attempt]);

  const sendPdf = useCallback(async () => {
    try {
      const data = await readBase64(uri);
      for (let i = 0; i < data.length; i += CHUNK) web.current?.injectJavaScript(`window.addPdfChunk("${data.slice(i, i + CHUNK)}");true;`);
      web.current?.injectJavaScript('window.showPdf();true;');
    } catch {
      setError("Couldn't open the document. Please try again.");
    }
  }, [uri]);

  const onMessage = (event) => {
    let message;
    try {
      message = JSON.parse(event.nativeEvent.data);
    } catch {
      return;
    }
    if (message.type === 'ready') sendPdf();
    else if (message.type === 'shown') setShown(true);
    else if (message.type === 'error') setError("Couldn't show this document here. You can still download or share it.");
  };

  const act = async (name, fn) => {
    setAction(name);
    await fn();
    setAction(null);
  };

  if (!doc) return <EmptyState icon={FileTextIcon} title="No document open" message="Go back and open the receipt or report again." style={styles.flex} />;

  return (
    <View style={styles.page}>
      <View style={styles.flex}>
        {error ? <ErrorState message={error} onRetry={() => setAttempt((n) => n + 1)} style={styles.flex} /> : null}
        {uri && !error ? (
          <WebView
            key={attempt}
            ref={web}
            // Loaded here, not at start-up: the page (pdf.js) is large.
            source={{ html: require('../../lib/pdfViewerHtml').default }}
            originWhitelist={['*']}
            onMessage={onMessage}
            onShouldStartLoadWithRequest={(request) => /^(about:|data:)/i.test(request.url)}
            onRenderProcessGone={() => setError("Couldn't show this document here. You can still download or share it.")}
            onContentProcessDidTerminate={() => setError("Couldn't show this document here. You can still download or share it.")}
            setSupportMultipleWindows={false}
            setDisplayZoomControls={false}
            domStorageEnabled={false}
            style={styles.web}
          />
        ) : null}
        {!shown && !error ? <Loading label="Opening document…" style={styles.cover} /> : null}
      </View>
      <View style={[styles.actions, { paddingBottom: insets.bottom + 12 }]}>
        <Button icon={DownloadIcon} disabled={!uri || busy} loading={busy && action === 'save'} onPress={() => act('save', () => save(doc, { localUri: uri, offerShare: false }))} style={styles.flex}>
          Download
        </Button>
        <Button variant="secondary" icon={Share2Icon} disabled={!uri || busy} loading={busy && action === 'share'} onPress={() => act('share', () => share(doc, { localUri: uri }))} style={styles.flex}>
          Share
        </Button>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  page: { flex: 1, backgroundColor: colors.background },
  web: { flex: 1, backgroundColor: '#e2e8f0' },
  cover: { ...StyleSheet.absoluteFillObject, backgroundColor: colors.background },
  actions: { flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingTop: 12, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border },
});
