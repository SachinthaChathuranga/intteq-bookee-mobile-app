import { LoaderCircle } from 'lucide-react';
import { useLocale } from './i18n';

export function Loading() {
  const { t } = useLocale();
  return <div className="notice loading" role="status"><LoaderCircle size={19} aria-hidden="true" />{t('loading')}</div>;
}
