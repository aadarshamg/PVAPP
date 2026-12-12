import 'react-native-url-polyfill/auto'
import { AppState } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { createClient } from '@supabase/supabase-js'

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY

// Supabase is reached through our own address (api.pizzavirus.com, a Cloudflare Worker)
// because some Indian networks block *.supabase.co. Two things must not change with
// the address:
// - the name logins are saved under, or every signed-in customer would be signed out
//   after updating the app;
// - photo links already saved in the database, which point at supabase.co. When we use
//   our own address, data responses have those links rewritten so photos load through it.
const SUPABASE_PROJECT_URL = 'https://nhzrnncervahcibjmnjo.supabase.co'
const AUTH_STORAGE_KEY = 'sb-nhzrnncervahcibjmnjo-auth-token'

const usesOwnAddress = !!supabaseUrl && !supabaseUrl.startsWith(SUPABASE_PROJECT_URL)

const rewritePhotoLinks = async (input, init) => {
    const res = await fetch(input, init)
    const requestUrl = String(input?.url ?? input)
    if (!requestUrl.includes('/rest/v1/') || !res.ok || res.status === 204) return res
    const text = await res.text()
    const headers = new Headers(res.headers)
    headers.delete('content-length')
    headers.delete('content-encoding')
    return new Response(text.split(SUPABASE_PROJECT_URL + '/storage/').join(supabaseUrl.replace(/\/$/, '') + '/storage/'), {
        status: res.status,
        statusText: res.statusText,
        headers,
    })
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    global: usesOwnAddress ? { fetch: rewritePhotoLinks } : {},
    auth: {
        storageKey: AUTH_STORAGE_KEY,
        storage: AsyncStorage,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
    },
})

// Supabase's own React Native guidance: without wiring auto-refresh to the app's
// foreground/background state, the client's internal token-refresh timer can end up
// in a stuck state on cold start — the exact symptom of an auth call hanging forever
// until the app is force-closed and reopened. This makes sure refresh only runs while
// the app is actually active, so a fresh launch doesn't inherit a stale timer/lock.
AppState.addEventListener('change', (state) => {
    if (state === 'active') {
        supabase.auth.startAutoRefresh()
    } else {
        supabase.auth.stopAutoRefresh()
    }
})
