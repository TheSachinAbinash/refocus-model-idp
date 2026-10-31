import { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type TextProps,
  type ViewStyle,
} from 'react-native';
import Svg, { Circle, Rect } from 'react-native-svg';
import { Check, Radio, TriangleAlert } from 'lucide-react-native';
import { useSession } from '@refocus/shared/react';

export const palette = {
  background: '#f5f6ef',
  surface: '#fffefb',
  cream: '#f2ecdc',
  ink: '#253e33',
  muted: '#657465',
  forest: '#285d46',
  sage: '#87a96d',
  soft: '#e6efde',
  line: '#dde5d9',
  amber: '#b08529',
  red: '#b65b4a',
};
const copy = {
  reviewPreferences: ['Review preferences', 'விருப்பங்களைச் சரிபார்'],
  editPreferences: ['Edit preferences', 'விருப்பங்களைத் திருத்து'],
  latestSaved: ['Latest saved preferences', 'சமீபத்தில் சேமித்த விருப்பங்கள்'],
  useDraft: ['Keep my draft after review', 'சரிபார்த்த பின் என் வரைவை வைத்திரு'],
  discard: ['Discard draft', 'வரைவை நீக்கு'],
  activeMedication: ['Active', 'பயன்பாட்டில் உள்ளது'],
  stoppedMedication: ['Stopped', 'நிறுத்தப்பட்டது'],
  home: ['Home', 'முகப்பு'],
  history: ['History', 'வரலாறு'],
  notes: ['Notes', 'குறிப்புகள்'],
  support: ['Support', 'உதவி'],
  profile: ['Profile', 'சுயவிவரம்'],
  welcome: ['Welcome back.', 'மீண்டும் வரவேற்கிறோம்.'],
  loginIntro: ['A quiet place to check in.', 'நலம் அறிய ஓர் அமைதியான இடம்.'],
  loginHelp: ['Sign in with your patient account.', 'நோயாளி கணக்கில் உள்நுழையுங்கள்.'],
  access: [
    'Need access? Contact your care team.',
    'அணுகல் வேண்டுமா? பராமரிப்புக் குழுவைத் தொடர்புகொள்ளுங்கள்.',
  ],
  showPassword: ['Show password', 'கடவுச்சொல்லைக் காட்டு'],
  hidePassword: ['Hide password', 'கடவுச்சொல்லை மறை'],
  connectionSettings: ['Connection settings', 'இணைப்பு அமைப்புகள்'],
  connected: ['Connected', 'இணைக்கப்பட்டுள்ளது'],
  deviceReady: ['Device ready', 'சாதனம் தயார்'],
  checking: ['Check in progress', 'சோதனை நடைபெறுகிறது'],
  connecting: ['Connecting…', 'இணைக்கிறது…'],
  unavailable: ['Device unavailable', 'சாதனம் கிடைக்கவில்லை'],
  appLost: ['App connection lost', 'செயலி இணைப்பு துண்டிக்கப்பட்டது'],
  ringHelp: [
    'Connection activity, not measured completion.',
    'இணைப்புச் செயல்பாடு; அளவிடப்பட்ட நிறைவு அல்ல.',
  ],
  check: ['Request a check', 'சோதனையைக் கோரு'],
  device: ['Your device', 'உங்கள் சாதனம்'],
  details: ['Check details', 'சோதனை விவரங்கள்'],
  fullHistory: ['View full history', 'முழு வரலாற்றைக் காண்க'],
  recent: ['Three recent checks', 'மூன்று சமீபத்திய சோதனைகள்'],
  activity: ['Device check activity', 'சாதனச் சோதனைச் செயல்பாடு'],
  period: ['Monthly activity · UTC receipt date', 'மாதச் செயல்பாடு · UTC பெற்ற நாள்'],
  previousMonth: ['Previous month', 'முந்தைய மாதம்'],
  nextMonth: ['Next month', 'அடுத்த மாதம்'],
  opaqueDock: [
    'Navigation uses a consistent cream background.',
    'வழிசெலுத்தல் ஒரே கிரீம் நிறப் பின்னணியைப் பயன்படுத்துகிறது.',
  ],
  activityHelp: [
    'Counts show device use, including labelled fixtures. They do not indicate incidents or severity.',
    'எண்ணிக்கைகள் மாதிரித் தரவு உட்பட சாதனப் பயன்பாட்டைக் காட்டும். இவை சம்பவங்களையோ தீவிரத்தையோ குறிக்காது.',
  ],
  total: ['Period total', 'கால மொத்தம்'],
  checks: ['checks', 'சோதனைகள்'],
  less: ['Fewer', 'குறைவு'],
  more: ['More', 'அதிகம்'],
  selectDay: ['Choose a day to see its count.', 'எண்ணிக்கையைக் காண நாளைத் தேர்ந்தெடுக்கவும்.'],
  activityUnavailable: [
    'Activity counts are unavailable. Try refreshing.',
    'செயல்பாட்டு எண்ணிக்கைகள் கிடைக்கவில்லை. புதுப்பிக்கவும்.',
  ],
  newNote: ['Write a note', 'குறிப்பை எழுது'],
  newRequest: ['New request', 'புதிய கோரிக்கை'],
  requestType: ['Request type', 'கோரிக்கை வகை'],
  urgent: ['Mark urgent for my care team', 'பராமரிப்புக் குழுவிற்கு அவசரமாகக் குறி'],
  linkLatest: ['Link the latest check', 'சமீபத்திய சோதனையுடன் இணை'],
  back: ['Back', 'பின்செல்'],
  personal: ['Personal details', 'தனிப்பட்ட விவரங்கள்'],
  careTeam: ['Care team & care records', 'பராமரிப்புக் குழு மற்றும் பதிவுகள்'],
  appointments: ['Appointments', 'சந்திப்புகள்'],
  appointmentIntro: [
    'Appointments arranged by your clinician. Refresh to see changes.',
    'மருத்துவர் ஏற்பாடு செய்த சந்திப்புகள். மாற்றங்களைக் காணப் புதுப்பியுங்கள்.',
  ],
  upcomingAppointments: ['Upcoming', 'வரவிருப்பவை'],
  recentAppointments: ['Recent 90 days', 'கடந்த 90 நாட்கள்'],
  appointmentUpcomingWindow: [
    'Next 365 days, including ongoing and cancelled appointments.',
    'அடுத்த 365 நாட்கள்; நடைபெறும் மற்றும் ரத்து செய்யப்பட்ட சந்திப்புகள் உட்பட.',
  ],
  appointmentRecentWindow: [
    'Appointments that ended in the last 90 days.',
    'கடந்த 90 நாட்களில் முடிவடைந்த சந்திப்புகள்.',
  ],
  appointmentTimezone: [
    'Times shown in your phone’s timezone',
    'உங்கள் கைபேசியின் நேர மண்டலத்தில் காட்டப்படும் நேரம்',
  ],
  appointmentDetails: ['Session details', 'சந்திப்பு விவரங்கள்'],
  noAppointments: ['No appointments in this period.', 'இந்தக் காலப்பகுதியில் சந்திப்புகள் இல்லை.'],
  scheduled: ['Scheduled', 'திட்டமிடப்பட்டது'],
  cancelled: ['Cancelled', 'ரத்து செய்யப்பட்டது'],
  completed: ['Completed', 'முடிவடைந்தது'],
  missed: ['Missed', 'தவறவிடப்பட்டது'],
  contacts: ['Family & emergency contacts', 'குடும்பம் மற்றும் அவசரத் தொடர்புகள்'],
  appearance: ['Appearance & language', 'தோற்றம் மற்றும் மொழி'],
  privacy: ['Privacy & shared records', 'தனியுரிமை மற்றும் பகிரப்பட்ட பதிவுகள்'],
  logs: ['Logs', 'சாதனப் பதிவுகள்'],
  troubleshooting: ['Development & troubleshooting', 'மேம்பாடு மற்றும் பிழைநீக்கம்'],
  phone: ['Phone number', 'தொலைபேசி எண்'],
  name: ['Full name', 'முழுப் பெயர்'],
  timezone: ['Timezone', 'நேர மண்டலம்'],
  save: ['Save preferences', 'விருப்பங்களைச் சேமி'],
  saved: ['Preferences saved.', 'விருப்பங்கள் சேமிக்கப்பட்டன.'],
  language: ['Preferred language', 'விருப்ப மொழி'],
  reduceMotion: ['Reduce motion', 'அசைவைக் குறை'],
  solidDock: ['Solid navigation background', 'ஒளிபுகா வழிசெலுத்தல் பின்னணி'],
  privacyText: [
    'Your assigned care team can view your device checks, notes and requests. Device findings, self-reports and clinician records stay distinct. Sessions remain in memory and end when the app closes.',
    'ஒதுக்கப்பட்ட பராமரிப்புக் குழு சாதனச் சோதனைகள், குறிப்புகள் மற்றும் கோரிக்கைகளைக் காணலாம். சாதன முடிவுகள், சுயப் பதிவுகள் மற்றும் மருத்துவர் பதிவுகள் தனித்தனியாக உள்ளன. செயலியை மூடும்போது அமர்வு முடியும்.',
  ],
  noCareRecords: [
    'No care records have been added yet.',
    'பராமரிப்புப் பதிவுகள் இன்னும் சேர்க்கப்படவில்லை.',
  ],
  treatment: ['Recorded treatment plan', 'பதிவு செய்யப்பட்ட சிகிச்சைத் திட்டம்'],
  medications: ['Recorded medication instructions', 'பதிவு செய்யப்பட்ட மருந்து வழிமுறைகள்'],
  noContacts: ['No contacts have been added yet.', 'தொடர்புகள் இன்னும் சேர்க்கப்படவில்லை.'],
  emergency: ['Emergency contact', 'அவசரத் தொடர்பு'],
  call: ['Open phone dialler', 'அழைப்புத் திரையைத் திற'],
  cachedLogs: ['Stored device log copy', 'சேமிக்கப்பட்ட சாதனப் பதிவு நகல்'],
  lastSync: ['Last synced', 'கடைசியாக ஒத்திசைக்கப்பட்டது'],
  noLogs: [
    'No stored logs are available for this device.',
    'இந்தச் சாதனத்திற்கான சேமித்த பதிவுகள் கிடைக்கவில்லை.',
  ],
  logRetention: [
    'Up to 1,000 entries per device from the last 7 days. Stored logs can be read while the external device is unavailable.',
    'கடந்த 7 நாட்களின் அதிகபட்சம் 1,000 பதிவுகள் சேமிக்கப்படும். வெளிச் சாதனம் கிடைக்காதபோதும் சேமித்த பதிவுகளைப் படிக்கலாம்.',
  ],
  fixtureLogs: ['Development fixture logs', 'மேம்பாட்டு மாதிரிப் பதிவுகள்'],
  olderLogs: ['Load older logs', 'பழைய பதிவுகளை ஏற்று'],
  allLevels: ['All levels', 'அனைத்து நிலைகள்'],
  logSearch: ['Search stored log messages', 'சேமிக்கப்பட்ட பதிவுகளைத் தேடு'],
} as const;
export function useMobileCopy() {
  const { language } = useSession();
  return (key: keyof typeof copy) => copy[key][language === 'ta' ? 1 : 0];
}
export function UiText({ strong = false, style, ...props }: TextProps & { strong?: boolean }) {
  const { language } = useSession();
  return (
    <Text
      {...props}
      style={[
        {
          color: palette.ink,
          fontSize: 15,
          lineHeight: language === 'ta' ? 26 : 23,
          fontFamily:
            language === 'ta' ? (strong ? 'TamilBold' : 'Tamil') : strong ? 'NunitoBold' : 'Nunito',
        },
        style,
      ]}
    />
  );
}
export function Button({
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
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        s.button,
        secondary && s.secondary,
        (pressed || disabled) && { opacity: 0.55 },
      ]}
    >
      <UiText strong style={{ color: secondary ? palette.forest : '#fffefb', textAlign: 'center' }}>
        {label}
      </UiText>
    </Pressable>
  );
}
export function Message({ children }: { children: string }) {
  return (
    <UiText accessibilityRole="alert" accessibilityLiveRegion="polite" style={s.message}>
      {children}
    </UiText>
  );
}
export function Brand({ reversed = false }: { reversed?: boolean }) {
  return (
    <View accessible accessibilityLabel="re:Focus" style={s.brand}>
      <Svg width={36} height={36} viewBox="0 0 128 128">
        <Rect
          x={19}
          y={19}
          width={61}
          height={61}
          rx={21}
          stroke={reversed ? '#f7f3e5' : palette.forest}
          strokeWidth={8}
          fill="none"
        />
        <Rect
          x={48}
          y={48}
          width={61}
          height={61}
          rx={21}
          stroke={reversed ? '#bdd3a8' : palette.sage}
          strokeWidth={8}
          fill="none"
        />
      </Svg>
      <Text
        allowFontScaling={false}
        style={{
          fontFamily: 'Manrope',
          fontSize: 27,
          letterSpacing: -1,
          color: reversed ? palette.cream : palette.forest,
        }}
      >
        re<Text style={{ color: reversed ? '#bdd3a8' : palette.sage }}>:</Text>
        <Text style={{ fontFamily: 'ManropeBold' }}>Focus</Text>
      </Text>
    </View>
  );
}
export function LanguagePicker() {
  const { language, setLanguage } = useSession();
  return (
    <View style={s.languages}>
      {(['en', 'ta'] as const).map((code) => (
        <Pressable
          key={code}
          accessibilityRole="button"
          accessibilityState={{ selected: language === code }}
          onPress={() => setLanguage(code)}
          style={[s.language, language === code && { backgroundColor: palette.surface }]}
        >
          <UiText strong style={{ fontSize: 13, color: palette.forest }}>
            {code === 'en' ? 'EN' : 'தமிழ்'}
          </UiText>
        </Pressable>
      ))}
    </View>
  );
}
export function useKeyboardVisible() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const a = Keyboard.addListener('keyboardDidShow', () => setVisible(true));
    const b = Keyboard.addListener('keyboardDidHide', () => setVisible(false));
    return () => {
      a.remove();
      b.remove();
    };
  }, []);
  return visible;
}
export function useAccessibilityPreferences() {
  const [motion, setMotion] = useState(false);
  const [transparency, setTransparency] = useState(false);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled()
      .then(setMotion)
      .catch(() => {});
    void AccessibilityInfo.isReduceTransparencyEnabled()
      .then(setTransparency)
      .catch(() => {});
    const a = AccessibilityInfo.addEventListener('reduceMotionChanged', setMotion);
    const b = AccessibilityInfo.addEventListener('reduceTransparencyChanged', setTransparency);
    return () => {
      a.remove();
      b.remove();
    };
  }, []);
  return { motion, transparency };
}
export type RingState = 'ready' | 'checking' | 'connecting' | 'unavailable' | 'appLost';
const AnimatedCircle = Animated.createAnimatedComponent(Circle);
export function StatusRing({
  state,
  compact = false,
  reduceMotion = false,
  onPress,
}: {
  state: RingState;
  compact?: boolean;
  reduceMotion?: boolean;
  onPress?: () => void;
}) {
  const m = useMobileCopy();
  const { fontScale } = useWindowDimensions();
  const progress = useRef(new Animated.Value(0)).current;
  const working = state === 'checking' || state === 'connecting';
  useEffect(() => {
    progress.setValue(0);
    if (!working || reduceMotion) return;
    const animation = Animated.loop(
      Animated.timing(progress, {
        toValue: 1,
        duration: 4200,
        useNativeDriver: false,
        isInteraction: false,
      }),
    );
    animation.start();
    return () => animation.stop();
  }, [working, reduceMotion, progress]);
  const size = compact ? 42 : 270;
  const radius = compact ? 17 : 119;
  const perimeter = 2 * Math.PI * radius;
  const color =
    state === 'appLost' ? palette.amber : state === 'unavailable' ? palette.red : palette.forest;
  const label = m(state === 'ready' ? 'connected' : state);
  const ring = (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg
        width={size}
        height={size}
        style={StyleSheet.absoluteFill}
        viewBox={`0 0 ${size} ${size}`}
      >
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={palette.line}
          strokeWidth={compact ? 4 : 11}
          fill="none"
        />
        <AnimatedCircle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={color}
          strokeWidth={compact ? 4 : 11}
          fill="none"
          strokeLinecap="round"
          rotation={-90}
          origin={`${size / 2},${size / 2}`}
          strokeDasharray={[perimeter, perimeter]}
          strokeDashoffset={
            working
              ? reduceMotion
                ? perimeter * 0.55
                : progress.interpolate({
                    inputRange: [0, 1],
                    outputRange: [perimeter * 0.97, perimeter * 0.07],
                  })
              : 0
          }
        />
      </Svg>
      {compact ? (
        state === 'ready' ? (
          <Check color={color} size={18} />
        ) : (
          <Radio color={color} size={17} />
        )
      ) : (
        <View style={{ width: 195, alignItems: 'center', gap: 8 }}>
          <Radio color={color} size={26} />
          <UiText
            strong
            maxFontSizeMultiplier={1.3}
            style={{ fontSize: 25, lineHeight: 36, textAlign: 'center', color }}
          >
            {label}
          </UiText>
          {state === 'ready' && (
            <UiText
              maxFontSizeMultiplier={1.3}
              style={{ color: palette.muted, textAlign: 'center' }}
            >
              {m('deviceReady')}
            </UiText>
          )}
        </View>
      )}
    </View>
  );
  if (compact)
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={onPress}
        style={s.compactStatus}
      >
        {ring}
        <UiText strong style={{ color, fontSize: 12, lineHeight: 19, flexShrink: 1 }}>
          {label}
        </UiText>
      </Pressable>
    );
  return (
    <View
      accessible
      accessibilityLabel={`${label}${working ? '. ' + m('ringHelp') : ''}`}
      style={s.largeRing}
    >
      {ring}
      {fontScale > 1.3 && (
        <UiText strong style={{ textAlign: 'center', color, marginTop: 10 }}>
          {label}
          {state === 'ready' ? ' · ' + m('deviceReady') : ''}
        </UiText>
      )}
    </View>
  );
}
export const s = StyleSheet.create({
  flex: { flex: 1 },
  page: { padding: 22, gap: 20 },
  card: {
    padding: 20,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: palette.line,
    backgroundColor: palette.surface,
    gap: 14,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  heading: { fontSize: 29, lineHeight: 42 },
  title: { fontSize: 19, lineHeight: 30 },
  muted: { color: palette.muted, fontSize: 13, lineHeight: 22 },
  small: { fontSize: 11, lineHeight: 20, color: palette.muted },
  input: {
    backgroundColor: palette.surface,
    color: palette.ink,
    borderWidth: 1,
    borderColor: palette.line,
    borderRadius: 14,
    minHeight: 54,
    paddingHorizontal: 15,
    paddingVertical: 12,
    fontSize: 16,
    fontFamily: 'Nunito',
  },
  button: {
    minHeight: 54,
    borderRadius: 28,
    backgroundColor: palette.forest,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  secondary: { backgroundColor: palette.soft },
  message: {
    backgroundColor: '#f7ecda',
    color: '#795a27',
    padding: 13,
    borderRadius: 13,
    fontSize: 13,
    lineHeight: 23,
  },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  languages: { flexDirection: 'row', padding: 3, backgroundColor: '#e9eee2', borderRadius: 13 },
  language: { paddingHorizontal: 11, minHeight: 40, justifyContent: 'center', borderRadius: 10 },
  compactStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    flex: 1,
    maxWidth: 245,
    minHeight: 48,
  },
  largeRing: { alignItems: 'center', paddingVertical: 12 },
  divider: { borderTopWidth: 1, borderTopColor: palette.line, paddingTop: 14, gap: 8 },
  badge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 13,
    backgroundColor: palette.soft,
  },
  hidden: { display: 'none' },
  avatar: {
    width: 46,
    height: 46,
    borderRadius: 22,
    backgroundColor: palette.soft,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
