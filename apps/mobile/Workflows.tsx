import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import {
  designTokens as colors,
  effectiveConnection,
  formatTime,
  type CheckRecord,
  type DeviceStatus,
} from '@refocus/shared';
import { useSession } from '@refocus/shared/react';
import { useCareData, useCareSubmission, useCommandRequest } from '@refocus/shared/workflows';

function Button({
  label,
  onPress,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.button, (disabled || pressed) && styles.dim]}
    >
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  );
}
function Composer({
  patientId,
  kind,
  latest,
  onSaved,
}: {
  patientId: string;
  kind: 'note' | 'support';
  latest?: CheckRecord;
  onSaved: () => Promise<void>;
}) {
  const { t } = useSession();
  const form = useCareSubmission(patientId, kind, onSaved);
  return (
    <View style={styles.card}>
      <Text style={styles.title}>{t(kind === 'note' ? 'notes' : 'supportRequests')}</Text>
      <Text style={styles.label}>{t(kind === 'note' ? 'notePrompt' : 'supportPrompt')}</Text>
      <TextInput
        accessibilityLabel={t(kind === 'note' ? 'notePrompt' : 'supportPrompt')}
        style={styles.input}
        multiline
        maxLength={2000}
        value={form.text}
        editable={!form.busy && !form.locked}
        onChangeText={form.setText}
        textAlignVertical="top"
      />
      <Text style={styles.small}>{t('linkCheck')}</Text>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={t('linkCheck')}
        accessibilityState={{
          checked: form.checkId !== null,
          disabled: !latest || form.busy || form.locked,
        }}
        disabled={!latest || form.busy || form.locked}
        onPress={() => form.setCheckId(form.checkId === null ? latest!.record_id : null)}
      >
        <Text style={styles.link}>
          {form.checkId === null ? t('noLink') : `✓ #${form.checkId}`}{' '}
          {latest && form.checkId === null ? `· #${latest.record_id}` : ''}
        </Text>
      </Pressable>
      {form.locked && !form.busy && <Text style={styles.notice}>{t('pendingSubmission')}</Text>}
      {form.error && (
        <Text accessibilityRole="alert" style={styles.notice}>
          {t(form.error)}
        </Text>
      )}
      {form.saved && (
        <Text accessibilityRole="alert" style={styles.link}>
          {t(kind === 'note' ? 'savedNote' : 'sentSupport')}
        </Text>
      )}
      <Button
        label={t(
          form.busy
            ? 'loading'
            : form.locked
              ? 'retrySubmission'
              : kind === 'note'
                ? 'saveNote'
                : 'sendSupport',
        )}
        disabled={form.busy || !form.text.trim()}
        onPress={() => void form.submit()}
      />
      {kind === 'support' && <Text style={styles.small}>{t('supportHelp')}</Text>}
    </View>
  );
}
export default function NativeWorkflows({
  patientId,
  records,
  devices,
}: {
  patientId: string;
  records: CheckRecord[];
  devices: DeviceStatus[];
}) {
  const { t, language } = useSession();
  const data = useCareData(patientId);
  const action = useCommandRequest(patientId, data.refresh);
  return (
    <View style={styles.section}>
      <Text style={styles.title}>{t('careActivity')}</Text>
      <Text style={styles.small}>{t('selfReportHelp')}</Text>
      {data.error && (
        <Text accessibilityRole="alert" style={styles.notice}>
          {t(data.error)}
        </Text>
      )}
      <Composer patientId={patientId} kind="note" latest={records[0]} onSaved={data.refresh} />
      <Composer patientId={patientId} kind="support" latest={records[0]} onSaved={data.refresh} />
      <View style={styles.card}>
        <Text style={styles.title}>{t('notes')}</Text>
        {data.loading && <Text style={styles.small}>{t('loading')}</Text>}
        {!data.loading && !data.notes.length && <Text style={styles.small}>{t('noNotes')}</Text>}
        {data.notes.map((note) => (
          <View key={note.id} style={styles.record}>
            <Text style={styles.label}>{t('selfReport')}</Text>
            <Text style={styles.body}>{note.text}</Text>
            <Text style={styles.small}>
              {formatTime(note.created_at, language)}
              {note.check_record_id !== null && ` · #${note.check_record_id}`}
            </Text>
          </View>
        ))}
        {data.nextNote !== null && (
          <Button
            label={t('moreNotes')}
            disabled={data.paging}
            onPress={() => void data.older('notes')}
          />
        )}
      </View>
      <View style={styles.card}>
        <Text style={styles.title}>{t('supportRequests')}</Text>
        {!data.loading && !data.support.length && (
          <Text style={styles.small}>{t('noSupport')}</Text>
        )}
        {data.support.map((request) => (
          <View key={request.id} style={styles.record}>
            <Text style={styles.label}>{t(request.status)}</Text>
            <Text style={styles.body}>{request.text}</Text>
            <Text style={styles.small}>{formatTime(request.created_at, language)}</Text>
            {request.acknowledged_at && (
              <Text style={styles.small}>
                {t('acknowledgedAt')}: {formatTime(request.acknowledged_at, language)}
              </Text>
            )}
          </View>
        ))}
        {data.nextSupport !== null && (
          <Button
            label={t('moreSupport')}
            disabled={data.paging}
            onPress={() => void data.older('support')}
          />
        )}
      </View>
      <View style={styles.card}>
        <Text style={styles.title}>{t('remoteChecks')}</Text>
        <Text style={styles.small}>
          {t('remoteHelp')} {t('remoteExpiry')}
        </Text>
        {action.error && (
          <Text accessibilityRole="alert" style={styles.notice}>
            {t(action.error)}
          </Text>
        )}
        {devices.map((device) => (
          <Button
            key={device.device_id}
            label={`${t('requestCheck')} · ${device.device_id} · ${t(device.data_source)}`}
            disabled={
              action.busy ||
              data.loading ||
              !!data.error ||
              effectiveConnection(device) !== 'online' ||
              device.heartbeat?.busy ||
              data.commands.some(
                (item) =>
                  item.device_id === device.device_id &&
                  ['queued', 'accepted'].includes(item.status),
              )
            }
            onPress={() => void action.request(device.device_id)}
          />
        ))}
        <Text style={styles.small}>{t('recentCommands')}</Text>
        {!data.loading && !data.commands.length && (
          <Text style={styles.small}>{t('noCommands')}</Text>
        )}
        {data.commands.map((item) => (
          <View key={item.command_id} style={styles.record}>
            <Text style={styles.label}>
              {t(
                item.status === 'expired'
                  ? 'expiredCommand'
                  : item.status === 'failed'
                    ? 'failedCommand'
                    : item.status,
              )}{' '}
              · {t(item.data_source)}
            </Text>
            <Text style={styles.small}>
              {item.device_id} · {formatTime(item.created_at, language)}
            </Text>
            {item.reason_code && <Text style={styles.small}>{item.reason_code}</Text>}
            {item.record_id !== null && <Text style={styles.small}>#{item.record_id}</Text>}
            {item.late_completion && <Text style={styles.small}>{t('lateCompletion')}</Text>}
          </View>
        ))}
      </View>
    </View>
  );
}
const styles = StyleSheet.create({
  section: { gap: 15 },
  card: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    padding: 20,
    gap: 12,
  },
  title: { fontSize: 18, fontWeight: '600', color: colors.ink },
  label: { fontSize: 12, fontWeight: '600', color: colors.ink },
  small: { fontSize: 11, lineHeight: 19, color: colors.muted },
  body: { fontSize: 14, lineHeight: 23, color: colors.ink },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    padding: 13,
    borderRadius: 8,
    fontSize: 15,
    color: colors.ink,
    minHeight: 110,
  },
  button: {
    backgroundColor: colors.accent,
    minHeight: 46,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 12,
  },
  buttonText: { color: '#fff', fontWeight: '600', fontSize: 13 },
  dim: { opacity: 0.55 },
  link: { color: colors.accent, fontSize: 12, paddingVertical: 8 },
  notice: {
    padding: 12,
    borderRadius: 8,
    backgroundColor: '#faf0df',
    color: colors.fixture,
    lineHeight: 21,
    fontSize: 12,
  },
  record: { borderTopWidth: 1, borderColor: colors.border, paddingVertical: 12, gap: 7 },
});
