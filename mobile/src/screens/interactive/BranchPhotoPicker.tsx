import { useMemo } from 'react';
import { StyleSheet } from 'react-native';
import { WebView } from 'react-native-webview';
import { useT } from '../../i18n';
import { useTheme } from '../../theme/ThemeProvider';
import { radius, spacing, useToast } from '../../ui';

const maxPhotoLength = 750_000;

function escapeHtml(value: string) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function BranchPhotoPicker({ onPick }: { onPick: (uri: string) => void }) {
  const t = useT();
  const { colors } = useTheme();
  const { showToast } = useToast();
  const source = useMemo(() => ({ baseUrl: 'about:blank', html: `<!doctype html>
<html lang="en">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src blob: data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<style>
  body { margin: 0; display: grid; gap: ${spacing.sm}px; background: ${colors.surface}; font: 600 15px system-ui; }
  label { position: relative; display: grid; place-items: center; min-height: 46px;
    border: 1px solid ${colors.border}; border-radius: ${radius.md}px;
    color: ${colors.text}; background: ${colors.inputBackground}; text-align: center; }
  label:focus-within { border-color: ${colors.primary}; }
  input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
</style>
<label>${escapeHtml(t('ui.branchEdit.photoLibrary'))}<input type="file" accept="image/*"></label>
<label>${escapeHtml(t('ui.branchEdit.takePhoto'))}<input type="file" accept="image/*" capture="environment"></label>
<script>
  const inputs = Array.from(document.querySelectorAll('input'));
  async function selectPhoto(event) {
    const input = event.target;
    const file = input.files[0];
    if (!file) return;
    inputs.forEach((item) => { item.disabled = true; });
    const url = URL.createObjectURL(file);
    try {
      const photo = new Image();
      photo.src = url;
      await photo.decode();
      const scale = Math.min(1, 1280 / Math.max(photo.naturalWidth, photo.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(photo.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(photo.naturalHeight * scale));
      canvas.getContext('2d').drawImage(photo, 0, 0, canvas.width, canvas.height);
      let jpeg = canvas.toDataURL('image/jpeg', 0.8);
      if (jpeg.length > ${maxPhotoLength}) jpeg = canvas.toDataURL('image/jpeg', 0.55);
      if (jpeg.length > ${maxPhotoLength}) throw new Error();
      window.ReactNativeWebView.postMessage(jpeg);
    } catch {
      window.ReactNativeWebView.postMessage('error');
    } finally {
      URL.revokeObjectURL(url);
      input.value = '';
      inputs.forEach((item) => { item.disabled = false; });
    }
  }
  inputs.forEach((input) => input.addEventListener('change', selectPhoto));
</script>
</html>` }), [colors, t]);

  const showError = () => showToast({ title: t('ui.branchEdit.photoReadError'), tone: 'warning' });

  return (
    <WebView source={source} containerStyle={styles.picker} style={{ backgroundColor: colors.surface }}
      accessibilityLabel={t('ui.branchEdit.choosePhoto')} scrollEnabled={false}
      originWhitelist={['about:blank']} allowFileAccess={false} allowFileAccessFromFileURLs={false}
      mixedContentMode="never" javaScriptCanOpenWindowsAutomatically={false}
      onShouldStartLoadWithRequest={({ url }) => url === 'about:blank'} onError={showError}
      onMessage={({ nativeEvent: { data } }) => {
        if (data.length <= maxPhotoLength && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(data)) onPick(data);
        else showError();
      }} />
  );
}

const styles = StyleSheet.create({ picker: { height: 120, flex: 0 } });
