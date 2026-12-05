import IdCardPanel from '../../components/IdCardPanel.jsx';
import { Card, PageHeader } from '../../components/ui/index.js';

export default function StudentIdCard() {
  return (
    <>
      <PageHeader
        title="My ID card"
        description="Your digital student identity card. Download it as PNG or PDF and show it at the desk: your library's librarian scans it to check you in and out while your membership is active. Only your library's librarians can verify the card."
      />
      <Card>
        <IdCardPanel basePath="/me/id-card" />
      </Card>
    </>
  );
}
