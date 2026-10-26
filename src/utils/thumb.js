// Every photo in Supabase storage also has a small copy next to it, <name>_thumb.<ext>
// (300px wide, about 16 KB instead of about 120 KB), made when it is uploaded in admin.
// Lists and cards show the thumbnail; the product page keeps the full photo.
export const thumbUrl = (url) => {
    if (!url || !url.includes('/storage/v1/object/public/')) return null;
    if (!/\.(jpe?g|png|webp)$/i.test(url)) return null;
    return url.replace(/(\.[a-z0-9]+)$/i, '_thumb$1');
};
