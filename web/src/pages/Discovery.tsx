import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, ArrowUpRight, CalendarDays, MapPin, Search, Store, UserRound } from 'lucide-react';
import { createSearchParams, Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, errorLabel } from '../api';
import type { SalonCardData } from '../api';
import { Loading } from '../components';
import { useLocale } from '../i18n';
import { useSession } from '../session';

export function salonCover(url: string | null) {
  if (url?.startsWith('/images/') || url?.startsWith('https://')) return url;
  return '/images/cover-noir.jpg';
}

export function SalonCard({ item, interactive }: { item: SalonCardData; interactive: boolean }) {
  const { t } = useLocale();
  const body = <>
    <img className="salon-card-image" src={salonCover(item.coverUrl)} alt="" loading="lazy"
      onError={(event) => { if (!event.currentTarget.src.endsWith('/images/cover-noir.jpg')) event.currentTarget.src = '/images/cover-noir.jpg'; }} />
    <div className="salon-card-info">
      <div>
        <h3>{item.name}</h3>
        <p><MapPin size={15} aria-hidden="true" />{item.area || item.branchName}</p>
      </div>
      {interactive && <span className="salon-card-arrow"><ArrowUpRight size={19} aria-hidden="true" /></span>}
    </div>
  </>;
  return interactive
    ? <Link className="salon-card interactive" aria-label={`${t('viewSalon')} ${item.name}, ${item.branchName}`} to={`/salons/${item.id}`}>{body}</Link>
    : <article className="salon-card">{body}</article>;
}

function SalonResults({ search = '', limit }: { search?: string; limit?: number }) {
  const { t } = useLocale();
  const { data: user } = useSession();
  const directory = useQuery({ queryKey: ['directory'], queryFn: () => api<SalonCardData[]>('/salons') });
  if (directory.isPending) return <Loading />;
  if (directory.isError) return <div className="notice">
    <p role="alert">{t(errorLabel(directory.error))}</p>
    <button className="button secondary" type="button" onClick={() => void directory.refetch()}>{t('retry')}</button>
  </div>;
  const query = search.trim().toLocaleLowerCase();
  const results = directory.data.filter((item) => [item.name, item.area, item.branchName]
    .some((value) => value?.toLocaleLowerCase().includes(query))).slice(0, limit ?? directory.data.length);
  return results.length ? <div className="salon-grid">{results.map((item) => <SalonCard key={item.id} item={item} interactive={!!user} />)}</div>
    : <div className="notice"><Store size={24} aria-hidden="true" /><p>{t(query ? 'noResults' : 'emptySalons')}</p></div>;
}

const heroPhotos = [
  { src: '/images/salon-editorial.webp', alt: 'heroStylistAlt', width: 1280, height: 960 },
  { src: '/images/salon-hero.jpg', alt: 'heroBarbershopAlt', width: 1200, height: 640 },
  { src: '/images/salon-chair-facing-mirror.webp', alt: 'heroChairAlt', width: 1280, height: 960 },
] as const;

function HeroPhotos() {
  const { t } = useLocale();
  const [photos, setPhotos] = useState<{ current: number; previous: number | null }>({ current: 0, previous: null });
  const [playing, setPlaying] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      setPhotos(({ current }) => ({ current: (current + 1) % heroPhotos.length, previous: current }));
    }, 6000);
    return () => window.clearInterval(timer);
  }, [playing]);

  function selectPhoto(index: number) {
    setPlaying(false);
    setPhotos((photo) => photo.current === index ? photo : { current: index, previous: photo.current });
  }

  return <div className="hero-art" role="group" aria-label={t('heroPhotos')}>
    <figure className="hero-photo" aria-live={playing ? 'off' : 'polite'}>
      {heroPhotos.map(({ src, alt, width, height }, index) => <img key={src} src={src} alt={t(alt)} width={width} height={height}
        fetchPriority={index === 0 ? 'high' : 'low'} aria-hidden={index !== photos.current}
        data-frame={index === photos.current ? (photos.previous === null ? 'first' : 'incoming') : index === photos.previous ? 'outgoing' : undefined} />)}
    </figure>
    <div className="hero-photo-controls">
      {heroPhotos.map(({ src }, index) => <button key={src} type="button" className="hero-photo-dot"
        aria-pressed={index === photos.current} aria-label={t('heroChoosePhoto', { number: index + 1 })} onClick={() => selectPhoto(index)} />)}
    </div>
  </div>;
}

export function Landing() {
  const { t } = useLocale();
  const { data: user } = useSession();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  return <>
    <section className="hero-band">
      <div className="hero container">
        <div className="hero-copy">
          <h1>{t('heroStart')} <em>{t('heroEnd')}</em></h1>
          <p>{t('heroDescription')}</p>
          <form className="hero-search" role="search" onSubmit={(event) => {
            event.preventDefault();
            const query = search.trim();
            navigate({ pathname: '/salons', search: query ? createSearchParams({ q: query }).toString() : '' });
          }}>
            <label className="search-field">
              <Search size={20} aria-hidden="true" />
              <input type="search" aria-label={t('searchLabel')} placeholder={t('search')} maxLength={120}
                value={search} onChange={(event) => setSearch(event.target.value)} />
            </label>
            <button type="submit" className="button primary">{t('salons')}<ArrowRight size={17} aria-hidden="true" /></button>
          </form>
        </div>
        <HeroPhotos />
      </div>
    </section>
    <nav className="container shortcut-strip" aria-label={t('landingShortcuts')}>
      <Link to="/salons"><MapPin size={25} aria-hidden="true" />{t('salons')}</Link>
      <Link to="/bookings"><CalendarDays size={25} aria-hidden="true" />{t('bookings')}</Link>
      <Link to="/profile"><UserRound size={25} aria-hidden="true" />{t('profile')}</Link>
    </nav>
    <section className="container content-block featured">
      <div className="section-heading featured-heading">
        <div><h2>{t('featured')}</h2><p>{t(user ? 'featuredDescription' : 'guestAccess')}</p></div>
      </div>
      <SalonResults limit={4} />
    </section>
    <section className="container landing-booking">
      <CalendarDays className="landing-booking-icon" size={32} aria-hidden="true" />
      <h2>{t('browseAppointments')}</h2>
      <Link className="button secondary" to="/salons">{t('viewAll')}<ArrowRight size={17} aria-hidden="true" /></Link>
    </section>
  </>;
}

export function Directory() {
  const { t } = useLocale();
  const { data: user } = useSession();
  const [params, setParams] = useSearchParams();
  const search = params.get('q') ?? '';
  return <div className="container page">
    <div className="directory-intro">
      <div><h1>{t('directoryTitle')}</h1><p>{t(user ? 'directoryDescription' : 'guestAccess')}</p></div>
      {!user && <Link className="button secondary" to="/sign-in">{t('signInToExplore')}<ArrowRight size={17} aria-hidden="true" /></Link>}
    </div>
    <label className="search-field">
      <Search size={19} aria-hidden="true" />
      <input type="search" aria-label={t('searchLabel')} placeholder={t('search')} value={search} maxLength={120}
        onChange={(event) => setParams(event.target.value ? { q: event.target.value } : {}, { replace: true })} />
    </label>
    <SalonResults search={search} />
  </div>;
}
