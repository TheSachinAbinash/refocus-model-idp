import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { ArrowLeft, Home, History, MessageCircle, NotebookPen } from 'lucide-react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { effectiveConnection, formatTime, type CheckRecord } from '@refocus/shared';
import { usePatientData, useSession } from '@refocus/shared/react';
import { useCareData, useCareSubmission, useCommandRequest } from '@refocus/shared/workflows';
import { ActivityHeatmap, CheckDetails, CheckRow } from './History';
import { CareComposer, CareHistory } from './CarePages';
import { PatientProfile, type Appearance } from './PatientProfile';
import {
  Button,
  Message,
  palette,
  s,
  StatusRing,
  UiText,
  useAccessibilityPreferences,
  useKeyboardVisible,
  useMobileCopy,
  type RingState,
} from './ui';

type Page = 'home' | 'history' | 'fullHistory' | 'notes' | 'support' | 'profile' | 'check';
export default function GuidedHome({ patientId }: { patientId: string }) {
  const { user, t, language } = useSession();
  const m = useMobileCopy();
  const insets = useSafeAreaInsets();
  const data = usePatientData(patientId);
  const care = useCareData(patientId);
  const [page, setPage] = useState<Page>('home');
  const [returnTo, setReturnTo] = useState<Page>('home');
  const [record, setRecord] = useState<CheckRecord | null>(null);
  const [deviceId, setDeviceId] = useState('');
  const device = data.devices.find((item) => item.device_id === deviceId) ?? data.devices[0];
  const [requestType, setRequestType] = useState<'check_in' | 'special_request'>('check_in');
  const [urgent, setUrgent] = useState(false);
  const note = useCareSubmission(patientId, 'note', care.refresh);
  const support = useCareSubmission(patientId, 'support', care.refresh, {
    request_type: requestType,
    urgent,
  });
  const command = useCommandRequest(patientId, care.refresh, care.commands);
  const [appearance, setAppearance] = useState<Appearance>({
    reduce_motion: false,
    reduce_transparency: false,
  });
  const system = useAccessibilityPreferences();
  const keyboard = useKeyboardVisible();
  const scroll = useRef<ScrollView>(null);
  const profileBack = useRef<() => boolean>(() => false);
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (keyboard) {
        Keyboard.dismiss();
        return true;
      }
      if (page === 'profile' && profileBack.current()) return true;
      if (page === 'check') {
        setPage(returnTo);
        return true;
      }
      if (page === 'fullHistory') {
        setPage('history');
        return true;
      }
      if (page !== 'home') {
        setPage('home');
        return true;
      }
      return false;
    });
    return () => listener.remove();
  }, [page, returnTo, keyboard]);
  useEffect(() => {
    scroll.current?.scrollTo({ y: 0, animated: false });
  }, [page]);
  useEffect(() => {
    if (support.saved) setUrgent(false);
  }, [support.saved]);
  const active = care.commands.find(
    (item) => item.device_id === device?.device_id && ['queued', 'accepted'].includes(item.status),
  );
  const appLost = Boolean(data.error || care.error);
  const state: RingState = appLost
    ? 'appLost'
    : data.loading || care.loading
      ? 'connecting'
      : !device || effectiveConnection(device) !== 'online'
        ? 'unavailable'
        : active || command.busy || device.heartbeat?.busy
          ? 'checking'
          : 'ready';
  const reduceMotion = system.motion || appearance.reduce_motion;
  const latest = data.records[0];
  const initials = user!.name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => Array.from(word)[0])
    .join('');
  function openRecord(value: CheckRecord) {
    setRecord(value);
    setReturnTo(page);
    setPage('check');
  }
  const tabPage =
    page === 'fullHistory'
      ? 'history'
      : page === 'check'
        ? returnTo === 'home'
          ? 'home'
          : 'history'
        : page;
  return (
    <SafeAreaView
      edges={['top', 'left', 'right']}
      style={{ flex: 1, backgroundColor: palette.background }}
    >
      <KeyboardAvoidingView style={s.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={[s.between, { paddingHorizontal: 22, paddingTop: 12, paddingBottom: 8 }]}>
          {page === 'home' ? (
            <View style={{ flex: 1 }}>
              <UiText style={s.muted}>{m('welcome')}</UiText>
              <UiText strong style={s.title}>
                {user!.name}
              </UiText>
            </View>
          ) : (
            <StatusRing
              state={state}
              compact
              reduceMotion={reduceMotion}
              onPress={() => setPage('home')}
            />
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={m('profile')}
            onPress={() => setPage('profile')}
            style={s.avatar}
          >
            <UiText strong style={{ color: palette.forest }}>
              {initials}
            </UiText>
          </Pressable>
        </View>
        <View style={s.flex}>
          <ScrollView
            ref={scroll}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            refreshControl={
              <RefreshControl
                tintColor={palette.forest}
                refreshing={data.refreshing && !data.loading}
                onRefresh={() => {
                  void data.refresh();
                  void care.refresh();
                }}
              />
            }
            contentContainerStyle={[s.page, { paddingBottom: keyboard ? 30 : insets.bottom + 130 }]}
          >
            {data.error && (
              <Message>{`${data.updatedAt ? t('staleData') + ' ' : ''}${t(data.error)}`}</Message>
            )}
            <View
              style={[{ gap: 20 }, page !== 'home' && s.hidden]}
              importantForAccessibility={page !== 'home' ? 'no-hide-descendants' : 'auto'}
            >
              <StatusRing state={state} reduceMotion={reduceMotion} />
              {data.devices.length > 1 && (
                <View style={[s.row, { flexWrap: 'wrap' }]}>
                  {data.devices.map((item) => (
                    <Pressable
                      key={item.device_id}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: device?.device_id === item.device_id }}
                      onPress={() => setDeviceId(item.device_id)}
                      style={{
                        padding: 10,
                        borderRadius: 16,
                        backgroundColor:
                          device?.device_id === item.device_id ? palette.soft : 'transparent',
                      }}
                    >
                      <UiText style={s.small}>{item.device_id}</UiText>
                    </Pressable>
                  ))}
                </View>
              )}
              {device?.data_source === 'fixture' && <Message>{t('fixtureNotice')}</Message>}
              <Button
                label={t(command.busy ? 'loading' : 'requestCheck')}
                disabled={
                  state !== 'ready' || !!care.error || care.loading || !device || command.busy
                }
                onPress={() => {
                  if (device) void command.request(device.device_id);
                }}
              />
              {command.error && <Message>{t(command.error)}</Message>}
              {active && (
                <UiText accessibilityLiveRegion="polite" style={[s.muted, { textAlign: 'center' }]}>
                  {t(active.status as 'queued' | 'accepted')}
                </UiText>
              )}
              <UiText style={[s.small, { textAlign: 'center' }]}>
                {t('lastSeen')}: {formatTime(device?.last_seen_at ?? null, language)}
              </UiText>
              {device?.heartbeat && (
                <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
                  <UiText style={s.small}>
                    {t('camera')}: {t(device.heartbeat.sensors.vision)}
                  </UiText>
                  <UiText style={s.small}>
                    {t('microphone')}: {t(device.heartbeat.sensors.audio)}
                  </UiText>
                </View>
              )}
              <View style={s.between}>
                <UiText strong style={s.title}>
                  {t('latestCheck')}
                </UiText>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setPage('history')}
                  style={{ padding: 8 }}
                >
                  <UiText style={{ color: palette.forest, fontSize: 13 }}>{m('history')}</UiText>
                </Pressable>
              </View>
              {data.loading ? (
                <ActivityIndicator color={palette.forest} accessibilityLabel={t('loading')} />
              ) : latest ? (
                <CheckRow record={latest} open={() => openRecord(latest)} />
              ) : (
                <View style={s.card}>
                  <UiText strong>{t('noChecks')}</UiText>
                  <UiText style={s.muted}>{t('noChecksHelp')}</UiText>
                </View>
              )}
              <UiText style={s.small}>
                {t('remoteHelp')} {t('readOnly')}
              </UiText>
              {care.commands.slice(0, 1).map((item) => (
                <View key={item.command_id} style={s.card}>
                  <UiText strong>{t('remoteChecks')}</UiText>
                  <UiText>
                    {t(
                      item.status === 'expired'
                        ? 'expiredCommand'
                        : item.status === 'failed'
                          ? 'failedCommand'
                          : item.status,
                    )}
                  </UiText>
                  <UiText style={s.small}>
                    {formatTime(item.created_at, language)} · {t(item.data_source)}
                  </UiText>
                  {item.reason_code && <UiText style={s.small}>{item.reason_code}</UiText>}
                  {item.late_completion && <UiText style={s.small}>{t('lateCompletion')}</UiText>}
                </View>
              ))}
            </View>
            {page === 'history' && (
              <>
                <UiText strong style={s.heading}>
                  {m('history')}
                </UiText>
                <ActivityHeatmap patientId={patientId} version={latest?.record_id} />
                <UiText strong style={s.title}>
                  {m('recent')}
                </UiText>
                {data.records.slice(0, 3).map((item) => (
                  <CheckRow key={item.record_id} record={item} open={() => openRecord(item)} />
                ))}
                {!data.loading && !data.records.length && (
                  <UiText style={s.muted}>{t('noChecks')}</UiText>
                )}
                <Button secondary label={m('fullHistory')} onPress={() => setPage('fullHistory')} />
              </>
            )}
            {page === 'fullHistory' && (
              <>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setPage('history')}
                  style={[s.row, { minHeight: 44 }]}
                >
                  <ArrowLeft color={palette.forest} size={21} />
                  <UiText>{m('back')}</UiText>
                </Pressable>
                <UiText strong style={s.heading}>
                  {t('history')}
                </UiText>
                {data.records.map((item) => (
                  <CheckRow key={item.record_id} record={item} open={() => openRecord(item)} />
                ))}
                {data.nextBeforeId !== null && (
                  <Button
                    secondary
                    label={t(data.loadingMore ? 'loading' : 'older')}
                    disabled={data.loadingMore}
                    onPress={() => void data.loadMore()}
                  />
                )}
              </>
            )}
            {page === 'check' && record && (
              <>
                <Button secondary label={m('back')} onPress={() => setPage(returnTo)} />
                <CheckDetails record={record} />
              </>
            )}
            <View
              style={[{ gap: 20 }, page !== 'notes' && s.hidden]}
              importantForAccessibility={page !== 'notes' ? 'no-hide-descendants' : 'auto'}
            >
              <UiText strong style={s.heading}>
                {m('notes')}
              </UiText>
              <CareComposer form={note} kind="note" latest={latest} />
              <CareHistory care={care} kind="note" />
            </View>
            <View
              style={[{ gap: 20 }, page !== 'support' && s.hidden]}
              importantForAccessibility={page !== 'support' ? 'no-hide-descendants' : 'auto'}
            >
              <UiText strong style={s.heading}>
                {m('support')}
              </UiText>
              <CareComposer
                form={support}
                kind="support"
                latest={latest}
                requestType={requestType}
                setRequestType={setRequestType}
                urgent={urgent}
                setUrgent={setUrgent}
              />
              <CareHistory care={care} kind="support" />
            </View>
            <View
              style={page !== 'profile' ? s.hidden : undefined}
              importantForAccessibility={page !== 'profile' ? 'no-hide-descendants' : 'auto'}
            >
              <PatientProfile
                patientId={patientId}
                devices={data.devices}
                appearance={appearance}
                setAppearance={setAppearance}
                onBack={() => setPage('home')}
                backAction={profileBack}
              />
            </View>
            <UiText style={s.small}>{t('explanation')}</UiText>
          </ScrollView>
        </View>
        {!keyboard && (
          <View
            style={[
              styles.dock,
              {
                bottom: insets.bottom + 12,
                backgroundColor: palette.surface,
              },
            ]}
          >
            <View style={{ flexDirection: 'row', padding: 6 }}>
              {(
                [
                  { page: 'home', icon: Home },
                  { page: 'history', icon: History },
                  { page: 'notes', icon: NotebookPen },
                  { page: 'support', icon: MessageCircle },
                ] as const
              ).map(({ page: value, icon: Icon }) => (
                <Pressable
                  key={value}
                  accessibilityRole="tab"
                  accessibilityLabel={m(value)}
                  accessibilityState={{ selected: tabPage === value }}
                  onPress={() => setPage(value)}
                  style={[styles.tab, tabPage === value && { backgroundColor: '#e1ebd8' }]}
                >
                  <Icon color={tabPage === value ? palette.forest : palette.muted} size={22} />
                  <UiText
                    strong
                    style={{
                      fontSize: 10,
                      lineHeight: 18,
                      color: tabPage === value ? palette.forest : palette.muted,
                      textAlign: 'center',
                    }}
                  >
                    {m(value)}
                  </UiText>
                </Pressable>
              ))}
            </View>
          </View>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
const styles = StyleSheet.create({
  dock: {
    position: 'absolute',
    left: 20,
    right: 20,
    borderRadius: 32,
    borderWidth: 1,
    borderColor: '#ffffffd9',
    overflow: 'hidden',
    shadowColor: '#1d3928',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.12,
    shadowRadius: 20,
    elevation: 8,
  },
  tab: {
    flex: 1,
    minHeight: 65,
    borderRadius: 27,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingVertical: 7,
    paddingHorizontal: 4,
  },
});
