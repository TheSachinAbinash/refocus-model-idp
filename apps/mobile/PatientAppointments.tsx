import { useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import {
  appointmentTime,
  formatTime,
  loadPatientAppointments,
  type AppointmentPeriod,
} from '@refocus/shared';
import { useSession } from '@refocus/shared/react';
import { useNativeResource } from './data';
import { Button, Message, palette, s, UiText, useMobileCopy } from './ui';

function Schedule({ patientId, period }: { patientId: string; period: AppointmentPeriod }) {
  const { api, language, t } = useSession();
  const m = useMobileCopy();
  const data = useNativeResource(
    () => loadPatientAppointments(api, patientId, period),
    `${patientId}:${period}:appointments`,
  );
  return (
    <>
      <View style={s.card}>
        <UiText style={s.muted}>
          {m(period === 'upcoming' ? 'appointmentUpcomingWindow' : 'appointmentRecentWindow')}
        </UiText>
        <UiText style={s.small}>
          {m('appointmentTimezone')}: {Intl.DateTimeFormat().resolvedOptions().timeZone}
        </UiText>
        {data.error && (
          <Message>{`${data.value ? t('staleData') + ' ' : ''}${t(data.error)}`}</Message>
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
        {data.value && (
          <UiText style={s.small}>
            {m('lastSync')}: {formatTime(data.value.refreshedAt, language)}
          </UiText>
        )}
        {!data.loading && !data.error && data.value?.items.length === 0 && (
          <UiText>{m('noAppointments')}</UiText>
        )}
      </View>
      {data.value?.items.map((item) => (
        <View key={item.record_id} style={s.card}>
          <UiText strong accessibilityRole="header" style={s.title}>
            {item.data.title}
          </UiText>
          <UiText
            strong
            style={{
              color:
                item.data.status === 'cancelled'
                  ? palette.amber
                  : item.data.status === 'missed'
                    ? palette.red
                    : palette.forest,
            }}
          >
            {m(item.data.status)}
          </UiText>
          <UiText>{appointmentTime(item.data.start_at, item.data.end_at, language)}</UiText>
          <UiText>
            {t('clinician')}: {item.clinician_name}
          </UiText>
          {item.data.notes ? (
            <View style={s.divider}>
              <UiText strong>{m('appointmentDetails')}</UiText>
              <UiText selectable>{item.data.notes}</UiText>
            </View>
          ) : null}
        </View>
      ))}
    </>
  );
}

export function PatientAppointments({ patientId }: { patientId: string }) {
  const m = useMobileCopy();
  const [period, setPeriod] = useState<AppointmentPeriod>('upcoming');
  return (
    <>
      <UiText style={s.muted}>{m('appointmentIntro')}</UiText>
      <View style={[s.row, { flexWrap: 'wrap' }]}>
        {(['upcoming', 'recent'] as const).map((value) => (
          <Pressable
            key={value}
            accessibilityRole="button"
            accessibilityState={{ selected: value === period }}
            onPress={() => setPeriod(value)}
            style={{
              flexGrow: 1,
              flexBasis: 130,
              minHeight: 48,
              borderRadius: 18,
              padding: 12,
              backgroundColor: value === period ? palette.soft : palette.surface,
              borderWidth: 1,
              borderColor: palette.line,
            }}
          >
            <UiText strong style={{ textAlign: 'center' }}>
              {m(value === 'upcoming' ? 'upcomingAppointments' : 'recentAppointments')}
            </UiText>
          </Pressable>
        ))}
      </View>
      <Schedule key={`${patientId}:${period}`} patientId={patientId} period={period} />
    </>
  );
}
