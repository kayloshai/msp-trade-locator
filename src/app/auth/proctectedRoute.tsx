import React, { createContext, useContext, useEffect, useState } from "react";
import { api } from "../../api/client";
import { Navigate, useLocation } from "react-router-dom";

import type { AppUser } from "../../api/client";

interface AuthContextType {
    user: AppUser | null;
    loading: boolean;
    refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({ user: null, loading: true, refreshUser: async () => { } });

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [user, setUser] = useState<AppUser | null>(null);
    const [loading, setLoading] = useState(true);

    const refreshUser = async () => {
        try {
            const { user: currentUser } = await api.getCurrentUser();
            setUser(currentUser);
        } catch {
            setUser(null);
        }
    };

    useEffect(() => {
        (async () => {
            await refreshUser();
            setLoading(false);
        })();
    }, []);

    return (
        <AuthContext.Provider value={{ user, loading, refreshUser }}>
            {children}
        </AuthContext.Provider>
    );
};


export const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const { user, loading } = useAuth();
    const location = useLocation();

    if (loading) return <div>Loading...</div>;
    if (!user) return <Navigate to="/login" state={{ from: location }} replace />;
    if (!user.emailVerified) {
        return (
            <div className="container py-5 text-center">
                <h2>Please verify your email address</h2>
                <p>Check your inbox for a verification email before accessing this page.</p>
            </div>
        );
    }
    return <>{children}</>;
};
export function useAuth(): AuthContextType {
    return useContext(AuthContext);
}
