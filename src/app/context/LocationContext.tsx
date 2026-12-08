import React, { createContext, useContext, useState, useEffect } from "react";

type Location = {
    lat: number;
    lng: number;
} | null;

interface LocationContextType {
    location: Location;
    setLocation: (loc: Location) => void;
    locationError: string | null;
}

const LocationContext = createContext<LocationContextType>({
    location: null,
    setLocation: () => { },
    locationError: null,
});

export const useLocationContext = () => useContext(LocationContext);

export const LocationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [location, setLocation] = useState<Location>(null);
    const [locationError, setLocationError] = useState<string | null>(null);

    useEffect(() => {
        if ("geolocation" in navigator) {
            navigator.geolocation.getCurrentPosition(
                (pos) => {
                    setLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude });
                    setLocationError(null);
                },
                (err) => {
                    setLocationError("Location access is required to use this app. Please enable location services in your browser.");
                    setLocation(null);
                    console.error("Geolocation error:", err);
                }
            );
        } else {
            setLocationError("Geolocation is not supported in this browser.");
        }
    }, []);

    // Location is requested in the background but never blocks the app - pages
    // that use it (services.tsx, googleMapPicker.tsx) already treat `location`
    // as optional and fall back gracefully when it's null.
    return (
        <LocationContext.Provider value={{ location, setLocation, locationError }}>
            {children}
        </LocationContext.Provider>
    );
};