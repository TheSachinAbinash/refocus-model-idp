import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { formatTime, type CheckRecord } from '@refocus/shared';
import { errorKey, useSession } from '@refocus/shared/react';
import { Button, Message, palette, s, UiText, useMobileCopy } from './ui';
import { activityMonth, moveActivityMonth } from './layout';
export function CheckRow({ record, open }: { record: CheckRecord; open: () => void }) {
  const { t, language } = useSession();
  const m = useMobileCopy();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${m('details')}, ${formatTime(record.received_at, language)}, ${t(record.data_source)}`}
      onPress={open}
      style={s.card}
    >
      <View style={s.between}>
        <UiText strong>{formatTime(record.received_at, language)}</UiText>
        <ChevronRight size={18} color={palette.forest} />
      </View>
      <View style={s.badge}>
        <UiText style={s.small}>{t(record.data_source)}</UiText>
      </View>
      <UiText>
        {t('person')}: {t(record.check.vision.observation)}
      </UiText>
      <UiText>
        {t('speech')}: {t(record.check.audio.observation)}
      </UiText>
    </Pressable>
  );
}
export function CheckDetails({ record }: { record: CheckRecord }) {
  const { t, language } = useSession();
  return (
    <View style={s.card}>
      <UiText strong style={s.title}>
        {t('checkDetails')}
      </UiText>
      <UiText style={s.muted}>
        {record.check.device_id} · {t(record.data_source)}
      </UiText>
      <UiText style={s.muted}>
        {t('received')}: {formatTime(record.received_at, language)}
      </UiText>
      <UiText style={s.muted}>
        {record.check.clock_status === 'unsynced'
          ? t('unsynced')
          : `${t('captured')}: ${formatTime(record.check.captured_at_utc, language)}`}
      </UiText>
      {(['vision', 'audio'] as const).map((branch) => (
        <View key={branch} style={s.divider}>
          <UiText strong>
            {t(branch === 'vision' ? 'person' : 'speech')}: {t(record.check[branch].observation)}
          </UiText>
          <UiText style={s.muted}>
            {t('captureStatus')}: {t(record.check[branch].capture_status)}
          </UiText>
          <UiText style={s.muted}>
            {t('modelScore')}:{' '}
            {record.check[branch].score === null ? '—' : record.check[branch].score!.toFixed(2)}
          </UiText>
          <UiText selectable style={s.small}>
            {t('model')}: {record.check[branch].model_version ?? '—'}
          </UiText>
          <UiText selectable style={s.small}>
            {t('preprocessing')}: {record.check[branch].preprocessing_version ?? '—'}
          </UiText>
          <UiText style={s.small}>
            {t('quality')}: {record.check[branch].quality_flags.join(', ') || t('none')}
          </UiText>
          <UiText style={s.small}>
            {t('errorReason')}: {record.check[branch].error_code ?? t('none')}
          </UiText>
        </View>
      ))}
      <UiText style={s.small}>{t('scoreHelp')}</UiText>
      <UiText selectable style={s.small}>
        {t('firmware')}: {record.check.firmware_version}
      </UiText>
      <UiText style={s.small}>
        {t('latency')}: {record.check.total_latency_ms} ms
      </UiText>
      <UiText selectable style={s.small}>
        {t('checkId')}: {record.check.check_id}
      </UiText>
    </View>
  );
}
export function ActivityHeatmap({ patientId, version }: { patientId: string; version?: number }) {
  const { api, t, language, expire } = useSession();
  const m = useMobileCopy();
  const now = new Date();
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const currentMonth = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  const [month, setMonth] = useState(currentMonth);
  const { start, days, cells, to } = activityMonth(month, today);
  const scope = `${patientId}:${start}`;
  type Counts = Record<string, { fixture: number; hardware: number }>;
  const [snapshot, setSnapshot] = useState<{ scope: string; counts: Counts } | null>(null);
  const counts = snapshot?.scope === scope ? snapshot.counts : null;
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(true);
  const [retry, setRetry] = useState(0);
  const [width, setWidth] = useState(280);
  const [selected, setSelected] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setBusy(true);
    setError(false);
    void (async () => {
      const next: Counts = {};
      const seen = new Set<number>();
      let before: number | undefined;
      try {
        do {
          const page = await api.history(patientId, before, {
            from_utc: new Date(start).toISOString(),
            to_utc: new Date(to).toISOString(),
          });
          if (!active) return;
          for (const row of page.items) {
            if (seen.has(row.record_id)) continue;
            seen.add(row.record_id);
            const date = new Date(row.received_at).toISOString().slice(0, 10);
            if (!days.includes(date)) continue;
            const count = (next[date] ??= { fixture: 0, hardware: 0 });
            count[row.data_source]++;
          }
          if (before !== undefined && page.next_before_id !== null && page.next_before_id >= before)
            throw new Error('Non-advancing cursor');
          before = page.next_before_id ?? undefined;
        } while (before !== undefined);
        if (active) setSnapshot({ scope, counts: next });
      } catch (failure) {
        if (active) {
          if (errorKey(failure) === 'expired') expire();
          else {
            if (errorKey(failure) === 'accessError') setSnapshot(null);
            setError(true);
          }
        }
      } finally {
        if (active) setBusy(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [api, expire, patientId, start, to, version, retry]);
  const sum = (day: string) => (counts?.[day]?.fixture ?? 0) + (counts?.[day]?.hardware ?? 0);
  const total = days.reduce((value, day) => value + sum(day), 0);
  const size = Math.floor((width - 6 * 6) / 7);
  const colors = ['#edf0e7', '#cfdfbc', '#9cbd83', '#527b47', palette.forest];
  const locale = language === 'ta' ? 'ta-IN' : 'en-GB';
  const monthTitle = new Intl.DateTimeFormat(locale, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(start));
  const date = (day: string) =>
    new Intl.DateTimeFormat(locale, {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(day));
  function changeMonth(delta: number) {
    setSelected(null);
    setError(false);
    setBusy(true);
    setMonth((value) => moveActivityMonth(value, delta));
  }
  return (
    <View style={s.card}>
      <UiText strong style={s.title}>
        {m('activity')}
      </UiText>
      <View style={s.between}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={m('previousMonth')}
          onPress={() => changeMonth(-1)}
          style={{ padding: 12 }}
        >
          <ChevronLeft color={palette.forest} size={23} />
        </Pressable>
        <UiText strong accessibilityLiveRegion="polite" style={{ flex: 1, textAlign: 'center' }}>
          {monthTitle}
        </UiText>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={m('nextMonth')}
          accessibilityState={{ disabled: month >= currentMonth }}
          disabled={month >= currentMonth}
          onPress={() => changeMonth(1)}
          style={{ padding: 12, opacity: month >= currentMonth ? 0.35 : 1 }}
        >
          <ChevronRight color={palette.forest} size={23} />
        </Pressable>
      </View>
      <UiText style={s.small}>{m('period')}</UiText>
      {error && <Message>{counts ? t('staleData') : m('activityUnavailable')}</Message>}
      {busy && <UiText style={s.small}>{t('loading')}</UiText>}
      <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={{ gap: 6 }}>
        <View style={{ flexDirection: 'row', gap: 6 }}>
          {Array.from({ length: 7 }, (_, day) => (
            <View key={day} style={{ width: size, alignItems: 'center' }}>
              <UiText style={s.small}>
                {new Intl.DateTimeFormat(locale, { weekday: 'narrow', timeZone: 'UTC' }).format(
                  new Date(Date.UTC(2026, 0, 4 + day)),
                )}
              </UiText>
            </View>
          ))}
        </View>
        {Array.from({ length: cells.length / 7 }, (_, week) => (
          <View key={week} style={{ flexDirection: 'row', gap: 6 }}>
            {cells.slice(week * 7, week * 7 + 7).map((day, index) => {
              if (!day)
                return <View key={`blank-${index}`} style={{ width: size, height: size }} />;
              const future = Date.parse(day) > today;
              const count = sum(day);
              return (
                <Pressable
                  key={day}
                  accessibilityRole="button"
                  accessibilityLabel={`${date(day)}, ${counts && !future ? count : '—'} ${m('checks')}`}
                  accessibilityState={{ selected: selected === day, disabled: !counts || future }}
                  disabled={!counts || future}
                  onPress={() => setSelected(day)}
                  style={{
                    width: size,
                    height: size,
                    borderRadius: 8,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: colors[counts && !future ? Math.min(count, 4) : 0],
                    opacity: future ? 0.35 : 1,
                    borderWidth: selected === day ? 2 : 0,
                    borderColor: palette.ink,
                  }}
                >
                  {counts && !future && count > 0 && (
                    <UiText
                      strong
                      maxFontSizeMultiplier={1.3}
                      adjustsFontSizeToFit
                      numberOfLines={1}
                      style={{ fontSize: 13, color: count >= 3 ? '#fff' : palette.ink }}
                    >
                      {count}
                    </UiText>
                  )}
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
      <UiText strong style={s.muted}>
        {m('total')}: {counts ? total : '—'} {m('checks')}
      </UiText>
      <View style={s.between}>
        <UiText style={s.small}>{m('less')}</UiText>
        <View style={s.row}>
          {colors.map((color) => (
            <View
              key={color}
              style={{ width: 13, height: 13, borderRadius: 3, backgroundColor: color }}
            />
          ))}
        </View>
        <UiText style={s.small}>{m('more')}</UiText>
      </View>
      {selected && counts ? (
        <View accessibilityLiveRegion="polite" style={{ gap: 4 }}>
          <UiText>
            {date(selected)} · {sum(selected)} {m('checks')}
          </UiText>
          <UiText style={s.small}>
            {t('fixture')}: {counts[selected]?.fixture ?? 0} · {t('hardware')}:{' '}
            {counts[selected]?.hardware ?? 0}
          </UiText>
        </View>
      ) : (
        <UiText style={s.small}>{m('selectDay')}</UiText>
      )}
      <UiText style={s.small}>{m('activityHelp')}</UiText>
      <Button
        label={t('refresh')}
        disabled={busy}
        secondary
        onPress={() => setRetry((value) => value + 1)}
      />
    </View>
  );
}
