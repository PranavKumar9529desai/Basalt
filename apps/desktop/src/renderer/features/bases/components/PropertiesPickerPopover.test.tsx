import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BaseResult } from "../types";
import { useEffect, useRef } from "react";
import { signal, type Signal } from "@workspace/utils/pure";
import {
  mountPropertiesPicker,
  type NativePropertiesPickerHandle,
} from "./native/propertiesPicker";

function PropertiesPickerPopover({
  result,
  patch,
  onNotice,
}: {
  result: BaseResult | null;
  patch: (change: any) => Promise<void>;
  onNotice: (message: string) => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<NativePropertiesPickerHandle | null>(null);
  const resultRef = useRef<Signal<BaseResult | null>>(signal<BaseResult | null>(result));
  const callbacksRef = useRef({ patch, onNotice });
  callbacksRef.current = { patch, onNotice };
  useEffect(() => {
    resultRef.current.set(result);
  }, [result]);
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const handle = mountPropertiesPicker({
      result: resultRef.current,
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
  properties: [{ id: "status", label: "Status", icon: "tag" }],
  columns: [
    { id: "file.name", name: "File name", kind: "text", editable: false },
  ],
} as unknown as BaseResult;

describe("PropertiesPickerPopover", () => {
  afterEach(() => {
    cleanup();
  });

  it("names the property search exactly “Find or create property”", async () => {
    render(
      <PropertiesPickerPopover
        result={result}
        patch={vi.fn().mockResolvedValue(null)}
        onNotice={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Properties/ }));

    await waitFor(() =>
      expect(
        screen.getByRole("textbox", { name: "Find or create property" }),
      ).toBeTruthy(),
    );
  });
});
