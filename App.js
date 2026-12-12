import React, { useEffect, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { NavigationContainer, createNavigationContainerRef } from '@react-navigation/native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from './src/contexts/AuthContext';
import { CartProvider } from './src/contexts/CartContext';
import { StoreProvider } from './src/contexts/StoreContext';
import AppNavigator from './src/navigation/AppNavigator';
import SetNameScreen from './src/screens/SetNameScreen';
import ResetPasswordScreen from './src/screens/ResetPasswordScreen';
import UpdateRequiredScreen from './src/screens/UpdateRequiredScreen';
import { useVersionCheck } from './src/utils/appVersion';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import * as Location from 'expo-location';
import { registerForPush, listenForNotificationTaps } from './src/utils/push';

// Ask for the permissions the app needs (notifications for order updates, location for the
// delivery area and address) once, on the first start. The phone only shows each question
// once; after that the customer changes it in the phone's Settings.
const PERMISSIONS_ASKED_KEY = 'pv_permissions_asked_v1';
async function askStartupPermissions() {
    try {
        if (await AsyncStorage.getItem(PERMISSIONS_ASKED_KEY)) return false;
        await AsyncStorage.setItem(PERMISSIONS_ASKED_KEY, '1');
        const current = await Notifications.getPermissionsAsync();
        if (current.status !== 'granted' && current.canAskAgain !== false) {
            await Notifications.requestPermissionsAsync();
        }
        const loc = await Location.getForegroundPermissionsAsync();
        if (loc.status !== 'granted' && loc.canAskAgain !== false) {
            await Location.requestForegroundPermissionsAsync();
        }
        return true;
    } catch (e) {
        console.warn('Permission request failed:', e?.message);
        return false;
    }
}

const navigationRef = createNavigationContainerRef();

// Opens a screen once navigation is ready (a notification can be tapped while the app starts).
function navigateWhenReady(...args) {
    if (navigationRef.isReady()) navigationRef.navigate(...args);
    else setTimeout(() => navigateWhenReady(...args), 300);
}

function Root() {
    const { user, session, loading, recoveryMode } = useAuth();
    // Below Admin > Settings > "Minimum app version": block the app and send to the store.
    const versionStatus = useVersionCheck();

    // First start: ask for notifications + location. Then keep this phone's push token
    // saved for the signed-in customer (only works once notifications are allowed).
    const [permissionsDone, setPermissionsDone] = useState(false);
    useEffect(() => {
        askStartupPermissions().finally(() => setPermissionsDone(true));
    }, []);
    useEffect(() => {
        if (permissionsDone && user?.id) registerForPush(user.id);
    }, [user?.id, permissionsDone]);

    useEffect(() => listenForNotificationTaps(navigateWhenReady), []);

    if (versionStatus === 'required') return <UpdateRequiredScreen />;
    if (loading) return null;
    if (recoveryMode) return <ResetPasswordScreen />;
    // Anyone can browse the menu and fill a cart without an account (App Store Guideline
    // 5.1.1(v)). The sign-in screens live inside AppNavigator and open when an account
    // is actually needed: checkout, orders, profile.
    if (session && !user?.user_metadata?.name) return <SetNameScreen />;
    return <AppNavigator />;
}

export default function App() {
    return (
        <SafeAreaProvider>
            <AuthProvider>
                <StoreProvider>
                    <CartProvider>
                        <NavigationContainer ref={navigationRef}>
                            <Root />
                            <StatusBar style="auto" />
                        </NavigationContainer>
                    </CartProvider>
                </StoreProvider>
            </AuthProvider>
        </SafeAreaProvider>
    );
}
