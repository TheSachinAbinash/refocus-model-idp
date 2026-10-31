import { Pressable, TextInput, View } from 'react-native';
import { Check } from 'lucide-react-native';
import { formatTime, type CheckRecord } from '@refocus/shared';
import { useSession } from '@refocus/shared/react';
import { useCareData, useCareSubmission } from '@refocus/shared/workflows';
import { Button, Message, palette, s, UiText, useMobileCopy } from './ui';
type Form = ReturnType<typeof useCareSubmission>;
type Care = ReturnType<typeof useCareData>;
export function CareComposer({
  form,
  kind,
  latest,
  requestType,
  setRequestType,
  urgent,
  setUrgent,
}: {
  form: Form;
  kind: 'note' | 'support';
  latest?: CheckRecord;
  requestType?: 'check_in' | 'special_request';
  setRequestType?: (value: 'check_in' | 'special_request') => void;
  urgent?: boolean;
  setUrgent?: (value: boolean) => void;
}) {
  const { t, language } = useSession();
  const m = useMobileCopy();
  const disabled = form.busy || form.locked;
  return (
    <View style={s.card}>
      <UiText strong style={s.title}>
        {m(kind === 'note' ? 'newNote' : 'newRequest')}
      </UiText>
      {kind === 'support' && (
        <>
          <UiText strong style={s.muted}>
            {m('requestType')}
          </UiText>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            {(['check_in', 'special_request'] as const).map((type) => (
              <Pressable
                key={type}
                accessibilityRole="tab"
                accessibilityState={{ selected: requestType === type, disabled }}
                disabled={disabled}
                onPress={() => setRequestType?.(type)}
                style={{
                  flex: 1,
                  minHeight: 52,
                  borderRadius: 28,
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: 9,
                  backgroundColor: requestType === type ? palette.forest : palette.soft,
                }}
              >
                <UiText
                  strong
                  style={{
                    fontSize: 13,
                    textAlign: 'center',
                    color: requestType === type ? '#fff' : palette.forest,
                  }}
                >
                  {t(type === 'check_in' ? 'checkIn' : 'specialRequest')}
                </UiText>
              </Pressable>
            ))}
          </View>
        </>
      )}
      <UiText strong>{t(kind === 'note' ? 'notePrompt' : 'supportPrompt')}</UiText>
      <TextInput
        accessibilityLabel={t(kind === 'note' ? 'notePrompt' : 'supportPrompt')}
        style={[
          s.input,
          {
            minHeight: 135,
            textAlignVertical: 'top',
            fontFamily: language === 'ta' ? 'Tamil' : 'Nunito',
          },
        ]}
        multiline
        maxLength={2000}
        value={form.text}
        editable={!disabled}
        onChangeText={form.setText}
      />
      {latest && (
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: form.checkId !== null, disabled }}
          disabled={disabled}
          onPress={() => form.setCheckId(form.checkId === null ? latest.record_id : null)}
          style={[s.row, { minHeight: 48 }]}
        >
          <View
            style={{
              width: 22,
              height: 22,
              borderWidth: 1,
              borderColor: palette.forest,
              borderRadius: 6,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {form.checkId !== null && <Check size={17} color={palette.forest} />}
          </View>
          <UiText style={{ flex: 1, fontSize: 13 }}>
            {m('linkLatest')} · #{form.checkId ?? latest.record_id}
          </UiText>
        </Pressable>
      )}
      {kind === 'support' && (
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: !!urgent, disabled }}
          disabled={disabled}
          onPress={() => setUrgent?.(!urgent)}
          style={[s.row, { minHeight: 48 }]}
        >
          <View
            style={{
              width: 22,
              height: 22,
              borderWidth: 1,
              borderColor: palette.amber,
              borderRadius: 6,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {urgent && <Check size={17} color={palette.amber} />}
          </View>
          <UiText style={{ flex: 1, fontSize: 13 }}>{m('urgent')}</UiText>
        </Pressable>
      )}
      {form.locked && !form.busy && <Message>{t('pendingSubmission')}</Message>}
      {form.error && <Message>{t(form.error)}</Message>}
      {form.saved && (
        <UiText accessibilityLiveRegion="polite" style={{ color: palette.forest }}>
          {t(kind === 'note' ? 'savedNote' : 'sentSupport')}
        </UiText>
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
      {kind === 'support' && <UiText style={s.small}>{t('supportHelp')}</UiText>}
    </View>
  );
}
export function CareHistory({ care, kind }: { care: Care; kind: 'note' | 'support' }) {
  const { t, language } = useSession();
  return (
    <View style={s.card}>
      <UiText strong style={s.title}>
        {t(kind === 'note' ? 'notes' : 'supportRequests')}
      </UiText>
      {care.error && <Message>{t(care.error)}</Message>}
      {care.loading && <UiText style={s.muted}>{t('loading')}</UiText>}
      {!care.loading && !care.error && !(kind === 'note' ? care.notes : care.support).length && (
        <UiText style={s.muted}>{t(kind === 'note' ? 'noNotes' : 'noSupport')}</UiText>
      )}
      {kind === 'note'
        ? care.notes.map((note) => (
            <View key={note.id} style={s.divider}>
              <UiText style={s.small}>{t('selfReport')}</UiText>
              <UiText>{note.text}</UiText>
              <UiText style={s.small}>
                {formatTime(note.created_at, language)}
                {note.check_record_id !== null ? ` · #${note.check_record_id}` : ''}
              </UiText>
            </View>
          ))
        : care.support.map((request) => (
            <View key={request.id} style={s.divider}>
              <UiText strong>{t(request.status)}</UiText>
              <UiText style={s.small}>
                {t(request.request_type === 'special_request' ? 'specialRequest' : 'checkIn')}
              </UiText>
              <UiText>{request.text}</UiText>
              {request.urgent && <Message>{t('patientUrgent')}</Message>}
              <UiText style={s.small}>{formatTime(request.created_at, language)}</UiText>
              {request.acknowledged_at && (
                <UiText style={s.small}>
                  {t('acknowledgedAt')}: {formatTime(request.acknowledged_at, language)} ·{' '}
                  {request.acknowledged_by}
                </UiText>
              )}
            </View>
          ))}
      {(kind === 'note' ? care.nextNote : care.nextSupport) !== null && (
        <Button
          secondary
          label={t(kind === 'note' ? 'moreNotes' : 'moreSupport')}
          disabled={care.paging}
          onPress={() => void care.older(kind === 'note' ? 'notes' : 'support')}
        />
      )}
    </View>
  );
}
