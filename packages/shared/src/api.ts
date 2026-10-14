import { z } from 'zod';
import { devicesSchema, historySchema, loginSchema, patientsSchema, userSchema } from './contracts';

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
  async devices(patientId: string) {
    return (await this.request(`/patients/${encodeURIComponent(patientId)}/devices`, devicesSchema))
      .items;
  }
  history(patientId: string, beforeId?: number) {
    const query = new URLSearchParams({ limit: '20' });
    if (beforeId !== undefined) query.set('before_id', String(beforeId));
    return this.request(
      `/patients/${encodeURIComponent(patientId)}/checks?${query}`,
      historySchema,
    );
  }
}
