import { supabase } from './supabase';

// Live updates for the signed-in customer's own orders, over Realtime Broadcast.
//
// The database sends every change to a customer's order once to the private channel
// orders:customer:<userId> (supabase/realtime_broadcast_orders.sql); only that customer
// may listen. This replaced "postgres_changes" subscriptions, which made Realtime poll
// the database all day and were most of the load on the free server.
//
// Pages share ONE channel per customer. Listeners get the old postgres_changes shape,
// { eventType, new, old }, plus { eventType: 'RESYNC' } after a (re)connect so they can
// reload anything they missed.
const channels = new Map(); // topic -> { channel, listeners: Set }

export function listenToMyOrders(userId, listener) {
    const topic = `orders:customer:${userId}`;
    let entry = channels.get(topic);
    if (!entry) {
        const channel = supabase.channel(topic, { config: { private: true } });
        entry = { channel, listeners: new Set() };
        const current = entry;
        channel.on('broadcast', { event: '*' }, ({ event, payload }) => {
            const change = { eventType: event, new: payload?.record ?? null, old: payload?.old_record ?? null };
            current.listeners.forEach(fn => fn(change));
        });
        channels.set(topic, entry);
        // Private channels need the signed-in user's token on the realtime connection.
        supabase.realtime.setAuth().finally(() => {
            channel.subscribe(status => {
                if (status === 'SUBSCRIBED') current.listeners.forEach(fn => fn({ eventType: 'RESYNC', new: null, old: null }));
            });
        });
    }
    entry.listeners.add(listener);

    return () => {
        entry.listeners.delete(listener);
        if (entry.listeners.size === 0) {
            supabase.removeChannel(entry.channel);
            channels.delete(topic);
        }
    };
}
