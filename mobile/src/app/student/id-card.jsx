import { IdCardView } from '../../components/IdCardView';
import { AppText, Screen } from '../../components/ui';

export default function StudentIdCard() {
  return (
    <Screen>
      <IdCardView basePath="/me/id-card" />
      <AppText variant="small">
        Show this card at the desk: your library's librarian scans it to check you in and out while your membership is active. Only your library's librarians can verify the card.
      </AppText>
    </Screen>
  );
}
