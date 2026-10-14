import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import {
  designTokens as colors,
  effectiveConnection,
  formatTime,
  type CheckRecord,
  type ModalityResult,
  type TranslationKey,
} from '@refocus/shared';
import { SessionProvider, usePatientData, usePatients, useSession } from '@refocus/shared/react';

function Action({
  label,
  onPress,
  disabled = false,
  secondary = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  secondary?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.action,
        secondary && styles.secondary,
        (disabled || pressed) && styles.dim,
      ]}
    >
      <Text style={[styles.actionText, secondary && styles.secondaryText]}>{label}</Text>
    </Pressable>
  );
}
function LanguagePicker() {
  const { language, setLanguage } = useSession();
  return (
    <View style={styles.languages}>
      {(['en', 'ta'] as const).map((code) => (
        <Pressable
          key={code}
          accessibilityRole="button"
          accessibilityState={{ selected: code === language }}
          onPress={() => setLanguage(code)}
          style={[styles.language, code === language && styles.selectedLanguage]}
        >
          <Text style={styles.languageText}>{code === 'en' ? 'EN' : 'தமிழ்'}</Text>
        </Pressable>
      ))}
    </View>
  );
}
function Message({ message }: { message: string }) {
  return (
    <Text accessibilityRole="alert" style={styles.message}>
      {message}
    </Text>
  );
}
function Login({
  serverUrl,
  setServerUrl,
}: {
  serverUrl: string;
  setServerUrl: (url: string) => void;
}) {
  const { t, login, busy, authError } = useSession();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [draftUrl, setDraftUrl] = useState(serverUrl);
  const [urlError, setUrlError] = useState(false);
  const [editingServer, setEditingServer] = useState(false);
  const submit = async () => {
    await login(username.trim(), password);
    setPassword('');
  };
  const updateServer = () => {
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
      setUrlError(false);
      setEditingServer(false);
      setServerUrl(draftUrl.trim());
    } catch {
      setUrlError(true);
    }
  };
  return (
    <KeyboardAvoidingView style={styles.flex} behavior="height">
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.page}>
        <View style={styles.header}>
          <Text style={styles.brand}>ReFocus.</Text>
          <LanguagePicker />
        </View>
        <Text style={styles.eyebrow}>{t('research')}</Text>
        <Text style={styles.title}>{t('welcome')}</Text>
        <Text style={styles.description}>{t('mobileIntro')}</Text>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>{t('signIn')}</Text>
          <Text style={styles.description}>{t('loginHelp')}</Text>
          <Text style={styles.label}>{t('username')}</Text>
          <TextInput
            accessibilityLabel={t('username')}
            style={styles.input}
            value={username}
            onChangeText={setUsername}
            editable={!busy}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            autoComplete="username"
          />
          <Text style={styles.label}>{t('password')}</Text>
          <TextInput
            accessibilityLabel={t('password')}
            style={styles.input}
            value={password}
            onChangeText={setPassword}
            editable={!busy}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="current-password"
            onSubmitEditing={() => void submit()}
          />
          {authError && <Message message={t(authError)} />}
          <Action
            label={t(busy ? 'loading' : 'signIn')}
            disabled={busy || !username.trim() || !password || editingServer}
            onPress={() => void submit()}
          />
          <Text style={styles.small}>{t('sessionNote')}</Text>
        </View>
        <View style={styles.card}>
          <Text style={styles.label}>{t('serverAddress')}</Text>
          {editingServer ? (
            <>
              <TextInput
                accessibilityLabel={t('serverAddress')}
                style={styles.input}
                value={draftUrl}
                onChangeText={setDraftUrl}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
              />
              {urlError && <Message message={t('invalidServer')} />}
              <Action label={t('refresh')} onPress={updateServer} secondary />
            </>
          ) : (
            <>
              <Text selectable style={styles.small}>
                {serverUrl}
              </Text>
              <Action
                label={t('serverAddress')}
                disabled={busy}
                onPress={() => setEditingServer(true)}
                secondary
              />
            </>
          )}
        </View>
        <Text style={styles.small}>{t('explanation')}</Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
function Modality({ label, result }: { label: TranslationKey; result: ModalityResult }) {
  const { t } = useSession();
  return (
    <View style={styles.modality}>
      <Text style={styles.label}>{t(label)}</Text>
      <Text
        style={[styles.observation, result.observation === 'unable_to_assess' && styles.errorText]}
      >
        {t(result.observation)}
      </Text>
      <Text style={styles.small}>
        {t('modelScore')}: {result.score === null ? '—' : result.score.toFixed(2)}
      </Text>
      {result.error_code && (
        <Text style={styles.small}>
          {t('errorReason')}: {result.error_code}
        </Text>
      )}
    </View>
  );
}
function RecordDetails({ record }: { record: CheckRecord }) {
  const { t, language } = useSession();
  return (
    <View style={styles.recordDetails}>
      <Text style={styles.label}>{t('checkId')}</Text>
      <Text selectable style={styles.small}>
        {record.check.check_id}
      </Text>
      <Text style={styles.label}>{t('captured')}</Text>
      <Text style={styles.small}>
        {record.check.clock_status === 'unsynced'
          ? t('unsynced')
          : formatTime(record.check.captured_at_utc, language)}
      </Text>
      <Text style={styles.label}>{t('firmware')}</Text>
      <Text selectable style={styles.small}>
        {record.check.firmware_version}
      </Text>
      <Text style={styles.label}>{t('latency')}</Text>
      <Text style={styles.small}>{record.check.total_latency_ms} ms</Text>
      {(['vision', 'audio'] as const).map((branch) => (
        <View key={branch}>
          <Text style={styles.label}>{t(branch === 'vision' ? 'person' : 'speech')}</Text>
          <Text style={styles.small}>
            {t('captureStatus')}: {t(record.check[branch].capture_status)}
          </Text>
          <Text selectable style={styles.small}>
            {t('model')}: {record.check[branch].model_version ?? '—'}
          </Text>
          <Text selectable style={styles.small}>
            {t('preprocessing')}: {record.check[branch].preprocessing_version ?? '—'}
          </Text>
          <Text style={styles.small}>
            {t('quality')}: {record.check[branch].quality_flags.join(', ') || t('none')}
          </Text>
        </View>
      ))}
    </View>
  );
}
function PatientScreen({ patientId }: { patientId: string }) {
  const { t, language, user, logout } = useSession();
  const data = usePatientData(patientId);
  const [expanded, setExpanded] = useState<number | null>(null);
  const latest = data.records[0];
  return (
    <ScrollView contentContainerStyle={styles.page}>
      <View style={styles.header}>
        <Text style={styles.brand}>ReFocus.</Text>
        <LanguagePicker />
      </View>
      <View style={styles.header}>
        <Text style={styles.eyebrow}>{user!.name}</Text>
        <Pressable accessibilityRole="button" onPress={() => void logout()}>
          <Text style={styles.link}>{t('signOut')}</Text>
        </Pressable>
      </View>
      <Text style={styles.title}>{t('patientWorkspace')}</Text>
      <Text style={styles.description}>{t('patientIntro')}</Text>
      <Action
        label={t(data.refreshing ? 'refreshing' : 'refresh')}
        disabled={data.refreshing}
        onPress={() => void data.refresh()}
        secondary
      />
      <Text style={styles.small}>
        {t('lastUpdated')}: {formatTime(data.updatedAt, language)}
      </Text>
      {data.error && (
        <Message message={`${data.updatedAt ? t('staleData') + ' ' : ''}${t(data.error)}`} />
      )}
      {data.loading ? (
        <ActivityIndicator color={colors.accent} accessibilityLabel={t('loading')} />
      ) : (
        <>
          <View style={styles.card}>
            <Text style={styles.cardTitle}>{t('latestCheck')}</Text>
            {latest ? (
              <>
                {latest.data_source === 'fixture' && <Message message={t('fixtureNotice')} />}
                <Modality label="person" result={latest.check.vision} />
                <Modality label="speech" result={latest.check.audio} />
                <Text style={styles.small}>
                  {t('received')}: {formatTime(latest.received_at, language)}
                </Text>
                <Text style={styles.small}>{t('scoreHelp')}</Text>
              </>
            ) : (
              <>
                <Text style={styles.observation}>{t('noChecks')}</Text>
                <Text style={styles.small}>{t('noChecksHelp')}</Text>
              </>
            )}
          </View>
          <View style={styles.card}>
            <Text style={styles.cardTitle}>{t('deviceStatus')}</Text>
            {data.devices.length ? (
              data.devices.map((device) => (
                <View key={device.device_id} style={styles.device}>
                  <Text style={styles.label}>
                    {device.device_id} · {t(device.data_source)}
                  </Text>
                  <Text style={styles.observation}>{t(effectiveConnection(device))}</Text>
                  <Text style={styles.small}>
                    {t('lastSeen')}: {formatTime(device.last_seen_at, language)}
                  </Text>
                  {device.heartbeat && (
                    <>
                      <Text style={styles.small}>
                        {t('camera')}: {t(device.heartbeat.sensors.vision)}
                      </Text>
                      <Text style={styles.small}>
                        {t('microphone')}: {t(device.heartbeat.sensors.audio)}
                      </Text>
                    </>
                  )}
                </View>
              ))
            ) : (
              <Text style={styles.description}>{t('noDevices')}</Text>
            )}
            <Text style={styles.small}>{t('readOnly')}</Text>
          </View>
          <Text style={styles.cardTitle}>{t('history')}</Text>
          {data.records.length === 0 && <Text style={styles.description}>{t('noChecks')}</Text>}
          {data.records.map((record) => (
            <View key={record.record_id} style={styles.card}>
              <View style={styles.header}>
                <Text style={styles.small}>
                  #{record.record_id} · {t(record.data_source)}
                </Text>
                <Text style={styles.small}>{record.check.device_id}</Text>
              </View>
              <Text style={styles.label}>{formatTime(record.received_at, language)}</Text>
              <Modality label="person" result={record.check.vision} />
              <Modality label="speech" result={record.check.audio} />
              <Action
                label={t(expanded === record.record_id ? 'close' : 'viewDetails')}
                secondary
                onPress={() => setExpanded(expanded === record.record_id ? null : record.record_id)}
              />
              {expanded === record.record_id && <RecordDetails record={record} />}
            </View>
          ))}
          {data.nextBeforeId !== null && (
            <Action
              label={t(data.loadingMore ? 'loading' : 'older')}
              disabled={data.loadingMore}
              secondary
              onPress={() => void data.loadMore()}
            />
          )}
          <Text style={styles.small}>{t('explanation')}</Text>
        </>
      )}
    </ScrollView>
  );
}
function Authenticated() {
  const { t, logout } = useSession();
  const { patients, loading, error, retry } = usePatients();
  if (loading)
    return (
      <View style={styles.page}>
        <ActivityIndicator color={colors.accent} accessibilityLabel={t('loading')} />
      </View>
    );
  if (error)
    return (
      <View style={styles.page}>
        <Message message={t(error)} />
        <Action label={t('retry')} onPress={retry} />
      </View>
    );
  if (!patients[0])
    return (
      <View style={styles.page}>
        <Text style={styles.description}>{t('noPatients')}</Text>
        <Action label={t('signOut')} onPress={() => void logout()} />
      </View>
    );
  return <PatientScreen key={patients[0].id} patientId={patients[0].id} />;
}
function Content(props: { serverUrl: string; setServerUrl: (url: string) => void }) {
  const { user } = useSession();
  return user ? <Authenticated key={user.id} /> : <Login {...props} />;
}
export default function App() {
  const [serverUrl, setServerUrl] = useState(
    process.env.EXPO_PUBLIC_API_BASE_URL || 'http://10.0.2.2:8000',
  );
  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.safe}>
        <StatusBar barStyle="dark-content" />
        <SessionProvider key={serverUrl} baseUrl={serverUrl} patientOnly>
          <Content serverUrl={serverUrl} setServerUrl={setServerUrl} />
        </SessionProvider>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  page: { padding: 22, paddingBottom: 45, gap: 15 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  brand: { fontSize: 26, fontWeight: '700', color: colors.ink, letterSpacing: -1 },
  title: { fontSize: 32, lineHeight: 42, color: colors.ink, fontWeight: '600' },
  eyebrow: { color: colors.muted, fontSize: 11, letterSpacing: 0.5, flexShrink: 1 },
  description: { fontSize: 14, lineHeight: 22, color: colors.muted },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    padding: 20,
    gap: 12,
  },
  cardTitle: { fontSize: 18, fontWeight: '600', color: colors.ink },
  label: { fontSize: 12, fontWeight: '600', color: colors.ink },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    padding: 13,
    borderRadius: 8,
    fontSize: 15,
    color: colors.ink,
  },
  action: {
    backgroundColor: colors.accent,
    minHeight: 46,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 12,
  },
  actionText: { color: '#ffffff', fontWeight: '600', fontSize: 13 },
  secondary: { backgroundColor: '#eaf0e5' },
  secondaryText: { color: colors.accent },
  dim: { opacity: 0.55 },
  link: { color: colors.accent, fontSize: 12, padding: 8 },
  languages: { flexDirection: 'row', borderRadius: 8, backgroundColor: '#e8eee1', padding: 3 },
  language: { padding: 8, borderRadius: 6 },
  selectedLanguage: { backgroundColor: '#ffffff' },
  languageText: { color: colors.accent, fontSize: 11 },
  message: {
    padding: 12,
    borderRadius: 8,
    backgroundColor: '#faf0df',
    color: colors.fixture,
    lineHeight: 21,
    fontSize: 12,
  },
  small: { fontSize: 11, lineHeight: 19, color: colors.muted },
  modality: { gap: 6, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border },
  observation: { color: colors.accent, fontSize: 19, fontWeight: '500' },
  errorText: { color: '#a6634c' },
  device: { gap: 7, paddingVertical: 10 },
  recordDetails: { borderTopWidth: 1, borderColor: colors.border, paddingTop: 14, gap: 9 },
});
