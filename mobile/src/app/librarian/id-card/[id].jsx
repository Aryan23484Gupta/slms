import { useLocalSearchParams } from 'expo-router';
import { IdCardView } from '../../../components/IdCardView';
import { Screen } from '../../../components/ui';

export default function StudentIdCard() {
  const { id } = useLocalSearchParams();
  return (
    <Screen>
      <IdCardView basePath={`/students/${id}/id-card`} allowRegenerate />
    </Screen>
  );
}
