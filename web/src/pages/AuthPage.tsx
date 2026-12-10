import { useState } from 'react';
import type { FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight, ChevronLeft, LockKeyhole } from 'lucide-react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { api, errorLabel } from '../api';
import type { Profile } from '../api';
import { appName } from '../config/app';
import { useLocale } from '../i18n';
import type { TranslationKey } from '../i18n/en';
import { sessionKey, useSession } from '../session';

const areas = [
  { key: 'areaColombo', label: 'Colombo', latitude: 6.9271, longitude: 79.8612 },
  { key: 'areaKandy', label: 'Kandy', latitude: 7.2906, longitude: 80.6337 },
  { key: 'areaGalle', label: 'Galle', latitude: 6.0535, longitude: 80.2210 },
  { key: 'areaJaffna', label: 'Jaffna', latitude: 9.6615, longitude: 80.0255 },
  { key: 'areaNegombo', label: 'Negombo', latitude: 7.2008, longitude: 79.8737 },
  { key: 'areaKurunegala', label: 'Kurunegala', latitude: 7.4863, longitude: 80.3647 },
] as const;

type Mode = 'signin' | 'signup' | 'reset';
const copy: Record<Mode, { title: TranslationKey; description: TranslationKey }> = {
  signin: { title: 'loginTitle', description: 'loginDescription' },
  signup: { title: 'signupTitle', description: 'signupDescription' },
  reset: { title: 'resetTitle', description: 'resetDescription' },
};

export function AuthPage({ mode }: { mode: Mode }) {
  const { t } = useLocale();
  const session = useSession();
  const query = useQueryClient();
  const navigate = useNavigate();
  const current = useLocation();
  const target = typeof current.state?.returnTo === 'string' && /^\/(?:salons|bookings|profile|delete-account)(?:[/?]|$)/.test(current.state.returnTo)
    ? current.state.returnTo as string : '/salons';
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [remember, setRemember] = useState(false);
  const [name, setName] = useState('');
  const [area, setArea] = useState('');
  const [challenge, setChallenge] = useState('');
  const [code, setCode] = useState('');
  const [proof, setProof] = useState('');
  const [completed, setCompleted] = useState(false);
  const [error, setError] = useState<TranslationKey | null>(null);
  const [busy, setBusy] = useState(false);
  const channel = identifier.includes('@') ? 'email' : 'phone';

  if (session.data && mode !== 'reset') return <Navigate to={target} replace />;

  function completeSignIn(user: Profile) {
    query.removeQueries({ queryKey: ['account'] });
    query.setQueryData(sessionKey, user);
    navigate(target, { replace: true });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    let fallback: TranslationKey = 'failed';
    setError(null);
    setBusy(true);
    try {
      if (mode === 'signin') {
        fallback = 'badLogin';
        completeSignIn(await api<Profile>('/auth/login', 'POST', { identifier: identifier.trim(), password, rememberMe: remember }));
      } else if (!challenge) {
        fallback = 'contactUnavailable';
        const result = await api<{ challengeId: string }>('/auth/otp/request', 'POST', {
          channel, destination: identifier.trim(), purpose: mode === 'signup' ? 'signup' : 'reset',
        });
        setChallenge(result.challengeId);
      } else if (!proof) {
        fallback = 'invalidCode';
        const result = await api<{ proof: string }>('/auth/otp/verify', 'POST', { challengeId: challenge, code });
        setProof(result.proof);
      } else if (password !== confirmation) {
        setError('passwordMismatch');
      } else if (mode === 'reset') {
        fallback = 'invalidCode';
        await api('/auth/reset', 'POST', { proof, password });
        query.removeQueries({ queryKey: ['account'] });
        query.setQueryData(sessionKey, null);
        setCompleted(true);
      } else {
        const location = areas.find((entry) => entry.key === area);
        if (!location) {
          setError('chooseArea');
          return;
        }
        fallback = 'accountExists';
        completeSignIn(await api<Profile>('/auth/signup', 'POST', {
          role: 'CUSTOMER', name, password,
          [channel === 'email' ? 'emailProof' : 'phoneProof']: proof,
          location: { label: location.label, latitude: location.latitude, longitude: location.longitude },
        }));
      }
    } catch (reason) {
      setError(errorLabel(reason, fallback));
    } finally {
      setBusy(false);
    }
  }

  const submitLabel = mode === 'signin' ? 'signIn' : !challenge ? 'sendCode' : !proof ? 'continue' : mode === 'reset' ? 'resetPassword' : 'signUp';
  const editableContact = mode === 'signin' || !challenge;
  return <div className="container auth-layout">
    <div className="auth-photo"><img src="/images/cover-ivory.jpg" alt="" /></div>
    <section className="auth-panel">
      <span className="step-icon"><LockKeyhole size={21} aria-hidden="true" /></span>
      <h1>{t(copy[mode].title, { app: appName })}</h1>
      <p className="muted">{t(copy[mode].description, { app: appName })}</p>
      {completed ? <div className="form-stack">
        <p className="success" role="status">{t('resetSuccess')}</p>
        <Link to="/sign-in" state={current.state} className="button primary">{t('backToSignIn')}</Link>
      </div> : <form className="form-stack" onSubmit={submit}>
        {editableContact && <label>{t('identifier')}
          <input autoComplete="username" required maxLength={254} placeholder={t('identifierPlaceholder')}
            value={identifier} onChange={(event) => setIdentifier(event.target.value)} />
        </label>}
        {mode === 'signup' && proof && <>
          <label>{t('name')}<input required maxLength={120} value={name} autoComplete="name"
            onChange={(event) => setName(event.target.value)} /></label>
          <label>{t('area')}<select required value={area} onChange={(event) => setArea(event.target.value)}>
            <option value="">{t('selectArea')}</option>
            {areas.map((entry) => <option key={entry.key} value={entry.key}>{t(entry.key)}</option>)}
          </select></label>
        </>}
        {!editableContact && !proof && <>
          <p className="muted">{t('codeSent', { contact: identifier })}</p>
          <label>{t('code')}<input autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6}
            required value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))} /></label>
        </>}
        {(mode === 'signin' || proof) && <label>{t(mode === 'reset' ? 'newPassword' : 'password')}
          <input type="password" minLength={mode === 'signin' ? undefined : 8} maxLength={128} required value={password}
            autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
            onChange={(event) => setPassword(event.target.value)} />
          {mode !== 'signin' && <small className="muted">{t('passwordHint')}</small>}
        </label>}
        {proof && <label>{t('confirmPassword')}
          <input type="password" minLength={8} maxLength={128} autoComplete="new-password"
            required value={confirmation} onChange={(event) => setConfirmation(event.target.value)} />
        </label>}
        {mode === 'signin' && <div className="form-options">
          <label className="inline-check"><input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} />{t('remember')}</label>
          <Link className="text-action" to="/reset-password" state={current.state}>{t('forgot')}</Link>
        </div>}
        {error && <p className="form-error" role="alert">{t(error)}</p>}
        <button type="submit" className="button primary" disabled={busy}>{t(busy ? 'loading' : submitLabel)}<ArrowRight size={18} aria-hidden="true" /></button>
        {challenge && <button type="button" className="plain-button text-action" disabled={busy}
          onClick={() => { setChallenge(''); setProof(''); setCode(''); setError(null); }}>{t('editContact')}</button>}
      </form>}
      {!completed && <div className="auth-switch">
        {mode === 'signin' ? <>{t('newHere', { app: appName })} <Link to="/sign-up" state={current.state}>{t('signUp')}</Link></>
          : mode === 'signup' ? <>{t('alreadyHave')} <Link to="/sign-in" state={current.state}>{t('signIn')}</Link></>
            : <Link className="text-action" to="/sign-in"><ChevronLeft size={16} aria-hidden="true" />{t('backToSignIn')}</Link>}
      </div>}
      {mode === 'signup' && <nav className="auth-policies" aria-label={t('policiesNav')}>
        <Link to="/terms">{t('termsConditions')}</Link>
        <Link to="/privacy">{t('privacyPolicy')}</Link>
      </nav>}
    </section>
  </div>;
}
