import { useEffect, useState } from 'react';
import { Alert, Linking, Platform } from 'react-native';
import Constants from 'expo-constants';
import { supabase } from '../lib/supabase';

// Telling customers to update.
//
// Admin > Settings > App versions sets two business-wide values (store_settings, store_id NULL):
//   app_min_version     below this the app shows UpdateRequiredScreen and can't be used;
//   app_latest_version  below this the app asks once per launch, with "Later" allowed.
// If the settings can't be loaded (offline, server busy) the app simply opens: never lock
// customers out because of the check itself.

export const CURRENT_VERSION = Constants.expoConfig?.version || '0.0.0';

const IOS_STORE = 'https://apps.apple.com/app/id6612290745';
const ANDROID_STORE = 'market://details?id=com.cloudpakasala.pizzavirus';
const ANDROID_STORE_WEB = 'https://play.google.com/store/apps/details?id=com.cloudpakasala.pizzavirus';

// -1 if a < b, 0 if equal, 1 if a > b, comparing "2.1.4"-style versions part by part.
export function compareVersions(a, b) {
    const pa = String(a || '0').split('.').map(n => parseInt(n, 10) || 0);
    const pb = String(b || '0').split('.').map(n => parseInt(n, 10) || 0);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
        const d = (pa[i] || 0) - (pb[i] || 0);
        if (d !== 0) return d < 0 ? -1 : 1;
    }
    return 0;
}

export function openStore() {
    if (Platform.OS === 'ios') {
        Linking.openURL(IOS_STORE).catch(() => {});
    } else {
        Linking.openURL(ANDROID_STORE).catch(() => Linking.openURL(ANDROID_STORE_WEB).catch(() => {}));
    }
}

// Returns 'required' when this version is below the minimum, otherwise 'ok'.
// Shows the gentle "new version" prompt itself (once per launch).
export function useVersionCheck() {
    const [status, setStatus] = useState('ok');

    useEffect(() => {
        let cancelled = false;
        supabase.from('store_settings').select('key, value').is('store_id', null)
            .in('key', ['app_min_version', 'app_latest_version'])
            .then(({ data, error }) => {
                if (cancelled || error || !data) return;
                const m = {};
                data.forEach(r => { m[r.key] = (r.value || '').trim(); });
                if (m.app_min_version && compareVersions(CURRENT_VERSION, m.app_min_version) < 0) {
                    setStatus('required');
                    return;
                }
                if (m.app_latest_version && compareVersions(CURRENT_VERSION, m.app_latest_version) < 0) {
                    Alert.alert(
                        'New version available',
                        'A newer Pizza Virus app is available with improvements and fixes. Update now?',
                        [
                            { text: 'Later', style: 'cancel' },
                            { text: 'Update', onPress: openStore },
                        ]
                    );
                }
            })
            .catch(() => {});
        return () => { cancelled = true; };
    }, []);

    return status;
}
