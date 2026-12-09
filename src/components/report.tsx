import { useState } from 'react';
import { View } from 'react-native';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { space } from '../theme/tokens';
import { Sheet, toast } from './states';
import { Button } from './ui';

export const REPORT_REASONS = [
  { id: 'personal_info', label: 'Reveals personal information' },
  { id: 'harassment', label: 'Targets or harasses someone' },
  { id: 'hate', label: 'Hate speech' },
  { id: 'threat', label: 'Threat or violence' },
  { id: 'sexual', label: 'Sexual content' },
  { id: 'spam', label: 'Spam' },
  { id: 'other', label: 'Something else' },
];

export function ReportSheet({ visible, onClose, type, id }: { visible: boolean; onClose: () => void; type: 'question' | 'confession'; id: string }) {
  const [busy, setBusy] = useState<string | null>(null);
  const send = async (reason: string) => {
    setBusy(reason);
    try { await api.report(type, id, reason); toast.success('Thanks — a moderator will review it.'); onClose(); }
    catch (e) { toast.error(errorMessage(e)); }
    finally { setBusy(null); }
  };
  return (
    <Sheet visible={visible} onClose={onClose} title="Report">
      <View style={{ gap: space.sm }}>
        {REPORT_REASONS.map((r) => <Button key={r.id} kind="secondary" label={r.label} loading={busy === r.id} onPress={() => send(r.id)} />)}
      </View>
    </Sheet>
  );
}

