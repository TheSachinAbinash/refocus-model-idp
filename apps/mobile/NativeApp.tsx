import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  ImageBackground,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFonts } from 'expo-font';
import { Eye, EyeOff, Settings2 } from 'lucide-react-native';
import { SessionProvider, usePatients, useSession } from '@refocus/shared/react';
import GuidedHome from './GuidedHome';
import { focusedScrollOffset } from './layout';
import {
  Brand,
  Button,
  LanguagePicker,
  Message,
  palette,
  s,
  UiText,
  useKeyboardVisible,
  useMobileCopy,
} from './ui';

function Login({
  serverUrl,
  setServerUrl,
}: {
  serverUrl: string;
  setServerUrl: (value: string) => void;
}) {
  const { login, busy, authError, t, language } = useSession();
  const m = useMobileCopy();
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const keyboard = useKeyboardVisible();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [settings, setSettings] = useState(false);
  const [draftUrl, setDraftUrl] = useState(serverUrl);
  const [invalid, setInvalid] = useState(false);
  const scroll = useRef<ScrollView>(null);
  const viewport = useRef<View>(null);
  const usernameInput = useRef<TextInput>(null);
  const passwordInput = useRef<TextInput>(null);
  const serverInput = useRef<TextInput>(null);
  const focused = useRef<TextInput | null>(null);
  const offset = useRef(0);
  const keyboardTop = useRef<number | null>(null);
  const frame = useRef<number | null>(null);
  const revealFocused = useCallback(() => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      const input = focused.current;
      if (!input || keyboardTop.current === null) return;
      viewport.current?.measureInWindow((_x, y, _width, height) => {
        input.measureInWindow((_ix, inputY, _iw, inputHeight) => {
          if (focused.current !== input || keyboardTop.current === null) return;
          const next = focusedScrollOffset(
            offset.current,
            inputY,
            inputHeight,
            y,
            height,
            keyboardTop.current,
          );
          if (Math.abs(next - offset.current) > 1)
            scroll.current?.scrollTo({ y: next, animated: false });
        });
      });
    });
  }, []);
  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', (event) => {
      keyboardTop.current = event.endCoordinates.screenY;
      revealFocused();
    });
    const changed = Keyboard.addListener('keyboardDidChangeFrame', (event) => {
      keyboardTop.current = event.endCoordinates.screenY;
      revealFocused();
    });
    const hidden = Keyboard.addListener('keyboardDidHide', () => {
      keyboardTop.current = null;
    });
    return () => {
      shown.remove();
      changed.remove();
      hidden.remove();
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    };
  }, [revealFocused]);
  function focus(input: TextInput | null) {
    focused.current = input;
    revealFocused();
  }
  async function submit() {
    if (busy || !username.trim() || !password || settings) return;
    Keyboard.dismiss();
    await login(username.trim(), password);
    setPassword('');
  }
  function updateServer() {
    try {
      const parsed = new URL(draftUrl.trim());
      if (
        !['http:', 'https:'].includes(parsed.protocol) ||
        parsed.username ||
        parsed.password ||
        parsed.search ||
        parsed.hash
      )
        throw new Error();
      setServerUrl(draftUrl.trim());
      setSettings(false);
      setInvalid(false);
    } catch {
      setInvalid(true);
    }
  }
  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: palette.cream }}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <StatusBar barStyle="light-content" />
      <View ref={viewport} collapsable={false} style={{ flex: 1 }}>
        <ScrollView
          ref={scroll}
          onLayout={revealFocused}
          onContentSizeChange={revealFocused}
          onScroll={(event) => {
            offset.current = event.nativeEvent.contentOffset.y;
          }}
          scrollEventThrottle={16}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ flexGrow: 1, paddingBottom: keyboard ? 32 : 0 }}
        >
          <ImageBackground
            source={require('./assets/mobile-lakeside-v1.webp')}
            style={{
              height: keyboard
                ? 120 + insets.top
                : Math.min(340, window.height * 0.34) + insets.top,
            }}
            imageStyle={{ resizeMode: 'cover' }}
          >
            <View
              style={{
                flex: 1,
                backgroundColor: '#1e34262b',
                paddingTop: insets.top + 20,
                paddingHorizontal: 24,
              }}
            >
              <Brand reversed />
            </View>
          </ImageBackground>
          <View
            style={{
              marginTop: -30,
              borderTopLeftRadius: 32,
              borderTopRightRadius: 32,
              backgroundColor: palette.cream,
              padding: 26,
              paddingBottom: insets.bottom + 28,
              flex: 1,
              gap: 18,
            }}
          >
            <View style={s.between}>
              <UiText strong style={[s.heading, { flex: 1 }]}>
                {m('welcome')}
              </UiText>
            </View>
            <UiText style={s.muted}>
              {m('loginIntro')} {m('loginHelp')}
            </UiText>
            <View style={{ gap: 8 }}>
              <UiText strong style={s.muted}>
                {t('username')}
              </UiText>
              <TextInput
                ref={usernameInput}
                onFocus={() => focus(usernameInput.current)}
                onBlur={() => {
                  focused.current = null;
                }}
                accessibilityLabel={t('username')}
                autoComplete="username"
                importantForAutofill="yes"
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                value={username}
                editable={!busy}
                onChangeText={setUsername}
                style={[s.input, { fontFamily: language === 'ta' ? 'Tamil' : 'Nunito' }]}
              />
            </View>
            <View style={{ gap: 8 }}>
              <UiText strong style={s.muted}>
                {t('password')}
              </UiText>
              <View style={{ justifyContent: 'center' }}>
                <TextInput
                  ref={passwordInput}
                  onFocus={() => focus(passwordInput.current)}
                  onBlur={() => {
                    focused.current = null;
                  }}
                  accessibilityLabel={t('password')}
                  autoComplete="current-password"
                  importantForAutofill="yes"
                  autoCapitalize="none"
                  autoCorrect={false}
                  secureTextEntry={!visible}
                  value={password}
                  editable={!busy}
                  onChangeText={setPassword}
                  onSubmitEditing={() => void submit()}
                  style={[
                    s.input,
                    { paddingRight: 56, fontFamily: language === 'ta' ? 'Tamil' : 'Nunito' },
                  ]}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={m(visible ? 'hidePassword' : 'showPassword')}
                  onPress={() => setVisible(!visible)}
                  style={{
                    position: 'absolute',
                    right: 4,
                    width: 48,
                    height: 48,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {visible ? (
                    <EyeOff size={20} color={palette.forest} />
                  ) : (
                    <Eye size={20} color={palette.forest} />
                  )}
                </Pressable>
              </View>
            </View>
            {authError && <Message>{t(authError)}</Message>}
            <Button
              label={t(busy ? 'loading' : 'signIn')}
              disabled={busy || !username.trim() || !password || settings}
              onPress={() => void submit()}
            />
            <UiText style={[s.small, { textAlign: 'center' }]}>{m('access')}</UiText>
            <View style={{ alignItems: 'center' }}>
              <LanguagePicker />
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: settings }}
              disabled={busy}
              onPress={() => setSettings(!settings)}
              style={[s.row, { minHeight: 44, justifyContent: 'center' }]}
            >
              <Settings2 size={16} color={palette.muted} />
              <UiText style={s.small}>{m('connectionSettings')}</UiText>
            </Pressable>
            {settings && (
              <View style={{ gap: 12 }}>
                <UiText style={s.small}>{t('serverAddress')}</UiText>
                <TextInput
                  ref={serverInput}
                  onFocus={() => focus(serverInput.current)}
                  onBlur={() => {
                    focused.current = null;
                  }}
                  accessibilityLabel={t('serverAddress')}
                  keyboardType="url"
                  autoCapitalize="none"
                  autoCorrect={false}
                  value={draftUrl}
                  onChangeText={setDraftUrl}
                  returnKeyType="done"
                  onSubmitEditing={() => {
                    Keyboard.dismiss();
                    updateServer();
                  }}
                  style={s.input}
                />
                {invalid && <Message>{t('invalidServer')}</Message>}
                <Button secondary label={t('refresh')} onPress={updateServer} />
              </View>
            )}
            <UiText style={[s.small, { textAlign: 'center' }]}>{t('sessionNote')}</UiText>
          </View>
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
  );
}
function Authenticated() {
  const { t, logout } = useSession();
  const patients = usePatients();
  if (patients.loading)
    return (
      <View style={[s.page, s.flex]}>
        <ActivityIndicator color={palette.forest} accessibilityLabel={t('loading')} />
      </View>
    );
  if (patients.error)
    return (
      <View style={s.page}>
        <Message>{t(patients.error)}</Message>
        <Button label={t('retry')} onPress={patients.retry} />
      </View>
    );
  if (!patients.patients[0])
    return (
      <View style={s.page}>
        <UiText>{t('noPatients')}</UiText>
        <Button label={t('signOut')} onPress={() => void logout()} />
      </View>
    );
  return <GuidedHome key={patients.patients[0].id} patientId={patients.patients[0].id} />;
}
function Content(props: { serverUrl: string; setServerUrl: (value: string) => void }) {
  const { user } = useSession();
  return user ? (
    <>
      <StatusBar barStyle="dark-content" />
      <Authenticated key={user.id} />
    </>
  ) : (
    <Login {...props} />
  );
}
export default function NativeApp() {
  const [serverUrl, setServerUrl] = useState(
    process.env.EXPO_PUBLIC_API_BASE_URL || 'http://10.0.2.2:8000',
  );
  const [fonts, fontError] = useFonts({
    Nunito: require('./assets/fonts/nunito-400.ttf'),
    NunitoBold: require('./assets/fonts/nunito-700.ttf'),
    Tamil: require('./assets/fonts/noto-sans-tamil-400.ttf'),
    TamilBold: require('./assets/fonts/noto-sans-tamil-600.ttf'),
    Manrope: require('./assets/fonts/manrope-500.ttf'),
    ManropeBold: require('./assets/fonts/manrope-700.ttf'),
  });
  return (
    <SafeAreaProvider>
      {!fonts && !fontError ? (
        <View
          style={{
            flex: 1,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: palette.cream,
          }}
        >
          <ActivityIndicator color={palette.forest} />
        </View>
      ) : (
        <SessionProvider key={serverUrl} baseUrl={serverUrl} patientOnly>
          <Content serverUrl={serverUrl} setServerUrl={setServerUrl} />
        </SessionProvider>
      )}
    </SafeAreaProvider>
  );
}
