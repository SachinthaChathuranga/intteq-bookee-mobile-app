import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, CheckCircle2, FileText, ShieldCheck, Trash2 } from 'lucide-react';
import { Link, NavLink } from 'react-router-dom';
import { api, ApiError, errorLabel } from '../api';
import type { AccountDeletion } from '../api';
import { appName, privacyEmail, privacyOperator } from '../config/app';
import { useLocale } from '../i18n';
import type { TranslationKey } from '../i18n/en';
import { useSession } from '../session';

export const policyLinks = [
  { to: '/privacy', label: 'privacyPolicy', Icon: ShieldCheck },
  { to: '/terms', label: 'termsConditions', Icon: FileText },
  { to: '/delete-account', label: 'deleteAccount', Icon: Trash2 },
] as const;

const documents = {
  privacy: {
    title: 'privacyPolicy', intro: 'privacyIntro',
    sections: [['privacyData', 'privacyDataBody'], ['privacyUse', 'privacyUseBody'], ['privacySharing', 'privacySharingBody'],
      ['privacyBrowser', 'privacyBrowserBody'], ['privacyRetention', 'privacyRetentionBody']],
  },
  terms: {
    title: 'termsConditions', intro: 'termsIntro',
    sections: [['termsAccounts', 'termsAccountsBody'], ['termsBookings', 'termsBookingsBody'],
      ['termsServices', 'termsServicesBody'], ['termsUse', 'termsUseBody']],
  },
} as const;

function PolicyLayout({ title, intro, children }: { title: TranslationKey; intro: TranslationKey; children: ReactNode }) {
  const { t } = useLocale();
  const Icon = policyLinks.find((item) => item.label === title)?.Icon ?? FileText;
  const pageTitle = t(title);
  useEffect(() => {
    document.title = `${pageTitle} | ${appName}`;
    return () => { document.title = appName; };
  }, [pageTitle]);
  return <div className="container page policy-layout">
    <nav className="policy-menu" aria-label={t('policiesNav')}>
      {policyLinks.map(({ to, label, Icon: ItemIcon }) => <NavLink key={to} to={to} end>
        <ItemIcon size={17} aria-hidden="true" />{t(label)}
      </NavLink>)}
    </nav>
    <article className="policy-document">
      <header className="policy-header">
        <span className="step-icon"><Icon size={23} aria-hidden="true" /></span>
        <h1>{pageTitle}</h1>
        <p>{t(intro, { app: appName })}</p>
      </header>
      {children}
    </article>
  </div>;
}

export function PolicyPage({ kind }: { kind: keyof typeof documents }) {
  const { t } = useLocale();
  const policy = documents[kind];
  return <PolicyLayout title={policy.title} intro={policy.intro}>
    <div className="policy-copy">
      {privacyOperator && <p>{t('operatorName', { operator: privacyOperator })}</p>}
      {policy.sections.map(([title, body]) => <section key={title}>
        <h2>{t(title)}</h2><p>{t(body, { app: appName })}</p>
      </section>)}
      <section>
        <h2>{t('policyChoices')}</h2>
        <p>{t(kind === 'privacy' ? 'privacyChoicesBody' : 'termsChoicesBody')}</p>
        <div className="policy-actions">
          <Link className="text-action" to={kind === 'privacy' ? '/delete-account' : '/privacy'}>
            {t(kind === 'privacy' ? 'deleteAccount' : 'privacyPolicy')}<ArrowRight size={16} aria-hidden="true" />
          </Link>
          {privacyEmail && <a className="text-action" href={`mailto:${privacyEmail}`}>{t('contactPrivacy')}</a>}
        </div>
      </section>
    </div>
  </PolicyLayout>;
}

const requestStatus = { PENDING: 'deletionPending', IN_REVIEW: 'deletionReview', COMPLETED: 'completed', REJECTED: 'rejected' } as const;
const deletionReasons = {
  NO_LONGER_USING: 'deletionReasonUnused',
  PRIVACY: 'deletionReasonPrivacy',
  BOOKING_EXPERIENCE: 'deletionReasonBooking',
  DUPLICATE_ACCOUNT: 'deletionReasonDuplicate',
  OTHER: 'deletionReasonOther',
} satisfies Record<string, TranslationKey>;

export function DeleteAccountPage() {
  const { t, language } = useLocale();
  const userId = useSession().data?.id;
  const query = useQueryClient();
  const [name, setName] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [reason, setReason] = useState<keyof typeof deletionReasons | ''>('');
  const [reasonDetails, setReasonDetails] = useState('');
  const key = ['account', userId, 'deletion-request'];
  const status = useQuery({ queryKey: key, queryFn: () => api<AccountDeletion>('/me/deletion-request'), enabled: !!userId });
  const submit = useMutation({
    mutationFn: () => api<void>('/deletion-requests', 'POST', {
      name: name.trim(), identifier: identifier.trim(), reason: reason || undefined, reasonDetails: reasonDetails.trim() || undefined,
    }),
    onSuccess: () => {
      setName('');
      setIdentifier('');
      setReason('');
      setReasonDetails('');
      if (userId) void query.invalidateQueries({ queryKey: key });
    },
  });
  const request = status.data?.request;
  return <PolicyLayout title="deleteAccount" intro="deletionIntro">
    <div className="policy-copy">
      {submit.isSuccess ? <section className="deletion-panel request-receipt" role="status">
        <CheckCircle2 size={24} aria-hidden="true" />
        <h2>{t('deletionSubmitted')}</h2>
        <p>{t('deletionReceivedBody')}</p>
      </section> : <form className="deletion-panel deletion-form form-stack" onSubmit={(event) => {
        event.preventDefault();
        if (name.trim() && identifier.trim() && !submit.isPending) submit.mutate();
      }}>
        <h2>{t('deletionSubmit')}</h2>
        <p>{t('deletionDetails')}</p>
        <label>{t('name')}<input required autoComplete="name" maxLength={120} value={name} onChange={(event) => setName(event.target.value)} /></label>
        <label>{t('identifier')}<input required autoComplete="username" maxLength={254} value={identifier}
          onChange={(event) => setIdentifier(event.target.value)} /></label>
        <label>{t('deletionReasonOptional')}
          <select value={reason} onChange={(event) => setReason(event.target.value as keyof typeof deletionReasons | '')}>
            <option value="">{t('deletionSelectReason')}</option>
            {Object.entries(deletionReasons).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
          </select>
        </label>
        <label>{t('deletionReasonDetailsOptional')}
          <textarea rows={3} maxLength={500} value={reasonDetails} onChange={(event) => setReasonDetails(event.target.value)} />
        </label>
        {submit.isError && <p className="form-error" role="alert">
          {t(submit.error instanceof ApiError && submit.error.status === 429 ? 'deleteFlowThrottled' : errorLabel(submit.error))}
        </p>}
        <button type="submit" className="button danger" disabled={!name.trim() || !identifier.trim() || submit.isPending}>
          <Trash2 size={17} aria-hidden="true" />{t(submit.isPending ? 'loading' : 'deletionSubmit')}
        </button>
      </form>}
      {request && <section className="deletion-panel request-receipt">
        <h2>{t('deletionLatestRequest')}</h2>
        <p>{t(requestStatus[request.status])}</p>
        <dl>
          <div><dt>{t('deletionDate')}</dt><dd>{new Intl.DateTimeFormat(language, { dateStyle: 'medium' }).format(new Date(request.requestedAt))}</dd></div>
          <div><dt>{t('deletionReference')}</dt><dd>{request.id}</dd></div>
        </dl>
      </section>}
      <section>
        <h2>{t('deletionWhatHappens')}</h2>
        <p>{t('deletionAfterSubmit')}</p>
      </section>
      <div className="policy-actions">
        <Link className="text-action" to="/privacy">{t('privacyPolicy')}</Link>
        {privacyEmail && <a className="text-action" href={`mailto:${privacyEmail}`}>{t('contactPrivacy')}</a>}
      </div>
    </div>
  </PolicyLayout>;
}
