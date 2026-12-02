import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { TextInput } from "../../design-system/inputs/TextInput";
import { api, ApiError } from "../../api/client";

function isValidPassword(password: string) {
    return (
        password.length >= 8 &&
        /[A-Za-z]/.test(password) &&
        /\d/.test(password)
    );
}

export const ResetPassword = () => {
    const [searchParams] = useSearchParams();
    const token = searchParams.get("token") || "";
    const [password, setPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [success, setSuccess] = useState(false);
    const navigate = useNavigate();

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError(null);

        if (!token) {
            setError("This reset link is missing its token.");
            return;
        }
        if (!isValidPassword(password)) {
            setError("Password must be at least 8 characters and contain both a letter and a number.");
            return;
        }
        if (password !== confirmPassword) {
            setError("Passwords do not match.");
            return;
        }

        setLoading(true);
        try {
            await api.resetPassword({ token, password });
            setSuccess(true);
            setTimeout(() => navigate("/login"), 1500);
        } catch (err) {
            setError(err instanceof ApiError ? err.message : "Failed to reset password.");
        } finally {
            setLoading(false);
        }
    };

    if (success) {
        return (
            <div className="container py-5 text-center">
                <h2>Password updated</h2>
                <p>Redirecting you to login...</p>
            </div>
        );
    }

    return (
        <div className="d-flex justify-content-center align-items-center" style={{ minHeight: "300px" }}>
            <form
                onSubmit={handleSubmit}
                className="d-flex flex-column align-items-center gap-3 bg-light p-4 rounded shadow"
                style={{ minWidth: 300 }}
            >
                <h2 className="mb-3">Set a new password</h2>
                <TextInput
                    id="new-password"
                    label="New password"
                    type="password"
                    placeholder="New password"
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    autoComplete="new-password"
                />
                <TextInput
                    id="confirm-new-password"
                    label="Confirm password"
                    type="password"
                    placeholder="Confirm password"
                    value={confirmPassword}
                    onChange={e => setConfirmPassword(e.target.value)}
                    autoComplete="new-password"
                />
                {error && <div className="text-danger small w-100 text-center">{error}</div>}
                <button className="btn btn-primary w-100" type="submit" disabled={loading}>
                    {loading ? "Saving..." : "Set new password"}
                </button>
                <Link to="/login" className="btn btn-link p-0 small">
                    Back to Login
                </Link>
            </form>
        </div>
    );
};
