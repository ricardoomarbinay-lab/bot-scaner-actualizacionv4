// Registro de eventos del servidor: audit log, mensajes, miembros y voz.
// El canal se configura con /logs canal y queda guardado en data/state.json;
// si no hay configuración, usa LOG_CHANNEL_ID del .env o #staff-logs.
import {
  AuditLogEvent,
  EmbedBuilder,
  Events,
  MessageFlags,
  PermissionFlagsBits,
  PermissionsBitField,
  SlashCommandBuilder,
} from "discord.js";
import { config } from "./config.js";
import { guildState, saveState } from "./store.js";
import { v2FromEmbed } from "./ui.js";

let client = null;

const C = {
  rojo: 0xda373c,
  verde: 0x23a559,
  amarillo: 0xf0b232,
  azul: 0x5865f2,
  naranja: 0xe67e22,
  gris: 0x95a5a6,
};

export const CATEGORIAS = {
  bans: "Bans, kicks y timeouts",
  canales: "Canales",
  roles: "Roles",
  mensajes: "Mensajes",
  servidor: "Servidor, invitaciones y webhooks",
  voz: "Voz",
  seguridad: "Seguridad (antihack / anti-dox)",
};

export function logCfg(guildId) {
  const g = guildState(guildId);
  g.logs ??= {};
  g.logs.enabled ??= true;
  g.logs.categories ??= Object.keys(CATEGORIAS);
  return g.logs;
}

export function logChannelId(guildId) {
  return (
    logCfg(guildId).channelId ||
    process.env.LOG_CHANNEL_ID ||
    config.channels.staffLog
  );
}

export async function sendLog(
  guild,
  embed,
  { force = false, category = null, content = undefined, allowedMentions = { parse: [] } } = {}
) {
  const c = logCfg(guild.id);
  if (!force) {
    if (!c.enabled) return;
    if (category && !c.categories.includes(category)) return;
  }
  const id = logChannelId(guild.id);
  const ch =
    guild.channels.cache.get(id) ??
    (await guild.channels.fetch(id).catch(() => null));
  if (!ch?.isTextBased()) return;
  await ch
    .send(v2FromEmbed(embed, { content, allowedMentions }))
    .catch((e) => console.error("No se pudo enviar el log:", e.message));
}

export function sendSecurityLog(guild, embed, { alert = false } = {}) {
  const content = alert && config.ownerId ? `<@${config.ownerId}>` : undefined;
  return sendLog(guild, embed, {
    force: true,
    category: "seguridad",
    content,
    allowedMentions: content ? { users: [config.ownerId] } : { parse: [] },
  });
}

/* ------------------------- borrados que no se loguean ------------------------- */

const ignorarBorrado = new Set();
const ignorarAutores = new Map();

export function silenciarBorrados(ids) {
  for (const id of ids) {
    ignorarBorrado.add(id);
    setTimeout(() => ignorarBorrado.delete(id), 60_000).unref?.();
  }
}

export function silenciarAutor(guildId, userId, ms = 120_000) {
  ignorarAutores.set(`${guildId}:${userId}`, Date.now() + ms);
}

/* -------------------------------- utilidades -------------------------------- */

const cut = (s, n = 1024) => {
  s = String(s ?? "");
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
};
const vacio = (s, n = 900) => (s ? cut(s, n) : "*(vacío)*");
const unix = (ms) => Math.floor(ms / 1000);

const cadena = (v) => {
  if (v === undefined || v === null) return "—";
  if (typeof v === "bigint") return v.toString();
  if (Array.isArray(v)) return v.map(cadena).join(", ");
  if (typeof v === "object") {
    if (v.name) return v.name;
    try {
      return JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x));
    } catch {
      return String(v);
    }
  }
  return String(v);
};

async function usuario(id) {
  if (!id) return null;
  const u = client.users.cache.get(id) ?? (await client.users.fetch(id).catch(() => null));
  return u;
}

function autorEmbed(embed, user) {
  if (user) {
    embed.setAuthor({
      name: user.username,
      iconURL: user.displayAvatarURL({ size: 128 }),
    });
  } else {
    embed.setAuthor({ name: "Responsable desconocido" });
  }
  return embed;
}

function camposDeCambios(entry) {
  const out = [];
  for (const c of entry.changes ?? []) {
    if (c.key === "$add" || c.key === "$remove") {
      const roles = (Array.isArray(c.new) ? c.new : [])
        .map((r) => `<@&${r.id}>`)
        .join(" ");
      out.push({
        name: c.key === "$add" ? "➕ Roles agregados" : "➖ Roles removidos",
        value: roles || "—",
      });
      continue;
    }
    if (c.key === "permissions") {
      const antes = new Set(new PermissionsBitField(BigInt(c.old ?? 0)).toArray());
      const ahora = new Set(new PermissionsBitField(BigInt(c.new ?? 0)).toArray());
      const act = [...ahora].filter((p) => !antes.has(p));
      const des = [...antes].filter((p) => !ahora.has(p));
      if (act.length) out.push({ name: "Permisos activados", value: act.join(", ") });
      if (des.length) out.push({ name: "Permisos desactivados", value: des.join(", ") });
      continue;
    }
    const nombre = c.key;
    if (c.old !== undefined && c.new !== undefined) {
      out.push({ name: nombre, value: `**Antes:** ${cadena(c.old)}\n**Después:** ${cadena(c.new)}` });
    } else if (c.new !== undefined) {
      out.push({ name: nombre, value: cadena(c.new) });
    } else if (c.old !== undefined) {
      out.push({ name: nombre, value: `~~${cadena(c.old)}~~` });
    }
  }
  return out.slice(0, 12).map((f) => ({ ...f, value: cut(f.value) }));
}

/* ----------------------------- eventos de audit ----------------------------- */

const A = AuditLogEvent;

const EVENTOS = {
  [A.MemberBanAdd]: { cat: "bans", titulo: "🔨 Miembro baneado", color: C.rojo, accion: "baneó a", tipo: "member" },
  [A.MemberBanRemove]: { cat: "bans", titulo: "♻️ Ban removido", color: C.verde, accion: "quitó el ban a", tipo: "member" },
  [A.MemberKick]: { cat: "bans", titulo: "👢 Miembro expulsado", color: C.amarillo, accion: "expulsó a", tipo: "member" },
  [A.MemberUpdate]: { cat: "bans", titulo: "👤 Miembro actualizado", color: C.amarillo, accion: "actualizó a", tipo: "member" },
  [A.MemberRoleUpdate]: { cat: "roles", titulo: "🏷️ Roles de miembro actualizados", color: C.amarillo, accion: "modificó los roles de", tipo: "member" },
  [A.MemberMove]: { cat: "voz", titulo: "🔀 Usuarios movidos de voz", color: C.azul, accion: "movió a", tipo: "count" },
  [A.MemberDisconnect]: { cat: "voz", titulo: "🔌 Usuarios desconectados de voz", color: C.rojo, accion: "desconectó a", tipo: "count" },
  [A.ChannelCreate]: { cat: "canales", titulo: "#️⃣ Canal creado", color: C.verde, accion: "creó el canal", tipo: "channel" },
  [A.ChannelUpdate]: { cat: "canales", titulo: "✏️ Canal actualizado", color: C.amarillo, accion: "modificó el canal", tipo: "channel" },
  [A.ChannelDelete]: { cat: "canales", titulo: "🗑️ Canal eliminado", color: C.rojo, accion: "eliminó el canal", tipo: "channel" },
  [A.RoleCreate]: { cat: "roles", titulo: "🏷️ Rol creado", color: C.verde, accion: "creó el rol", tipo: "role" },
  [A.RoleUpdate]: { cat: "roles", titulo: "✏️ Rol actualizado", color: C.amarillo, accion: "modificó el rol", tipo: "role" },
  [A.RoleDelete]: { cat: "roles", titulo: "🗑️ Rol eliminado", color: C.rojo, accion: "eliminó el rol", tipo: "role" },
  [A.MessageBulkDelete]: { cat: "mensajes", titulo: "🧹 Mensajes eliminados en masa", color: C.azul, accion: "eliminó mensajes en", tipo: "channel" },
  [A.GuildUpdate]: { cat: "servidor", titulo: "⚙️ Servidor actualizado", color: C.amarillo, accion: "modificó el servidor", tipo: "guild" },
  [A.InviteCreate]: { cat: "servidor", titulo: "🔗 Invitación creada", color: C.verde, accion: "creó la invitación", tipo: "invite" },
  [A.InviteDelete]: { cat: "servidor", titulo: "🔗 Invitación eliminada", color: C.rojo, accion: "eliminó la invitación", tipo: "invite" },
  [A.WebhookCreate]: { cat: "servidor", titulo: "🪝 Webhook creado", color: C.verde, accion: "creó el webhook", tipo: "webhook" },
  [A.WebhookDelete]: { cat: "servidor", titulo: "🪝 Webhook eliminado", color: C.rojo, accion: "eliminó el webhook", tipo: "webhook" },
  [A.BotAdd]: { cat: "servidor", titulo: "🤖 Bot agregado", color: C.naranja, accion: "agregó al bot", tipo: "member" },
};

function objetivoDe(entry, guild, tipo) {
  const id = entry.targetId;
  switch (tipo) {
    case "member":
      return { texto: id ? `<@${id}>\n**ID:** \`${id}\`` : "Desconocido", mention: id ? `<@${id}>` : "" };
    case "role": {
      const rol = guild.roles.cache.get(id);
      return { texto: rol ? `${rol}\n**ID:** \`${id}\`` : `Rol \`${id}\``, mention: id ? `<@&${id}>` : "" };
    }
    case "channel": {
      const ch = guild.channels.cache.get(id);
      return { texto: ch ? `${ch}\n**ID:** \`${id}\`` : `Canal \`${id}\``, mention: id ? `<#${id}>` : "" };
    }
    case "guild":
      return { texto: `**${guild.name}**\n**ID:** \`${guild.id}\``, mention: `**${guild.name}**` };
    case "invite": {
      const code = entry.changes?.find((c) => c.key === "code")?.new ?? entry.target?.code ?? id;
      return { texto: `Código \`${code}\``, mention: `\`${code}\`` };
    }
    case "webhook": {
      const nombre = entry.changes?.find((c) => c.key === "name")?.new ?? "Webhook";
      return { texto: `**${nombre}**\n**ID:** \`${id}\``, mention: `**${nombre}**` };
    }
    default: {
      const n = entry.extra?.count;
      return { texto: n ? `${n} usuario(s)` : "—", mention: n ? `${n} usuario(s)` : "" };
    }
  }
}

async function embedDeAudit(entry, guild, info) {
  const exec = await usuario(entry.executorId ?? entry.executor?.id ?? null);
  const target = objetivoDe(entry, guild, info.tipo);
  const embed = new EmbedBuilder()
    .setColor(info.color)
    .setTitle(info.titulo)
    .setTimestamp(entry.createdTimestamp)
    .setFooter({ text: `${guild.name} · Registro ${entry.id}`, iconURL: guild.iconURL() ?? undefined })
    .setDescription(
      `${exec ? `<@${exec.id}>` : "**Alguien**"} ${info.accion}${target.mention ? ` ${target.mention}` : ""}.`
    );

  autorEmbed(embed, exec);
  embed.addFields({
    name: "👤 Responsable",
    value: cut(exec ? `${exec}\n**ID:** \`${exec.id}\`` : "Desconocido"),
    inline: true,
  });
  embed.addFields({ name: "🎯 Objetivo", value: cut(target.texto), inline: true });
  if (entry.extra?.channel?.id) {
    embed.addFields({ name: "📍 Canal", value: `<#${entry.extra.channel.id}>`, inline: true });
  }
  if (entry.reason) embed.addFields({ name: "📝 Motivo", value: cut(entry.reason) });
  const cambios = camposDeCambios(entry);
  if (cambios.length) embed.addFields(cambios);
  return embed;
}

async function alAudit(entry, guild) {
  if (!guild) return;
  const c = logCfg(guild.id);
  if (!c.enabled) return;

  // Las acciones del propio sistema de seguridad ya se registran con más detalle.
  if (
    entry.executorId === client.user.id &&
    /^(Dox|Antihack|Antispam|Seguridad)/i.test(entry.reason ?? "")
  ) {
    return;
  }

  const info = EVENTOS[entry.action];
  if (!info || !c.categories.includes(info.cat)) return;

  const embed = await embedDeAudit(entry, guild, info);
  await sendLog(guild, embed, { category: info.cat });
}

/* -------------------------------- gateways -------------------------------- */

async function auditoria(guild, type, targetId, filtro = () => true) {
  if (!guild.members.me?.permissions.has(PermissionFlagsBits.ViewAuditLog)) return null;
  try {
    await new Promise((r) => setTimeout(r, 1200));
    const logs = await guild.fetchAuditLogs({ type, limit: 8 });
    return (
      logs.entries.find(
        (e) =>
          (!targetId || e.targetId === targetId) &&
          Date.now() - e.createdTimestamp < 15_000 &&
          filtro(e)
      ) ?? null
    );
  } catch {
    return null;
  }
}

async function alBorrar(msg) {
  if (!msg.guild) return;
  if (ignorarBorrado.has(msg.id)) return;
  if (msg.author?.id === client.user.id) return;
  if (
    msg.author &&
    (ignorarAutores.get(`${msg.guild.id}:${msg.author.id}`) ?? 0) > Date.now()
  ) {
    return;
  }
  const logId = logChannelId(msg.guild.id);
  if (msg.channelId === logId) return;
  if (!logCfg(msg.guild.id).categories.includes("mensajes")) return;

  let responsable = msg.author ?? null;
  if (msg.author) {
    const e = await auditoria(
      msg.guild,
      A.MessageDelete,
      msg.author.id,
      (x) => x.extra?.channel?.id === msg.channelId
    );
    if (e) responsable = await usuario(e.executorId);
  }

  const autor = msg.author ? await usuario(msg.author.id) : null;
  const embed = new EmbedBuilder()
    .setColor(C.rojo)
    .setTitle("🗑️ Mensaje eliminado")
    .setDescription(
      autor
        ? `${responsable && responsable.id !== autor.id ? `<@${responsable.id}>` : ""} ${
            responsable && responsable.id !== autor.id ? "eliminó un mensaje de" : ""
          } <@${autor.id}> en <#${msg.channelId}>.`
        : `Se eliminó un mensaje en <#${msg.channelId}>.`
    )
    .addFields(
      { name: "👤 Autor", value: cut(autor ? `${autor}\n**ID:** \`${autor.id}\`` : "Desconocido"), inline: true },
      { name: "📍 Canal", value: `<#${msg.channelId}>`, inline: true },
      { name: "Contenido", value: msg.partial ? "*(no estaba en caché)*" : vacio(msg.content) }
    )
    .setTimestamp();

  if (msg.attachments?.size) {
    embed.addFields({
      name: "📎 Adjuntos",
      value: cut(msg.attachments.map((a) => a.url).join("\n")),
    });
  }

  await sendLog(msg.guild, embed, { category: "mensajes" });
}

async function alEditar(antes, despues) {
  if (!despues.guild || despues.author?.bot) return;
  if (antes.partial) {
    antes = await antes.fetch().catch(() => null);
    if (!antes) return;
  }
  if (antes.content === despues.content) return;
  if (despues.channelId === logChannelId(despues.guild.id)) return;
  if (!logCfg(despues.guild.id).categories.includes("mensajes")) return;

  const autor = await usuario(despues.author?.id);
  const embed = new EmbedBuilder()
    .setColor(C.amarillo)
    .setTitle("✏️ Mensaje editado")
    .setDescription(
      `${autor ? `<@${autor.id}>` : "Alguien"} editó un mensaje en <#${despues.channelId}>. [Ir al mensaje](${despues.url})`
    )
    .addFields(
      { name: "👤 Autor", value: cut(autor ? `${autor}\n**ID:** \`${autor.id}\`` : "Desconocido"), inline: true },
      { name: "📍 Canal", value: `<#${despues.channelId}>`, inline: true },
      { name: "Antes", value: vacio(antes.content) },
      { name: "Después", value: vacio(despues.content) }
    )
    .setTimestamp();

  await sendLog(despues.guild, embed, { category: "mensajes" });
}

async function alEntrar(member) {
  if (!logCfg(member.guild.id).categories.includes("servidor")) return;
  const embed = new EmbedBuilder()
    .setColor(C.verde)
    .setTitle("📥 Miembro ingresó")
    .setDescription(`<@${member.id}> se unió al servidor.`)
    .addFields({
      name: "🎯 Usuario",
      value: cut(
        `${member.user}\n**ID:** \`${member.id}\`\n**Cuenta creada:** <t:${unix(
          member.user.createdTimestamp
        )}:R>`
      ),
      inline: true,
    })
    .setThumbnail(member.user.displayAvatarURL({ size: 256 }))
    .setTimestamp();
  autorEmbed(embed, member.user);
  await sendLog(member.guild, embed, { category: "servidor" });
}

async function alSalir(member) {
  const c = logCfg(member.guild.id);
  if (!c.categories.includes("servidor")) return;
  if (c.categories.includes("bans")) {
    const kick = await auditoria(member.guild, A.MemberKick, member.id);
    if (kick) return; // ya lo registra el audit log
  }
  const embed = new EmbedBuilder()
    .setColor(C.gris)
    .setTitle("📤 Miembro salió")
    .setDescription(`<@${member.id}> salió del servidor.`)
    .addFields({
      name: "🎯 Usuario",
      value: cut(
        `${member.user ?? member.id}\n**ID:** \`${member.id}\`${
          member.joinedTimestamp ? `\n**Estuvo desde:** <t:${unix(member.joinedTimestamp)}:R>` : ""
        }`
      ),
      inline: true,
    })
    .setTimestamp();
  autorEmbed(embed, member.user);
  await sendLog(member.guild, embed, { category: "servidor" });
}

async function alApodo(antes, despues) {
  if (despues.user.bot) return;
  if (antes.nickname === despues.nickname) return;
  if (!logCfg(despues.guild.id).categories.includes("servidor")) return;

  const e = await auditoria(despues.guild, A.MemberUpdate, despues.id, (x) =>
    x.changes?.some((c) => c.key === "nick")
  );
  if (e) return; // ya lo registra el audit log

  const embed = new EmbedBuilder()
    .setColor(C.amarillo)
    .setTitle("📝 Apodo cambiado")
    .setDescription(`<@${despues.id}> cambió su apodo.`)
    .addFields(
      {
        name: "Apodo",
        value: `**Antes:** ${antes.nickname ?? "*(ninguno)*"}\n**Después:** ${despues.nickname ?? "*(ninguno)*"}`,
      },
      { name: "🎯 Usuario", value: cut(`<@${despues.id}>\n**ID:** \`${despues.id}\``), inline: true }
    )
    .setTimestamp();
  autorEmbed(embed, despues.user);
  await sendLog(despues.guild, embed, { category: "servidor" });
}

async function alVoz(antes, despues) {
  if (antes.channelId === despues.channelId) return;
  if (!logCfg(despues.guild.id).categories.includes("voz")) return;

  let titulo;
  let desc;
  let color;
  let canal;
  if (!antes.channelId) {
    titulo = "🔊 Entró a un canal de voz";
    desc = `<@${despues.id}> entró a <#${despues.channelId}>.`;
    color = C.verde;
    canal = despues.channelId;
  } else if (!despues.channelId) {
    titulo = "🔇 Salió de un canal de voz";
    desc = `<@${despues.id}> salió de <#${antes.channelId}>.`;
    color = C.gris;
    canal = antes.channelId;
  } else {
    titulo = "🔀 Cambió de canal de voz";
    desc = `<@${despues.id}> pasó de <#${antes.channelId}> a <#${despues.channelId}>.`;
    color = C.azul;
    canal = despues.channelId;
  }

  const user = await usuario(despues.id);
  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle(titulo)
    .setDescription(desc)
    .addFields({ name: "📍 Canal", value: `<#${canal}>`, inline: true })
    .setTimestamp();
  autorEmbed(embed, user);
  await sendLog(despues.guild, embed, { category: "voz" });
}

/* --------------------------------- comando --------------------------------- */

export const logsCommand = {
  data: new SlashCommandBuilder()
    .setName("logs")
    .setDescription("Configura el canal de logs del bot")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addSubcommand((s) =>
      s
        .setName("canal")
        .setDescription("Define el canal permanente de logs")
        .addChannelOption((o) =>
          o
            .setName("canal")
            .setDescription("Canal de logs")
            .addChannelTypes(0, 5)
            .setRequired(true)
        )
    )
    .addSubcommand((s) => s.setName("activar").setDescription("Activa los logs"))
    .addSubcommand((s) => s.setName("desactivar").setDescription("Pausa los logs"))
    .addSubcommand((s) =>
      s
        .setName("categoria")
        .setDescription("Activa o desactiva una categoría")
        .addStringOption((o) =>
          o
            .setName("categoria")
            .setDescription("Categoría")
            .setRequired(true)
            .addChoices(
              ...Object.entries(CATEGORIAS).map(([value, name]) => ({ name, value }))
            )
        )
        .addBooleanOption((o) =>
          o.setName("estado").setDescription("true = activar, false = desactivar").setRequired(true)
        )
    )
    .addSubcommand((s) => s.setName("estado").setDescription("Muestra la configuración actual"))
    .addSubcommand((s) => s.setName("test").setDescription("Envía un log de prueba")),
  async execute(interaction) {
    const uid = interaction.user.id;
    const autorizado =
      (config.ownerId && uid === config.ownerId) ||
      interaction.guild?.ownerId === uid ||
      interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild);
    if (!autorizado) {
      return interaction.reply({
        content: "Solo el dueño del bot o un administrador pueden usar este comando.",
        flags: MessageFlags.Ephemeral,
      });
    }

    const sub = interaction.options.getSubcommand();
    const c = logCfg(interaction.guildId);
    const eph = { flags: MessageFlags.Ephemeral };

    if (sub === "canal") {
      const canal = interaction.options.getChannel("canal");
      const permisos = canal.permissionsFor(interaction.guild.members.me);
      const faltan = [
        [PermissionFlagsBits.ViewChannel, "Ver canal"],
        [PermissionFlagsBits.SendMessages, "Enviar mensajes"],
        [PermissionFlagsBits.EmbedLinks, "Insertar enlaces"],
      ]
        .filter(([f]) => !permisos?.has(f))
        .map(([, n]) => n);
      if (faltan.length) {
        return interaction.reply({ content: `Al bot le falta: **${faltan.join(", ")}**.`, ...eph });
      }
      c.channelId = canal.id;
      c.enabled = true;
      saveState();
      return interaction.reply({ content: `✅ Logs permanentes en ${canal}.`, ...eph });
    }

    if (sub === "activar" || sub === "desactivar") {
      c.enabled = sub === "activar";
      saveState();
      return interaction.reply({
        content: c.enabled ? "✅ Logs activados." : "⏸️ Logs pausados.",
        ...eph,
      });
    }

    if (sub === "categoria") {
      const cat = interaction.options.getString("categoria");
      const on = interaction.options.getBoolean("estado");
      c.categories = on
        ? [...new Set([...c.categories, cat])]
        : c.categories.filter((x) => x !== cat);
      saveState();
      return interaction.reply({
        content: `${on ? "✅ Activada" : "⏸️ Desactivada"} **${CATEGORIAS[cat]}**.`,
        ...eph,
      });
    }

    if (sub === "test") {
      const embed = new EmbedBuilder()
        .setColor(C.azul)
        .setTitle("🧪 Log de prueba")
        .setDescription(`Los logs de **${interaction.guild.name}** están funcionando.`)
        .setTimestamp();
      await sendLog(interaction.guild, embed, { force: true });
      return interaction.reply({ content: `✅ Enviado a <#${logChannelId(interaction.guildId)}>.`, ...eph });
    }

    return interaction.reply({
      content:
        `**Logs:** ${c.enabled ? "🟢 activos" : "🔴 pausados"}\n` +
        `**Canal:** <#${logChannelId(interaction.guildId)}>\n` +
        `**Categorías:** ${c.categories.map((x) => CATEGORIAS[x] ?? x).join(", ") || "ninguna"}`,
      ...eph,
    });
  },
};

/* --------------------------------- arranque -------------------------------- */

export function initLogs(c) {
  client = c;

  c.on(Events.GuildAuditLogEntryCreate, (entry, guild) => {
    alAudit(entry, guild).catch((e) => console.error("Error en log de auditoría:", e));
  });
  c.on(Events.MessageDelete, (msg) => {
    alBorrar(msg).catch((e) => console.error("Error en log de borrado:", e));
  });
  c.on(Events.MessageUpdate, (antes, despues) => {
    alEditar(antes, despues).catch((e) => console.error("Error en log de edición:", e));
  });
  c.on(Events.GuildMemberAdd, (m) => {
    alEntrar(m).catch((e) => console.error("Error en log de entrada:", e));
  });
  c.on(Events.GuildMemberRemove, (m) => {
    alSalir(m).catch((e) => console.error("Error en log de salida:", e));
  });
  c.on(Events.GuildMemberUpdate, (a, d) => {
    alApodo(a, d).catch((e) => console.error("Error en log de apodo:", e));
  });
  c.on(Events.VoiceStateUpdate, (a, d) => {
    alVoz(a, d).catch((e) => console.error("Error en log de voz:", e));
  });

  console.log("📋 Sistema de logs iniciado.");
}
