import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, Switch, TextInput, View } from 'react-native';
import {
  ArrowLeft,
  CalendarDays,
  ChevronRight,
  FileText,
  Heart,
  Phone,
  Radio,
  Settings2,
  ShieldCheck,
  UserRound,
  Users,
} from 'lucide-react-native';
import {
  ApiError,
  formatTime,
  type DeviceLogs,
  type DeviceStatus,
  type ProfileData,
} from '@refocus/shared';
import { errorKey, useSession } from '@refocus/shared/react';
import { newRequestId } from '@refocus/shared/workflows';
import { useNativeResource } from './data';
import { PatientAppointments } from './PatientAppointments';
import { Button, LanguagePicker, Message, palette, s, UiText, useMobileCopy } from './ui';

export type Appearance = { reduce_motion: boolean; reduce_transparency: boolean };
function Row({ label, icon, press }: { label: string; icon: React.ReactNode; press: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={press}
      style={[s.between, { minHeight: 62, paddingVertical: 8 }]}
    >
      <View style={[s.row, { flex: 1 }]}>
        {icon}
        <UiText style={{ flex: 1 }}>{label}</UiText>
      </View>
      <ChevronRight color={palette.muted} size={18} />
    </Pressable>
  );
}
function Logs({
  patientId,
  device,
  cache,
  onLoaded,
}: {
  patientId: string;
  device: DeviceStatus;
  cache?: DeviceLogs;
  onLoaded: (device: string, value: DeviceLogs) => void;
}) {
  const { api, t, language, expire } = useSession();
  const m = useMobileCopy();
  const data = useNativeResource(
    () => api.deviceLogs(patientId, device.device_id),
    `${patientId}:${device.device_id}:logs`,
  );
  const [query, setQuery] = useState('');
  const [level, setLevel] = useState('all');
  const [paging, setPaging] = useState(false);
  const [error, setError] = useState<ReturnType<typeof errorKey> | null>(null);
  useEffect(() => {
    if (data.value) onLoaded(device.device_id, data.value);
  }, [data.value, device.device_id, onLoaded]);
  const stored = data.error === 'accessError' ? null : (data.value ?? cache);
  async function older() {
    if (!stored?.next_before_id || paging) return;
    setPaging(true);
    try {
      const page = await api.deviceLogs(patientId, device.device_id, stored.next_before_id);
      data.setValue({
        ...page,
        items: [
          ...new Map([...stored.items, ...page.items].map((item) => [item.id, item])).values(),
        ],
      });
    } catch (failure) {
      if (errorKey(failure) === 'expired') expire();
      else setError(errorKey(failure));
    } finally {
      setPaging(false);
    }
  }
  return (
    <View style={s.card}>
      <UiText strong style={s.title}>
        {m('cachedLogs')}
      </UiText>
      <UiText selectable style={s.small}>
        {device.device_id}
      </UiText>
      {device.data_source === 'fixture' && <Message>{m('fixtureLogs')}</Message>}
      <UiText style={s.muted}>
        {m('lastSync')}: {formatTime(stored?.last_synced_at ?? null, language)}
      </UiText>
      <UiText style={s.small}>{m('logRetention')}</UiText>
      {(data.error || error) && (
        <Message>{`${stored ? t('staleData') + ' ' : ''}${t(data.error ?? error!)}`}</Message>
      )}
      {data.loading && (
        <ActivityIndicator color={palette.forest} accessibilityLabel={t('loading')} />
      )}
      <Button
        secondary
        label={t('refresh')}
        disabled={data.loading}
        onPress={() => void data.refresh()}
      />
      {stored && !stored.items.length && <UiText style={s.muted}>{m('noLogs')}</UiText>}
      {stored && stored.items.length > 0 && (
        <>
          <TextInput
            accessibilityLabel={m('logSearch')}
            placeholder={m('logSearch')}
            placeholderTextColor={palette.muted}
            value={query}
            onChangeText={setQuery}
            style={s.input}
          />
          <View style={[s.row, { flexWrap: 'wrap' }]}>
            {['all', 'debug', 'info', 'warning', 'error'].map((value) => (
              <Pressable
                key={value}
                accessibilityRole="tab"
                accessibilityState={{ selected: level === value }}
                onPress={() => setLevel(value)}
                style={{
                  padding: 9,
                  borderRadius: 12,
                  backgroundColor: value === level ? palette.soft : 'transparent',
                }}
              >
                <UiText style={s.small}>{value === 'all' ? m('allLevels') : value}</UiText>
              </Pressable>
            ))}
          </View>
          {stored.items
            .filter(
              (item) =>
                (level === 'all' || item.level === level) &&
                item.message.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
            )
            .map((item) => (
              <View key={item.id} style={s.divider}>
                <UiText
                  strong
                  style={{
                    color:
                      item.level === 'error'
                        ? palette.red
                        : item.level === 'warning'
                          ? palette.amber
                          : palette.forest,
                  }}
                >
                  {item.level} · {item.uptime_ms} ms
                </UiText>
                <UiText
                  selectable
                  style={{ fontFamily: 'monospace', fontSize: 12, lineHeight: 20 }}
                >
                  {item.message}
                </UiText>
                <UiText selectable style={s.small}>
                  {item.boot_id} · {item.firmware_version} ·{' '}
                  {formatTime(item.received_at, language)}
                </UiText>
              </View>
            ))}
          {stored.next_before_id !== null && (
            <Button
              secondary
              label={m('olderLogs')}
              disabled={paging}
              onPress={() => void older()}
            />
          )}
        </>
      )}
    </View>
  );
}
export function PatientProfile({
  patientId,
  devices,
  appearance,
  setAppearance,
  onBack,
  backAction,
}: {
  patientId: string;
  devices: DeviceStatus[];
  appearance: Appearance;
  setAppearance: (value: Appearance) => void;
  onBack: () => void;
  backAction?: { current: () => boolean };
}) {
  const { api, t, language, user, setLanguage, refreshIdentity, logout, expire } = useSession();
  const m = useMobileCopy();
  const profile = useNativeResource(() => api.profile(), `${patientId}:profile`);
  const details = useNativeResource(() => api.details(patientId), `${patientId}:details`);
  const team = useNativeResource(() => api.careTeam(patientId), `${patientId}:team`);
  const treatment = useNativeResource(() => api.treatment(patientId), `${patientId}:treatment`);
  const [section, setSection] = useState<
    | 'main'
    | 'personal'
    | 'careTeam'
    | 'appointments'
    | 'contacts'
    | 'appearance'
    | 'privacy'
    | 'device'
    | 'logs'
  >('main');
  useEffect(() => {
    if (!backAction) return;
    backAction.current = () => {
      if (section === 'main') return false;
      setSection(section === 'appointments' ? 'careTeam' : 'main');
      return true;
    };
    return () => {
      backAction.current = () => false;
    };
  }, [backAction, section]);
  const [draft, setDraft] = useState<ProfileData | null>(null);
  const [baseVersion, setBaseVersion] = useState(0);
  const [reason, setReason] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<ReturnType<typeof errorKey> | null>(null);
  const [latestReview, setLatestReview] = useState<{ data: ProfileData; version: number } | null>(
    null,
  );
  const [contactError, setContactError] = useState(false);
  const pending = useRef<{
    request_id: string;
    expected_version: number;
    data: ProfileData;
    change_reason: string;
  } | null>(null);
  const [locked, setLocked] = useState(false);
  const [selectedDevice, setSelectedDevice] = useState('');
  const [cache, setCache] = useState<Record<string, DeviceLogs>>({});
  const cacheLogs = useCallback(
    (device: string, value: DeviceLogs) =>
      setCache((old) => (old[device] === value ? old : { ...old, [device]: value })),
    [],
  );
  const device = devices.find((item) => item.device_id === selectedDevice) ?? devices[0];
  useEffect(() => {
    if (profile.value && !draft) {
      setBaseVersion(profile.value.version);
      setAppearance({
        reduce_motion: profile.value.data.reduce_motion,
        reduce_transparency: profile.value.data.reduce_transparency,
      });
    }
  }, [profile.value]);
  function edit() {
    if (!draft && profile.value) {
      setDraft({ ...profile.value.data, ...appearance });
      setBaseVersion(profile.value.version);
      setSaved(false);
      setSaveError(null);
    }
  }
  async function save() {
    if (!draft || busy) return;
    setBusy(true);
    setSaveError(null);
    const body = pending.current ?? {
      request_id: newRequestId(),
      expected_version: baseVersion,
      data: { ...draft, ...appearance },
      change_reason: 'Patient updated personal preferences',
    };
    pending.current = body;
    setLocked(true);
    try {
      const result = await api.saveProfile(body);
      profile.setValue(result);
      setDraft(null);
      setBaseVersion(result.version);
      pending.current = null;
      setLocked(false);
      setReason(false);
      setSaved(true);
      setLatestReview(null);
      setAppearance({
        reduce_motion: result.data.reduce_motion,
        reduce_transparency: result.data.reduce_transparency,
      });
      setLanguage(result.data.language);
      void refreshIdentity().catch(() => {});
    } catch (failure) {
      if (errorKey(failure) === 'expired') expire();
      else {
        setSaveError(errorKey(failure));
        if (failure instanceof ApiError && failure.status === 409) setLatestReview(null);
        if (failure instanceof ApiError && failure.kind === 'http' && failure.status < 500) {
          pending.current = null;
          setLocked(false);
        }
      }
    } finally {
      setBusy(false);
    }
  }
  const initials = user!.name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => Array.from(word)[0])
    .join('');
  return (
    <View style={{ gap: 20 }}>
      <View style={s.row}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={m('back')}
          onPress={() =>
            section === 'main'
              ? onBack()
              : setSection(section === 'appointments' ? 'careTeam' : 'main')
          }
          style={{ padding: 10 }}
        >
          <ArrowLeft color={palette.forest} size={23} />
        </Pressable>
        <UiText strong style={[s.heading, { flex: 1 }]}>
          {m(section === 'main' ? 'profile' : section)}
        </UiText>
      </View>
      {section === 'main' && (
        <>
          <View style={[s.card, { alignItems: 'center', paddingVertical: 27 }]}>
            <View style={[s.avatar, { width: 76, height: 76, borderRadius: 38 }]}>
              <UiText strong style={{ fontSize: 27, lineHeight: 38 }}>
                {initials}
              </UiText>
            </View>
            <UiText strong style={s.title}>
              {user!.name}
            </UiText>
            <UiText style={s.muted}>{user!.username}</UiText>
            <UiText style={s.small}>{t('patient')}</UiText>
          </View>
          <View style={s.card}>
            <Row
              label={m('personal')}
              icon={<UserRound size={20} color={palette.forest} />}
              press={() => {
                edit();
                setSection('personal');
              }}
            />
            <Row
              label={m('careTeam')}
              icon={<Users size={20} color={palette.forest} />}
              press={() => setSection('careTeam')}
            />
            <Row
              label={m('contacts')}
              icon={<Heart size={20} color={palette.forest} />}
              press={() => setSection('contacts')}
            />
          </View>
          <View style={s.card}>
            <Row
              label={m('appearance')}
              icon={<Settings2 size={20} color={palette.forest} />}
              press={() => {
                edit();
                setSection('appearance');
              }}
            />
            <Row
              label={m('privacy')}
              icon={<ShieldCheck size={20} color={palette.forest} />}
              press={() => setSection('privacy')}
            />
            <Row
              label={m('device')}
              icon={<Radio size={20} color={palette.forest} />}
              press={() => setSection('device')}
            />
          </View>
          <UiText strong style={s.muted}>
            {m('troubleshooting')}
          </UiText>
          <View style={s.card}>
            <Row
              label={m('logs')}
              icon={<FileText size={20} color={palette.forest} />}
              press={() => setSection('logs')}
            />
          </View>
          <Button secondary label={t('signOut')} onPress={() => void logout()} />
        </>
      )}
      {(section === 'personal' || section === 'appearance') && (
        <View style={s.card}>
          {profile.error && (
            <>
              <Message>{t(profile.error)}</Message>
              <Button secondary label={t('retry')} onPress={() => void profile.refresh()} />
            </>
          )}
          {profile.loading && (
            <ActivityIndicator color={palette.forest} accessibilityLabel={t('loading')} />
          )}
          {draft && (
            <>
              {section === 'personal' ? (
                <>
                  <UiText style={s.muted}>{m('name')}</UiText>
                  <UiText strong>{user!.name}</UiText>
                  <UiText style={s.muted}>{m('phone')}</UiText>
                  <TextInput
                    accessibilityLabel={m('phone')}
                    keyboardType="phone-pad"
                    value={draft.phone}
                    editable={!locked && !reason}
                    onChangeText={(phone) => {
                      setDraft({ ...draft, phone });
                      setSaved(false);
                    }}
                    style={s.input}
                  />
                  <UiText style={s.muted}>{m('timezone')}</UiText>
                  <TextInput
                    accessibilityLabel={m('timezone')}
                    autoCapitalize="none"
                    autoCorrect={false}
                    value={draft.timezone}
                    editable={!locked && !reason}
                    onChangeText={(timezone) => setDraft({ ...draft, timezone })}
                    style={s.input}
                  />
                </>
              ) : (
                <>
                  <View style={s.between}>
                    <UiText style={{ flex: 1 }}>{m('reduceMotion')}</UiText>
                    <Switch
                      accessibilityLabel={m('reduceMotion')}
                      disabled={locked || reason}
                      value={appearance.reduce_motion}
                      onValueChange={(value) =>
                        setAppearance({ ...appearance, reduce_motion: value })
                      }
                      trackColor={{ true: palette.sage }}
                    />
                  </View>
                  <UiText style={s.muted}>{m('opaqueDock')}</UiText>
                  <UiText>{m('language')}</UiText>
                  <View style={s.row}>
                    {(['en', 'ta'] as const).map((value) => (
                      <Pressable
                        key={value}
                        disabled={locked || reason}
                        accessibilityRole="tab"
                        accessibilityState={{ selected: draft.language === value }}
                        onPress={() => setDraft({ ...draft, language: value })}
                        style={{
                          flex: 1,
                          borderRadius: 18,
                          backgroundColor: draft.language === value ? palette.soft : 'transparent',
                          padding: 12,
                          alignItems: 'center',
                        }}
                      >
                        <UiText>{value === 'en' ? 'English' : 'தமிழ்'}</UiText>
                      </Pressable>
                    ))}
                  </View>
                </>
              )}
              {reason && (
                <View style={s.divider}>
                  <UiText>
                    {m('phone')}: {draft.phone || '—'}
                  </UiText>
                  <UiText>
                    {m('timezone')}: {draft.timezone}
                  </UiText>
                  <UiText>
                    {m('language')}: {draft.language === 'ta' ? 'தமிழ்' : 'English'}
                  </UiText>
                  <UiText>
                    {m('reduceMotion')}: {appearance.reduce_motion ? '✓' : '—'}
                  </UiText>
                  <UiText style={s.muted}>{m('opaqueDock')}</UiText>
                </View>
              )}
              {locked && !busy && <Message>{t('pendingSubmission')}</Message>}
              {saveError && <Message>{t(saveError)}</Message>}
              <Button
                label={
                  busy
                    ? t('loading')
                    : locked
                      ? t('retrySubmission')
                      : reason
                        ? m('save')
                        : m('reviewPreferences')
                }
                disabled={busy || saveError === 'conflictError'}
                onPress={() => {
                  if (reason || locked) void save();
                  else setReason(true);
                }}
              />
              {reason && !locked && (
                <Button secondary label={m('back')} onPress={() => setReason(false)} />
              )}
              {saveError === 'conflictError' && !locked && (
                <Button
                  secondary
                  label={t('refresh')}
                  onPress={async () => {
                    const latest = await profile.refresh();
                    if (latest) setLatestReview(latest);
                  }}
                />
              )}
              {latestReview && (
                <View style={s.divider}>
                  <UiText strong>{m('latestSaved')}</UiText>
                  <UiText>
                    {m('phone')}: {latestReview.data.phone || '—'}
                  </UiText>
                  <UiText>
                    {m('timezone')}: {latestReview.data.timezone}
                  </UiText>
                  <UiText>
                    {m('language')}: {latestReview.data.language === 'ta' ? 'தமிழ்' : 'English'}
                  </UiText>
                  <UiText>
                    {m('reduceMotion')}: {latestReview.data.reduce_motion ? '✓' : '—'}
                  </UiText>
                  <UiText style={s.muted}>{m('opaqueDock')}</UiText>
                  <Button
                    secondary
                    label={m('useDraft')}
                    onPress={() => {
                      setDraft({ ...draft, name: latestReview.data.name });
                      setBaseVersion(latestReview.version);
                      setLatestReview(null);
                      setReason(false);
                      setSaveError(null);
                    }}
                  />
                </View>
              )}
              {!locked && (
                <Button
                  secondary
                  label={m('discard')}
                  disabled={busy}
                  onPress={() => {
                    setDraft(null);
                    setReason(false);
                    setSaveError(null);
                    setLatestReview(null);
                    if (profile.value)
                      setAppearance({
                        reduce_motion: profile.value.data.reduce_motion,
                        reduce_transparency: profile.value.data.reduce_transparency,
                      });
                  }}
                />
              )}
            </>
          )}
          {saved && (
            <UiText accessibilityLiveRegion="polite" style={{ color: palette.forest }}>
              {m('saved')}
            </UiText>
          )}
          {!draft && profile.value && (
            <>
              <UiText>
                {m('phone')}: {profile.value.data.phone || '—'}
              </UiText>
              <UiText>
                {m('timezone')}: {profile.value.data.timezone}
              </UiText>
              <UiText>
                {m('language')}: {profile.value.data.language === 'ta' ? 'தமிழ்' : 'English'}
              </UiText>
              <Button secondary label={m('editPreferences')} onPress={edit} />
            </>
          )}
        </View>
      )}
      {section === 'careTeam' && (
        <>
          <View style={s.card}>
            <Row
              label={m('appointments')}
              icon={<CalendarDays size={20} color={palette.forest} />}
              press={() => setSection('appointments')}
            />
          </View>
          <View style={s.card}>
            {team.error && <Message>{t(team.error)}</Message>}
            {team.value?.items.map((member) => (
              <View style={s.divider} key={member.id}>
                <UiText strong>{member.name}</UiText>
                <UiText style={s.muted}>{t(member.role)}</UiText>
              </View>
            ))}
            {!team.loading && !team.error && !team.value?.items.length && (
              <UiText style={s.muted}>{m('noCareRecords')}</UiText>
            )}
            <Button
              secondary
              label={t('refresh')}
              onPress={() => {
                void team.refresh();
                void treatment.refresh();
              }}
            />
          </View>
          <View style={s.card}>
            <UiText strong style={s.title}>
              {m('treatment')}
            </UiText>
            {treatment.error && <Message>{t(treatment.error)}</Message>}
            {treatment.loading && (
              <ActivityIndicator color={palette.forest} accessibilityLabel={t('loading')} />
            )}
            {treatment.value && <UiText>{treatment.value.data.plan || m('noCareRecords')}</UiText>}
            {treatment.value?.data.medications.map((med, index) => (
              <View key={index} style={s.divider}>
                <UiText strong>{med.name}</UiText>
                <UiText>{med.dose}</UiText>
                <UiText>{med.instructions}</UiText>
                <UiText style={s.small}>
                  {m(med.status === 'active' ? 'activeMedication' : 'stoppedMedication')} ·{' '}
                  {med.start_date ?? '—'} – {med.end_date ?? '—'}
                </UiText>
              </View>
            ))}
          </View>
        </>
      )}
      {section === 'appointments' && <PatientAppointments key={patientId} patientId={patientId} />}
      {section === 'contacts' && (
        <View style={s.card}>
          {details.error && <Message>{t(details.error)}</Message>}
          {details.value?.data.contacts.map((contact, index) => (
            <View key={index} style={s.divider}>
              <UiText strong>{contact.name}</UiText>
              <UiText style={s.muted}>{contact.relationship}</UiText>
              {contact.emergency && (
                <UiText style={{ color: palette.amber }}>{m('emergency')}</UiText>
              )}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${m('call')}, ${contact.name}`}
                disabled={!/[0-9]/.test(contact.phone)}
                onPress={() =>
                  void Linking.openURL(`tel:${contact.phone.replace(/[^+\d]/g, '')}`).catch(() =>
                    setContactError(true),
                  )
                }
                style={[s.row, { minHeight: 48 }]}
              >
                <Phone color={palette.forest} size={18} />
                <UiText>{contact.phone}</UiText>
              </Pressable>
            </View>
          ))}
          {contactError && <Message>{t('requestError')}</Message>}
          {!details.loading && !details.error && !details.value?.data.contacts.length && (
            <UiText>{m('noContacts')}</UiText>
          )}
          <Button secondary label={t('refresh')} onPress={() => void details.refresh()} />
        </View>
      )}
      {section === 'privacy' && (
        <View style={s.card}>
          <ShieldCheck size={28} color={palette.forest} />
          <UiText>{m('privacyText')}</UiText>
          <UiText style={s.small}>{t('explanation')}</UiText>
        </View>
      )}
      {(section === 'device' || section === 'logs') && (
        <>
          <View style={[s.row, { flexWrap: 'wrap' }]}>
            {devices.map((item) => (
              <Pressable
                key={item.device_id}
                accessibilityRole="tab"
                accessibilityState={{ selected: device?.device_id === item.device_id }}
                onPress={() => setSelectedDevice(item.device_id)}
                style={{
                  padding: 12,
                  borderRadius: 18,
                  backgroundColor:
                    device?.device_id === item.device_id ? palette.soft : 'transparent',
                }}
              >
                <UiText style={s.small}>
                  {item.device_id} · {t(item.data_source)}
                </UiText>
              </Pressable>
            ))}
          </View>
          {!device && <Message>{t('noDevices')}</Message>}
          {device &&
            (section === 'logs' ? (
              <Logs
                key={device.device_id}
                patientId={patientId}
                device={device}
                cache={cache[device.device_id]}
                onLoaded={cacheLogs}
              />
            ) : (
              <View style={s.card}>
                <UiText strong>{device.device_id}</UiText>
                <UiText>{t(device.data_source)}</UiText>
                <UiText style={s.muted}>
                  {t('lastSeen')}: {formatTime(device.last_seen_at, language)}
                </UiText>
                <UiText selectable style={s.small}>
                  {t('firmware')}: {device.heartbeat?.firmware_version ?? '—'}
                </UiText>
                {device.heartbeat && (
                  <>
                    <UiText>
                      {t('camera')}: {t(device.heartbeat.sensors.vision)}
                    </UiText>
                    <UiText>
                      {t('microphone')}: {t(device.heartbeat.sensors.audio)}
                    </UiText>
                  </>
                )}
                <Row
                  label={m('logs')}
                  icon={<FileText size={20} color={palette.forest} />}
                  press={() => setSection('logs')}
                />
              </View>
            ))}
        </>
      )}
    </View>
  );
}
