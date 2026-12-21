// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";

import { ApiError } from "../api/client";
import { EmptyState } from "./EmptyState";
import { ErrorState } from "./ErrorState";
import { Loading, SLOW_AFTER_MS } from "./Loading";

describe("Loading", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  test("is announced as a status", () => {
    render(<Loading label="Loading cabins…" />);

    expect(screen.getByRole("status").textContent).toContain("Loading cabins…");
  });

  test("shows the slow message only after the delay", () => {
    vi.useFakeTimers();
    render(<Loading slowMessage="Waking up the server…" />);

    act(() => vi.advanceTimersByTime(SLOW_AFTER_MS - 1));
    expect(screen.queryByText("Waking up the server…")).toBeNull();

    act(() => vi.advanceTimersByTime(1));
    screen.getByText("Waking up the server…");
  });

  test("never shows a slow message without one", () => {
    vi.useFakeTimers();
    render(<Loading />);

    act(() => vi.advanceTimersByTime(SLOW_AFTER_MS * 2));
    expect(screen.getByRole("status").textContent).toBe("Loading…");
  });
});

describe("EmptyState", () => {
  test("shows the title and the content", () => {
    render(
      <EmptyState title="No cabins yet">
        <p>Add your first cabin.</p>
      </EmptyState>,
    );

    screen.getByRole("heading", { name: "No cabins yet" });
    screen.getByText("Add your first cabin.");
  });
});

describe("ErrorState", () => {
  test("shows the backend's message for a 4xx", () => {
    render(<ErrorState error={new ApiError(404, "NOT_FOUND", "Cabin not found")} />);

    expect(screen.getByRole("alert").textContent).toBe("Cabin not found");
  });

  test("hides the details of a 5xx", () => {
    render(<ErrorState error={new ApiError(502, "HTTP_502", "Bad Gateway")} />);

    expect(screen.getByRole("alert").textContent).toBe(
      "The server had a problem. Please try again.",
    );
  });

  test("explains a network error", () => {
    render(<ErrorState error={new TypeError("Failed to fetch")} />);

    expect(screen.getByRole("alert").textContent).toBe(
      "Can't reach the server. Check your connection and try again.",
    );
  });

  test("calls onRetry from the Retry button", async () => {
    const onRetry = vi.fn();
    render(<ErrorState error={new TypeError("Failed to fetch")} onRetry={onRetry} />);

    await userEvent.click(screen.getByRole("button", { name: "Retry" }));

    expect(onRetry).toHaveBeenCalledOnce();
  });

  test("has no Retry button without onRetry", () => {
    render(<ErrorState error={new TypeError("Failed to fetch")} />);

    expect(screen.queryByRole("button")).toBeNull();
  });
});
