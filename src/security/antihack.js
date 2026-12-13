// Antihack + antispam (siempre activos).
// - Estafas de cuentas hackeadas: texto, links, archivos y capturas (OCR).
// - Spam: ráfagas, mensajes repetidos y el mismo mensaje en varios canales.
// - Al detectar: borra, aísla (timeout) y registra en el canal de logs.
import crypto from "node:crypto";
import {
  EmbedBuilder,
  Events,
  PermissionFlagsBits,
} from "discord.js";
import { config } from "../config.js";
import { bumpStat, guildState, saveState } from "../store.js";
import { silenciarBorrados, sendSecurityLog } from "../logs.js";
import {
  ACORTADOR,
  ARCHIVO_PELIGROSO,
  DOMINIO_PHISHING,
  ESTAFA,
  HACKEO,
  LINK,
  motivoDeOcr,
  motivoDeTexto,
} from "./patterns.js";
import { leer } from "./ocr.js";

const HORA = 60 * 60 * 1000;
const AISLAMIENTO_HACK_MS = HORA;
const AISLAMIENTO_SPAM_MS = 2 * HORA;

const VENTANA_MS = 2 * 60 * 1000;
const CANALES_MINIMOS = 3;

const SPAM_RAFAGA = { mensajes: 7, ms: 8 * 1000 };
const SPAM_REPETIDO = { mensajes: 4, ms: 30 * 1000 };
const SPAM_MENCIONES = 8;

const MAX_IMAGEN_BYTES = 10 * 1024 * 1024;
const MAX_HASHES = 1000;

let client = null;
const cacheImagen = new Map();
const recientes = new Map();
const enProceso = new Map();

const ok = (p) => p.then(() => true, () => false);
const textoDuracion = (ms) => `${ms / HORA} hora${ms / HORA === 1 ? "" : "s"}`;

function esExento(member) {
  if (!member) return false;
  const p = member.permissions;
  if (
    p.has(PermissionFlagsBits.Administrator) ||
    p.has(PermissionFlagsBits.ManageMessages) ||
    p.has(PermissionFlagsBits.ModerateMembers) ||
    p.has(PermissionFlagsBits.ManageRoles)
  ) {
    return true;
  }
  return member.roles.cache.some((r) => config.roles.staff.includes(r.id));
}

function vista(m) {
  const snaps = [...(m.messageSnapshots?.values?.() ?? [])];
  const embeds = [...(m.embeds ?? []), ...snaps.flatMap((s) => [...(s.embeds ?? [])])];
  const textoEmbeds = embeds
    .map((e) =>
      [
        e.title,
        e.description,
        ...(e.fields ?? []).map((f) => `${f.name} ${f.value}`),
        e.footer?.text,
      ]
        .filter(Boolean)
        .join("\n")
    )
    .join("\n");
  const texto = [m.content, ...snaps.map((s) => s.content), textoEmbeds]
    .filter(Boolean)
    .join("\n");
  const adjuntos = [
    ...m.attachments.values(),
    ...snaps.flatMap((s) => [...(s.attachments?.values?.() ?? [])]),
  ];
  return { texto, adjuntos, reenviado: snaps.length > 0 };
}

const imagenesDe = (adjuntos) =>
  adjuntos.filter(
    (a) =>
      a.contentType?.startsWith("image/") ||
      /\.(?:png|jpe?g|webp|gif|bmp)$/i.test(a.name ?? "")
  );

const archivosDe = (adjuntos) =>
  adjuntos.filter((a) => ARCHIVO_PELIGROSO.test(a.name ?? ""));

async function bajar(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_IMAGEN_BYTES) throw new Error("imagen demasiado grande");
  return buf;
}

async function analizarImagen(adjunto, g, { ocr = true } = {}) {
  if (adjunto.size && adjunto.size > MAX_IMAGEN_BYTES) return null;
  let info = cacheImagen.get(adjunto.id);
  try {
    if (!info) {
      const buf = await bajar(adjunto.url);
      info = {
        hash: crypto.createHash("sha1").update(buf).digest("hex"),
        buf,
        texto: null,
      };
      cacheImagen.set(adjunto.id, info);
      if (cacheImagen.size > 300) cacheImagen.delete(cacheImagen.keys().next().value);
    }
    if ((g.scamHashes ?? []).includes(info.hash)) {
      return { motivo: "imagen de estafa ya detectada antes", hash: info.hash };
    }
    if (!ocr) return { motivo: null, hash: info.hash };
    if (info.texto === null) {
      info.texto = await leer(info.buf);
      info.buf = null;
    }
    return { motivo: motivoDeOcr(info.texto), hash: info.hash };
  } catch {
    return null;
  }
}

async function analizarMensaje(message, g, opciones = {}) {
  const { texto, adjuntos, reenviado } = vista(message);
  const imgs = imagenesDe(adjuntos);
  const hayLink = LINK.test(texto);

  const peligrosos = archivosDe(adjuntos);
  if (peligrosos.length) {
    return { motivo: `archivo ejecutable (${peligrosos[0].name})`, hashes: [] };
  }

  const deTexto = motivoDeTexto(texto, hayLink, imgs.length > 0);
  if (deTexto) return { motivo: deTexto, hashes: [] };

  const sinMenciones = texto.replace(/<@[!&]?\d+>|@\S+/g, "").replace(/\s+/g, "");
  const soloMencion = /<@!?\d+>|@\S+/.test(texto) && sinMenciones === "";
  if (soloMencion && (imgs.length >= 2 || (reenviado && imgs.length >= 1))) {
    return {
      motivo: reenviado
        ? "mensaje reenviado con capturas y una mención (patrón típico de cuentas hackeadas)"
        : "varias capturas con una mención y sin texto (patrón típico de cuentas hackeadas)",
      hashes: [],
    };
  }

  if (!config.security.ocr) return null;

  const hashes = [];
  for (const img of imgs.slice(0, 6)) {
    const r = await analizarImagen(img, g, opciones);
    if (!r) continue;
    if (r.hash) hashes.push(r.hash);
    if (r.motivo) return { motivo: r.motivo, hashes };
  }
  return null;
}

async function sancionar({
  guild,
  user,
  member,
  mensajes,
  motivo,
  duracionMs,
  tipo,
  canalId,
  contenido,
  hashes = [],
}) {
  const key = `${guild.id}:${user.id}`;
  enProceso.set(key, Date.now() + 60_000);

  silenciarBorrados(mensajes.map((m) => m.id));
  for (const m of mensajes) await m.delete().catch(() => {});

  let aislado = false;
  if (member?.moderatable) {
    aislado = await ok(
      member.timeout(duracionMs, `${tipo}: ${motivo}`.slice(0, 500))
    );
  }

  const g = guildState(guild.id);
  if (tipo === "Antihack" && hashes.length) {
    g.scamHashes ??= [];
    for (const h of hashes) if (!g.scamHashes.includes(h)) g.scamHashes.push(h);
    if (g.scamHashes.length > MAX_HASHES) {
      g.scamHashes.splice(0, g.scamHashes.length - MAX_HASHES);
    }
    saveState();
  }

  bumpStat(guild.id, tipo === "Antihack" ? "scam" : "spam");

  const log = new EmbedBuilder()
    .setColor(0xe74c3c)
    .setTitle(`🛡️ ${tipo}`)
    .setDescription(
      `<@${user.id}> ${
        aislado
          ? `fue aislado ${textoDuracion(duracionMs)} y`
          : "NO pudo ser aislado (jerarquía/permisos), pero"
      } se eliminaron ${mensajes.length} mensaje${mensajes.length === 1 ? "" : "s"}.\n` +
        `**Motivo:** ${motivo}${canalId ? `\n**Canal:** <#${canalId}>` : ""}\n` +
        `**Contenido:** \`${((contenido || "").slice(0, 300) || "(solo imagen)").replace(/`/g, "'")}\``
    )
    .setTimestamp();

  await sendSecurityLog(guild, log);

  await user
    .send(
      `**${guild.name}**\nDetectamos ${
        tipo === "Antihack" ? "un mensaje sospechoso" : "spam"
      } en tu cuenta (${motivo}) y lo eliminamos.` +
        (aislado ? `\nQuedaste aislado ${textoDuracion(duracionMs)}.` : "") +
        "\nSi tu cuenta fue hackeada, cambiá tu contraseña y activá la verificación en dos pasos."
    )
    .catch(() => {});
}

function detectarSpam(message, key) {
  const ahora = Date.now();
  const v = vista(message);
  const texto = v.texto.toLowerCase().replace(/\s+/g, " ").trim();
  const firma = `${texto}|${v.adjuntos.map((a) => a.size).sort().join(",")}`;
  const lista = (recientes.get(key) ?? []).filter((r) => ahora - r.ts < VENTANA_MS);
  lista.push({ canal: message.channelId, msg: message, firma, ts: ahora });
  recientes.set(key, lista);

  const menciones = new Set([...v.texto.matchAll(/<@!?(\d+)>/g)].map((x) => x[1])).size;
  if (menciones >= SPAM_MENCIONES) {
    return {
      motivo: `mención a ${menciones} personas en un solo mensaje`,
      mensajes: [message],
    };
  }

  const rafaga = lista.filter((r) => ahora - r.ts < SPAM_RAFAGA.ms);
  if (rafaga.length >= SPAM_RAFAGA.mensajes) {
    return {
      motivo: `${rafaga.length} mensajes en menos de ${SPAM_RAFAGA.ms / 1000} segundos`,
      mensajes: rafaga.map((r) => r.msg),
    };
  }

  if (firma !== "|") {
    const iguales = lista.filter(
      (r) => r.firma === firma && ahora - r.ts < SPAM_REPETIDO.ms
    );
    if (iguales.length >= SPAM_REPETIDO.mensajes) {
      return {
        motivo: `el mismo mensaje repetido ${iguales.length} veces`,
        mensajes: iguales.map((r) => r.msg),
      };
    }
    const enCanales = new Set(
      lista.filter((r) => r.firma === firma).map((r) => r.canal)
    ).size;
    if (enCanales >= CANALES_MINIMOS) {
      return {
        motivo: `el mismo mensaje en ${enCanales} canales`,
        mensajes: lista.filter((r) => r.firma === firma).map((r) => r.msg),
        repetidoEnCanales: true,
      };
    }
  }
  return null;
}

async function revisar(message) {
  if (!message.guild || !message.author || message.author.bot || message.system) return;
  const { guild, member } = message;
  const key = `${guild.id}:${message.author.id}`;

  if ((enProceso.get(key) ?? 0) > Date.now()) {
    silenciarBorrados([message.id]);
    await message.delete().catch(() => {});
    return;
  }
  if (esExento(member)) return;

  const spam = detectarSpam(message, key);
  if (spam) {
    recientes.delete(key);
    const v = vista(message);
    const esHack =
      spam.repetidoEnCanales && (LINK.test(v.texto) || v.adjuntos.length > 0);
    await sancionar({
      guild,
      user: message.author,
      member,
      mensajes: spam.mensajes,
      motivo: spam.motivo,
      duracionMs: esHack ? AISLAMIENTO_HACK_MS : AISLAMIENTO_SPAM_MS,
      tipo: esHack ? "Antihack" : "Antispam",
      canalId: message.channelId,
      contenido: v.texto,
    });
    return;
  }

  const g = guildState(guild.id);
  const r = await analizarMensaje(message, g);
  if (!r) return;
  if ((enProceso.get(key) ?? 0) > Date.now()) {
    silenciarBorrados([message.id]);
    await message.delete().catch(() => {});
    return;
  }
  recientes.delete(key);
  await sancionar({
    guild,
    user: message.author,
    member,
    mensajes: [message],
    motivo: r.motivo,
    duracionMs: AISLAMIENTO_HACK_MS,
    tipo: "Antihack",
    canalId: message.channelId,
    contenido: vista(message).texto,
    hashes: r.hashes,
  });
}

async function revisarEdicion(message) {
  if (!message.guild || !message.author || message.author.bot || message.system) return;
  const { guild, member } = message;
  const key = `${guild.id}:${message.author.id}`;

  if ((enProceso.get(key) ?? 0) > Date.now()) {
    silenciarBorrados([message.id]);
    await message.delete().catch(() => {});
    return;
  }
  if (esExento(member)) return;

  const r = await analizarMensaje(message, guildState(guild.id));
  if (!r) return;

  await sancionar({
    guild,
    user: message.author,
    member,
    mensajes: [message],
    motivo: `${r.motivo} (en mensaje editado)`,
    duracionMs: AISLAMIENTO_HACK_MS,
    tipo: "Antihack",
    canalId: message.channelId,
    contenido: vista(message).texto,
    hashes: r.hashes,
  });
}

/* --------------------------- revisión al iniciar --------------------------- */

let escaneando = false;

async function escanearServidor(guild) {
  const g = guildState(guild.id);
  const me = guild.members.me ?? (await guild.members.fetchMe().catch(() => null));
  if (!me) return { canales: 0, usuarios: 0 };

  const dias = Number(process.env.SECURITY_SCAN_DAYS ?? 3);
  const paginas = Number(process.env.SECURITY_SCAN_PAGES ?? 1);
  const desde = Date.now() - dias * 24 * HORA;
  const cacheMiembros = new Map();

  const miembro = async (id) => {
    if (!cacheMiembros.has(id)) {
      cacheMiembros.set(id, await guild.members.fetch(id).catch(() => null));
    }
    return cacheMiembros.get(id);
  };

  const culpables = new Map();
  let canales = 0;

  const lista = [...guild.channels.cache.values()].filter(
    (c) =>
      c.isTextBased() &&
      !c.isThread() &&
      c.viewable &&
      c.permissionsFor(me)?.has(PermissionFlagsBits.ReadMessageHistory)
  );

  for (const canal of lista) {
    canales++;
    let antes;
    for (let pagina = 0; pagina < paginas; pagina++) {
      const lote = await canal.messages
        .fetch({ limit: 100, ...(antes ? { before: antes } : {}) })
        .catch(() => null);
      if (!lote?.size) break;
      antes = lote.last().id;

      for (const msg of lote.values()) {
        if (msg.createdTimestamp < desde) {
          antes = null;
          continue;
        }
        if (msg.author.bot || msg.system) continue;
        const ya = culpables.get(msg.author.id);
        const vm = vista(msg);
        if (!vm.texto && !vm.adjuntos.length) continue;

        const mem = await miembro(msg.author.id);
        if (mem && esExento(mem)) continue;

        const r = await analizarMensaje(msg, g);
        if (!r) continue;

        const c =
          ya ?? {
            user: msg.author,
            member: mem,
            mensajes: [],
            motivo: r.motivo,
            hashes: [],
            canalId: msg.channelId,
            contenido: vm.texto,
          };
        c.mensajes.push(msg);
        c.hashes.push(...r.hashes);
        culpables.set(msg.author.id, c);
      }
      if (antes === null) break;
    }
  }

  for (const c of culpables.values()) {
    await sancionar({
      guild,
      user: c.user,
      member: c.member,
      mensajes: c.mensajes,
      motivo: `${c.motivo} (detectado al revisar mensajes anteriores)`,
      duracionMs: AISLAMIENTO_HACK_MS,
      tipo: "Antihack",
      canalId: c.canalId,
      contenido: c.contenido,
      hashes: c.hashes,
    });
  }
  return { canales, usuarios: culpables.size };
}

async function escanearInicio(c) {
  if (escaneando) return;
  escaneando = true;
  try {
    for (const guild of c.guilds.cache.values()) {
      try {
        const { canales, usuarios } = await escanearServidor(guild);
        console.log(
          `🔎 Revisión inicial de ${guild.name}: ${canales} canales, ${usuarios} cuenta(s) sancionada(s).`
        );
      } catch (e) {
        console.error(`Revisión inicial de ${guild.name}:`, e.message);
      }
    }
  } finally {
    escaneando = false;
  }
}

/* --------------------------------- arranque -------------------------------- */

export function initAntihack(c) {
  client = c;

  setInterval(() => {
    const limite = Date.now() - VENTANA_MS;
    for (const [k, lista] of recientes) {
      const vigentes = lista.filter((r) => r.ts > limite);
      if (vigentes.length) recientes.set(k, vigentes);
      else recientes.delete(k);
    }
    const ahora = Date.now();
    for (const [k, hasta] of enProceso) if (hasta < ahora) enProceso.delete(k);
  }, 60_000).unref();

  c.on(Events.MessageCreate, (m) => {
    revisar(m).catch((e) => console.error("Error en antihack:", e));
  });
  c.on(Events.MessageUpdate, (_, nuevo) => {
    revisarEdicion(nuevo).catch((e) => console.error("Error en antihack (edición):", e));
  });

  if (config.security.scanOnStart) {
    c.once(Events.ClientReady, () => {
      escanearInicio(c).catch((e) => console.error("Error en revisión inicial:", e));
    });
  }

  console.log(
    `🛡️ Antihack + antispam activos${config.security.ocr ? " (con OCR)" : " (sin OCR)"}.`
  );
}
