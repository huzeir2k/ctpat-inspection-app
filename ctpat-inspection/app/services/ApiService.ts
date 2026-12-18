/** All communication with the CTPAT inspection backend. */

export interface ApiErrorResponse {
  success: false;
  error: {
    message: string;
    statusCode: number;
    stack?: string;
  };
}

export interface ApiSuccessResponse<T = any> {
  success: true;
  data: T;
}

export type ApiResponse<T = any> = ApiSuccessResponse<T> | ApiErrorResponse;

// Build-time default; can be overridden at runtime via setBaseUrl() (e.g. a user-configurable setting)
const DEFAULT_API_URL = (process.env.EXPO_PUBLIC_API_URL || 'http://localhost:3000').replace(/\/+$/, '');

interface RequestLogEntry {
  timestamp: string;
  method: string;
  endpoint: string;
  /** 0 when the request never got an answer. */
  status: number;
  duration: number;
}

/** Only the latest requests are kept, so a long session does not use more and more memory. */
const MAX_LOG_ENTRIES = 100;

const REQUEST_TIMEOUT_MS = 30000;

class ApiService {
  private token: string | null = null;
  private baseUrl: string = DEFAULT_API_URL;
  private requestCount = 0;
  private requestLog: RequestLogEntry[] = [];

  /** An empty token means signed out. */
  setToken(token: string): void {
    this.token = token;
  }

  isAuthenticated(): boolean {
    return Boolean(this.token);
  }

  /** Overrides the built-in server address (Settings > Advanced). */
  setBaseUrl(url: string): void {
    this.baseUrl = url.trim().replace(/\/+$/, '');
  }

  getBaseUrl(): string {
    return this.baseUrl;
  }

  getDefaultBaseUrl(): string {
    return DEFAULT_API_URL;
  }

  private logRequest(method: string, endpoint: string, status: number, duration: number): void {
    this.requestLog = [
      ...this.requestLog.slice(1 - MAX_LOG_ENTRIES),
      { timestamp: new Date().toISOString(), method, endpoint, status, duration },
    ];
  }

  private async request<T = any>(
    method: 'GET' | 'POST' | 'DELETE',
    endpoint: string,
    body?: any,
    options?: { idempotencyKey?: string }
  ): Promise<ApiResponse<T>> {
    if (!this.token) {
      return {
        success: false,
        error: {
          message: 'Not authenticated. Please sign in again.',
          statusCode: 401,
        },
      };
    }

    const url = `${this.baseUrl}${endpoint}`;
    const startTime = Date.now();

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.token}`,
        'User-Agent': 'CTPAT-Inspection-App/1.0',
      };

      if (options?.idempotencyKey) {
        headers['Idempotency-Key'] = options.idempotencyKey;
      }

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

      const response = await fetch(url, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      const duration = Date.now() - startTime;
      this.requestCount++;

      const data = await response.json();

      this.logRequest(method, endpoint, response.status, duration);

      if (!response.ok) {
        console.error(`❌ API ${method} ${endpoint} [${response.status}]:`, data.error?.message);
        return {
          success: false,
          error: data.error || {
            message: `HTTP ${response.status}: ${response.statusText}`,
            statusCode: response.status,
          },
        };
      }

      return data;
    } catch (error: any) {
      console.error(`❌ API ${method} ${endpoint} error:`, error.message);
      this.logRequest(method, endpoint, 0, Date.now() - startTime);

      return {
        success: false,
        error: {
          message: error.message || 'Network error',
          statusCode: 0,
        },
      };
    }
  }

  /**
   * Submit a completed inspection. The server validates it, builds the PDF and stores both.
   * Reusing the same idempotency key makes retries safe (no duplicate records).
   */
  async createInspection(submission: object, idempotencyKey: string): Promise<ApiResponse<any>> {
    return this.request('POST', '/api/inspections', submission, { idempotencyKey });
  }

  /** The signed-in user's inspections, newest first. */
  async getInspections(filters?: {
    page?: number;
    limit?: number;
    formId?: string;
  }): Promise<ApiResponse<any>> {
    const params = new URLSearchParams();

    if (filters?.page) params.append('page', filters.page.toString());
    if (filters?.limit) params.append('limit', filters.limit.toString());
    if (filters?.formId) params.append('formId', filters.formId);

    const query = params.toString() ? `?${params.toString()}` : '';
    return this.request('GET', `/api/inspections${query}`);
  }

  async deleteInspection(id: string): Promise<ApiResponse<any>> {
    return this.request('DELETE', `/api/inspections/${encodeURIComponent(id)}`);
  }

  /**
   * Report that the signed-in user just changed their password. The server emails the user
   * and the administrator. (Supabase changes the password; the server never sees it.)
   */
  async notifyPasswordChanged(): Promise<ApiResponse<any>> {
    return this.request('POST', '/api/account/password-changed');
  }

  async getStatistics(): Promise<ApiResponse<any>> {
    return this.request('GET', '/api/inspections/stats/summary');
  }

  /** Renders a PDF from the data entered so far (nothing is saved). */
  async previewPdf(submission: object): Promise<ArrayBuffer> {
    return this.requestPdf('POST', '/api/inspections/preview', submission);
  }

  async getInspectionPdf(id: string): Promise<ArrayBuffer> {
    return this.requestPdf('GET', `/api/inspections/${encodeURIComponent(id)}/pdf`);
  }

  /** PDFs are binary, so they must never be read as text. */
  private async requestPdf(method: 'GET' | 'POST', endpoint: string, body?: object): Promise<ArrayBuffer> {
    if (!this.token) {
      throw new Error('Not authenticated. Please sign in again.');
    }

    const response = await fetch(`${this.baseUrl}${endpoint}`, {
      method,
      headers: {
        Authorization: `Bearer ${this.token}`,
        ...(body && { 'Content-Type': 'application/json' }),
      },
      body: body ? JSON.stringify(body) : undefined,
    });

    if (!response.ok) {
      const data = await response.json().catch(() => null);
      throw new Error(data?.error?.message || `Request failed (HTTP ${response.status})`);
    }
    return response.arrayBuffer();
  }

  /**
   * Whether the server answers. Uses /api/status, not /health: ad blockers often block
   * addresses containing "health". Gives up after `timeoutMs` (a sleeping Render server can
   * take most of a minute to wake up).
   */
  async healthCheck(timeoutMs = 15000): Promise<boolean> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(`${this.baseUrl}/api/status`, { method: 'GET', signal: controller.signal });
      return response.ok;
    } catch (error) {
      console.warn('Server not reachable:', error instanceof Error ? error.message : error);
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  getRequestStats() {
    return {
      totalRequests: this.requestCount,
      totalLogs: this.requestLog.length,
      avgDuration: this.requestLog.length > 0
        ? Math.round(
            this.requestLog.reduce((sum, log) => sum + log.duration, 0) /
              this.requestLog.length
          )
        : 0,
    };
  }

  clearLogs(): void {
    this.requestLog = [];
  }

  exportLogs(): string {
    return JSON.stringify(this.requestLog, null, 2);
  }
}

export default new ApiService();
