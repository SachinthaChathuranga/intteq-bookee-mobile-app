import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, Check, Clock3, Heart, MapPin, Phone } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, ApiError, errorLabel, priceLabel, timeLabel } from '../api';
import type { Favourites, SalonDetail, Slot } from '../api';
import { Loading } from '../components';
import { useLocale } from '../i18n';
import type { TranslationKey } from '../i18n/en';
import { useSession } from '../session';
import { salonCover } from './Discovery';

const weekdays = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
const serviceTabs = { ALL: 'allServices', SPECIAL: 'specialServices', PACKAGE: 'servicePackages' } as const;
type ServiceTab = keyof typeof serviceTabs;

export function SalonPage() {
  const { id = '' } = useParams();
  return <SalonBooking key={id} id={id} />;
}

function SalonBooking({ id }: { id: string }) {
  const { t, language } = useLocale();
  const user = useSession().data;
  const query = useQueryClient();
  const navigate = useNavigate();
  const [serviceTab, setServiceTab] = useState<ServiceTab>('ALL');
  const [selected, setSelected] = useState<string[]>([]);
  const [barberId, setBarberId] = useState('');
  const [startAt, setStartAt] = useState('');
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [localError, setLocalError] = useState<TranslationKey | null>(null);
  const salonQuery = useQuery({ queryKey: ['account', user?.id, 'salon', id], queryFn: () => api<SalonDetail>(`/salons/${id}`) });
  const favouritesKey = ['account', user?.id, 'favourites'];
  const favourites = useQuery({ queryKey: favouritesKey, queryFn: () => api<Favourites>('/favourites') });
  const choice = { serviceIds: selected, barberId: barberId || undefined };
  const slots = useQuery({
    queryKey: ['account', user?.id, 'slots', id, selected, barberId],
    queryFn: () => api<Slot[]>(`/salons/${id}/slots`, 'POST', choice),
    enabled: selected.length > 0,
    refetchInterval: 20_000,
  });
  const save = useMutation({
    mutationFn: async ({ barber, saved }: { barber?: string; saved: boolean }) => {
      await api(`/favourites/branches/${id}${barber ? `/barbers/${barber}` : ''}`, 'PUT', { saved });
    },
    onSuccess: () => query.invalidateQueries({ queryKey: favouritesKey }),
  });
  const book = useMutation({
    mutationFn: () => api(`/salons/${id}/bookings`, 'POST', { ...choice, startAt, requestId }),
    onSuccess: async () => {
      await query.invalidateQueries({ queryKey: ['account', user?.id, 'bookings'] });
      navigate('/bookings', { state: { requested: true } });
    },
    onError: async (error) => {
      if (error instanceof ApiError && error.status === 409) {
        setStartAt('');
        await slots.refetch();
      }
    },
  });

  function resetTime() {
    setStartAt('');
    setLocalError(null);
    setRequestId(crypto.randomUUID());
    book.reset();
  }

  if (salonQuery.isPending) return <section className="container page"><Loading /></section>;
  if (salonQuery.isError) return <section className="container page">
    <p role="alert">{t(errorLabel(salonQuery.error, 'salonUnavailable'))}</p>
    <Link to="/salons" className="button secondary">{t('backToSalons')}</Link>
  </section>;
  const salon = salonQuery.data;
  const shownServices = salon.services.filter((service) => serviceTab === 'ALL' || service.category === serviceTab);
  const total = salon.services.filter((service) => selected.includes(service.id)).reduce((sum, service) => sum + service.priceLkr, 0);
  const savedSalon = favourites.data?.branches.some((branch) => branch.id === id) ?? false;
  const chosenSlot = slots.data?.find((slot) => slot.startAt === startAt);

  return <div className="container page">
    <Link className="text-action back-link" to="/salons"><ArrowLeft size={17} aria-hidden="true" />{t('backToSalons')}</Link>
    <div className="salon-hero">
      <img src={salonCover(salon.coverUrl)} alt="" />
      <div className="salon-title">
        <div><h1>{salon.name}</h1><p>{salon.branchName}</p><p><MapPin size={17} aria-hidden="true" />{salon.address}</p></div>
        <button type="button" className="button secondary" aria-pressed={savedSalon} disabled={save.isPending}
          onClick={() => save.mutate({ saved: !savedSalon })}>
          <Heart size={17} className={savedSalon ? 'heart filled' : 'heart'} aria-hidden="true" />
          {t(savedSalon ? 'removeFavourite' : 'favouriteSalon')}
        </button>
      </div>
    </div>
    <div className="detail-grid">
      <div className="panel form-stack">
        <h2>{t('hours')}</h2>
        <ul className="hours-list">{salon.hours.map((item) => <li key={item.day}>
          <span>{t(weekdays[item.day])}</span><span>{item.opens} – {item.closes}</span>
        </li>)}</ul>
        {salon.publicPhone && <>
          <h2>{t('contact')}</h2>
          <a className="text-action" href={`tel:${salon.publicPhone.replace(/[^+\d]/g, '')}`}><Phone size={17} aria-hidden="true" />{salon.publicPhone}</a>
        </>}
        {salon.barbers.length > 0 && <>
          <h2>{t('barbers')}</h2>
          <ul className="barber-list">{salon.barbers.map((barber) => {
            const saved = favourites.data?.barbers.some((item) => item.id === barber.id && item.branchId === id) ?? false;
            return <li key={barber.id}><span>{barber.name}</span>
              <button type="button" className="icon-button" disabled={save.isPending} aria-pressed={saved}
                aria-label={`${t(saved ? 'removeFavourite' : 'saveBarber')} ${barber.name}`}
                onClick={() => save.mutate({ barber: barber.id, saved: !saved })}><Heart size={19} className={saved ? 'heart filled' : 'heart'} /></button>
            </li>;
          })}</ul>
        </>}
        {save.isError && <p role="alert" className="form-error">{t(errorLabel(save.error))}</p>}
      </div>
      <section className="panel booking-panel form-stack">
        <h2>{t('bookAVisit')}</h2>
        <fieldset>
          <legend>{t('pickServices')}</legend>
          {salon.services.length > 0 && <div className="segmented service-tabs">
            {(Object.entries(serviceTabs) as [ServiceTab, TranslationKey][]).map(([tab, label]) =>
              <button type="button" key={tab} aria-pressed={serviceTab === tab} onClick={() => setServiceTab(tab)}>{t(label)}</button>)}
          </div>}
          {shownServices.length ? shownServices.map((service) => <label key={service.id} className="service-row">
            <input type="checkbox" checked={selected.includes(service.id)}
              disabled={book.isPending || (selected.length >= 10 && !selected.includes(service.id))}
              onChange={() => {
                setSelected((current) => current.includes(service.id) ? current.filter((option) => option !== service.id) : [...current, service.id]);
                resetTime();
              }} />
            <span><strong>{service.name}</strong><small>{t('minutes', { value: service.durationMinutes })}</small>
              {service.description && <small>{service.description}</small>}</span>
            <strong>{priceLabel(service.priceLkr, language)}</strong>
          </label>) : <p className="muted">{t(serviceTab === 'ALL' ? 'noServices' : 'emptyServiceCategory')}</p>}
          {selected.length === 10 && <p className="muted">{t('serviceLimit')}</p>}
        </fieldset>
        {salon.services.length > 0 && <label>{t('pickBarber')}
          <select value={barberId} disabled={book.isPending} onChange={(event) => { setBarberId(event.target.value); resetTime(); }}>
            <option value="">{t('anyBarber')}</option>
            {salon.barbers.map((barber) => <option key={barber.id} value={barber.id}>{barber.name}</option>)}
          </select>
        </label>}
        {selected.length > 0 && <fieldset>
          <legend>{t('pickTime')}</legend>
          {slots.isPending ? <Loading /> : slots.isError
            ? <p role="alert" className="form-error">{t(errorLabel(slots.error))}</p>
            : slots.data?.length ? <div className="slot-list">{slots.data.map((slot) => <button
              type="button" key={slot.startAt} aria-pressed={startAt === slot.startAt} disabled={book.isPending}
              className={startAt === slot.startAt ? 'slot selected' : 'slot'} onClick={() => {
                if (startAt !== slot.startAt) {
                  setRequestId(crypto.randomUUID());
                  setStartAt(slot.startAt);
                }
                setLocalError(null);
                book.reset();
              }}>
              {startAt === slot.startAt ? <Check size={15} aria-hidden="true" /> : <Clock3 size={15} aria-hidden="true" />}
              {timeLabel(slot.startAt, salon.timeZone, language)}
            </button>)}</div> : <p className="muted">{t('noSlots')}</p>}
        </fieldset>}
        {chosenSlot?.tightGap && <p className="info">{t('tightGap')}</p>}
        {localError && <p role="alert" className="form-error">{t(localError)}</p>}
        {book.isError && <p role="alert" className="form-error">{t(errorLabel(book.error))}</p>}
        {selected.length > 0 && <>
          <div className="booking-total"><span>{t('total')}</span><strong>{priceLabel(total, language)}</strong></div>
          <button type="button" className="button primary" disabled={book.isPending}
            onClick={() => chosenSlot ? book.mutate() : setLocalError('selectTime')}>
            {t(book.isPending ? 'loading' : 'requestBooking')}<ArrowRight size={17} aria-hidden="true" />
          </button>
        </>}
      </section>
    </div>
  </div>;
}
