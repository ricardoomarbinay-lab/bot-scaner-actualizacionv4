// Anti-dox: detecta datos personales (DNI, CUIL/CUIT, teléfono, dirección,
// nombre completo, amenazas de dox) y actúa al instante: borra el mensaje y banea.
// El staff queda exento para poder moderar/reportar sin autobanearse.
import { EmbedBuilder, Events, PermissionFlagsBits } from "discord.js";
import { config } from "../config.js";
import { bumpStat } from "../store.js";
import { silenciarBorrados, silenciarAutor, sendSecurityLog } from "../logs.js";
import { detectDox } from "./patterns.js";
import { leer } from "./ocr.js";

const MAX_IMAGEN_BYTES = 10 * 1024 * 1024;
const enProceso = new Map(); // "guild:user" -> ts
const ok = (p) => p.then(() => true, () => false);

let iniciado = false;
const ultimas = [];
const errores = [];

export function estadoAntiDox() {
  return {
    iniciado,
    ultimas: [...ultimas].slice(-5),
    errores: [...errores].slice(-5),
  };
}

export function estaExento(member) {
  return esExento(member);
}

function esExento(member) {
  if (!member) return true;
  if (member.user.bot) return true;
  if (member.id === member.guild.ownerId) return true;
  const p = member.permissions;
  if (
    p.has(PermissionFlagsBits.Administrator) ||
    p.has(PermissionFlagsBits.ManageMessages) ||
    p.has(PermissionFlagsBits.ModerateMembers) ||
    p.has(PermissionFlagsBits.ManageRoles) ||
    p.has(PermissionFlagsBits.BanMembers)
  ) {
    return true;
  }
  return member.roles.cache.some((r) => config.roles.staff.includes(r.id));
}

function textoDe(message) {
  const snaps = [...(message.messageSnapshots?.values?.() ?? [])];
  const embeds = [
    ...(message.embeds ?? []),
    ...snaps.flatMap((s) => [...(s.embeds ?? [])]),
  ];
  const deEmbeds = embeds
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
  return [message.content, ...snaps.map((s) => s.content), deEmbeds]
    .filter(Boolean)
    .join("\n");
}

async function castigar(message, member, info) {
  const { guild, author } = message;
  const key = `${guild.id}:${author.id}`;
  if (enProceso.has(key)) return;
  enProceso.set(key, Date.now());

  silenciarBorrados([message.id]);
  silenciarAutor(guild.id, author.id, 120_000);

  // Borrar y banear en paralelo: no esperamos una cosa para hacer la otra.
  const borrado = message.delete().catch(() => {});
  const baneo = member?.bannable
    ? ok(
        member.ban({
          reason: "Dox",
          deleteMessageSeconds: 7 * 24 * 60 * 60,
        })
      )
    : Promise.resolve(false);

  const [baneado] = await Promise.all([baneo, borrado]);

  let contenido = "";
  if (!baneado) {
    // No se pudo banear (jerarquía): al menos se contiene 28 días.
    if (member?.moderatable) {
      await ok(member.timeout(28 * 24 * 60 * 60 * 1000, "Dox"));
      contenido = "⚠️ No pude banearlo (jerarquía); le puse 28 días de aislamiento.";
    } else {
      contenido = "❌ No pude banearlo ni aislarlo: revisá la jerarquía del bot.";
    }
  }

  bumpStat(guild.id, "dox");
  ultimas.push({
    ts: Date.now(),
    userId: author.id,
    tag: author.tag,
    tipo: info.tipo,
    canal: message.channelId,
  });
  if (ultimas.length > 20) ultimas.shift();

  const embed = new EmbedBuilder()
    .setColor(0x992d22)
    .setTitle("🚨 DOX detectado")
    .setDescription(
      `<@${author.id}> ${baneado ? "fue **baneado**" : "no pudo ser baneado"} al instante.\n` +
        `**Motivo:** Dox\n` +
        `**Tipo:** ${info.tipo}\n` +
        `**Evidencia:** \`${String(info.evidencia).replace(/`/g, "'").slice(0, 300)}\`\n` +
        `**Canal:** <#${message.channelId}>` +
        (contenido ? `\n${contenido}` : "")
    )
    .setTimestamp();

  await sendSecurityLog(guild, embed, { alert: true });

  await author
    .send(
      `**${guild.name}**\nFuiste baneado por compartir datos personales de terceros (dox).\n` +
        "Si creés que fue un error, contactá al staff del servidor."
    )
    .catch(() => {});
}

async function revisarImagenes(message, member) {
  if (!config.security.ocr) return;
  if (enProceso.has(`${message.guild.id}:${message.author.id}`)) return;

  const imagenes = [...message.attachments.values()].filter(
    (a) =>
      (a.contentType?.startsWith("image/") ||
        /\.(?:png|jpe?g|webp|bmp)$/i.test(a.name ?? "")) &&
      (!a.size || a.size <= MAX_IMAGEN_BYTES)
  );
  if (!imagenes.length) return;

  for (const img of imagenes.slice(0, 3)) {
    try {
      const res = await fetch(img.url, { signal: AbortSignal.timeout(15_000) });
      if (!res.ok) continue;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > MAX_IMAGEN_BYTES) continue;
      const texto = await leer(buf);
      const info = detectDox(texto);
      if (info) {
        await castigar(
          message,
          member ?? message.member,
          { ...info, tipo: `${info.tipo} (en captura)` }
        );
        return;
      }
    } catch {
      /* imagen inaccesible */
    }
  }
}

async function revisar(message) {
  if (!message.guild || !message.author || message.author.bot || message.system) return;

  const member =
    message.member ??
    message.guild.members.cache.get(message.author.id) ??
    (await message.guild.members.fetch(message.author.id).catch(() => null));

  if (!member || esExento(member)) return;
  if (enProceso.has(`${message.guild.id}:${message.author.id}`)) {
    silenciarBorrados([message.id]);
    await message.delete().catch(() => {});
    return;
  }

  const info = detectDox(textoDe(message));
  if (config.security.debug) {
    console.log(
      `[anti-dox] ${message.author.tag}: ${info ? "DETECTADO (" + info.tipo + ")" : "sin coincidencia"}`
    );
  }
  if (info) {
    await castigar(message, member, info);
    return;
  }

  revisarImagenes(message, member).catch(() => {});
}

export function initAntiDox(client) {
  iniciado = true;

  client.on(Events.MessageCreate, (m) => {
    revisar(m).catch((e) => {
      errores.push({ ts: Date.now(), error: e.message });
      if (errores.length > 20) errores.shift();
      console.error("Error en anti-dox:", e);
    });
  });

  client.on(Events.MessageUpdate, (_, nuevo) => {
    if (!nuevo.guild) return;
    revisar(nuevo).catch((e) => {
      errores.push({ ts: Date.now(), error: e.message });
      if (errores.length > 20) errores.shift();
      console.error("Error en anti-dox (edición):", e);
    });
  });

  console.log("🚫 Anti-dox activo (ban + borrado inmediato).");
}
