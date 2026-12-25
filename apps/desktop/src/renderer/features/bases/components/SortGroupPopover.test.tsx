import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BaseResult } from "../types";
import { useEffect, useRef } from "react";
import { signal } from "@workspace/utils/pure";
import {
  mountSortPopover,
  type NativeSortPopoverHandle,
} from "./native/sortGroupPopover";
import type { BaseSort } from "./ListBody.helpers";

function SortPopover({
  result,
  activeSort,
  patch,
  onNotice,
}: {
  result: BaseResult | null;
  activeSort: BaseSort[];
  patch: (change: any) => Promise<void>;
  onNotice: (message: string) => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<NativeSortPopoverHandle | null>(null);
  const resultRef = useRef(signal<BaseResult | null>(result));
  const sortRef = useRef(signal<BaseSort[]>(activeSort));
  const callbacksRef = useRef({ patch, onNotice });
  callbacksRef.current = { patch, onNotice };
  useEffect(() => {
    resultRef.current.set(result);
  }, [result]);
  useEffect(() => {
    sortRef.current.set(activeSort);
  }, [activeSort]);
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const handle = mountSortPopover({
      result: resultRef.current,
      activeSort: sortRef.current,
      patch: (change) => callbacksRef.current.patch(change as never),
      onNotice: (msg) => callbacksRef.current.onNotice(msg),
    });
    handleRef.current = handle;
    host.appendChild(handle.element);
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
  }, []);
  return <div ref={hostRef} className="inline-flex" />;
}

const result = {
  properties: [
    { id: "file.name", label: "Title", icon: "tag" },
    { id: "status", label: "Status", icon: "tag" },
  ],
  columns: [
    { id: "file.name", name: "File name", kind: "text", editable: false },
    { id: "status", name: "Status", kind: "text", editable: true },
  ],
} as unknown as BaseResult;

describe("SortPopover direction labels", () => {
  afterEach(() => {
    cleanup();
  });

  it("names each direction toggle with the spec template for both directions", async () => {
    render(
      <SortPopover
        result={result}
        activeSort={[
          { property: "file.name", direction: "asc" },
          { property: "status", direction: "desc" },
        ]}
        patch={vi.fn().mockResolvedValue(null)}
        onNotice={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Sort/ }));

    await waitFor(() =>
      expect(
        screen.getByRole("button", {
          name: "Toggle sort direction for file.name (currently ascending)",
        }),
      ).toBeTruthy(),
    );
    expect(
      screen.getByRole("button", {
        name: "Toggle sort direction for status (currently descending)",
      }),
    ).toBeTruthy();
  });

  it("does not offer a Manual sort option", async () => {
    render(
      <SortPopover
        result={result}
        activeSort={[]}
        patch={vi.fn().mockResolvedValue(null)}
        onNotice={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Sort/ }));

    await waitFor(() => expect(screen.getByText("Status")).toBeInTheDocument());
    expect(screen.queryByText("Manual")).toBeNull();
    expect(screen.queryByText(/Folders first/)).toBeNull();
  });
});
