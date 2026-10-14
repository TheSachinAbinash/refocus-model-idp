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
