import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useState } from 'react';
import { Linking, ScrollView, StyleSheet, View } from 'react-native';
import { AppText } from '../../components/AppText';
import { appConfig } from '../../config/app';
import { useT } from '../../i18n';
import type { TranslationKey } from '../../i18n/en';
import type { InteractiveStackParams } from '../../navigation/InteractiveNavigator';
import { useInteractiveMode, useInteractiveStore } from '../../store/interactiveStore';
import { Avatar, BottomSheet, Button, Card, Input, spacing, useToast } from '../../ui';
import { DEMO_PROFILE_CODE, type ProfileContactField } from '../../utils/profileContact';
import { BranchPhotoPicker } from './BranchPhotoPicker';
import { WorkspacePage } from './OwnerBarberDetailModal';

const contactLabel = { phone: 'profile.phone', email: 'ui.account.email' } as const;
const contactError = {
  invalid: 'ui.account.invalidContact',
  duplicate: 'ui.account.contactInUse',
  expired: 'ui.account.codeExpired',
} as const satisfies Record<string, TranslationKey>;

export function EditAccountProfileScreen({ navigation }: NativeStackScreenProps<InteractiveStackParams, 'EditProfile'>) {
  const t = useT();
  const { showToast } = useToast();
  const demo = useInteractiveMode((state) => state.demo);
  const user = useInteractiveStore((state) => state.currentUser);
  const save = useInteractiveStore((state) => state.updateCurrentUser);
  const request = useInteractiveStore((state) => state.requestProfileContactChange);
  const verify = useInteractiveStore((state) => state.verifyProfileContactChange);
  const cancel = useInteractiveStore((state) => state.cancelProfileContactChange);
  const [name, setName] = useState(user.name);
  const [avatarUrl, setAvatarUrl] = useState(user.avatarUrl);
  const [photosOpen, setPhotosOpen] = useState(false);
  const [field, setField] = useState<ProfileContactField | null>(null);
  const [contact, setContact] = useState('');
  const [code, setCode] = useState('');
  const [verification, setVerification] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [submittingContact, setSubmittingContact] = useState(false);
  const [error, setError] = useState<TranslationKey>();

  const closeContact = () => {
    if (submittingContact) return;
    cancel();
    setField(null);
    setVerification(false);
  };
  const openContact = (type: ProfileContactField) => {
    setContact(user[type]);
    setCode('');
    setError(undefined);
    setField(type);
  };
  const contactSaved = () => {
    closeContact();
    showToast({ title: t('ui.account.contactSaved'), tone: 'success' });
  };
  const submitContact = async () => {
    if (!field || submittingContact) return;
    setSubmittingContact(true);
    try {
      const result = await request(field, contact);
      setError(undefined);
      if (result === 'verify') {
        setVerification(true);
        setCode('');
      } else if (result === 'saved') contactSaved();
      else setError(contactError[result]);
    } finally {
      setSubmittingContact(false);
    }
  };
  const submitCode = async () => {
    if (submittingContact) return;
    setSubmittingContact(true);
    try {
      const result = await verify(code);
      if (result === 'saved') contactSaved();
      else if (result === 'invalid') setError('otp.invalid');
      else {
        setVerification(false);
        setError(contactError[result]);
      }
    } finally {
      setSubmittingContact(false);
    }
  };

  return (
    <WorkspacePage title={t('ui.account.editProfile')} onBack={navigation.goBack}>
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        <Card style={styles.stack}>
          <View style={styles.avatarRow}>
            <Avatar name={name} uri={avatarUrl} size="lg" />
            <Button label={t('ui.account.changePhoto')} leftIcon="camera-outline" size="sm" fullWidth={false}
              variant="secondary" onPress={() => setPhotosOpen(true)} />
          </View>
          <Input label={t('ui.account.displayName')} value={name} onChangeText={setName} />
          <Button label={t('common.save')} loading={savingProfile}
            disabled={savingProfile || !name.trim() || (name.trim() === user.name && avatarUrl === user.avatarUrl)}
            onPress={async () => {
              if (savingProfile) return;
              setSavingProfile(true);
              try {
                const ok = await save({ name, avatarUrl });
                showToast({ title: t(ok ? 'ui.owner.profileUpdated' : 'ui.action.saveFailed'), tone: ok ? 'success' : 'warning' });
              } finally {
                setSavingProfile(false);
              }
            }} />
        </Card>
        <Card style={styles.stack}>
          {(['phone', 'email'] as const).map((type) => (
            <View key={type} style={styles.contactRow}>
              <View style={styles.contact}>
                <AppText variant="bodyBold">{t(contactLabel[type])}</AppText>
                {user[type] && <AppText variant="caption">{user[type]}</AppText>}
              </View>
              <Button label={t('common.edit')} size="sm" fullWidth={false} variant="secondary" onPress={() => openContact(type)} />
            </View>
          ))}
        </Card>
        {user.accountRole === 'OWNER' && user.salonName && (
          <Card style={styles.stack}>
            <AppText variant="bodyBold">{t('ui.auth.salonNameLabel')}</AppText>
            <AppText variant="caption">{user.salonName}</AppText>
            <Button label={t('ui.account.contactAdmin')} size="sm" variant="secondary" leftIcon="mail-outline"
              onPress={() => { void Linking.openURL('mailto:' + appConfig.supportContact).catch(() => {
                showToast({ title: t('ui.account.contactAdminEmail', { email: appConfig.supportContact }), tone: 'info' });
              }); }} />
          </Card>
        )}
      </ScrollView>
      <BottomSheet visible={photosOpen} onClose={() => setPhotosOpen(false)} title={t('ui.account.changePhoto')}>
        {photosOpen && <BranchPhotoPicker onPick={(uri) => { setAvatarUrl(uri); setPhotosOpen(false); }} />}
      </BottomSheet>
      <BottomSheet visible={!!field} onClose={closeContact} title={verification ? t('otp.title') : field ? t(contactLabel[field]) : undefined}
        footer={<Button label={t(verification ? 'common.confirm' : demo && user.isSuperAdmin ? 'common.save' : 'ui.account.requestCode')}
          loading={submittingContact}
          disabled={submittingContact || (verification ? code.length !== 6 : !contact.trim())} onPress={verification ? submitCode : submitContact} />}>
        {verification ? <>
          {demo && <AppText variant="caption">{t('ui.account.demoCode', { code: DEMO_PROFILE_CODE })}</AppText>}
          <Input label={t('otp.codeLabel')} autoComplete="one-time-code" keyboardType="number-pad" maxLength={6}
            value={code} onChangeText={(text) => { setCode(text.replace(/\D/g, '')); setError(undefined); }} error={error && t(error)} />
          <Button label={t('otp.resend')} variant="ghost" disabled={submittingContact} onPress={submitContact} />
        </> : field && <Input label={t(contactLabel[field])} value={contact} autoCapitalize="none"
          keyboardType={field === 'phone' ? 'phone-pad' : 'email-address'}
          onChangeText={(text) => { setContact(text); setError(undefined); }} error={error && t(error)} />}
      </BottomSheet>
    </WorkspacePage>
  );
}

const styles = StyleSheet.create({
  page: { padding: spacing.lg, gap: spacing.md },
  stack: { gap: spacing.md },
  avatarRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.md },
  contactRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  contact: { flex: 1 },
});
