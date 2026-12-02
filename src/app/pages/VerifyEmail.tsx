import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, ApiError } from "../../api/client";

export const VerifyEmail = () => {
    const [searchParams] = useSearchParams();
    const [status, setStatus] = useState<"verifying" | "success" | "error">("verifying");
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        const token = searchParams.get("token") || "";
        if (!token) {
            setStatus("error");
            setError("This verification link is missing its token.");
            return;
        }
        api.verifyEmail(token)
            .then(() => setStatus("success"))
            .catch((err) => {
                setStatus("error");
                setError(err instanceof ApiError ? err.message : "Verification failed.");
            });
    }, [searchParams]);

    return (
        <div className="container py-5 text-center">
            {status === "verifying" && <h2>Verifying your email...</h2>}
            {status === "success" && (
                <>
                    <h2>Email verified!</h2>
                    <p>Your email address has been confirmed.</p>
                </>
            )}
            {status === "error" && (
                <>
                    <h2>Verification failed</h2>
                    <p>{error}</p>
                </>
            )}
            <Link to="/login" className="btn btn-primary mt-3">
                Back to Login
            </Link>
        </div>
    );
};
