import React, { useEffect, useState } from 'react';
import { Image } from 'expo-image';
import { thumbUrl } from '../utils/thumb';

// Shows the small thumbnail of a stored photo, and the full photo if no thumbnail exists
// (an image uploaded before thumbnails, or from outside admin).
export default function ThumbImage({ uri, ...props }) {
    const [failed, setFailed] = useState(false);
    useEffect(() => { setFailed(false); }, [uri]);
    const thumb = thumbUrl(uri);
    return (
        <Image
            {...props}
            source={{ uri: failed || !thumb ? uri : thumb }}
            onError={() => { if (!failed && thumb) setFailed(true); }}
        />
    );
}
