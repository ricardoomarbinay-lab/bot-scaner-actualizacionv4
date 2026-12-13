import fs from "node:fs";
import path from "node:path";

const DIR = process.env.DATA_DIR || path.join(process.cwd(), "data");
const FILE = path.join(DIR, "state.json");

let state = { guilds: {} };
try {
  state = JSON.parse(fs.readFileSync(FILE, "utf8"));
} catch {
  /* primer arranque */
}
state.guilds ??= {};

export function guildState(guildId) {
  state.guilds[guildId] ??= {};
  return state.guilds[guildId];
}

let pending = null;

export function saveState() {
  if (pending) return;
  pending = setTimeout(() => {
    pending = null;
    try {
      fs.mkdirSync(DIR, { recursive: true });
      fs.writeFileSync(FILE, JSON.stringify(state));
    } catch (e) {
      console.error("No se pudo guardar el estado:", e.message);
    }
  }, 250);
  pending.unref?.();
}

export function bumpStat(guildId, key) {
  const g = guildState(guildId);
  g.stats ??= {};
  g.stats[key] = (g.stats[key] ?? 0) + 1;
  saveState();
}
