// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { CabinPhoto } from "./CabinPhoto";

function src(name: string) {
  return screen.getByRole("img", { name }).getAttribute("src");
}

describe("CabinPhoto", () => {
  it("shows the same drawing for a cabin in both sizes, and another for the next cabin", () => {
    render(
      <>
        <CabinPhoto id={7} url={null} name="Birch" />
        <CabinPhoto id={7} url={null} name="Birch, large" size="large" />
        <CabinPhoto id={8} url={null} name="Cedar" />
      </>,
    );

    expect(src("No photo of Birch")).toBe(src("No photo of Birch, large"));
    expect(src("No photo of Cedar")).not.toBe(src("No photo of Birch"));
  });

  it("falls back to the drawing for a broken link, and tries a corrected one", () => {
    const { rerender } = render(<CabinPhoto id={1} url="https://x.test/bad.jpg" name="Birch" />);
    fireEvent.error(screen.getByRole("img", { name: "Photo of Birch" }));
    screen.getByRole("img", { name: "No photo of Birch" });

    rerender(<CabinPhoto id={1} url="https://x.test/good.jpg" name="Birch" />);
    expect(src("Photo of Birch")).toBe("https://x.test/good.jpg");
  });
});
