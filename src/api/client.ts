const API_URL = import.meta.env.VITE_API_URL || "http://localhost:4100";

export interface AppUser {
    id: string;
    email: string;
    displayName: string | null;
    emailVerified: boolean;
    totpEnabled: boolean;
}

export class ApiError extends Error {}

async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
    const response = await fetch(`${API_URL}${path}`, {
        credentials: "include",
        headers: { "Content-Type": "application/json", ...(options.headers || {}) },
        ...options,
    });

    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
        throw new ApiError(body?.error || "Request failed. Please try again.");
    }
    return body as T;
}

export const api = {
    signup: (data: { email: string; password: string; displayName?: string }) =>
        apiFetch<{ success: true }>("/api/auth/signup", { method: "POST", body: JSON.stringify(data) }),

    verifyEmail: (token: string) =>
        apiFetch<{ success: true }>(`/api/auth/verify-email?token=${encodeURIComponent(token)}`),

    login: (data: { email: string; password: string }) =>
        apiFetch<{ needsMfa: boolean; user?: AppUser }>("/api/auth/login", { method: "POST", body: JSON.stringify(data) }),

    verifyTotp: (code: string) =>
        apiFetch<{ success: true; user: AppUser }>("/api/auth/verify-totp", { method: "POST", body: JSON.stringify({ code }) }),

    requestPasswordReset: (email: string) =>
        apiFetch<{ success: true }>("/api/auth/request-password-reset", { method: "POST", body: JSON.stringify({ email }) }),

    resetPassword: (data: { token: string; password: string }) =>
        apiFetch<{ success: true }>("/api/auth/reset-password", { method: "POST", body: JSON.stringify(data) }),

    logout: () => apiFetch<{ success: true }>("/api/auth/logout", { method: "POST" }),

    getCurrentUser: () => apiFetch<{ user: AppUser }>("/api/auth/me"),

    updateProfile: (data: { displayName: string }) =>
        apiFetch<{ user: AppUser }>("/api/auth/profile", { method: "PUT", body: JSON.stringify(data) }),

    enrollTotp: () => apiFetch<{ qrDataUrl: string; secret: string }>("/api/auth/totp/enroll", { method: "POST" }),

    confirmTotp: (code: string) =>
        apiFetch<{ success: true }>("/api/auth/totp/confirm", { method: "POST", body: JSON.stringify({ code }) }),

    disableTotp: () => apiFetch<{ success: true }>("/api/auth/totp/disable", { method: "POST" }),
};
