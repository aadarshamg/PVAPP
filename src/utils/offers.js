// Daily offers: an offer can run on chosen weekdays and hours (India time), set in
// Admin > Offers. Same rules as the database check (offer_is_live in
// supabase/daily_offers.sql), so the cart can tell the customer before checkout.

const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// India-time weekday (1 = Monday ... 7 = Sunday) and minutes since midnight.
function istNow(at = new Date()) {
    const d = new Date(at.getTime() + 5.5 * 3600 * 1000);
    const day = d.getUTCDay() === 0 ? 7 : d.getUTCDay();
    return { day, minutes: d.getUTCHours() * 60 + d.getUTCMinutes() };
}

const toMinutes = (t) => {
    if (!t) return null;
    const [h, m] = t.split(':').map(Number);
    return h * 60 + m;
};

export const time12 = (t) => {
    if (!t) return '';
    const [h, m] = t.split(':').map(Number);
    return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
};

const hasDays = (o) => Array.isArray(o.active_days) && o.active_days.length > 0 && o.active_days.length < 7;
const hasHours = (o) => !!(o.start_time && o.end_time);

export function runsToday(o, at = new Date()) {
    if (!o.is_active) return false;
    if (o.valid_from && at < new Date(o.valid_from)) return false;
    if (o.valid_to && at > new Date(o.valid_to)) return false;
    return !hasDays(o) || o.active_days.includes(istNow(at).day);
}

function withinHours(o, at = new Date()) {
    if (!hasHours(o)) return true;
    const t = istNow(at).minutes;
    const start = toMinutes(o.start_time);
    const end = toMinutes(o.end_time);
    return start <= end ? t >= start && t < end : t >= start || t < end;
}

// Usable right now?
export const offerIsLive = (o, at = new Date()) => runsToday(o, at) && withinHours(o, at);

// "Mon, Thu · 1:00 PM – 6:00 PM" / "Every day"
export function offerWhenText(o) {
    const days = hasDays(o) ? [...o.active_days].sort().map(d => DAY_NAMES[d - 1]).join(', ') : 'Every day';
    return hasHours(o) ? `${days} · ${time12(o.start_time)} – ${time12(o.end_time)}` : days;
}

// For a "today" card: 'now' (usable now), 'later' (today, hours not started), 'ended'.
export function todayStatus(o, at = new Date()) {
    if (!runsToday(o, at)) return null;
    if (withinHours(o, at)) return 'now';
    const t = istNow(at).minutes;
    return hasHours(o) && t < toMinutes(o.start_time) ? 'later' : 'ended';
}

export const offerAmountText = (o) => (o.discount_type === 'percentage' ? `${Number(o.discount_value)}% OFF` : `₹${Number(o.discount_value)} OFF`);
