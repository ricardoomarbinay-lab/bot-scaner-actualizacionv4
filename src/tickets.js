// Sistema de tickets avanzado:
// panel con categorías, formulario modal, numeración, usuarios adicionales,
// transcripción, logs y estadísticas.
import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  ContainerBuilder,
  EmbedBuilder,
  Events,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  SeparatorBuilder,
  StringSelectMenuBuilder,
  TextDisplayBuilder,
  TextInputBuilder,
  TextInputStyle,
  UserSelectMenuBuilder,
} from "discord.js";
import { config, channelUrl } from "./config.js";
import { guildState, saveState } from "./store.js";
import { sendLog } from "./logs.js";
import { tieneCustomId, v2DesdeTexto, v2FromEmbed } from "./ui.js";

const COLOR = {
  azul: 0x3498db,
  verde: 0x2ecc71,
  rojo: 0xe74c3c,
  dorado: 0xf1c40f,
  gris: 0x95a5a6,
  violeta: 0x9b59b6,
  naranja: 0xe67e22,
};

export const TICKET_TYPES = {
  partner: {
    label: "Partner",
    emoji: "🤝",
    desc: "Alianzas, colaboraciones y partnerships.",
    color: COLOR.violeta,
    prefix: "partner",
    ping: ["admin", "support"],
    sla: "24 h",
  },
  enterprise: {
    label: "Enterprise",
    emoji: "🏢",
    desc: "Planes y licencias para empresas o servidores grandes.",
    color: COLOR.dorado,
    prefix: "enterprise",
    ping: ["admin"],
    sla: "12 h",
  },
  custom: {
    label: "Custom",
    emoji: "🛠️",
    desc: "Desarrollos, integraciones o configuraciones a medida.",
    color: COLOR.azul,
    prefix: "custom",
    ping: ["admin", "support"],
    sla: "24 h",
  },
  dudas: {
    label: "Dudas",
    emoji: "❓",
    desc: "Ayuda general con el escáner o la instalación.",
    color: COLOR.verde,
    prefix: "dudas",
    ping: ["support"],
    sla: "48 h",
  },
  otros: {
    label: "Otros",
    emoji: "📩",
    desc: "Cualquier otra consulta que no encaje arriba.",
    color: COLOR.gris,
    prefix: "otros",
    ping: ["support"],
    sla: "72 h",
  },
};

const pad = (n) => String(n ?? 0).padStart(4, "0");

function tipoDe(key) {
  return TICKET_TYPES[key] ?? TICKET_TYPES.otros;
}

let ultimoErrorTicket = null;

function categoriaTickets(guild) {
  const directa = guild.channels.cache.get(config.channels.ticketCategory);
  if (directa?.type === ChannelType.GuildCategory) return directa;

  const porNombre = guild.channels.cache.find(
    (c) =>
      c.type === ChannelType.GuildCategory &&
      /soporte|ꜱᴏᴘᴏʀᴛᴇ|tickets?/i.test(c.name)
  );
  if (porNombre) {
    config.channels.ticketCategory = porNombre.id;
    return porNombre;
  }
  return null;
}

function rolesStaffTickets(guild) {
  const ids = new Set(
    config.roles.staff.filter(
      (id) => id !== guild.roles.everyone.id && guild.roles.cache.has(id)
    )
  );

  if (!ids.size) {
    for (const rol of guild.roles.cache.values()) {
      if (rol.id === guild.roles.everyone.id || rol.managed) continue;
      if (/administrador|admin|moderador|moderaci[oó]n|soporte|support|staff/i.test(rol.name)) {
        ids.add(rol.id);
      }
    }
  }
  return [...ids];
}

const normalizarNombreCategoria = (s) => String(s).toLowerCase();

async function categoriaDeTipo(guild, tipoKey) {
  const tipo = tipoDe(tipoKey);
  const nombre = `${tipo.emoji}・${tipo.label}`;

  const existente = guild.channels.cache.find(
    (c) =>
      c.type === ChannelType.GuildCategory &&
      normalizarNombreCategoria(c.name) === normalizarNombreCategoria(nombre)
  );
  if (existente) return existente;

  const staff = rolesStaffTickets(guild);

  return guild.channels.create({
    name: nombre,
    type: ChannelType.GuildCategory,
    reason: `Categoría automática de tickets · ${tipo.label}`,
    permissionOverwrites: [
      {
        id: guild.roles.everyone.id,
        deny: [PermissionFlagsBits.ViewChannel],
      },
      ...staff.map((id) => ({
        id,
        allow: [PermissionFlagsBits.ViewChannel],
      })),
    ],
  });
}

function esCategoriaDeTipo(nombre) {
  const n = normalizarNombreCategoria(nombre);
  return Object.values(TICKET_TYPES).some(
    (t) => normalizarNombreCategoria(`${t.emoji}・${t.label}`) === n
  );
}

/** Elimina una categoría de tipo si ya no le quedan canales/tickets. */
export async function limpiarCategoria(guild, parentId) {
  if (!parentId) return;
  const categoria = guild.channels.cache.get(parentId);
  if (!categoria || categoria.type !== ChannelType.GuildCategory) return;
  if (!esCategoriaDeTipo(categoria.name)) return;

  const hijos = guild.channels.cache.filter((c) => c.parentId === parentId);
  if (hijos.size > 0) return;

  await categoria.delete("Sin tickets activos").catch(() => {});
}

async function limpiarCategoriasVacias(guild) {
  for (const categoria of guild.channels.cache.values()) {
    if (categoria.type !== ChannelType.GuildCategory) continue;
    if (!esCategoriaDeTipo(categoria.name)) continue;
    if (categoria.children.cache.size === 0) {
      await categoria.delete("Categoría de tickets vacía").catch(() => {});
    }
  }
}

export function initTickets(client) {
  client.on(Events.ChannelDelete, (channel) => {
    if (channel.guild && channel.parentId) {
      limpiarCategoria(channel.guild, channel.parentId).catch(() => {});
    }
  });

  client.once(Events.ClientReady, () => {
    for (const guild of client.guilds.cache.values()) {
      limpiarCategoriasVacias(guild).catch(() => {});
    }
  });

  console.log("🧹 Limpieza automática de categorías de tickets activa.");
}

export function diagnosticoTickets(guild) {
  const configurada = guild.channels.cache.get(config.channels.ticketCategory);
  const categoria = categoriaTickets(guild);
  const me = guild.members.me;

  return {
    categoryId: config.channels.ticketCategory,
    categoryConfigType: configurada?.type ?? null,
    categoryFound: categoria
      ? { id: categoria.id, name: categoria.name }
      : null,
    staffRoles: rolesStaffTickets(guild).map((id) => ({
      id,
      name: guild.roles.cache.get(id)?.name ?? "desconocido",
    })),
    invalidStaffIds: config.roles.staff.filter(
      (id) => !guild.roles.cache.has(id)
    ),
    administrator:
      me?.permissions.has(PermissionFlagsBits.Administrator) ?? false,
    manageChannels:
      me?.permissions.has(PermissionFlagsBits.ManageChannels) ?? false,
    botRole: me?.roles.highest?.name ?? "desconocido",
    lastError: ultimoErrorTicket,
  };
}

function rolIds(ticket) {
  return tipoDe(ticket.type).ping
    .map((k) => config.roles[k])
    .filter(Boolean);
}

export function esStaff(member) {
  if (!member) return false;
  return (
    member.permissions.has(PermissionFlagsBits.Administrator) ||
    member.permissions.has(PermissionFlagsBits.ManageChannels) ||
    member.roles.cache.some((r) => config.roles.staff.includes(r.id))
  );
}

/* ------------------------------- persistencia ------------------------------ */

function tabla(guildId) {
  const g = guildState(guildId);
  g.tickets ??= {};
  g.ticketStats ??= { opened: 0, closed: 0, byType: {} };
  g.ticketStats.opened ??= 0;
  g.ticketStats.closed ??= 0;
  g.ticketStats.byType ??= {};
  return g;
}

function guardar(ticket) {
  const g = tabla(ticket.guildId);
  g.tickets[ticket.channelId] = ticket;
  if (Object.keys(g.tickets).length > 300) {
    const viejos = Object.values(g.tickets)
      .filter((t) => t.status === "closed")
      .sort((a, b) => (a.closedAt ?? 0) - (b.closedAt ?? 0));
    for (const t of viejos.slice(0, 50)) delete g.tickets[t.channelId];
  }
  saveState();
}

function ticketGuardado(channel) {
  const g = tabla(channel.guild.id);
  const t = g.tickets[channel.id];
  return t ? { ...t, channelId: channel.id } : null;
}

function parseTopic(channel) {
  const topic = channel.topic ?? "";
  return {
    ownerId: topic.match(/owner:(\d+)/)?.[1] ?? null,
    type: topic.match(/type:([a-z]+)/)?.[1] ?? "otros",
    number: Number(topic.match(/ticket:(\d+)/)?.[1] ?? 0),
    status: topic.match(/status:(\w+)/)?.[1] ?? "open",
  };
}

export function obtenerTicket(channel) {
  return (
    ticketGuardado(channel) ?? {
      ...parseTopic(channel),
      channelId: channel.id,
      guildId: channel.guild.id,
      subject: "(sin asunto)",
      details: "",
      contact: "",
      users: [],
      createdAt: channel.createdTimestamp ?? Date.now(),
    }
  );
}

function topicDe(t) {
  return (
    `owner:${t.ownerId} | type:${t.type} | ticket:${t.number} | status:${t.status}`
  ).slice(0, 1024);
}

function siguienteNumero(guild) {
  const g = tabla(guild.id);
  if (!g.ticketCounter) {
    let max = 0;
    for (const c of guild.channels.cache.values()) {
      const n = Number(c.topic?.match(/ticket:(\d+)/)?.[1] ?? 0);
      if (n > max) max = n;
    }
    g.ticketCounter = max;
  }
  g.ticketCounter++;
  saveState();
  return g.ticketCounter;
}

function ticketAbiertoDe(guild, userId) {
  const g = tabla(guild.id);
  for (const t of Object.values(g.tickets)) {
    if (t.ownerId !== userId || t.status !== "open") continue;
    const ch = guild.channels.cache.get(t.channelId);
    if (ch) return ch;
    t.status = "closed";
  }
  return (
    guild.channels.cache.find(
      (c) =>
        c.topic?.includes(`owner:${userId}`) &&
        !c.topic?.includes("status:closed")
    ) ?? null
  );
}

/* ---------------------------------- panel --------------------------------- */

export function ticketPanelPayload() {
  const container = new ContainerBuilder()
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `## 🎟️ Centro de Soporte · NovaCentinel\n` +
          "Elegí la categoría que mejor describa tu consulta. Te vamos a responder en un **canal privado** con el staff.\n\n" +
          Object.values(TICKET_TYPES)
            .map((t) => `${t.emoji} **${t.label}** — ${t.desc}`)
            .join("\n") +
          "\n\n> **Un ticket abierto por persona.** No abras tickets duplicados.\n" +
          "-# Cuanto más detalle des, más rápido te podemos ayudar."
      )
    );

  const select = new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId("ticket:new")
      .setPlaceholder("Seleccioná el tipo de ticket…")
      .addOptions(
        Object.entries(TICKET_TYPES).map(([value, t]) => ({
          label: t.label,
          value,
          emoji: t.emoji,
          description: t.desc.slice(0, 100),
        }))
      )
  );

  const links = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setLabel("Preguntas frecuentes")
      .setEmoji("❓")
      .setStyle(ButtonStyle.Link)
      .setURL(channelUrl(config.channels.faq))
  );

  container.addActionRowComponents(select, links);

  return {
    components: [container],
    flags: MessageFlags.IsComponentsV2,
  };
}

function esPanel(m) {
  return (
    m.author.id === m.client.user.id &&
    (tieneCustomId(m, "ticket:new") || tieneCustomId(m, "ticket:open"))
  );
}

async function limpiarPaneles(canal, { todos = false } = {}) {
  const recientes = await canal.messages.fetch({ limit: 50 }).catch(() => null);
  if (!recientes) return null;
  let panelNuevo = null;
  for (const m of recientes.values()) {
    if (!esPanel(m)) continue;
    const nuevo = tieneCustomId(m, "ticket:new");
    if (nuevo) panelNuevo ??= m;
    if (todos || !nuevo) await m.delete().catch(() => {});
  }
  return panelNuevo;
}

export async function ensureTicketPanel(client) {
  const canal = await client.channels
    .fetch(config.channels.ticketPanel)
    .catch(() => null);
  if (!canal?.isTextBased()) {
    console.warn("⚠️  No encontré el canal del panel de tickets.");
    return;
  }

  const existente = await limpiarPaneles(canal);
  const esV2 = existente?.flags?.has?.(MessageFlags.IsComponentsV2);

  if (existente && esV2) {
    const ok = await existente
      .edit({ components: ticketPanelPayload().components })
      .then(() => true, () => false);
    if (ok) {
      console.log("ℹ️  Panel de tickets existente actualizado.");
      return;
    }
  }

  if (existente) await existente.delete().catch(() => {});

  await canal.send(ticketPanelPayload());
  console.log("✅ Panel de tickets publicado.");
}

export async function republishTicketPanel(client) {
  const canal = await client.channels
    .fetch(config.channels.ticketPanel)
    .catch(() => null);
  if (!canal?.isTextBased()) throw new Error("No encontré el canal del panel.");
  await limpiarPaneles(canal, { todos: true });
  await canal.send(ticketPanelPayload());
  return canal;
}

/* -------------------------------- embed ticket ----------------------------- */

function ticketCard(t, { mentions = "" } = {}) {
  const tipo = tipoDe(t.type);

  const detalles = t.details
    ? t.details.slice(0, 2500)
    : "El solicitante no agregó una descripción.";

  const info = [
    `**📌 Asunto**\n${t.subject?.slice(0, 500) || "—"}`,
    `**👤 Solicitante** <@${t.ownerId}>`,
    `**📂 Categoría** ${tipo.label}`,
    `**📅 Abierto** <t:${Math.floor((t.createdAt ?? Date.now()) / 1000)}:R>`,
  ];

  if (t.contact) info.push(`**📇 Contacto**\n${t.contact.slice(0, 500)}`);
  if (t.users?.length) {
    info.push(
      `**👥 Usuarios añadidos**\n${t.users
        .map((id) => `<@${id}>`)
        .join(" ")
        .slice(0, 500)}`
    );
  }

  const container = new ContainerBuilder()
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `${mentions ? `${mentions}\n\n` : ""}## ${tipo.emoji} Ticket #${pad(
          t.number
        )} · ${tipo.label}\n\n${detalles}`
      )
    )
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(info.join("\n"))
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `-# Ticket #${pad(t.number)} · ${tipo.label} · NovaCentinel`
      )
    )
    .addActionRowComponents(ticketControls());

  return {
    components: [container],
    flags: MessageFlags.IsComponentsV2,
  };
}

function ticketControls() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("ticket:add-user")
      .setLabel("Añadir usuario")
      .setEmoji("➕")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId("ticket:close")
      .setLabel("Cerrar ticket")
      .setEmoji("🔒")
      .setStyle(ButtonStyle.Danger)
  );
}

async function mensajeDelTicket(channel, t) {
  if (t.panelMessageId) {
    const m = await channel.messages.fetch(t.panelMessageId).catch(() => null);
    if (m) return m;
  }
  const recientes = await channel.messages.fetch({ limit: 20 }).catch(() => null);
  return (
    recientes?.find(
      (m) =>
        m.author.id === channel.client.user.id &&
        tieneCustomId(m, "ticket:close")
    ) ?? null
  );
}

async function refrescarTicket(channel, t) {
  const m = await mensajeDelTicket(channel, t);
  if (m) {
    await m
      .edit({ components: ticketCard(t).components })
      .catch(() => {});
  }
  await channel.setTopic(topicDe(t)).catch(() => {});
}

/* ------------------------------- abrir ticket ------------------------------ */

function filaCategorias() {
  return new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId("ticket:new")
      .setPlaceholder("Seleccioná el tipo de ticket…")
      .addOptions(
        Object.entries(TICKET_TYPES).map(([value, t]) => ({
          label: t.label,
          value,
          emoji: t.emoji,
          description: t.desc.slice(0, 100),
        }))
      )
  );
}

export async function handleTicketSelect(interaction) {
  const tipoKey = interaction.values?.[0];
  const tipo = TICKET_TYPES[tipoKey];
  if (!tipo) {
    return interaction.reply({
      content: "Ese tipo de ticket no existe.",
      flags: MessageFlags.Ephemeral,
    });
  }

  const contactoLabel = {
    partner: "Empresa / proyecto (opcional)",
    enterprise: "Empresa / servidor (opcional)",
    custom: "Proyecto / referencia (opcional)",
    dudas: "Tu usuario o ID de FiveM (opcional)",
    otros: "Contacto (opcional)",
  }[tipoKey];

  const modal = new ModalBuilder()
    .setCustomId(`ticket:create:${tipoKey}`)
    .setTitle(`${tipo.emoji} Ticket ${tipo.label}`)
    .addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId("subject")
          .setLabel("Asunto")
          .setPlaceholder("Resumen en una línea")
          .setStyle(TextInputStyle.Short)
          .setMaxLength(100)
          .setRequired(true)
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId("details")
          .setLabel("Contanos tu caso")
          .setPlaceholder("Qué necesitás, qué probaste y qué error aparece")
          .setStyle(TextInputStyle.Paragraph)
          .setMaxLength(1000)
          .setRequired(true)
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId("contact")
          .setLabel(contactoLabel)
          .setStyle(TextInputStyle.Short)
          .setMaxLength(100)
          .setRequired(false)
      )
    );

  return interaction.showModal(modal);
}

export async function handleTicketModal(interaction) {
  const tipoKey = interaction.customId.split(":")[2];
  const tipo = TICKET_TYPES[tipoKey];
  const guild = interaction.guild;

  if (!tipo || !guild) {
    return interaction.reply({
      content: "No se pudo crear el ticket.",
      flags: MessageFlags.Ephemeral,
    });
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const me = guild.members.me;
  if (
    !me?.permissions.has(PermissionFlagsBits.Administrator) &&
    !me?.permissions.has(PermissionFlagsBits.ManageChannels)
  ) {
    return interaction.editReply({
      content:
        "❌ El bot no tiene **Gestionar canales** ni **Administrador**. " +
        "Dale uno de esos permisos y volvé a intentar. Usá `/ticket diagnostico` para verlo.",
    });
  }

  const existente = ticketAbiertoDe(guild, interaction.user.id);
  if (existente) {
    return interaction.editReply({
      content: `🎟️ Ya tenés un ticket abierto: ${existente}\nCerralo antes de abrir otro.`,
    });
  }

  const subject = interaction.fields.getTextInputValue("subject").trim();
  const details = interaction.fields.getTextInputValue("details").trim();
  const contact = interaction.fields.getTextInputValue("contact").trim();

  const number = siguienteNumero(guild);
  const t = {
    guildId: guild.id,
    channelId: null,
    number,
    type: tipoKey,
    ownerId: interaction.user.id,
    status: "open",
    subject,
    details,
    contact,
    users: [],
    createdAt: Date.now(),
  };

  let categoria = null;
  try {
    categoria = await categoriaDeTipo(guild, tipoKey);
  } catch (e) {
    console.error(
      `No pude crear la categoría de ${tipoKey}, uso la de soporte:`,
      e.message
    );
    categoria = categoriaTickets(guild);
  }
  const staffRoles = rolesStaffTickets(guild);

  const overwrites = [
    { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
    {
      id: interaction.user.id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.AttachFiles,
        PermissionFlagsBits.EmbedLinks,
      ],
    },
    ...staffRoles.map((id) => ({
      id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.ManageMessages,
        PermissionFlagsBits.AttachFiles,
        PermissionFlagsBits.EmbedLinks,
      ],
    })),
  ];

  const payload = {
    name: `${tipo.emoji}・${pad(number)}-${tipo.prefix}`,
    type: ChannelType.GuildText,
    topic: topicDe(t),
    permissionOverwrites: overwrites,
    ...(categoria ? { parent: categoria.id } : {}),
  };

  let channel;
  try {
    channel = await guild.channels.create(payload);
  } catch (e) {
    ultimoErrorTicket = {
      ts: Date.now(),
      message: e.message,
      code: e.code ?? null,
      status: e.status ?? null,
      parent: categoria?.id ?? null,
      staffRoles,
    };
    console.error("No se pudo crear el canal del ticket:", e);

    if (categoria) {
      try {
        channel = await guild.channels.create({ ...payload, parent: undefined });
      } catch (e2) {
        ultimoErrorTicket = {
          ts: Date.now(),
          message: e2.message,
          code: e2.code ?? null,
          status: e2.status ?? null,
          parent: null,
          staffRoles,
        };
        console.error("El reintento sin categoría también falló:", e2);
        await limpiarCategoria(guild, categoria?.id).catch(() => {});
        return interaction.editReply({
          content:
            "❌ No pude crear el canal del ticket.\n" +
            `**Error:** \`${String(e2.message).slice(0, 300)}\`\n` +
            "Usá `/ticket diagnostico` para ver qué falta.",
        });
      }
    } else {
      return interaction.editReply({
        content:
          "❌ No pude crear el canal del ticket y no encontré la categoría de soporte.\n" +
          `**Error:** \`${String(e.message).slice(0, 300)}\`\n` +
          "Usá `/ticket diagnostico` para ver qué falta.",
      });
    }
  }

  t.channelId = channel.id;
  const g = tabla(guild.id);
  g.ticketStats.opened++;
  g.ticketStats.byType[tipoKey] = (g.ticketStats.byType[tipoKey] ?? 0) + 1;
  guardar(t);

  const rolesPing = rolIds(t);
  const menciones = `<@${interaction.user.id}> ${
    rolesPing.length ? rolesPing.map((id) => `<@&${id}>`).join(" ") : ""
  }`.trim();

  const msg = await channel
    .send({
      ...ticketCard(t, { mentions: menciones }),
      allowedMentions: { users: [interaction.user.id], roles: rolesPing },
    })
    .catch(() => null);

  if (msg) {
    t.panelMessageId = msg.id;
    guardar(t);
  }

  await channel
    .send(
      v2DesdeTexto(
        `📌 **Ticket #${pad(number)} abierto.**\n` +
          "El staff va a responder acá. Mientras esperás, agregá capturas o cualquier detalle útil.\n" +
          "> Para cerrarlo, usá el botón 🔒 o pedíselo al staff."
      )
    )
    .catch(() => {});

  await logTicket(guild, t, "abierto", interaction.user);

  return interaction.editReply({
    content: `✅ Ticket **#${pad(number)}** creado: ${channel}\nEl staff te va a responder ahí.`,
  });
}

/* --------------------------------- acciones -------------------------------- */

export async function handleTicketButton(interaction) {
  switch (interaction.customId) {
    case "ticket:open":
      return interaction.reply({
        content: "Elegí el tipo de ticket:",
        components: [filaCategorias()],
        flags: MessageFlags.Ephemeral,
      });
    case "ticket:add-user":
      return pedirUsuario(interaction);
    case "ticket:close":
      return pedirCierre(interaction);
    case "ticket:confirm-close":
      return cerrar(interaction);
    case "ticket:cancel":
      return interaction.update({
        content: "Cancelado. El ticket sigue abierto.",
        components: [],
      });
    default:
      return interaction.reply({
        content: "Acción desconocida.",
        flags: MessageFlags.Ephemeral,
      });
  }
}

async function pedirUsuario(interaction) {
  if (!esStaff(interaction.member)) {
    return interaction.reply({
      content: "Solo el staff puede añadir usuarios al ticket.",
      flags: MessageFlags.Ephemeral,
    });
  }

  const select = new ActionRowBuilder().addComponents(
    new UserSelectMenuBuilder()
      .setCustomId("ticket:add-user-set")
      .setPlaceholder("Elegí al usuario que querés añadir")
      .setMaxValues(1)
  );

  return interaction.reply({
    content: "➕ Elegí el usuario que va a poder ver y escribir en este ticket:",
    components: [select],
    flags: MessageFlags.Ephemeral,
  });
}

export async function handleTicketUserSelect(interaction) {
  if (!esStaff(interaction.member)) {
    return interaction.reply({
      content: "Solo el staff puede añadir usuarios al ticket.",
      flags: MessageFlags.Ephemeral,
    });
  }

  const target = interaction.users?.first();
  if (!target) {
    return interaction.update({ content: "No elegiste un usuario.", components: [] });
  }

  await interaction.channel.permissionOverwrites
    .edit(target.id, {
      ViewChannel: true,
      SendMessages: true,
      ReadMessageHistory: true,
      AttachFiles: true,
    })
    .catch(() => {});

  const t = obtenerTicket(interaction.channel);
  t.users ??= [];
  if (!t.users.includes(target.id)) t.users.push(target.id);
  t.guildId = interaction.guild.id;
  guardar(t);
  await refrescarTicket(interaction.channel, t);

  await interaction.channel
    .send(`➕ ${target} fue añadido al ticket por ${interaction.user}.`)
    .catch(() => {});

  return interaction.update({
    content: `✅ ${target} agregado al ticket.`,
    components: [],
  });
}

async function pedirCierre(interaction) {
  const t = obtenerTicket(interaction.channel);
  const permitido =
    esStaff(interaction.member) || interaction.user.id === t.ownerId;

  if (!permitido) {
    return interaction.reply({
      content: "Solo el creador del ticket o el staff pueden cerrarlo.",
      flags: MessageFlags.Ephemeral,
    });
  }

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("ticket:confirm-close")
      .setLabel("Sí, cerrar y archivar")
      .setEmoji("🔒")
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId("ticket:cancel")
      .setLabel("Cancelar")
      .setStyle(ButtonStyle.Secondary)
  );

  return interaction.reply({
    content:
      "¿Seguro que querés cerrar este ticket? Se genera una transcripción y se borra el canal.",
    components: [row],
    flags: MessageFlags.Ephemeral,
  });
}

async function cerrar(interaction) {
  const channel = interaction.channel;
  const t = obtenerTicket(channel);

  if (
    !esStaff(interaction.member) &&
    interaction.user.id !== t.ownerId
  ) {
    return interaction.reply({
      content: "Solo el creador del ticket o el staff pueden cerrarlo.",
      flags: MessageFlags.Ephemeral,
    });
  }

  await interaction.update({
    content: "🔒 Cerrando ticket y guardando transcripción...",
    components: [],
  });

  const transcript = await construirTranscripcion(channel, t).catch(() => "");
  const staffLog = await interaction.client.channels
    .fetch(config.channels.staffLog)
    .catch(() => null);
  const transcriptId =
    guildState(interaction.guild.id).ticketTranscriptChannelId ||
    process.env.TICKET_TRANSCRIPT_CHANNEL_ID;
  const transcriptChannel = transcriptId
    ? await interaction.client.channels.fetch(transcriptId).catch(() => null)
    : null;

  const embed = new EmbedBuilder()
    .setColor(COLOR.rojo)
    .setTitle(`🔒 Ticket #${pad(t.number)} cerrado`)
    .addFields(
      { name: "Categoría", value: tipoDe(t.type).label, inline: true },
      { name: "Solicitante", value: `<@${t.ownerId}>`, inline: true },
      { name: "Cerrado por", value: `${interaction.user}`, inline: true }
    )
    .setTimestamp();

  const files = transcript
    ? [
        new AttachmentBuilder(Buffer.from(transcript, "utf8"), {
          name: `ticket-${pad(t.number)}-${tipoDe(t.type).prefix}.txt`,
        }),
      ]
    : [];

  if (transcriptChannel?.isTextBased()) {
    const enviado = await transcriptChannel
      .send({ ...v2FromEmbed(embed), files })
      .then(() => true, () => false);
    if (enviado) {
      if (staffLog?.isTextBased() && staffLog.id !== transcriptChannel.id) {
        await staffLog.send(v2FromEmbed(embed)).catch(() => {});
      }
    } else if (staffLog?.isTextBased()) {
      await staffLog.send({ ...v2FromEmbed(embed), files }).catch(() => {});
    }
  } else if (staffLog?.isTextBased()) {
    await staffLog.send({ ...v2FromEmbed(embed), files }).catch(() => {});
  }

  t.status = "closed";
  t.closedAt = Date.now();
  t.closedBy = interaction.user.id;
  t.guildId = interaction.guild.id;
  guardar(t);

  const g = tabla(interaction.guild.id);
  g.ticketStats.closed++;
  saveState();

  await logTicket(interaction.guild, t, "cerrado", interaction.user).catch(() => {});

  const parentId = channel.parentId;
  await channel.delete(`Ticket cerrado por ${interaction.user.tag}`).catch(() => {});
  await limpiarCategoria(interaction.guild, parentId).catch(() => {});
}

async function construirTranscripcion(channel, t) {
  const todos = [];
  let antes;
  while (todos.length < 500) {
    const lote = await channel.messages.fetch({
      limit: 100,
      ...(antes ? { before: antes } : {}),
    });
    if (!lote.size) break;
    todos.push(...lote.values());
    antes = lote.last().id;
  }

  const encabezado = [
    `Ticket #${pad(t.number)} · ${tipoDe(t.type).label}`,
    `Solicitante: ${t.ownerId}`,
    `Asunto: ${t.subject}`,
    `Abierto: ${new Date(t.createdAt).toISOString()}`,
    "=".repeat(60),
    "",
  ].join("\n");

  const cuerpo = todos
    .sort((a, b) => a.createdTimestamp - b.createdTimestamp)
    .map((m) => {
      const fecha = new Date(m.createdTimestamp).toISOString();
      const adjuntos = m.attachments.size
        ? ` [adjuntos: ${[...m.attachments.values()].map((a) => a.url).join(", ")}]`
        : "";
      const contenido = m.content || (m.embeds.length ? "[embed]" : "(sin texto)");
      return `[${fecha}] ${m.author.tag}: ${contenido}${adjuntos}`;
    })
    .join("\n");

  return encabezado + cuerpo;
}

/* ---------------------------------- logs ---------------------------------- */

function canalTablero(guild) {
  return (
    guild.channels.cache.find(
      (c) =>
        c.name.includes("ᴛɪᴄᴋᴇᴛꜱ-ᴀʙɪᴇʀᴛᴏꜱ") ||
        c.name.includes("tickets-abiertos")
    ) ?? null
  );
}

async function logTicket(guild, t, accion, por) {
  const tipo = tipoDe(t.type);
  const embed = new EmbedBuilder()
    .setColor(accion === "abierto" ? COLOR.verde : COLOR.rojo)
    .setTitle(`${accion === "abierto" ? "🎫 Ticket abierto" : "🔒 Ticket cerrado"}`)
    .addFields(
      { name: "Ticket", value: `#${pad(t.number)}`, inline: true },
      { name: "Categoría", value: tipo.label, inline: true },
      { name: "Solicitante", value: t.ownerId ? `<@${t.ownerId}>` : "—", inline: true },
      { name: "Por", value: `${por}`, inline: true },
      { name: "Canal", value: `<#${t.channelId}>`, inline: true }
    )
    .setTimestamp();

  await sendLog(guild, embed, { force: true });

  const tablero = canalTablero(guild);
  if (tablero?.isTextBased()) {
    await tablero.send(v2FromEmbed(embed)).catch(() => {});
  }
}

export function ticketPanelLink() {
  return channelUrl(config.channels.ticketPanel);
}
