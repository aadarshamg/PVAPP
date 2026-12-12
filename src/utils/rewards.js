import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

// Pizza Rewards, as set in admin > Settings > Pizza Rewards (business-wide, store_id NULL).
// Mirrors customer-website/src/lib/rewards.js. Customers collect one slice per qualifying
// order; with every slice collected they pick one free pizza from the allowed categories
// and sizes. The database awards and takes off slices and re-checks the free pizza, so
// this is only for showing and choosing.
const REWARD_KEYS = [
    'reward_enabled', 'reward_slices_required', 'reward_min_order_total',
    'reward_free_category_ids', 'reward_free_sizes',
    'size_label_small', 'size_label_medium', 'size_label_large', 'size_label_xlarge',
];

const DEFAULT_SIZE_LABELS = { small: '6 Inch', medium: '8 Inch', large: '10 Inch', xlarge: '12 Inch' };

export const REWARD_DEFAULTS = {
    loaded: false,
    enabled: true,
    required: 6,
    minOrderForSlice: 300,
    categoryIds: [],
    categoryNames: [],
    sizes: ['small'],
    sizeLabels: DEFAULT_SIZE_LABELS,
};

const splitList = (value) => (value || '').split(',').map(s => s.trim()).filter(Boolean);

export function useRewardSettings() {
    const [reward, setReward] = useState(REWARD_DEFAULTS);

    useEffect(() => {
        let cancelled = false;
        (async () => {
            const { data } = await supabase.from('store_settings').select('key, value').is('store_id', null).in('key', REWARD_KEYS);
            const m = {};
            data?.forEach(r => { m[r.key] = r.value; });
            const categoryIds = splitList(m.reward_free_category_ids);
            let categoryNames = [];
            if (categoryIds.length > 0) {
                const { data: cats } = await supabase.from('categories').select('name').in('id', categoryIds);
                categoryNames = [...new Set((cats || []).map(c => c.name.trim()))];
            }
            if (cancelled) return;
            setReward({
                loaded: true,
                enabled: m.reward_enabled !== 'false',
                required: m.reward_slices_required ? Number(m.reward_slices_required) : REWARD_DEFAULTS.required,
                minOrderForSlice: m.reward_min_order_total ? Number(m.reward_min_order_total) : REWARD_DEFAULTS.minOrderForSlice,
                categoryIds,
                categoryNames,
                sizes: m.reward_free_sizes !== undefined ? splitList(m.reward_free_sizes) : REWARD_DEFAULTS.sizes,
                sizeLabels: {
                    small: m.size_label_small || DEFAULT_SIZE_LABELS.small,
                    medium: m.size_label_medium || DEFAULT_SIZE_LABELS.medium,
                    large: m.size_label_large || DEFAULT_SIZE_LABELS.large,
                    xlarge: m.size_label_xlarge || DEFAULT_SIZE_LABELS.xlarge,
                },
            });
        })();
        return () => { cancelled = true; };
    }, []);

    return reward;
}

// "a free Regular (6") pizza from Pizza Mania"
export function freePizzaText(reward) {
    const from = reward.categoryNames.length > 0 ? ` from ${reward.categoryNames.join(' or ')}` : '';
    const sizes = reward.sizes.map(k => reward.sizeLabels[k]).filter(Boolean);
    return `a free ${sizes.length > 0 ? `${sizes.join(' or ')} ` : ''}pizza${from}`;
}

// Delivery and pickup each have their own minimum; stores never saved with them fall
// back to the single old min_order_amount.
export function minOrderFor(settings, orderType) {
    const own = orderType === 'pickup' ? settings.min_order_pickup : settings.min_order_delivery;
    const value = own ?? settings.min_order_amount;
    return value ? Number(value) : 0;
}
