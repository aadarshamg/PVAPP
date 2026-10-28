import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { LogIn } from 'lucide-react-native';

// Shown in place of account-only content (order history and the like) to someone who
// is browsing without an account. Browsing the menu never needs a login (App Store
// Guideline 5.1.1(v)); only account features ask for one.
export default function SignInPrompt({ title = 'Sign in to continue', message, onSignIn }) {
    return (
        <View style={styles.wrap}>
            <View style={styles.iconBox}>
                <LogIn size={30} color="#22973a" />
            </View>
            <Text style={styles.title}>{title}</Text>
            {message ? <Text style={styles.message}>{message}</Text> : null}
            <TouchableOpacity style={styles.btn} onPress={onSignIn} activeOpacity={0.85}>
                <Text style={styles.btnText}>Sign In or Create Account</Text>
            </TouchableOpacity>
        </View>
    );
}

const styles = StyleSheet.create({
    wrap: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, paddingVertical: 48 },
    iconBox: {
        width: 64, height: 64, borderRadius: 32, backgroundColor: '#dcfce7',
        alignItems: 'center', justifyContent: 'center', marginBottom: 16,
    },
    title: { fontSize: 20, fontWeight: '900', color: '#0f172a', textAlign: 'center' },
    message: { fontSize: 14, color: '#64748b', textAlign: 'center', marginTop: 8, lineHeight: 20 },
    btn: { marginTop: 22, backgroundColor: '#22973a', borderRadius: 14, paddingVertical: 14, paddingHorizontal: 28 },
    btnText: { color: '#fff', fontSize: 15, fontWeight: '900' },
});
