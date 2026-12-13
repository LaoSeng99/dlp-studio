/** Display only: hides query values, which often carry signed tokens. Copy and the real args keep the full URL. */
export const maskQuery = (url: string): string => url.replace(/([?&][^=&#]+=)[^&#]*/g, '$1…');
