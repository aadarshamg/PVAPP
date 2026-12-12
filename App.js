import React, { useEffect } from 'react';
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
import { registerForPush, listenForNotificationTaps } from './src/utils/push';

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

    // Keep this phone's push token current if notifications are already allowed
    // (permission itself is asked after an order, not here).
    useEffect(() => {
        if (user?.id) registerForPush(user.id);
    }, [user?.id]);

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
