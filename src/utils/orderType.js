import { Store } from 'lucide-react-native';

// Pickup orders reuse the delivery statuses: 'ready' means ready for pickup and
// 'delivered' means picked up. These helpers swap in the pickup wording and drop the
// "On the way" step, so every order screen describes the order the way it is fulfilled.

export const isPickup = (order) => order?.order_type === 'pickup';

const PICKUP_LABELS = { ready: 'Ready for Pickup', delivered: 'Picked Up' };

export const statusLabelFor = (order, labels) =>
    (isPickup(order) && PICKUP_LABELS[order.status]) || labels[order.status] || order.status;

// The tracker step an order is on. A delivery order that is "ready" is still at the
// kitchen stage until it leaves; for pickup, "ready" is its own step.
export const stageKeyFor = (order) => {
    const status = order.status === 'accepted' ? 'preparing' : order.status;
    return !isPickup(order) && status === 'ready' ? 'preparing' : status;
};

export const stagesFor = (order, stages) => {
    if (!isPickup(order)) return stages;
    return stages.map(s => {
        if (s.key === 'out-for-delivery') return { ...s, key: 'ready', label: 'Ready for Pickup', ...(s.Icon ? { Icon: Store } : {}) };
        if (s.key === 'delivered') return { ...s, label: 'Picked Up' };
        return s;
    });
};

// Google Maps directions to the store. Uses the pin saved in admin Delivery Zone and
// falls back to searching the store's name and address when no pin is set.
export const directionsUrl = (store) => {
    if (!store) return null;
    if (store.latitude != null && store.longitude != null) {
        return `https://www.google.com/maps/dir/?api=1&destination=${store.latitude},${store.longitude}`;
    }
    const query = ['Pizza Virus', store.name, store.address_text].filter(Boolean).join(', ');
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
};
