import { Redirect } from 'expo-router';

// The old "More" tab was replaced by the side drawer (menu icon in the header). This hidden
// route only catches old links to /librarian/more and sends them home. Safe to delete together with
// the <Tabs.Screen name="more" /> line in (tabs)/_layout.jsx.
export default function MoreRedirect() {
  return <Redirect href="/librarian" />;
}
