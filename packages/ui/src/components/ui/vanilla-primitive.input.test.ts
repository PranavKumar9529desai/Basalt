import { describe, expect, it } from "vitest";
import { createAgent } from "./agent";
import { mountVanillaInput } from "./vanilla-primitive";

describe("vanilla input option contract", () => {
  it("applies disabled initially and on update to DOM and agent state", async () => {
    const agent = createAgent({ allow: () => true });
    const root = document.createElement("div");
    document.body.appendChild(root);
    let value = "hello";
    const changes: string[] = [];
    const input = mountVanillaInput({
      ariaLabel: "Disabled field",
      value,
      disabled: true,
      onValueChange: (next) => {
        value = next;
        changes.push(next);
        input.update({ value: next });
      },
    });
    root.appendChild(input.element);
    await Promise.resolve();

    const el = input.element as HTMLInputElement;
    expect(el.disabled).toBe(true);
    expect(el.hasAttribute("disabled")).toBe(true);
    expect(el.getAttribute("data-disabled")).toBe("");

    const initial = agent
      .snapshot()
      .find((entry) => entry.label === "Disabled field");
    expect(initial?.component).toBe("input");
    expect(initial?.disabled).toBe(true);
    expect(initial?.actions).toEqual([]);

    const refused = await agent.act({
      steps: [{ ref: initial!.ref, action: "setValue", args: ["blocked"] }],
    });
    expect(refused.ok).toBe(false);
    expect(el.value).toBe("hello");
    expect(changes).toEqual([]);

    input.update({ disabled: false });
    expect(el.disabled).toBe(false);
    expect(el.hasAttribute("disabled")).toBe(false);
    expect(el.hasAttribute("data-disabled")).toBe(false);

    const enabled = agent
      .snapshot()
      .find((entry) => entry.label === "Disabled field");
    expect(enabled?.disabled).toBeUndefined();
    expect(enabled?.actions).toEqual(["setValue", "clear"]);

    const allowed = await agent.act({
      steps: [{ ref: enabled!.ref, action: "setValue", args: ["world"] }],
    });
    expect(allowed.ok).toBe(true);
    expect(value).toBe("world");
    expect(el.value).toBe("world");
    expect(changes).toEqual(["world"]);

    input.update({ disabled: true });
    expect(el.disabled).toBe(true);
    const reDisabled = agent
      .snapshot()
      .find((entry) => entry.label === "Disabled field");
    expect(reDisabled?.disabled).toBe(true);
    expect(reDisabled?.actions).toEqual([]);

    input.destroy();
    root.remove();
  });

  it("applies readOnly initially and on update to DOM and agent state", async () => {
    const agent = createAgent({ allow: () => true });
    const root = document.createElement("div");
    document.body.appendChild(root);
    let value = "locked";
    const changes: string[] = [];
    const input = mountVanillaInput({
      ariaLabel: "Read-only field",
      value,
      readOnly: true,
      onValueChange: (next) => {
        value = next;
        changes.push(next);
        input.update({ value: next });
      },
    });
    root.appendChild(input.element);
    await Promise.resolve();

    const el = input.element as HTMLInputElement;
    expect(el.readOnly).toBe(true);
    expect(el.hasAttribute("readonly")).toBe(true);
    expect(el.getAttribute("data-readonly")).toBe("");

    const initial = agent
      .snapshot()
      .find((entry) => entry.label === "Read-only field");
    expect(initial?.component).toBe("input");
    expect(initial?.disabled).toBe(true);
    expect(initial?.actions).toEqual([]);

    const refused = await agent.act({
      steps: [{ ref: initial!.ref, action: "setValue", args: ["edited"] }],
    });
    expect(refused.ok).toBe(false);
    expect(el.value).toBe("locked");
    expect(changes).toEqual([]);

    input.update({ readOnly: false });
    expect(el.readOnly).toBe(false);
    expect(el.hasAttribute("readonly")).toBe(false);
    expect(el.hasAttribute("data-readonly")).toBe(false);

    const editable = agent
      .snapshot()
      .find((entry) => entry.label === "Read-only field");
    expect(editable?.disabled).toBeUndefined();
    expect(editable?.actions).toEqual(["setValue", "clear"]);

    const allowed = await agent.act({
      steps: [{ ref: editable!.ref, action: "setValue", args: ["editable"] }],
    });
    expect(allowed.ok).toBe(true);
    expect(value).toBe("editable");
    expect(el.value).toBe("editable");
    expect(changes).toEqual(["editable"]);

    input.update({ readOnly: true });
    expect(el.readOnly).toBe(true);
    const reLocked = agent
      .snapshot()
      .find((entry) => entry.label === "Read-only field");
    expect(reLocked?.disabled).toBe(true);
    expect(reLocked?.actions).toEqual([]);

    input.destroy();
    root.remove();
  });

  it("applies required initially and on update to DOM and agent state", async () => {
    const agent = createAgent({ allow: () => true });
    const root = document.createElement("div");
    document.body.appendChild(root);
    let value = "required";
    const input = mountVanillaInput({
      ariaLabel: "Required field",
      value,
      required: true,
      onValueChange: (next) => {
        value = next;
        input.update({ value: next });
      },
    });
    root.appendChild(input.element);
    await Promise.resolve();

    const el = input.element as HTMLInputElement;
    expect(el.required).toBe(true);
    expect(el.hasAttribute("required")).toBe(true);
    expect(el.getAttribute("data-required")).toBe("");

    const initial = agent
      .snapshot()
      .find((entry) => entry.label === "Required field");
    expect(initial?.component).toBe("input");
    expect(initial?.required).toBe(true);
    expect(initial?.actions).toEqual(["setValue", "clear"]);

    input.update({ required: false });
    expect(el.required).toBe(false);
    expect(el.hasAttribute("required")).toBe(false);
    expect(el.hasAttribute("data-required")).toBe(false);

    const optional = agent
      .snapshot()
      .find((entry) => entry.label === "Required field");
    expect(optional?.required).toBeUndefined();
    expect(optional?.actions).toEqual(["setValue", "clear"]);

    const changed = await agent.act({
      steps: [{ ref: optional!.ref, action: "setValue", args: ["optional"] }],
    });
    expect(changed.ok).toBe(true);
    expect(value).toBe("optional");
    expect(el.value).toBe("optional");

    input.update({ required: true });
    expect(el.required).toBe(true);
    const reRequired = agent
      .snapshot()
      .find((entry) => entry.label === "Required field");
    expect(reRequired?.required).toBe(true);

    input.destroy();
    root.remove();
  });

  it("applies type initially and on update while preserving author attributes", async () => {
    const agent = createAgent({ allow: () => true });
    const root = document.createElement("div");
    document.body.appendChild(root);
    let value = "hello";
    const input = mountVanillaInput({
      ariaLabel: "Typed field",
      value,
      type: "search",
      attributes: {
        placeholder: "Find",
        spellcheck: "false",
        "data-author": "yes",
      },
      onValueChange: (next) => {
        value = next;
        input.update({ value: next });
      },
    });
    root.appendChild(input.element);
    await Promise.resolve();

    const el = input.element as HTMLInputElement;
    expect(el.getAttribute("type")).toBe("search");
    expect(el.type).toBe("search");
    expect(el.getAttribute("placeholder")).toBe("Find");
    expect(el.getAttribute("spellcheck")).toBe("false");
    expect(el.getAttribute("data-author")).toBe("yes");

    const initial = agent
      .snapshot()
      .find((entry) => entry.label === "Typed field");
    expect(initial?.component).toBe("input");
    expect(initial?.value).toBe("hello");
    expect(initial?.actions).toEqual(["setValue", "clear"]);

    input.update({ type: "email" });
    expect(el.getAttribute("type")).toBe("email");
    expect(el.type).toBe("email");
    expect(el.getAttribute("placeholder")).toBe("Find");
    expect(el.getAttribute("spellcheck")).toBe("false");
    expect(el.getAttribute("data-author")).toBe("yes");

    const changed = await agent.act({
      steps: [
        { ref: initial!.ref, action: "setValue", args: ["a@b.example"] },
      ],
    });
    expect(changed.ok).toBe(true);
    expect(value).toBe("a@b.example");
    expect(el.value).toBe("a@b.example");

    input.update({ type: undefined });
    expect(el.hasAttribute("type")).toBe(false);
    expect(el.type).toBe("text");

    input.update({ type: "number" });
    expect(el.getAttribute("type")).toBe("number");
    expect(el.type).toBe("number");

    input.destroy();
    root.remove();
  });

  it("preserves author attributes and setAttributes alongside option updates", () => {
    const input = mountVanillaInput({
      ariaLabel: "Author field",
      value: "value",
      attributes: {
        placeholder: "Hint",
        "data-keep": "yes",
      },
    });
    const el = input.element as HTMLInputElement;
    expect(el.getAttribute("placeholder")).toBe("Hint");
    expect(el.getAttribute("data-keep")).toBe("yes");

    input.update({
      disabled: true,
      readOnly: true,
      required: true,
      type: "date",
    });
    expect(el.disabled).toBe(true);
    expect(el.readOnly).toBe(true);
    expect(el.required).toBe(true);
    expect(el.getAttribute("type")).toBe("date");
    expect(el.getAttribute("placeholder")).toBe("Hint");
    expect(el.getAttribute("data-keep")).toBe("yes");

    input.setAttributes({ "data-only": "kept" });
    expect(el.getAttribute("data-only")).toBe("kept");
    expect(el.hasAttribute("data-keep")).toBe(false);
    expect(el.hasAttribute("placeholder")).toBe(false);
    expect(el.disabled).toBe(true);
    expect(el.readOnly).toBe(true);
    expect(el.required).toBe(true);
    expect(el.getAttribute("type")).toBe("date");

    input.update({
      disabled: false,
      readOnly: false,
      required: false,
      type: undefined,
    });
    expect(el.disabled).toBe(false);
    expect(el.readOnly).toBe(false);
    expect(el.required).toBe(false);
    expect(el.hasAttribute("type")).toBe(false);
    expect(el.getAttribute("data-only")).toBe("kept");

    input.setAttributes({ disabled: true, readonly: "" });
    expect(el.disabled).toBe(true);
    expect(el.readOnly).toBe(true);

    input.setAttributes({});
    expect(el.disabled).toBe(false);
    expect(el.readOnly).toBe(false);
    expect(el.hasAttribute("data-only")).toBe(false);

    input.destroy();
  });
});
