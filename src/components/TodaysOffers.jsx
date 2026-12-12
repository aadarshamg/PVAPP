import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Clipboard, Dimensions } from 'react-native';
import { supabase } from '../lib/supabase';
import { offerAmountText, offerWhenText, time12, todayStatus } from '../utils/offers';

const CARD_W = Dimensions.get('window').width * 0.78;

// "Today's Offer" on the home screen: offers from Admin > Offers that run today for this
// store (day and hours, India time). Nothing is shown when there is no offer today.
export default function TodaysOffers({ storeId }) {
    const [offers, setOffers] = useState([]);
    const [copied, setCopied] = useState(null);

    useEffect(() => {
        if (!storeId) return;
        supabase.from('offers').select('*').eq('is_active', true).or(`store_id.is.null,store_id.eq.${storeId}`)
            .order('created_at', { ascending: false })
            .then(({ data }) => setOffers((data || [])
                .map(o => ({ ...o, _status: todayStatus(o) }))
                .filter(o => o._status && o._status !== 'ended')));
    }, [storeId]);

    if (!offers.length) return null;

    const copy = (code) => {
        Clipboard.setString(code);
        setCopied(code);
        setTimeout(() => setCopied(null), 1500);
    };

    return (
        <View style={styles.wrap}>
            <Text style={styles.heading}>🔥 Today's Offer{offers.length > 1 ? 's' : ''}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, gap: 12 }}>
                {offers.map(o => (
                    <View key={o.id} style={[styles.card, { width: offers.length > 1 ? CARD_W : CARD_W + 40 }]}>
                        <Text style={styles.name}>{(o.title || 'Special offer').toUpperCase()}</Text>
                        <Text style={styles.amount}>{offerAmountText(o)}</Text>
                        <Text style={styles.detail}>
                            {Number(o.min_order_amount) > 0 ? `On orders above ₹${Number(o.min_order_amount)}` : 'On your order'}
                            {' · '}
                            {o._status === 'later' ? `Starts at ${time12(o.start_time)}` : (offerWhenText(o).split(' · ')[1] || 'All day today')}
                        </Text>
                        <TouchableOpacity style={styles.codeBtn} onPress={() => copy(o.code)} activeOpacity={0.85}>
                            <Text style={styles.codeText}>Code {o.code} · {copied === o.code ? 'Copied ✓' : 'Copy'}</Text>
                        </TouchableOpacity>
                    </View>
                ))}
            </ScrollView>
        </View>
    );
}

const styles = StyleSheet.create({
    wrap: { marginTop: 16 },
    heading: { fontSize: 18, fontWeight: '900', color: '#0f172a', marginBottom: 10, paddingHorizontal: 20 },
    card: { backgroundColor: '#facc15', borderRadius: 20, padding: 16, borderWidth: 2, borderColor: '#0f172a' },
    name: { fontSize: 11, fontWeight: '900', color: '#0f172a', letterSpacing: 0.8 },
    amount: { fontSize: 28, fontWeight: '900', color: '#0f172a', marginTop: 2 },
    detail: { fontSize: 13, fontWeight: '700', color: '#1e293b', marginTop: 2 },
    codeBtn: { alignSelf: 'flex-start', marginTop: 10, backgroundColor: '#ffffff', borderRadius: 12, borderWidth: 2, borderColor: '#0f172a', paddingHorizontal: 12, paddingVertical: 6 },
    codeText: { fontSize: 13, fontWeight: '900', color: '#0f172a' },
});
