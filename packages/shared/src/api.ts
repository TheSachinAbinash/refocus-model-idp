import { z } from 'zod';
import {
  commandsSchema,
  commandSchema,
  devicesSchema,
  historySchema,
  loginSchema,
  noteSchema,
  notesPageSchema,
  patientsSchema,
  reportSchema,
  supportSchema,
  supportPageSchema,
  userSchema,
  patientSchema,
  detailsRecordSchema,
  treatmentRecordSchema,
  clinicalRecordSchema,
  clinicalPageSchema,
  profileRecordSchema,
  versionsPageSchema,
  careTeamSchema,
  deviceLogsSchema,
  caregiverRecordSchema,
  type CaregiverData,
  appointmentRecordSchema,
  appointmentsPageSchema,
  inboxPageSchema,
  type AppointmentData,
  type InboxFilters,
  type PatientRegistration,
  type PatientDetails,
  type TreatmentData,
  type ClinicalData,
  type ProfileData,
  type CareChange,
  type CareSubmission,
  type CheckFilters,
} from './contracts';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly kind: 'http' | 'network' | 'contract',
  ) {
    super(kind === 'http' ? `API request failed (${status})` : `API ${kind} error`);
  }
}

// Fetch injection allows the same client to run on browsers, React Native and contract tests.
export class ApiClient {
  private token: string | null = null;
  readonly baseUrl: string;
  constructor(
    baseUrl: string,
    private readonly fetcher: typeof fetch = (input, init) => fetch(input, init),
  ) {
    const url = new URL(baseUrl);
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    ) {
      throw new Error('Provide an HTTP(S) server URL without credentials, query or fragment');
    }
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }
  clearSession() {
    this.token = null;
  }
  private async request<T>(
    path: string,
    schema: z.ZodType<T> | null,
    body?: unknown,
    anonymous = false,
    format: 'json' | 'text' = 'json',
  ): Promise<T> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (!anonymous && this.token) headers.Authorization = `Bearer ${this.token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);
    let response: Response;
    try {
      response = await this.fetcher(`${this.baseUrl}/api/v1${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
      if (!response.ok) throw new ApiError(response.status, 'http');
      if (format === 'text') return (await response.text()) as T;
      if (schema === null) return undefined as T;
      const parsed = schema.safeParse(await response.json());
      if (!parsed.success) throw new ApiError(0, 'contract');
      return parsed.data;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (error instanceof SyntaxError) throw new ApiError(0, 'contract');
      throw new ApiError(0, 'network');
    } finally {
      clearTimeout(timeout);
    }
  }
  async login(username: string, password: string) {
    const result = await this.request('/auth/login', loginSchema, { username, password }, true);
    this.token = result.access_token;
    return result.user;
  }
  async logout() {
    const pending = this.request('/auth/logout', null, {});
    this.clearSession();
    await pending;
  }
  me() {
    return this.request('/auth/me', userSchema);
  }
  async patients() {
    return (await this.request('/patients', patientsSchema)).items;
  }
  registerPatient(body: PatientRegistration) {
    return this.request('/patients', patientSchema, body);
  }
  careTeam(patientId: string) {
    return this.request(`/patients/${encodeURIComponent(patientId)}/care-team`, careTeamSchema);
  }
  deviceLogs(patientId: string, deviceId: string, before?: number) {
    return this.request(
      `/patients/${encodeURIComponent(patientId)}/devices/${encodeURIComponent(deviceId)}/logs${before ? `?before_id=${before}` : ''}`,
      deviceLogsSchema,
    );
  }
  caregiverAssignment(patientId: string) {
    return this.request(
      `/patients/${encodeURIComponent(patientId)}/caregiver`,
      caregiverRecordSchema,
    );
  }
  saveCaregiverAssignment(patientId: string, body: CareChange<CaregiverData>) {
    return this.request(
      `/patients/${encodeURIComponent(patientId)}/caregiver`,
      caregiverRecordSchema,
      body,
    );
  }
  appointments(from: string, through: string, patientId?: string, after?: number) {
    const query = new URLSearchParams({ from_utc: from, to_utc: through });
    if (patientId) query.set('patient_id', patientId);
    if (after) query.set('after_id', String(after));
    return this.request(`/appointments?${query}`, appointmentsPageSchema);
  }
  appointment(patientId: string, recordId: string) {
    return this.request(
      `/patients/${encodeURIComponent(patientId)}/appointments/${encodeURIComponent(recordId)}`,
      appointmentRecordSchema,
    );
  }
  patientAppointments(patientId: string, from: string, through: string, after?: number) {
    const query = new URLSearchParams({ from_utc: from, to_utc: through });
    if (after !== undefined) query.set('after_id', String(after));
    return this.request(
      `/patients/${encodeURIComponent(patientId)}/appointments?${query}`,
      appointmentsPageSchema,
    );
  }
  saveAppointment(patientId: string, recordId: string, body: CareChange<AppointmentData>) {
    return this.request(
      `/patients/${encodeURIComponent(patientId)}/appointments/${encodeURIComponent(recordId)}`,
      appointmentRecordSchema,
      body,
    );
  }
  notifications(filters: InboxFilters, cursor?: string, limit = 40) {
    const query = new URLSearchParams(filters);
    query.set('limit', String(limit));
    if (cursor) query.set('cursor', cursor);
    return this.request(`/notifications?${query}`, inboxPageSchema);
  }
  updateNotifications(ids: string[], action: { read?: boolean; important?: boolean }) {
    return this.request(
      '/notifications/state',
      z.object({ updated: z.number().int().nonnegative() }),
      { ids, ...action },
    );
  }
  details(patientId: string) {
    return this.request(`/patients/${encodeURIComponent(patientId)}/details`, detailsRecordSchema);
  }
  saveDetails(patientId: string, body: CareChange<PatientDetails>) {
    return this.request(
      `/patients/${encodeURIComponent(patientId)}/details`,
      detailsRecordSchema,
      body,
    );
  }
  treatment(patientId: string) {
    return this.request(
      `/patients/${encodeURIComponent(patientId)}/treatment`,
      treatmentRecordSchema,
    );
  }
  saveTreatment(patientId: string, body: CareChange<TreatmentData>) {
    return this.request(
      `/patients/${encodeURIComponent(patientId)}/treatment`,
      treatmentRecordSchema,
      body,
    );
  }
  clinicalObservations(patientId: string, before?: number) {
    return this.request(
      `/patients/${encodeURIComponent(patientId)}/clinical-observations${before ? `?before_id=${before}` : ''}`,
      clinicalPageSchema,
    );
  }
  clinicalObservation(patientId: string, recordId: string) {
    return this.request(
      `/patients/${encodeURIComponent(patientId)}/clinical-observations/${encodeURIComponent(recordId)}`,
      clinicalRecordSchema,
    );
  }
  saveClinicalObservation(patientId: string, recordId: string, body: CareChange<ClinicalData>) {
    return this.request(
      `/patients/${encodeURIComponent(patientId)}/clinical-observations/${encodeURIComponent(recordId)}`,
      clinicalRecordSchema,
      body,
    );
  }
  careVersions(
    patientId: string,
    kind: 'details' | 'treatment' | 'observation' | 'appointment' | 'caregiver',
    recordId = 'current',
    before?: number,
  ) {
    return this.request(
      `/patients/${encodeURIComponent(patientId)}/versions/${kind}/${encodeURIComponent(recordId)}${before ? `?before_version=${before}` : ''}`,
      versionsPageSchema,
    );
  }
  profile() {
    return this.request('/profile', profileRecordSchema);
  }
  saveProfile(body: CareChange<ProfileData>) {
    return this.request('/profile', profileRecordSchema, body);
  }
  async devices(patientId: string) {
    return (await this.request(`/patients/${encodeURIComponent(patientId)}/devices`, devicesSchema))
      .items;
  }
  history(patientId: string, beforeId?: number, filters: CheckFilters = {}) {
    const query = new URLSearchParams({ limit: '20' });
    for (const [key, value] of Object.entries(filters)) if (value) query.set(key, value);
    if (beforeId !== undefined) query.set('before_id', String(beforeId));
    return this.request(
      `/patients/${encodeURIComponent(patientId)}/checks?${query}`,
      historySchema,
    );
  }
  notes(patientId: string, beforeId?: number) {
    return this.request(
      `/patients/${encodeURIComponent(patientId)}/notes${beforeId ? `?before_id=${beforeId}` : ''}`,
      notesPageSchema,
    );
  }
  support(patientId: string, beforeId?: number) {
    return this.request(
      `/patients/${encodeURIComponent(patientId)}/support${beforeId ? `?before_id=${beforeId}` : ''}`,
      supportPageSchema,
    );
  }
  createNote(patientId: string, body: CareSubmission) {
    return this.request(`/patients/${encodeURIComponent(patientId)}/notes`, noteSchema, body);
  }
  createSupport(
    patientId: string,
    body: CareSubmission & { request_type?: 'check_in' | 'special_request'; urgent?: boolean },
  ) {
    return this.request(`/patients/${encodeURIComponent(patientId)}/support`, supportSchema, body);
  }
  acknowledgeSupport(patientId: string, requestId: number) {
    return this.request(
      `/patients/${encodeURIComponent(patientId)}/support/${requestId}/ack`,
      supportSchema,
      {},
    );
  }
  async commands(patientId: string) {
    return (
      await this.request(`/patients/${encodeURIComponent(patientId)}/commands`, commandsSchema)
    ).items;
  }
  createCommand(patientId: string, deviceId: string, requestId: string) {
    return this.request(`/patients/${encodeURIComponent(patientId)}/commands`, commandSchema, {
      device_id: deviceId,
      request_id: requestId,
    });
  }
  report(patientId: string, filters: CheckFilters = {}) {
    return this.request(
      `/patients/${encodeURIComponent(patientId)}/report?${new URLSearchParams(filters as Record<string, string>)}`,
      reportSchema,
    );
  }
  exportCsv(patientId: string, filters: CheckFilters = {}) {
    return this.request<string>(
      `/patients/${encodeURIComponent(patientId)}/checks.csv?${new URLSearchParams(filters as Record<string, string>)}`,
      null,
      undefined,
      false,
      'text',
    );
  }
}
