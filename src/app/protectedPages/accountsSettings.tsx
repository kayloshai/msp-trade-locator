import { useState, useEffect } from "react";
import { useAuth } from "../auth/proctectedRoute";
import { api, ApiError } from "../../api/client";
import { TextInput } from "../../design-system/inputs/TextInput";
import { useNavigate } from "react-router-dom";

export const AccountSettings = () => {
    const { user, refreshUser } = useAuth();
    const [displayName, setDisplayName] = useState("");
    const [loading, setLoading] = useState(true);
    const [success, setSuccess] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const navigate = useNavigate();

    const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
    const [totpSecret, setTotpSecret] = useState<string | null>(null);
    const [totpCode, setTotpCode] = useState("");
    const [totpError, setTotpError] = useState<string | null>(null);
    const [totpBusy, setTotpBusy] = useState(false);

    useEffect(() => {
        if (user) {
            setDisplayName(user.displayName || "");
            setLoading(false);
        }
    }, [user]);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError(null);
        setSuccess(null);
        try {
            await api.updateProfile({ displayName });
            await refreshUser();
            setSuccess("Profile updated!");
            setTimeout(() => {
                navigate("/");
            }, 1200); // Show success for 1.2s before redirecting
        } catch (err) {
            setError(err instanceof ApiError ? err.message : "Failed to update profile.");
        }
    };

    const handleEnrollTotp = async () => {
        setTotpError(null);
        setTotpBusy(true);
        try {
            const { qrDataUrl: qr, secret } = await api.enrollTotp();
            setQrDataUrl(qr);
            setTotpSecret(secret);
        } catch (err) {
            setTotpError(err instanceof ApiError ? err.message : "Could not start 2FA setup.");
        } finally {
            setTotpBusy(false);
        }
    };

    const handleConfirmTotp = async (e: React.FormEvent) => {
        e.preventDefault();
        setTotpError(null);
        setTotpBusy(true);
        try {
            await api.confirmTotp(totpCode);
            setQrDataUrl(null);
            setTotpSecret(null);
            setTotpCode("");
            await refreshUser();
        } catch (err) {
            setTotpError(err instanceof ApiError ? err.message : "Invalid code. Please try again.");
        } finally {
            setTotpBusy(false);
        }
    };

    const handleDisableTotp = async () => {
        setTotpError(null);
        setTotpBusy(true);
        try {
            await api.disableTotp();
            await refreshUser();
        } catch (err) {
            setTotpError(err instanceof ApiError ? err.message : "Could not disable 2FA.");
        } finally {
            setTotpBusy(false);
        }
    };

    if (loading) return <div>Loading...</div>;

    return (
        <div className="container py-5" style={{ maxWidth: 500 }}>
            <h2 className="mb-4">Account Settings</h2>
            <form onSubmit={handleSubmit}>
                <TextInput
                    id="displayName"
                    label="Display Name"
                    type="text"
                    placeholder="Enter your display name"
                    value={displayName}
                    onChange={e => setDisplayName(e.target.value)}
                />
                <button className="btn btn-primary mt-3" type="submit">Save Changes</button>
                {success && <div className="alert alert-success mt-3">{success}</div>}
                {error && <div className="alert alert-danger mt-3">{error}</div>}
            </form>

            <hr className="my-4" />

            <h3 className="mb-3">Two-Factor Authentication</h3>
            {user?.totpEnabled ? (
                <>
                    <p className="text-success">Two-factor authentication is enabled on your account.</p>
                    <button className="btn btn-outline-danger" onClick={handleDisableTotp} disabled={totpBusy}>
                        {totpBusy ? "Disabling..." : "Disable 2FA"}
                    </button>
                </>
            ) : qrDataUrl ? (
                <form onSubmit={handleConfirmTotp} className="d-flex flex-column gap-3">
                    <p>Scan this QR code with your authenticator app, then enter the 6-digit code it shows.</p>
                    <img src={qrDataUrl} alt="Scan this QR code with your authenticator app" style={{ width: 200, height: 200 }} />
                    {totpSecret && (
                        <p className="small text-muted">Or enter this code manually: <code>{totpSecret}</code></p>
                    )}
                    <TextInput
                        id="totp-confirm-code"
                        label="6-digit code"
                        type="text"
                        placeholder="123456"
                        value={totpCode}
                        onChange={e => setTotpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                        autoComplete="one-time-code"
                    />
                    {totpError && <div className="text-danger small">{totpError}</div>}
                    <button className="btn btn-primary" type="submit" disabled={totpBusy || totpCode.length !== 6}>
                        {totpBusy ? "Confirming..." : "Confirm & Enable"}
                    </button>
                </form>
            ) : (
                <>
                    <p className="text-muted">Add an extra layer of security to your account by requiring a code from an authenticator app at login.</p>
                    <button className="btn btn-outline-primary" onClick={handleEnrollTotp} disabled={totpBusy}>
                        {totpBusy ? "Starting..." : "Enable 2FA"}
                    </button>
                    {totpError && <div className="text-danger small mt-2">{totpError}</div>}
                </>
            )}
        </div>
    );
};
