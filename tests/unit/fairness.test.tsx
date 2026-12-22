import { describe, expect, it } from "vitest";
import { act, fireEvent, render, waitFor, within } from "@testing-library/react";
import { createMockRoom, linkMockRooms } from "@baditaflorin/mesh-common/testing";
import type { YRoom } from "@baditaflorin/mesh-common";
import { Feature } from "../../src/Feature";
import { config } from "../../src/config";

/** Phones in one room, every update relayed to all the others. */
function phones(ids: string[]) {
  const rooms = ids.map((peerId) => createMockRoom({ peerId }));
  const links = rooms.flatMap((a, i) => rooms.slice(i + 1).map((b) => linkMockRooms(a, b)));
  const views = rooms.map((room) => render(<Feature room={room} config={config} />).container);
  return { rooms, views, unlink: () => links.forEach((off) => off()) };
}

/** The current round's commit or reveal map, found by name. */
function roundMap(room: YRoom, kind: "commits" | "reveals") {
  const names = [...room.doc.share.keys()].filter((n) => n.endsWith(`:${kind}`));
  const maps = names.map((n) => room.doc.getMap<unknown>(n)).filter((m) => m.size > 0);
  return maps[maps.length - 1];
}

/** What a cheating phone can do without knowing any salt: claim another's entry. */
function copyEntry(room: YRoom, kind: "commits" | "reveals", from: string, to: string) {
  const map = roundMap(room, kind)!;
  const slot = [...map.keys()].find((k) => k.endsWith(`:${from}`))!;
  act(() => void map.set(slot.replace(/[^:]+$/, to), map.get(slot)));
}

const settle = () => act(() => new Promise<void>((done) => setTimeout(done, 150)));

const role = (view: HTMLElement) => view.querySelector(".wf-role strong")?.textContent;
const click = (view: HTMLElement, name: RegExp) =>
  fireEvent.click(within(view).getByRole("button", { name }));

function seated(ids: string[]) {
  localStorage.setItem(`${config.storagePrefix}:displayName`, "player");
  const table = phones(ids);
  table.views.forEach((v) => click(v, /join/));
  return table;
}

/** Two honest phones, plus a player entry the cheater controls. */
function withCheater() {
  const table = seated(["a", "b"]);
  const room = table.rooms[0]!;
  act(() => void room.doc.getMap("players").set("cheat", { name: "cheat" }));
  click(table.views[0]!, /start game/);
  return { room, views: table.views };
}

describe("a fair deal", () => {
  it("deals three players two werewolves and a seer", async () => {
    const { views } = seated(["a", "b", "c"]);
    click(views[0]!, /start game/);
    await waitFor(() => views.forEach((v) => expect(role(v)).toBeTruthy()));
    expect(views.map(role).sort()).toEqual(["Seer", "Werewolf", "Werewolf"]);
  });

  it("gives every player a role when there are more players than listed roles", async () => {
    const { views } = seated(["a", "b", "c", "d", "e", "f", "g", "h", "i"]);
    click(views[0]!, /start game/);
    await waitFor(() => views.forEach((v) => expect(role(v)).toBeTruthy()), { timeout: 10_000 });
    expect(views.map(role).filter((r) => r === "Villager")).toHaveLength(5);
  });

  it("reveals no salt until every listed phone has committed", async () => {
    const { room, views } = withCheater();
    await waitFor(() => expect(roundMap(room, "commits")?.size).toBe(2));
    await settle();
    expect(roundMap(room, "reveals")).toBeUndefined();
    views.forEach((v) => expect(role(v)).toBeUndefined());
  });

  it("does not accept a commitment and salt copied from another phone", async () => {
    const { room, views } = withCheater();
    await waitFor(() => expect(roundMap(room, "commits")?.size).toBe(2));
    copyEntry(room, "commits", "a", "cheat");
    await waitFor(() => expect(roundMap(room, "reveals")?.size).toBe(2));
    copyEntry(room, "reveals", "a", "cheat");
    await settle();
    views.forEach((v) => expect(role(v)).toBeUndefined());
  });

  it("keeps a dealt role when another phone's revealed salt is rewritten", async () => {
    const { rooms, views, unlink } = seated(["a", "b", "c"]);
    click(views[0]!, /start game/);
    await waitFor(() => expect(role(views[0]!)).toBeTruthy());
    const dealt = role(views[0]!);
    unlink();
    const reveals = roundMap(rooms[0]!, "reveals")!;
    act(() => {
      [...reveals.keys()]
        .filter((slot) => !slot.endsWith(":a"))
        .forEach((slot) => reveals.set(slot, { salt: "chosen afterwards", set: "x" }));
    });
    await settle();
    expect(role(views[0]!)).toBe(dealt);
  });
});
