import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import { supabase } from '../lib/supabase';

// Push notifications.
//
// The phone's Expo push token is saved in push_tokens (one row per phone, linked to the
// signed-in customer). The database sends order updates and Admin > Notifications offers
// to these tokens (supabase/push_notifications.sql).
//
// We only ASK for permission at a moment that makes sense (after an order), never at first
// launch. If permission was already given, the token is refreshed silently on every start.

Notifications.setNotificationHandler({
    handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
    }),
});

async function ensureAndroidChannel() {
    if (Platform.OS !== 'android') return;
    await Notifications.setNotificationChannelAsync('default', {
        name: 'Orders & offers',
        importance: Notifications.AndroidImportance.HIGH,
        sound: 'default',
    });
}

// ask = true shows the system permission prompt if the customer hasn't answered yet.
// Returns true when the phone is registered for notifications.
export async function registerForPush(userId, { ask = false } = {}) {
    try {
        if (!userId || !Device.isDevice) return false;
        await ensureAndroidChannel();

        let { status } = await Notifications.getPermissionsAsync();
        if (status !== 'granted' && ask) {
            ({ status } = await Notifications.requestPermissionsAsync());
        }
        if (status !== 'granted') return false;

        const projectId = Constants.expoConfig?.extra?.eas?.projectId;
        const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
        if (!token) return false;

        const { error } = await supabase.from('push_tokens').upsert({
            token,
            user_id: userId,
            platform: Platform.OS,
            app_version: Constants.expoConfig?.version || null,
            updated_at: new Date().toISOString(),
        }, { onConflict: 'token' });
        if (error) console.warn('Saving push token failed:', error.message);
        return !error;
    } catch (e) {
        console.warn('Push registration failed:', e?.message);
        return false;
    }
}

// Offers on/off for this customer's phones (order updates always stay on).
export async function setMarketingPush(userId, enabled) {
    if (!userId) return;
    await supabase.from('push_tokens').update({ marketing: enabled }).eq('user_id', userId);
}

export async function getMarketingPush(userId) {
    if (!userId) return null;
    const { data } = await supabase.from('push_tokens').select('marketing').eq('user_id', userId).limit(1);
    return data?.length ? data[0].marketing : null;
}

// Tapping a notification opens the screen it names (data.screen).
export function listenForNotificationTaps(navigate) {
    const handle = (response) => {
        const screen = response?.notification?.request?.content?.data?.screen;
        if (screen === 'OrderHistory') navigate('OrderHistory');
        else navigate('MainTabs', { screen: 'HomeTab' });
    };
    // A tap that opened the app from closed.
    Notifications.getLastNotificationResponseAsync().then(r => { if (r) handle(r); }).catch(() => {});
    const sub = Notifications.addNotificationResponseReceivedListener(handle);
    return () => sub.remove();
}
