import { watchForegroundFloor } from '../../navigation/BookeeWorkspaceSync';
import { useEffect, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { getNewFloorRequests, getStaffWorkspaceMember } from '../../features/salon/staffScheduling';
import { useT } from '../../i18n';
import { useInteractiveStore } from '../../store/interactiveStore';
import { ConfirmationDialog, haptics } from '../../ui';
import { getLocalTodayIso } from '../../utils/bookingSlots';

const chimeSource = { baseUrl: 'about:blank', html: `<!doctype html>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; media-src blob:; script-src 'unsafe-inline'">
<body><script>
  const rate = 16000;
  const samples = rate * 0.65;
  const wav = new DataView(new ArrayBuffer(44 + samples * 2));
  const tag = (offset, value) => [...value].forEach((letter, index) => wav.setUint8(offset + index, letter.charCodeAt(0)));
  tag(0, 'RIFF'); wav.setUint32(4, wav.byteLength - 8, true); tag(8, 'WAVE'); tag(12, 'fmt ');
  wav.setUint32(16, 16, true); wav.setUint16(20, 1, true); wav.setUint16(22, 1, true);
  wav.setUint32(24, rate, true); wav.setUint32(28, rate * 2, true);
  wav.setUint16(32, 2, true); wav.setUint16(34, 16, true);
  tag(36, 'data'); wav.setUint32(40, samples * 2, true);
  for (let index = 0; index < samples; index++) {
    const time = index / rate;
    const offset = time < 0.30 ? time : time - 0.30;
    const volume = Math.max(0, Math.min(1, offset / 0.012, (0.22 - offset) / 0.08));
    wav.setInt16(44 + index * 2, 9500 * volume * Math.sin(2 * Math.PI * (time < 0.30 ? 740 : 980) * offset), true);
  }
  const audio = new Audio(URL.createObjectURL(new Blob([wav.buffer], { type: 'audio/wav' })));
  document.body.appendChild(audio);
  audio.play().catch(() => {});
</script>` };

export function FloorBookingRequestAlert({ branchId, onOpen, blocked }: { branchId: string; onOpen: () => void; blocked: boolean }) {
  const t = useT();
  const [ids, setIds] = useState<string[]>([]);
  const booking = useInteractiveStore((state) => state.bookings.find((item) => item.id === ids[0] && item.status === 'PENDING'));

  useEffect(() => {
    const stopWatchingFloor = watchForegroundFloor();
    const unsubscribe = useInteractiveStore.subscribe((next, previous) => {
      if (AppState.currentState !== 'active' || next.authStage !== 'signedIn' || next.bookings === previous.bookings) return;
      const requests = getNewFloorRequests(next.bookings, previous.bookings, branchId, getLocalTodayIso(), next.role,
        getStaffWorkspaceMember(next));
      if (requests.length > 0) setIds((current) => [...new Set([...current, ...requests.map((item) => item.id)])]);
    });
    const subscription = AppState.addEventListener('change', (state) => { if (state !== 'active') setIds([]); });
    return () => { unsubscribe(); subscription.remove(); stopWatchingFloor(); };
  }, [branchId]);

  const bookingId = booking?.id;
  const visibleId = blocked ? undefined : bookingId;
  useEffect(() => { if (visibleId) haptics.medium(); }, [visibleId]);
  useEffect(() => {
    if (!bookingId && ids.length > 0) setIds((current) => current.slice(1));
  }, [bookingId, ids]);

  if (blocked || !booking) return null;
  const dismiss = () => setIds((current) => current.slice(1));
  return <>
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.audio}>
      <WebView key={booking.id} source={chimeSource} originWhitelist={['about:blank']} mediaPlaybackRequiresUserAction={false}
        allowsInlineMediaPlayback onShouldStartLoadWithRequest={({ url }) => url === 'about:blank'} />
    </View>
    <ConfirmationDialog visible title={t('ui.desk.newRequest')} icon="notifications-outline"
      description={t('ui.desk.newRequestDetails', { name: booking.customerName, time: booking.timeSlot, services: booking.serviceNames.join(' · ') })}
      confirmLabel={t('ui.desk.reviewRequest')} cancelLabel={t('common.close')} onCancel={dismiss}
      onConfirm={() => { dismiss(); onOpen(); }} />
  </>;
}

const styles = StyleSheet.create({ audio: { position: 'absolute', width: 2, height: 2, opacity: 0 } });
