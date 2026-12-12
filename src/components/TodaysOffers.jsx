import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, Dimensions } from 'react-native';
import { time12 } from '../utils/offers';
import { fetchWeeklyDeals, todaysDeals } from '../utils/weeklyDeals';

const CARD_W = Dimensions.get('window').width * 0.78;

// "Today's Offer" on the home screen: today's weekly deal(s) from Admin > Weekly Offers.
// They apply by themselves in the cart (no code). Nothing is shown when there's no deal today.
export default function TodaysOffers({ storeId }) {
    const [deals, setDeals] = useState([]);

    useEffect(() => {
        if (!storeId) return;
        fetchWeeklyDeals(storeId).then(list => setDeals(todaysDeals(list)));
    }, [storeId]);

    if (!deals.length) return null;

    return (
        <View style={styles.wrap}>
            <Text style={styles.heading}>🔥 Today's Offer{deals.length > 1 ? 's' : ''}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, gap: 12 }}>
                {deals.map(d => (
                    <View key={d.id} style={[styles.card, { width: deals.length > 1 ? CARD_W : CARD_W + 40 }]}>
                        <Text style={styles.name}>{d.title.toUpperCase()}</Text>
                        <Text style={styles.amount}>{d.description || d.title}</Text>
                        <Text style={styles.detail}>
                            {d._status === 'later' ? `Starts at ${time12(d.start_time)} · ` : d.start_time && d.end_time ? `Till ${time12(d.end_time)} · ` : 'All day today · '}
                            No code needed, applied in your cart
                        </Text>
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
    amount: { fontSize: 20, fontWeight: '900', color: '#0f172a', marginTop: 4, lineHeight: 26 },
    detail: { fontSize: 12, fontWeight: '700', color: '#1e293b', marginTop: 6 },
});
