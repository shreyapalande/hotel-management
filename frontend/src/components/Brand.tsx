import { CabinMarkIcon } from "./icons";

/** The mark and "Cabins", in the colour of the text around it. Not a link: HomeLink is. */
export function Brand() {
  return (
    <span className="inline-flex items-center gap-2 font-serif text-[1.375rem] leading-none font-medium lg:text-[1.625rem]">
      <CabinMarkIcon />
      Cabins
    </span>
  );
}
