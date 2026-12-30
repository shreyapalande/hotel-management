import { useState } from "react";

import cabin1 from "../../assets/cabins/cabin-1.svg";
import cabin2 from "../../assets/cabins/cabin-2.svg";
import cabin3 from "../../assets/cabins/cabin-3.svg";
import cabin4 from "../../assets/cabins/cabin-4.svg";
import cabin5 from "../../assets/cabins/cabin-5.svg";
import cabin6 from "../../assets/cabins/cabin-6.svg";

const DRAWINGS = [cabin1, cabin2, cabin3, cabin4, cabin5, cabin6];

const SIZES = {
  /** A table row. max-w-none: otherwise a narrow column squeezes the picture to nothing. */
  small: "size-12 max-w-none rounded object-cover",
  /** The top of a card, as wide as the card. */
  large: "h-[190px] w-full rounded-md object-cover",
};

type CabinPhotoProps = {
  /** Picks the drawing, so a cabin without a photo looks the same everywhere. */
  id: number;
  url: string | null;
  name: string;
  size?: keyof typeof SIZES;
};

/** The cabin's photo, or a drawing when it has none or the link is broken. */
export function CabinPhoto({ id, url, name, size = "small" }: CabinPhotoProps) {
  // Which link was broken, not just that one was: a corrected link is tried straight away.
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null);

  if (url === null || url === brokenUrl) {
    return (
      <img
        src={DRAWINGS[id % DRAWINGS.length]}
        alt={`No photo of ${name}`}
        className={SIZES[size]}
      />
    );
  }
  return (
    <img
      src={url}
      alt={`Photo of ${name}`}
      onError={() => setBrokenUrl(url)}
      className={SIZES[size]}
    />
  );
}
