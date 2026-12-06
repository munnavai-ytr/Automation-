import { KeyRound } from 'lucide-react';
import { PlaceholderView } from '@/components/ui/empty-placeholder';

export default function KeysModelsPage() {
  return (
    <PlaceholderView
      title="Keys & Models"
      subtitle="Model Registry"
      description="Manage encrypted provider API keys and select which language models are available to your agents."
      icon={KeyRound}
      highlights={[
        {
          label: 'Encrypted Key Vault',
          detail:
            'Provider credentials will be encrypted server-side and scoped strictly to your account.',
        },
        {
          label: 'Model Routing',
          detail:
            'Enable or disable individual models per key to control cost and capability.',
        },
        {
          label: 'Per-User Isolation',
          detail:
            'Backed by existing api_keys and key_models tables with row-level security.',
        },
      ]}
    />
  );
}
