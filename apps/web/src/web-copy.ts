import { useSession } from '@refocus/shared/react';

const en = {
  patients: 'Patients',
  calendar: 'Calendar',
  notifications: 'Notifications',
  profile: 'Profile & settings',
  overview: 'Overview',
  treatment: 'Treatment',
  observations: 'Observations',
  support: 'Support & requests',
  appointments: 'Appointments',
  details: 'Patient details',
  notes: 'Patient notes',
  contacts: 'Family & emergency contacts',
  welcome: 'Welcome to your workspace.',
  loginIntro: 'Sign in to your clinician or caregiver workspace.',
  access: 'Need access? Contact your administrator.',
  showPassword: 'Show password',
  hidePassword: 'Hide password',
  tagline: 'A different frame of reference.',
  careWorkspace: 'Care workspace',
  directoryIntro: 'A shared view of the people in your care. Open a patient to see their records.',
  search: 'Search by patient name or ID',
  assigned: 'Assigned to you',
  openPatient: 'Open patient workspace',
  patientId: 'Patient ID',
  noSearch: 'No assigned patients match your search.',
  addPatient: 'Add new patient',
  onboardingPending:
    'Patient registration and assignment tools are in preparation. Contact your administrator to add a patient.',
  sharedRecords: 'Shared patient records',
  backPatients: 'All patients',
  notAssigned: 'This patient is not assigned to your account.',
  unavailablePage: 'This page is not available for your account.',
  preparation: 'In preparation',
  calendarPending:
    'Appointment scheduling is the next care-management feature. No appointment records are connected yet.',
  notificationsPending:
    'The notification inbox is not connected yet. View current requests inside each patient’s workspace.',
  treatmentPending:
    'Treatment plans and medication history need the new care-record service. No treatment records are connected yet.',
  observationsPending:
    'Clinician observations and their version history are in preparation. Patient self-reports are available below.',
  detailsPending:
    'Contact details, family contacts and patient updates are in preparation. Only the assigned identity below is currently available.',
  reportsPermission:
    'Report summaries and CSV export are currently available to assigned clinicians.',
  personal: 'Personal details',
  name: 'Full name',
  account: 'Account',
  role: 'Role',
  preferences: 'Workspace preferences',
  language: 'Interface language',
  profilePending: 'Editing personal and contact details will be available with profile management.',
  activity: 'Device check activity',
  activityIntro: '12 weeks · server receipt date (UTC)',
  activityHelp:
    'Counts show received device checks, including labelled fixtures. They do not indicate incidents or clinical severity.',
  checks: 'checks',
  less: 'Fewer',
  more: 'More',
  day: 'Selected day',
  noDay: 'Choose a day to view its count.',
  completePeriod: 'Period total',
  loadingActivity: 'Loading all checks for this period…',
  activityFailure:
    'Activity could not be loaded. Counts are unavailable until a successful refresh.',
  activityStale: 'Refresh failed. Previously loaded counts are shown.',
  refreshActivity: 'Refresh activity',
  historyLink: 'View full check history',
  menu: 'Open navigation',
  closeMenu: 'Close navigation',
  skip: 'Skip to content',
  signoutHint: 'Session kept in memory',
  currentIdentity: 'Assigned identity',
  noDetails: 'No clinical or contact details are connected yet.',
  supportIntro:
    'Patient requests and caregiver acknowledgement, together in this patient’s workspace.',
  notesIntro:
    'Patient-reported experiences, kept separate from device findings and clinician observations.',
  settingsSession:
    'This language switch applies to this session. Use Personal details & preferences above to save your preferred language. Refreshing or closing the browser requires signing in again.',
} as const;
type WebKey = keyof typeof en;
const ta: Record<WebKey, string> = {
  patients: 'நோயாளிகள்',
  calendar: 'நாட்காட்டி',
  notifications: 'அறிவிப்புகள்',
  profile: 'சுயவிவரம் மற்றும் அமைப்புகள்',
  overview: 'மேலோட்டம்',
  treatment: 'சிகிச்சை',
  observations: 'மருத்துவர் குறிப்புகள்',
  support: 'உதவி மற்றும் கோரிக்கைகள்',
  appointments: 'சந்திப்புகள்',
  details: 'நோயாளி விவரங்கள்',
  notes: 'நோயாளி குறிப்புகள்',
  contacts: 'குடும்பம் மற்றும் அவசரத் தொடர்புகள்',
  welcome: 'உங்கள் பணியிடத்திற்கு வரவேற்கிறோம்.',
  loginIntro: 'மருத்துவர் அல்லது பராமரிப்பாளர் கணக்கில் உள்நுழையுங்கள்.',
  access: 'அணுகல் வேண்டுமா? நிர்வாகியைத் தொடர்புகொள்ளுங்கள்.',
  showPassword: 'கடவுச்சொல்லைக் காட்டு',
  hidePassword: 'கடவுச்சொல்லை மறை',
  tagline: 'ஒரு புதிய பார்வை.',
  careWorkspace: 'பராமரிப்புப் பணியிடம்',
  directoryIntro: 'உங்கள் பராமரிப்பில் உள்ளவர்களின் பதிவுகளைக் காண நோயாளியைத் தேர்ந்தெடுக்கவும்.',
  search: 'நோயாளியின் பெயர் அல்லது ID மூலம் தேடுங்கள்',
  assigned: 'உங்களுக்கு ஒதுக்கப்பட்டவர்',
  openPatient: 'நோயாளி பணியிடத்தைத் திற',
  patientId: 'நோயாளி ID',
  noSearch: 'தேடலுக்குப் பொருந்தும் நோயாளிகள் இல்லை.',
  addPatient: 'புதிய நோயாளியைச் சேர்',
  onboardingPending:
    'நோயாளி பதிவு மற்றும் ஒதுக்கீட்டுக் கருவிகள் தயாரிப்பில் உள்ளன. புதிய நோயாளியைச் சேர்க்க நிர்வாகியைத் தொடர்புகொள்ளுங்கள்.',
  sharedRecords: 'பகிரப்பட்ட நோயாளி பதிவுகள்',
  backPatients: 'அனைத்து நோயாளிகள்',
  notAssigned: 'இந்த நோயாளி உங்கள் கணக்கிற்கு ஒதுக்கப்படவில்லை.',
  unavailablePage: 'இந்தப் பக்கம் உங்கள் கணக்கிற்குக் கிடைக்கவில்லை.',
  preparation: 'தயாரிப்பில் உள்ளது',
  calendarPending:
    'சந்திப்பு திட்டமிடல் அடுத்த அம்சமாகும். சந்திப்புப் பதிவுகள் இன்னும் இணைக்கப்படவில்லை.',
  notificationsPending:
    'அறிவிப்புப் பெட்டி இன்னும் இணைக்கப்படவில்லை. தற்போதைய கோரிக்கைகளை நோயாளியின் பணியிடத்தில் காணலாம்.',
  treatmentPending:
    'சிகிச்சை மற்றும் மருந்து வரலாற்றிற்குப் புதிய பராமரிப்புப் பதிவு சேவை தேவை. பதிவுகள் இன்னும் இணைக்கப்படவில்லை.',
  observationsPending:
    'மருத்துவர் குறிப்புகளும் பதிப்பு வரலாறும் தயாரிப்பில் உள்ளன. நோயாளியின் பதிவுகளை கீழே காணலாம்.',
  detailsPending:
    'தொடர்பு விவரங்கள் மற்றும் நோயாளி விவரத் திருத்தம் தயாரிப்பில் உள்ளன. ஒதுக்கப்பட்ட அடையாள விவரங்கள் மட்டுமே தற்போது உள்ளன.',
  reportsPermission:
    'அறிக்கைச் சுருக்கங்கள் மற்றும் CSV பதிவிறக்கம் ஒதுக்கப்பட்ட மருத்துவர்களுக்கு மட்டுமே தற்போது கிடைக்கும்.',
  personal: 'தனிப்பட்ட விவரங்கள்',
  name: 'முழுப் பெயர்',
  account: 'கணக்கு',
  role: 'பங்கு',
  preferences: 'பணியிட விருப்பங்கள்',
  language: 'இடைமுக மொழி',
  profilePending: 'சுயவிவர மேலாண்மையுடன் தனிப்பட்ட மற்றும் தொடர்பு விவரங்களைத் திருத்தலாம்.',
  activity: 'சாதனச் சோதனைச் செயல்பாடு',
  activityIntro: '12 வாரங்கள் · சேவையகம் பெற்ற நாள் (UTC)',
  activityHelp:
    'எண்ணிக்கைகள் மாதிரித் தரவு உட்பட பெறப்பட்ட சாதனச் சோதனைகளைக் காட்டும். இவை சம்பவங்களையோ மருத்துவத் தீவிரத்தையோ குறிக்காது.',
  checks: 'சோதனைகள்',
  less: 'குறைவு',
  more: 'அதிகம்',
  day: 'தேர்ந்தெடுத்த நாள்',
  noDay: 'எண்ணிக்கையைக் காண நாளைத் தேர்ந்தெடுக்கவும்.',
  completePeriod: 'கால மொத்தம்',
  loadingActivity: 'இந்தக் காலத்தின் அனைத்துச் சோதனைகளும் ஏற்றப்படுகின்றன…',
  activityFailure: 'செயல்பாட்டை ஏற்ற முடியவில்லை. புதுப்பித்த பின்பே எண்ணிக்கைகள் கிடைக்கும்.',
  activityStale: 'புதுப்பிக்க முடியவில்லை. முன்பு ஏற்றிய எண்ணிக்கைகள் காட்டப்படுகின்றன.',
  refreshActivity: 'செயல்பாட்டைப் புதுப்பி',
  historyLink: 'முழுச் சோதனை வரலாற்றைக் காண்க',
  menu: 'வழிசெலுத்தலைத் திற',
  closeMenu: 'வழிசெலுத்தலை மூடு',
  skip: 'உள்ளடக்கத்திற்குச் செல்',
  signoutHint: 'அமர்வு நினைவகத்தில் உள்ளது',
  currentIdentity: 'ஒதுக்கப்பட்ட அடையாளம்',
  noDetails: 'மருத்துவ அல்லது தொடர்பு விவரங்கள் இன்னும் இணைக்கப்படவில்லை.',
  supportIntro: 'இந்த நோயாளியின் கோரிக்கைகளும் பராமரிப்பாளரின் ஏற்பும் ஒரே இடத்தில்.',
  notesIntro:
    'சாதன முடிவுகள் மற்றும் மருத்துவர் குறிப்புகளிலிருந்து தனியான நோயாளி அனுபவப் பதிவுகள்.',
  settingsSession:
    'இந்த மொழி மாற்றம் இந்த அமர்விற்கு மட்டுமே. விருப்ப மொழியை மேலே உள்ள தனிப்பட்ட விவரங்களில் சேமிக்கலாம். உலாவியைப் புதுப்பித்தாலோ மூடினாலோ மீண்டும் உள்நுழைய வேண்டும்.',
};
export function useWebCopy(languageOverride?: 'en' | 'ta') {
  const { language } = useSession();
  return (key: WebKey) => ((languageOverride ?? language) === 'ta' ? ta : en)[key];
}
