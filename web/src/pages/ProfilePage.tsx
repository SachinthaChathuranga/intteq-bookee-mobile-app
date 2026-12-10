import { useState } from 'react';
import type { FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Heart, LogOut, Store } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { api, errorLabel } from '../api';
import type { Favourites, Profile } from '../api';
import { Loading } from '../components';
import { useLocale } from '../i18n';
import type { Language } from '../i18n';
import { sessionKey, useSession } from '../session';
import { SalonCard } from './Discovery';

export function ProfilePage() {
  const user = useSession().data;
  return user ? <ProfileForm key={user.id} user={user} /> : null;
}

function ProfileForm({ user }: { user: Profile }) {
  const { t, setLanguage } = useLocale();
  const query = useQueryClient();
  const navigate = useNavigate();
  const [name, setName] = useState(user.name);
  const [language, setPreference] = useState<Language>(user.language);
  const favouritesKey = ['account', user.id, 'favourites'];
  const favourites = useQuery({ queryKey: favouritesKey, queryFn: () => api<Favourites>('/favourites') });
  const save = useMutation({
    mutationFn: () => api<Profile>('/me', 'PUT', { name, language }),
    onSuccess: (profile) => {
      query.setQueryData(sessionKey, profile);
      setLanguage(profile.language);
    },
  });
  const remove = useMutation({
    mutationFn: (path: string) => api(path, 'PUT', { saved: false }),
    onSuccess: () => query.invalidateQueries({ queryKey: favouritesKey }),
  });
  const logout = useMutation({
    mutationFn: () => api('/auth/logout', 'POST'),
    onSuccess: () => {
      query.removeQueries({ queryKey: ['account'] });
      query.setQueryData(sessionKey, null);
      navigate('/', { replace: true });
    },
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!save.isPending) save.mutate();
  }
  return <div className="container page">
    <div className="section-heading">
      <div><h1>{t('profile')}</h1><p>{t('profileDescription')}</p></div>
      <button type="button" className="button secondary" disabled={logout.isPending} onClick={() => logout.mutate()}>
        <LogOut size={17} aria-hidden="true" />{t('signOut')}
      </button>
    </div>
    {logout.isError && <p role="alert" className="form-error">{t(errorLabel(logout.error))}</p>}
    <div className="profile-grid">
      <form className="panel form-stack" onSubmit={submit}>
        <label>{t('name')}<input required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} /></label>
        {user.email && <div className="readonly"><strong>{t('email')}</strong><span>{user.email}</span></div>}
        {user.phone && <div className="readonly"><strong>{t('phone')}</strong><span>{user.phone}</span></div>}
        <label>{t('language')}<select value={language} onChange={(event) => setPreference(event.target.value as Language)}>
          <option value="en" lang="en">English</option><option value="si" lang="si">සිංහල</option><option value="ta" lang="ta">தமிழ்</option>
        </select></label>
        <button className="button primary" disabled={save.isPending} type="submit">{t('saveProfile')}</button>
        {save.isSuccess && <p className="success" role="status">{t('profileSaved')}</p>}
        {save.isError && <p className="form-error" role="alert">{t(errorLabel(save.error))}</p>}
      </form>
      {user.ownedSalons.length > 0 && <div className="panel owned-salons">
        <span className="step-icon"><Store size={22} aria-hidden="true" /></span><h2>{t('mySalons')}</h2>
        <ul>{user.ownedSalons.map((salon, index) => <li key={`${salon}-${index}`}>{salon}</li>)}</ul>
      </div>}
    </div>
    <section className="content-block">
      <h2>{t('favourites')}</h2>
      {favourites.isPending ? <Loading /> : favourites.isError ? <p className="form-error" role="alert">{t(errorLabel(favourites.error))}</p>
        : !favourites.data?.branches.length && !favourites.data?.barbers.length ? <div className="notice"><p>{t('emptyFavourites')}</p></div> : <>
          {favourites.data.branches.length > 0 && <>
            <h3 className="favourites-heading">{t('savedSalons')}</h3>
            <div className="salon-grid">{favourites.data.branches.map((branch) => <div className="favourite-item" key={branch.id}>
              <SalonCard item={branch} interactive />
              <button type="button" className="button secondary button-small" disabled={remove.isPending}
                onClick={() => remove.mutate(`/favourites/branches/${branch.id}`)}><Heart size={16} aria-hidden="true" />{t('removeFavourite')}</button>
            </div>)}</div>
          </>}
          {favourites.data.barbers.length > 0 && <>
            <h3 className="favourites-heading">{t('savedBarbers')}</h3>
            <ul className="profile-barbers">{favourites.data.barbers.map((barber) => <li className="panel" key={`${barber.branchId}-${barber.id}`}>
              <div><Link to={`/salons/${barber.branchId}`}><strong>{barber.name}</strong></Link>
                <p className="muted">{barber.salonName} · {barber.branchName}</p></div>
              <button type="button" className="icon-button" aria-label={`${t('removeFavourite')} ${barber.name}`} disabled={remove.isPending}
                onClick={() => remove.mutate(`/favourites/branches/${barber.branchId}/barbers/${barber.id}`)}><Heart size={20} className="heart filled" /></button>
            </li>)}</ul>
          </>}
        </>}
      {remove.isError && <p role="alert" className="form-error">{t(errorLabel(remove.error))}</p>}
    </section>
    <section className="panel account-privacy">
      <div><h2>{t('accountPrivacy')}</h2><p>{t('accountPrivacyBody')}</p></div>
      <Link to="/delete-account" className="button danger button-small">{t('deleteAccount')}<ArrowRight size={16} aria-hidden="true" /></Link>
    </section>
  </div>;
}
