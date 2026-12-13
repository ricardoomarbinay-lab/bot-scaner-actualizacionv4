// Sistema de solicitudes para el owner:
// - Categoría 👑・owners con canal público 📨・solicitudes.
// - Cada mensaje se convierte en una solicitud numerada con botones.
// - Solo OWNER_ID puede aprobar o rechazar.
// - Al aprobar se crea un canal privado ("carpeta") con el brief y el prompt
//   completo listo para copiar al agente.
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  ContainerBuilder,
  Events,
  MessageFlags,
  PermissionFlagsBits,
  SeparatorBuilder,
  TextDisplayBuilder,
} from "discord.js";
import { config } from "./config.js";
import { guildState, saveState } from "./store.js";
import { silenciarBorrados } from "./logs.js";

const CATEGORY_NAME = "👑・owners";
const CHANNEL_NAME = "📨・solicitudes";
const COLOR = 0x9b59b6;
const pad = (n) => String(n ?? 0).padStart(4, "0");

function tabla(guildId) {
  const g = guildState(guildId);
  g.ownerRequests ??= {};
  g.ownerRequestCounter ??= 0;
  return g;
}

function esOwner(userId) {
  return Boolean(config.ownerId) && userId === config.ownerId;
}

async function ensureOwners(guild) {
  let category = guild.channels.cache.find(
    (c) =>
      c.type === ChannelType.GuildCategory &&
      c.name.toLowerCase().includes("owners")
  );

  if (!category) {
    category = await guild.channels.create({
      name: CATEGORY_NAME,
      type: ChannelType.GuildCategory,
      reason: "Categoría de solicitudes para el owner",
    });
  }

  let channel = guild.channels.cache.find(
    (c) =>
      c.isTextBased() &&
      c.parentId === category.id &&
      c.name.toLowerCase().includes("solicitudes")
  );

  if (!channel) {
    channel = await guild.channels.create({
      name: CHANNEL_NAME,
      type: ChannelType.GuildText,
      parent: category.id,
      topic:
        "Escribí acá qué querés agregar, eliminar o cambiar del Discord o del bot. Solo el OWNER_ID aprueba.",
      reason: "Canal de solicitudes para el owner",
      permissionOverwrites: [
        {
          id: guild.roles.everyone.id,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.ReadMessageHistory,
          ],
        },
      ],
    });

    const info = new ContainerBuilder().addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `## 👑 Solicitudes · NovaCentinel\n` +
          "Este es el buzón de pedidos para el servidor y el bot.\n\n" +
          "**Cómo funciona**\n" +
          "1. Escribí tu pedido en este canal (agregar, eliminar o cambiar algo).\n" +
          "2. El bot lo convierte en una **solicitud numerada**.\n" +
          "3. Solo el **OWNER_ID** puede aprobarla o rechazarla.\n" +
          "4. Si se aprueba, se crea una carpeta privada con el brief y el prompt completo.\n\n" +
          "-# No se crea ninguna carpeta hasta que el owner apruebe."
      )
    );

    await channel
      .send({ components: [info], flags: MessageFlags.IsComponentsV2 })
      .catch(() => {});
    await channel.pin().catch(() => {});
  }

  const g = guildState(guild.id);
  g.ownerRequestCategoryId = category.id;
  g.ownerRequestChannelId = channel.id;
  saveState();

  return { category, channel };
}

function estadoTexto(r) {
  if (r.status === "approved") return "✅ Aprobada";
  if (r.status === "rejected") return "❌ Rechazada";
  return "🟡 Pendiente";
}

function tarjetaSolicitud(r) {
  const container = new ContainerBuilder();

  const header =
    `## 📋 Solicitud #${pad(r.number)}\n` +
    `-# por <@${r.authorId}> · <t:${Math.floor(r.createdAt / 1000)}:R> · ${estadoTexto(r)}`;

  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(header)
  );

  container.addSeparatorComponents(new SeparatorBuilder());
  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(
      r.content?.trim() ? r.content.slice(0, 3000) : "*(solicitud sin texto)*"
    )
  );

  if (r.links?.length) {
    container.addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `**📎 Adjuntos**\n${r.links.join("\n").slice(0, 900)}`
      )
    );
  }

  if (r.status === "approved" && r.approvedChannelId) {
    container.addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `-# ✅ Aprobada por <@${r.approvedBy}> · Brief: <#${r.approvedChannelId}>`
      )
    );
  } else if (r.status === "rejected") {
    container.addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `-# ❌ Rechazada por <@${r.rejectedBy}>`
      )
    );
  } else {
    container.addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        "-# Solo el OWNER_ID puede aprobar o rechazar esta solicitud."
      )
    );
  }

  if (r.status === "pending") {
    container.addActionRowComponents(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`owner:approve:${r.id}`)
          .setLabel("Aprobar")
          .setEmoji("✅")
          .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
          .setCustomId(`owner:reject:${r.id}`)
          .setLabel("Rechazar")
          .setEmoji("❌")
          .setStyle(ButtonStyle.Danger)
      )
    );
  }

  return {
    components: [container],
    flags: MessageFlags.IsComponentsV2,
  };
}

function promptParaAgente(r) {
  const pedido = (r.content || "(sin texto)").slice(0, 1800);
  return [
    "Implementá en el proyecto NovaCentinel el siguiente pedido hecho desde Discord:",
    "",
    pedido,
    "",
    "Contexto: servidor NovaCentinel - Scanner FiveM; bot de Discord con Components V2, tickets, sugerencias, bienvenida, seguridad y logs.",
    "Requisitos:",
    "- Respetar la arquitectura y el estilo visual actual (Components V2, sin embeds clásicos).",
    "- Implementar exactamente lo solicitado.",
    "- Probar los cambios antes de terminar.",
    "- No romper tickets, sugerencias, bienvenida, seguridad ni logs.",
  ].join("\n");
}

async function procesar(message) {
  if (!message.guild || !message.author || message.author.bot || message.system) return;

  let channelId = guildState(message.guild.id).ownerRequestChannelId;
  if (!channelId) {
    const { channel } = await ensureOwners(message.guild);
    channelId = channel.id;
  }
  if (message.channelId !== channelId) return;

  const texto = message.content?.trim() ?? "";
  const links = [...message.attachments.values()].map((a) => a.url);
  if (!texto && !links.length) return;

  const g = tabla(message.guild.id);
  const number = g.ownerRequestCounter + 1;
  const r = {
    id: String(number),
    number,
    authorId: message.author.id,
    authorTag: message.author.tag,
    content: texto.slice(0, 3000),
    links,
    status: "pending",
    createdAt: Date.now(),
    messageId: null,
    channelId: message.channelId,
  };

  const enviado = await message.channel.send(tarjetaSolicitud(r));
  r.messageId = enviado.id;
  g.ownerRequestCounter = number;
  g.ownerRequests[r.id] = r;

  if (Object.keys(g.ownerRequests).length > 500) {
    const viejos = Object.entries(g.ownerRequests)
      .filter(([, x]) => x.status !== "pending")
      .sort((a, b) => (a[1].createdAt ?? 0) - (b[1].createdAt ?? 0));
    for (const [key] of viejos.slice(0, 100)) delete g.ownerRequests[key];
  }
  saveState();

  silenciarBorrados([message.id]);
  const borrado = await message.delete().then(
    () => true,
    () => false
  );
  if (!borrado) {
    await message.channel
      .send(`⚠️ No pude borrar el mensaje original de <@${message.author.id}>.`)
      .catch(() => {});
  }
}

function tarjetaBrief(r, briefText) {
  const container = new ContainerBuilder()
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `## 🧠 Brief de implementación · Solicitud #${pad(r.number)}\n` +
          `**Solicitante:** <@${r.authorId}> · **Aprobada por:** <@${r.approvedBy}>`
      )
    )
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `**📝 Pedido original**\n> ${
          (r.content || "(sin texto)").slice(0, 1500).replace(/\n/g, "\n> ")
        }`
      )
    );

  if (r.links?.length) {
    container.addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `**📎 Adjuntos**\n${r.links.join("\n").slice(0, 900)}`
      )
    );
  }

  container.addSeparatorComponents(new SeparatorBuilder());
  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(
      `**🤖 Prompt listo para copiar al agente**\n\`\`\`text\n${briefText
        .replace(/```/g, "'''")
        .slice(0, 3000)}\n\`\`\``
    )
  );

  return {
    components: [container],
    flags: MessageFlags.IsComponentsV2,
  };
}

export async function handleOwnerRequestButton(interaction) {
  const [prefixo, accion, id] = interaction.customId.split(":");
  if (prefixo !== "owner" || !["approve", "reject"].includes(accion)) return;

  const eph = { flags: MessageFlags.Ephemeral };

  if (!config.ownerId) {
    return interaction.reply({
      content:
        "❌ Falta `OWNER_ID` en las variables de Railway. Sin eso nadie puede aprobar solicitudes.",
      ...eph,
    });
  }

  if (!esOwner(interaction.user.id)) {
    return interaction.reply({
      content: "❌ Solo el `OWNER_ID` puede aprobar o rechazar solicitudes.",
      ...eph,
    });
  }

  const g = guildState(interaction.guildId);
  const r = g.ownerRequests?.[id];
  if (!r) {
    return interaction.reply({
      content: "❌ No encontré esa solicitud.",
      ...eph,
    });
  }

  if (r.status !== "pending") {
    return interaction.reply({
      content: `Esta solicitud ya está **${estadoTexto(r)}**.`,
      ...eph,
    });
  }

  if (accion === "reject") {
    r.status = "rejected";
    r.rejectedBy = interaction.user.id;
    r.rejectedAt = Date.now();
    saveState();

    await interaction.message
      .edit({ components: tarjetaSolicitud(r).components })
      .catch(() => {});

    return interaction.reply({
      content: `❌ Solicitud #${pad(r.number)} rechazada.`,
      ...eph,
    });
  }

  // Aprobación: reservar el estado antes de crear el canal.
  r.status = "approved";
  r.approvedBy = interaction.user.id;
  r.approvedAt = Date.now();
  saveState();

  let briefChannel;
  try {
    const { category } = await ensureOwners(interaction.guild);
    briefChannel = await interaction.guild.channels.create({
      name: `🧠・sol-${pad(r.number)}`,
      type: ChannelType.GuildText,
      parent: category.id,
      topic: `Brief de la solicitud #${pad(r.number)} · aprobada por ${interaction.user.tag}`,
      reason: "Carpeta privada de solicitud aprobada",
      permissionOverwrites: [
        {
          id: interaction.guild.roles.everyone.id,
          deny: [PermissionFlagsBits.ViewChannel],
        },
        {
          id: config.ownerId,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.ReadMessageHistory,
            PermissionFlagsBits.ManageMessages,
            PermissionFlagsBits.AttachFiles,
            PermissionFlagsBits.EmbedLinks,
          ],
        },
        {
          id: interaction.client.user.id,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.ReadMessageHistory,
            PermissionFlagsBits.ManageMessages,
            PermissionFlagsBits.AttachFiles,
            PermissionFlagsBits.EmbedLinks,
          ],
        },
      ],
    });
  } catch (e) {
    r.status = "pending";
    r.approvedBy = null;
    r.approvedAt = null;
    saveState();
    console.error("No se pudo crear la carpeta del brief:", e);
    return interaction.reply({
      content:
        "❌ No pude crear la carpeta privada del brief.\n" +
        `**Error:** \`${String(e.message).slice(0, 300)}\``,
      ...eph,
    });
  }

  r.approvedChannelId = briefChannel.id;
  saveState();

  const prompt = promptParaAgente(r);

  await briefChannel
    .send({
      components: [tarjetaBrief(r, prompt).components[0]],
      flags: MessageFlags.IsComponentsV2,
      allowedMentions: { users: [config.ownerId] },
    })
    .catch(() => {});

  await briefChannel
    .send(`<@${config.ownerId}> el brief está listo para copiar.`)
    .catch(() => {});

  await interaction.message
    .edit({ components: tarjetaSolicitud(r).components })
    .catch(() => {});

  const owner = await interaction.client.users
    .fetch(config.ownerId)
    .catch(() => null);
  await owner
    ?.send(
      `✅ Solicitud #${pad(r.number)} aprobada.\nBrief: ${briefChannel}\n\n${prompt.slice(
        0,
        1600
      )}`
    )
    .catch(() => {});

  return interaction.reply({
    content: `✅ Solicitud #${pad(r.number)} aprobada. Brief: ${briefChannel}`,
    ...eph,
  });
}

export function initOwners(client) {
  client.once(Events.ClientReady, async (c) => {
    for (const guild of c.guilds.cache.values()) {
      await ensureOwners(guild).catch((e) =>
        console.error(`No pude preparar owners en ${guild.name}:`, e.message)
      );
    }
  });

  client.on(Events.GuildCreate, (guild) => {
    ensureOwners(guild).catch((e) =>
      console.error(`No pude preparar owners en ${guild.name}:`, e.message)
    );
  });

  client.on(Events.MessageCreate, (m) => {
    procesar(m).catch((e) => console.error("Error en solicitudes owners:", e));
  });

  console.log("👑 Sistema de solicitudes de owners iniciado.");
}
