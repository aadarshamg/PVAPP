import React from 'react';
import { View, Text, Image, TouchableOpacity, StyleSheet, StatusBar } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CURRENT_VERSION, openStore } from '../utils/appVersion';

const LOGO = require('../../assets/images/logo.png');

// Shown instead of the app when this version is below Admin > Settings > "Minimum app version".
export default function UpdateRequiredScreen() {
    return (
        <SafeAreaView style={styles.safe}>
            <StatusBar barStyle="dark-content" backgroundColor="#ffffff" />
            <View style={styles.body}>
                <Image source={LOGO} style={styles.logo} />
                <Text style={styles.title}>Update required</Text>
                <Text style={styles.text}>
                    This version of Pizza Virus is no longer supported. Please update to the latest version to keep ordering.
                </Text>
                <TouchableOpacity style={styles.button} onPress={openStore} activeOpacity={0.85}>
                    <Text style={styles.buttonText}>Update now</Text>
                </TouchableOpacity>
                <Text style={styles.version}>Your version: {CURRENT_VERSION}</Text>
            </View>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    safe: { flex: 1, backgroundColor: '#ffffff' },
    body: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 },
    logo: { width: 96, height: 96, borderRadius: 24, marginBottom: 24 },
    title: { fontSize: 24, fontWeight: '900', color: '#0f172a', marginBottom: 10, textAlign: 'center' },
    text: { fontSize: 15, color: '#475569', fontWeight: '600', lineHeight: 22, textAlign: 'center', marginBottom: 28 },
    button: { backgroundColor: '#22973a', borderRadius: 16, paddingVertical: 16, paddingHorizontal: 40 },
    buttonText: { color: '#ffffff', fontSize: 16, fontWeight: '900' },
    version: { marginTop: 18, fontSize: 12, color: '#94a3b8', fontWeight: '600' },
});
