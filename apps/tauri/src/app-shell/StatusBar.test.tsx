import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { StatusBar } from "./StatusBar";
import { usePluginsStore } from "../features/plugins";

describe("<StatusBar />", () => {
  it("renders without infinite loop and shows default ready state", () => {
    render(<StatusBar />);
    expect(screen.getByText("Ready")).toBeInTheDocument();
  });

  it("renders dynamic plugin status items", () => {
    usePluginsStore.getState().setStatusBarItem({
      pluginId: "test-timer",
      text: "25:00",
      tooltip: "Pomodoro timer",
    });

    render(<StatusBar />);
    expect(screen.getByText("25:00")).toBeInTheDocument();
  });
});
