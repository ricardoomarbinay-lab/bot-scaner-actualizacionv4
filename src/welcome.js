// Bienvenida profesional con identidad de escáner:
// tarjeta V2 con marca, avatar, mención real al nuevo miembro y accesos rápidos.
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MessageFlags,
  SectionBuilder,
  SeparatorBuilder,
  TextDisplayBuilder,
  ThumbnailBuilder,
} from "discord.js";
import { config, channelUrl } from "./config.js";
import { guildState } from "./store.js";

function nombreSeguro(member) {
  return String(member.displayName ?? member.user.username)
    .replace(/[*_~`|\\]/g, "")
    .slice(0, 40);
}

export async function resolverCanalBienvenida(guild) {
  const g = guildState(guild.id);
  const id =
    g.welcomeChannelId ||
    process.env.WELCOME_CHANNEL_ID ||
    config.channels.welcome;
  if (!id) return null;
  const ch =
    guild.channels.cache.get(id) ??
    (await guild.channels.fetch(id).catch(() => null));
  return ch?.isTextBased() ? ch : null;
}

export function bienvenidaActiva(guildId) {
  const g = guildState(guildId);
  return g.welcomeEnabled ?? process.env.WELCOME_ENABLED !== "false";
}

function botones() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setLabel("Reglas")
      .setEmoji("📜")
      .setStyle(ButtonStyle.Link)
      .setURL(channelUrl(config.channels.rules)),
    new ButtonBuilder()
      .setLabel("Abrir ticket")
      .setEmoji("🎟️")
      .setStyle(ButtonStyle.Link)
      .setURL(channelUrl(config.channels.ticketPanel)),
    new ButtonBuilder()
      .setLabel("Preguntas frecuentes")
      .setEmoji("❓")
      .setStyle(ButtonStyle.Link)
      .setURL(channelUrl(config.channels.faq))
  );
}

function tarjeta(member, { test = false } = {}) {
  const guild = member.guild;
  const nombre = nombreSeguro(member);
  const creada = Math.floor(member.user.createdTimestamp / 1000);
  const ahora = Math.floor(Date.now() / 1000);

  const container = new ContainerBuilder()
    .addSectionComponents(
      new SectionBuilder()
        .addTextDisplayComponents(
          new TextDisplayBuilder().setContent(
            `## 🛰️ NOVACENTINEL\n` +
              `-# Escaneo y seguridad para servidores FiveM\n\n` +
              `## 👋 ¡Bienvenido/a, <@${member.id}>!\n` +
              `-# **${nombre}** · Miembro **#${guild.memberCount}**`
          )
        )
        .setThumbnailAccessory(
          new ThumbnailBuilder()
            .setURL(member.user.displayAvatarURL({ size: 256 }))
            .setDescription(`Avatar de ${nombre}`)
        )
    )
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `**🟢 ACCESO AL SISTEMA**\n` +
          `📜 Leé las **reglas** antes de participar.\n` +
          `🎟️ ¿Necesitás ayuda? Abrí un **ticket**.\n` +
          `🛡️ No compartas datos personales ni ejecutes archivos sospechosos.\n\n` +
          `-# Cuenta creada <t:${creada}:R> · Ingreso <t:${ahora}:R>`
      )
    )
    .addActionRowComponents(botones());

  return {
    components: [container],
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: test ? { parse: [] } : { users: [member.id] },
  };
}

export async function enviarBienvenida(member, opciones = {}) {
  const canal = await resolverCanalBienvenida(member.guild);
  if (!canal) {
    console.warn("⚠️  No encontré el canal de bienvenida.");
    return null;
  }

  try {
    return await canal.send(tarjeta(member, opciones));
  } catch (e) {
    console.error("No se pudo enviar la bienvenida V2:", e.message);
    return null;
  }
}

export async function onMemberAdd(member) {
  if (member.user.bot) return;

  const ROLE_FIJO = "1581177840634826834";
  const role =
    member.guild.roles.cache.get(ROLE_FIJO) ??
    member.guild.roles.cache.get(config.roles.member) ??
    member.guild.roles.cache.find(
      (r) =>
        r.id !== member.guild.roles.everyone.id &&
        !r.managed &&
        /miembro/i.test(r.name)
    );

  if (role && !role.managed) {
    await member.roles
      .add(role, "Autorole automático al entrar al servidor")
      .catch((e) => console.error("No se pudo asignar el rol Miembro:", e.message));
  } else {
    console.error(
      `No encontré el rol Miembro (${ROLE_FIJO}) en ${member.guild.name}.`
    );
  }

  if (!bienvenidaActiva(member.guild.id)) return;
  await enviarBienvenida(member);
}
