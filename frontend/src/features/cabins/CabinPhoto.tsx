import { useState } from "react";

const sizeClass = "size-12 rounded object-cover";

/** The cabin's photo, or a grey placeholder when it has none or the link is broken. */
export function CabinPhoto({ url, name }: { url: string | null; name: string }) {
  const [broken, setBroken] = useState(false);

  if (url === null || broken) {
    return (
      <div role="img" aria-label={`No photo of ${name}`} className={`${sizeClass} bg-gray-200`} />
    );
  }
  return (
    <img src={url} alt={`Photo of ${name}`} onError={() => setBroken(true)} className={sizeClass} />
  );
}
