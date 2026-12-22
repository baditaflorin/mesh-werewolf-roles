import { useEffect, useState } from "react";
import {
  MeshNameInput,
  PersonalQR,
  makeScanPayload,
  useFairRng,
  type MeshConfig,
  type YRoom,
} from "@baditaflorin/mesh-common";

type Props = { room: YRoom | null; config: MeshConfig };
type Player = { name: string };
/** A deal lists who is in it, fixed when the game starts. */
type Deal = { players: string[] };

const NAME_KEY = (p: string) => `${p}:displayName`;

const ROLES = [
  "Werewolf",
  "Werewolf",
  "Seer",
  "Doctor",
  "Villager",
  "Villager",
  "Villager",
  "Villager",
];

/** Who the current game was dealt to, or null in the lobby. Anyone can write the doc. */
function dealtPlayers(value: unknown): string[] | null {
  const players = (value as { players?: unknown } | undefined)?.players;
  if (!Array.isArray(players)) return null;
  return players.filter((id): id is string => typeof id === "string");
}

export function Feature({ room, config }: Props) {
  if (!room) {
    return (
      <div className="viral-screen">
        <h1>werewolf roles</h1>
        <p className="viral-status">Connecting…</p>
      </div>
    );
  }
  return <Body room={room} config={config} />;
}

function Body({ room, config }: { room: YRoom; config: MeshConfig }) {
  const [name, setName] = useState(
    () => localStorage.getItem(NAME_KEY(config.storagePrefix)) ?? "",
  );
  const [, rerender] = useState(0);

  useEffect(() => {
    if (name) localStorage.setItem(NAME_KEY(config.storagePrefix), name);
  }, [name, config.storagePrefix]);

  useEffect(() => {
    const ps = room.doc.getMap<Player>("players");
    const meta = room.doc.getMap<Deal>("meta");
    const cb = () => rerender((n) => n + 1);
    ps.observe(cb);
    meta.observe(cb);
    return () => {
      ps.unobserve(cb);
      meta.unobserve(cb);
    };
  }, [room]);

  const players = room.doc.getMap<Player>("players");
  const meta = room.doc.getMap<Deal>("meta");
  const dealt = dealtPlayers(meta.get("deal"));
  const phase = dealt === null ? "lobby" : "dealt";

  const playerList: Array<Player & { id: string }> = [];
  players.forEach((p, k) => playerList.push({ ...p, id: k }));
  playerList.sort((a, b) => a.id.localeCompare(b.id));

  const rng = useFairRng(room, "werewolf-roles", { peerIds: dealt ?? [], minContributors: 3 });
  // A phone left out of the deal had no say in it, so it shows no role.
  const inDeal = dealt?.includes(room.peerId) ?? false;
  const ids = [...new Set(dealt)].sort();
  const roles = rng.shuffle(ids.map((_, i) => ROLES[i] ?? "Villager"));
  const myRole = inDeal && rng.ready ? (roles[ids.indexOf(room.peerId)] ?? null) : null;

  const join = () => {
    if (!name.trim()) return;
    players.set(room.peerId, { name: name.trim() });
  };

  const startGame = () => {
    room.doc.transact(() => {
      rng.rerollRound(); // every phone draws a fresh salt
      meta.set("deal", { players: playerList.map((p) => p.id) });
    });
  };

  const myPayload = makeScanPayload(room.roomId, room.peerId, name.trim() || "anon");
  const amInGame = players.has(room.peerId);

  return (
    <div className="viral-screen">
      <header>
        <h1>werewolf roles</h1>
        <p className="viral-status">
          {playerList.length} players · phase: {phase}
        </p>
      </header>

      <MeshNameInput
        value={name}
        onChange={setName}
        placeholder="your name"
        maxLength={48}
        className="viral-name"
      />

      {phase === "lobby" && (
        <>
          {!amInGame ? (
            <button type="button" className="viral-primary" onClick={join} disabled={!name.trim()}>
              ✓ join the game
            </button>
          ) : (
            <button
              type="button"
              className="viral-primary"
              onClick={startGame}
              disabled={playerList.length < 3}
            >
              🎲 start game (need 3+)
            </button>
          )}
        </>
      )}

      {phase === "dealt" &&
        (myRole ? (
          <div className={`wf-role wf-role-${myRole.toLowerCase()}`}>
            your role: <strong>{myRole}</strong>
          </div>
        ) : (
          <p className="viral-empty">
            {inDeal
              ? `waiting for all ${ids.length} phones in this game…`
              : "this game was dealt without you"}
          </p>
        ))}

      <section>
        <h2 className="viral-section-title">players ({playerList.length})</h2>
        <ul className="viral-tags">
          {playerList.map((p) => (
            <li key={p.id} className={p.id === room.peerId ? "is-me" : ""}>
              <strong>{p.name}</strong>{" "}
              <span style={{ opacity: 0.5 }}>
                {dealt === null ? "✓ joined" : dealt.includes(p.id) ? "🎭 playing" : "sitting out"}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <details>
        <summary className="viral-section-title">my personal QR</summary>
        <PersonalQR payload={myPayload} size={160} />
      </details>
    </div>
  );
}
