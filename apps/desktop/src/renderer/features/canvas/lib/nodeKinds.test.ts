import { describe, expect, it } from "vitest";
import {
  FILE_SIZE,
  GROUP_SIZE,
  LINK_SIZE,
  MIN_NODE_SIZE,
  TEXT_SIZE,
  UNTITLED_GROUP_LABEL,
  VIDEO_LINK_SIZE,
  classifyFileType,
  createFileNode,
  createGroupNode,
  createLinkNode,
  createTextNode,
  fileSizeForPath,
  linkSizeForUrl,
} from "./nodeKinds";

describe("canvas node kinds", () => {
  it("exposes the JSON Canvas default sizes", () => {
    expect(TEXT_SIZE).toEqual({ width: 250, height: 60 });
    expect(LINK_SIZE).toEqual({ width: 400, height: 400 });
    expect(VIDEO_LINK_SIZE).toEqual({ width: 640, height: 360 });
    expect(GROUP_SIZE).toEqual({ width: 400, height: 400 });
    expect(MIN_NODE_SIZE).toEqual({ width: 50, height: 50 });
    expect(FILE_SIZE.audio).toEqual({ width: 400, height: 50 });
  });

  it("creates text nodes with rounded coordinates", () => {
    const node = createTextNode("n1", 1.4, 2.6);
    expect(node).toEqual({
      id: "n1",
      type: "text",
      text: "New Note",
      x: 1,
      y: 3,
      width: 250,
      height: 60,
    });
    const colored = createTextNode("n2", 0, 0, "hello", "1");
    expect(colored.text).toBe("hello");
    expect(colored.color).toBe("1");
  });

  it("creates file and link nodes from their sizes", () => {
    const image = createFileNode("f1", "shot.png", 10, 20);
    expect(image.width).toBe(400);
    expect(image.height).toBe(400);
    expect(image.file).toBe("shot.png");

    const audio = createFileNode("f2", "clip.mp3", 10, 20);
    expect(audio.height).toBe(50);

    const link = createLinkNode("l1", "https://example.com", 5, 6);
    expect(link).toMatchObject({
      id: "l1",
      type: "link",
      url: "https://example.com",
      width: 400,
      height: 400,
    });
  });

  it("sizes video links larger than plain links", () => {
    expect(linkSizeForUrl("https://example.com")).toEqual(LINK_SIZE);
    expect(
      linkSizeForUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ"),
    ).toEqual(VIDEO_LINK_SIZE);
    expect(linkSizeForUrl("https://example.com/demo.webm")).toEqual(
      VIDEO_LINK_SIZE,
    );
  });

  it("creates groups with defaults and explicit sizes", () => {
    expect(UNTITLED_GROUP_LABEL).toBe("Untitled group");
    const group = createGroupNode("g1", undefined, 0, 0);
    expect(group).toMatchObject({
      type: "group",
      label: "Untitled group",
      width: 400,
      height: 400,
    });
    const named = createGroupNode("g1b", "Group", 0, 0);
    expect(named.label).toBe("Group");
    const sized = createGroupNode("g2", "Sized", 1, 2, 620, 480, "3");
    expect(sized).toMatchObject({
      width: 620,
      height: 480,
      color: "3",
    });
  });

  it("classifies file paths and resolves per-kind sizes", () => {
    expect(classifyFileType("photo.png")).toBe("image");
    expect(classifyFileType("voice.m4a")).toBe("audio");
    expect(classifyFileType("note.md")).toBe("file");
    expect(fileSizeForPath("photo.png")).toEqual(FILE_SIZE.image);
    expect(fileSizeForPath("voice.m4a")).toEqual(FILE_SIZE.audio);
    expect(fileSizeForPath("note.md")).toEqual(FILE_SIZE.file);
  });
});
