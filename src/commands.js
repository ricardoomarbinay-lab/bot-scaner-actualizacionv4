import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import { config, channelUrl } from "./config.js";
import { republishTicketPanel, ticketPanelLink } from "./tickets.js";
import { securityCommands } from "./commands-security.js";
import { ticketCommands } from "./commands-tickets.js";
import { welcomeCommands } from "./commands-welcome.js";
import { suggestionCommand, votesCommand } from "./suggestions.js";
import { logsCommand } from "./logs.js";
import { v2FromEmbed } from "./ui.js";

const GOLD = 0xf1c40f;
const GREEN = 0x2ecc71;
const RED = 0xe74c3c;
const BLUE = 0x3498db;
const EPHEMERAL = { flags: MessageFlags.Ephemeral };

function hierarchyProblem(interaction, target) {
  const me = interaction.guild.members.me;

  if (target.id === interaction.user.id) {
    return "No podés aplicarte una sanción a vos mismo.";
  }
  if (target.id === me.id) {
    return "No puedo aplicarme una sanción a mí mismo.";
  }
  if (target.roles.highest.position >= me.roles.highest.position) {
    return "No puedo actuar sobre ese miembro: su rol está igual o por encima del mío.";
  }

  const isOwner = interaction.guild.ownerId === interaction.user.id;
  if (
    !isOwner &&
    interaction.member.roles.highest.position <= target.roles.highest.position
  ) {
    return "No podés moderar a alguien con un rol igual o superior al tuyo.";
  }

  return null;
}

const ban = {
  data: new SlashCommandBuilder()
    .setName("ban")
    .setDescription("Banea a un miembro del servidor")
    .addUserOption((o) =>
      o.setName("usuario").setDescription("Miembro a banear").setRequired(true)
    )
    .addStringOption((o) =>
      o.setName("razon").setDescription("Motivo del ban").setRequired(true)
    )
    .addIntegerOption((o) =>
      o
        .setName("dias")
        .setDescription("Días de mensajes a borrar (0-7)")
        .setMinValue(0)
        .setMaxValue(7)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
    .setDMPermission(false),
  async execute(interaction) {
    const target = interaction.options.getMember("usuario");
    const reason = interaction.options.getString("razon");
    const days = interaction.options.getInteger("dias") ?? 0;

    if (!target) {
      return interaction.reply({ content: "Ese usuario no está en el servidor.", ...EPHEMERAL });
    }

    const problem = hierarchyProblem(interaction, target);
    if (problem) return interaction.reply({ content: `❌ ${problem}`, ...EPHEMERAL });

    await target.ban({
      reason: `${reason} | por ${interaction.user.tag}`,
      deleteMessageSeconds: days * 86400,
    });

    return interaction.reply(
      v2FromEmbed(
        new EmbedBuilder()
          .setColor(RED)
          .setTitle("🔨 Miembro baneado")
          .setDescription(
            `**Usuario:** ${target.user.tag} (\`${target.id}\`)\n**Motivo:** ${reason}`
          )
          .setFooter({ text: `Por ${interaction.user.tag}` })
          .setTimestamp()
      )
    );
  },
};

const kick = {
  data: new SlashCommandBuilder()
    .setName("kick")
    .setDescription("Expulsa a un miembro del servidor")
    .addUserOption((o) =>
      o.setName("usuario").setDescription("Miembro a expulsar").setRequired(true)
    )
    .addStringOption((o) =>
      o.setName("razon").setDescription("Motivo del kick").setRequired(true)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.KickMembers)
    .setDMPermission(false),
  async execute(interaction) {
    const target = interaction.options.getMember("usuario");
    const reason = interaction.options.getString("razon");

    if (!target) {
      return interaction.reply({ content: "Ese usuario no está en el servidor.", ...EPHEMERAL });
    }

    const problem = hierarchyProblem(interaction, target);
    if (problem) return interaction.reply({ content: `❌ ${problem}`, ...EPHEMERAL });

    await target.kick(`${reason} | por ${interaction.user.tag}`);

    return interaction.reply(
      v2FromEmbed(
        new EmbedBuilder()
          .setColor(RED)
          .setTitle("👢 Miembro expulsado")
          .setDescription(
            `**Usuario:** ${target.user.tag} (\`${target.id}\`)\n**Motivo:** ${reason}`
          )
          .setFooter({ text: `Por ${interaction.user.tag}` })
          .setTimestamp()
      )
    );
  },
};

const timeout = {
  data: new SlashCommandBuilder()
    .setName("timeout")
    .setDescription("Silencia temporalmente a un miembro")
    .addUserOption((o) =>
      o.setName("usuario").setDescription("Miembro a silenciar").setRequired(true)
    )
    .addStringOption((o) =>
      o
        .setName("duracion")
        .setDescription("Cuánto dura el silencio")
        .setRequired(true)
        .addChoices(
          { name: "1 minuto", value: "60" },
          { name: "5 minutos", value: "300" },
          { name: "10 minutos", value: "600" },
          { name: "1 hora", value: "3600" },
          { name: "1 día", value: "86400" },
          { name: "7 días", value: "604800" }
        )
    )
    .addStringOption((o) =>
      o.setName("razon").setDescription("Motivo del silencio").setRequired(true)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .setDMPermission(false),
  async execute(interaction) {
    const target = interaction.options.getMember("usuario");
    const seconds = Number(interaction.options.getString("duracion"));
    const reason = interaction.options.getString("razon");

    if (!target) {
      return interaction.reply({ content: "Ese usuario no está en el servidor.", ...EPHEMERAL });
    }

    const problem = hierarchyProblem(interaction, target);
    if (problem) return interaction.reply({ content: `❌ ${problem}`, ...EPHEMERAL });

    await target.timeout(seconds * 1000, `${reason} | por ${interaction.user.tag}`);

    return interaction.reply(
      v2FromEmbed(
        new EmbedBuilder()
          .setColor(GOLD)
          .setTitle("🔇 Miembro silenciado")
          .setDescription(
            `**Usuario:** ${target.user.tag} (\`${target.id}\`)\n` +
              `**Duración:** <t:${Math.floor(Date.now() / 1000) + seconds}:R>\n` +
              `**Motivo:** ${reason}`
          )
          .setFooter({ text: `Por ${interaction.user.tag}` })
          .setTimestamp()
      )
    );
  },
};

const clear = {
  data: new SlashCommandBuilder()
    .setName("clear")
    .setDescription("Borra mensajes del canal actual")
    .addIntegerOption((o) =>
      o
        .setName("cantidad")
        .setDescription("Cantidad de mensajes (1-100)")
        .setRequired(true)
        .setMinValue(1)
        .setMaxValue(100)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .setDMPermission(false),
  async execute(interaction) {
    if (!interaction.channel?.isTextBased()) {
      return interaction.reply({ content: "Este canal no admite borrado de mensajes.", ...EPHEMERAL });
    }

    const amount = interaction.options.getInteger("cantidad");
    const deleted = await interaction.channel.bulkDelete(amount, true);

    return interaction.reply({
      content: `🧹 Eliminé **${deleted.size}** mensajes.`,
      ...EPHEMERAL,
    });
  },
};

const slowmode = {
  data: new SlashCommandBuilder()
    .setName("slowmode")
    .setDescription("Configura el modo lento del canal")
    .addIntegerOption((o) =>
      o
        .setName("segundos")
        .setDescription("Segundos entre mensajes (0 para desactivar)")
        .setRequired(true)
        .setMinValue(0)
        .setMaxValue(21600)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
    .setDMPermission(false),
  async execute(interaction) {
    const seconds = interaction.options.getInteger("segundos");

    if (!interaction.channel?.isTextBased()) {
      return interaction.reply({ content: "Este canal no admite modo lento.", ...EPHEMERAL });
    }

    await interaction.channel.setRateLimitPerUser(
      seconds,
      `Configurado por ${interaction.user.tag}`
    );

    return interaction.reply({
      content:
        seconds === 0
          ? "⚡ Modo lento desactivado."
          : `🐢 Modo lento activado: **${seconds}s** entre mensajes.`,
      ...EPHEMERAL,
    });
  },
};

const panel = {
  data: new SlashCommandBuilder()
    .setName("panel")
    .setDescription("Publica el panel de tickets en el canal configurado")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false),
  async execute(interaction) {
    try {
      await republishTicketPanel(interaction.client);
    } catch (e) {
      return interaction.reply({
        content: `❌ ${e.message}`,
        ...EPHEMERAL,
      });
    }

    return interaction.reply({
      content: `✅ Panel de tickets republicado en <#${config.channels.ticketPanel}>.`,
      ...EPHEMERAL,
    });
  },
};

const version = {
  data: new SlashCommandBuilder()
    .setName("version")
    .setDescription("Muestra la versión actual del escáner")
    .setDMPermission(false),
  async execute(interaction) {
    const tieneDescargas = Boolean(
      interaction.guild.channels.cache.get(config.channels.downloads)
    );

    const fields = [
      {
        name: "🚀 Última actualización",
        value: `<#${config.channels.updates}>`,
        inline: true,
      },
      {
        name: "🗒️ Changelog",
        value: `<#${config.channels.changelog}>`,
        inline: true,
      },
    ];

    if (tieneDescargas) {
      fields.unshift({
        name: "📥 Descargas",
        value: `<#${config.channels.downloads}>`,
        inline: true,
      });
    }

    const embed = new EmbedBuilder()
      .setColor(GOLD)
      .setTitle(`🛰️ ${config.scanner.name}`)
      .setDescription(`Versión actual: **v${config.scanner.version}**`)
      .addFields(fields)
      .setTimestamp();

    const row = new ActionRowBuilder();

    if (tieneDescargas) {
      row.addComponents(
        new ButtonBuilder()
          .setLabel("Descargar")
          .setEmoji("📥")
          .setStyle(ButtonStyle.Link)
          .setURL(channelUrl(config.channels.downloads))
      );
    }

    row.addComponents(
      new ButtonBuilder()
        .setLabel("Ver cambios")
        .setEmoji("🗒️")
        .setStyle(ButtonStyle.Link)
        .setURL(channelUrl(config.channels.changelog))
    );

    return interaction.reply(v2FromEmbed(embed, { components: [row] }));
  },
};

const download = {
  data: new SlashCommandBuilder()
    .setName("descargar")
    .setDescription("Te lleva al canal oficial de descargas")
    .setDMPermission(false),
  async execute(interaction) {
    const canal = interaction.guild.channels.cache.get(config.channels.downloads);
    if (!canal) {
      return interaction.reply({
        content:
          "📥 El canal de descargas no está disponible por ahora.\n" +
          "Abrí un ticket de soporte y el staff te pasa el archivo.",
        ...EPHEMERAL,
      });
    }

    const embed = new EmbedBuilder()
      .setColor(GREEN)
      .setTitle("📥 Descarga del escáner")
      .setDescription(
        "Descargá siempre desde el canal oficial para evitar copias modificadas.\n\n" +
          `👉 <#${config.channels.downloads}>`
      )
      .setTimestamp();

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setLabel("Ir a descargas")
        .setEmoji("📥")
        .setStyle(ButtonStyle.Link)
        .setURL(channelUrl(config.channels.downloads))
    );

    return interaction.reply(
      v2FromEmbed(embed, { components: [row], ephemeral: true })
    );
  },
};

const status = {
  data: new SlashCommandBuilder()
    .setName("estado")
    .setDescription("Estado actual de los servicios del escáner")
    .setDMPermission(false),
  async execute(interaction) {
    const embed = new EmbedBuilder()
      .setColor(GREEN)
      .setTitle("🟢 Estado del escáner")
      .setDescription(
        "• API del escáner: 🟢 operativa\n" +
          "• Base de detecciones: 🟢 al día\n" +
          "• Web de descargas: 🟢 online\n\n" +
          `Estado detallado en <#${config.channels.status}>.`
      )
      .setTimestamp();

    const components = [];
    if (config.scanner.statusUrl) {
      components.push(
        new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setLabel("Ver estado")
            .setEmoji("🟢")
            .setStyle(ButtonStyle.Link)
            .setURL(config.scanner.statusUrl)
        )
      );
    }

    return interaction.reply(v2FromEmbed(embed, { components }));
  },
};

const scannerCommands = {
  data: new SlashCommandBuilder()
    .setName("comandos")
    .setDescription("Lista los comandos del escáner")
    .setDMPermission(false),
  async execute(interaction) {
    const embed = new EmbedBuilder()
      .setColor(BLUE)
      .setTitle("⚙️ Comandos del escáner")
      .setDescription(
        config.scanner.commands
          .map((c) => `**${c.name}**\n${c.description}`)
          .join("\n\n") || "Todavía no hay comandos configurados."
      )
      .setFooter({ text: `Versión v${config.scanner.version}` });

    return interaction.reply(v2FromEmbed(embed, { ephemeral: true }));
  },
};

const support = {
  data: new SlashCommandBuilder()
    .setName("soporte")
    .setDescription("Te indica cómo abrir un ticket de soporte")
    .setDMPermission(false),
  async execute(interaction) {
    const embed = new EmbedBuilder()
      .setColor(GOLD)
      .setTitle("🎟️ Soporte")
      .setDescription(
        "Para recibir ayuda, abrí un ticket en el canal de soporte y contá tu problema con la mayor cantidad de detalles posible.\n\n" +
          `👉 ${ticketPanelLink()}`
      )
      .setTimestamp();

    return interaction.reply(v2FromEmbed(embed, { ephemeral: true }));
  },
};

const ping = {
  data: new SlashCommandBuilder()
    .setName("ping")
    .setDescription("Muestra la latencia del bot")
    .setDMPermission(false),
  async execute(interaction) {
    const sent = Date.now();
    await interaction.reply({ content: "🏓 Calculando...", ...EPHEMERAL });
    const latency = Date.now() - sent;

    return interaction.editReply({
      content: `🏓 Pong\n• API: **${Math.round(interaction.client.ws.ping)} ms**\n• Respuesta: **${latency} ms**`,
    });
  },
};

const help = {
  data: new SlashCommandBuilder()
    .setName("ayuda")
    .setDescription("Muestra todos los comandos del bot")
    .setDMPermission(false),
  async execute(interaction) {
    const embed = new EmbedBuilder()
      .setColor(BLUE)
      .setTitle("🤖 Comandos de NovaCentinel")
      .addFields(
        {
          name: "🛰️ Escáner",
          value:
            "`/version` · `/descargar` · `/estado` · `/comandos` · `/soporte`",
        },
        {
          name: "🛡️ Moderación",
          value:
            "`/ban` · `/kick` · `/timeout` · `/clear` · `/slowmode` · `/panel`",
        },
        {
          name: "🎫 Tickets",
          value:
            "`/ticket panel` · `/ticket stats` · `/ticket info` · `/ticket transcript` · `/ticket diagnostico` · `/panel`",
        },
        {
          name: "👋 Comunidad",
          value: "`/bienvenida` · `/sugerencias` · `/votos`",
        },
        {
          name: "🚨 Seguridad y logs",
          value: "`/seguridad estado` · `/seguridad diagnostico` · `/seguridad probar` · `/logs`",
        },
        { name: "⚙️ Utilidades", value: "`/ping` · `/ayuda`" }
      )
      .setFooter({ text: `NovaCentinel v${config.scanner.version}` });

    return interaction.reply(v2FromEmbed(embed, { ephemeral: true }));
  },
};

export const commands = [
  ban,
  kick,
  timeout,
  clear,
  slowmode,
  panel,
  version,
  download,
  status,
  scannerCommands,
  support,
  ping,
  help,
  logsCommand,
  ...securityCommands,
  ...ticketCommands,
  ...welcomeCommands,
  suggestionCommand,
  votesCommand,
];
