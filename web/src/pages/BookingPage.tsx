import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, Clock3, Scissors } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api, dateLabel, errorLabel, priceLabel, statusLabels, timeLabel } from '../api';
import type { Booking, Slot } from '../api';
import { Loading } from '../components';
import { useLocale } from '../i18n';
import { useSession } from '../session';

type Action = 'cancel' | 'accept' | 'reschedule';
const active = new Set(['PENDING', 'SUGGESTED', 'APPROVED']);

export function BookingPage() {
  const { t } = useLocale();
  const user = useSession().data;
  const current = useLocation();
  const navigate = useNavigate();
  const [requested] = useState(() => Boolean(current.state?.requested));
  const [tab, setTab] = useState<'upcoming' | 'past'>('upcoming');
  const queryKey = ['account', user?.id, 'bookings'];
  const bookings = useQuery({ queryKey, queryFn: () => api<Booking[]>('/bookings'), refetchInterval: 20_000 });
  useEffect(() => {
    if (current.state?.requested) navigate(current.pathname, { replace: true, state: null });
  }, [current.pathname, current.state, navigate]);
  const upcoming = (booking: Booking) => active.has(booking.status) && new Date(booking.startAt).getTime() >= Date.now();
  const visible = bookings.data?.filter((booking) => tab === 'upcoming' ? upcoming(booking) : !upcoming(booking)) ?? [];
  if (tab === 'upcoming') visible.reverse();
  return <div className="container page booking-history">
    <div className="section-heading">
      <div><h1>{t('bookings')}</h1><p>{t('bookingDescription')}</p></div>
      <Link className="button secondary" to="/salons">{t('salons')}</Link>
    </div>
    {requested && <p className="success" role="status">{t('requestSent')}</p>}
    <div className="segmented">
      <button type="button" aria-pressed={tab === 'upcoming'} onClick={() => setTab('upcoming')}>{t('upcoming')}</button>
      <button type="button" aria-pressed={tab === 'past'} onClick={() => setTab('past')}>{t('past')}</button>
    </div>
    {bookings.isPending ? <Loading /> : bookings.isError ? <div className="notice">
      <p role="alert">{t(errorLabel(bookings.error))}</p>
      <button type="button" className="button secondary" onClick={() => void bookings.refetch()}>{t('retry')}</button>
    </div> : visible.length ? <div className="booking-list">
      {visible.map((booking) => <BookingCard booking={booking} key={booking.id} />)}
    </div> : <div className="notice">
      <CalendarDays size={27} aria-hidden="true" /><p>{t(tab === 'upcoming' ? 'emptyUpcoming' : 'emptyPast')}</p>
    </div>}
  </div>;
}

function BookingCard({ booking }: { booking: Booking }) {
  const { t, language } = useLocale();
  const user = useSession().data;
  const query = useQueryClient();
  const [activeAction, setActiveAction] = useState<'cancel' | 'reschedule' | null>(null);
  const [time, setTime] = useState('');
  const [notice, setNotice] = useState(false);
  const bookingKey = ['account', user?.id, 'bookings'];
  const slots = useQuery({
    queryKey: ['account', user?.id, 'reschedule', booking.id],
    queryFn: () => api<Slot[]>(`/bookings/${booking.id}/slots`),
    enabled: activeAction === 'reschedule',
  });
  const change = useMutation({
    mutationFn: (action: Action) => api(`/bookings/${booking.id}/change`, 'POST', {
      action, ...(action === 'reschedule' ? { startAt: time } : {}),
    }),
    onSuccess: async () => {
      setActiveAction(null);
      setTime('');
      setNotice(true);
      await query.invalidateQueries({ queryKey: bookingKey });
    },
    onError: async () => {
      if (activeAction === 'reschedule') await slots.refetch();
    },
  });
  const price = booking.services.reduce((sum, service) => sum + service.priceLkr, 0);
  return <article className="panel booking-card">
    <div className="booking-card-head">
      <div><h2>{booking.salonName}</h2><p>{booking.branchName}</p></div>
      <span className={`booking-status status-${booking.status.toLowerCase()}`}>{t(statusLabels[booking.status])}</span>
    </div>
    <div className="booking-card-meta">
      <p><CalendarDays size={17} aria-hidden="true" />{dateLabel(booking.startAt, booking.timeZone, language)}</p>
      <p><Scissors size={17} aria-hidden="true" />{booking.services.map((service) => service.name).join(', ')} · {booking.barberName}</p>
      <strong>{priceLabel(price, language)}</strong>
    </div>
    {booking.status === 'SUGGESTED' && booking.canChange && <p className="info">{t('suggestedNotice')}</p>}
    {booking.canChange && !activeAction && <div className="booking-actions">
      {booking.status === 'SUGGESTED' && <button type="button" className="button primary button-small"
        disabled={change.isPending} onClick={() => change.mutate('accept')}>{t('acceptTime')}</button>}
      <button type="button" className="button secondary button-small" disabled={change.isPending} onClick={() => {
        setActiveAction('reschedule'); setNotice(false); setTime(''); change.reset();
      }}>{t('reschedule')}</button>
      <button type="button" className="button danger button-small" disabled={change.isPending} onClick={() => {
        setActiveAction('cancel'); setNotice(false); change.reset();
      }}>{t('cancel')}</button>
    </div>}
    {booking.canChange && activeAction === 'cancel' && <div className="booking-edit">
      <strong>{t('confirmCancel')}</strong>
      <div className="booking-actions">
        <button type="button" className="button danger button-small" disabled={change.isPending} onClick={() => change.mutate('cancel')}>{t('cancel')}</button>
        <button type="button" className="button secondary button-small" disabled={change.isPending} onClick={() => setActiveAction(null)}>{t('keepBooking')}</button>
      </div>
    </div>}
    {booking.canChange && activeAction === 'reschedule' && <div className="booking-edit">
      <strong>{t('newTime')}</strong>
      {slots.isPending ? <Loading /> : slots.isError ? <p className="form-error" role="alert">{t(errorLabel(slots.error))}</p>
        : slots.data?.length ? <div className="slot-list">
          {slots.data.map((slot) => <button
            type="button" key={slot.startAt} disabled={change.isPending} aria-pressed={slot.startAt === time}
            className={slot.startAt === time ? 'slot selected' : 'slot'} onClick={() => setTime(slot.startAt)}>
            <Clock3 size={15} aria-hidden="true" />{timeLabel(slot.startAt, booking.timeZone, language)}
          </button>)}
        </div> : <p className="muted">{t('noSlots')}</p>}
      {slots.data?.find((slot) => slot.startAt === time)?.tightGap && <p className="info">{t('tightGap')}</p>}
      <div className="booking-actions">
        <button type="button" className="button primary button-small" disabled={change.isPending || !time}
          onClick={() => change.mutate('reschedule')}>{t('saveTime')}</button>
        <button type="button" className="button secondary button-small" disabled={change.isPending}
          onClick={() => setActiveAction(null)}>{t('close')}</button>
      </div>
    </div>}
    {!booking.canChange && active.has(booking.status) && <p className="muted">{t('noActions')}</p>}
    {notice && <p role="status" className="success">{t('bookingUpdated')}</p>}
    {change.isError && <p className="form-error" role="alert">{t(errorLabel(change.error))}</p>}
  </article>;
}
