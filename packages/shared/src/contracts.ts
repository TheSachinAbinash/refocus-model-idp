import { z } from 'zod';

export const observationSchema = z.enum([
  'detected',
  'not_detected',
  'uncertain',
  'unable_to_assess',
  'not_requested',
]);
const captureStatus = z.enum(['ok', 'unavailable', 'failed', 'unusable', 'not_requested']);
const milliseconds = z.number().finite().nonnegative();
const dateTime = z.iso.datetime({ offset: true });
export const userSchema = z.object({
  id: z.string(),
  username: z.string(),
  name: z.string(),
  role: z.enum(['patient', 'caregiver', 'clinician']),
});
export const loginSchema = z.object({
  access_token: z.string().min(1),
  token_type: z.literal('bearer'),
  expires_in: z.number().positive(),
  user: userSchema,
});
export const patientSchema = z.object({ id: z.string(), name: z.string() });
export const modalitySchema = z
  .object({
    capture_status: captureStatus,
    observation: observationSchema,
    score: z.number().min(0).max(1).nullable(),
    quality_flags: z.array(z.string()),
    model_version: z.string().nullable(),
    preprocessing_version: z.string().nullable(),
    window_start_uptime_ms: milliseconds.nullable(),
    window_end_uptime_ms: milliseconds.nullable(),
    inference_ms: milliseconds.nullable(),
    error_code: z.string().nullable(),
  })
  .superRefine((value, context) => {
    const unprocessed = value.capture_status !== 'ok';
    const expected =
      value.capture_status === 'not_requested' ? 'not_requested' : 'unable_to_assess';
    if (
      unprocessed &&
      (value.score !== null || value.inference_ms !== null || value.observation !== expected)
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Unprocessed input must retain its unavailable state and null model outputs',
      });
    }
    if (
      !unprocessed &&
      (!['detected', 'not_detected', 'uncertain'].includes(value.observation) ||
        value.score === null)
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Usable input requires a model observation and score',
      });
    }
  });
export const deviceCheckSchema = z.object({
  schema_version: z.literal(1),
  device_id: z.string(),
  boot_id: z.string(),
  check_id: z.string(),
  command_id: z.string().nullable(),
  origin: z.enum(['button', 'app']),
  firmware_version: z.string(),
  policy_version: z.string(),
  clock_status: z.enum(['synced', 'unsynced']),
  captured_at_utc: dateTime.nullable(),
  started_uptime_ms: milliseconds,
  completed_uptime_ms: milliseconds,
  total_latency_ms: milliseconds,
  vision: modalitySchema,
  audio: modalitySchema,
});
export const checkRecordSchema = z.object({
  record_id: z.number().int().positive(),
  patient_id: z.string(),
  received_at: dateTime,
  data_source: z.enum(['fixture', 'hardware']),
  check: deviceCheckSchema,
});
export const heartbeatSchema = z.object({
  schema_version: z.literal(1),
  device_id: z.string(),
  boot_id: z.string(),
  firmware_version: z.string(),
  uptime_ms: milliseconds,
  busy: z.boolean(),
  sensors: z.object({
    vision: z.enum(['available', 'unavailable', 'failed']),
    audio: z.enum(['available', 'unavailable', 'failed']),
  }),
  queued_results: z.number().int().nonnegative(),
  dropped_results: milliseconds,
});
export const deviceStatusSchema = z.object({
  device_id: z.string(),
  data_source: z.enum(['fixture', 'hardware']),
  connection_status: z.enum(['online', 'stale', 'never_seen']),
  last_seen_at: dateTime.nullable(),
  heartbeat: heartbeatSchema.nullable(),
});
export const patientsSchema = z.object({ items: z.array(patientSchema) });
export const devicesSchema = z.object({ items: z.array(deviceStatusSchema) });
export const historySchema = z.object({
  items: z.array(checkRecordSchema),
  next_before_id: z.number().int().positive().nullable(),
});
export type User = z.infer<typeof userSchema>;
export type Patient = z.infer<typeof patientSchema>;
export type Observation = z.infer<typeof observationSchema>;
export type ModalityResult = z.infer<typeof modalitySchema>;
export type CheckRecord = z.infer<typeof checkRecordSchema>;
export type DeviceStatus = z.infer<typeof deviceStatusSchema>;
export type HistoryPage = z.infer<typeof historySchema>;

const careBase = {
  id: z.number().int().positive(),
  patient_id: z.string(),
  request_id: z.string(),
  text: z.string(),
  check_record_id: z.number().int().positive().nullable(),
  created_at: dateTime,
};
export const noteSchema = z.object({ ...careBase, record_type: z.literal('self_report') });
export const supportSchema = z.object({
  ...careBase,
  record_type: z.literal('support_request'),
  status: z.enum(['open', 'acknowledged']),
  acknowledged_at: dateTime.nullable(),
  acknowledged_by: z.string().nullable(),
  request_type: z.enum(['check_in', 'special_request']).default('check_in'),
  urgent: z.boolean().default(false),
});
export const notesPageSchema = z.object({
  items: z.array(noteSchema),
  next_before_id: z.number().int().positive().nullable(),
});
export const supportPageSchema = z.object({
  items: z.array(supportSchema),
  next_before_id: z.number().int().positive().nullable(),
});
export const commandSchema = z.object({
  command_id: z.string(),
  request_id: z.string(),
  device_id: z.string(),
  status: z.enum(['queued', 'accepted', 'completed', 'rejected', 'expired', 'failed']),
  created_at: dateTime,
  expires_at: dateTime,
  accepted_at: dateTime.nullable(),
  finished_at: dateTime.nullable(),
  reason_code: z.string().nullable(),
  record_id: z.number().int().positive().nullable(),
  late_completion: z.boolean(),
  data_source: z.enum(['fixture', 'hardware']),
});
export const commandsSchema = z.object({ items: z.array(commandSchema) });
const observationCounts = z.partialRecord(observationSchema, z.number().int().nonnegative());
export const reportSchema = z.object({
  total: z.number().int().nonnegative(),
  vision: observationCounts,
  audio: observationCounts,
  sources: z.object({
    fixture: z.number().int().nonnegative().optional(),
    hardware: z.number().int().nonnegative().optional(),
  }),
  time_basis: z.literal('server_received'),
});
export type Note = z.infer<typeof noteSchema>;
export type SupportRequest = z.infer<typeof supportSchema>;
export type Command = z.infer<typeof commandSchema>;
export type Report = z.infer<typeof reportSchema>;
export type CheckFilters = {
  from_utc?: string;
  to_utc?: string;
  vision?: Observation;
  audio?: Observation;
  source?: 'fixture' | 'hardware';
};
export type CareSubmission = { request_id: string; text: string; check_record_id: number | null };

export const contactSchema = z.object({
  name: z.string(),
  relationship: z.string(),
  phone: z.string(),
  emergency: z.boolean(),
});
export const detailsDataSchema = z.object({
  name: z.string(),
  date_of_birth: z.iso.date().nullable(),
  phone: z.string(),
  contacts: z.array(contactSchema),
});
export const medicationSchema = z.object({
  name: z.string(),
  dose: z.string(),
  instructions: z.string(),
  status: z.enum(['active', 'stopped']),
  start_date: z.iso.date().nullable(),
  end_date: z.iso.date().nullable(),
});
export const treatmentDataSchema = z.object({
  plan: z.string(),
  medications: z.array(medicationSchema),
});
export const clinicalDataSchema = z.object({ text: z.string(), observed_at: dateTime });
export const profileDataSchema = z.object({
  name: z.string(),
  phone: z.string(),
  language: z.enum(['en', 'ta']),
  timezone: z.string(),
  reduce_motion: z.boolean().default(false),
  reduce_transparency: z.boolean().default(false),
});
const versionBase = {
  record_id: z.string(),
  version: z.number().int().nonnegative(),
  author_id: z.string().nullable(),
  author_name: z.string().nullable(),
  created_at: dateTime.nullable(),
  change_reason: z.string().nullable(),
};
export const detailsRecordSchema = z.object({ ...versionBase, data: detailsDataSchema });
export const treatmentRecordSchema = z.object({ ...versionBase, data: treatmentDataSchema });
export const clinicalRecordSchema = z.object({ ...versionBase, data: clinicalDataSchema });
export const profileRecordSchema = z.object({ ...versionBase, data: profileDataSchema });
export const caregiverDataSchema = z.object({ username: z.string().nullable() });
export const caregiverRecordSchema = z.object({ ...versionBase, data: caregiverDataSchema });
export type CaregiverData = z.infer<typeof caregiverDataSchema>;
export const appointmentDataSchema = z.object({
  title: z.string(),
  start_at: dateTime,
  end_at: dateTime,
  timezone: z.string(),
  clinician_id: z.string(),
  status: z.enum(['scheduled', 'completed', 'cancelled', 'missed']),
  notes: z.string(),
});
export const clinicalPageSchema = z.object({
  items: z.array(clinicalRecordSchema),
  next_before_id: z.number().int().positive().nullable(),
});
export const versionsPageSchema = z.object({
  items: z.array(
    z.union([
      detailsRecordSchema,
      treatmentRecordSchema,
      clinicalRecordSchema,
      z.object({ ...versionBase, data: appointmentDataSchema }),
      caregiverRecordSchema,
    ]),
  ),
  next_before_version: z.number().int().positive().nullable(),
});
export type PatientDetails = z.infer<typeof detailsDataSchema>;
export type TreatmentData = z.infer<typeof treatmentDataSchema>;
export type ClinicalData = z.infer<typeof clinicalDataSchema>;
export type ProfileData = z.infer<typeof profileDataSchema>;
export type Versioned<T> = Omit<z.infer<typeof detailsRecordSchema>, 'data'> & { data: T };
export type CareChange<T> = {
  request_id: string;
  expected_version: number;
  change_reason: string;
  data: T;
};
export type PatientRegistration = {
  request_id: string;
  username: string;
  password: string;
  details: PatientDetails;
};
export const appointmentRecordSchema = z.object({
  ...versionBase,
  data: appointmentDataSchema,
  patient_id: z.string(),
  patient_name: z.string(),
  clinician_name: z.string(),
});
export const appointmentsPageSchema = z.object({
  items: z.array(appointmentRecordSchema),
  next_after_id: z.number().int().positive().nullable(),
});
export const inboxItemSchema = z.object({
  id: z.string(),
  patient_id: z.string(),
  patient_name: z.string(),
  created_at: dateTime,
  source: z.enum(['support', 'appointment', 'care_update']),
  target: z.enum(['support', 'appointments', 'details', 'treatment', 'observations']),
  text: z.string(),
  urgent: z.boolean(),
  appointment_at: dateTime.nullable().default(null),
  appointment_status: z
    .enum(['scheduled', 'completed', 'cancelled', 'missed'])
    .nullable()
    .default(null),
  read: z.boolean(),
  important: z.boolean(),
});
export const inboxPageSchema = z.object({
  items: z.array(inboxItemSchema),
  next_cursor: z.string().nullable(),
  unread_total: z.number().int().nonnegative().default(0),
});
export type AppointmentData = z.infer<typeof appointmentDataSchema>;
export type AppointmentRecord = z.infer<typeof appointmentRecordSchema>;
export type InboxItem = z.infer<typeof inboxItemSchema>;
export type InboxFilters = {
  state: 'all' | 'unread' | 'important';
  source: 'all' | 'support' | 'appointment' | 'care_update';
  query: string;
};
export const careTeamSchema = z.object({ items: z.array(z.object({ id: z.string(), name: z.string(), role: z.enum(['clinician', 'caregiver']) })) });
export const deviceLogsSchema = z.object({ device_id: z.string(), data_source: z.enum(['fixture','hardware']), last_synced_at: dateTime.nullable(), items: z.array(z.object({ id: z.number().int().positive(), boot_id: z.string(), firmware_version: z.string(), received_at: dateTime, uptime_ms: z.number().nonnegative(), level: z.enum(['debug','info','warning','error']), message: z.string() })), next_before_id: z.number().int().positive().nullable(), retention_days: z.number().int().positive(), entry_limit: z.number().int().positive() });
export type DeviceLogs = z.infer<typeof deviceLogsSchema>;
