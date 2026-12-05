import { useNavigate } from 'react-router-dom';
import { Settings } from 'lucide-react';
import { useI18n } from '../i18n';

export function SettingsButton() {
  const navigate = useNavigate();
  const { t } = useI18n();

  return (
    <button
      onClick={() => navigate('/settings')}
      className="flex items-center gap-2 rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-700 transition-colors hover:bg-neutral-50"
      title={t('settings.title')}
    >
      <Settings className="h-4 w-4" />
      <span>{t('nav.settings')}</span>
    </button>
  );
}
