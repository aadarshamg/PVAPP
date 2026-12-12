import { supabase } from '../lib/supabase';
import { offerIsLive, todayStatus } from './offers';

// Weekly Offers (Admin > Weekly Offers): automatic day-of-week deals, no code.
// Same rules as the database (supabase/weekly_deals.sql), so what the cart shows is
// what the server accepts:
//   flat / percent  money off when the order reaches min_order
//   item_price      one item at the deal price (0 = free) when the order reaches min_order
//   bundle          N pizzas of a category+size (+ M drinks) for a price, once per order;
//                   pizzas count at their menu price for that size
//   second_half     with 2+ pizzas, the cheaper pizza is value % off, once per order

export async function fetchWeeklyDeals(storeId) {
    if (!storeId) return [];
    const { data } = await supabase.from('weekly_deals').select('*').eq('is_active', true)
        .or(`store_id.is.null,store_id.eq.${storeId}`).order('sort_order');
    return data || [];
}

// Deals running right now, and ones later today (for the home card).
export const liveDeals = (deals) => deals.filter(d => offerIsLive(d));
export const todaysDeals = (deals) => deals
    .map(d => ({ ...d, _status: todayStatus(d) }))
    .filter(d => d._status && d._status !== 'ended');

// One unit per pizza ordered.
function units(cartItems, keep) {
    const out = [];
    cartItems.forEach(item => {
        if (item.isFeastCombo || !item.product || !keep(item)) return;
        for (let i = 0; i < item.qty; i++) out.push(item);
    });
    return out;
}

// What a deal does for this cart.
// cart = { cartItems, sides, subtotal (before discounts, incl. sides), addons (menu add-ons), products }
// Returns { discount, item, itemPrice, ready, hint } (hint = what's missing, if anything).
export function evaluateDeal(deal, cart) {
    const { cartItems, sides, subtotal, addons = [], products = [] } = cart;
    const min = Number(deal.min_order) || 0;
    const value = Number(deal.value) || 0;
    const short = min > 0 && subtotal < min ? min - subtotal : 0;

    switch (deal.kind) {
        case 'flat':
            return short ? { discount: 0, ready: false, hint: `Add ₹${short} more to get ₹${value} off` }
                : { discount: Math.min(value, subtotal), ready: true };
        case 'percent':
            return short ? { discount: 0, ready: false, hint: `Add ₹${short} more to get ${value}% off` }
                : { discount: Math.round(subtotal * value / 100), ready: true };
        case 'item_price': {
            const product = deal.item_product_id ? products.find(p => p.id === deal.item_product_id) : null;
            const addon = deal.item_addon_id ? addons.find(a => a.id === deal.item_addon_id) : null;
            const item = product
                ? { kind: 'product', id: product.id, name: product.name, image_url: product.image_url, normalPrice: Number(product.base_price_small || 0) }
                : addon ? { kind: 'addon', id: addon.id, name: addon.name, image_url: addon.image_url, normalPrice: Number(addon.price || 0) } : null;
            if (!item) return { discount: 0, ready: false, hint: null };
            const what = value === 0 ? `a FREE ${item.name}` : `${item.name} for ₹${value}`;
            return short ? { discount: 0, item, itemPrice: value, ready: false, hint: `Add ₹${short} more to get ${what}` }
                : { discount: 0, item, itemPrice: value, ready: true };
        }
        case 'bundle': {
            const priceKey = `base_price_${deal.bundle_size}`;
            const u = units(cartItems, it => !it.isReward && it.product.category_id === deal.bundle_category_id && it.size?.key === deal.bundle_size)
                .map(it => Number(it.product[priceKey] || 0))
                .sort((a, b) => b - a);
            const need = Number(deal.bundle_qty) || 1;
            if (u.length < need) return { discount: 0, ready: false, hint: `Add ${need - u.length} more qualifying pizza${need - u.length > 1 ? 's' : ''} to get the deal` };
            let total = u.slice(0, need).reduce((s, p) => s + p, 0);
            if (deal.bundle_addon_id && deal.bundle_addon_qty) {
                const addon = addons.find(a => a.id === deal.bundle_addon_id);
                const have = sides.filter(s => s.id === deal.bundle_addon_id).reduce((s, x) => s + x.qty, 0);
                if (have < deal.bundle_addon_qty) {
                    return { discount: 0, ready: false, hint: `Add ${deal.bundle_addon_qty - have} × ${addon?.name || 'drink'} to get the deal` };
                }
                total += deal.bundle_addon_qty * Number(addon?.price || 0);
            }
            const discount = Math.max(0, Math.round(total - value));
            return discount > 0 ? { discount, ready: true } : { discount: 0, ready: false, hint: 'Pick pricier pizzas to save with this deal' };
        }
        case 'second_half': {
            const u = units(cartItems, it => !it.isReward && (it.product.product_type || 'pizza') === 'pizza').map(it => Number(it.unitPrice || 0));
            if (u.length < 2) return { discount: 0, ready: false, hint: 'Add a 2nd pizza to get it at ' + value + '% off' };
            return { discount: Math.round(Math.min(...u) * value / 100), ready: true };
        }
        default:
            return { discount: 0, ready: false, hint: null };
    }
}

// The best deal for this cart right now: the biggest money-off deal, or an item deal
// (counted by how much the item saves). Returns { deal, ...evaluation, saving } or null.
export function bestDeal(deals, cart) {
    let best = null;
    let fallback = null;
    liveDeals(deals).forEach(d => {
        const ev = evaluateDeal(d, cart);
        const saving = ev.item ? (ev.ready ? Math.max(0, ev.item.normalPrice - ev.itemPrice) : 0) : ev.discount;
        const entry = { deal: d, ...ev, saving };
        if (ev.ready && saving > 0 && (!best || saving > best.saving)) best = entry;
        if (!fallback && ev.hint) fallback = entry;
    });
    return best || fallback;
}
